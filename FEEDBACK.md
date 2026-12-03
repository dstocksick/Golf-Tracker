# Feedback on the experiment build

Noted while the user tries it out. **All items below were built on `experiment` on 2026-12-02.**

1. **Profile button in the header.** Show the user's initials at the top right; tapping them opens the profile. Remove the Profile tab.
   - Open: display name is one field, so "Dan" gives only "D". Add first and last name?
   - The sync status and TEST COPY badge currently sit top right and would need to move.
2. **Profile: simpler email section.** Show just the email address with an "Edit" link to its right. No password field up front. Edit lets them enter a new email; ask for the password only when they go to save the change.
3. **Profile: password section.** Show only a "Change password" link; the password fields appear when it is tapped.
4. **Players on events.** When creating an event, be able to add players to it.
   - Open: should the event's players be pre-selected when starting its rounds? Also record who is in each game (e.g. not in dots) once for the whole event?
   - User: select players from my group, plus an option to select others outside the group.
   - Note: this changes the earlier decision that events stay inside one group.
   - Open: how are outsiders added? Name only (guest), and/or an event invite code for people with accounts. What can they see?
5. **Group membership.** A person can be in one group, several, or none.
   - Current build allows all three, but team rounds and events need a group, and switching groups is only on the Group tab and Start Round. Multiple groups not yet tested through the screens.
   - **Decided:** someone with no group can create events and play team rounds (with guests, or people invited by event code).
   - Build note: events and team rounds can no longer require a group, so data layout and access rules change. Money settings need a home on the event or round. Do this together with #4.
6. **Guests.** Be able to add a guest for someone who doesn't have a sign-in yet.
   - Current build: guests can only be added on the Group tab.
   - Proposed: add a guest wherever players are picked (event, round). When the guest later creates an account they can claim their history, approved by the group admin, or by the event/round creator if there is no group.
7. **Hole-by-hole scoring.** Use the "Hole Score Entry" design. Fairway as left / hit / right symbols; green as long / short / left / right / hit.

**Choices made while building, open to change**
- First and last name added (optional) so the button can show two initials.
- Starting a round in an event ticks the event's players; "not in dots" is set once per event and applies to new rounds.
- The score design's "Next" records par when a score was not touched; "back" does not.
- Putts, fairway, green and penalties are on the one-player screen only.

## Built on 2026-12-02 after discussion

8. **Groups are social only.** No choosing a group when playing a round. Groups are for friends who want to play together or see each other's rounds, including round details for anyone in my group.
9. **Later (not built):** notify a user when someone in their group completes a round.
