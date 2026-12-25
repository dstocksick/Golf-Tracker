/* Individual rounds: each player is a side, groups set the tee-off order.
   Run with: node scripts/individual-test.js */
const assert = require("node:assert/strict");
const gm = require("../functions/golf-math");

// Brian and Ron are Group 1, Dan and Kev Group 2. Every hole is a 4 unless
// a test changes it; hole 4 is the par 3 people claim.
function round(extra = {}, scores = {}) {
  const base = {
    u1: {team: 1, holes: Array(18).fill(4)},
    u2: {team: 1, holes: Array(18).fill(4)},
    u3: {team: 2, holes: Array(18).fill(4)},
    u4: {team: 2, holes: Array(18).fill(4)},
  };
  for (const [pid, s] of Object.entries(scores)) base[pid] = {...base[pid], ...s};
  return {
    type: "team", format: "individual", playerIds: ["u1", "u2", "u3", "u4"],
    roundPlayers: [{id: "u1", name: "Brian"}, {id: "u2", name: "Ron"}, {id: "u3", name: "Dan"}, {id: "u4", name: "Kev"}],
    money: {potOn: true, dotsOn: false}, scores: base, ...extra,
  };
}

// 18 holes of 4 with some holes changed: {hole number: strokes}.
function card(changes) {
  const holes = Array(18).fill(4);
  for (const [hole, strokes] of Object.entries(changes)) holes[hole - 1] = strokes;
  return holes;
}

const side = (res, pid) => res.teams.find((t) => t.pid === pid);

const tests = {
  "every player is a side of their own": () => {
    const res = gm.computeTeamResults(round());
    assert.equal(res.status, "ok");
    assert.equal(res.format, "individual");
    assert.deepEqual(res.teams.map((t) => t.pid), ["u1", "u2", "u3", "u4"]);
    assert.deepEqual(res.noTeam, []);
  },
  "a skin goes to the one lowest player": () => {
    const res = gm.computeTeamResults(round({}, {u1: {holes: card({1: 3})}}));
    assert.deepEqual(side(res, "u1").skins, [1]);
    assert.equal(res.tiedHoles, 17);
  },
  "a tied hole wins nothing and nothing carries over": () => {
    const res = gm.computeTeamResults(round({}, {u2: {holes: card({2: 3})}, u3: {holes: card({2: 3, 3: 3})}}));
    assert.deepEqual(side(res, "u2").skins, []);
    assert.deepEqual(side(res, "u3").skins, [3]);
  },
  "two players in the same group still play each other": () => {
    const res = gm.computeTeamResults(round({}, {u1: {holes: card({5: 3})}, u2: {holes: card({5: 5})}}));
    assert.deepEqual(side(res, "u1").skins, [5]);
  },
  "low score gets the refund": () => {
    const r = round({}, {u2: {holes: card({1: 3, 7: 3})}, u3: {holes: card({9: 3})}});
    const bets = gm.computeBets(r, gm.computeTeamResults(r));
    const row = (pid) => bets.rows.find((x) => x.pid === pid);
    assert.equal(row("u2").refund, 2);
    assert.equal(row("u3").refund, 0);
    assert.equal(bets.sum.payout, 20);
    assert.equal(bets.sum.net, 0);
    assert.ok(bets.steps[1].startsWith("Low score refund: Ron"));
    assert.ok(bets.rows.every((x) => x.team === null));
  },
  "a tie for low score pays no refund": () => {
    const r = round({}, {u1: {holes: card({1: 3})}, u3: {holes: card({2: 3})}});
    const bets = gm.computeBets(r, gm.computeTeamResults(r));
    assert.ok(bets.rows.every((x) => x.refund === 0));
    assert.equal(bets.steps[1], "Low score tied: no refund paid");
    assert.equal(bets.sum.payout, 20);
  },
  "a player who stopped drops out of the holes after the stop": () => {
    const kev = card({});
    for (let i = 9; i < 18; i++) kev[i] = 0;
    const r = round({}, {u4: {holes: kev, stoppedAfter: 9}, u1: {holes: card({12: 3})}});
    const res = gm.computeTeamResults(r);
    assert.equal(res.complete, true);
    assert.deepEqual(side(res, "u1").skins, [12]);
    assert.equal(side(res, "u4").stopped, true);
    assert.equal(side(res, "u4").total, 36);
  },
  "a player who stopped can't win low score": () => {
    const kev = card({1: 3});
    for (let i = 9; i < 18; i++) kev[i] = 0;
    const r = round({}, {u4: {holes: kev, stoppedAfter: 9}, u2: {holes: card({5: 3})}});
    const bets = gm.computeBets(r, gm.computeTeamResults(r));
    assert.equal(bets.rows.find((x) => x.pid === "u2").refund, 2);
    assert.equal(bets.rows.find((x) => x.pid === "u4").refund, 0);
  },
  "closest to pin follows the groups' tee-off order": () => {
    const r = round({teeOrder: [2, 1]}, {u1: {ctpHoles: [4]}, u3: {ctpHoles: [4]}});
    assert.equal(gm.closestOn(r, 4), "u1");
    assert.deepEqual(gm.greeniesOf(r), {u1: 1});
  },
  "unitWord and unitTag": () => {
    const r = round();
    assert.equal(gm.unitWord(r), "Group");
    assert.equal(gm.unitTag(r, "u3"), "G2");
    const t = round({format: undefined});
    assert.equal(gm.unitWord(t), "Team");
    assert.equal(gm.unitTag(t, "u3"), "T2");
  },
  "a team round is unchanged": () => {
    const r = round({format: undefined}, {u1: {holes: card({1: 3})}});
    const res = gm.computeTeamResults(r);
    assert.equal(res.format, "teams");
    assert.deepEqual(res.teams.map((t) => t.num), [1, 2]);
    assert.equal(res.teams[0].pid, undefined);
    assert.deepEqual(res.teams[0].skins, [1]);
    const bets = gm.computeBets(r, res);
    assert.ok(bets.steps[1].startsWith("Winning team refund: Team 1"));
  },
  "saved results keep pid and stopped": () => {
    const r = round({complete: true});
    const saved = gm.resultsToSave(r);
    assert.equal(saved.team.format, "individual");
    assert.equal(saved.team.teams[2].pid, "u3");
    assert.equal(saved.team.teams[2].stopped, false);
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
if (failed) process.exit(1);
