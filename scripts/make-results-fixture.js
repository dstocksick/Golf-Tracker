/* Writes the FlagstickIQ-Mobile test fixture for saved results: a completed
   round and the results the roundResults trigger would save for it, made by
   the real golf-math.js. Run it again whenever snapshotResults changes shape.

   Usage: node scripts/make-results-fixture.js [output path]
   Default output: ../FlagstickIQ-Mobile/test/support/results_fixture.json */
const fs = require("fs");
const path = require("path");
const gm = require("../functions/golf-math");

const out = path.resolve(process.argv[2] ||
  path.join(__dirname, "../../FlagstickIQ-Mobile/test/support/results_fixture.json"));

// Par 72 with par 3s on holes 4, 8, 12 and 16.
const par = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 3, 5, 4];

// Strokes over par for each hole.
const card = (overs) => overs.map((o, i) => par[i] + o);

const players = [
  // Team 1 wins.
  {id: "u-brian", name: "Brian", team: 1, overs: [0, 0, 1, 0, -1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, -1, 1], dotHoles: [5, 17]},
  {id: "u-stacy", name: "Stacy", team: 1, overs: [1, -1, 0, 1, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0], dotHoles: [2]},
  {id: "u-dan", name: "Dan", team: 2, overs: [0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], dotHoles: [4]},
  {id: "u-ron", name: "Ron", team: 2, overs: [1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0], dotHoles: []},
  // Chuck is out of the dot game.
  {id: "u-kev", name: "Kev", team: 3, overs: [1, 1, 0, 0, 0, 1, -1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 0], dotHoles: [7]},
  {id: "u-chuck", name: "Chuck", team: 3, overs: [2, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1], dotHoles: [], noDots: true},
  // Sam stopped scoring after hole 11; Dave carries Team 4.
  {id: "u-dave", name: "Dave", team: 4, overs: [0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 0, 0, 1], dotHoles: []},
  {id: "u-sam", name: "Sam", team: 4, overs: [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0], dotHoles: [9], stoppedAfter: 11},
];

const scores = {};
for (const p of players) {
  // A player who stopped has no scores after the stop: 0, as the web app saves it.
  const holes = card(p.overs).concat(Array(18 - p.overs.length).fill(0));
  // The web app keeps dots as 18 counts, one per hole; p.dotHoles lists the
  // holes with a dot, for easy reading above.
  const dotHoles = Array(18).fill(0);
  p.dotHoles.forEach((h) => dotHoles[h - 1]++);
  scores[p.id] = {team: p.team, holes, dotHoles, dots: p.dotHoles.length};
  if (p.noDots) scores[p.id].noDots = true;
  if (p.stoppedAfter !== undefined) scores[p.id].stoppedAfter = p.stoppedAfter;
}
// Closest to pin: Brian and Dan both claim hole 4; Team 1 tees off after
// Team 2, so Brian wins it. Kev wins hole 8. No one claims 12 or 16.
scores["u-brian"].ctpHoles = [4];
scores["u-dan"].ctpHoles = [4];
scores["u-kev"].ctpHoles = [8];

const round = {
  type: "team",
  complete: true,
  date: "2026-12-12",
  course: "Lake Course",
  courseId: "lake-course",
  tee: "White",
  ownerId: "u-brian",
  eventId: "lake-open-2026",
  deletedAt: null,
  playerIds: players.map((p) => p.id),
  roundPlayers: players.map((p) => ({id: p.id, name: p.name})),
  money: gm.DEFAULT_MONEY,
  teeOrder: [3, 2, 1, 4],
  scores,
};

const results = gm.resultsToSave(round);
if (!results || results.team.status !== "ok") throw new Error("The fixture round has no team results.");
if (gm.closestOn(round, 4) !== "u-brian") throw new Error("Expected Brian to win hole 4.");

const fixture = {
  about: "Made by Golf-Tracker scripts/make-results-fixture.js from the real golf-math.js. Do not edit by hand.",
  par,
  round,
  results,
};
fs.writeFileSync(out, JSON.stringify(fixture, null, 2) + "\n");
const t = results.team.teams.map((x) => `Team ${x.num} ${x.total} (${x.skins.length} skins)`).join(", ");
console.log(`Wrote ${out}\n${t}\nDots: ${results.dots.ids.length} players, ${results.dots.settlements.length} settlements`);
