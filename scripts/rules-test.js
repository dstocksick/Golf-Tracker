/* Permission and account tests against the private local copy. Run in the app's
   browser page (console) on a freshly seeded copy; it creates throwaway
   accounts and data, so reseed afterwards:  node scripts/seed.js --reset */
(async () => {
  if (!LOCAL) throw new Error("Local test copy only");
  const results = [];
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
      check(name, e.code === "permission-denied", e.code === "permission-denied" ? "" : e.message);
    }
  };

  async function client(email, displayName, create) {
    const app = firebase.initializeApp(firebaseConfig, "t" + Math.random());
    const a = app.auth();
    a.useEmulator(`http://${location.hostname}:9099`, {disableWarnings: true});
    await a.setPersistence("none");
    const d = app.firestore();
    d.useEmulator(location.hostname, 8080);
    // Test password from the local seed file; new accounts reuse it.
    const seed = await (await fetch("/scripts/seed-accounts.json", {cache: "no-store"})).json();
    const pass = seed.accounts[0].password;
    const cred = create ? await a.createUserWithEmailAndPassword(email, pass) : await a.signInWithEmailAndPassword(email, pass);
    const id = cred.user.uid;
    if (create) await d.doc("users/" + id).set({displayName, scorecardName: ""});
    const call = async (action, body) => {
      const resp = await fetch(FUNCTIONS_BASE + "/api", {
        method: "POST",
        headers: {"Content-Type": "application/json", "Authorization": "Bearer " + await cred.user.getIdToken()},
        body: JSON.stringify({action, ...(body || {})}),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error);
      return json;
    };
    return {d, id, call, app};
  }

  const stamp = Date.now();
  const admin = await client("admin@example.test");
  const ron = await client("member@example.test");
  const out = await client(`outsider${stamp}@example.test`, "Outsider", true);

  const adminPersonal = (await admin.d.collection("rounds").where("ownerId", "==", admin.id).where("type", "==", "personal").get()).docs[0];
  const lake = (await admin.d.collection("rounds").where("groupId", "==", "lake").get()).docs[0];

  await denied("outsider cannot read the group", () => out.d.doc("groups/lake").get());
  await denied("outsider cannot list group rounds", () => out.d.collection("rounds").where("groupId", "==", "lake").get());
  await denied("outsider cannot read a private round", () => out.d.doc("rounds/" + adminPersonal.id).get());
  await denied("member cannot read a private round", () => ron.d.doc("rounds/" + adminPersonal.id).get());
  await denied("nobody can make themselves app admin", () => out.d.doc("admins/" + out.id).set({}));
  await denied("cannot read another user profile", () => out.d.doc("users/" + admin.id).get());
  await denied("outsider cannot add self to group directly", () => out.d.doc("groups/lake").update({memberIds: firebase.firestore.FieldValue.arrayUnion(out.id)}));
  await denied("member cannot make self group admin", () => ron.d.doc("groups/lake").update({adminIds: firebase.firestore.FieldValue.arrayUnion(ron.id)}));
  await denied("member cannot change money rules", () => ron.d.doc("groups/lake").update({"money.buyIn": 100}));
  await denied("member cannot delete a team round", () => ron.d.doc("rounds/" + lake.id).delete());
  await denied("member cannot remove a team round", () => ron.d.doc("rounds/" + lake.id).update({deletedAt: new Date().toISOString()}));

  const group = (await ron.d.doc("groups/lake").get()).data();
  const ronPid = group.playerOf[ron.id];
  const danPid = group.playerOf[admin.id];
  const own = lake.data().playerIds.includes(ronPid);
  if (own) {
    await allowed("member can fix own score", () => ron.d.doc("rounds/" + lake.id).update({[`scores.${ronPid}.gross`]: lake.data().scores[ronPid].gross + 1}));
    await ron.d.doc("rounds/" + lake.id).update({[`scores.${ronPid}.gross`]: lake.data().scores[ronPid].gross});
  }
  await denied("member cannot change another score", () => ron.d.doc("rounds/" + lake.id).update({[`scores.${danPid}.gross`]: 60}));

  const courseDoc = (await out.d.collection("courses").get()).docs[0];
  await denied("cannot edit a course someone else added", () => out.d.doc("courses/" + courseDoc.id).update({name: "Hacked"}));
  await allowed("anyone can add a course", () => out.d.doc("courses/test-" + stamp).set({name: "Test", createdBy: out.id}));

  await denied("bad invite code is refused", () => out.call("joinGroup", {code: "NOPE00"}).catch((e) => {
    throw Object.assign(e, {code: "permission-denied"});
  }));
  await allowed("join with invite code", () => out.call("joinGroup", {code: "LAKE26"}));
  await allowed("new member can list group rounds", () => out.d.collection("rounds").where("groupId", "==", "lake").get());

  const outPid = (await out.d.doc("groups/lake").get()).data().playerOf[out.id];
  const base = {
    type: "team", ownerId: out.id, groupId: "lake", sharedGroupId: null, deletedAt: null, eventId: null,
    date: "2026-12-01", course: "Test", complete: false, money: DEFAULT_MONEY, playerIds: [], roundPlayers: [], scores: {},
  };
  const empty = out.d.doc("rounds/empty-" + stamp);
  await allowed("member can start a team round", () => empty.set(base));
  await allowed("starter can cancel an empty live round", () => empty.delete());

  // A finished round with the newcomer in it, then delete their account.
  const holes = (n) => Array(18).fill(n);
  const roundId = "gone-" + stamp;
  const ref = out.d.doc("rounds/" + roundId);
  await ref.set(base);
  await ref.update({
    playerIds: [outPid, ronPid, danPid],
    roundPlayers: [{id: outPid, name: "Outsider"}, {id: ronPid, name: "Ron"}, {id: danPid, name: "Dan"}],
    scores: {
      [outPid]: {holes: holes(3), gross: 54, team: 1, dots: 4},
      [ronPid]: {holes: holes(5), gross: 90, team: 2, dots: 10},
      [danPid]: {holes: holes(4), gross: 72, team: 2, dots: 6},
    },
    complete: true,
  });
  await denied("a client cannot lock results itself", () => ref.update({locked: true}));
  const before = (await ref.get()).data();
  const beforeRes = computeTeamResults(before);
  const beforeBets = computeBets(before, beforeRes);
  await denied("the only admin cannot delete their account", () => admin.call("deleteAccount").catch((e) => {
    throw Object.assign(e, {code: e.message.startsWith("Make someone else") ? "permission-denied" : "other"});
  }));
  await allowed("account deletion succeeds", () => out.call("deleteAccount"));
  const after = (await admin.d.doc("rounds/" + roundId).get()).data();
  check("deleted player scores erased", !after.scores[outPid] && !after.playerIds.includes(outPid));
  check("deleted player name erased", !JSON.stringify(after).includes("Outsider"));
  check("round locked", after.locked === true);
  const money = (rows, pid) => rows.find((r) => r.pid === pid).net;
  check("other players money unchanged", money(after.results.bets.rows, ronPid) === money(beforeBets.rows, ronPid) && money(after.results.bets.rows, danPid) === money(beforeBets.rows, danPid));
  check("other scores unchanged", after.scores[ronPid].gross === 90 && after.scores[danPid].gross === 72);
  check("profile erased", !(await admin.d.doc("users/" + out.id).get()).exists);
  await denied("members cannot edit a locked round", () => ron.d.doc("rounds/" + roundId).update({[`scores.${ronPid}.gross`]: 1}));

  // Claiming a guest player's history.
  const claimer = await client(`claimer${stamp}@example.test`, "Gerry", true);
  await claimer.call("joinGroup", {code: "LAKE26"});
  const guests = await claimer.d.collection("groups/lake/players").where("uid", "==", null).get();
  const guest = guests.docs.find((d) => d.data().name === "Gerald") || guests.docs[0];
  await allowed("member can ask to claim a guest", () => guest.ref.update({claimUid: claimer.id}));
  await denied("member cannot approve own claim", () => guest.ref.update({uid: claimer.id}));
  await allowed("admin approves the claim", () => admin.call("claimDecision", {gid: "lake", playerId: guest.id, approve: true}));
  check("claim linked to history", (await claimer.d.doc("groups/lake").get()).data().playerOf[claimer.id] === guest.id);

  await allowed("remove myself from a round", () => ron.call("removeMeFromRound", {roundId: lake.id}));

  return {passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass)};
})();
