# Architecture

This file holds the technical content that the README no longer carries: what the plugin reads, how it
counts, what it asks Orca, the limits of Orca's plugin API that it runs into, and the layout of the code.
The user-facing description is in the [README](../README.md). Measurements and test records are in
[verification.md](verification.md).

## Layout

The pure logic is split by purpose, and no two modules import each other:

- `src/timing.js`: the timing and limits (`TIMING`, `PET_STEP_MS`), the timeout helper, and the pauses (the writer's
  `writerPauseFor`, the host's `retryAfterMs`, the full re-read delay `nextReconcileMs`).
- `src/counts.js`: the counting rules and the published state: which agents are working, waiting or just finished,
  `makeState`, the staleness rule `effectiveState`, and the speed bucket `animationFor`.
- `src/reader.js`: the host reads and the sweep: `createReader` (one `workspace.list` and the `agents.list` calls it
  needs, the call bounds, the retry, the sweep) and `createCoalescer` (one read at a time). The only module that asks
  the host for workspaces or agents, apart from the status bar writer.
- `src/track.js`: the pet tiers (`petsFor`), the "∿" track, the pet's step (`petStepMs`) and position, the bar text
  (`statusText`), its tone (`toneFor`) and the hover text (`tooltipText`).
- `src/pets.js`: the pets, one table entry each (emoji and direction). The switch command cycles through the table.
- `src/i18n.js`: the words in the eleven languages (one table, the same keys in each) and the language matching, as Orca does it.
- `src/status-bar-writer.ts`: the one writer of `statusBar.update`. It reads what the bar shows through a small `view`
  (text, tone, tooltip, the pet's cell) and makes the one host call.
- `src/pet-animation.ts`: the pet's step timer and position. A step goes through the writer; the animation makes no host call.
- `src/worker.ts`: connects them: the reader, the writer, the animation, the events, the pet command and `busy.state`.
  Orca runs it for as long as the plugin is enabled, because the manifest has `main` and a status bar item.
- `src/*.test.ts`, `src/test-fixtures.ts`: the tests (see [verification.md](verification.md)).
- `tools/compare-with-orca.mjs`: a read-only comparison of the counts with Orca's own agent states. See [compare-with-orca.md](compare-with-orca.md).
- `docs/plan.md` (the approved scope, in Traditional Chinese), `docs/section8-findings.md` (what Orca's source says about the
  open questions), `docs/live-test.md` (steps for the live checks), `docs/assets.md` (image origin and licence status).

Where the numbers come from: tier thresholds are `petsFor` in `src/track.js`; track lengths are `TRACK_WAVES` (also in
`src/track.js`); speeds are `PET_STEP_MS` in `src/timing.js`; the reading and status-bar timings are `TIMING` in
`src/timing.js`; the pets are in `src/pets.js`.

## Commands for development

Needs Node 20 or newer for the tests. Nothing is installed from npm.

```sh
orca plugin validate .               # manifest, offline
orca plugin test .                   # unit and worker tests (node:test); runs unsandboxed, so only on code you trust
orca plugin check .                  # Orca's check of panels and editors (there are none)
orca plugin dev load .               # load this folder as a development plugin; Orca reloads it on file changes
orca plugin dev request . busy.state # print the counts and the pet from a loaded development plugin
```

## What the plugin reads and keeps

Permissions in the manifest: `workspace:read` (list the local workspaces) and `agent:read` (read each agent's state and
hear status changes), `workspace:write` (terminal focus and workspace opening) and `settings:own` (the four preferences). Execution is `trusted-worker`, so Orca asks for approval before the background worker runs.

- Each agent row: the plugin keeps `terminalId`, `state` and `stateStartedAt`, and nothing else from the row.
- Each local workspace: its path is checked on each read to tell a bot's home (a path under `.orca/bots/`, either slash).
  The path is not kept.
- Kept rows exist only for workspaces still counted or swept. They are dropped when a full read no longer counts the
  workspace, or when a read gives up.
- Rows stay in memory only. Orca persists the declared preferences.
- The plugin's code writes no files and no logs of its own. It makes no network requests and controls no agent.
  `busy.state` answers only the counts and the pet.
- Orca's approval prompt describes the capabilities more broadly (names, branches, paths, terminals). The plugin reads
  only the fields listed above.

## Press and settings in 0.2.0

The worker serializes presses. The reader uses the last counted lists, excluding sweeps and duplicate terminal IDs. Blocked and waiting rows are ordered by state start time, with unknown times last. Each terminal gets a stop. Rows without terminal IDs share a stop per workspace, using the oldest chat’s start time. Counts still include each chat. The worker resumes after the last successful stop, wrapping once.

A press tries `terminal.focus` for a pane. On error, timeout or false focus, or immediately for chats, it calls [`workspace.open`](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md#workspaceopen) with the exact ID from `workspace.list`. This acts like selecting the workspace in the sidebar. The plugin API exposes no method to select a particular chat. An unsuccessful open advances to the next stop. If none succeeds the press runs the palette’s pet switch. Hover text announces navigation whenever a stop exists. Timed-out host calls cannot be cancelled.

Settings are read independently of counts. A change event refreshes the snapshot and invalidates older reads. The pet command writes the declared setting. No storage permission or second persistent copy is needed. Defaults are whale, automatic language, animation on and pet visible. Failed reads leave defaults or the last good view. Pause and counts-only mode disable the step timer without changing the published counts.

The [host API reference](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md) and generated worker typings place settings reads/writes at 1.0, workspace opening at 1.3 and terminal focus at 1.7. The existing workspace-specific `agents.list` requires 1.10 (Orca 1.4.260). The [manifest](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-manifest.md) takes the major `pluginApi: 1`. Declared settings date to 1.4.246. The workspace write grant also permits opening files, changing workspace names and running built-in commands. Terminal input and closing use a separate, unrequested capability.

## Limits of Orca's plugin API

These are facts about what the API gives a plugin. They are not bugs the plugin can fix on its own. They come from
reading Orca's source, which the code comments cite by file name. They have not been re-checked against each Orca
release; the owner's live runs used Orca 1.4.322 on Windows.

- **Restored agents.** After Orca restarts, agent rows it restored from disk can appear in `agents.list` before the agent
  has confirmed itself. Orca leaves such rows out of the events it sends plugins (`restoredUnconfirmed`), but
  `agents.list` has no such flag, and no other field tells them apart. The plugin does not guess with a timeout, since
  that would also drop real agents. It only skips workspaces Orca reports as "inactive". Orca's own status ignores
  restored and stale rows (`isAgentStatusFresh`), so an inactive workspace shows no working or waiting agent in Orca
  either. A restored row in a workspace Orca shows as active or working can still be counted until its agent reports.
- **Closed panes.** Orca sends no event when a pane closes, and the plugin cannot see Orca's internal signal for it. A
  closed agent stays counted until the next re-read: within 5 s while anything is counted, within 30 s when nothing is.
- **The 50 row cap.** `agents.list` returns at most 50 rows per workspace (`PLUGIN_AGENT_LIST_LIMIT`) and does not say
  when it cut. A workspace Orca does not report as inactive that returns 50 rows makes the counts carry a "+" (for
  example "3+"; the real total may be higher). Done rows fill that cap too, since `agents.list` cannot filter by state.
  A workspace Orca reports as inactive is never read, so it never adds this "+".
- **Language.** In automatic mode the text follows the computer's system language (`Intl`, read in the worker), in the eleven languages
  Orca speaks (`SUPPORTED_UI_LOCALES`). Any other language, and an empty or invalid tag, gives English. The worker
  cannot read Orca's own language setting, so the two can differ. The manifest's fixed texts (command and setting labels and
  the status bar's default tooltip) are not translated.
- **The pet has no moving parts.** Orca's `statusBar.update` takes only text, a built-in icon name, a tone, a tooltip
  and visibility. It cannot take a custom sprite or SVG, so the pet is an emoji in text. How it looks depends on the
  system font. The manifest declares no icon, so the pet takes its place.
- **Reduced motion does not stop the pet.** The worker cannot read the system's reduced-motion setting.
- **Status bar text is cleaned.** Orca's display-text cleaning (`safePluginDisplayText`) strips control, format,
  surrogate and line/paragraph separator characters. The wave `∿` (U+223F) is a math symbol and is kept; a test pins this.
- **Status bar calls that hang or fail.** See [the writer](#the-status-bar-writer) below. The plugin cannot cancel a
  call Orca has already received.
- **A worker that stops.** If the worker stops (Orca stops the plugin, or the worker crashes), nothing updates the
  status bar, and a press cannot switch the pet. What Orca does to the status bar text when a plugin stops is not verified.
- **Remote and folder-less agents.** Agents on other hosts (`ssh:`, `runtime:`, a paired server) are not counted. Agents
  in a workspace that `workspace.list` does not return are not counted either. A workspace with no host (`null`) counts
  as local, as Orca does: a folder without `executionHostId` is local in Orca's own code, and bot-home folders are the
  usual case. The known gap is a remote folder whose host Orca does not record: `workspace.list` reports it as `null`,
  so it is counted as local.
- **Just done in inactive workspaces depends on status changes and events.** Orca's `lastOutputAt`, which
  `workspace.list` gives as the activity time, moves with terminal output, not when an agent finishes. An agent that
  finishes in a workspace with no terminal takes that workspace from `working` to `inactive`, a status change the plugin
  reads. One that finishes in a workspace with a terminal stays `active` and is counted by the normal reads. A finish
  that Orca reports only as an event is read on that event. A finish that neither changes the status nor sends an
  event, or an event lost in transit, is seen only at the next read of that workspace; the plugin does not read on a
  timer for it.

## How the count is read

- One read is one `workspace.list({ includeStatus: true })`, which gives each workspace Orca's status (`status.state`,
  from `worktree.ps`). Only local workspaces whose status is not `inactive` get an `agents.list` call. Chat agents have
  no terminal, so the status is the gate, not the terminal count. At most 4 `agents.list` calls run at once.
- A change event names its workspace by the id `workspace.list` gives it (`identity:<key>` for a git worktree with an
  identity; the event's `workspaceListId`, not the raw `workspaceId`). Only that workspace is re-read. An id no listed
  workspace has makes the next read cover every candidate. An event's workspace is read even when its status says
  "inactive", because Orca's status can lag the agents by about a second. A workspace counted by an earlier event stays
  counted until a full re-read, so a later event does not drop it.
- A read starts at least 1 s after the previous one. Events 300 ms apart therefore cause about one read a second. An
  event still shows within about 1.1 s, inside the 2 s rule. Bursts are collapsed: read 200 ms after the last event, or
  1 s after the first unread one.
- A full re-read runs every 5 s while anything is counted (or the last read failed), and every 30 s when nothing is.
  Each new reading re-arms that timer, so a shorter delay replaces a longer one that is already waiting.
- A reading older than 60 s shows "unable to read". The worker checks this every 5 s (the watchdog), so a read loop that
  stalls cannot freeze the numbers.
- A truncated `workspace.list` is unreadable. A workspace removed between the two lists makes `agents.list` fail; the
  read is then repeated once with a fresh `workspace.list`. Still failing gives "unable to read", never a partial total.
- **The sweep (just finished only).** After start, each inactive local workspace that is not a bot's home is read once,
  with `agents.list` only, at most two at a time and only while no read is running. Its rows add only to the
  just-finished count, never to working or waiting. A swept workspace is read again only when `workspace.list` shows a
  change of its `status.state` or `lastActivityAt`, when an event names it, or when it goes from active to inactive
  (its last rows are kept and it is read once more). A workspace no longer listed is dropped. A failed sweep read is
  retried on a backoff of its own (2 s, doubling to 30 s), which does not hold back the other reads. There is no
  periodic re-read of swept workspaces. Until the sweep has read every inactive workspace, the just-finished count is a
  minimum and carries a "+". On the owner's machine the sweep was 54 reads after start.

## Host call limits

- Each workspace or agent read has a 4 s timeout, which doubles for each stall (up to 16 s), so a host slower than 4 s is still read.
- Orca does not cancel a call that times out, so the plugin keeps counting it as in flight: at most 8 unanswered calls
  at once. A call unanswered for 30 s stops counting.
- Calls that time out together are one stall. After a stall, no new host call for 2 s; each further stall doubles that,
  up to 30 s, and the next answer resets it. Reads in that time show "unable to read".

## The status bar writer

Everything the item shows (the pet's steps, the counts, an error, a switch of pet) goes through one writer. It is the
only caller of `statusBar.update`.

- At most one call is live at a time, and calls start at least 250 ms apart.
- Each call carries the complete newest state: the text with the pet's position, the tone and the hover text.
- A count, error or pet change marks the state dirty and asks for a send. A pet step sends on its tick; a step that
  falls due while a call is live or the writer is pausing is skipped, so the pet stays and nothing queues.
- A reading that changes only the hover text (for example a minute passing) sends one call when no pet moves. It never
  gets a call of its own.
- A call that is rejected, or has no answer within 4 s, counts as failed. The writer then pauses: 1 s, doubling to 30 s,
  or the host's `retryAfterMs` kept between 1 s and 60 s. A new count or a press during a pause does not shorten it;
  the newest state shows when it ends.
- The writer never gives up for good. A host that never answers gets about 2 calls a minute.
- A late answer causes at most one more call, and only when the text, tone or hover text it carried differs from the
  newest state.

## How much it asks Orca

- Steady state, nothing counted: one `workspace.list` every 30 s, about 2 calls a minute.
- Steady state, agents working: one `workspace.list` plus one `agents.list` per counted workspace, every 5 s.
- Events add one read for the workspace they name, at most one a second.
- A pet step makes one `statusBar.update`, at most four a second. Steps make no agent or workspace calls and change
  neither the counts nor `updatedAt`.
- The measured figures for 77 local workspaces are in [verification.md](verification.md).

## Languages and texts

`src/i18n.js` has one table with the same keys in each of the eleven languages: `en`, `zh` (Simplified), `zh-Hant`
(Traditional), `ko`, `ja`, `es`, `fr`, `pt`, `ru`, `tr` and `de`. The language is matched the way Orca matches its own
UI locale (`matchUiLocaleParts`). The Chinese lines follow the owner's wording (等我回覆, 進行中, 剛完成 in Traditional).
Orca has no word for "just finished", so each language's wording for it is the plugin's own. Translations are not checked
by native speakers. Each translation must fit: the bar text at five pets and 9999+ is at most 59 UTF-16 units, against
Orca's limit of 64 (measured in [verification.md](verification.md)).

## Pets and speeds

- Pets: `src/pets.js`, a table. Each pet has an emoji and a direction (`barStep`, -1 for left). Both current pets
  face left, so they move left.
- Pet count from the working count: `petsFor` in `src/track.js`. Waiting does not count.
- Track: `pets + TRACK_WAVES[pets]` cells, with `∿` (U+223F) for the rest. Pets are spaced evenly. A tier change keeps the
  place, modulo the new track length, and goes out in the same `statusBar.update` as the count that caused it.
- Speed: `PET_STEP_MS` (1000, 750, 500, 350 and 250 ms starting at 1, 5, 10, 15 and 20 working agents), chosen by `animationFor`. Zero working is still.
- A reading that is loading, unreadable, stale, or asleep has no step timer at all.
- Adding a pet means adding a table entry, and checking its width against the orca (see [verification.md](verification.md)).
  Speeds are not per pet.

## Reading the timings

Every gap, pause and due time in the worker uses `performance.now()`, so a change of the computer's clock does not move
them. Only a reading's `updatedAt`, and its age, use `Date.now()`. Fifteen tests set the clock back or forward by an
hour while the plugin runs (see [verification.md](verification.md)).
