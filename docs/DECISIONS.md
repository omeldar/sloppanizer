# Decisions

Newest last. An entry that replaces an older one says so.

## 2026-11-14 Hosted MCP: token first, OAuth after

"MCP support" means an MCP endpoint in the hosted API that every account can use, not only the local stdio
server. Eldar chose "both, token first": `POST /api/v1/mcp` with an API token as bearer, then OAuth so
claude.ai custom connectors work.

## 2026-11-14 Branches and releases

Feature work goes on `feat/*` branches. Finished packages of features are merged into `dev` by Claude and
pushed (nothing deploys from `dev`). A release, `dev` into `main`, happens only when Eldar says so.
Replaces the step 5 habit of pushing straight to `main`.

## 2026-11-14 Direction: an AI-assisted planner that stays a simple todo app

Sloppanizer is meant as an AI-assisted planner for todos, and at the same time a plain todo list for things
not to forget (quick capture must stay quick, no AI needed). The AI inside the app is pluggable per account:
the Claude API (key stored on the server, works everywhere) or a local Ollama (the browser talks to it, so
only on that PC). Same features for both. Claude through the MCP connector stays as well.

## 2026-11-18 Meetings and the standup list (#13)

**Series model, reusable for repeating planner blocks (#12).** A meeting owns one or more series
segments: a schedule rule anchored at the segment's first date, an optional last date, a wall-clock start
time and a length. Single dates are changed through exceptions keyed by the original date (moved with
their own instants, or cancelled), like Google's original start time. "This one only" writes an
exception; "this and following" ends the segment the day before and starts a new one (the rule shifted by
the same days, or only "this one" is offered when no rule can say it); "all" changes the segment that
holds the date, so on a split repeat it says "from 27.11. on". Times stay on the wall clock in the
account's zone: a 09:00 meeting stays at 09:00 across DST and a zone change.

**The standup list is worked out, not stored.** It comes from the todos' history after the meeting's
window start (the last meeting date before setup, editable as "Count from"). Marks (said or dismissed)
are kept per standup and per meeting date, with the time of the newest activity the list showed. Activity
after that time brings a todo back, marked "new since you said it". Unticked items carry over to the next
date on their own. A todo in progress that a standup never marked is always on its list, even when it was
untouched for weeks, so the first list shows everything in progress.

**Answers to the open questions.**
- Marks are per standup, not across all standups.
- A dismissed todo comes back when it gets new updates, like a said one.
- Changes of only the due date, labels or project do not count as updates. Comments, description,
  checklist, subtasks, links, title, status and people do.
- Meetings are not in the calendar feed (they are usually in the work calendar already). Plan my day
  treats them as busy.
- The calendar feed (services/calendar.ts) leaves meetings out on purpose, as decided above; it is not
  a gap to fill.
- Subtasks are their own items, with the parent's title shown.

**The rest.** A meeting has a type, Standup or Other, preselected from the name. There is no "held"
button: a meeting happens on its dates. Each date can have one note (a normal note, linked). The summary
by the assistant runs only on its button and saves nothing.

## 2026-11-18 Todos on meetings, due at the next meeting, blocked on standups (#14)

**Todos added by hand.** Any meeting, Standup or Other, can have todos added by hand (fixed topics). The
link is its own table (meeting_todos), scoped per account like every other one. A todo stays on the
meeting on every date until the user removes it: ticks, done and the standup rules never touch it. On a
standup it is its own group under the worked-out list; the same todo can also be on that list when it
has news, because the list is about updates and the group is about topics. At most 100 per meeting.

**Due at next meeting.** A button sets the due date to the day of the meeting's next date that has not
ended: cancelled dates are skipped, a moved one counts on the day it moved to. Adding a todo to a meeting
never changes its due date.

**Blocked todos on standups.** Like a todo in progress, a blocked todo that a standup never marked is
always on its list, also without changes, until it is said or dismissed there. After that only new
updates bring it back. The rules per status are one pure function (services/standup-rules.ts).

## 2026-11-18 Versions and the updating banner (#16)

**One version, set at release.** The root package.json holds the release version; `pnpm release <version>`
copies it into every package, moves the changelog's Unreleased entries under it, commits and tags
`v<version>`. A test fails when a package carries another version. The server image gets the version and
commit as labels (and the commit in its start log); the web build reads its package.json and the commit
(Vercel's variable, else git). The health route answers only `{ ok, version }`.

**When the banner shows.** "Updating" only while the server is on an older *minor* release than the web app
(or below `MIN_SERVER_VERSION` when the web app declares one), so a fix release of one side never shows it.
"A new version is ready" whenever the server is newer than the page. Versions are polled from the health
route, no header on every answer, so CORS stays as it is. While updating, an unknown-route 404, an
"Unrecognized key" 422 or an answer the app cannot read turns into "available in a few minutes". The
banner is a grid row under the top bar, so it never covers the tab bar or the page.

**Not done here.** Bumping to the first real version (proposed 1.0.0) is part of the next release, by
`pnpm release`, when Eldar says to release.

## 2026-11-18 Recurring todos: their own view, and planned time that repeats (#12)

The full version was built (series with single changes), not the fallback.

**A repeat of todos is a chain.** Marking a repeating todo done makes the next todo (recurrence_prev_id
points back), as before. The Recurring view shows each chain once by its newest todo: rule, next date,
how often it was done, planned time. Done never hides it there.

**Planned time is a series owned by the chain.** It is a `series` row with owner_kind 'todo' and todo_id =
the chain's open todo, moved to the next todo when one is made and back when an untouched next is undone
(services/repeat-plan-owner.ts). Deleting the open todo deletes its planned time (cascade), like single
blocks. One planned repeat per chain (with parts after "this and following"); more time is single blocks.

**Its own rule, copied from the todo's.** Planning makes a schedule rule from the todo's repeat, moved to
the weekday (or day of month) it was planned on: time planned on Tuesday for a Monday todo comes back every
Tuesday. Changing the todo's rule later leaves the planned time as it is; stopping the repeat (no rule, or
counted from done) or passing its last date ends the planned time today, and past dates stay as history.

**Done comes from the todos, not from the series.** A planned date belongs to the newest todo of the chain
dated on or before it (shared `todoForDate`); it shows done when that todo is done. So no "done" exception
kind was needed; series_exceptions stay moved or cancelled.

**Repeats counted from the done date get no planned repeat.** Their dates are not known ahead; time for
them is planned one date at a time (the dialog and the API say so).

**This / following / all** work exactly like meetings: the edit logic moved from meetings into
services/series-editor.ts, which takes an owner. Cancelling all removes the planned time.

**Elsewhere.** The calendar feed has one event per planned date (moved ones at their new time, cancelled
ones left out, UID per date). MCP: list_plan shows planned dates, plan_time takes `repeat`, list_recurring
lists the repeats; changing single dates stays in the app, like meeting dates. Export format 8 carries the
rows; a todo's Markdown lists its planned time. All of it is scoped per account like the rest.

**Migration note.** Drizzle runs migrations in one transaction with foreign keys on, so `PRAGMA
foreign_keys=OFF` in a generated table rebuild does nothing and the drop cascades. 0008 keeps
series_exceptions aside during the rebuild; check any future generated rebuild for the same.

## 2026-11-18 Planned time plans the day (Week view in sync)

The Week view lists todos by their planned day; planner blocks did not set it, so planned time never
showed there. Creating a block for an open todo, moving it to another day or giving it to another todo
now sets that todo's planned day (a date change in its history, by whoever planned it). Deleting a block
leaves the planned day. Planned time that repeats with a todo (#12) does not move the todo's date: that
would shift the repeat itself. Blocks made before this change keep their todos' planned days as they were.

## 2026-11-18 Statistics (#18)

**Worked time is planned time that has already happened.** There is no timer, so the honest measure is
time blocks and planned dates of repeating todos whose end has passed, cut to the period. The page says
so. A block counts for its todo's project (Inbox without one, "Own title" for blocks without a todo) and
fully for each requester of its todo. Meetings are counted apart, never as worked time.

**Charts without a library.** Small SVG and HTML charts in features/stats/charts.tsx, nothing from a CDN.
Every bar list names and values each bar in text, so bars use one color (the validated blue) with the
project's own swatch beside the name; the user-picked project colors fail a chart palette check (too
light, too close for colorblind readers) and are kept as identity only. Two-series charts use the
validated blue and orange (checked against both app surfaces) with a legend; heatmaps use one blue ramp
in five steps, selected separately for dark and light. No stacked "hours per project per week" chart: it
would need more distinguishable colors than projects can have; the week's tooltip and table list its
projects instead. Every chart has a Table view with all its numbers.

## 2026-11-23 Sign in with omeldar

**The browser starts it, the API finishes it.** The web app (Vercel) and the API (VPS) are different hosts,
so there is no shared cookie. The web app builds the sign-in address with omeldar's client (no secret) and
keeps the pending sign-in in sessionStorage; the callback page posts the query and the pending sign-in to the
API, which exchanges the code with the client secret and returns the same session tokens as the own login.
One code path for sessions, refresh, multi-account and the MCP consent page.

**Who is who.** `accounts.auth_subject` holds the person's `sub`. First sign-in: by `sub`, else the
imported account named by `legacy_id` while it is unbound, else a new account (a free username like the
one at auth). Never by username or email, so a new person called "anna" does not get the old anna's data.
A Sloppanizer account disabled here stays disabled even when auth lets the person in; a pending one
becomes active (auth approved it).

**Confirm it is you in a popup.** A full redirect would lose the page and the waiting request. The
popup's callback hands the answer back over a BroadcastChannel: auth's pages set
Cross-Origin-Opener-Policy, which cuts `window.opener`.

**The client file is vendored unchanged** (`omeldar-auth.ts` in the server and the web app, excluded from
lint and formatting) so it can be updated by copying. The server adds the two Web Crypto types it expects
from the DOM lib (`src/webcrypto-types.d.ts`).

## 2026-11-25 Moving to omeldar, and the end of the own login

**A signed-in account binds its omeldar account itself.** Until now an account was bound only on a sign-in
with omeldar, through the `legacy_id` auth's import sets. That needs the import to have run for that
person; otherwise the sign-in makes a new, empty account. "Move my sign-in" binds from inside the session
instead: Sloppanizer's own "confirm it is you" first (within 10 minutes), so a stolen session cannot bind
someone else's omeldar account and keep the account after the session is revoked; then a fresh sign-in at
omeldar (`max_age=0`, in a popup like "confirm it is you", the username as `login_hint`). It refuses an
omeldar account that is bound to another account or whose `legacy_id` names another account, and an account
that is already bound. It binds `auth_subject` only: name and role follow at the next sign-in with omeldar,
like everyone's, so the move itself changes nothing else (an admin is not demoted mid-session). The own
credentials stay, for rollback. Each move is a `move_signin` line in the admin log.

**The end is a date the admin sets, not a fixed 30 days.** `SLOPPANIZER_LOCAL_LOGIN_UNTIL=YYYY-MM-DD`, the
day the own login stops (from 00:00 in `SLOPPANIZER_DEFAULT_TZ`). Unset means no end, so shipping this
changes nothing until the date is set; "30 days after the prompt ships" is the date 30 days after the
release. A date, not a duration from start, so restarts and redeploys never move it.

**From that day the own login stops for everyone, bound or not.** The login, passkey login, sign-up, setup
and reset answer 410 with a pointer to omeldar, before the credentials are checked, so the answer says
nothing about whether an account exists or moved. Refusing only unbound accounts would keep a second way in
for bound ones and would need the password checked first. Sessions that are still open keep working, and
"confirm it is you" with the own password or passkey still works for them, so someone who did not move in
time can still move before signing out. People who never moved and have no open session sign in with
omeldar: if auth imported them, with their old username and password (the `legacy_id` binding); otherwise
the admin helps. It only counts with `both`: with `local` there is nothing to sign in with instead (and
rollback must stay one switch), with `oidc` the own login is already off. The banner shows only with
`both`; with `oidc` an unbound account is bound at its next sign-in with omeldar.

**Shown once a day after "Later", never once it ended.** "Later" is remembered per account in this browser
for 24 hours. From 7 days before the end the line is amber; after the end it stays and has no "Later".

## 2026-11-25 Assignees in shared projects, "Assigned to you", shared todos in MCP (#15)

**One assignee per todo, only in shared projects.** `todos.assignee_id` points at a user account (ON DELETE
SET NULL). The server sets it only when the todo's account is a space and the user is a member of it
(active admins in the Sloppanizer project); anything else, also on personal todos, is a 422 with the same
answer for unknown names and non-members. A member who leaves or is removed is taken off every todo of that
project in the same transaction, with an `assignee_changed` line in each history by whoever removed them.
Todos never move between accounts, so a todo cannot leave its shared project with an assignee; moving it to
another project inside the shared project keeps it. A repeat's next todo keeps the assignee while they are
still a member. Assignees are left out of exports (`LOCAL_COLUMNS`), like comment token ids: they are
account ids of this server, and shared projects are not exported anyway.

**"My list" is Next up, worked out per project, not copied.** Your own tab's Next up shows "Assigned to you"
above the ranking (left out while a project or label filter is set): each shared project's own `/next` with
`assignee=me`, merged by score (one scoring function, same day, so scores compare), each row with a
"from <project>" badge in the project's color. The title opens the todo in that project's tab, where every
change is made; the box marks it done right there through the project (the `space` option of `api()`, so
the same membership check as a project tab). Nothing is stored on your own account, so there is nothing to
keep in sync. Inbox, Week and Board stay your own todos only; filters select own projects and labels.

**API tokens may enter shared projects.** Replaces "shared projects work from the web app only" (2026-11-23):
MCP clients are tokens, and the feature is to read and assign shared todos through them. A token of a
member's own account may send `X-Sloppanizer-Space` on the same routes a session may, with the token's
scope (a read token only reads); the history names "Member via <token name>". `GET /spaces` and
`GET /spaces/{id}` accept tokens (read); creating, renaming, members and deleting stay browser-session only.
Membership is checked on every request exactly as for sessions, so a token never reaches a project its
account is not in (tests: assignees.test.ts, "no path leaks").

**MCP: shared todos are `S<project>#<n>`.** Todo numbers are per account, so `#12` stays an own todo and
`S7#12` is todo 12 of shared project 7. `list_todos`, `next_up`, `overview`, `search` and `list_projects`
add the shared projects (each under its own heading, or ranked in for `next_up`), with `scope`
(all, own, shared) and `assignee` ("me", "none", "anyone", a username; own todos count as "me").
`get_todo`, `update_todo` (with `assignee`), `mark_done`, `add_comment`, `get_activity` and `check_item`
take `S7#12`; `create_todo` takes a shared project as `project` ("S7" or its name) and `assignee`. The other
tools (subtasks, links, web links, planning) stay on own todos for now. `next_up` ranks in only todos
assigned to the user by default. JSON answers keep their old shape and add a `shared` key when the account
is in shared projects.

## 2026-11-26 How project pages open (S5#3)

lueoeng asked to make "Board" the standard view of projects. It is one choice per account, in Settings,
Projects ("Open projects as List / Board"), stored on the account (`accounts.project_view`, like the date
formats) rather than in the browser, so it follows the person to every device and into the shared projects'
tabs (the web app always asks for the account as the person's own, never through a shared project). `?view=list|board` in a
project's address still wins, and the List / Board switch on the page only sets it when it differs from the
choice, so links stay clean. Not done: remembering the last view per project. Two places deciding the view
would make "why does this one open as a list?" hard to answer; it can follow if one default is not enough.

## 2026-11-26 One-time meetings and people in meetings (S5#5)

omerovie asked for meetings that happen once, planned straight from the planner, and for people on
meetings, to see with whom the time in meetings went.

**A one-time meeting is a meeting with one single-date segment**, not a new kind of time block. It is a
meeting in every other respect (a note per date, todos added by hand, a type, a standup list if wanted), and
Statistics, Plan my day, the MCP tools and the export already read meetings through their series. The API
says it by leaving out `schedule.rule`: the server stores a daily rule with `endsOn = startsOn`, and
`oneTime` (on the meeting and its occurrences) is "one segment whose first date is its last". A repeat that
is later cut down to one date the same way also reads as once, which is what it is. In the planner a drag
moves its only date with scope "this" (an exception, so the note and marks keep their date key) without
asking, and "Cancel date" becomes "Delete", because cancelling the only date is deleting the meeting.

**People belong to the meeting, not to each date** (`meeting_people`, cascading from both the meeting and
the person, at most 50). Per-date attendance would answer "who was there on 12.11." too, but nobody asked
for it, and every date of a repeating meeting would need ticking. Picking works like a todo's people: a
person, a Sloppanizer user, or a new "First Last" that is added to People.

**Time per person** counts each meeting date in full for every person of its meeting, cut to the period and
to now like the rest of the meeting time, and the top 10 are listed. Minutes of meetings without people are
reported on their own (`meetingMinutesWithoutPeople`) so the list never looks like it covers all meeting
time.

## 2026-11-26 Notifications and the action needed marker (S5#6)

akotami asked for notifications ("when they get tagged in a shared todo") and for a marker Claude can set
through MCP that shows until someone removes it, so scheduled runs can flag where the user has to act.

**What notifies whom.** Assigned (the new assignee of a shared todo), mentioned (`@username` of a member in
a comment), commented (a comment on a shared todo notifies its assignee; on an own todo its owner) and action
needed (a shared todo's assignee, every member when it is unassigned, an own todo's owner). One notification
per person and change. Nobody is notified of what they did themselves in the browser, but what their API
tokens do is: the scheduled runs act through the user's own token, and their comments and markers are the
news. Edits of a comment, due dates, status changes and the like do not notify; they are in the history.

**Where they live.** `notifications` belongs to the recipient's account but points at the todo in the
account it lives in (own or a shared project), with a foreign key that removes it with the todo. It is not
account data: never exported or restored (a restore replaces the todos, which removes their
notifications). A user keeps the newest 200; notifications of a shared project they left are dropped when
they next look. The routes are personal (403 inside a shared project); the web app sends them without the
project header from every tab. The bell polls every minute and on focus; there is no push or e-mail.

**The marker is a field of the todo,** not a label: a label would need to exist in every account and
shared project, could not hold the reason, and is easily removed by a bulk relabel without anyone noticing.
`actionNeeded` (reason, who, when) is set and removed through the normal todo update (so MCP, bulk and the
API get it at once), records an `action_needed_changed` line in the history, and `""` is a marker without a
reason. Mentions are plain text (`@username`); the comment box has no autocomplete yet.

## 2026-11-26 Moving todos into shared projects, and who has access (S5#7)

omerovie asked to pick shared projects in a todo's Project field, and for a view like Google's sharing
dialog that shows who has access.

**A move is a copy plus a closed original.** Todos never move between accounts (2026-11-25): ids, labels,
people, files and history are per account, and a shared project is its own account. So "move to a shared
project" (and back, or between two shared projects) is `POST /todos/{id}/move` with `spaceId` (null: your
own todos), sent from where the todo is. In one transaction the todo and its subtasks are copied there with
their comments (authors renamed the way that account names them: "you" in your own todos, "First Last"
in a shared project), checklist (it is in the description), labels (made there with the same color when
missing), people (Sloppanizer users by username, others found or made by name), web links, repeat rule and
the files their text shows (copied into that account's files, links rewritten, its quota checked). The copy
is assigned to the person who moved it when it lands in a shared project (it was theirs), and its first new
comment says where it came from and lists the links to other todos, which cannot cross accounts. The
originals are marked done directly (a repeating one makes no next todo: the copy repeats instead) and get a
comment naming the copy. Not deleted: their history, planned and worked time stay where they were, nothing
is lost if the copy was a mistake, and the way back is the same move. Planned time does not follow the
copy. Any member may move a todo of a shared project out of it, like any other change there; tokens with
write scope may move too (MCP `move_todo`), with the same membership check as every request.

**The project picker shows the other places.** A todo's Project field (and the `p` picker) lists the shared
projects after your own projects, marked "shared"; inside a shared project's tab it lists your own projects
and Inbox, marked "my todos", and the other shared projects. Picking one asks first, then opens the copy in
its own tab. Notes and New todo keep their pickers: a new todo can already be made in a shared project from
its tab.

**Sharing is "people with access", and adding is immediate.** There are no invitations to accept: an owner
adds a member by username and they have access at once (the project shows under Shared in their sidebar).
The dialog (sidebar, the project's menu, "Share and settings"; in the project's own tab, "Share" under its
name) lists each person with "(you)", Owner or Member and since when (`members[].addedAt`), suggests users
as you type, says who was added and who already had access, and shows the server's error for an unknown
username. Owners remove members, everyone can leave. Adding and removing members stays browser-session only.

## 2026-11-27 Sign-up only at omeldar once it is on; moving accounts auth never imported (S5#18)

**Why a member could not move.** auth.omeldar.com learns Sloppanizer's accounts only from the admin's import
(`import-sloppanizer` in omeldar/auth), run by hand on the VPS. With `SLOPPANIZER_AUTH=both` the own
sign-up stayed open, so an account made after the last import exists here only. "Move my sign-in" sends
that person to omeldar, which has no account of that name, and answers "wrong username or password",
whatever the password is (a "@" in it plays no part: auth compares the argon2id hash the import copied).

**Sign-up moves with `both`, not only with `oidc`.** As soon as omeldar is on, new accounts are made there:
the web app's /signup shows "Create an account with omeldar", the own sign-up routes answer 410
(`localSignup`, separate from `localLogin` so the own *login* stays until `oidc` or
`SLOPPANIZER_LOCAL_LOGIN_UNTIL`), and `/auth/config` reports `signupsOpen: false`. The first sign-in at
omeldar makes the Sloppanizer account as before, and auth's approval (`access: "approval"` for this
client) replaces Sloppanizer's. Needs `AUTH_SIGNUPS=open` at auth, or nobody can sign up anywhere.
Rollback is `SLOPPANIZER_AUTH=local`, which opens the own sign-up again.

**Moving without an imported account.** The move dialog offers "Create an omeldar account": the same
link flow (`/auth/omeldar/link/start`, popup, `/auth/omeldar/link`) with `prompt=create`, so auth shows its
sign-up page. The new omeldar account waits for approval there; the popup then says "Waiting for
approval", the person closes it and moves again once approved, signing in with the new account. The link
binds any omeldar account not already bound to, or imported from, another Sloppanizer account, so this
needs no change at auth. Re-running the import is the other way (same username and password, no
approval wait); both are fine and the import stays safe to repeat.

## 2026-11-27 Mermaid diagrams in Markdown (S5#16)

**Where.** Every Markdown text renders through `MarkdownPreview` (todo descriptions, comments, notes, meeting
notes, person notes), so a `pre` component there turns a fence with the language `mermaid` (any case, ``` or
~~~) into `MermaidDiagram`. It reads the fence after rehype-sanitize, so it sees what the sanitizer let through.
Stored text, the folder export, the MCP and the search index keep the fence as it is: GitHub, Obsidian and
most Markdown viewers draw it themselves.

**An image, not inline SVG.** Mermaid's SVG is shown as `<img src="data:image/svg+xml,...">`. An SVG loaded as
an image runs no scripts, loads nothing from outside and keeps its CSS to itself, so even a bug in mermaid's
own sanitising (it runs DOMPurify in `securityLevel: "strict"`) cannot reach the page, and the app keeps its
rule of no `dangerouslySetInnerHTML` (`react/no-danger`). The CSP needs nothing new (`img-src` has `data:`).
The price: text in a diagram cannot be selected and links in it do not work (strict turns click handlers off
anyway). Labels are plain SVG text (`htmlLabels: false`, kept by adding it to mermaid's `secure` keys so an
`%%{init}%%` line cannot turn it back on), because HTML labels draw unreliably inside an image.

**Loading.** `import("mermaid")` runs with the first diagram on a page, once; without a mermaid block nothing
loads. Vite puts it in its own chunks (`mermaid.core-*.js` and mermaid's per-diagram chunks); the app chunk is
unchanged and the editor chunk (where `MarkdownPreview` lives) grew by about 5 kB. Mermaid's ELK layout chunk is about 1.5 MB but only loads for a diagram with
`layout: elk`, so `chunkSizeWarningLimit` went from 800 to 1600 kB. Version `^12.3.0` (MIT): 12.4.0 was
younger than the three days `minimumReleaseAge` asks for.

**Drawing.** Diagrams are drawn one at a time (mermaid's settings are global and each sets the theme first)
and kept in memory by theme and text (64 entries), so switching Write and Preview or back to a theme shows
them at once. A redraw keeps the old picture until the new one is ready, and an answer for text that has
changed since is dropped, so typing or a theme switch cannot flicker or loop. The theme follows the app's
(`dark`, else mermaid's `default`). The fallback is the text as a code block plus "Diagram could not be
drawn: ..." with mermaid's message in one line (a long "Expecting ..." list becomes the unexpected token).

**Not done.** No "insert diagram" button: the editor has no block menu yet, and typing the fence is short.
## 2026-11-27 The list checkbox selects; bulk changes from a selection bar (S5#14)

omerovie asked for the checkbox in Next up, Inbox and project lists to select a todo instead of marking it
done, with changes for all selected todos at once.

**Done is a round button, not the box.** Every strip now has a square selection box at the start and a
round check button at the end of the title line (shown on hover, focus and the cursor row; always on touch
screens and on done rows). The button does exactly what the box did: done or reopen, folding the row away,
with the undo toast. `x` stays "done or reopen" on the cursor row, because it is the documented key for it;
selecting by keyboard is `v` (vim's visual mode; the request suggested `x` only if it did not clash), and
`Esc` clears the selection. Shift-click selects the range since the last clicked box. "Assigned to you" on
Next up has no box: those todos live in other accounts (shared projects), and one bulk call reaches one
account only. They keep the done button.

**One bar, one call, one toast.** While todos are selected, a bar over that list shows the count, "Select
all N", Clear, and: Done, Status, Priority, Move, Add labels, Remove labels, Requested by, Add contacts,
Planned, Due, and in a shared project's tab Assign. Each is one `POST /todos/bulk` (several only past 200
todos, the route's limit) and a toast that says what changed ("Moved 4 todos to Work") with Undo. Undo
puts each todo back as it was: the fields the change touched, the full label, requested-by and contact
sets for those, grouped so todos that go back the same way share a call. Selection is per list (Next up's
Blocked list has its own), it stays after a change so several can follow, and todos that leave the list
(done, moved) drop out of it.

**Requested by replaces, after a warning.** As asked, it sets the full set; when any selected todo already
has someone, a dialog names those todos and their people and says what they will have instead. With
nobody to overwrite it applies at once. Contacts only add (removing is on the todo).

**The bulk patch grew instead of a new route.** `BulkPatch` gains the full `labels` set (for undo),
`requestedBy`, `addRequestedBy`, `removeRequestedBy`, `contacts`, `addContacts`, `removeContacts` and
`assignee`, with the same rules as `UpdateTodo` (a full set or add/remove, not both; assignee only in a
shared project). A person typed as a new name is created once, not once per todo (same transaction). The
MCP `bulk_update` takes the people fields too. The web app needs the server's new fields: minor release.

**No bulk move into shared projects.** A move into a shared project (or back to your own todos from its
tab) is a copy plus a closed original (2026-11-26), with a confirmation and a new tab per todo. Doing that
for many todos at once deserves its own design, so the bulk Move lists this tab's projects and Inbox only;
the todo's own Project field still moves one todo between accounts.

## 2026-11-28 Watchtower pinned, Docker socket behind a proxy (security review H2)

`deploy/compose.yaml` pins Watchtower (`nickfedor/watchtower:1.24.2@sha256:…`) instead of `:latest`, and
Watchtower no longer mounts `/var/run/docker.sock`: it talks to a `socket-proxy` service
(`tecnativa/docker-socket-proxy`, pinned the same way) on an internal network that allows only the
containers, images, info, ping, version and events sections. That keeps exec, volumes, networks, build and
the rest away from a hijacked Watchtower, but it still has to create and start containers, which a filter
cannot make harmless. The full fix is a pull-based deployer (todo #46) or one VPS-wide Watchtower stack.
The app image stays `:latest`: Watchtower exists to follow it, and CI only publishes after `check` passed.
## 2026-11-27 Files page and a 1 GB default limit (S5#11)

akotami asked for less than 2 GB per user and a page to delete uploads that are no longer needed.

**1 GB by default.** `SLOPPANIZER_FILES_LIMIT_MB` defaults to 1024 (was 2048). It is still the one setting
for every account (and every shared project, which counts its own files); an instance that sets the
variable keeps its value. Accounts already over 1 GB keep their files: only new uploads, restores and
moves into the account are refused until it is under the limit again.

**Settings, Files (`/settings/files`).** Every file of the account, newest or biggest first, with its size,
age and where it is linked from (todo descriptions, comments, notes, notes on people), and a filter for
files not used anywhere. Delete asks first and says how many places still link to the file; those links
then show a missing file (Markdown is not rewritten: the text is the user's). Deleting frees the space at
once. Where a file is used is found by its `/api/v1/attachments/<id>` links, as export and move do; there
is no link table.

**Browser session only.** `GET /attachments` and `DELETE /attachments/:id` are session-only like the
other settings pages: a token can still upload and read files, but not list or delete them.
## 2026-11-27 Planning todos of shared projects from your own tab (S5#13)

omerovie asked to find and plan the todos of shared projects in the planner, assigned to whoever plans them,
and for the rest of the own tab to stop being "half" integrated.

**A block for a shared todo lives in the shared project, as the planner's time.** Todos never move between
accounts and ids are per account (2026-11-25, 2026-11-26), and a block references its todo inside its own
account (a foreign key that removes it with the todo). So the block is made inside the project (the same
`X-Sloppanizer-Space` request and membership check as everything else there) and records whose time it is:
`time_blocks.member_id`, the member who planned it (ON DELETE CASCADE from the account). The alternative, a
block in your own account pointing across accounts at the todo, would need a cross-account foreign key,
cascade rules for the todo's delete, export and restore rules for a reference the export cannot carry, and
its own permission check; it buys nothing. Inside the project every member sees every member's time on its
todos, with whose it is (planner card, the todo's Planned time); it is a shared project. Your own tab asks
`GET /blocks?shared=true`, which adds your blocks (`member_id` = you) of the projects you are a member of,
each with its `space`; they are moved, changed and deleted inside their project. Blocks made in a project
before this have no member and show only there. Leaving a project (or being removed) deletes your time
there in the same transaction as the unassigning: your planner no longer reaches it, and it was your plan.
`member_id` is left out of exports like `assignee_id` (shared projects are not exported anyway).

**Planning assigns, but never takes a todo from someone.** A shared todo that gets a planned day (todo
update, bulk update, a new todo with a day) or planned time (a new block, a block moved to another day or
given to another todo) while nobody is on it is assigned to the member who planned it, with the usual
`assignee_changed` line by them (and the usual notification rules: your own browser clicks notify nobody).
A todo someone else is on stays theirs: planning time for yourself on it is fine (you may help), and
silently taking it away would be worse than one more click on "Assigned to". The web app says so in the
toast ("it stays assigned to Ana"); nothing asks first, so planning stays one drag. An assignee given in
the same change wins, done todos are not assigned, unplanning keeps the assignee. Own todos are untouched.

**What your own tab shows.** The planner: your time in shared projects (marked with the project, opening the
todo in its tab), the todo search finds shared todos (marked "in <project>"), the Day row and To plan list
the shared todos assigned to you (To plan merges them by score like Next up), planning one plans it in its
project. Planned time that repeats stays for own todos (a series is per account; a shared repeating todo
gets single blocks). The Week view lists the shared todos assigned to you on their day, carried over and
unplanned, and moves them in their project (a shared todo's planned day is the todo's, so only the ones
assigned to you; an unassigned one is planned from the planner's search or its own tab). Today's plan,
Search ("In shared projects"), Statistics (your time there per shared project, "<name> (shared)"; requesters
are people of your own account, so it counts for nobody there) and the calendar feed (URL into the
project's tab) include them. MCP: `plan_time` takes `S7#12`, `list_plan` and `overview` list your time
there as `block S7:5`, which `move_block` and `delete_block` take. Left for later: Plan my day (AI) plans
own todos only; the Board, Inbox and project lists stay own; done counts in Statistics are own todos.
## 2026-11-27 Drawings: Draw, Draw on your phone, Edit drawing (S5#17)

omerovie asked to draw in comments, descriptions and notes, on the screen (finger or pen) or by scanning a
QR code with a phone or iPad, the finished picture going in as an image; and, if it fits, to edit drawings
and to start a new one from a copy.

**A drawing is an ordinary attachment.** "Insert" stores a PNG through `POST /attachments` (named
`drawing-YYYY-MM-DD-HHmm.png`, so the quota, the export, the restore, the files folder and "move to a
shared project" all work unchanged) and puts `![Drawing](/api/v1/attachments/<id>/<name>)` at the cursor
(at the end when the text was never clicked into). The Draw button sits in the shared Markdown editor, so
every field that uses it has it: descriptions, comments, notes, meeting notes, person notes.

**The strokes live inside the PNG, not in a table.** The web app writes them as compact JSON
(`{v:1,w,h,s:[[colour,size,eraser,[x,y,pressure,…]]]}`, whole numbers in page units) into a `tEXt`
chunk with the keyword "Sloppanizer drawing", and reads them back to edit or copy. A `drawings` table
would have needed export, restore and the copy into shared projects to learn about it, and a copied file
would lose its strokes; inside the file they travel wherever the file goes. The server stores and serves
the bytes as they are. A PNG without the chunk (a file renamed `drawing-x.png`) opens as a background to
draw on; such a page is saved flat without strokes, so the next edit again starts from the whole picture
and nothing is lost. The page is white, 1600 units on the long side (landscape on computers, portrait on
a phone held upright); the eraser paints white.

**Edit makes a new file, the old one stays.** "Edit drawing" shows under a drawing in a rendered
description or note (anyone who can edit that text) and in your own comments (who may change the
comment). Saving stores a new PNG and replaces the link target in the text (only whole `](…)` targets);
the old file is kept: ids are never reused, an older version of the text, a copy in a shared project or
another todo may still show it, and there is no attachment delete yet (the file manager, #37, is where
unused files get cleaned up). Recent drawings (`GET /drawings`, the 12 newest attachments named
`drawing-*.png`) show under the canvas as "Start from a copy": the copy loads into the canvas (undo goes
back) and is stored as a new file.

**Draw on your phone is a single-use capability, not a sign-in.** The dialog calls
`POST /drawings/handoffs` (browser session only, also inside a shared project) and gets a 32-byte random
token (base64url, 256 bits); the server keeps only its sha256 in `draw_handoffs` (auth-schema, never
exported) with the account the drawing goes to (the shared project's when opened there), the user who
opened it and their name for the file's author. The QR code holds `https://<web origin>/draw#<token>`:
the token sits in the fragment, which browsers never send to a server, so it is not in any access log
(Vercel's or ours) and not in a Referer. The phone's page needs no account; its two calls,
`GET /draw-handoff` (does the link still work) and `POST /draw-handoff` (the PNG as the body, at most
10 MB, PNG only by its bytes), send the token in the `X-Draw-Token` header, which the server's log
redaction also covers. The token allows exactly that one upload into that one account, nothing else: it
works for 10 minutes, once (the hash is cleared as the file is stored, in the same synchronous request),
only while its user is active and still a member of the shared project, and ends at once when the
dialog closes without a drawing (`DELETE /drawings/handoffs/{id}`). Unknown, used, expired and revoked
tokens all get the same 404. The computer polls `GET /drawings/handoffs/{id}` every 1.5 s (no SSE in the
app yet); only the user who opened it sees it, and once it says "received" it carries the attachment to
insert. Expired tokens are cleared, and rows deleted an hour after expiry, by every hand-off call (no
job). Limits: 10 links per user in 10 minutes, 30 phone calls per IP a minute; the file counts against
the account's file limit like any upload. If the dialog is closed after the phone sent, the file stays
stored but unlinked, like any upload removed from the text.

**The canvas is hand-rolled** (Pointer Events, a few hundred lines, no library): `touch-action: none` on the
canvas, the pen's pressure sets the width (mouse and finger draw at the size), coalesced events for
smooth lines, and once a pen has touched the canvas, touches are ignored (palm rejection). Closing a
dialog with an unsaved drawing asks first. The dialog and the phone page are separate lazy chunks; the
main bundle only gains a few constants from the shared contract. The MCP server gets nothing new:
drawings are image attachments like any other there.

**Later:** editing an existing drawing on the phone (the hand-off would have to carry the strokes to the
phone), drawing straight from the Write view of a field (edit works from the rendered text), a cleanup
of drawings no text links any more (with the file manager).

## 2026-11-29 MCP OAuth: day-long access tokens, refresh with reuse detection (security review L9, #45)

The security review of 2026-11-28 (L9) found 30-day access tokens for OAuth-connected MCP clients. They
now last **1 day** (`ACCESS_TTL_MS`). A day, not an hour: a stolen access token is good for at most a day,
while a scheduled agent that runs a few times a day refreshes about once per day, so a refresh problem
shows up within a day instead of hiding behind 30 days, without refreshing on nearly every run. It can go
shorter later without touching clients. The grant still ends after **90 days without a refresh** (sliding,
as before): the clients refresh on their own, so a shorter idle limit would only mean reconnecting a
connector you use every few months.

**Refresh tokens rotate on every use, and a reuse ends the grant.** Each issued refresh token is a row in
`oauth_refresh_tokens` (sha256 only), replacing the single `oauth_grants.refresh_hash`. A token works
while unused, and for **60 seconds after its first use**: a client whose answer got lost retries with the
same token, and two requests that refresh at the same moment (several agent workers sharing one
connector) both get an answer, each with its own next refresh token, all valid. The grace runs from the
first use and does not restart. A used token that comes back after the grace was copied: the whole grant
ends (`revoked_at`) and its access token is revoked with it, so the thief and the app both have to
connect again (OAuth 2.1 4.3.1, RFC 9700 4.14.2). Unknown tokens are refused without ending anything.
Used rows are kept to recognise a late reuse and deleted 90 days after use. The browser sessions keep
their own two-slot scheme (`prev_refresh_hash`); the OAuth one needed more than one live token, because
in the two-slot scheme a second refresh within the grace throws away the first answer's refresh token,
and a client that stored that one would be cut off.

**What ends a grant:** revoking its token under Settings, API tokens (as before); the revocation endpoint
with its access token or any of its refresh tokens; connecting the same client again; 90 days without a
refresh; a reuse after the grace; and a refresh while the account is disabled (the grant ends then, so
enabling the account again needs a new connect, like browser sessions, which disabling signs out). While
the account is disabled its access token already stops working (the API checks the account on every
call).

**The tokens page shows the connection, not the access token.** An idle connector's day-long access
token expires between uses, which would have moved it under "Revoked and expired" with no way to
disconnect it. `GET /tokens` now reports a connected app's token with the grant's end as `expiresAt`, and
name checks count it as taken, so a new token cannot reuse a connected app's name.

**Already-issued tokens keep their remaining life.** The migration moves each live grant's refresh token
into the new table, unused, and leaves the access tokens alone: a 30-day token issued before this
release expires on its own date, or when the client refreshes, after which it gets 1-day tokens. Cutting
them short would have forced the claude.ai connector, the scheduled agent among them, through a
re-authorisation for no gain over waiting at most 30 days.

**The consent page says when the app registered** ("It registered here just now"), the second half of
the review's suggestion: a client registered long ago that you did not just add, or one you did not
expect at all, stands out. Dynamic registration stays open (MCP clients need it).

## 2026-11-29 Dependency audit in CI (#45)

The `check` job runs `pnpm audit --prod --audit-level high` right after the install, the level goh-web
uses: a high or critical advisory in a production dependency turns CI red even when no code changed, and
the `image` job needs `check`, so nothing is published past it. Dev-only packages don't reach the image and
don't fail the build; moderate and low advisories are left to the next bump. A fix is a non-major bump or
an override in `pnpm-workspace.yaml` with a comment (as for esbuild). `minimumReleaseAge: 4320` was already
set here, so nothing changes there.

## 2026-11-30 "Assigned to you" rows get their number and the selection box back (S5#22)

omerovie reported that todos of a shared project on Next up show an empty start of the row (no box, no
number) while their own todos have both, and that the round done button is not in the middle of the row.

**The number is `S7#3`.** A bare `#3` would read as your own todo 3, which is why the column stayed empty;
the server, MCP and notifications already name shared todos `S<project>#<number>`, so the strip does too.

**The box selects, as everywhere else.** The 2026-11-27 decision left the box out because one bulk call
reaches one account. "Assigned to you" now groups the selection by project and sends one `POST /todos/bulk`
per project (through that project, like its own tab), with one Undo for all. Its bar offers what makes
sense across projects: Done, Status and Priority. Labels, people, projects and dates belong to each
project, so those stay in its own tab. Selection is the section's own (Esc clears it), like each list's.

**The done button sits beside the text block, not inside the title line.** It ended the title line, so a
row with a second line (reasons such as "overdue") had it about 9 px above the row's middle. The title line
and the reasons now share a column, and the button is centred next to it; one-line rows look the same.

## 2026-11-30 Telling the sender when their report is done (S5#21)

Eldar asked that a user who sent a bug report or feature request hears when it is set to done, with the
title and description they sent readable again.

**The link is a table, not the footer.** `feedback_reports` (migration 0021) holds, per todo the report
form made in the Sloppanizer project, the sender's account and what they sent (kind, title, description,
page, time). The "Sent by … (@username)" line stays in the description for the admins, but nothing reads
it back. The row belongs to the Sloppanizer project's account (`account_id`, cascades with the todo) and
points at the sender with `reporter_id` (cascades with their account). Reports sent before the migration
are linked once, by the migration, through the requester person the form set (a person that is a user),
and only where the form's "(@username)" line names that same user; their text is what stands above the
form's `---` line, the page is not recovered.

**Their words, not the current todo.** Admins rename and rewrite reports while working on them. The
notification shows what the user sent, so they recognise it, kept as plain text (shown with its line
breaks, never rendered as Markdown).

**A notification kind of its own, readable without the project.** `report_done` is made when the todo
goes from any other status to done, by any path that changes a todo (the todo page, a bulk change, MCP
`mark_done`), and again if it is reopened and done again. Senders are usually not members of the
Sloppanizer project, so the listing keeps these notifications (it drops others of projects you cannot
open) and carries the report itself (`report` on the notification). In the bell it opens a dialog with
the report, not the todo. As for every notification, a sender's own browser change is not notified, and
a disabled sender gets nothing. A report moved into another project is closed as part of the move, which
is not "done" for the sender and notifies nobody.

**Only the in-app bell.** Sloppanizer has no e-mail or push channel; adding one would mean a provider,
so it is left out.

**Release:** the server must be newer than the web app that shows it (a new notification kind and field):
a minor release (1.5.0; 1.4.0 went out first, with the closed status). Until the web app is reloaded after the server update, an old tab may fail to
read the notification list; the "reload" banner covers it.

## 2026-11-30 Intake keys: reports from other websites into a project (#60)

Eldar wants every site of his (GoH, couchcast, racing, …) to have a "report a bug / request a feature" form
whose reports land in a Sloppanizer project per site, as the in-app form does for Sloppanizer.

**A key of its own kind, not an API token.** API tokens open the whole account (read, or read and write)
and pass the general auth hook. An intake key (`spi_…`, own table `intake_keys`, migration 0022) is checked
only by `POST /api/v1/intake` and can do one thing: add a todo to the project it was made for. It cannot
read, cannot pick another project, labels, people or dates, and is never accepted as a bearer token
anywhere else. Only its sha256 is stored; the raw key is shown once, like tokens. Managing keys is a
browser-session route (tokens get 403), like token management.

**Made for the browser, so public by design.** Most of the sites are static or have no backend of their
own, so the form posts straight from the visitor's browser and the key is in the page. Everything is built
on the key being known to anyone:
- an allowlist of sites per key, checked against the browser's `Origin` (a key with no sites works from
  servers only; `Origin: null` from sandboxed pages counts as a browser and is refused). It keeps other
  websites from using the key in their visitors' browsers; a script can fake `Origin`, so it is not the
  defence against spam;
- limits that are: 10 reports per 10 minutes per IP and the key's own hourly limit (default 30, at most
  500), in memory like the other limiters (one container), 32 KB bodies, field lengths, unknown fields
  refused;
- a hidden honeypot field; a filled-in one is answered "received" and dropped, so bots learn nothing;
- revocation at once, and the key dies with its project.
The preflight is answered for any origin (the actual report is refused when the site is not listed); no
credentials are ever allowed. `POST /intake` is handled before the general "requests from other sites"
check in `http/security.ts`, which stays as it was for every other route, MCP and OAuth included.

**Untrusted text stays text.** The todo's description starts with one line from the key's own settings
(key name, `source::<site>`, the origin), then everything the visitor sent (page, name, contact,
description) inside one fenced plain-text block whose fence is longer than any backtick run in the text,
so links, images (no tracking pixels on opening the todo) and Markdown do nothing and the text cannot
break out. The title is folded to one line. Labels are `type::bug`/`type::feature` and `source::<site>`,
created in the account when missing; the source comes from the key, never from the request.

**No `agent` label, on purpose.** Incoming reports are written by strangers; the scheduled agent works on
todos labelled `agent`. A report must never start autonomous work by itself, so the endpoint never sets it
(not even if the account has the label or the visitor asks), and Eldar adds it by hand after reading.

**Own projects only for now.** Keys are made for the account's own projects. Reports into a shared project,
a notification when a report arrives, and an edit form for a key's sites and limit (today: revoke and make
a new one) are follow-ups.

## 2026-12-01 A "Closed" status without a board column

Eldar asked for a status for todos that are over without being done ("not done but maybe decided not to
do that"), and that it needs no column of its own on the board.

**Closed is a second way to end a todo.** Done and closed share everything that means "out of the way":
`ENDED_STATUSES` / `isEnded` in the shared package, used wherever `=== "done"` meant "no longer active"
(lists and Next up, the week, blocking, subtask "mark children too", planner assignment, the recurring
page, the calendar feed's strike-through). They differ where done means achievement: a duration, "done
last 7 days", created vs done, people's done counts, and the next occurrence of a repeating todo exist
only for done. A closed subtask leaves its parent's progress total (3 of 3 rather than 3 of 5 forever).
`doneAt` is kept as the column name and now means "when it ended": the board's Done column and the standup
list window on it, so closed todos age out of both like done ones.

**No board column.** Closed todos sit in the Done column, newest first with the done ones, marked with a
small "closed" chip (the same chip shows in every strip). Dropping a card on Done still means done; a
done or closed card dropped back into Done stays what it is. Statistics do not count closed as done, and
the standup lists a closed todo in its Done group with the status "Closed" on it.

**The migration cannot widen the CHECK itself.** SQLite only changes a CHECK by rebuilding the table, and
drizzle runs each migration in one transaction with foreign keys on, where `PRAGMA foreign_keys` is a
no-op and `DROP TABLE todos` would cascade into twelve child tables. 0008 copied the children aside for
`series`; for todos that would be twelve copies. So 0019 is a no-op that keeps the snapshot in step, and
`openDb` runs `rebuildTodosForClosed` after the migrations: outside a transaction, foreign keys off, from
the table's definition in `sqlite_master` (so later columns are carried along), checked with
`foreign_key_check`, once, on the first start whose CHECK lacks `closed`. A fresh database goes the same
way right after its baseline.

## 2026-12-16 Linked GitHub and GitLab issues show their state (S5#20)

**Read the state live, store nothing.** The ask: see at a glance that the linked issue is done while the todo is
still in progress. The links are already web links on the todo, so no new field or migration: the server parses
each link and, for the ones that are a GitHub issue or pull request or a GitLab issue or merge request, asks the
service's API. Nothing is stored, so there is nothing to sync or go stale; a 5-minute in-memory cache (1 minute
after an error, at most 2000 entries) keeps a busy page under GitHub's 60 unauthenticated requests an hour.

**The server asks, not the browser.** GitHub's API answers browsers too, but tokens for private repositories
must not reach the web app, and one cache serves everyone.

**No open fetcher.** Only `github.com` and `gitlab.com` plus hosts the operator lists in
`SLOPPANIZER_GITLAB_HOSTS` are recognised. Owner, project and number are checked against a strict pattern and
encoded, the request goes to that service's API host with redirects refused and a 5-second timeout, and each
token is sent to its own host only. The route takes a todo id, not a URL, so it only looks up links of a todo the
caller can see.

**States:** open, closed, merged (GitHub pull requests with `merged_at`, GitLab merge requests), and unknown with
a reason: `not_found` (missing, or private without a token) or `unavailable` (no answer, rate limit). Not done:
closing the todo automatically when the issue closes (the todo may have steps left, which is the point of the
ask), webhooks, and the state in MCP's `get_todo`.

## 2026-12-01 Migrations renumbered when 1.4.0 was merged back into dev

1.4.0 went out from `main` with migration 0019_todo_closed while `dev` already had its own 0019-0021 (oauth
refresh tokens, feedback reports, intake keys), all created earlier. drizzle 0.45 runs only migrations whose
journal `when` is newer than the newest `created_at` in `__drizzle_migrations`, so prod, once on 1.4.0,
would have skipped all three. In the merge, 0019_todo_closed keeps its number and time, and dev's three
became 0020_oauth_refresh_tokens, 0021_feedback_reports and 0022_intake_keys with `when` set after it
(1796133142760, ...143760, ...144760). Their SQL is unchanged; their snapshots gained the closed CHECK.

A database that already ran dev's old numbering (staging, local dev databases) would run them again and
fail. Before it starts on this version, move its rows to the new times (0019_todo_closed is then skipped
there, which is fine: it is a no-op, and the rebuild runs on start regardless):

```sql
UPDATE __drizzle_migrations SET created_at = 1796133142760 WHERE created_at = 1795958192602;
UPDATE __drizzle_migrations SET created_at = 1796133143760 WHERE created_at = 1796034913514;
UPDATE __drizzle_migrations SET created_at = 1796133144760 WHERE created_at = 1796036484435;
```

To avoid this next time: a release from `main` that adds a migration while `dev` has unreleased ones
should be merged back into `dev` at once, and the migration numbering fixed in that merge.

## 2026-12-03 Delete a project from Edit project (S5#24)

A user (on 1.4.0) could not find how to delete a project and asked for it in the "Edit project" popup. 1.4.0
had no way at all in the app: the API had `DELETE /projects/{id}`, the web app only New and Edit project.
S5#23 (#56, open, not on `dev`) adds a delete on a separate `/projects/<slug>/settings` page.

**In the dialog people already open.** Edit project gets a danger zone under Save ("Delete this project",
one line on what happens, "Delete project…"). It turns the same dialog into the confirmation instead of
stacking a second dialog: on phones dialogs are bottom sheets, and two sheets on top of each other read
badly. Back returns to the edit form with what was typed (the form is hidden, not unmounted). The sidebar's
⋯ menu also gets "Delete project", which opens the dialog straight at the confirmation (Keep it closes it).

**Same rule and semantics as S5#23.** Type the project's name to enable the button (trimmed, case as
shown); the server's delete is unchanged: todos to the Inbox with a `project_changed` line each, notes to
no project, the project's intake keys deleted by their foreign key. The list of consequences counts open
todos and active intake keys (keys only in the browser session, where they can be read). Deleting from the
project's own page navigates to the Inbox, where its todos went; elsewhere the page stays.

**One component for both places.** The confirmation (`DeleteProjectForm`, `deleteConsequences`) and
`useDeleteProject` live in `features/projects/DeleteProject.tsx` and `lib/queries.ts`, written to match
#56's so that, once #56 is rebased, its settings page imports them instead of keeping its own copy.

**Own projects only.** In a shared project's tab neither the danger zone nor the menu item shows: a shared
project is deleted by its owners under Share and settings, which stays the one place for that rule.
## 2026-11-30 One page for projects, intake keys per project (S5#23)

Eldar asked for a page to create, update and delete projects, with the intake keys of #60 configurable
there per project.

**Extend, not a second set of forms.** The API already had create, update (name, slug, description, color,
archive) and delete; the app only had New project and Edit project (name, description, color). The new
`/projects` page lists them and links each to `/projects/<slug>/settings`, which holds everything about one
project. The sidebar's "Projects" heading opens the page, and the existing dialogs stay for quick edits.
`/projects/<slug>/settings` cannot clash with a project page, and `/projects` itself is no slug.

**Delete keeps the server's semantics.** `DELETE /projects/{id}` already moved the todos to the Inbox (with a
line in each history) and the notes to no project, and #60's foreign key deletes the project's intake keys.
That is the safe behaviour (nothing is lost but the project and its keys), so no new rule: the dialog says
exactly that, with the open count and the number of active keys, offers archive instead, and asks to type the
project's name before the button works.

**Intake keys: the same component, filtered.** The keys list, form and revoke of Settings, Intake keys are
one component; on a project's page it shows that project's keys and makes new ones for it. Settings, Intake
keys stays as the overview of every key. #60 listed "an edit form for a key's sites and limit" as a
follow-up; it lands here as `PATCH /intake-keys/{id}` (name, sites, limit). The project and the site name
(`source::<site>`) are not editable: they are what earlier reports are filed under, so a different one is a
new key. A revoked key is a record and stays as it was (409). Changing the limit starts a fresh hourly count
for that key (the limiter is keyed by key and limit), which only its owner can do.

**Shared projects: listed, not re-implemented.** A shared project is a space with one project whose name and
color follow the space, and only its owners may change or delete it. The page lists them with your role and
opens the existing Share and settings dialog (rename, recolor, members, delete, leave), so the owner-only
rules stay in one place. Inside a shared project's tab, `/projects` says where to change it. Intake keys stay
on your own projects, as #60 decided; reports into a shared project remain a follow-up.

**No migration.** Everything uses the tables of #54 and #55.

## 2026-12-24 Blackboards on todos and projects

Eldar asked for whiteboards (blackboard.omeldar.com) that connect to Sloppanizer projects and todos, both.

**The connection lives in Blackboard.** Sloppanizer stores nothing about boards, so there is no migration and
no second copy to keep in step; it asks Blackboard's server each time. When that server is down, the section
says so and the rest of the page works.

**Server to server, one key.** Each side calls the other with a shared key in `x-service-key` and names the
person by their auth.omeldar.com id. Accounts that do not sign in with omeldar have no such id: for them the
section is hidden. The browser only talks to Sloppanizer's API, also for the pictures, so the CSP stays.

**Boards stay private.** In a shared project each member sees only their own boards.

**Whole projects can be linked (Eldar, 2026-12-24).** A Blackboard project and a project here stay two
things with their own names; the link lives in Blackboard and can be set from either side. A Blackboard
project is linked to one project at most, a project here can have several Blackboard projects.

**One introduction per account (Eldar, 2026-12-24).** Four pages on the next visit, remembered on the server
(`accounts.blackboard_intro_seen`), so it does not come back on another device.
