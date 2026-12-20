/* Saves results on completed rounds that don't have them yet, or whose saved
   results no longer match the money rules in golf-math.js. The roundResults
   function does this as rounds are written; this catches rounds completed
   before it existed, and must be run again after any change to the rules,
   since a code change alone doesn't fire the trigger.

   Usage:
     node scripts/save-results.js --emulator 8080 [--write]
     node scripts/save-results.js --live <service-account-key.json> [--write]
   Without --write it only lists what it would change. Safe to run again:
   rounds already up to date are skipped. The live key comes from the Firebase
   console (Project settings, Service accounts); keep it out of the repo. */
const path = require("path");
const gm = require("../functions/golf-math");

const args = process.argv.slice(2);
const live = args.includes("--live");
const emulator = args.includes("--emulator");
const after = (flag) => args[args.indexOf(flag) + 1];
const write = args.includes("--write");
if (live === emulator || !after(live ? "--live" : "--emulator") || after(live ? "--live" : "--emulator").startsWith("--")) {
  console.error("Usage: node scripts/save-results.js (--emulator <port> | --live <key.json>) [--write]");
  process.exit(1);
}

const project = live ? "golf-bet-tracker-cba58" : "demo-golf";
const root = `projects/${project}/databases/(default)/documents`;
const base = live ? "https://firestore.googleapis.com/v1" : `http://127.0.0.1:${after("--emulator")}/v1`;

// The emulator takes "owner" to skip the rules. Live needs a real admin token,
// because the rules stop anyone else writing results.
async function authHeaders() {
  if (!live) return {Authorization: "Bearer owner"};
  const {cert} = require(path.join(__dirname, "../functions/node_modules/firebase-admin/lib/app"));
  const {access_token: token} = await cert(path.resolve(after("--live"))).getAccessToken();
  return {Authorization: `Bearer ${token}`};
}

// Firestore's typed form to plain values, and back.
function untyped(v) {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("timestampValue" in v) return v.timestampValue;
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(untyped);
  if ("mapValue" in v) return untypedFields(v.mapValue.fields || {});
  return null;
}
const untypedFields = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, untyped(v)]));

function typed(v) {
  if (v === null || v === undefined) return {nullValue: null};
  if (typeof v === "boolean") return {booleanValue: v};
  if (typeof v === "string") return {stringValue: v};
  if (typeof v === "number") return Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v};
  if (Array.isArray(v)) return {arrayValue: {values: v.map(typed)}};
  return {mapValue: {fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typed(x)]))}};
}

async function main() {
  const headers = {"Content-Type": "application/json", ...(await authHeaders())};
  const res = await fetch(`${base}/${root}:runQuery`, {method: "POST", headers, body: JSON.stringify({
    structuredQuery: {
      from: [{collectionId: "rounds"}],
      where: {fieldFilter: {field: {fieldPath: "complete"}, op: "EQUAL", value: {booleanValue: true}}},
    },
  })});
  if (!res.ok) throw new Error(`Could not read rounds: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const docs = (await res.json()).filter((r) => r.document).map((r) => r.document);

  const changes = [];
  for (const doc of docs) {
    const round = untypedFields(doc.fields || {});
    const next = gm.resultsToSave(round);
    if (!next || gm.sameResults(round.results, next)) continue;
    changes.push({doc, next});
    const id = doc.name.split("/").pop();
    const t = next.team.status === "ok" ? next.team.teams.map((x) => `Team ${x.num} ${x.total}`).join(", ") : next.team.status;
    console.log(`${round.results ? "update" : "add   "} ${id}  ${round.date || ""}  ${round.course || ""}  (${t})`);
  }
  console.log(`${docs.length} completed rounds, ${changes.length} to save.`);
  if (!changes.length) return;
  if (!write) {
    console.log("Dry run: nothing written. Add --write to save.");
    return;
  }

  let failed = 0;
  for (const {doc, next} of changes) {
    // Only the results field, and only if the round hasn't changed since it was read.
    const put = await fetch(`${base}/${root}:commit`, {method: "POST", headers, body: JSON.stringify({writes: [{
      update: {name: doc.name, fields: {results: typed(next)}},
      updateMask: {fieldPaths: ["results"]},
      currentDocument: {updateTime: doc.updateTime},
    }]})});
    if (!put.ok) {
      failed++;
      console.error(`Could not save ${doc.name.split("/").pop()}: ${put.status} ${(await put.text()).slice(0, 200)}`);
    }
  }
  console.log(failed ? `${changes.length - failed} saved, ${failed} failed. Run it again.` : `${changes.length} saved.`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
