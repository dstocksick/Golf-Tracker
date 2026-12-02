/* Permission tests for events, no-group rounds and guests, against the private
   local copy. Run in the app's page (console) with:
     await (await fetch('/scripts/events-test.js')).text().then(eval)
   Safe on a copy that is in use: it only touches throwaway accounts and data
   it creates, and deletes those accounts when it finishes. */
(async () => {
  if (!LOCAL) throw new Error("Local test copy only");
  const results = window.testProgress = [];
  const check = (name, pass, extra) => results.push({name, pass: !!pass, ...(extra ? {extra} : {})});
  const allowed = async (name, work) => {
    try {
      await work();
      check(name, true);
    } catch (e) {
      check(name, false, e.code || e.message);
    }
  };
  const denied = async (name, work) => {
    try {
      await work();
      check(name, false, "was allowed");
    } catch (e) {
      check(name, e.code === "permission-denied" || e.api, e.code || e.message);
    }
  };
  const pass = "T-" + crypto.randomUUID();
  const stamp = Date.now();
  async function client(label) {
    const app = firebase.initializeApp(firebaseConfig, "t" + Math.random());
    const a = app.auth();
    a.useEmulator(`http://${location.hostname}:9099`, {disableWarnings: true});
    await a.setPersistence("none");
    const d = app.firestore();
    d.useEmulator(location.hostname, 8080);
    const cred = await a.createUserWithEmailAndPassword(`${label}${stamp}@example.test`, pass);
    const id = cred.user.uid;
    await d.doc("users/" + id).set({displayName: label, scorecardName: ""});
    const call = async (action, body) => {
      const resp = await fetch(FUNCTIONS_BASE + "/api", {
        method: "POST",
        headers: {"Content-Type": "application/json", "Authorization": "Bearer " + await cred.user.getIdToken()},
        body: JSON.stringify({action, ...(body || {})}),
      });
      const json = await resp.json();
      if (!resp.ok) throw Object.assign(new Error(json.error), {api: true});
      return json;
    };
    return {d, id, call};
  }

  const host = await client("Host");
  const friend = await client("Friend");
  const stranger = await client("Stranger");

  const eid = "ev-" + stamp;
  const code = "Z" + String(stamp).slice(-5);
  const guestPid = "guest-" + stamp;
  const event = {
    name: "ZZ_TEST_DELETE_ME", start: "2026-12-01", end: "2026-12-03", ownerId: host.id, groupId: null,
    memberUids: [host.id], playerOf: {[host.id]: host.id}, inviteCode: code, money: DEFAULT_MONEY,
    players: {[host.id]: {name: "Host", uid: host.id, noDots: false}, [guestPid]: {name: "Gus", uid: null, claimUid: null, noDots: true}},
  };
  await allowed("create an event with no group", () => host.d.doc("events/" + eid).set(event));
  await denied("cannot create an event with someone else as member", () => host.d.doc("events/x" + stamp).set({...event, memberUids: [host.id, friend.id]}));
  await denied("cannot file an event under a group I am not in", () => host.d.doc("events/y" + stamp).set({...event, groupId: "lake"}));
  await denied("stranger cannot read the event", () => stranger.d.doc("events/" + eid).get());
  await denied("stranger cannot add self to the event", () => stranger.d.doc("events/" + eid).update({memberUids: firebase.firestore.FieldValue.arrayUnion(stranger.id)}));

  const base = {
    type: "team", ownerId: host.id, groupId: null, sharedGroupId: null, deletedAt: null, eventId: eid,
    date: "2026-12-02", course: "ZZ_TEST_DELETE_ME", complete: false, money: DEFAULT_MONEY,
    playerIds: [host.id, guestPid], roundPlayers: [{id: host.id, name: "Host"}, {id: guestPid, name: "Gus"}], scores: {}, noDots: [guestPid],
  };
  const rid = "r-" + stamp;
  await allowed("start a no-group round in my event", () => host.d.doc("rounds/" + rid).set(base));
  await denied("stranger cannot start a round in the event", () => stranger.d.doc("rounds/s" + stamp).set({...base, ownerId: stranger.id}));
  await denied("stranger cannot read the round", () => stranger.d.doc("rounds/" + rid).get());
  await allowed("join by event code", () => friend.call("join", {code}));
  await allowed("joined player lists event rounds", () => friend.d.collection("rounds").where("eventId", "==", eid).get());
  const joined = (await friend.d.doc("events/" + eid).get()).data();
  const friendPid = joined.playerOf[friend.id];
  check("join created a player", joined.players[friendPid].uid === friend.id);
  await denied("joined player cannot edit the event", () => friend.d.doc("events/" + eid).update({name: "Hacked"}));
  await allowed("joined player scores in the live round", () => friend.d.doc("rounds/" + rid).update({[`scores.${guestPid}`]: {holes: Array(18).fill(5), gross: 90, team: 2}}));
  await denied("joined player cannot change money", () => friend.d.doc("rounds/" + rid).update({"money.buyIn": 50}));
  await denied("joined player cannot remove the round", () => friend.d.doc("rounds/" + rid).update({deletedAt: new Date().toISOString()}));
  await allowed("anyone in the event can add a guest", () => friend.call("eventAddGuest", {eid, name: "Another"}));
  await allowed("ask to claim a guest", () => friend.call("eventRequestClaim", {eid, playerId: guestPid}));
  await denied("cannot approve own claim", () => friend.call("eventClaimDecision", {eid, playerId: guestPid, approve: true}));

  await host.d.doc("rounds/" + rid).update({
    [`scores.${host.id}`]: {holes: Array(18).fill(4), gross: 72, team: 1}, complete: true, noDots: [],
  });
  await allowed("creator approves the claim", () => host.call("eventClaimDecision", {eid, playerId: guestPid, approve: true}));
  const moved = (await friend.d.doc("rounds/" + rid).get()).data();
  check("guest history moved to the claimer", moved.playerIds.includes(friendPid) && !moved.playerIds.includes(guestPid) && moved.scores[friendPid].gross === 90);
  await allowed("claimer fixes own finished score", () => friend.d.doc("rounds/" + rid).update({[`scores.${friendPid}.gross`]: 89}));
  await denied("claimer cannot change the host score", () => friend.d.doc("rounds/" + rid).update({[`scores.${host.id}.gross`]: 60}));

  const solo = "n-" + stamp;
  await allowed("start a round with no group and no event", () => stranger.d.doc("rounds/" + solo).set({...base, ownerId: stranger.id, eventId: null, playerIds: [], roundPlayers: [], noDots: []}));
  await denied("others cannot read it", () => host.d.doc("rounds/" + solo).get());
  await allowed("starter cancels it while empty", () => stranger.d.doc("rounds/" + solo).delete());

  await allowed("friend deletes their account", () => friend.call("deleteAccount"));
  const after = (await host.d.doc("rounds/" + rid).get()).data();
  const evAfter = (await host.d.doc("events/" + eid).get()).data();
  check("deleted player erased from round and event", !JSON.stringify(after).includes("Friend") && !evAfter.memberUids.includes(friend.id) && !JSON.stringify(evAfter.players).includes("Friend"));
  check("host score kept and round locked", after.scores[host.id].gross === 72 && after.locked === true);

  await allowed("creator deletes the event", () => host.call("deleteEvent", {eid}));
  await allowed("its round stays readable", async () => {
    if ((await host.d.doc("rounds/" + rid).get()).data().eventId !== null) throw new Error("eventId kept");
  });
  // A group of its own (never an existing one), to check member and admin rights.
  await host.call("deleteAccount");
  await stranger.call("deleteAccount");
  // The emulator allows only a few open connections per page, so close finished clients.
  await host.d.terminate();
  await friend.d.terminate();
  await stranger.d.terminate();

  // A group of its own (never an existing one), to check member and admin rights.
  const captain = await client("Captain");
  const mate = await client("Mate");
  const {gid} = await captain.call("createGroup", {name: "ZZ_TEST_DELETE_ME"});
  const gev = "gev-" + stamp;
  await allowed("create a group event", () => captain.d.doc("events/" + gev).set({...event, ownerId: captain.id, groupId: gid, memberUids: [captain.id], playerOf: {}, players: {}, inviteCode: "Y" + code.slice(1)}));
  const a = (await captain.d.doc("groups/" + gid).get()).data().playerOf[captain.id];
  const first = "o-" + stamp;
  await captain.d.doc("rounds/" + first).set({...base, ownerId: captain.id, groupId: gid, eventId: null, playerIds: [a], roundPlayers: [], noDots: []});
  await denied("outsider cannot read a group event", () => mate.d.doc("events/" + gev).get());
  await denied("outsider cannot read a group round", () => mate.d.doc("rounds/" + first).get());

  await mate.call("join", {code: (await captain.d.doc("groups/" + gid).get()).data().inviteCode});
  const b = (await captain.d.doc("groups/" + gid).get()).data().playerOf[mate.id];
  await allowed("group member lists group events", () => mate.d.collection("events").where("groupId", "==", gid).get());
  const gr = "g-" + stamp;
  await allowed("member starts a group round in the event", () => mate.d.doc("rounds/" + gr).set({...base, ownerId: mate.id, groupId: gid, eventId: gev, playerIds: [a, b], roundPlayers: [], noDots: []}));
  await allowed("members list group rounds", () => mate.d.collection("rounds").where("groupId", "==", gid).get());
  await allowed("members list event rounds", () => mate.d.collection("rounds").where("eventId", "==", gev).get());
  await captain.d.doc("rounds/" + first).update({playerIds: [a, b], scores: {[a]: {gross: 80}, [b]: {gross: 90}}, complete: true});
  await allowed("member fixes own finished score", () => mate.d.doc("rounds/" + first).update({[`scores.${b}.gross`]: 91}));
  await denied("member cannot change another score", () => mate.d.doc("rounds/" + first).update({[`scores.${a}.gross`]: 60}));
  await denied("member cannot remove a group round", () => mate.d.doc("rounds/" + first).update({deletedAt: new Date().toISOString()}));
  await denied("member cannot delete a group round", () => mate.d.doc("rounds/" + first).delete());
  await allowed("admin removes a group round", () => captain.d.doc("rounds/" + first).update({deletedAt: new Date().toISOString()}));
  await allowed("member removes self from a round", () => mate.call("removeMeFromRound", {roundId: gr}));
  await allowed("member deletes account", () => mate.call("deleteAccount"));
  await allowed("last member deletes account and group", () => captain.call("deleteAccount"));

  return {passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass)};
})();
