/* Read-only access for the owner's Claude sessions in the cloud, which cannot
   sign in. A request with the secret key gets what the owner can see in the
   app as a player (not as app admin): rounds, events and players whose
   viewerIds include the owner, plus all courses. Nothing here writes. */
const crypto = require("crypto");
const {initializeApp, getApps} = require("firebase-admin/app");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");

if (!getApps().length) initializeApp();

const COLLECTIONS = ["rounds", "events", "players", "courses"];

// Compare hashes so the check takes the same time whatever the key is.
function keyMatches(given, expected) {
  if (!given || !expected) return false;
  const hash = (s) => crypto.createHash("sha256").update(String(s)).digest();
  return crypto.timingSafeEqual(hash(given), hash(expected));
}

// Firestore values to plain JSON: timestamps become ISO strings.
function plain(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

async function load(db, what, ownerUid) {
  const col = db.collection(what);
  const snap = what === "courses" ? await col.get() : await col.where("viewerIds", "array-contains", ownerUid).get();
  const docs = snap.docs.map((d) => ({id: d.id, ...plain(d.data())}));
  return what === "rounds" ? docs.filter((r) => !r.deletedAt) : docs;
}

// GET ?what=rounds|events|players|courses (comma-separated; default all).
// Key in the X-Api-Key header.
function makeHandler({key, ownerUid, db = () => getFirestore()}) {
  return async (req, res) => {
    if (req.method !== "GET") {
      res.status(405).json({error: "Method not allowed"});
      return;
    }
    if (!keyMatches(req.get("X-Api-Key"), key())) {
      res.status(401).json({error: "Missing or wrong key."});
      return;
    }
    const owner = ownerUid();
    if (!owner) {
      res.status(500).json({error: "READONLY_OWNER_UID is not set."});
      return;
    }
    const asked = String(req.query.what || COLLECTIONS.join(",")).split(",").map((s) => s.trim());
    const unknown = asked.filter((w) => !COLLECTIONS.includes(w));
    if (unknown.length) {
      res.status(400).json({error: `Unknown: ${unknown.join(", ")}. Use ${COLLECTIONS.join(", ")}.`});
      return;
    }
    try {
      const out = {ownerUid: owner};
      for (const what of asked) out[what] = await load(db(), what, owner);
      res.set("Cache-Control", "no-store").json(out);
    } catch (e) {
      console.error(e);
      res.status(500).json({error: "Something went wrong."});
    }
  };
}

module.exports = {makeHandler, keyMatches, plain};
