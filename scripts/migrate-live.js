/* One-time move of the v1.2 data (players, rounds, courses) to the layout with
   accounts, a group and an event. Scores are never rewritten; fields are added,
   and the owner's player id becomes their user id. All writes go in one atomic
   commit, so it either happens completely or not at all.

   Usage: node scripts/migrate-live.js <ownerUid> (--emulator <port> | --live) [--apply]
   Without --apply it only reports what it would do. Back up first. */
const {DEFAULT_MONEY} = require("../functions/golf-math");

const args = process.argv.slice(2);
const owner = args[0];
const live = args.includes("--live");
const port = args[args.indexOf("--emulator") + 1];
const apply = args.includes("--apply");
if (!/^[A-Za-z0-9]{20,}$/.test(owner || "") || live === args.includes("--emulator")) {
  console.error("Usage: node scripts/migrate-live.js <ownerUid> (--emulator <port> | --live) [--apply]");
  process.exit(1);
}

const OWNER_PLAYER = "Dan";
const GROUP_NAME = "The Lake Group";
const EVENT = {id: "lake-open-2026", name: "The 2026 Lake Open", start: "2026-09-30", end: "2026-10-03"};
const NO_DOTS = ["Chuck"];

const project = live ? "golf-bet-tracker-cba58" : "demo-golf";
const root = `projects/${project}/databases/(default)/documents`;
const base = live ? "https://firestore.googleapis.com/v1" : `http://127.0.0.1:${port}/v1`;
// The public web key, as in the app. The emulator takes "owner" to skip rules.
const key = live ? "key=AIzaSyC1y2xdbl6GPq3nNhufw0H9t699hDNPDk0" : "";
const headers = {"Content-Type": "application/json", ...(live ? {} : {Authorization: "Bearer owner"})};

async function list(collection) {
  const docs = [];
  let token = "";
  do {
    const res = await fetch(`${base}/${root}/${collection}?pageSize=300&${key}${token ? `&pageToken=${token}` : ""}`, {headers});
    if (!res.ok) throw new Error(`Could not read ${collection}: ${res.status}`);
    const json = await res.json();
    docs.push(...(json.documents || []));
    token = json.nextPageToken || "";
  } while (token);
  return docs;
}

// Plain values to Firestore's typed form.
function typed(v) {
  if (v === null) return {nullValue: null};
  if (typeof v === "boolean") return {booleanValue: v};
  if (typeof v === "string") return {stringValue: v};
  if (typeof v === "number") return Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v};
  if (Array.isArray(v)) return {arrayValue: {values: v.map(typed)}};
  return {mapValue: {fields: typedFields(v)}};
}
const typedFields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typed(v)]));

const idOf = (doc) => doc.name.split("/").pop();
const text = (doc, field) => (doc.fields[field] || {}).stringValue || "";
const listOf = (value) => ((value && value.arrayValue.values) || []).map((v) => v.stringValue);
const courseKey = (name) => String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const code = () => {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({length: 6}, () => letters[require("crypto").randomInt(letters.length)]).join("");
};

async function main() {
  for (const name of ["users", "admins", "groups", "events"]) {
    if ((await list(name)).length) throw new Error(`${name} already has documents. Has this already run?`);
  }
  const [players, rounds, courses] = await Promise.all(["players", "rounds", "courses"].map(list));
  const mine = players.filter((p) => text(p, "name") === OWNER_PLAYER);
  if (mine.length !== 1) throw new Error(`Expected exactly one player named ${OWNER_PLAYER}.`);
  const oldId = idOf(mine[0]);
  const noDots = players.filter((p) => NO_DOTS.includes(text(p, "name"))).map(idOf);
  if (noDots.length !== NO_DOTS.length) throw new Error("A not-playing-dots player was not found.");
  const courseIds = courses.map(idOf);

  const writes = [];
  // A new document must not exist yet; a changed one must not have moved since it was read.
  const create = (path, fields) => writes.push({update: {name: `${root}/${path}`, fields}, currentDocument: {exists: false}});
  const replace = (doc, fields) => writes.push({update: {name: doc.name, fields}, currentDocument: {updateTime: doc.updateTime}});

  create(`users/${owner}`, typedFields({displayName: OWNER_PLAYER, scorecardName: "", createdAt: new Date().toISOString()}));
  create(`admins/${owner}`, {});
  create("groups/lake", typedFields({name: GROUP_NAME, createdBy: owner, adminIds: [owner], memberIds: [owner], inviteCode: code()}));

  const playerFields = (p, uid) => ({
    ...p.fields,
    ...typedFields({scorecardName: "", uid, ownerId: owner, claimUid: null, viewerIds: [owner]}),
  });
  for (const p of players) {
    if (idOf(p) !== oldId) replace(p, playerFields(p, null));
  }
  create(`players/${owner}`, playerFields(mine[0], owner));
  writes.push({delete: mine[0].name, currentDocument: {updateTime: mine[0].updateTime}});

  for (const c of courses) {
    replace(c, {city: typed(""), state: typed(""), ...c.fields, createdBy: typed(owner)});
  }

  const eventPlayers = {};
  const counts = {team: 0, personal: 0, event: 0};
  for (const r of rounds) {
    const ids = listOf(r.fields.playerIds);
    const date = text(r, "date");
    const courseId = courseKey(text(r, "course"));
    if (!courseIds.includes(courseId)) throw new Error(`No course matches "${text(r, "course")}".`);
    // The owner's player id becomes their user id, in keys and values alike.
    const fields = JSON.parse(JSON.stringify(r.fields).split(JSON.stringify(oldId)).join(JSON.stringify(owner)));
    Object.assign(fields, typedFields({ownerId: owner, courseId, tee: "", deletedAt: null, viewerIds: [owner]}));
    if (!fields.complete) fields.complete = typed(true);

    if (ids.length === 1 && ids[0] === oldId) {
      counts.personal++;
      Object.assign(fields, typedFields({type: "personal", eventId: null, private: false, roundPlayers: [{id: owner, name: OWNER_PLAYER}]}));
    } else {
      counts.team++;
      const inEvent = date >= EVENT.start && date <= EVENT.end;
      Object.assign(fields, typedFields({type: "team", eventId: inEvent ? EVENT.id : null, money: DEFAULT_MONEY}));
      if (inEvent) {
        counts.event++;
        for (const pid of ids) {
          const p = players.find((x) => idOf(x) === pid);
          if (!p) continue;
          const id = pid === oldId ? owner : pid;
          eventPlayers[id] = {name: text(p, "name"), scorecardName: "", uid: pid === oldId ? owner : null, noDots: noDots.includes(pid)};
        }
        for (const pid of noDots) {
          const score = fields.scores.mapValue.fields[pid];
          if (score) score.mapValue.fields.noDots = typed(true);
        }
      }
    }
    replace(r, fields);
  }

  create(`events/${EVENT.id}`, typedFields({
    name: EVENT.name, start: EVENT.start, end: EVENT.end, ownerId: owner, memberUids: [owner], viewerIds: [owner],
    players: eventPlayers, money: DEFAULT_MONEY, inviteCode: code(),
  }));

  console.log(`${players.length} players, ${courses.length} courses, ${counts.team} team rounds (${counts.event} in the event), ` +
    `${counts.personal} personal rounds, ${Object.keys(eventPlayers).length} event players, ${writes.length} writes.`);
  if (!apply) {
    console.log("Dry run: nothing written. Add --apply to write.");
    return;
  }
  const res = await fetch(`${base}/${root}:commit?${key}`, {method: "POST", headers, body: JSON.stringify({writes})});
  if (!res.ok) throw new Error(`Nothing was written. ${res.status} ${(await res.text()).slice(0, 400)}`);
  console.log("Written.");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
