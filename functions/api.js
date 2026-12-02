/* Actions that must not be left to the browser: group membership, invite codes,
   removing a player from past rounds and deleting an account. */
const {initializeApp, getApps} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore, FieldValue} = require("firebase-admin/firestore");
const {DEFAULT_MONEY, anonymizeRound} = require("./golf-math");

if (!getApps().length) initializeApp();
const db = () => getFirestore();

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function verifyUser(req) {
  const m = /^Bearer (.+)$/.exec(req.get("Authorization") || "");
  if (!m) throw new ApiError("Please sign in.", 401);
  try {
    return await getAuth().verifyIdToken(m[1]);
  } catch (e) {
    throw new ApiError("Your sign-in expired. Please sign in again.", 401);
  }
}

const newId = () => db().collection("_").doc().id;

function newInviteCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({length: 6}, () => letters[Math.floor(Math.random() * letters.length)]).join("");
}

async function profileOf(uid) {
  const snap = await db().doc(`users/${uid}`).get();
  const p = snap.exists ? snap.data() : {};
  return {name: p.displayName || "Player", scorecardName: p.scorecardName || ""};
}

async function isAppAdmin(uid) {
  return (await db().doc(`admins/${uid}`).get()).exists;
}

async function groupFor(gid) {
  const ref = db().doc(`groups/${String(gid || "-")}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("Group not found.", 404);
  return {ref, data: snap.data()};
}

async function requireGroupAdmin(uid, group) {
  if (!group.data.adminIds.includes(uid) && !(await isAppAdmin(uid))) {
    throw new ApiError("Only a group admin can do that.", 403);
  }
}

async function createGroup(uid, {name}) {
  const clean = String(name || "").trim().slice(0, 60);
  if (!clean) throw new ApiError("Give the group a name.");
  const ref = db().collection("groups").doc();
  const pid = newId();
  const me = await profileOf(uid);
  const batch = db().batch();
  batch.set(ref, {
    name: clean, createdBy: uid, adminIds: [uid], memberIds: [uid],
    playerOf: {[uid]: pid}, money: DEFAULT_MONEY, inviteCode: newInviteCode(),
  });
  batch.set(ref.collection("players").doc(pid), {...me, uid, claimUid: null});
  await batch.commit();
  return {gid: ref.id};
}

// One code box serves groups and events.
async function join(uid, {code}) {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) throw new ApiError("Enter an invite code.");
  const found = await db().collection("groups").where("inviteCode", "==", clean).limit(1).get();
  if (!found.empty) return {kind: "group", ...(await joinGroupDoc(uid, found.docs[0]))};
  const events = await db().collection("events").where("inviteCode", "==", clean).limit(1).get();
  if (!events.empty) return {kind: "event", ...(await joinEventDoc(uid, events.docs[0]))};
  throw new ApiError("That invite code was not found.", 404);
}

async function joinGroupDoc(uid, doc) {
  const ref = doc.ref;
  const group = doc.data();
  if (group.memberIds.includes(uid)) return {id: ref.id, name: group.name, already: true};
  const pid = newId();
  const batch = db().batch();
  batch.update(ref, {memberIds: FieldValue.arrayUnion(uid), [`playerOf.${uid}`]: pid});
  batch.set(ref.collection("players").doc(pid), {...(await profileOf(uid)), uid, claimUid: null});
  await batch.commit();
  return {id: ref.id, name: group.name};
}

async function joinEventDoc(uid, doc) {
  const ref = doc.ref;
  const event = doc.data();
  if (event.memberUids.includes(uid)) return {id: ref.id, name: event.name, already: true};
  const update = {memberUids: FieldValue.arrayUnion(uid)};
  // Someone already in the event's group keeps their group player.
  let pid = null;
  if (event.groupId) {
    const group = await db().doc(`groups/${event.groupId}`).get();
    pid = group.exists ? (group.data().playerOf || {})[uid] || null : null;
  }
  const me = await profileOf(uid);
  if (!pid) {
    pid = newId();
    update[`playerOf.${uid}`] = pid;
  }
  if (!(event.players || {})[pid]) update[`players.${pid}`] = {...me, uid, claimUid: null, noDots: false};
  await ref.update(update);
  return {id: ref.id, name: event.name};
}

/* ---------- events ---------- */
async function eventFor(eid) {
  const ref = db().doc(`events/${String(eid || "-")}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("Event not found.", 404);
  return {ref, id: snap.id, data: snap.data()};
}

async function eventGroup(event) {
  if (!event.data.groupId) return null;
  const snap = await db().doc(`groups/${event.data.groupId}`).get();
  return snap.exists ? snap.data() : null;
}

async function requireEventAccess(uid, event) {
  const group = await eventGroup(event);
  if (event.data.memberUids.includes(uid) || (group && group.memberIds.includes(uid)) || (await isAppAdmin(uid))) return group;
  throw new ApiError("You are not part of that event.", 403);
}

async function requireEventManager(uid, event) {
  const group = await eventGroup(event);
  if (event.data.ownerId === uid || (group && group.adminIds.includes(uid)) || (await isAppAdmin(uid))) return group;
  throw new ApiError("Only the person who created the event, or a group admin, can do that.", 403);
}

const pidInEvent = (event, group, uid) =>
  (group && (group.playerOf || {})[uid]) || (event.data.playerOf || {})[uid] || uid;

async function eventAddGuest(uid, {eid, name, id}) {
  const event = await eventFor(eid);
  await requireEventAccess(uid, event);
  const clean = String(name || "").trim().slice(0, 30);
  if (!clean) throw new ApiError("Enter a name.");
  const pid = /^[A-Za-z0-9-]{8,64}$/.test(String(id || "")) ? String(id) : newId();
  if ((event.data.players || {})[pid]) return {id: pid};
  await event.ref.update({[`players.${pid}`]: {name: clean, scorecardName: "", uid: null, claimUid: null, noDots: false}});
  return {id: pid};
}

async function eventRequestClaim(uid, {eid, playerId}) {
  const event = await eventFor(eid);
  await requireEventAccess(uid, event);
  const guest = (event.data.players || {})[playerId];
  if (!guest || guest.uid || guest.claimUid) throw new ApiError("That player cannot be claimed.");
  await event.ref.update({[`players.${playerId}.claimUid`]: uid});
  return {};
}

// Moves every mention of one player id in a round to another.
function renameInRound(round, from, to) {
  return JSON.parse(JSON.stringify(round).split(JSON.stringify(from)).join(JSON.stringify(to)));
}

// The guest's rounds in this event move to the claimer's own player.
async function eventClaimDecision(uid, {eid, playerId, approve}) {
  const event = await eventFor(eid);
  await requireEventManager(uid, event);
  const guest = (event.data.players || {})[playerId];
  if (!guest || guest.uid || !guest.claimUid) throw new ApiError("That request is no longer open.");
  if (!approve) {
    await event.ref.update({[`players.${playerId}.claimUid`]: null});
    return {};
  }
  const claimer = guest.claimUid;
  const group = await eventGroup(event);
  const own = pidInEvent(event, group, claimer);
  if (own === claimer && !event.data.memberUids.includes(claimer)) throw new ApiError("That person is no longer in the event.");
  const rounds = (await db().collection("rounds").where("eventId", "==", event.id).get()).docs;
  const theirs = rounds.filter((d) => (d.data().playerIds || []).includes(playerId));
  if (theirs.some((d) => d.data().playerIds.includes(own))) {
    throw new ApiError("Both players are in the same round, so they cannot be merged.");
  }
  const profile = await profileOf(claimer);
  const batch = db().batch();
  theirs.forEach((doc) => {
    const next = renameInRound(doc.data(), playerId, own);
    next.roundPlayers = next.roundPlayers.map((p) => p.id === own ? {id: own, name: profile.name} : p);
    batch.set(doc.ref, next);
  });
  const previous = (event.data.players || {})[own] || {};
  batch.update(event.ref, {
    [`players.${playerId}`]: FieldValue.delete(),
    [`players.${own}`]: {...profile, uid: claimer, claimUid: null, noDots: !!(previous.noDots || guest.noDots)},
  });
  await batch.commit();
  return {};
}

// Takes someone's account out of an event. Their player stays unless removed.
async function dropFromEvent(ref, data, memberUid) {
  const update = {memberUids: FieldValue.arrayRemove(memberUid), [`playerOf.${memberUid}`]: FieldValue.delete()};
  Object.entries(data.players || {}).forEach(([pid, p]) => {
    if (p.uid === memberUid) update[`players.${pid}.uid`] = null;
    if (p.claimUid === memberUid) update[`players.${pid}.claimUid`] = null;
  });
  await ref.update(update);
}

async function removeEventPlayer(uid, {eid, playerId}) {
  const event = await eventFor(eid);
  await requireEventManager(uid, event);
  const player = (event.data.players || {})[playerId];
  if (!player) return {};
  const update = {[`players.${playerId}`]: FieldValue.delete()};
  if (player.uid && player.uid !== event.data.ownerId) {
    update.memberUids = FieldValue.arrayRemove(player.uid);
    update[`playerOf.${player.uid}`] = FieldValue.delete();
  }
  await event.ref.update(update);
  return {};
}

async function leaveEvent(uid, {eid}) {
  const event = await eventFor(eid);
  if (event.data.ownerId === uid) throw new ApiError("You created this event. Delete it instead.");
  await dropFromEvent(event.ref, event.data, uid);
  return {};
}

async function removeEventDoc(ref) {
  const rounds = await db().collection("rounds").where("eventId", "==", ref.id).get();
  for (const doc of rounds.docs) await doc.ref.update({eventId: null});
  await ref.delete();
}

async function deleteEvent(uid, {eid}) {
  const event = await eventFor(eid);
  await requireEventManager(uid, event);
  await removeEventDoc(event.ref);
  return {};
}

// Admin approves or rejects a member's request to take over a guest player's history.
async function claimDecision(uid, {gid, playerId, approve}) {
  const group = await groupFor(gid);
  await requireGroupAdmin(uid, group);
  const players = group.ref.collection("players");
  const guestRef = players.doc(String(playerId || "-"));
  const guest = await guestRef.get();
  if (!guest.exists || !guest.data().claimUid || guest.data().uid) throw new ApiError("That request is no longer open.");
  const claimer = guest.data().claimUid;
  if (!approve) {
    await guestRef.update({claimUid: null});
    return {};
  }
  if (!group.data.memberIds.includes(claimer)) throw new ApiError("That person is no longer in the group.");
  const oldPid = (group.data.playerOf || {})[claimer];
  if (oldPid && oldPid !== playerId) {
    const used = await db().collection("rounds").where("groupId", "==", group.ref.id)
        .where("playerIds", "array-contains", oldPid).limit(1).get();
    if (!used.empty) throw new ApiError("They already have rounds in this group, so the two players cannot be merged automatically.");
  }
  const batch = db().batch();
  if (oldPid && oldPid !== playerId) batch.delete(players.doc(oldPid));
  batch.update(guestRef, {uid: claimer, claimUid: null});
  batch.update(group.ref, {[`playerOf.${claimer}`]: playerId});
  await batch.commit();
  return {};
}

async function setAdmin(uid, {gid, memberUid, admin}) {
  const group = await groupFor(gid);
  await requireGroupAdmin(uid, group);
  if (!group.data.memberIds.includes(memberUid)) throw new ApiError("Not a member of this group.");
  if (!admin && group.data.adminIds.length === 1 && group.data.adminIds[0] === memberUid) {
    throw new ApiError("A group needs at least one admin.");
  }
  await group.ref.update({adminIds: admin ? FieldValue.arrayUnion(memberUid) : FieldValue.arrayRemove(memberUid)});
  return {};
}

async function deleteGroupData(ref) {
  const rounds = await db().collection("rounds").where("groupId", "==", ref.id).get();
  for (const doc of rounds.docs) await doc.ref.delete();
  const shared = await db().collection("rounds").where("sharedGroupId", "==", ref.id).get();
  for (const doc of shared.docs) await doc.ref.update({sharedGroupId: null});
  const events = await db().collection("events").where("groupId", "==", ref.id).get();
  for (const doc of events.docs) await removeEventDoc(doc.ref);
  await db().recursiveDelete(ref);
}

// Takes someone out of a group. Their player stays as a guest so history is intact.
async function dropMember(group, memberUid) {
  const data = group.data;
  const others = data.memberIds.filter((id) => id !== memberUid);
  if (!others.length) {
    await deleteGroupData(group.ref);
    return;
  }
  if (data.adminIds.length === 1 && data.adminIds[0] === memberUid) {
    throw new ApiError(`You are the only admin of ${data.name}. Make someone else an admin first.`);
  }
  const mine = await group.ref.collection("players").where("uid", "==", memberUid).get();
  for (const doc of mine.docs) await doc.ref.update({uid: null});
  const claims = await group.ref.collection("players").where("claimUid", "==", memberUid).get();
  for (const doc of claims.docs) await doc.ref.update({claimUid: null});
  const shared = await db().collection("rounds").where("sharedGroupId", "==", group.ref.id)
      .where("ownerId", "==", memberUid).get();
  for (const doc of shared.docs) await doc.ref.update({sharedGroupId: null});
  await group.ref.update({
    memberIds: FieldValue.arrayRemove(memberUid),
    adminIds: FieldValue.arrayRemove(memberUid),
    [`playerOf.${memberUid}`]: FieldValue.delete(),
  });
}

async function leaveGroup(uid, {gid}) {
  const group = await groupFor(gid);
  if (!group.data.memberIds.includes(uid)) return {};
  if (group.data.memberIds.length === 1) {
    const rounds = await db().collection("rounds").where("groupId", "==", group.ref.id).limit(1).get();
    if (!rounds.empty) {
      throw new ApiError("You are the last member and the group has rounds. Invite someone and make them admin, or keep the group.");
    }
  }
  await dropMember(group, uid);
  return {};
}

async function removeMember(uid, {gid, memberUid}) {
  const group = await groupFor(gid);
  await requireGroupAdmin(uid, group);
  if (memberUid === uid) throw new ApiError("Use Leave group to remove yourself.");
  await dropMember(group, memberUid);
  return {};
}

async function eraseFromRound(ref, pid) {
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const round = snap.data();
    if (!(round.playerIds || []).includes(pid)) return;
    tx.update(ref, anonymizeRound(round, pid, `former-${newId()}`));
  });
}

async function removeMeFromRound(uid, {roundId}) {
  const ref = db().doc(`rounds/${String(roundId || "-")}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().type !== "team") throw new ApiError("Round not found.", 404);
  const {groupId, eventId, playerIds} = snap.data();
  let pid = groupId ? ((await groupFor(groupId)).data.playerOf || {})[uid] : null;
  if (!pid && eventId) {
    const event = await db().doc(`events/${eventId}`).get();
    pid = event.exists ? (event.data().playerOf || {})[uid] : null;
  }
  pid = pid || uid;
  if (!(playerIds || []).includes(pid)) throw new ApiError("You are not in that round.");
  await eraseFromRound(ref, pid);
  return {};
}

async function deleteAccount(uid, body, token) {
  // Requires a password entry moments ago, since this cannot be undone.
  if (Date.now() / 1000 - token.auth_time > 300) throw new ApiError("Enter your password again to confirm.", 401);
  const groups = await db().collection("groups").where("memberIds", "array-contains", uid).get();
  const blocked = groups.docs.map((d) => d.data()).filter((g) =>
    g.memberIds.length > 1 && g.adminIds.length === 1 && g.adminIds[0] === uid);
  if (blocked.length) {
    throw new ApiError(`Make someone else an admin first: ${blocked.map((g) => g.name).join(", ")}.`);
  }

  for (const doc of groups.docs) {
    const group = {ref: doc.ref, data: doc.data()};
    if (group.data.memberIds.length === 1) {
      await deleteGroupData(doc.ref);
      continue;
    }
    const pid = (group.data.playerOf || {})[uid];
    if (pid) {
      const rounds = await db().collection("rounds").where("groupId", "==", doc.id)
          .where("playerIds", "array-contains", pid).get();
      for (const r of rounds.docs) await eraseFromRound(r.ref, pid);
      await doc.ref.collection("players").doc(pid).delete();
    }
    await dropMember(group, uid);
    if (pid) {
      const events = await db().collection("events").where("groupId", "==", doc.id).get();
      for (const e of events.docs) {
        if ((e.data().players || {})[pid]) await e.ref.update({[`players.${pid}`]: FieldValue.delete()});
      }
    }
  }

  // Events: erase my player and rounds, then pass the event on or remove it.
  const events = await db().collection("events").where("memberUids", "array-contains", uid).get();
  for (const doc of events.docs) {
    const data = doc.data();
    const pid = (data.playerOf || {})[uid] || uid;
    const rounds = await db().collection("rounds").where("eventId", "==", doc.id)
        .where("playerIds", "array-contains", pid).get();
    for (const r of rounds.docs) await eraseFromRound(r.ref, pid);
    await dropFromEvent(doc.ref, data, uid);
    if ((data.players || {})[pid]) await doc.ref.update({[`players.${pid}`]: FieldValue.delete()});
    if (data.ownerId === uid) {
      const next = data.memberUids.find((id) => id !== uid);
      if (next) await doc.ref.update({ownerId: next});
      else if (!data.groupId) await removeEventDoc(doc.ref);
      else await doc.ref.update({ownerId: null});
    }
  }

  const own = await db().collection("rounds").where("ownerId", "==", uid).get();
  for (const doc of own.docs) {
    const r = doc.data();
    if (r.type === "personal" || (!r.groupId && !r.eventId)) await doc.ref.delete();
    else {
      if (!r.groupId && (r.playerIds || []).includes(uid)) await eraseFromRound(doc.ref, uid);
      await doc.ref.update({ownerId: null});
    }
  }
  const courses = await db().collection("courses").where("createdBy", "==", uid).get();
  for (const doc of courses.docs) await doc.ref.update({createdBy: null});
  const usage = await db().collection("usage").where("uid", "==", uid).get();
  for (const doc of usage.docs) await doc.ref.delete();
  await db().doc(`users/${uid}`).delete();
  await db().doc(`admins/${uid}`).delete();
  await getAuth().deleteUser(uid);
  return {};
}

const ACTIONS = {
  createGroup, join, claimDecision, setAdmin, leaveGroup,
  removeMember, removeMeFromRound, deleteAccount,
  eventAddGuest, eventRequestClaim, eventClaimDecision, removeEventPlayer, leaveEvent, deleteEvent,
};

async function handleApi(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({error: "Method not allowed"});
    return;
  }
  try {
    const token = await verifyUser(req);
    const body = req.body || {};
    const action = Object.prototype.hasOwnProperty.call(ACTIONS, body.action) && ACTIONS[body.action];
    if (!action) throw new ApiError("Unknown action.");
    res.json((await action(token.uid, body, token)) || {});
  } catch (e) {
    if (e instanceof ApiError) {
      res.status(e.status).json({error: e.message});
      return;
    }
    console.error(e);
    res.status(500).json({error: "Something went wrong. Please try again."});
  }
}

// Caps paid photo reads per person per day.
async function useDailyAllowance(uid, limit = 30) {
  const day = new Date().toISOString().slice(0, 10);
  const ref = db().doc(`usage/${uid}_${day}`);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = snap.exists ? snap.data().count : 0;
    if (count >= limit) throw new ApiError("Daily photo limit reached. Try again tomorrow.", 429);
    tx.set(ref, {uid, day, count: count + 1});
  });
}

module.exports = {handleApi, verifyUser, useDailyAllowance, ApiError};
