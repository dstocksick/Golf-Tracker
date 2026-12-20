/* Keeps a finished round's saved results in step with its scores, so the
   phone can show the same money as the web without doing the math itself. */
const {getFirestore} = require("firebase-admin/firestore");
const gm = require("./golf-math");

const db = () => getFirestore();

// `seen` is the round as the trigger saw it. Rounds never go back to live and
// never unlock, so when that copy has nothing to save, a fresh read won't
// either (a later write that does has its own trigger run). This keeps score
// saves during play from costing a transaction each.
async function syncResults(ref, seen) {
  if (seen && !gm.resultsToSave(seen)) return;
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const round = snap.data();
    const next = gm.resultsToSave(round);
    if (!next || gm.sameResults(round.results, next)) return;
    tx.update(ref, {results: next});
  });
}

module.exports = {syncResults};
