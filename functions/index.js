const {onRequest} = require("firebase-functions/v2/https");
const {defineSecret, defineString} = require("firebase-functions/params");
const {onDocumentWritten} = require("firebase-functions/v2/firestore");

const {handleApi, verifyUser, useDailyAllowance} = require("./api");
const {syncRound, syncEvent, syncPlayer} = require("./visibility");
const {syncResults} = require("./results");
const {makeHandler: makeReadonly} = require("./readonly");

const geminiApiKey = defineSecret("GEMINI_API_KEY");

exports.api = onRequest({cors: true, timeoutSeconds: 120}, handleApi);

// Read-only data for the owner's cloud Claude sessions (see readonly.js).
const readonlyApiKey = defineSecret("READONLY_API_KEY");
const readonlyOwnerUid = defineString("READONLY_OWNER_UID", {default: ""});
exports.readonly = onRequest({secrets: [readonlyApiKey]}, makeReadonly({
  key: () => readonlyApiKey.value(),
  ownerUid: () => readonlyOwnerUid.value(),
}));

// Keep "who can see this" up to date as the app writes rounds, events and players.
const follow = (path, sync) => onDocumentWritten(path, async (event) => {
  const after = event.data && event.data.after;
  if (after && after.exists) await sync(after.ref, after.data());
});
exports.roundViewers = follow("rounds/{id}", syncRound);
// Save the results of a completed team round, and keep them in step with edits.
exports.roundResults = follow("rounds/{id}", syncResults);
exports.eventViewers = follow("events/{id}", syncEvent);
exports.playerViewers = follow("players/{id}", syncPlayer);

const GEMINI_MODEL = "gemini-3.6-flash";

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    players: {
      type: "array",
      items: {
        type: "object",
        properties: {
          writtenName: {type: "string"},
          matchedRosterName: {type: "string", nullable: true},
          holes: {
            type: "array",
            items: {type: "integer"},
          },
        },
        required: ["writtenName", "holes"],
      },
    },
    notes: {type: "string"},
  },
  required: ["players"],
};

const COURSE_SCHEMA = {
  type: "object",
  properties: {
    courseName: {type: "string", nullable: true},
    par: {type: "array", items: {type: "integer"}},
    strokeIndex: {type: "array", items: {type: "integer"}},
    tees: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: {type: "string"},
          rating: {type: "number", nullable: true},
          slope: {type: "integer", nullable: true},
          yardages: {type: "array", items: {type: "integer"}},
        },
        required: ["name", "yardages"],
      },
    },
    notes: {type: "string"},
  },
  required: ["par", "strokeIndex", "tees"],
};

const HOLE_RANGES = {
  front: {startHole: 1, count: 9, label: "holes 1 through 9 (the front nine)"},
  back: {startHole: 10, count: 9, label: "holes 10 through 18 (the back nine)"},
  full: {startHole: 1, count: 18, label: "all 18 holes"},
};

function buildPrompt(rosterNames, range) {
  const {startHole, count, label} = range;
  const endHole = startHole + count - 1;
  return `You are reading a photo of a handwritten golf scorecard. This photo shows ${label} — physical scorecards are often folded in half, so you may only be looking at one half of the full card. Each row on the card is one player; each column is one of the ${count} holes visible here (hole ${startHole} through hole ${endHole}), showing that player's gross strokes for that hole. Do not expect to see any holes outside this range on this photo — if the photo shows more or fewer columns than ${count}, read exactly what's there and note the discrepancy.

Work column-by-column, not just row-by-row, to avoid drift:
1. First locate the printed hole-number header row (it should read ${startHole} through ${endHole}, though a folded card may also show a printed "OUT" or "IN" subtotal column at the end — ignore that subtotal column, it is not a hole) and note the horizontal position of each hole's column.
2. For each player row, read each hole's value by lining it up with that same hole's column position from the header — do not just read left-to-right and assume even spacing, since handwritten digits are not always evenly spaced or perfectly aligned under their column. If a row looks shifted relative to the header, re-check which column each digit actually falls under before recording it.
3. After reading all ${count} holes for a player, sanity-check that you have exactly ${count} values and that none were skipped or double-counted into the wrong column.

Digit accuracy: handwritten digits are easy to confuse — pay close attention to pairs that commonly get mixed up, especially 4 vs 7 (a 4 has a closed or crossed vertical stroke; a 7 has a single diagonal stroke with no vertical crossbar), as well as 3 vs 8, 1 vs 7, and 0 vs 6. When genuinely uncertain between two digits for a cell, pick your best guess but mention the ambiguity in notes.

Ignore any small dot/period marks written above the score numbers — those are not part of the score and should not be transcribed or reported.

For each player row, return:
- writtenName: the name exactly as handwritten on the card (best-effort transcription).
- matchedRosterName: if the written name clearly matches one of these known roster names, return that exact roster name; otherwise null. Known roster names: ${rosterNames.length ? rosterNames.join(", ") : "(none provided)"}.
- holes: an array of exactly ${count} integers, the gross strokes for hole ${startHole} through hole ${endHole} in that order (not the subtotal column). If a value is illegible or missing, use 0 for that hole and mention it in notes.

Also return a top-level "notes" string describing anything ambiguous, illegible, or uncertain that a human reviewer should double check — including any hole where you had to choose between two similar-looking digits, any row where column alignment was unclear, or if the photo didn't actually seem to show ${label}.

Respond with JSON matching the given schema only.`;
}

function buildCoursePrompt(range) {
  const {startHole, count, label} = range;
  const endHole = startHole + count - 1;
  return `You are reading a photo of a golf course's printed scorecard to capture the course information, not player scores. This photo shows ${label} — physical scorecards are often folded in half, so you may only be looking at one half of the card. Read only holes ${startHole} through ${endHole} (${count} holes). Ignore any OUT, IN or TOTAL subtotal columns, and ignore anything handwritten.

Work column by column: first locate the printed hole-number header row and the horizontal position of each hole's column, then read every printed row by lining each value up with its hole's column.

Return:
- courseName: the course name printed on the card, or null if none is visible.
- par: exactly ${count} integers, the par for hole ${startHole} through hole ${endHole}. If the card has separate men's and women's par rows, use the men's row and mention it in notes.
- strokeIndex: exactly ${count} integers from the row labelled Handicap, HCP, HDCP or Stroke Index, for hole ${startHole} through hole ${endHole}. If there are separate men's and women's handicap rows, use the men's row and mention it in notes. Use 0 for any you can't read.
- tees: one entry per printed yardage row (each tee box), top to bottom as printed. name is the tee's name or colour as printed (for example Blue, White, Gold). yardages is exactly ${count} integers for hole ${startHole} through hole ${endHole}. rating and slope are that tee's course rating (a decimal such as 70.4) and slope (an integer such as 128) if printed anywhere on the card, else null.

Use 0 for any value that is illegible or missing and say which in notes. Also use notes for anything a human should double check.

Respond with JSON matching the given schema only.`;
}

exports.parseScorecard = onRequest(
    {secrets: [geminiApiKey], cors: true, memory: "512MiB", timeoutSeconds: 60},
    async (req, res) => {
      if (req.method !== "POST") {
        res.status(405).json({error: "Method not allowed"});
        return;
      }

      const {imageBase64, mimeType, rosterNames, holeRange, mode} = req.body || {};
      if (!imageBase64) {
        res.status(400).json({error: "imageBase64 is required"});
        return;
      }
      // Signed-in users only, with a daily cap: every read costs real money.
      try {
        const token = await verifyUser(req);
        await useDailyAllowance(token.uid);
      } catch (e) {
        res.status(e.status || 500).json({error: e.status ? e.message : "Could not check your sign-in."});
        return;
      }
      const range = HOLE_RANGES[holeRange] || HOLE_RANGES.full;
      const isCourse = mode === "course";
      const prompt = isCourse ?
        buildCoursePrompt(range) :
        buildPrompt(Array.isArray(rosterNames) ? rosterNames : [], range);

      const body = {
        contents: [{
          parts: [
            {text: prompt},
            {inline_data: {mime_type: mimeType || "image/jpeg", data: imageBase64}},
          ],
        }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: isCourse ? COURSE_SCHEMA : RESPONSE_SCHEMA,
          temperature: 0,
        },
      };

      try {
        const apiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${geminiApiKey.value()}`,
            {
              method: "POST",
              headers: {"Content-Type": "application/json"},
              body: JSON.stringify(body),
            },
        );
        const data = await apiRes.json();
        if (!apiRes.ok) {
          res.status(502).json({error: "Gemini API error", detail: data});
          return;
        }
        const text = data.candidates && data.candidates[0] &&
          data.candidates[0].content && data.candidates[0].content.parts &&
          data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
        if (!text) {
          res.status(502).json({error: "No response text from Gemini", detail: data});
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch (e) {
          res.status(502).json({error: "Could not parse Gemini JSON output", raw: text});
          return;
        }
        res.json(parsed);
      } catch (e) {
        res.status(500).json({error: String(e && e.message || e)});
      }
    },
);
