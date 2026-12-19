/* Closest-to-pin and greenie rules, checked against the same cases as
   FlagstickIQ-Mobile. Run with: node scripts/ctp-test.js */
const assert = require("node:assert/strict");
const gm = require("../functions/golf-math");

// Brian and Ron are Team 1, Dan and Kev Team 2. Hole 4 is a par 3.
function round(extra = {}, scores = {}) {
  const base = {
    u1: {team: 1, holes: Array(18).fill(4)},
    u2: {team: 1, holes: Array(18).fill(4)},
    u3: {team: 2, holes: Array(18).fill(4)},
    u4: {team: 2, holes: Array(18).fill(4)},
  };
  for (const [pid, s] of Object.entries(scores)) base[pid] = {...base[pid], ...s};
  return {type: "team", playerIds: ["u1", "u2", "u3", "u4"], money: {potOn: true}, scores: base, ...extra};
}

const tests = {
  "the later team's claim wins": () => {
    const r = round({teeOrder: [2, 1]}, {u1: {ctpHoles: [4]}, u3: {ctpHoles: [4]}});
    assert.equal(gm.closestOn(r, 4), "u1");
  },
  "reversing the order changes the winner": () => {
    const r = round({teeOrder: [1, 2]}, {u1: {ctpHoles: [4]}, u3: {ctpHoles: [4]}});
    assert.equal(gm.closestOn(r, 4), "u3");
  },
  "with no order, teams count in number order": () => {
    const r = round({}, {u1: {ctpHoles: [4]}, u3: {ctpHoles: [4]}});
    assert.deepEqual(gm.teeOffOrder(r), [1, 2]);
    assert.equal(gm.closestOn(r, 4), "u3");
  },
  "a team missing from the order tees off after it": () => {
    const r = round({teeOrder: [2]}, {u1: {ctpHoles: [4]}, u3: {ctpHoles: [4]}});
    assert.deepEqual(gm.teeOffOrder(r), [2, 1]);
    assert.equal(gm.closestOn(r, 4), "u1");
  },
  "teams with no players drop out of the order": () => {
    const r = round({teeOrder: [3, 2, 1]});
    assert.deepEqual(gm.teeOffOrder(r), [2, 1]);
  },
  "an unclaimed hole has no winner": () => {
    assert.equal(gm.closestOn(round(), 4), null);
  },
  "greenies come from the claims, ignoring typed counts": () => {
    const r = round({teeOrder: [2, 1]}, {
      u1: {ctpHoles: [4, 12], greenies: 5},
      u3: {ctpHoles: [4, 16]},
    });
    assert.deepEqual(gm.greeniesOf(r), {u1: 2, u3: 1});
  },
  "with no claims, typed greenies still count": () => {
    const r = round({}, {u2: {greenies: 2}});
    assert.deepEqual(gm.greeniesOf(r), {u2: 2});
  },
  "payouts use greenies from the claims": () => {
    const r = round({teeOrder: [2, 1]}, {u1: {ctpHoles: [4]}, u3: {ctpHoles: [4]}});
    const bets = gm.computeBets(r, gm.computeTeamResults(r));
    const brian = bets.rows.find((row) => row.pid === "u1");
    assert.equal(brian.greenie, 1); // 1 greenie x $0.25 x 4 players
    assert.match(bets.steps[2], /^Greenies: 1 ×/);
  },
  "closest-to-pin wins add dots": () => {
    const r = round({teeOrder: [2, 1]}, {
      u1: {ctpHoles: [4, 12], dots: 3},
      u3: {ctpHoles: [4]},
    });
    assert.deepEqual(gm.ctpDotsOf(r), {u1: 2});
    assert.equal(gm.totalDotsOf(r, "u1"), 5);
    assert.equal(gm.totalDotsOf(r, "u3"), 0);
  },
  "dot payouts settle on the totals": () => {
    const r = round({teeOrder: [2, 1]}, {u1: {ctpHoles: [4]}});
    const dots = gm.computeDots(r);
    assert.equal(dots.totals.u1, 1);
    assert.equal(dots.totals.u2, 0);
    // Brian is one dot ahead of each of the other three: 3 x $0.25.
    const owed = dots.settlements
        .filter((s) => s.owed === "u1")
        .reduce((sum, s) => sum + s.amount, 0);
    assert.equal(owed, 0.75);
  },
  "players out of the dots game get no dot money for a win": () => {
    const r = round({teeOrder: [2, 1], noDots: ["u1"]}, {u1: {ctpHoles: [4]}});
    assert.equal(gm.computeDots(r).totals.u1, undefined);
  },
  "with no claims, dots are as recorded": () => {
    const r = round({}, {u2: {dots: 4}});
    assert.deepEqual(gm.ctpDotsOf(r), {});
    assert.equal(gm.totalDotsOf(r, "u2"), 4);
  },
  "stoppedAfterOf and playsHole": () => {
    const r = round({}, {u1: {stoppedAfter: 11}});
    assert.equal(gm.stoppedAfterOf(r, "u1"), 11);
    assert.equal(gm.stoppedAfterOf(r, "u2"), null);
    assert.equal(gm.playsHole(r, "u1", 11), true);
    assert.equal(gm.playsHole(r, "u1", 12), false);
    assert.equal(gm.playsHole(r, "u2", 18), true);
  },
  "a stopped player is out of the dot game": () => {
    const r = round({}, {u1: {dots: 5, stoppedAfter: 11}, u2: {dots: 2}});
    const dots = gm.computeDots(r);
    assert.equal(dots.totals.u1, undefined);
    assert.equal(dots.totals.u2, 2);
    assert.ok(!dots.settlements.some((s) => s.owes === "u1" || s.owed === "u1"));
  },
  "a stopped player's closest to pin still wins the greenie": () => {
    const r = round({teeOrder: [2, 1]}, {u1: {ctpHoles: [4], stoppedAfter: 11}, u3: {ctpHoles: [4]}});
    assert.equal(gm.closestOn(r, 4), "u1");
    assert.deepEqual(gm.greeniesOf(r), {u1: 1});
  },
  "teammates carry the team after a stop": () => {
    const r = round({}, {u1: {holes: [...Array(11).fill(3), ...Array(7).fill(0)], stoppedAfter: 11}});
    const res = gm.computeTeamResults(r);
    assert.equal(res.complete, true);
    assert.equal(res.teams.find((t) => t.num === 1).total, 11 * 3 + 7 * 4);
  },
  "alone on a team, holes after the stop drop out": () => {
    const r = {type: "team", playerIds: ["u1", "u3"], scores: {
      u1: {team: 1, holes: [...Array(11).fill(4), ...Array(7).fill(0)], stoppedAfter: 11},
      u3: {team: 2, holes: Array(18).fill(4)},
    }};
    const res = gm.computeTeamResults(r);
    assert.equal(res.knownHolesCount, 11);
    assert.equal(res.complete, false);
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
