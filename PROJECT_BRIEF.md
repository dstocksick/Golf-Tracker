# FlagstickIQ — golf group tracker

A single-file web app (`index.html`, no build step) for a golf group's rounds: live scoring from scorecard photos, teams, skins and betting payouts. It started as a Claude Artifact ("Fairway Ledger") and now has its own hosting. This brief plus the repo is everything needed to continue; the original chat history is not required.

- **Current version:** v1.2 (git tag `v1.2`, released 2026-10-04). Older tags: `v1.1`, `v1.0`, `v0.1`.
- **Live site:** https://dstocksick.github.io/Golf-Tracker/ (GitHub Pages, served from `master`)
- **Repo:** https://github.com/dstocksick/Golf-Tracker (public; free-plan Pages needs a public repo)
- **Branches:** work on `experiment`; merge to `master` (fast-forward) only when the user says so, because `master` deploys to the live site friends use.

## Next version: accounts, groups, events (branch `experiment`, NOT live)

Built 2026-12-02 and **live on `master` since 2026-12-03**. This section describes the live app; the sections after it describe the older v1.2 and may be out of date. Requirements are in `REQUIREMENTS.md`.

> **This is live with real data.** Merge to `master` and run `firebase deploy` only when asked, and keep the site, rules and functions in step. The v1.2 data was moved by `scripts/migrate-live.js` (one time only); a backup from before the move is in `backups/` (local, not in the repo).

**Files**

| File | What |
|---|---|
| `index.html` | Markup, CSS, and the views carried over from v1.2 (live round, completion, results, history, courses, routing) |
| `js/core.js` | Environment, sign-in state, Firestore listeners, writes |
| `js/account.js` | Sign in/up/reset, profile, download data, delete account |
| `js/group.js` | My groups (opens to members, guests, invite, manage), join and create views, invite links (`#join=CODE`), claims, money rules form |
| `js/events.js` | Events (players, guests, invite codes), standings, settle up, player picker |
| `js/score.js` | Home, Start Round, photo reading for one card, My stats |
| `js/hole.js` | Hole-by-hole screens (one player, or two to four) and the player chooser |
| `js/update.js` | New version notice: compares the page's version with `version.json` on opening and on return, and offers to reload |
| `scripts/stamp-version.js` | Writes the version into `index.html` and `version.json`; run before committing app changes |
| `functions/golf-math.js` | Scoring and money rules, shared by the browser and the server |
| `functions/api.js` | Joining by code, group and event membership, guest claims, remove me from a round, account deletion, photo daily limit |
| `functions/visibility.js` | Works out who can see each round, event and player (`viewerIds`), run by Firestore triggers in `index.js` and by `api.js` |
| `functions/results.js` | Saves a completed team round's `results` (the `roundResults` trigger in `index.js`), so the phone shows the same money as the web without doing the math |
| `functions/readonly.js` | Read-only data for the owner's cloud Claude sessions, which can't sign in (see below) |
| `firestore.rules` | Access rules |

**Data:** `users/{uid}`, `admins/{uid}`, `courses`, `groups/{gid}` (`name`, `adminIds`, `memberIds`, `inviteCode`), `players/{pid}` (`name`, `scorecardName`, `uid`, `ownerId`, `claimUid`, `viewerIds`; an account holder's pid is their uid, a guest has `uid: null` and belongs to `ownerId`), `events/{eid}` (`name`, `start`, `end`, `ownerId`, `memberUids`, `players: {pid: {name, uid, noDots}}`, `money`, `inviteCode`, `viewerIds`), `rounds` (`type` personal|team, `ownerId`, `eventId`, `private`, `viewerIds`, `ownCard`, `keeps`, `courseId`, `tee`, `money`, `deletedAt`, `complete`, `playerIds`, `roundPlayers`, `scores`, `noDots`, `locked`, `results`). Scores may add `putts[]`, `fairway[]` (`left`|`hit`|`right`; older true/false), `green[]` (`long`|`short`|`left`|`right`|`hit`), `penalty[]`, `dotHoles[]` (`dots` is their sum), `noDots`. `users` may have `firstName`, `lastName`.

**Read-only access for cloud Claude sessions** (`readonly` function, `functions/readonly.js`): `GET https://us-central1-golf-bet-tracker-cba58.cloudfunctions.net/readonly?what=rounds,events,players,courses,users,groups` (default all) with header `X-Api-Key`. It returns everyone's data (the owner is app admin), including private and deleted rounds, with invite codes left out, and never writes. For standings or stats, skip rounds that have `deletedAt` set. `ownerUid` in the reply is the owner's own player id. Setup on the PC: secret `READONLY_API_KEY` (`.\node_modules\.bin\firebase.cmd functions:secrets:set READONLY_API_KEY --data-file <file>`, no trailing newline), and `READONLY_OWNER_UID` (the owner's Firebase user id; `firebase deploy` asks for it once and saves it in `functions/.env.golf-bet-tracker-cba58`). Deployed 2026-12-03. The same key goes in as a network secret for host `us-central1-golf-bet-tracker-cba58.cloudfunctions.net` on the user's "Golf-Tracker" cloud environment, so the proxy adds it; it is never in the repo or the chat. To revoke, set a new secret value and redeploy.

**Local test copy** (never touches real data; used on `localhost` and home-network addresses):

1. `preview_start` `emulators` (needs Temurin JDK 21; ports 9099, 8080, 5001)
2. `node scripts/seed.js` (`--reset` to start over) copies the live history, read only, into the emulator. Accounts and test password are in `scripts/seed-accounts.json` (gitignored; see the example file).
3. `preview_start` `static-site`, port 5510
4. Permission tests, in the app page's console (signed out): `scripts/events-test.js`. It is safe on a copy in use (throwaway accounts only).

**Hole-by-hole design** follows the user's Design artifact "Hole Score Entry". In a With others round the scoring screen has a Leaderboard button that slides out names, holes played, scores and dots (plus team score and skins). Dots are always counted, in every round; the money setting "Bet on dots" only decides whether they are paid out. Dots on the one-player screen are worked out from what is recorded (one each for fairway hit, green hit, and one putt or none; no fairway dot on a par 3); the screen for 2 to 4 players has no such inputs, so dots are tapped there. Pressing Next or Finish records par for any score left untouched (and 2 putts on the one-player screen); going back or tapping a hole number does not. **Score checks** (`fitHole`, `MAX_STROKES` = 15 in `golf-math.js`, the same rule as FlagstickIQ-Mobile): every hole needs one stroke that isn't a putt or a penalty, so putts + penalties ≤ strokes − 1 (blank strokes count as par). A putt past the limit raises strokes; a penalty past it is refused; fewer strokes bring putts down, but not below penalties + 1. Refusals show an amber line under the cards (`st.notice`). Next hole's 2 putts fit the same way. The results editor and the live player editor refuse hole scores over 15, and gross scores that aren't whole numbers from 1 to 270. Checks: `node scripts/hole-test.js`.

**Groups are social only.** Rounds and events never belong to a group. A round is visible to its starter, its players, members of its event, and anyone who shares a group with the starter or a player (past rounds included); a personal round marked private is visible only to its owner. Seeing is not editing: only the starter or app admin removes a round. Events are managed by their creator. Money settings are set per round (prefilled from your last) or per event. A group admin only manages members and the invite code. Guests belong to whoever added them; that person approves a claim, which moves the guest's rounds and events to the claimer.

**Group page and invites:** the Group tab lists your groups; opening one shows its members, with guests (members' own, not tied to a group) under a closed Guests line, and makes it the current group. Tapping a name lists that player's rounds you can see; tapping a round opens their scorecard. Any member can invite: Invite someone shows the code and sends a link from the phone (share menu, or text and email links where the browser has none). The app sends nothing itself. Opening a `#join=CODE` link keeps the code until sign-in, then shows Join group with it filled in. Search and pending invites are step 2 (see `TODO.md`).

**Playing with others:** the two round types are shown as Just me (`personal`) and With others (`team`). Starting With others offers to join any live round on that course and date that you can see (api `joinRound`). In a live round each person changes their own card (`ownCard: [uid]`) plus cards they have taken on for people not keeping their own (`keeps: {uid: [pid]}`); adding a player takes on their card. The starter can fix anything, sets teams and money, and completes the round. Money games start switched off.

**Handicap:** shown on the profile page for yourself, an estimate using World Handicap System rules (`handicapIndex` in `golf-math.js`): score differentials from the last 20 full 18-hole rounds on a tee with rating and slope, net double bogey cap when hole scores exist, at least 3 rounds. No playing-conditions adjustment or 9-hole rounds. Rounds with `indoor: true` are skipped; the box is on Start a round, on your own round and on the round summary (starter only).

**Later:** notify a user when someone in their group completes a round (on iPhone this needs the app added to the home screen, plus a server function).

Emulator data is saved only on a clean shutdown, so expect to reseed. Password reset and email-change messages are not really sent. Photo reading from the test copy calls the live (paid) reader.

**Still to do before any App Store release:** privacy policy; decide on a second sign-in step for the owner; a 1024x1024 icon; trademark and domain check for the name.

**Not built:** 9-hole rounds, automatic purge of removed rounds after 30 days (they are only hidden), event ranking other than money, AI insights, Garmin import.

## Architecture

| Piece | What | Notes |
|---|---|---|
| Frontend | `index.html` (vanilla JS, inline CSS) | Fonts from Google Fonts. Theme pinned to light (`data-theme="light"` on `<html>`). |
| Data | Firebase Firestore, project `golf-bet-tracker-cba58` | Collections `players`, `rounds` and `courses`, compat SDK from Google's CDN. Rules are open (`allow read, write: if true`) so friends need no login. Nothing sensitive belongs in it. |
| Scorecard reading | Firebase Cloud Function `parseScorecard` (`functions/index.js`) | Calls the Google Gemini API. Node.js 22, 2nd gen, `us-central1`, `firebase-functions` 7. |
| Hosting | GitHub Pages | Merge to `master` and push; Pages rebuilds in about a minute. |

Firebase is on the **Blaze** plan (required for Cloud Functions; cost stays near $0). The Gemini API is **not free** (prepaid credits, see below).

## How a round works (v1.2)

1. **Start Round** tab — only course and date. The course box has tappable buttons for every known course (card on file first, with par); typing filters them or enters a new name, and a note says whether a card is on file. A typed name that matches a known course (any capitalization) is saved with the known spelling. Creates a shared round in Firestore with `complete: false` and jumps to Live Leaderboard. If a round is already in progress the tab shows "Round in progress" with a link instead (only one live round at a time).
2. **Live Leaderboard** tab (gold dot on the tab while a round is live) — anyone with the link can view it on their own phone, and anyone can add photos:
   - "This photo shows" selector: Front 9 / Back 9 / Full 18 (physical cards fold, so one card is usually two photos). Smart default: Front 9 when nothing is in, Back 9 when a player has front 9 but not back 9.
   - Take photo / Choose photo → Cloud Function reads gross scores → editable review grid (player match dropdown, 18 hole inputs, live Front 9 / Back 9 / Total) → "Add live".
   - Each review row has a **Team** picker. Default: the player's existing team, else the team of another already-teamed player on the same photo, else a new team. Pick a different team to override (e.g. a mixed card).
   - The **Team** column in the individual list is a dropdown too, so a player's team can be fixed mid-round (writes only `scores.<pid>.team`; "–" takes them off a team).
   - Shows live **team best-ball score and skins through the holes known so far** (a hole counts once every team has at least one score for it) and an individual list (holes played, running gross, dots including closest-to-pin wins via `totalDotsOf`, "–" for anyone out of the dots game; not directly comparable until everyone has played the same holes).
   - **Tee-off order** card (`renderTeeOrder`), once two teams have players: the round's starter moves teams up and down (each arrow writes the whole `teeOrder`); everyone else sees it. Until it is set, teams count in number order. Below it, a **Closest to pin** card (`renderClosestToPin`) lists each claimed par 3's winner; the same card shows on Team results and the round summary, and in the scoring screen's leaderboard drawer.
   - Teams are capped at **four** (`MAX_TEAMS`, `teamChoices`), as on FlagstickIQ-Mobile: pickers offer one team more than in use up to four, and a photo row with no known team goes to at most Team 4.
   - **Tap a player's name** in the individual list to edit their 18 holes and team mid-round (`renderLivePlayerEditor`). Save writes only `scores.<pid>.holes/gross/team` in a transaction, so dots/greenies and other players are untouched; "No team" deletes the team field.
   - "Add live" runs in a Firestore **transaction** (`addLiveRows`): the default team and any holes not in this photo come from the server's latest copy of the round, not the phone's (which can be stale after the camera app or when two cards go in at once). Before this, separate one-person cards all landed on Team 1.
   - Writes go straight to Firestore with field-level `update()` (`scores.<pid>`, `arrayUnion` on `playerIds`/`roundPlayers`), so two teams photographing at once cannot overwrite each other (verified against real Firestore).
3. **Review & complete round** button → the New Round screen in edit mode, relabeled "Complete round": final review of players/teams/holes, manual **Dots** and **Greenies** entry (on a round with closest-to-pin claims the Greenies boxes are greyed out and show the counts from the claims), then a two-step confirm ("This will end the round for all players and teams. Are you sure?") that saves with `complete: true`.

On that screen a checked-in player's **name is a link** that opens their 18 holes under the row; Done copies them into the form and sets gross to the sum (saved only with Complete round / Save changes).

The same edit screen is used by History → Edit for finished rounds (button says "Save changes", no confirm). Manual gross-only entry still works there (rounds without hole scores just have no team result).

## Tabs

Live Leaderboard (opens by default) · Roster · Start Round · Team Creation · Team Results · History · Player History · Courses

- **Roster** — persistent player list. Removing a player keeps their name in past rounds.
- **Team Creation** — pick players, 2 or 3 teams, "Suggest teams" balances by recency-weighted average gross (snake seed + swap local search; weight 0.6 per round back). The only place team suggestion lives.
- **Team Results** (finished rounds only) — round picker; team score and skins card (small "Winner"/"Tie" tag, no banner); collapsible **Betting payouts** (starts open) and **Hole by hole** (starts closed).
- **History** (finished rounds only) — collapsed to `date — course · N players · Team X won`; expanded shows Team column with a "Winner" badge and the result line; links to Edit, Round Summary and Delete. Player names (when the round has hole scores) open the **player round** view (`renderPlayerRound`, route `player-round`): front/back nine tables of Hole / Par / Score with scorecard marks (double circle eagle or better, circle birdie, square bogey, double square double bogey or worse), gross and to par, and counts per mark. Without course par it shows plain scores and a note.
- **Player History** — gross matrix per player per finished round with Total and Average, then a **Scoring vs par** card (rounds on courses with par saved and full 18 hole scores only): rounds, average to par, average strokes on par 3s/4s/5s, and birdie-or-better / par / bogey / double+ percentages.
- **Courses** — every course name from rounds plus any added by hand. Tap one to edit its card info: read it from a photo of the printed card (Front 9 / Back 9 / Full 18, one photo per half; only non-zero reads overwrite, so halves merge), then review par, hole handicap (stroke index) and per-tee yardages, rating and slope. The user picks **"We play"** for the group's tee; save requires a pick when tees exist; hole handicaps are 1–18 with no repeats within a nine (repeats across nines are allowed for 27-hole courses that number each nine on its own).
- **Round Summary** page (from History) — score table (with **To par** for full 18s when the course has par) and the dot payouts. It does not show teams or team betting.

**Where par shows up:** Live Leaderboard (course line, score to par next to "Score so far", list sorted by to-par when par is known), Round Summary, Team Results hole-by-hole (Par column), Player History (Scoring vs par). Start Round and Edit round suggest known course names (a `datalist`) so names stay consistent.

Finished round = `complete !== false` (old rounds have `complete: true`). `currentLiveRound()` and `finishedRounds()` are the helpers.

## Game rules implemented

**Team score (best ball).** Per hole take the lowest gross on the team; sum the holes. Lower wins. All players on one scorecard are one team. `computeTeamResults` works per hole and only counts holes where every team has a score, so it gives a partial result live and the identical final result once all 18 are in.

**Skin.** A team wins a hole outright when its best score is strictly lower than every other team's. Ties count for nothing; nothing carries over.

**Team betting** (`computeBets`; dots are not involved):
1. Every player pays **$5** into the pot.
2. Each member of the winning team gets **$2** back. Tied team score: nobody gets it.
3. Each greenie pays **$0.25 × number of players** to the player who earned it (individual, not team).
4. What's left is divided by total skins (both teams) to get the value of one skin.
5. Each team's skin money is split **evenly among all its members**, regardless of who made the low score or team size.
6. No skins at all: the remainder is split evenly among all players.
7. **Payouts are rounded to the nearest quarter and always sum exactly to the pot.** Refunds and greenies are already quarter multiples; only the skin split is rounded, using the largest-remainder method (extra or missing quarters go to whoever rounded furthest from their exact share).
8. A player with no team still pays in and can collect greenies but gets no refund or skins.

**Closest to pin** (`closestOn`, the same rule as FlagstickIQ-Mobile). On a par 3 of a live team round, the scoring screen shows a flag per player on a team, left of their name as on the phone; tapping it claims the hole (`scores.<pid>.ctpHoles`), and claiming clears a teammate's claim on that hole among the cards on that screen. Each team claims a hole with at most one player. When several teams claim, the claim from the team that tees off **latest** wins. Teams missing from `teeOrder` count after it, lowest number first. **Greenies** (`greeniesOf`) are one per hole won when the round has any claims; otherwise the counts typed in the results editor, so older rounds pay as before. Finished rounds keep their saved results. **Dots:** each closest-to-pin win adds one dot (`ctpDotsOf`, `totalDotsOf`). `computeDots` and every dot total on screen use it; the results editor still holds tapped dots only. Nothing extra is stored, so a later team's claim can still move the dot. Checks: `node scripts/ctp-test.js`.

**Individual mode (Milestone 14).** A team round with `format: "individual"` (still `type: "team"`): every player plays for themselves. Whoever started the round picks Teams or Individual in the live round page's Game card (`renderFormatChoice`); the phone's setup screen sets it too. `scores.<id>.team` then holds the player's **group** (1–4), the players who tee off together, so closest to pin, the tee-off order and the par-3 flag work unchanged; only the words change (`unitWord`: Team/Group, `unitTag`: T2/G2, `sideLabel` in `js/core.js`). `computeTeamResults` makes each player a side of their own, numbered in `playerIds` order, with `pid` and `stopped` on each side and `format` on the result. A skin goes to the one player with the lowest score on a hole; ties win nothing. Low score gets the refund (one $2 refund); the rest of the pot follows the team rules. A player who stops scoring drops out of the holes after the stop (those holes still count for skins among the rest) and can't win low score; a team round keeps its rule. Low score compares totals over the holes every player still in has a score on. The scoring screen's leaderboard drawer shows each player's skins and no team table. Checks: `node scripts/individual-test.js`.

**Dot payouts** (Round Summary, separate): pairwise $0.25 per dot of difference between every pair of players, fully settled, grouped by player from most dots to fewest.

## Data model (Firestore `rounds` documents)

```
{ date, course, playerIds: [pid], roundPlayers: [{id, name}], complete: bool,
  format?: "individual",   // absent: a team round
  indoor?: bool,           // absent or false: outdoor. Indoor rounds are left out of the handicap
  teeOrder?: [team (or group) numbers, first to tee off first],
  scores: { [pid]: { gross, dots, greenies, holes?: [18 numbers], team?: 1-4 (the group in an individual round),
                     ctpHoles?: [hole numbers this player claims closest to pin],
                     stoppedAfter?: 0-18 } } }
```

**Stopped players:** `scores.<id>.stoppedAfter` (0–18) is the last hole that counts for a player who stopped scoring (an injury). Later holes stay blank, team results use their holes up to it, and `computeDots` leaves them out. Groups can be up to five. On the scoring screen, a live team round's player name has a ▾ that opens Stop scoring; later holes show a slim row with Undo (`stoppedAfterOf`, `playsHole`).

**Saved results (Milestone 9):** the `roundResults` trigger saves `plain(snapshotResults(round))` as `results` on every completed team round that isn't locked or removed (`resultsToSave`), and again whenever the round is edited. It reads the round in a transaction and writes only when the results changed (`sameResults`, which ignores key order), so it can't loop. Live rounds cost nothing: it returns before reading. Locked rounds keep the results frozen by `anonymizeRound`. The web still works out results fresh for everything but locked rounds; the phone shows only the saved copy. Rounds completed before the trigger, or after a change to the money rules (a code change doesn't fire it), are filled in by `node scripts/save-results.js --emulator 8080` or `--live <service-account-key.json>`; it lists what it would change and writes only with `--write`. In an individual round each saved side also has `pid` and `stopped`, and `results.team.format` is `"individual"`; `anonymizeRound` swaps `pid` too. Checks: `node scripts/results-test.js`. The phone's test fixture (`test/support/results_fixture.json` in FlagstickIQ-Mobile) is made by `node scripts/make-results-fixture.js`; run it again if `snapshotResults` changes shape.

**`courses` documents** — id is `courseKey(name)` (lowercase, non-alphanumerics → `-`, e.g. `old-kinderhook`):

```
{ name, par: [18], strokeIndex: [18], playedTee: 'White',
  tees: [{ name, rating|null, slope|null, yardages: [18] }] }
```

Rounds link to a course **by name** (`courseFor(round.course)`), not by a stored id, so card info added later applies to rounds already played, and the whole-document `saveRound` on Edit can't drop a link. Renaming a round's course changes which course it links to. 0 means unknown for par/handicap/yards; `coursePar` returns null unless all 18 pars are set.

A live round starts as `{date, course, playerIds: [], roundPlayers: [], scores: {}, complete: false}`. `holes` exists only when scores came from a photo import; a hole of 0 means missing/unreadable. `team`, `greenies`, `holes` may be absent on older rounds and are handled. Players are `{name}` documents.

## Scorecard photo import

**Function** (`functions/index.js`): model `gemini-3.6-flash`, `temperature: 0`, JSON-schema response `players: [{writtenName, matchedRosterName, holes[]}]` plus `notes`. The request sends `holeRange` (`front`|`back`|`full`), and the prompt tells the model to expect exactly 9 or 18 columns and to ignore the OUT/IN subtotal column. `model` and `temperature` overrides exist only for experiments. The API key is the Firebase Functions secret `GEMINI_API_KEY` (never in the browser). URL: `https://us-central1-golf-bet-tracker-cba58.cloudfunctions.net/parseScorecard`.

**Client** (`importScorecardPhoto` for the edit screen, `importScorecardPhotoLive` for Live Leaderboard):
- Matches rows to the roster by name. If a whole photo has **no names** (typical for the back half of a folded card), `guessRowsByRowOrder` matches by row order, but only when exactly one team is still missing that half with a matching row count. Guessed rows are flagged "matched by row order — please confirm". If two teams are equally incomplete it refuses to guess and the user picks manually.
- The review grid always shows the merged 18 holes: this photo's holes plus the player's existing ones (`mergeRowHoles` / `mergeRowHolesLive`), re-merged live when the player dropdown changes so existing data is never overwritten with zeros.

**Course mode:** the same function with `mode: 'course'` uses `buildCoursePrompt` and `COURSE_SCHEMA` (`courseName`, `par`, `strokeIndex`, `tees[{name, rating, slope, yardages}]`, `notes`) and honors `holeRange`. Men's par/handicap rows when the card has both. The client (`importCourseCard`, `mergeCourseScan`) shows "the scorecard reader needs updating" if the deployed function predates course mode (its reply has no `par`).

**Card layout the prompt assumes:** players as rows, hole columns, small handwritten dots above scores (ignored).

**What we learned (don't repeat):**
- **Dots:** counting the dot marks was unreliable through every experiment (per-hole tallies, resolution, temperature, Pro model). Dots are entered by hand.
- **Photo quality:** Gemini downsamples internally, so file size doesn't help; a straight-on, well-framed, close photo does.
- **Model:** the Pro model dropped a hole and shifted a row. Stay on flash.
- **Variance:** even at temperature 0 the same photo can read slightly differently between runs, so always check the review grid.
- Holes 9/10 (near the OUT subtotal) are the most error-prone.

**Cost:** Gemini bills prepaid credits, roughly $0.02–0.03 per photo. If credits run out the import fails with "prepayment credits are depleted"; top up at https://ai.studio/projects. A comparison found Claude's API would be about $0.005–0.01 per call, but the user chose to stay on Gemini.

## Development workflow

- **Local test server:** `.claude/launch.json` defines `static-site` (`npx serve`, port 5510); start it with `preview_start`. From a phone on the same WiFi use `http://<computer LAN IP>:5510` (was `192.168.1.228`; check with `Get-NetIPAddress`). It talks to the **real Firestore**.
- **Testing without polluting real data:** test UI logic in memory (set `rounds = [...]`, `window.__newRoundState`, call `go('team-results')`, mock `window.fetch` for the Cloud Function). If a test truly needs Firestore (like the live-round flow), use an obvious throwaway round (course `ZZ_TEST_DELETE_ME`) and delete it with `deleteRoundDoc` afterward.
- **Local-only fixtures** (gitignored): `scorecard.jpeg` (real photo), `scorecard-test-data.json` and `scorecard-test-data-2.json` (verified hole scores for two teams). Use them instead of calling Gemini repeatedly.
- **Deploying the function:** from the repo root, `.\node_modules\.bin\firebase.cmd deploy --only functions`. The Firebase CLI is a local devDependency, not global. Secret: `.\node_modules\.bin\firebase.cmd functions:secrets:set GEMINI_API_KEY --data-file <file>` with a file **without a trailing newline** (piping through PowerShell adds one and Gemini then rejects the key).
- **Deploying the site:** `git checkout master; git merge --ff-only experiment; git push origin master; git checkout experiment`, then confirm with `gh api repos/dstocksick/Golf-Tracker/pages/builds/latest`. Tag releases (`v1.0` style) on request.
- `git`, `gh` and `node` were installed with winget. The `gh` and Firebase logins were done once by the user in their own terminal (interactive browser sign-in).

## Quirks and gotchas

- **No `confirm()`/`alert()`.** Use `confirmAction(key, label, onConfirm, confirmText)` or the two-step big-button pattern (`window.__pendingConfirm`) for consequential actions.
- **`el()` boolean props** are assigned as properties; `setAttribute('disabled', false)` would still disable the element.
- **Hidden file inputs** use a visually-hidden style, not `display:none`, so mobile Safari lets buttons trigger them.
- **PowerShell commit messages:** double quotes inside a `git commit -m @'...'@` message get split into extra arguments. Avoid double quotes in commit text.
- **Environment split:** the agent's PowerShell and the user's own terminal don't share per-user `%APPDATA%`, but do share `C:\Program Files`, the project folder and credential stores. Install CLIs as local devDependencies.
- The Gemini key must never be in the repo. The Firebase web config in `index.html` is public by design.

## Maintenance notes

- Cloud Function runtime is Node 22 (Node 20 support ends 2026-10-30). Watch for the next runtime deprecation notice on deploy.
- Firestore rules are open; if abuse ever matters, add anonymous auth plus rules.
- Keep this brief updated when features change.

## Ideas not built

- Carryover for tied skin holes (explicitly not wanted so far); a tiebreaker for tied team scores (currently "Tie", no refund).
- Team betting on the Round Summary page (it only has dot payouts).
- Live hole-by-hole table and live betting preview on Live Leaderboard (only team score/skins and the individual list are shown).
- Undoing a whole live import after "Add live" (individual players can be edited by tapping their name on Live Leaderboard).
- Auto-guessing unnamed back-9 rows when two equal-size teams are both incomplete (currently manual on purpose).
- Per-hole dot tracking (only totals are wanted).
- Handicap index from rating/slope (data is now stored), net match play using hole handicaps, and a per-round tee override (tee is per course today).
- 27-hole courses: a course holding named nines, with the round picking first and second nine. Workaround today: save each combination as its own course (e.g. "Lakeside – Red/White"), photograph the first nine as Front 9 and the second as Back 9; per-nine handicaps save as printed.
