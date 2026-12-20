/* The results saved on a finished round (Milestone 9).
   Run with: node scripts/results-test.js */
const assert = require("node:assert/strict");
const gm = require("../functions/golf-math");

// A completed round: u1 and u2 are Team 1, u3 and u4 Team 2. Hole 4 is a par 3.
function round(extra = {}, scores = {}) {
  const base = {
    u1: {team: 1, holes: Array(18).fill(4), dots: 3},
    u2: {team: 1, holes: [3, ...Array(17).fill(4)], dots: 1},
    u3: {team: 2, holes: Array(18).fill(5), dots: 0},
    u4: {team: 2, holes: Array(18).fill(4)},
  };
  for (const [pid, s] of Object.entries(scores)) base[pid] = {...base[pid], ...s};
  return {
    type: "team", complete: true, playerIds: ["u1", "u2", "u3", "u4"],
    par: [4, 4, 4, 3, ...Array(14).fill(4)], money: {potOn: true, dotsOn: true},
    scores: base, ...extra,
  };
}

// The same value with every object's keys in reverse order.
function reversed(v) {
  if (Array.isArray(v)) return v.map(reversed);
  if (v && typeof v === "object") {
    return Object.keys(v).reverse().reduce((o, k) => (o[k] = reversed(v[k]), o), {});
  }
  return v;
}

const tests = {
  "a completed team round saves its snapshot": () => {
    const r = round();
    const saved = gm.resultsToSave(r);
    assert.deepEqual(saved, gm.plain(gm.snapshotResults(r)));
    assert.equal(saved.team.status, "ok");
    assert.ok(saved.bets);
    assert.deepEqual(saved.dots.ids, ["u1", "u2", "u3", "u4"]);
  },
  "live, removed, solo and locked rounds save nothing": () => {
    assert.equal(gm.resultsToSave(round({complete: false})), null);
    assert.equal(gm.resultsToSave(round({deletedAt: "2026-12-19T00:00:00Z"})), null);
    assert.equal(gm.resultsToSave(round({type: "personal"})), null);
    assert.equal(gm.resultsToSave(round({locked: true})), null);
    assert.equal(gm.resultsToSave(null), null);
  },
  "pot off makes bets null": () => {
    assert.equal(gm.resultsToSave(round({money: {potOn: false, dotsOn: true}})).bets, null);
  },
  "dots off leaves dots.ids empty": () => {
    const saved = gm.resultsToSave(round({money: {potOn: true, dotsOn: false}}));
    assert.deepEqual(saved.dots.ids, []);
    assert.deepEqual(saved.dots.settlements, []);
  },
  "a stopped player is out of the saved dots": () => {
    const saved = gm.resultsToSave(round({}, {u4: {stoppedAfter: 11}}));
    assert.ok(!saved.dots.ids.includes("u4"));
  },
  "the saved results hold nothing Firestore can't store": () => {
    const saved = gm.resultsToSave(round());
    const walk = (v, inArray) => {
      assert.notEqual(v, undefined);
      if (Array.isArray(v)) {
        assert.ok(!inArray, "array inside an array");
        v.forEach((x) => walk(x, true));
      } else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, false));
    };
    walk(saved, false);
  },
  "same results with keys in another order are the same": () => {
    const saved = gm.resultsToSave(round());
    assert.ok(gm.sameResults(saved, reversed(saved)));
  },
  "one changed score makes them differ": () => {
    const before = gm.resultsToSave(round());
    const after = gm.resultsToSave(round({}, {u3: {holes: [3, ...Array(17).fill(5)]}}));
    assert.ok(!gm.sameResults(before, after));
  },
  "a round with no saved results gets them": () => {
    const saved = gm.resultsToSave(round());
    assert.ok(!gm.sameResults(undefined, saved));
    assert.ok(!gm.sameResults(null, saved));
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    run();
    console.log("ok   " + name);
  } catch (e) {
    failed++;
    console.log("FAIL " + name + "\n     " + e.message);
  }
}
console.log(failed ? `${failed} failed` : "All passed");
process.exitCode = failed ? 1 : 0;
