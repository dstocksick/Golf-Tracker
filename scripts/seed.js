/* Fills the private local copy with test accounts and a copy of the real
   history. Reads the live database (read only) and writes ONLY to the emulator.
   This is also the shape of the migration to run before going live.

   Usage: node scripts/seed.js [--reset] */
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

const fs = require("fs");
const path = require("path");
const {createRequire} = require("module");
const fromFunctions = createRequire(path.join(__dirname, "../functions/index.js"));
const {initializeApp} = fromFunctions("firebase-admin/app");
const {getAuth} = fromFunctions("firebase-admin/auth");
const {getFirestore} = fromFunctions("firebase-admin/firestore");
const {DEFAULT_MONEY} = require("../functions/golf-math");

const PROJECT = "demo-golf";
const LIVE = "https://firestore.googleapis.com/v1/projects/golf-bet-tracker-cba58/databases/(default)/documents";
const LIVE_KEY = "AIzaSyC1y2xdbl6GPq3nNhufw0H9t699hDNPDk0"; // public web key, as in the app
const config = JSON.parse(fs.readFileSync(path.join(__dirname, "seed-accounts.json"), "utf8"));

initializeApp({projectId: PROJECT});
const auth = getAuth();
const db = getFirestore();

function decode(v) {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
  if ("mapValue" in v) return fields(v.mapValue.fields || {});
  return null;
}
const fields = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

async function readLive(collection) {
  const out = [];
  let token = "";
  do {
    const res = await fetch(`${LIVE}/${collection}?pageSize=300&key=${LIVE_KEY}${token ? `&pageToken=${token}` : ""}`);
    if (!res.ok) throw new Error(`Could not read ${collection}: ${res.status}`);
    const json = await res.json();
    (json.documents || []).forEach((d) => out.push({id: d.name.split("/").pop(), ...fields(d.fields || {})}));
    token = json.nextPageToken || "";
  } while (token);
  return out;
}

const courseKey = (name) => String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

async function main() {
  const existing = await auth.listUsers(1);
  if (existing.users.length) {
    if (!process.argv.includes("--reset")) {
      console.log("The test copy already has data. Run with --reset to wipe it and start over.");
      return;
    }
    await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {method: "DELETE"});
    await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, {method: "DELETE"});
  }

  const [players, rounds, courses] = await Promise.all(["players", "rounds", "courses"].map(readLive));
  const byName = (name) => players.find((p) => p.name.trim().toLowerCase() === String(name || "").toLowerCase());

  const accounts = [];
  for (const a of config.accounts) {
    const user = await auth.createUser({email: a.email, password: a.password, displayName: a.displayName});
    await db.doc(`users/${user.uid}`).set({displayName: a.displayName, scorecardName: "", createdAt: new Date().toISOString()});
    if (a.appAdmin) await db.doc(`admins/${user.uid}`).set({});
    accounts.push({...a, uid: user.uid, player: byName(a.playerName)});
  }
  const owner = accounts.find((a) => a.appAdmin);

  const group = db.doc("groups/lake");
  const playerOf = {};
  accounts.forEach((a) => {
    playerOf[a.uid] = a.player ? a.player.id : db.collection("_").doc().id;
  });
  await group.set({
    name: config.groupName, createdBy: owner.uid, adminIds: [owner.uid],
    memberIds: accounts.map((a) => a.uid), playerOf, money: DEFAULT_MONEY, inviteCode: config.inviteCode,
  });
  for (const p of players) {
    const account = accounts.find((a) => a.player && a.player.id === p.id);
    await group.collection("players").doc(p.id).set({name: p.name, scorecardName: "", uid: account ? account.uid : null, claimUid: null});
  }
  for (const a of accounts.filter((x) => !x.player)) {
    await group.collection("players").doc(playerOf[a.uid]).set({name: a.displayName, scorecardName: "", uid: a.uid, claimUid: null});
  }

  const event = config.event;
  const noDotsIds = (config.notPlayingDots || []).map(byName).filter(Boolean).map((p) => p.id);
  const eventPlayers = {};
  rounds.filter((r) => r.date >= event.start && r.date <= event.end).forEach((r) => r.playerIds.forEach((pid) => {
    const p = players.find((x) => x.id === pid);
    if (!p) return;
    const account = accounts.find((a) => a.player && a.player.id === pid);
    eventPlayers[pid] = {name: p.name, scorecardName: "", uid: account ? account.uid : null, claimUid: null, noDots: noDotsIds.includes(pid)};
  }));
  await db.doc("events/seed-event").set({
    name: event.name, start: event.start, end: event.end, ownerId: owner.uid, groupId: "lake",
    memberUids: [owner.uid], playerOf: {}, players: eventPlayers, money: DEFAULT_MONEY, inviteCode: "EVENT2",
  });

  for (const c of courses) {
    const {id, ...data} = c;
    await db.doc(`courses/${id}`).set({city: "", state: "", ...data, createdBy: owner.uid});
  }

  const noDots = (config.notPlayingDots || []).map(byName).filter(Boolean).map((p) => p.id);
  let team = 0;
  let personal = 0;
  for (const r of rounds) {
    const {id, ...data} = r;
    const base = {
      ...data, ownerId: owner.uid, courseId: courseKey(data.course), tee: "",
      complete: data.complete !== false, deletedAt: null, sharedGroupId: null,
    };
    // A one-player round belonging to the owner becomes their personal round.
    const solo = data.playerIds.length === 1 && owner.player && data.playerIds[0] === owner.player.id;
    if (solo) {
      personal++;
      await db.doc(`rounds/${id}`).set({
        ...base, type: "personal", groupId: null, eventId: null,
        playerIds: [owner.uid], roundPlayers: [{id: owner.uid, name: owner.displayName}],
        scores: {[owner.uid]: data.scores[owner.player.id]},
      });
      continue;
    }
    team++;
    const inEvent = data.date >= event.start && data.date <= event.end;
    const scores = {...data.scores};
    if (inEvent) {
      noDots.filter((pid) => scores[pid]).forEach((pid) => {
        scores[pid] = {...scores[pid], noDots: true};
      });
    }
    await db.doc(`rounds/${id}`).set({
      ...base, type: "team", groupId: "lake", eventId: inEvent ? "seed-event" : null, money: DEFAULT_MONEY, scores,
    });
  }
  console.log(`Seeded ${accounts.length} accounts, ${players.length} players, ${team} team rounds, ${personal} personal rounds, ${courses.length} courses.`);
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
