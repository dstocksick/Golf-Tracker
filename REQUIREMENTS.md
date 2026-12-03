# Requirements

Part 1 is what the app does today (v1.2), checked against `index.html` and `PROJECT_BRIEF.md` on 2026-12-02.
Part 2 is limits found in that review. Part 3 is new requirements under discussion; nothing there is agreed or built.

---

## Part 1: Existing requirements (v1.2)

### General (G)
- **G1** Web app used mainly on phones, hosted on GitHub Pages. Title "FlagstickIQ" (was "The 2026 Lake Open"). (The subtitle was removed on `experiment`.)
- **G2** No sign-in. Anyone with the link can view and change everything.
- **G3** Data is shared and updates on all devices in real time, with a sync status shown.
- **G4** Light theme only.
- **G5** Deletes and other consequential actions use an in-app confirm, not browser pop-ups.
- **G6** Eight tabs: Live Leaderboard (opens first), Roster, Start Round, Team Creation, Team Results, History, Player History, Courses.

### Roster (R)
- **R1** Add a player by name; remove with confirm.
- **R2** Removing a player keeps their name in past rounds.
- **R3** Show each player's average gross, weighted toward recent rounds (0.6 per round back).

### Starting a round (S)
- **S1** Needs at least two players on the roster.
- **S2** Ask only for course and date (date defaults to today).
- **S3** Offer known courses as tappable buttons (card on file first, with par); allow typing a new name.
- **S4** A typed name matching a known course is saved with the known spelling.
- **S5** Only one live round at a time.

### Live round (L)
- **L1** Anyone can view the live round and add scorecard photos from their own phone.
- **L2** Two people adding cards at once must not overwrite each other.
- **L3** Show team best-ball score and skins through the holes known so far.
- **L4** Individual list: holes played, running gross, score to par and sort by to par when the course has par.
- **L5** Change a player's team from the list.
- **L6** Tap a name to edit that player's 18 holes and team; dots and greenies are not touched.
- **L7** A gold dot marks the Live Leaderboard tab while a round is live.

### Scorecard photo import (P)
- **P1** Take or choose a photo; choose Front 9, Back 9 or Full 18 (smart default).
- **P2** AI reads names and gross scores only. Dots are never read from the photo.
- **P3** Show a review grid (player, team, 18 holes, front/back/total, AI notes) before anything is added.
- **P4** Match names to the roster; rows can be reassigned or ignored.
- **P5** If no names are visible, match by row order only when it is unambiguous, and flag it.
- **P6** A new half never erases the half already entered.
- **P7** Team defaults to the player's current team, then a teammate's on the same card, then a new team.

### Completing and editing a round (C)
- **C1** Final review of players, teams, gross and holes, with manual entry of dots and greenies.
- **C2** Completing asks: "This will end the round for all players and teams. Are you sure?"
- **C3** At least two players, each with a gross score.
- **C4** Finished rounds can be edited or deleted. Gross-only entry is allowed (no team result without holes).

### Team creation (T)
- **T1** Pick who is playing and 2 or 3 teams.
- **T2** Suggest teams balanced on recency-weighted average, with equal sizes (within one).
- **T3** Players can be moved by hand after the suggestion.

### Team scoring and money (M)
- **M1** Team score is best ball: lowest gross per hole, summed. Lower total wins.
- **M2** Skin: a team wins a hole outright. Ties count for nothing; no carryover.
- **M3** Each player pays $5 into the pot.
- **M4** Each member of the winning team gets $2 back (nobody on a tie).
- **M5** Each greenie pays $0.25 x number of players, to the individual.
- **M6** The rest is divided by total skins; each team's share is split evenly among its members.
- **M7** No skins: the rest is split evenly among all players.
- **M8** Payouts round to the nearest quarter and always add up to the pot.
- **M9** A player with no team pays in and can earn greenies, but no refund or skins.
- **M10** Dots are a separate game: every pair of players settles $0.25 per dot of difference.

### Team Results, History, Player History (H)
- **H1** Team Results (finished rounds): pick a round; team score, skins, betting payouts with the calculation shown, hole-by-hole table.
- **H2** History: one line per round (date, course, players, winner); expands to scores, teams and dots.
- **H3** Round Summary: scores, to par for full 18s, and dot payouts.
- **H4** Player round view: hole by hole against par with scorecard marks and counts.
- **H5** Player History: gross per player per round, with total and average.
- **H6** Scoring vs par: average to par, par 3/4/5 averages, birdie/par/bogey/double+ percentages (full 18s on courses with par).

### Courses (K)
- **K1** List every course played or added by hand.
- **K2** Store par, hole handicap and per-tee yardage, rating and slope.
- **K3** Read the printed card from a photo (halves merge), then review before saving.
- **K4** Choose the tees the group plays.
- **K5** Hole handicaps are 1 to 18 with no repeats within a nine.
- **K6** Card info added later applies to rounds already played (linked by course name).

### Technical constraints (X)
- **X1** Single `index.html`, no build step.
- **X2** Firebase Firestore for data; one Cloud Function calls Gemini, and the key stays on the server.
- **X3** Near-zero running cost apart from prepaid Gemini credits (roughly 2 to 3 cents a photo).

---

## Part 2: Limits found in the review

1. A live round started by mistake cannot be cancelled. It has to be completed, which needs two players.
2. The default round date uses UTC, so in the evening (US time) it can show tomorrow.
3. No way to leave a player out of dots; a blank counts as zero and is settled against everyone.
4. Money amounts ($5, $2, $0.25) are fixed in the code.
5. Suggested teams are not carried into the round.
6. Player History sorts by total strokes, so players with fewer rounds appear first.
7. Completing needs two players, so solo rounds are not supported on that screen.
8. One shared data set and one live round: a second group cannot use the app separately.
9. The scorecard reader and database are open to anyone who finds them.
10. Round Summary shows dot money only, not team betting.
11. 9-hole and partial rounds are left out of Scoring vs par.
12. 27-hole courses need each nine combination saved as its own course.

---

## Part 3: New requirements

**2026-12-02:** N4, N6, N7 and N9 to N15 are built on `experiment` for testing (not live). The "Status" column below records where discussion stood before the build.

Also agreed: anyone can create an account; joining a group needs its invite code; guests are allowed and claiming history needs admin approval; several groups per person and several admins per group; each group sets its money values and can switch games off; personal rounds are private unless shared; events belong to one group; tees are chosen per round.

| ID | Idea | Status | Open questions |
|----|------|--------|----------------|
| N1 | Insights page with calculated stats | Idea | Which stats matter most? |
| N2 | AI summary of a player's game | Idea | Per round, per season, or both? |
| N3 | Ask questions about your rounds | Idea | Own data only, or the group's? |
| N4 | Record putts, fairways, greens in regulation, penalties | Idea | Will players enter these during a round? |
| N5 | Import data from Garmin | Researched: user uploads their own Garmin export (official golf API is partner-only) | What does a real export contain? |
| N6 | Leave a player out of dots | Idea | Per round or a standing setting? |
| N7 | Protect the scorecard reader and AI features | Idea | Passcode or real accounts? |
| N8 | New name and home screen icon | Done on `experiment` | FlagstickIQ; icons in `icons/` |
| N9 | User sign-in (see A1 to A3) | Discussing | Who can sign up? Who can see and edit what? Can people play without an account? |
| N10 | Use the app for personal rounds or for team rounds (see U1) | Discussing | How are personal rounds scored? Who sees them? 9 holes? |
| N11 | User-created groups (see GR1 to GR3) | Discussing | Multiple groups per person? Admin rights? What do members see? Money settings per group? |
| N12 | Events (see EV1, EV2) | Discussing | One group per event? Can personal rounds count? What do standings show? |
| N13 | Shared course list (see CO1) | Wanted | Who can edit a course? How are same-named courses told apart? |
| N14 | Profile page and account deletion (see PR1 to PR5) | Deletion rules agreed | Which profile fields? |
| N15 | Roles and permissions (see RL1 to RL7) | Agreed | none |

### Added from feedback, 2026-12-02 (built on `experiment`)
- **F1** Initials at the top right open the profile; there is no Profile tab. Optional first and last name.
- **F2** Profile shows the email with an Edit link; the password is asked for only when saving. Password fields appear after "Change password".
- **F3** Players can be added to an event: from the group, as guests, or by event invite code for people outside it.
- **F4** A person can be in one group, several or none. Events and team rounds work without a group.
- **F5** Guests can be added wherever players are picked, and can claim their history later (not for a one-off round with no group or event).
- **F6** Hole-by-hole scoring follows the "Hole Score Entry" design, for one player or a group of up to four. Fairway: left, hit, right. Green: long, short, left, right, hit.

This replaces the earlier decision that events belong to one group.

### Groups are social only (agreed 2026-12-02, built on `experiment`)
- **GS1** No group is chosen when playing a round or creating an event.
- **GS2** Anyone who shares a group with a round's starter or a player can see the round and its details, including rounds from before they joined.
- **GS3** Personal rounds are visible to groups unless marked private.
- **GS4** Money settings are set per round, prefilled from the last one; events keep their own.
- **GS5** Only whoever started a round, or the app admin, can delete it.
- **GS6** Later: notify a user when someone in their group completes a round.

These replace the earlier decisions about group money settings, private-unless-shared personal rounds, events belonging to a group, and group admins deleting or correcting rounds (RL5, RL6).

### Playing with others (agreed 2026-12-02, built on `experiment`)
- **PW1** Round choices are Just me and With others.
- **PW2** Starting a round offers to join one already in progress at the same course and date; no approval needed from someone who shares a group.
- **PW3** Each person keeps their own score. Someone not using their phone is scored by whoever takes on their card.
- **PW4** The starter can correct any score, sets teams and money games, and completes the round.
- **PW5** Money games start switched off. Live leaderboard and bets cover everyone in the round.

### Handicap (2026-12-02)
- **HC1** The profile shows the handicap and how many rounds are used to calculate it.

### Automatic dots (2026-12-02)
- **DT1** One dot for a fairway hit, one for a green hit, one for one putt or no putts, worked out while scoring one player.

- **DT2** Dots are always counted, in Just me and With others rounds. Money applies only when betting on dots is switched on.

### N12 Events
- **EV1** Users can create an event, such as the Lake Open.
- **EV2** A round can be designated as part of an event.
- **EV3** Any signed-in user can create an event, with or without a group.

### N14 Profile and account deletion
- **PR1** Each user has a profile page to update their personal information.
- **PR2** A user can completely delete their account and all of their data.
- **PR3** A user can delete only their own data, never anyone else's (exceptions in N15).
- **PR4** Final results (winner, skins, payouts) are preserved. As built: the server saves them just before a player's data is erased.
- **PR5** Deleting an account erases the user's name and hole scores. Other players' scores and saved results stay unchanged, and those results are locked.

### N15 Roles and permissions
- **RL1** The app admin (the owner) can do whatever is necessary, including editing or deleting any data. Passwords remain unreadable (A3).
- **RL2** A user can delete their own personal rounds at any time.
- **RL3** Whoever started a live round can cancel it while it has no scores.
- **RL4** A user can remove themselves from a team round; saved results stay as in PR5.
- **RL5** Only a group admin can delete a whole team round, and it can be restored for 30 days.
- **RL6** A score can be corrected by the player, whoever started the round, or a group admin.
- **RL7** A group containing other members' rounds cannot be deleted; its admin hands it over and leaves.

### N13 Courses
- **CO1** All users share one course list.

### N11 Groups
- **GR1** Users can create groups.
- **GR2** Members can see and compare with others in their groups.
- **GR3** People outside the original friend group can create their own groups.

### N10 Personal and team rounds
- **U1** A user can score a personal round or a team round.

### N9 User sign-in
- **A1** Sign in with email address and password.
- **A2** Each user has a display name, which is what others see.
- **A3** Passwords are stored securely; nobody, including the app owners, can see them in plain text.
