/* The putts-and-penalties rule, checked against the same cases as
   FlagstickIQ-Mobile. Run with: node scripts/hole-test.js */
const assert = require("node:assert/strict");
const gm = require("../functions/golf-math");

const hole = (strokes, putts, penalty, par = 4) => ({strokes, putts, penalty, par});

const tests = {
  "putts that fit leave strokes alone": () => {
    const f = gm.fitHole(hole(5, 2, 0), {putts: 3});
    assert.deepEqual(f, {strokes: 5, putts: 3, penalty: 0, refused: null});
  },
  "a putt past the limit raises strokes": () => {
    const f = gm.fitHole(hole(5, 4, 0), {putts: 5});
    assert.equal(f.strokes, 6);
    assert.equal(f.putts, 5);
  },
  "blank strokes count as par, and stay blank when putts fit": () => {
    assert.equal(gm.fitHole(hole(null, null, null), {putts: 2}).strokes, null);
    assert.equal(gm.fitHole(hole(null, null, null), {putts: 4}).strokes, 5);
  },
  "a penalty past the limit is refused": () => {
    const f = gm.fitHole(hole(5, 4, 0), {penalty: 1});
    assert.equal(f.penalty, 0);
    assert.match(f.refused, /Add a stroke first: 5 strokes with 4 putts leave room for 0 penalties/);
  },
  "taking a penalty off is always allowed": () => {
    assert.equal(gm.fitHole(hole(3, 2, 2), {penalty: 1}).refused, null);
  },
  "fewer strokes bring putts down": () => {
    const f = gm.fitHole(hole(5, 3, 1), {strokes: 4});
    assert.deepEqual(f, {strokes: 4, putts: 2, penalty: 1, refused: null});
  },
  "strokes can't go below penalties + 1": () => {
    const f = gm.fitHole(hole(3, 0, 2), {strokes: 2});
    assert.equal(f.strokes, 3);
    assert.match(f.refused, /2 penalties need at least 3 strokes/);
  },
  "a hole in one: 1 stroke, 0 putts": () => {
    assert.deepEqual(gm.fitHole(hole(2, 1, 0, 3), {strokes: 1}),
        {strokes: 1, putts: 0, penalty: 0, refused: null});
  },
  "no more than 15 strokes": () => {
    assert.match(gm.fitHole(hole(15, 13, 1), {putts: 14}).refused, /15 strokes is the most/);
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
