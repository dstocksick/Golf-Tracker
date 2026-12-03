/* Who can see each round, event and player. Groups only connect people: the
   server keeps a viewerIds list on every document and the rules just check it. */
const {getFirestore} = require("firebase-admin/firestore");

const db = () => getFirestore();
const unique = (list) => [...new Set(list.filter(Boolean))];
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const chunks = (list) => Array.from({length: Math.ceil(list.length / 30)}, (_, i) => list.slice(i * 30, i * 30 + 30));

// The given people plus everyone who shares a group with any of them. Guest ids
// are in no group, so they add nothing.
async function withGroupmates(people) {
  const ids = unique(people);
  const out = [...ids];
  for (const part of chunks(ids)) {
    const groups = await db().collection("groups").where("memberIds", "array-contains-any", part).get();
    groups.docs.forEach((g) => out.push(...g.data().memberIds));
  }
  return unique(out);
}

async function roundViewers(round) {
  if (round.type === "personal" && round.private) return unique([round.ownerId]);
  const viewers = await withGroupmates([round.ownerId, ...(round.playerIds || [])]);
  if (!round.eventId) return viewers;
  const event = await db().doc(`events/${round.eventId}`).get();
  return unique([...viewers, ...((event.exists && event.data().memberUids) || [])]);
}

// Account holders on an event's player list are members of the event.
async function eventMembers(event) {
  const members = [...(event.memberUids || [])];
  for (const pid of Object.keys(event.players || {})) {
    if (event.players[pid].uid && !members.includes(pid)) members.push(pid);
  }
  return unique(members);
}

const eventViewers = (event, members) =>
  withGroupmates([event.ownerId, ...members, ...Object.keys(event.players || {})]);

async function playerViewers(player) {
  return unique([player.uid, ...(await withGroupmates([player.ownerId]))]);
}

// Each sync writes only when something differs, so triggers cannot loop.
async function syncRound(ref) {
  const snap = await ref.get();
  if (!snap.exists) return;
  const viewers = await roundViewers(snap.data());
  if (!same(snap.data().viewerIds || [], viewers)) await ref.update({viewerIds: viewers});
}

async function syncPlayer(ref) {
  const snap = await ref.get();
  if (!snap.exists) return;
  const viewers = await playerViewers(snap.data());
  if (!same(snap.data().viewerIds || [], viewers)) await ref.update({viewerIds: viewers});
}

async function syncEvent(ref) {
  const snap = await ref.get();
  if (!snap.exists) return;
  const event = snap.data();
  const members = await eventMembers(event);
  const viewers = await eventViewers(event, members);
  const update = {};
  if (!same(event.memberUids || [], members)) update.memberUids = members;
  if (!same(event.viewerIds || [], viewers)) update.viewerIds = viewers;
  if (!Object.keys(update).length) return;
  await ref.update(update);
  // Event members can see the event's rounds, so those follow.
  const rounds = await db().collection("rounds").where("eventId", "==", ref.id).get();
  for (const doc of rounds.docs) await syncRound(doc.ref);
}

// After a group gains or loses people: refresh everything that involves them.
async function syncPeople(uids) {
  const found = {events: new Map(), rounds: new Map(), players: new Map()};
  const add = async (col, query) => (await query.get()).docs.forEach((d) => found[col].set(d.id, d.ref));
  for (const part of chunks(unique(uids))) {
    await add("events", db().collection("events").where("memberUids", "array-contains-any", part));
    await add("events", db().collection("events").where("ownerId", "in", part));
    await add("rounds", db().collection("rounds").where("playerIds", "array-contains-any", part));
    await add("rounds", db().collection("rounds").where("ownerId", "in", part));
    await add("players", db().collection("players").where("ownerId", "in", part));
  }
  for (const ref of found.players.values()) await syncPlayer(ref);
  for (const ref of found.events.values()) await syncEvent(ref);
  for (const ref of found.rounds.values()) await syncRound(ref);
}

module.exports = {syncRound, syncEvent, syncPlayer, syncPeople};
