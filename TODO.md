# To-do

Running list of open questions and actions. Add items as they come up; move finished ones to Done with the date.

## Questions to decide
- **Invites (agreed 2026-12-03):** search for people with accounts, who get a pending invite to accept or decline; otherwise send a link with the code. No list of groups to pick from. Decided 2026-12-03: the link is sent from the phone's own text or email, and Let others find me is on by default. Agreed safeguards: 3-letter minimum, names only, exact email search, dot on the tab, one pending invite per person, cancel. Build the page and link first, then search.
- **Balanced teams:** it no longer belongs on the Group page. Where should it go?
- **Add other players (optional):** use this in place of "Who is playing?"
- **Remember who you are scoring** between rounds?
- **Handicaps on the Group page?**

## Actions
- **Indoor rounds (added 2026-12-30, released):** tell Brian: rounds have `indoor: true/false` (missing means outdoor); the phone app needs a way to set it, and must skip indoor rounds if it ever works out a handicap.
- **Individual mode (Milestone 14, web part; committed on `experiment`):** try it on the emulators (milestone doc, Step 10a web items) at 375px: Game card, groups and tee-off order, skins and ties, closest to pin by group, a stopped player, results and payouts, switching back to Teams. Release web and functions together (no backfill needed), then the phone build; ask everyone to update before the first individual round.
- **Score checks (Milestone 12, web part; committed on `experiment`):** try it on the emulators (milestone doc, Step 9 "Score checks" 1 to 3 and 5), at 375px including the amber line. Release the web app before the phone build, so both apply the rule from the same day.
- **Tee-off order, closest to pin and closest-to-pin dots (Milestone 7; committed on `experiment`):** try it in the browser at 375px and against FlagstickIQ-Mobile on the emulators, then release and deploy functions. Move to Done once tried.
- **Groups of five and Stop scoring (Milestone 8; committed on `experiment`):** try it on the emulators (milestone doc, Step 9), including 375px with five cards and the stop panel. Deploy web and functions before the phone build is used on a real round.
- **Saved results for the phone (Milestone 9, web part; committed on `experiment`):** try it on the emulators (milestone doc, "Try it on the emulator" steps 2 to 4). Release order: deploy functions and check `roundResults` is listed, run `scripts/save-results.js --live <key.json>` (needs a service-account key from the Firebase console; keep it out of the repo), read the list, then `--write`. Only then ship the phone build. The phone's test fixture (`test/support/results_fixture.json`) is written by `node scripts/make-results-fixture.js` (done 2026-12-19, not committed in FlagstickIQ-Mobile).
- **Try on the live site:** the Send invite button on your phone, and joining from the link.
- **Groups page, step 2:** search and pending invites, after step 1 is approved.
- **Refilling the test copy:** `scripts/seed.js` no longer works now that live data is locked. Replace it with one that copies through the read-only access (done by hand 2026-12-03). Also export the test data after changes (`firebase emulators:export .emulator-data --project demo-golf --force`), since an unclean stop loses them.
- **Phone read access:** save the key as a network secret in the Golf-Tracker cloud environment, delete the local key file, then try a question from the phone.
- **Check the live app:** sign in, confirm History, Lake Open standings, courses and handicap.
- **Check the live data:** it showed 2 users and 2 groups on 2026-12-03. Are both expected?
- **Try with one friend:** join by code, claim guest history, approve it.
- **Try scorecard photo reading** on the live site.
- **Tell friends** that private rounds are still visible to the app owner.

## Before any App Store release
- Privacy policy (include what the owner can read).
- Second sign-in step.
- 1024x1024 icon.
- Trademark and domain check for the name.

## Later ideas
- Notify when a groupmate completes a round, or asks to join or claim history.
- AI insights.
- Garmin import.
- 9-hole rounds.
- Purge deleted rounds after 30 days.

## Done
- 2026-12-03: New version notice.
- 2026-12-03: Groups page step 1, Group tab before Events, History shows My rounds first. On `master`.
