/* Permission tests for groups, who sees what, events and guests, against the
   private local copy. Run in the app's page (console) with:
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
    // A browser only keeps a few connections per address, so each user gets their own.
    d.useEmulator({Friend: "localhost", Stranger: "127.0.0.2"}[label] || "127.0.0.1", 8080);
    const cred = await a.createUserWithEmailAndPassword(`${label}${stamp}@example.test`, pass);
    const id = cred.user.uid;
    await d.doc("users/" + id).set({displayName: label, scorecardName: ""});
    await d.doc("players/" + id).set({name: label, scorecardName: "", uid: id, ownerId: id, claimUid: null, viewerIds: [id]});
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
  // The server updates "who can see this" a moment after a write.
  const until = async (work) => {
    for (let i = 0; i < 40; i++) {
      try {
        if (await work()) return;
      } catch (e) {/* not visible yet */}
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("timed out");
  };
  const canRead = (who, path) => until(async () => (await who.d.doc(path).get({source: "server"})).exists);
  const mine = (who, col) => who.d.collection(col).where("viewerIds", "array-contains", who.id).get({source: "server"});

  const guest = "guest-" + stamp;
  const guestDoc = {name: "Gus", scorecardName: "", uid: null, ownerId: host.id, claimUid: null, viewerIds: [host.id]};
  await allowed("add a guest", () => host.d.doc("players/" + guest).set(guestDoc));
  await denied("cannot add a guest owned by someone else", () => host.d.doc("players/x" + stamp).set({...guestDoc, ownerId: friend.id}));
  await denied("cannot choose who sees a guest", () => host.d.doc("players/y" + stamp).set({...guestDoc, viewerIds: [host.id, friend.id]}));
  await denied("stranger cannot read the guest", () => stranger.d.doc("players/" + guest).get());

  const team = {
    type: "team", ownerId: host.id, viewerIds: [host.id], deletedAt: null, eventId: null, date: "2026-12-02",
    course: "ZZ_TEST_DELETE_ME", complete: true, money: DEFAULT_MONEY, noDots: [],
    playerIds: [host.id, guest], roundPlayers: [{id: host.id, name: "Host"}, {id: guest, name: "Gus"}],
    scores: {[host.id]: {gross: 72, team: 1}, [guest]: {gross: 90, team: 2}},
  };
  const r1 = "r-" + stamp;
  const solo = "s-" + stamp;
  const hidden = "h-" + stamp;
  const personal = {...team, type: "personal", private: false, playerIds: [host.id], roundPlayers: [{id: host.id, name: "Host"}], scores: {[host.id]: {gross: 80}}};
  delete personal.money;
  await allowed("start a team round", () => host.d.doc("rounds/" + r1).set(team));
  await allowed("save a personal round", () => host.d.doc("rounds/" + solo).set(personal));
  await allowed("save a private personal round", () => host.d.doc("rounds/" + hidden).set({...personal, private: true}));
  await denied("cannot choose who sees a round", () => host.d.doc("rounds/v" + stamp).set({...team, viewerIds: [host.id, stranger.id]}));
  await denied("stranger cannot read a round", () => stranger.d.doc("rounds/" + r1).get());
  await denied("friend cannot read it before joining a group", () => friend.d.doc("rounds/" + r1).get());

  const {gid} = await host.call("createGroup", {name: "ZZ_TEST_DELETE_ME"});
  const code = (await host.d.doc("groups/" + gid).get()).data().inviteCode;
  await allowed("friend joins the group", () => friend.call("join", {code}));
  await allowed("group member sees a past team round", () => canRead(friend, "rounds/" + r1));
  await allowed("group member sees a past personal round", () => canRead(friend, "rounds/" + solo));
  await allowed("group member sees the guest", () => canRead(friend, "players/" + guest));
  await denied("private round stays private", () => friend.d.doc("rounds/" + hidden).get());
  await allowed("member lists rounds they can see", async () => {
    const ids = (await mine(friend, "rounds")).docs.map((d) => d.id);
    if (!ids.includes(r1) || ids.includes(hidden)) throw new Error(ids.join());
  });
  await denied("member cannot change a round they were not in", () => friend.d.doc("rounds/" + r1).update({[`scores.${guest}.gross`]: 60}));
  await denied("member cannot remove it", () => friend.d.doc("rounds/" + r1).update({deletedAt: new Date().toISOString()}));
  await denied("member cannot delete it", () => friend.d.doc("rounds/" + r1).delete());
  await denied("stranger still cannot read it", () => stranger.d.doc("rounds/" + r1).get());

  const live = "l-" + stamp;
  await friend.d.doc("rounds/" + live).set({...team, ownerId: friend.id, viewerIds: [friend.id], complete: false, scores: {}, playerIds: [friend.id, host.id]});
  const union = firebase.firestore.FieldValue.arrayUnion;
  const mate = "m-" + stamp;
  await friend.d.doc("rounds/" + live).update({playerIds: union(mate), [`scores.${mate}`]: {gross: 0}, ownCard: [friend.id]});
  await allowed("a player scores their own card", () => host.d.doc("rounds/" + live).update({[`scores.${host.id}`]: {gross: 44}, ownCard: union(host.id)}));
  await denied("cannot change another card", () => host.d.doc("rounds/" + live).update({[`scores.${mate}.gross`]: 50}));
  await denied("cannot take on a card someone keeps themself", () => host.d.doc("rounds/" + live).update({[`keeps.${host.id}`]: union(friend.id), [`scores.${friend.id}.gross`]: 99}));
  await denied("cannot say someone else keeps their own", () => host.d.doc("rounds/" + live).update({ownCard: union(mate)}));
  await allowed("takes on a card nobody is keeping", () => host.d.doc("rounds/" + live).update({[`keeps.${host.id}`]: union(mate)}));
  await allowed("and scores it", () => host.d.doc("rounds/" + live).update({[`scores.${mate}.gross`]: 50}));
  await denied("a player cannot complete the round", () => host.d.doc("rounds/" + live).update({complete: true}));
  await denied("a player cannot drop someone", () => host.d.doc("rounds/" + live).update({playerIds: [host.id]}));
  await allowed("whoever started it can fix any card", () => friend.d.doc("rounds/" + live).update({[`scores.${host.id}.gross`]: 40}));
  await denied("a player cannot change money", () => host.d.doc("rounds/" + live).update({"money.buyIn": 50}));
  await denied("a player cannot remove it", () => host.d.doc("rounds/" + live).update({deletedAt: new Date().toISOString()}));
  const open = "o-" + stamp;
  await friend.d.doc("rounds/" + open).set({...team, ownerId: friend.id, viewerIds: [friend.id], complete: false, scores: {}, playerIds: [friend.id], roundPlayers: [], ownCard: [friend.id], keeps: {}});
  await allowed("group member joins a round in progress", async () => {
    await canRead(host, "rounds/" + open);
    await host.call("joinRound", {roundId: open});
    const d = (await host.d.doc("rounds/" + open).get({source: "server"})).data();
    if (!d.playerIds.includes(host.id) || !d.ownCard.includes(host.id)) throw new Error("not added");
  });
  await denied("stranger cannot join it", () => stranger.call("joinRound", {roundId: open}));
  await friend.d.doc("rounds/" + live).update({complete: true});
  await allowed("a player fixes their own finished score", () => canRead(host, "rounds/" + live).then(() => host.d.doc("rounds/" + live).update({[`scores.${host.id}.gross`]: 71})));
  await denied("a player cannot change another score", () => host.d.doc("rounds/" + live).update({[`scores.${friend.id}.gross`]: 60}));
  await allowed("whoever started it removes it", () => friend.d.doc("rounds/" + live).update({deletedAt: new Date().toISOString()}));

  await allowed("ask to claim a guest", () => friend.call("requestClaim", {playerId: guest}));
  await denied("cannot approve own claim", () => friend.call("claimDecision", {playerId: guest, approve: true}));
  await allowed("whoever added the guest approves", () => host.call("claimDecision", {playerId: guest, approve: true}));
  const moved = (await host.d.doc("rounds/" + r1).get({source: "server"})).data();
  check("guest history moved to the claimer", moved.playerIds.includes(friend.id) && !moved.playerIds.includes(guest) && moved.scores[friend.id].gross === 90);

  const eid = "ev-" + stamp;
  const ecode = "Z" + String(stamp).slice(-5);
  const event = {
    name: "ZZ_TEST_DELETE_ME", start: "2026-12-01", end: "2026-12-03", ownerId: host.id, memberUids: [host.id], viewerIds: [host.id],
    inviteCode: ecode, money: DEFAULT_MONEY, players: {[host.id]: {name: "Host", uid: host.id, noDots: false}},
  };
  await allowed("create an event", () => host.d.doc("events/" + eid).set(event));
  await allowed("group member sees the event", () => canRead(friend, "events/" + eid));
  await denied("group member cannot edit it", () => friend.d.doc("events/" + eid).update({name: "Hacked"}));
  await denied("stranger cannot read it", () => stranger.d.doc("events/" + eid).get());
  const inEvent = "e-" + stamp;
  await host.d.doc("rounds/" + inEvent).set({...team, eventId: eid, complete: false, scores: {}, playerIds: [host.id], roundPlayers: []});
  await allowed("outsider joins by event code", () => stranger.call("join", {code: ecode}));
  await allowed("event member sees its rounds", () => canRead(stranger, "rounds/" + inEvent));
  await allowed("event member takes on a card in its live round", () => stranger.d.doc("rounds/" + inEvent).update({[`keeps.${stranger.id}`]: union(host.id), [`scores.${host.id}`]: {gross: 70}}));
  await allowed("event member adds a guest", () => stranger.call("eventAddGuest", {eid, name: "Another"}));
  await allowed("owner adds an account player", async () => {
    await host.d.doc("events/" + eid).update({[`players.${friend.id}`]: {name: "Friend", uid: friend.id, noDots: false}});
    await until(async () => (await host.d.doc("events/" + eid).get({source: "server"})).data().memberUids.includes(friend.id));
  });
  await allowed("creator deletes the event", () => host.call("deleteEvent", {eid}));

  await allowed("member leaves the group", () => friend.call("leaveGroup", {gid}));
  await allowed("they lose sight of rounds they were not in", () => until(async () => {
    try {
      await friend.d.doc("rounds/" + solo).get({source: "server"});
      return false;
    } catch (e) {
      return e.code === "permission-denied";
    }
  }));
  await allowed("they keep rounds they played in", () => canRead(friend, "rounds/" + r1));

  await allowed("player removes self from a round", () => friend.call("removeMeFromRound", {roundId: r1}));
  await allowed("deletes account", () => friend.call("deleteAccount"));
  const after = (await host.d.doc("rounds/" + live).get({source: "server"})).data();
  check("deleted player erased from rounds", !JSON.stringify(after).includes("Friend") && !after.playerIds.includes(friend.id));
  check("other player keeps their score", after.scores[host.id].gross === 71);
  await stranger.call("deleteAccount");
  await allowed("last account deletes", () => host.call("deleteAccount"));
  await host.d.terminate();
  await friend.d.terminate();
  await stranger.d.terminate();

  return {passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass)};
})();
