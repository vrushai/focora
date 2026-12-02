# Focora group study and planning improvements

## What will change

- **Shared group focus:** Replace the solo timer with a room tied to a study group. Starting opens a waiting room; the shared countdown begins only when a second member joins. Members see the same start/end times, timer, and participant list. Non-members cannot join.
- **Today's group goal:** Add an explicit Publish action instead of saving the goal on blur. Publishing updates the shared group goal; members can see it after refresh or automatic sync.
- **Plan My Day:** Make schedules exam- and deadline-aware, allocate realistic focus blocks and breaks, and clearly show work that does not fit the available time. Keep direct focus links and saving revision blocks as tasks.
- **Finish and release:** Smoke-test group chat, the public Doubt Library, and notifications; verify the new flows with real signed-in group members; confirm the public release and update it after checks; provide a short invite-and-first-use walkthrough.

## Technical approach

- Store group rooms and participants in protected database tables. Use database functions for starting, joining, leaving, and ending rooms; enforce membership and the two-member start rule in the database, not just the page. Store authoritative start/end timestamps so every member sees one clock.
- Keep the existing group goal data and permissions, but save changes only on an explicit Publish action. Keep the planner in the existing page and use the user's tasks, priorities, durations, and exam dates as scheduling inputs.
- Add focused coverage for the planner's scheduling rules and validate membership, room timing, goal visibility, and public release end to end. Record the new database-backed group-room decision in the project guidance.