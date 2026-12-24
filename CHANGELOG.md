# Changelog

What changed in each release of Sloppanizer. New entries go under "Unreleased"; `pnpm release <version>`
moves them under the version's heading, sets the version everywhere and tags the commit `v<version>`.
Versions follow `major.minor.patch`: a new minor release when the web app needs something new from the
server, a patch release for fixes. While the server is on an older minor release than the web app, the
app shows "Sloppanizer is updating".

## Unreleased

## 1.7.0 (2026-12-24)

- Linked projects: "Link a Blackboard project" on a project (your own or a shared one) links a whole project
  in Blackboard. All its boards show up on the project here, also the ones made later. The link can be set
  and taken off from Blackboard as well. API: `GET /api/v1/blackboards/projects`,
  `POST` and `DELETE /api/v1/projects/{id}/blackboard-projects/{project}`.
- Blackboard introduces itself once per account: four short pages with pictures on the next visit. Closing it
  in any way is remembered on the server.

## 1.6.0 (2026-12-24)

- Blackboards: todos and projects (your own and shared ones) have a "Blackboards" section with the boards
  from blackboard.omeldar.com connected to them, each with a picture. "New blackboard" makes one and opens
  it, "Connect" adds one you have. In Blackboard, a board can be connected to projects and todos from here.
  Boards are private: other members of a shared project do not see yours. Needs
  `SLOPPANIZER_BLACKBOARD_KEY`. API: `/api/v1/todos/{id}/blackboards`, `/api/v1/projects/{id}/blackboards`,
  `/api/v1/blackboards`.

## 1.5.0 (2026-12-16)

- Linked issues (S5#20): a web link to a GitHub issue or pull request, or a GitLab issue or merge request,
  shows its state next to it on the todo (Open, Closed, Merged, or Unknown with the reason on hover), so a
  todo still in progress whose issue is done stands out. Public ones work as they are; private ones and
  self-hosted GitLab need `SLOPPANIZER_GITHUB_TOKEN`, `SLOPPANIZER_GITLAB_TOKEN` or
  `SLOPPANIZER_GITLAB_HOSTS`. API: `GET /api/v1/todos/{id}/issues`.
- Dependencies: cross-spawn 7.1.2 (through the MCP SDK; GHSA-ghv9-86vm-4v8m, command injection on Windows),
  minimatch 11.0.9 and glob 14.0.7 (through @fastify/static; GHSA-cf2h-pxjq-68xw and three moderate
  advisories). Lockfile only.
- Deleting a project (S5#24): "Delete project…" at the bottom of Edit project (the project page's button or
  the sidebar's ⋯ menu), and "Delete project" in the sidebar menu, open a confirmation that says what
  happens (its todos move to the Inbox with a line in each history, its notes stay without a project, its
  intake keys are deleted) and asks to type the project's name. Deleting from the project's own page goes
  to the Inbox. Only in your own tab: a shared project is still deleted by its owners under Share and
  settings. Same `DELETE /api/v1/projects/{id}` as before; the server is unchanged.
- Projects page (S5#23): "Projects" in the sidebar (or `/projects`, or Manage projects in the palette) lists
  every project with its address, open todos and active intake keys, with New project, Archive and Restore
  (archived ones folded away), and your shared projects with your role and Share and settings. Each project
  has a settings page (`/projects/<slug>/settings`, from its row, its page's Settings button or the sidebar
  menu): name, address (the slug; the page follows a new one), description and color; its intake keys
  (only that project's, made for it without choosing, changed or revoked there); Archive or Restore; and
  Delete, which names what happens (todos to the Inbox, notes without a project, intake keys deleted) and
  asks to type the project's name first.
- Intake keys can be changed (S5#23): "Change" on a key edits its name, the sites that may use it and its
  limit per hour, without a new key, on the project's settings page and under Settings, Intake keys. API:
  `PATCH /api/v1/intake-keys/{id}` (browser session only); a revoked key answers 409, and its project and
  site name cannot be changed.
- Intake keys: your other websites can send bug reports and feature requests into one of your projects.
  Under Settings, Intake keys, a key is made for one project, a site name (label `source::<site>`), the
  sites that may use it from a browser and a limit per hour; it is shown once and can be revoked. Sites post
  to `POST /api/v1/intake` (no sign-in, the key in the body); the key can only add a todo to its project.
  10 reports per 10 minutes per IP, size limits, a hidden bot field. The visitor's text is kept as plain
  text, and reports never get the `agent` label. Form to copy and API: `docs/INTAKE.md` (#60).
- Bug reports and feature requests: when one is marked done (in the app, in bulk or through MCP), the
  user who sent it gets a notification in the bell, which opens what they sent: title, description (as
  plain text, as they wrote it, even if it was edited since), the page and the time. The link to the
  sender is stored with the report (new table `feedback_reports`, migration 0021), not read from the
  "Sent by" line. Reports sent before this release are linked by the migration through the requester the
  form set (their page is not recovered). MCP `list_notifications` lists them as `Bug report "<title>"`
  (S5#21).
- MCP connectors (OAuth): access tokens last 1 day instead of 30; the client renews them with its refresh
  token, which rotates on every use. A refresh token used again more than 60 seconds after its first use
  ends the connection (it was copied), and so does a refresh while the account is disabled. Connections
  made before keep working: their access token runs out on its old date and the next refresh gives
  day-long ones. Under Settings, API tokens a connected app stays listed as active until the connection
  ends. The consent page says when the app registered (security review L9, #45).

## 1.4.0 (2026-12-01)

- Status "Closed": for a todo that will not be done (decided against, overtaken, not needed any more). It
  ends the todo like Done: out of the lists, Next up, the week and the project's open count, it stops
  blocking, a repeating one gets no next occurrence, and planning it changes nothing. Unlike Done it has
  no duration and is not counted as done in Statistics (a standup lists it with the done ones, as
  "Closed"); a closed subtask leaves its parent's progress total. The board has no column for it: closed todos sit in Done, marked "closed",
  with the same "since" window. Set it from a todo's Status field, the selection bar, "Assigned to you"
  or `update_todo` (MCP); "Mark done" on a closed todo reopens it. Lists take `status=closed`, and
  "Show recently done" in a project lists closed todos too.
- API and database: `status` accepts `closed`; `doneAt` is now the moment a todo ended, done or closed,
  and is cleared when it is reopened. Migration 0019 widens the status check by rebuilding the todos
  table on the first start, outside drizzle's transaction (see `src/db/rebuild-todos.ts`).

## 1.3.1 (2026-11-30)

- Next up, "Assigned to you": each todo of a shared project shows its number in that project (`S7#3`) and has
  its selection box. Selected ones get a bar with Done, Status and Priority, sent to each project as one
  bulk change, with Undo (S5#22).
- Lists: the round done button sits in the middle of its row also when the row has a second line (reasons
  such as "overdue"), instead of on the title line (S5#22).

## 1.3.0 (2026-11-29)

- Mermaid diagrams: a ```` ```mermaid ```` block in a todo description, comment, note, meeting note or person
  note draws as a diagram, in the light or dark theme. One that does not parse shows its text and a short
  error line. The renderer loads only on a page with a diagram (S5#16).
- Lists (Next up, Inbox, projects, also in shared projects' tabs): the checkbox selects a todo instead of
  marking it done. A bar over the list then changes all selected todos at once: done, status, priority,
  move to a project or the Inbox, add or remove labels, requested by (replaces it, after a warning naming
  what gets overwritten), add contacts, planned day, due date, and in a shared project the assignee. Each
  change shows what it did, with Undo. Shift-click selects a range, `v` selects the cursor row, `Esc`
  clears. Marking one todo done is the round button at the end of its title line, or `x` as before
  (S5#14).
- API: `POST /todos/bulk` also takes `labels`, `requestedBy`, `addRequestedBy`, `removeRequestedBy`,
  `contacts`, `addContacts`, `removeContacts` and `assignee`; the MCP `bulk_update` takes the people
  fields (S5#14).
- Shared projects in your own planner and Week view (S5#13): the planner's todo search finds the todos of
  your shared projects, and you plan them (time or a day) next to your own, each marked with its project
  and opening in its project's tab. Planning a todo nobody is on (a block, or a planned day in the Week view,
  the todo's Planned field or MCP) assigns it to you; someone else's stays theirs and the toast says so.
  Your time in shared projects shows in the planner, today's plan, Statistics ("<project> (shared)") and the
  calendar feed; the Day row, To plan and the Week view list the shared todos assigned to you, and Search
  lists matching todos of your shared projects. In a project's own tab every member's time shows with whose
  it is; leaving a project deletes your time there. MCP: `plan_time` takes `S7#12`, `list_plan` lists
  `block S7:5`, `move_block` and `delete_block` take it.
- Settings, Files: every uploaded file with its size, age and where it is linked from, a filter for files
  not used anywhere, and Delete (asks first, frees the space at once). Open it from Settings ("Manage
  files"), the command palette or `/settings/files`. API: `GET /attachments`, `DELETE /attachments/{id}`
  (browser session only) (S5#11).
- Files are limited to 1 GB per account by default (was 2 GB; `SLOPPANIZER_FILES_LIMIT_MB`) (S5#11).
- Draw: every Markdown field (todo descriptions, comments, notes) has a Draw button next to Attach file.
  It opens a canvas for mouse, finger or pen (with pressure): six colours, four sizes, eraser, undo, redo
  and clear on a white page, also on phones and in the dark theme. Insert stores the drawing as a PNG and
  puts it where the cursor was (S5#17).
- Draw on your phone: the same dialog shows a QR code. The phone opens it without signing in, draws full
  screen and taps Send; the computer shows the drawing to insert. The code works once, for 10 minutes,
  only for that dialog, and the file counts against the account's file limit (S5#17).
- Edit drawing and copies: a drawing keeps its strokes inside the PNG. "Edit drawing" under a drawing (in
  a description, a note or your own comment) opens it to change it; saving stores a new file and links it
  in place of the old one. A new drawing can start from a copy of a recent one (S5#17).

## 1.2.2 (2026-11-27)

- Sign-up goes through omeldar as soon as "Sign in with omeldar" is on (`SLOPPANIZER_AUTH=both`, not only
  `oidc`): /signup opens "Create an account with omeldar", and the own sign-up API answers 410. A sign-up
  here made an account auth.omeldar.com never knew, which then could not move its sign-in (S5#18).
- "Move my sign-in" also offers "Create an omeldar account", for accounts made here after the admin's
  import to auth: omeldar then has no account with their Sloppanizer username and password, and says the
  password is wrong. The new omeldar account is bound to theirs once the admin approves it at omeldar
  (S5#18).
- Notifications open the todo where it lives, from any tab: an own todo opened from a shared project's tab
  went to "this todo does not exist" (it was looked up in the shared project); it now opens your own tab,
  and a shared project's todo opens that project's tab, also from another shared project (S5#19).

## 1.2.1 (2026-11-27)

- Notifications: long comment text and the hover background stay inside the panel. The panel was 40px
  wider than its popover, so text ran past the border; long words and links now wrap, and a long todo
  title ends in "…" (S5#12).
- "Confirm it is you" with omeldar asks auth.omeldar.com for the account you are signed in with. When the
  browser is signed in at auth as another account (e.g. omerovie while you use akotami), the popup now asks
  for your account, prefilled and editable, instead of showing the other one read-only (S5#10).

## 1.2.0 (2026-11-27)

- The breadcrumb at the top left links back: every step but the page you are on is a link (keyboard, a
  middle click opens a new tab). A project page starts with "My todos", which in a shared project goes back
  to your own todos; a subtask shows its parent (S5#8).
- Move a todo into a shared project: its Project field lists your shared projects too. The todo is copied
  there with its comments, checklist, subtasks, labels, people, web links and files, assigned to you, and
  the original is marked done with a link to the copy. Inside a shared project the field lists your own
  projects and Inbox, to move it back (S5#7).
- Sharing a project shows who has access: each person with Owner or Member and since when, "(you)", users
  suggested as you type, and a line saying who was added (or already had access); an unknown username says
  so. Open it from a shared project's tab ("Share" under its name) or the sidebar menu ("Share and
  settings") (S5#7).
- API: `POST /todos/{id}/move` (`spaceId`, `projectId`), and `members[].addedAt` on shared projects. MCP:
  `move_todo` (S5#7).
- Projects can open as a board: Settings, Projects, "Open projects as" List or Board. Saved to your
  account, so every device and shared project follows it; the switch on a project still changes the view
  for that visit (S5#3).
- One-time meetings: in the Planner, Plan time has "Work" and "Meeting"; a meeting there happens once,
  on that day, and counts as time in meetings. New meeting on the Meetings page has "Repeats" and "Once".
  A one-time meeting moves with a drag without asking which dates, and removing it deletes it (S5#5).
- People in meetings: add people (from People, Sloppanizer users, or a new "First Last") to any meeting,
  in its dialog or on its page. Statistics has "In meetings with whom": the hours in meetings per person
  (S5#5).
- MCP: `plan_meeting` plans a one-time meeting with its people, `meeting_people` adds or removes people,
  `list_meetings` shows them and `work_stats` lists the meeting time per person (S5#5).
- API: a meeting's `schedule` without `rule` is a one-time meeting; meetings have `oneTime` and `people`
  (`people`, `addPeople`, `removePeople` on create and update); occurrences have `oneTime`; `/stats/overview`
  has `meetingPeople` and `meetingMinutesWithoutPeople`. Export format 9 adds `meeting_people` (format 8 and
  older still restore). Migration 0015 (S5#5).
- Notifications: a bell in the top bar with the unread count. You hear when someone assigns you a shared
  todo, mentions you with `@username` in a comment, comments on a shared todo assigned to you (or on an own
  todo, by one of your API tokens), or marks a todo of yours "action needed". Nothing you do yourself in the
  browser notifies you; what your tokens (MCP clients, scheduled runs) do does. Opening one marks it read
  and goes to the todo; "Mark all read" clears them (S5#6).
- Action needed: a marker with a reason on a todo, for what only you can do (an assistant's scheduled run
  sets it when it gets stuck). It shows as a badge in lists, as a note at the top of the todo with "Done,
  remove", in its own group at the top of Next up, and as a filter in the Inbox and project lists (S5#6).
- MCP: `update_todo` and `create_todo` take `actionNeeded` (a reason, `""`, or `null` to remove it),
  `list_todos` filters by it, todo lines show `ACTION NEEDED: …`, and `list_notifications` lists (and can
  mark read) the notifications (S5#6).
- API: `actionNeeded` on todos (create, update, bulk) and `?actionNeeded=true|false` on `GET /todos`;
  `GET /notifications` and `POST /notifications/read` (never inside a shared project). Migration 0016 (S5#6).

## 1.1.1 (2026-11-26)

- Date fields on a todo, in New todo and in a repeat's "Ends" no longer show a second border with a
  gap left and right around the field (S5#1).
- Statistics: "When you work" shows worked time per weekday, as the average of one such day (and the
  total and number of days in the table), instead of a weekday-by-hour grid. That grid added up every
  Wednesday of the period in one cell, so a single hour could read "2 h" (S5#4).

## 1.1.0 (2026-11-26)

- Move your sign-in to omeldar: accounts that still sign in with their Sloppanizer password see a line
  under the top bar and a section on the Account page; "Move my sign-in" binds their omeldar account
  (auth.omeldar.com) after a fresh sign-in there. "Later" hides it for a day. With
  `SLOPPANIZER_LOCAL_LOGIN_UNTIL` the own login, sign-up and reset stop on that day; the banner and the
  login page name it beforehand.

- Shared projects: a todo can be assigned to one member ("Assigned to" in the todo, `@username` on its
  row). Only members can be assigned; someone who leaves is taken off its todos. Your own Next up lists
  the todos assigned to you in shared projects under "Assigned to you", each with the project it comes
  from; tick it done there or open it in its project (#15).
- MCP: the lists, Next up, overview, search and list_projects include the shared projects you are a
  member of. Their todos read `S7#12`, with project and assignee; `scope` and `assignee` filter them, and
  get_todo, update_todo (`assignee`), create_todo, mark_done, add_comment, get_activity and check_item
  work on them. API tokens of a member may now work in a shared project with the token's scope (#15).

## 1.0.0 (2026-11-19)

- Projects: edit a project's name, description and color from the project page or its menu in the
  sidebar. New projects start with a color no other project uses yet (#17).
- Releases have real versions (this changelog, `pnpm release`, git tags `v<version>`); the web app and
  the server image carry the version and the commit (#16).
- A banner says when Sloppanizer is updating (the server is still on the previous release for a few
  minutes) and when a new version is ready in an old open tab, with a Reload button (#16).

- Recurring view (`g r`): every repeating todo once, with its rule, next date, how often it was done
  and its planned time. Marking one done never hides it (#12).
- Planned time repeats with a repeating todo: plan it once and it comes back on every date, also after
  one is done. Move, resize or remove one date, this and following, or all, like a calendar. The calendar
  feed, MCP (`list_plan`, `plan_time` with `repeat`, `list_recurring`) and exports include it (#12).

- Planning time for a todo in the Planner also plans it for that day, so it shows in the Week view.
- Settings, Calendar feed says that calendar apps pick up changes only every 8 to 12 hours, some once a
  day.
- Statistics (`g c`): worked time per project, per requester and per week, focus next to meetings,
  created vs done, when you work (weekday × hour), done per day and time to done, for this week, 4
  weeks, 3 months, this year or any dates; every chart also as a table. Worked time is planned time
  that has already happened. MCP tool `work_stats` (#18).

## 0.1.0

Everything before numbered releases: todos, notes, people, the planner, meetings, accounts, the hosted
MCP server and the AI assistant. See the git history for details.
