/* Scoring and money rules shared by the web app (<script src>) and the Cloud
   Functions (require). Pure functions only: no DOM, no database. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else Object.assign(root, api);
}(typeof self !== "undefined" ? self : this, function () {
  const DEFAULT_MONEY = {
    potOn: true, buyIn: 5, refund: 2,
    greeniesOn: true, greenie: 0.25,
    dotsOn: true, dot: 0.25,
  };

  // Money settings are copied onto a round when it is created, so later changes
  // to a group's values never rewrite past results.
  function moneyOf(round) {
    return Object.assign({}, DEFAULT_MONEY, (round && round.money) || {});
  }

  function roundName(round, pid) {
    const rp = (round.roundPlayers || []).find((p) => p.id === pid);
    return rp ? rp.name : "";
  }

  // Pairwise settlement of the difference in dots between every pair of players
  // who are in the dots game.
  // The last hole that counts for a player who stopped scoring (an injury,
  // say), or null if they're still playing. 0 means they stopped before
  // hole 1. FlagstickIQ-Mobile reads the same field: PlayerScore.stoppedAfter.
  function stoppedAfterOf(round, pid) {
    const raw = ((round.scores || {})[pid] || {}).stoppedAfter;
    return Number.isInteger(raw) && raw >= 0 && raw <= 18 ? raw : null;
  }

  // Whether a player's score on hole (1 to 18) is still wanted.
  function playsHole(round, pid, hole) {
    const last = stoppedAfterOf(round, pid);
    return last === null || hole <= last;
  }

  // Individual rounds: every player plays for themselves. scores.<id>.team
  // then holds the player's group, the players who tee off together, so
  // closest to pin and the tee-off order work as they do for teams.
  // FlagstickIQ-Mobile reads the same field: LiveRound.isIndividual.
  function isIndividual(round) {
    return !!round && round.format === "individual";
  }

  // What scores.<id>.team means in this round: "Team" or "Group".
  function unitWord(round) {
    return isIndividual(round) ? "Group" : "Team";
  }

  // "T2" or "G2", to show beside a name; "" when the player has none.
  function unitTag(round, pid) {
    const t = ((round.scores || {})[pid] || {}).team;
    if (!t) return "";
    return (isIndividual(round) ? "G" : "T") + t;
  }

  function computeDots(round) {
    const money = moneyOf(round);
    const totals = {};
    const out = round.noDots || [];
    // Out of the dot game: anyone on the round's noDots list, anyone whose
    // card says noDots, and anyone who stopped scoring (their dots are void).
    const ids = money.dotsOn ?
      (round.playerIds || []).filter((pid) => !out.includes(pid) &&
        !((round.scores || {})[pid] || {}).noDots &&
        stoppedAfterOf(round, pid) === null) :
      [];
    // Recorded dots plus closest-to-pin dots, worked out once for everyone.
    const ctp = ctpDotsOf(round);
    ids.forEach((pid) => {
      totals[pid] = (Number(((round.scores || {})[pid] || {}).dots) || 0) + (ctp[pid] || 0);
    });
    const settlements = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i];
        const b = ids[j];
        const diff = totals[a] - totals[b];
        if (diff === 0) continue;
        const amount = Math.abs(diff) * money.dot;
        if (diff > 0) settlements.push({owes: b, owed: a, amount});
        else settlements.push({owes: a, owed: b, amount});
      }
    }
    return {totals, settlements, ids};
  }

  function computeTeamResults(round) {
    const ids = round.playerIds || [];
    const individual = isIndividual(round);
    const holesOf = (pid) => (round.scores && round.scores[pid] && round.scores[pid].holes);

    // The sides that play for skins and the low score: teams, or in an
    // individual round each player on their own, numbered in playerIds order.
    const byTeam = {};
    const noTeam = [];
    ids.forEach((pid, i) => {
      const t = individual ? i + 1 : round.scores && round.scores[pid] && round.scores[pid].team;
      if (t) (byTeam[t] = byTeam[t] || []).push(pid);
      else noTeam.push(pid);
    });
    const nums = Object.keys(byTeam).map(Number).sort((a, b) => a - b);
    if (nums.length < 2) return {status: "no-teams"};

    // Whether side num still plays hole h (0 for hole 1). In an individual
    // round a player who stopped scoring drops out of the holes after their
    // stop. A team round keeps its rule: every team needs a score.
    const inPlay = (num, h) => !individual || byTeam[num].some((pid) => playsHole(round, pid, h + 1));

    // Per hole, per side: the lowest score among the side's players. A hole
    // only counts once every side still playing it has a score, so a live
    // round shows a partial result with the same logic that produces the
    // final one.
    const teamHoleLow = {};
    nums.forEach((num) => {
      teamHoleLow[num] = Array(18).fill(null);
    });
    for (let h = 0; h < 18; h++) {
      nums.forEach((num) => {
        const vals = byTeam[num]
            .map((pid) => {
              const hs = holesOf(pid);
              const v = hs && Number(hs[h]);
              return v > 0 ? v : null;
            })
            .filter((v) => v !== null);
        teamHoleLow[num][h] = vals.length ? Math.min(...vals) : null;
      });
    }
    const knownHoles = [];
    for (let h = 0; h < 18; h++) {
      const playing = nums.filter((num) => inPlay(num, h));
      if (playing.length >= 2 && playing.every((num) => teamHoleLow[num][h] !== null)) knownHoles.push(h);
    }
    if (!knownHoles.length) return {status: "needs-holes"};

    const teams = nums.map((num) => {
      const lows = Array.from({length: 18}, (_, h) => {
        if (teamHoleLow[num][h] === null) return null;
        const score = teamHoleLow[num][h];
        return {score, who: byTeam[num].filter((pid) => {
          const hs = holesOf(pid);
          return hs && Number(hs[h]) === score;
        })};
      });
      // A player who stopped has no low on the known holes after the stop.
      const sumKnown = (from, to) => knownHoles
          .filter((h) => h >= from && h < to && lows[h] && inPlay(num, h))
          .reduce((s, h) => s + lows[h].score, 0);
      const side = {num, players: byTeam[num], lows, front: sumKnown(0, 9), back: sumKnown(9, 18), total: sumKnown(0, 18), skins: []};
      if (individual) {
        side.pid = byTeam[num][0];
        side.stopped = stoppedAfterOf(round, side.pid) !== null;
      }
      return side;
    });
    let tiedHoles = 0;
    knownHoles.forEach((h) => {
      const playing = teams.filter((t) => t.lows[h] && inPlay(t.num, h));
      const best = Math.min(...playing.map((t) => t.lows[h].score));
      const winners = playing.filter((t) => t.lows[h].score === best);
      if (winners.length === 1) winners[0].skins.push(h + 1);
      else tiedHoles++;
    });
    return {status: "ok", format: individual ? "individual" : "teams", teams, tiedHoles, noTeam,
      knownHolesCount: knownHoles.length, complete: knownHoles.length === 18};
  }

  // Closest to pin, the same rule as FlagstickIQ-Mobile. Each card lists the
  // par 3s its player claims in scores.<id>.ctpHoles; the round's teeOrder lists
  // team numbers, first to tee off first. When several teams claim a hole, the
  // claim from the team that tees off latest wins.
  const MAX_TEAMS = 4;

  function ctpHolesOf(round, pid) {
    const raw = ((round.scores || {})[pid] || {}).ctpHoles;
    return Array.isArray(raw) ? raw.filter((h) => Number.isInteger(h) && h >= 1 && h <= 18) : [];
  }

  // Team numbers with at least one player, lowest first.
  function teamsInUse(round) {
    const used = new Set();
    (round.playerIds || []).forEach((pid) => {
      const t = ((round.scores || {})[pid] || {}).team;
      if (Number.isInteger(t) && t >= 1 && t <= MAX_TEAMS) used.add(t);
    });
    return [...used].sort((a, b) => a - b);
  }

  // The saved order, then any team it leaves out, by number. So a missing or
  // stale order never loses a team.
  function teeOffOrder(round) {
    const inUse = teamsInUse(round);
    const saved = (Array.isArray(round.teeOrder) ? round.teeOrder : [])
        .filter((t, i, all) => inUse.includes(t) && all.indexOf(t) === i);
    return [...saved, ...inUse.filter((t) => !saved.includes(t))];
  }

  // Who wins closest to pin on a hole: a player id, or null if nobody claimed it.
  function closestOn(round, hole) {
    const claims = {};
    (round.playerIds || []).forEach((pid) => {
      const t = ((round.scores || {})[pid] || {}).team;
      if (t && ctpHolesOf(round, pid).includes(hole)) claims[t] = pid;
    });
    const order = teeOffOrder(round);
    for (let i = order.length - 1; i >= 0; i--) {
      if (claims[order[i]]) return claims[order[i]];
    }
    return null;
  }

  // Every claimed hole's winner, in hole order: [{hole, pid}].
  function closestByHole(round) {
    const out = [];
    for (let hole = 1; hole <= 18; hole++) {
      const pid = closestOn(round, hole);
      if (pid) out.push({hole, pid});
    }
    return out;
  }

  function hasClaims(round) {
    return (round.playerIds || []).some((pid) => ctpHolesOf(round, pid).length > 0);
  }

  // Greenies per player id. From the claims when the round has any; otherwise
  // the counts typed into the results editor, so older rounds pay as before.
  function greeniesOf(round) {
    const counts = {};
    if (hasClaims(round)) {
      closestByHole(round).forEach(({pid}) => {
        counts[pid] = (counts[pid] || 0) + 1;
      });
    } else {
      (round.playerIds || []).forEach((pid) => {
        const typed = Number(((round.scores || {})[pid] || {}).greenies) || 0;
        if (typed) counts[pid] = typed;
      });
    }
    return counts;
  }

  // Dots won by closest to pin: one per par 3 a player wins, from the claims.
  // The same rule as FlagstickIQ-Mobile's LiveRound.ctpDotsFor.
  function ctpDotsOf(round) {
    const counts = {};
    closestByHole(round).forEach(({pid}) => {
      counts[pid] = (counts[pid] || 0) + 1;
    });
    return counts;
  }

  // A player's dots for the round: those recorded on their card (tapped while
  // scoring, or typed in the results editor) plus one per closest to pin won.
  function totalDotsOf(round, pid) {
    const recorded = Number(((round.scores || {})[pid] || {}).dots) || 0;
    return recorded + (ctpDotsOf(round)[pid] || 0);
  }

  // The most strokes a hole can have, the same limit as the + button.
  const MAX_STROKES = 15;

  // Keeps a hole possible: every hole needs one stroke that isn't a putt or
  // a penalty, so putts + penalties <= strokes - 1. Blank strokes count as
  // par. hole: {strokes, putts, penalty, par}, with null for blanks; change:
  // one of {strokes}, {putts} or {penalty}. Returns {strokes, putts,
  // penalty, refused}: the hole after the change, or the hole unchanged and
  // a sentence saying why not.
  //   putts up past the limit: strokes go up to fit
  //   penalty up past the limit: refused
  //   strokes down past the limit: putts come down, but not below
  //   penalties + 1 strokes
  // The same rule as FlagstickIQ-Mobile's fitHole.
  function fitHole(hole, change) {
    const par = hole.par || 4;
    const before = {
      strokes: hole.strokes || null,
      putts: hole.putts === undefined ? null : hole.putts,
      penalty: hole.penalty === undefined ? null : hole.penalty,
    };
    const refuse = (why) => ({...before, refused: why});
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    let {strokes, putts, penalty} = before;
    const pens = () => penalty || 0;
    const shown = () => strokes || par;

    if ("putts" in change) {
      putts = change.putts;
      const need = (putts || 0) + pens() + 1;
      if (need > MAX_STROKES) return refuse(`${MAX_STROKES} strokes is the most a hole can have.`);
      if (need > shown()) strokes = need;
    }
    if ("penalty" in change) {
      const next = change.penalty || 0;
      const room = shown() - (putts || 0) - 1;
      if (next > pens() && next > room) {
        return refuse(`Add a stroke first: ${plural(shown(), "stroke", "strokes")} with ` +
          `${plural(putts || 0, "putt", "putts")} leave room for ${plural(Math.max(0, room), "penalty", "penalties")}.`);
      }
      penalty = next;
    }
    if ("strokes" in change) {
      const next = change.strokes;
      if (next < pens() + 1) {
        return refuse(`${plural(pens(), "penalty needs", "penalties need")} at least ` +
          `${plural(pens() + 1, "stroke", "strokes")}. Take a penalty off first.`);
      }
      strokes = next;
      if (putts !== null && putts + pens() + 1 > strokes) putts = strokes - 1 - pens();
    }
    return {strokes, putts, penalty, refused: null};
  }

  function computeBets(round, res) {
    const money = moneyOf(round);
    const BUY_IN = money.potOn ? money.buyIn : 0;
    const REFUND = money.potOn ? money.refund : 0;
    const GREENIE_PER_PLAYER = money.potOn && money.greeniesOn ? money.greenie : 0;
    const roundToQuarter = (x) => Math.round(x / 0.25) * 0.25;
    const ids = round.playerIds || [];
    const n = ids.length;
    const greenieValue = GREENIE_PER_PLAYER * n;
    const pot = BUY_IN * n;

    const individual = isIndividual(round);
    // Who can win the low score. In an individual round a player who stopped
    // can't: their total has fewer holes.
    const contenders = res.teams.filter((t) => !t.stopped);
    const lowest = Math.min(...contenders.map((t) => t.total));
    const leaders = contenders.filter((t) => t.total === lowest);
    const winner = leaders.length === 1 ? leaders[0] : null;
    // "Team 2", or the player's name in an individual round.
    const sideName = (t) => individual ? roundName(round, t.pid) : `Team ${t.num}`;
    const refundTotal = winner ? winner.players.length * REFUND : 0;
    const greenies = greeniesOf(round);
    const greenieOf = (pid) => greenies[pid] || 0;
    const greenieCount = ids.reduce((s, pid) => s + greenieOf(pid), 0);
    const greenieTotal = greenieCount * greenieValue;
    const remaining = pot - refundTotal - greenieTotal;
    const totalSkins = res.teams.reduce((s, t) => s + t.skins.length, 0);
    const skinValue = totalSkins ? remaining / totalSkins : 0;

    // Refunds and greenies are already quarter multiples. Only the skin split can
    // be odd, so round it and hand out the leftover quarters by largest remainder
    // so payouts always add up to the pot.
    const exactSkinOf = (pid) => {
      if (!totalSkins) return remaining / n;
      const team = res.teams.find((t) => t.players.includes(pid));
      return team ? skinValue * team.skins.length / team.players.length : 0;
    };
    const skinShares = ids.map((pid) => {
      const exact = exactSkinOf(pid);
      return {pid, exact, rounded: roundToQuarter(exact)};
    });
    const sumRounded = skinShares.reduce((s, x) => s + x.rounded, 0);
    const diffQuarters = Math.round((remaining - sumRounded) / 0.25);
    const byRemainder = skinShares
        .map((x, i) => ({i, remainder: x.exact - x.rounded}))
        .sort((a, b) => diffQuarters > 0 ? b.remainder - a.remainder : a.remainder - b.remainder);
    for (let k = 0; k < Math.abs(diffQuarters) && k < byRemainder.length; k++) {
      skinShares[byRemainder[k].i].rounded += diffQuarters > 0 ? 0.25 : -0.25;
    }
    const skinOf = {};
    skinShares.forEach((x) => {
      skinOf[x.pid] = x.rounded;
    });

    const rows = ids.map((pid) => {
      const team = res.teams.find((t) => t.players.includes(pid));
      const refund = winner && team === winner ? REFUND : 0;
      const greenie = roundToQuarter(greenieOf(pid) * greenieValue);
      const skins = skinOf[pid];
      const payout = roundToQuarter(refund + greenie + skins);
      return {pid, team: team && !individual ? team.num : null, refund, greenie, skins, payout, net: roundToQuarter(payout - BUY_IN)};
    }).sort((a, b) => (a.team || 99) - (b.team || 99) || roundName(round, a.pid).localeCompare(roundName(round, b.pid)));

    const sum = (k) => roundToQuarter(rows.reduce((s, r) => s + r[k], 0));
    const totals = {refund: sum("refund"), greenie: sum("greenie"), skins: sum("skins"), payout: sum("payout"), net: sum("net")};
    const $ = (x) => "$" + x.toFixed(2);
    const steps = [
      `Pot: ${n} players × ${$(BUY_IN)} = ${$(pot)}`,
      winner ?
        (individual ?
          `Low score refund: ${sideName(winner)} = ${$(refundTotal)}` :
          `Winning team refund: Team ${winner.num} (${winner.players.length} members × ${$(REFUND)}) = ${$(refundTotal)}`) :
        (individual ? "Low score tied: no refund paid" : "Team score tied: no refund paid"),
      `Greenies: ${greenieCount} × ${$(greenieValue)} (${$(GREENIE_PER_PLAYER)} × ${n} players) = ${$(greenieTotal)}`,
      `Remaining for skins: ${$(remaining)}`,
      totalSkins ?
        `Skin value: ${$(remaining)} ÷ ${totalSkins} skins = ${$(skinValue)} (${res.teams
            .filter((t) => !individual || t.skins.length)
            .map((t) => `${sideName(t)}: ${t.skins.length}`).join(", ")}), rounded to the nearest quarter so payouts add up exactly` :
        `No skins earned: ${$(remaining)} split evenly among all ${n} players, rounded to the nearest quarter`,
    ];
    const roundingNote = Math.abs(totals.payout - pot) > 0.005 ? `Payouts differ from the pot by ${$(Math.abs(totals.payout - pot))} due to rounding.` : "";
    return {rows, sum: totals, steps, roundingNote};
  }

  // Everything worth keeping from a finished team round. Saved onto the round
  // before a player's data is erased, so other players' results never change.
  function snapshotResults(round) {
    const res = computeTeamResults(round);
    const out = {team: res, bets: null, dots: computeDots(round)};
    if (res.status === "ok" && moneyOf(round).potOn) out.bets = computeBets(round, res);
    return out;
  }

  // Firestore cannot store arrays inside arrays or undefined values; results are
  // made of arrays of objects, so a JSON round trip is enough to clean them.
  function plain(value) {
    return JSON.parse(JSON.stringify(value));
  }

  // The results to keep on a finished team round, or null when nothing should
  // be saved: live, removed, solo, or locked (anonymizeRound owns those).
  function resultsToSave(round) {
    if (!round || round.type !== "team" || round.complete !== true) return null;
    if (round.locked || round.deletedAt) return null;
    return plain(snapshotResults(round));
  }

  // Firestore can hand back map keys in a different order, so compare with
  // every object's keys sorted.
  function sorted(v) {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === "object") {
      return Object.keys(v).sort().reduce((o, k) => (o[k] = sorted(v[k]), o), {});
    }
    return v;
  }

  function sameResults(a, b) {
    return JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
  }

  // Replaces one player in a round with an anonymous placeholder and erases that
  // player's scores. Returns only the fields that need writing.
  function anonymizeRound(round, pid, anonId) {
    const swap = (v) => v === pid ? anonId : v;
    const roundPlayers = (round.roundPlayers || []).map((p) =>
      p.id === pid ? {id: anonId, name: "Former player"} : p);
    const scores = Object.assign({}, round.scores || {});
    const own = scores[pid] || {};
    delete scores[pid];
    const fields = {
      playerIds: (round.playerIds || []).map(swap),
      roundPlayers,
      scores,
    };
    if (round.noDots) fields.noDots = round.noDots.map(swap);
    if (round.ownCard) fields.ownCard = round.ownCard.filter((id) => id !== pid);
    if (round.keeps) {
      fields.keeps = {};
      Object.keys(round.keeps).filter((id) => id !== pid).forEach((id) => {
        fields.keeps[id] = round.keeps[id].filter((x) => x !== pid);
      });
    }
    if (round.complete === false) {
      fields.playerIds = fields.playerIds.filter((id) => id !== anonId);
      fields.roundPlayers = roundPlayers.filter((p) => p.id !== anonId);
      return fields;
    }
    const results = round.results ? plain(round.results) : plain(snapshotResults(round));
    if (results.team && results.team.status === "ok") {
      results.team.teams.forEach((t) => {
        t.players = t.players.map(swap);
        if (t.pid) t.pid = swap(t.pid);
        t.lows.forEach((low) => {
          if (low) low.who = low.who.map(swap);
        });
      });
      results.team.noTeam = results.team.noTeam.map(swap);
    }
    if (results.bets) results.bets.rows.forEach((r) => {
      r.pid = swap(r.pid);
    });
    if (results.dots) {
      results.dots.ids = results.dots.ids.map(swap);
      if (pid in results.dots.totals) {
        results.dots.totals[anonId] = results.dots.totals[pid];
        delete results.dots.totals[pid];
      }
      results.dots.settlements.forEach((s) => {
        s.owes = swap(s.owes);
        s.owed = swap(s.owed);
      });
    }
    scores[anonId] = {former: true};
    if (own.team) scores[anonId].team = own.team;
    fields.results = results;
    fields.locked = true;
    return fields;
  }

  // Handicap index, following the World Handicap System: the best score
  // differentials from the last 20 rounds. How many count, and the adjustment,
  // depend on how many rounds there are: [at least, used, adjustment].
  const HANDICAP_TABLE = [[20, 8, 0], [19, 7, 0], [17, 6, 0], [15, 5, 0], [12, 4, 0],
    [9, 3, 0], [7, 2, 0], [6, 2, -1], [5, 1, 0], [4, 1, -1], [3, 1, -2]];

  function handicapFrom(differentials) {
    const recent = differentials.slice(-20);
    const row = HANDICAP_TABLE.find((r) => recent.length >= r[0]);
    if (!row) return {index: null, used: 0, rounds: recent.length};
    const best = recent.slice().sort((a, b) => a - b).slice(0, row[1]);
    const average = best.reduce((s, x) => s + x, 0) / best.length;
    return {index: Math.min(54, Math.round((average + row[2]) * 10) / 10), used: row[1], rounds: recent.length};
  }

  // Rounds oldest first: {gross, holes, rating, slope, par, strokeIndex}. A bad
  // hole only counts up to net double bogey (par + 5 before there is an index).
  function handicapIndex(rounds) {
    const differentials = [];
    rounds.forEach((r) => {
      let gross = r.gross;
      if (r.holes && r.par) {
        const index = handicapFrom(differentials).index;
        const par = r.par.reduce((s, x) => s + x, 0);
        const course = index === null ? 0 : Math.max(0, Math.round(index * r.slope / 113 + r.rating - par));
        gross = r.holes.reduce((sum, score, i) => {
          const hardness = (r.strokeIndex && r.strokeIndex[i]) || i + 1;
          const strokes = Math.floor(course / 18) + (hardness <= course % 18 ? 1 : 0);
          return sum + Math.min(score, r.par[i] + (index === null ? 5 : 2 + strokes));
        }, 0);
      }
      differentials.push(Math.round((113 / r.slope) * (gross - r.rating) * 10) / 10);
    });
    return handicapFrom(differentials);
  }

  return {
    handicapIndex, DEFAULT_MONEY, moneyOf, computeDots, computeTeamResults, computeBets, snapshotResults, anonymizeRound,
    MAX_TEAMS, ctpHolesOf, teamsInUse, teeOffOrder, closestOn, closestByHole, hasClaims, greeniesOf,
    ctpDotsOf, totalDotsOf,
    stoppedAfterOf, playsHole,
    isIndividual, unitWord, unitTag,
    plain, resultsToSave, sameResults,
    MAX_STROKES, fitHole,
  };
}));
