/* Actions that must not be left to the browser: group and event membership,
   guest claims, removing a player from past rounds and deleting an account. */
const {initializeApp, getApps} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore, FieldValue} = require("firebase-admin/firestore");
const {anonymizeRound} = require("./golf-math");
const {syncRound, syncEvent, syncPlayer, syncPeople} = require("./visibility");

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

// Everyone with an account is one player, with their user id as the player id.
async function ensurePlayer(uid) {
  const ref = db().doc(`players/${uid}`);
  const snap = await ref.get();
  if (snap.exists) return snap.data();
  const player = {...(await profileOf(uid)), uid, ownerId: uid, claimUid: null, viewerIds: [uid]};
  await ref.set(player);
  return player;
}

async function createGroup(uid, {name}) {
  const clean = String(name || "").trim().slice(0, 60);
  if (!clean) throw new ApiError("Give the group a name.");
  await ensurePlayer(uid);
  const ref = db().collection("groups").doc();
  await ref.set({name: clean, createdBy: uid, adminIds: [uid], memberIds: [uid], inviteCode: newInviteCode()});
  await syncPeople([uid]);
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
  const group = doc.data();
  if (group.memberIds.includes(uid)) return {id: doc.id, name: group.name, already: true};
  await ensurePlayer(uid);
  await doc.ref.update({memberIds: FieldValue.arrayUnion(uid)});
  await syncPeople([...group.memberIds, uid]);
  return {id: doc.id, name: group.name};
}

async function joinEventDoc(uid, doc) {
  const event = doc.data();
  if (event.memberUids.includes(uid)) return {id: doc.id, name: event.name, already: true};
  const me = await ensurePlayer(uid);
  const update = {memberUids: FieldValue.arrayUnion(uid)};
  if (!(event.players || {})[uid]) {
    update[`players.${uid}`] = {name: me.name, scorecardName: me.scorecardName || "", uid, noDots: false};
  }
  await doc.ref.update(update);
  await syncEvent(doc.ref);
  return {id: doc.id, name: event.name};
}

// Joining a round in progress that I can already see: a groupmate's, or my event's.
async function joinRound(uid, {roundId}) {
  const ref = db().doc(`rounds/${String(roundId || "-")}`);
  const me = await ensurePlayer(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const round = snap.exists ? snap.data() : null;
    if (!round || round.type !== "team" || !(round.viewerIds || []).includes(uid)) throw new ApiError("Round not found.", 404);
    if (round.complete !== false || round.deletedAt) throw new ApiError("That round is no longer in progress.");
    const update = {ownCard: FieldValue.arrayUnion(uid)};
    if (!round.playerIds.includes(uid)) {
      update.playerIds = FieldValue.arrayUnion(uid);
      update.roundPlayers = FieldValue.arrayUnion({id: uid, name: me.name});
    }
    tx.update(ref, update);
  });
  await syncRound(ref);
  return {};
}

/* ---------- events ---------- */
async function eventFor(eid) {
  const ref = db().doc(`events/${String(eid || "-")}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("Event not found.", 404);
  return {ref, id: snap.id, data: snap.data()};
}

async function requireEventManager(uid, event) {
  if (event.data.ownerId === uid || (await isAppAdmin(uid))) return;
  throw new ApiError("Only the person who created the event can do that.", 403);
}

async function eventAddGuest(uid, {eid, name, id}) {
  const event = await eventFor(eid);
  if (!event.data.memberUids.includes(uid) && !(await isAppAdmin(uid))) {
    throw new ApiError("You are not part of that event.", 403);
  }
  const clean = String(name || "").trim().slice(0, 30);
  if (!clean) throw new ApiError("Enter a name.");
  const pid = /^[A-Za-z0-9-]{8,64}$/.test(String(id || "")) ? String(id) : newId();
  if ((event.data.players || {})[pid]) return {id: pid};
  const ref = db().doc(`players/${pid}`);
  const existing = await ref.get();
  if (existing.exists && existing.data().uid) throw new ApiError("That player has an account.");
  if (!existing.exists) {
    await ref.set({name: clean, scorecardName: "", uid: null, ownerId: uid, claimUid: null, viewerIds: [uid]});
    await syncPlayer(ref);
  }
  await event.ref.update({[`players.${pid}`]: {name: clean, scorecardName: "", uid: null, noDots: false}});
  return {id: pid};
}

async function removeEventPlayer(uid, {eid, playerId}) {
  const event = await eventFor(eid);
  await requireEventManager(uid, event);
  if (!(event.data.players || {})[playerId]) return {};
  const update = {[`players.${playerId}`]: FieldValue.delete()};
  if (playerId !== event.data.ownerId) update.memberUids = FieldValue.arrayRemove(playerId);
  await event.ref.update(update);
  await syncEvent(event.ref);
  return {};
}

async function leaveEvent(uid, {eid}) {
  const event = await eventFor(eid);
  if (event.data.ownerId === uid) throw new ApiError("You created this event. Delete it instead.");
  await event.ref.update({memberUids: FieldValue.arrayRemove(uid), [`players.${uid}`]: FieldValue.delete()});
  await syncEvent(event.ref);
  return {};
}

async function removeEventDoc(ref) {
  const rounds = await db().collection("rounds").where("eventId", "==", ref.id).get();
  await ref.delete();
  for (const doc of rounds.docs) {
    await doc.ref.update({eventId: null});
    await syncRound(doc.ref);
  }
}

async function deleteEvent(uid, {eid}) {
  const event = await eventFor(eid);
  await requireEventManager(uid, event);
  await removeEventDoc(event.ref);
  return {};
}

/* ---------- guests claiming their history ---------- */
async function guestFor(playerId) {
  const ref = db().doc(`players/${String(playerId || "-")}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid) throw new ApiError("That player cannot be claimed.");
  return {ref, id: snap.id, data: snap.data()};
}

async function requestClaim(uid, {playerId, eid}) {
  const guest = await guestFor(playerId);
  let allowed = (guest.data.viewerIds || []).includes(uid);
  if (!allowed && eid) {
    const event = await eventFor(eid);
    allowed = !!(event.data.players || {})[playerId] && (event.data.viewerIds || []).includes(uid);
  }
  if (!allowed) throw new ApiError("That player cannot be claimed.", 403);
  if (guest.data.claimUid) throw new ApiError("Someone has already asked to be that player.");
  await ensurePlayer(uid);
  await guest.ref.update({claimUid: uid});
  return {};
}

// Moves every mention of one player id in a round to another.
function renameInRound(round, from, to) {
  return JSON.parse(JSON.stringify(round).split(JSON.stringify(from)).join(JSON.stringify(to)));
}

// Whoever added the guest decides. Approving moves the guest's rounds and events
// to the claimer's own player.
async function claimDecision(uid, {playerId, approve}) {
  const guest = await guestFor(playerId);
  if (guest.data.ownerId !== uid && !(await isAppAdmin(uid))) {
    throw new ApiError("Only the person who added that guest can do that.", 403);
  }
  const claimer = guest.data.claimUid;
  if (!claimer) throw new ApiError("That request is no longer open.");
  if (!approve) {
    await guest.ref.update({claimUid: null});
    return {};
  }
  const rounds = (await db().collection("rounds").where("playerIds", "array-contains", guest.id).get()).docs;
  if (rounds.some((d) => d.data().playerIds.includes(claimer))) {
    throw new ApiError("Both players are in the same round, so they cannot be merged.");
  }
  const events = (await db().collection("events").where(`players.${guest.id}.uid`, "==", null).get()).docs;
  const profile = await ensurePlayer(claimer);
  const batch = db().batch();
  rounds.forEach((doc) => {
    const next = renameInRound(doc.data(), guest.id, claimer);
    next.roundPlayers = (next.roundPlayers || []).map((p) => p.id === claimer ? {id: claimer, name: profile.name} : p);
    batch.set(doc.ref, next);
  });
  events.forEach((doc) => {
    const players = doc.data().players;
    const noDots = !!((players[claimer] || {}).noDots || players[guest.id].noDots);
    batch.update(doc.ref, {
      [`players.${guest.id}`]: FieldValue.delete(),
      [`players.${claimer}`]: {name: profile.name, scorecardName: profile.scorecardName || "", uid: claimer, noDots},
    });
  });
  batch.delete(guest.ref);
  await batch.commit();
  for (const doc of events) await syncEvent(doc.ref);
  for (const doc of rounds) await syncRound(doc.ref);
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

// Takes someone out of a group. Rounds stay as they are; only who can see them changes.
async function dropMember(group, memberUid) {
  const data = group.data;
  const others = data.memberIds.filter((id) => id !== memberUid);
  if (!others.length) {
    await group.ref.delete();
  } else {
    if (data.adminIds.length === 1 && data.adminIds[0] === memberUid) {
      throw new ApiError(`You are the only admin of ${data.name}. Make someone else an admin first.`);
    }
    await group.ref.update({memberIds: FieldValue.arrayRemove(memberUid), adminIds: FieldValue.arrayRemove(memberUid)});
  }
  await syncPeople(data.memberIds);
}

async function leaveGroup(uid, {gid}) {
  const group = await groupFor(gid);
  if (group.data.memberIds.includes(uid)) await dropMember(group, uid);
  return {};
}

async function removeMember(uid, {gid, memberUid}) {
  const group = await groupFor(gid);
  await requireGroupAdmin(uid, group);
  if (memberUid === uid) throw new ApiError("Use Leave group to remove yourself.");
  if (group.data.memberIds.includes(memberUid)) await dropMember(group, memberUid);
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
  if (!(snap.data().playerIds || []).includes(uid)) throw new ApiError("You are not in that round.");
  await eraseFromRound(ref, uid);
  await syncRound(ref);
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
  // A groupmate takes over the guests I added, so their history is not orphaned.
  const groupmates = [...new Set(groups.docs.flatMap((d) => d.data().memberIds))].filter((id) => id !== uid);
  const heir = groupmates[0] || null;
  const hasAccount = async (pid) => (await db().doc(`players/${pid}`).get()).data()?.uid === pid;

  // Team rounds: erase me, and hand on the ones I started that others played.
  const mine = new Map();
  for (const query of [
    db().collection("rounds").where("playerIds", "array-contains", uid),
    db().collection("rounds").where("ownerId", "==", uid),
  ]) (await query.get()).docs.forEach((d) => mine.set(d.id, d));
  for (const doc of mine.values()) {
    const r = doc.data();
    const others = (r.playerIds || []).filter((pid) => pid !== uid && !String(pid).startsWith("former-"));
    if (r.type === "personal" || (r.ownerId === uid && !others.length)) {
      await doc.ref.delete();
      continue;
    }
    await eraseFromRound(doc.ref, uid);
    if (r.ownerId === uid) {
      let next = heir;
      for (const pid of others) {
        if (await hasAccount(pid)) {
          next = pid;
          break;
        }
      }
      await doc.ref.update({ownerId: next});
    }
  }

  // Events: leave, then pass on or remove the ones I created.
  const events = new Map();
  for (const query of [
    db().collection("events").where("memberUids", "array-contains", uid),
    db().collection("events").where("ownerId", "==", uid),
  ]) (await query.get()).docs.forEach((d) => events.set(d.id, d));
  for (const doc of events.values()) {
    const data = doc.data();
    const next = data.memberUids.find((id) => id !== uid) || null;
    if (data.ownerId === uid && !next) {
      await removeEventDoc(doc.ref);
      continue;
    }
    await doc.ref.update({
      memberUids: FieldValue.arrayRemove(uid),
      [`players.${uid}`]: FieldValue.delete(),
      ownerId: data.ownerId === uid ? next : data.ownerId,
    });
    await syncEvent(doc.ref);
  }

  const guests = await db().collection("players").where("ownerId", "==", uid).get();
  for (const doc of guests.docs) {
    if (doc.id === uid) continue;
    if (heir) await doc.ref.update({ownerId: heir});
    else await doc.ref.delete();
  }
  const claims = await db().collection("players").where("claimUid", "==", uid).get();
  for (const doc of claims.docs) await doc.ref.update({claimUid: null});
  await db().doc(`players/${uid}`).delete();

  for (const doc of groups.docs) await dropMember({ref: doc.ref, data: doc.data()}, uid);
  if (groupmates.length) await syncPeople(groupmates);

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
  requestClaim, joinRound, eventAddGuest, removeEventPlayer, leaveEvent, deleteEvent,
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
