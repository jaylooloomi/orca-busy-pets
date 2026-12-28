# Busy Pets

A little pet (an orca at first, or a sauropod) in Orca's status bar that moves faster as more of your agents work, next to the numbers. An Orca
plugin. It has no sidebar tab or panel: the status bar item is all of it.

> **Status: first version, under test.** An earlier commit (4d99ed7), which still had a panel, passed a short live test in Orca 1.4.322; later commits have not run live. Not published.
> Verified only on Windows, and only in simulation so far (see [Verification](#verification)).

## What it shows

`∿∿∿∿∿🐋∿∿∿∿∿∿ 5 working · 0 waiting`

- How many agents are **working** on this computer, across all local workspaces.
- How many agents are **waiting for you** (blocked, or waiting for input). Both numbers always show. Above 0, the item takes Orca's warning tone.
- The pets, on a track of `∿` (sea waves) with the pets swimming evenly spaced in it. The number of pets follows the working count (table below). Both pets (🐋 orca and 🦕 sauropod) swim and face left, so they move from right to left, one cell a step, and wrap around the whole track. The pets keep their place when the speed, the number of pets or the counts change; a change of pets comes in the same update as the count that caused it. Its speed follows the working count:

| Working agents | Pets | Track (cells: `∿` and pets) |
|---|---|---|
| 0–10 | 1 | 12 (11 `∿`, 1 pet) |
| 11–50 | 2 | 14 (12 `∿`, 2 pets, 7 cells apart) |
| 51–100 | 3 | 15 (12 `∿`, 3 pets, 5 cells apart) |
| 101–500 | 4 | 16 (12 `∿`, 4 pets, 4 cells apart) |
| over 500 | 5 | 20 (15 `∿`, 5 pets, 4 cells apart) |

Waiting agents do not count. With no agent working, the one pet stays still, as before. The speed:

| Working agents | The pet |
|---|---|
| 0 | still (no timer at all) |
| 1–2 | one step a second |
| 3–5 | one step every 500 ms |
| 6 or more | one step every 250 ms (the ceiling) |

**Hover** over the item for three counts, always all three, zeros included, for example `Waiting on you 0 · Working 6 · Just done 16`. Waiting on you is the agents that are blocked or waiting for input. Working is the agents that are working, the same numbers as the bar. Just done is the agents whose state is done and began within the last 24 hours, not counting agents in a bot's home, where done only means a chat turn ended. The text has no names and no times, and is at most 256 UTF-16 units (the length Orca counts). A count above 9999 shows as "9999+". When the reading is capped, all three counts show "+", as the bar does. Until the first sweep has read every inactive workspace, the just-finished count is a minimum and shows "+".

Loading and "unable to read" show text with no pet. If the plugin cannot read agent status, it shows
**unable to read**, never 0. The same goes for a reading older than 60 s.

### Switch pet

Press the status bar item: 🐋 becomes 🦕, normally within a quarter of a second. Each press goes to the next pet in the table below, and after the last one 🐋 comes back. The command palette has the same
command, "Busy Pets: switch pet". The place on the track, the speed and the numbers stay, and a press reads nothing from
Orca. A press while the item shows no pet (loading, or unable to read) counts too: the other pet shows with the next good reading.

The pets, in the order a press goes through them. Both face left and swim on `∿`. Each pet has the same width at every position (see Verification).

| Pet | Name |
|---|---|
| 🐋 | orca (the default) |
| 🦕 | sauropod |

**The choice is not stored.** It is kept in memory only, so after Orca or the plugin restarts it is the orca again.

If the count is a minimum (one workspace returned the full 50 rows that `agents.list` allows), it shows as "50+".

It measures how busy your agents are, not how far along they are.

Not in this version: a panel, a stored choice of pet, percentages, sounds, notifications, clicking to jump to an agent,
and agents on remote machines (SSH or a paired Orca server).

## Limits

These are facts about what Orca's plugin API gives a plugin. They are not bugs the plugin can fix on its own.

- **Restored agents.** After Orca restarts, agent rows it restored from disk can appear in `agents.list`
  before the agent has confirmed itself. Orca leaves such rows out of the events it sends plugins
  (`restoredUnconfirmed`), but `agents.list` has no such flag, and no other field tells them apart. The
  plugin does not guess with a timeout, since that would also drop real agents. It only skips workspaces
  Orca reports as "inactive". Orca's own status ignores restored and stale rows (`isAgentStatusFresh`), so
  an inactive workspace shows no working or waiting agent in Orca either. A restored row in a workspace
  Orca shows as active or working can still be counted until its agent reports. Expect a count that is
  too high for a while after a restart.
- **Closed panes.** Orca sends no event when a pane closes, and the plugin cannot see Orca's internal
  signal for it. A closed agent stays counted until the next re-read: within 5 s while anything is
  counted, within 30 s when nothing is.
- **The 50 row cap.** `agents.list` returns at most 50 rows per workspace and does not say when it cut.
  A workspace Orca does not report as inactive that returns 50 rows shows "50+". Done rows fill that cap
  too, since `agents.list` cannot filter by state, so "50+" can appear when only done rows were returned.
  A workspace Orca reports as inactive is never read, so it never shows "50+".
- **Language.** The text follows the computer's system language, in the eleven languages Orca speaks: English, Simplified
  and Traditional Chinese, Korean, Japanese, Spanish, French, Portuguese, Russian, Turkish and German. Any other language,
  and an empty or invalid tag, gives English. The plugin cannot read Orca's own language setting, so someone whose Orca
  language differs from the computer's sees the computer's language. The translations are not checked by native speakers.
  The manifest's fixed texts (the command's title and the status bar's default tooltip) are not translated.
- **The pet has no moving parts.** Orca's `statusBar.update` takes only text, a built-in icon name, a tone, a
  tooltip and visibility. It cannot take a custom sprite or SVG, so the pet is an emoji in text: it changes place, but its
  tail or legs do not move. How it looks depends on the system font. The manifest declares no icon, so that the pet takes its place.
- **Reduced motion does not stop the pet.** The worker cannot read the system's reduced-motion setting,
  so the pet moves even when "Reduce motion" is on.
- **Status bar calls that hang or fail.** Everything the item shows (the pet's steps, the counts, an error, a switch of pet)
  goes through one writer. It has at most one call live, starts calls at least 250 ms apart, and each call carries the
  complete newest state: the text with the pet's position, the tone and the hover text. A reading that changes only the hover text (for example a minute passing) sends one call when no pet moves; it never gets a call of its own.
  A call that is rejected, or has no answer within 4 s, counts as failed. The writer then pauses: 1 s, doubling to 30 s, or
  the host's `retryAfterMs`, kept between 1 s and 60 s. **A new count or a press during a pause does not shorten it; the
  newest state shows when it ends.** The writer never gives up for good, so a host that never answers gets about 2 calls a
  minute. A late answer causes at most one more call, and only when the text, the tone or the hover text it carried differs from the newest state.
  The plugin cannot cancel a call Orca has already received.
- **A worker that stops.** If the worker stops (Orca stops the plugin, or the worker crashes), nothing
  updates the status bar, and a press cannot switch the pet. We have not verified what Orca does to the
  status bar text when a plugin stops.
- **Remote and folder-less agents.** Agents on other hosts are not counted. Agents in a workspace that
  Orca does not list are not counted either. A workspace with no host counts as local, as Orca does: a
  folder with no host is local in Orca's own code, and bot-home folders are the usual case. The rare known
  limit is a remote folder whose host Orca does not record: `workspace.list` reports it as `null`, so it
  is counted as local.

- **Just done in inactive workspaces depends on status changes and events.** Orca's `lastOutputAt`, which `workspace.list` gives as the activity time, moves with terminal output, not when an agent finishes. An agent that finishes in a workspace with no terminal takes that workspace from `working` to `inactive`, a status change the plugin reads; one that finishes in a workspace with a terminal stays `active` and is counted by the normal reads. A finish that Orca reports only as an event is read on that event. A finish that neither changes the status nor sends an event, or an event lost in transit, is seen only at the next read of that workspace, and the plugin does not read on a timer for it.

## How much it asks Orca

- After start, each inactive local workspace that is not a bot's home is read once, with `agents.list` only, at most two at a time and only while no read is running. That gives the just-finished count. A swept workspace is read again only when `workspace.list` shows a change of its `status.state` or `lastActivityAt`, when an event names it, or when it goes from active to inactive. A workspace that is no longer listed is dropped. A failed read is retried on a backoff for that workspace, which does not hold back the other reads. Steady state adds no calls: a full read is one `workspace.list` plus one `agents.list` per counted workspace, as before. On the owner's machine the sweep was 54 reads after start.
- Each read makes one `workspace.list` call with `includeStatus`. That call gives each workspace Orca's
  status. Only workspaces that are not "inactive" get an `agents.list` call. Chat agents have no terminal,
  so the status is the gate, not the terminal count. At most 4 run at once.
- A change event names its workspace by the id `workspace.list` gives it (`identity:<key>` for a git
  worktree with an identity), and only that workspace is re-read. An id no listed workspace has makes the
  next read cover every workspace. An event's workspace is read even when its status says "inactive",
  because Orca's status can lag the agents by about a second. A workspace counted by an earlier event
  stays counted until a full re-read, so a later event does not drop it. An event in the same burst as a
  full read still reads its own workspace.
- A read starts at least 1 s after the previous one. Events 300 ms apart therefore cause about one read a
  second, not one per event. An event still shows within about 1.1 s, inside the 2 s rule.
- A full re-read runs every 5 s while anything is counted, and every 30 s when nothing is. Each new
  reading re-arms that timer, so a shorter delay replaces a longer one that is already waiting.
- Every host call has a 4 s timeout, which doubles for each stall (up to 16 s), so a host slower than
  4 s is still read. Orca does not cancel a call that times out, so the plugin keeps counting it as in
  flight: at most 8 unanswered calls at once. A call unanswered for 30 s stops counting. Calls that time
  out together are one stall: after a stall, no new host call for 2 s; each further stall doubles that, up
  to 30 s, and the next answer resets it. Reads in that time show "unable to read".
- A workspace with no host (`null`) is counted as local, folders included. Orca treats a folder without an
  `executionHostId` as local, and `workspace.list` reports that as `null`.
- A reading older than 60 s also shows "unable to read". The worker checks this every 5 s, so a read loop
  that stalls cannot freeze the numbers.
- Measured calls, for 77 local workspaces: see [Verification](#verification).

## Permissions

| Permission | Why |
|---|---|
| `workspace:read` | List the local workspaces so their agents can be counted. |
| `agent:read` | Read each agent's state, and hear status changes. |
| Execution: `trusted-worker` | The background worker runs the counting. Orca asks for approval for this. |

The plugin reads each agent's `state` and `stateStartedAt`, and each local workspace's path. The path is used only to tell a bot's home (a path under `.orca/bots/`); it is checked on each read and not kept. The hover text has no names and no times. Of each agent row the plugin keeps only `terminalId`, `state` and `stateStartedAt`, and only for workspaces still counted or swept: the kept rows are dropped when a full read no longer counts the workspace, or when a read gives up. Nothing is stored or logged.
The plugin does not show, store or log titles, tasks, sessions or terminal text. `busy.state` still answers only the
counts and the pet. It makes no network requests and controls no agent.

## Development

Needs Node 20 or newer. Nothing is installed from npm.

```sh
orca plugin validate .               # manifest
orca plugin test .                   # unit and worker tests (node:test)
orca plugin check .                  # Orca's own check of panels and editors (there are none)
node tools/make-sprite.mjs           # regenerate assets/cat-sheet.png (--preview also writes a 6x copy)
node tools/make-orca-sprite.mjs      # the same for assets/orca-sheet.png
orca plugin dev request . busy.state # the counts, from a copy loaded as a development plugin
```

Layout:

- `src/busy-logic.js`: counting, caps, the read with one retry, speed rules and text, shared by the worker and the tests.
- `src/pets.js`: the pets, one table entry each: emoji and direction. A press goes through the table in order.
- `src/i18n.js`: the words in the eleven languages (one table, the same keys in each) and the language matching, as Orca does it.
- `src/worker.ts`: reads local agents, keeps the status bar item up to date and switches the pet. Orca runs it for as long as the
  plugin is enabled, because the manifest has `main` and a status bar item.
- `assets/`, and the generators in `tools/`: pixel art of the orca and the cat from the version with a panel. Nothing shows it now: [docs/assets.md](docs/assets.md).
- `docs/plan.md`: the approved scope (Traditional Chinese). `docs/section8-findings.md`: what the
  source says about the open questions. `docs/live-test.md`: steps for the live checks.

## Verification

Mostly simulated. A short live test of 4d99ed7 passed for counts, update time, motion and the status bar; see [docs/live-test.md](docs/live-test.md), section 4, for what was and was not checked.

- Width: in headless Edge at 11 px, with Orca's interface font stack (`"Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`, using the Geist file Orca ships), 🐋 and 🦕 are 15.1094 px each, and they are the same width at every position of every track (1 to 5 pets). The wave `∿` (U+223F SINE WAVE) is not in Geist. On the Windows computer measured, it is drawn from the fallback font Cambria: 7.5625 px, the same as Cambria alone; `~` is 5.7656 px. The tracks are 98.2344, 120.9063, 136.0000, 151.1094 and 188.8750 px wide with `∿` for 1 to 5 pets (78.3906, 99.2500, 114.3594, 129.4531 and 161.8125 px with `~`), the same at every position. The measurement was made on a scratch page outside the repo, with the Geist file from Orca's bundle; it is not a check in Orca itself. Other computers may draw `∿` from another font, so its width may differ there. The two pets stay the same width at every position as long as their emoji are the same width in that font, as they are here. 🐬, 🐧 and 🦖 measured narrower than 🐋 in the earlier font stack, so they are not in the table. Both pets face left.
- Five pets: the bar text at the largest counts (9999+, every language, every position) is at most 59 UTF-16 units, against the limit of 64. The pixel width of the 2- to 5-pet tracks in Edge was not measured; only the 12-cell track was (above).
- Hover text, calls: seven steady working agents at sprint speed, 40 s after a 3 s warm-up, mock host, real timers: 229.4 status bar calls per minute before the hover text (main), 229.5 after. The hover text adds no call of its own.

- `orca plugin test .`: 218 tests, all pass (`src/i18n.test.ts`: the table, the language matching and the length limits in every language; `src/tooltip.test.ts`: the three counts and their wording in every language, the minimum flag, the 24-hour window, bot homes, the reader's gate and what it keeps; `src/sweep.test.ts`: one sweep of N, steady-state calls, a change of activity gives one read, removal, a failed read, an event during the sweep, bot homes, the 24-hour edge with no call; `src/hover.test.ts`: late answers with idle and working agents, and a rename that sends nothing). They use a fake host with real timers. The mutant checks in earlier versions were not repeated for these changes.
  - Pets and tiers (`src/busy-logic.test.ts`, `src/worker.test.ts`, `src/pets.test.ts`): the tier at each boundary (0, 1, 10, 11, 50, 51, 100, 101, 500, 501, 9999 and above), in the number and in the text; the track lengths (12, 14, 15, 16 and 20 cells) and the even spacing; the wrap, one full lap of each track; a tier change up and down in the middle of a lap, with the place kept; the wave character (U+223F) and that Orca's cleaning keeps it; the bar text at five pets within 64 units in every language; worker tests with a fake host and real timers: a tier change in the same status bar update as the count that caused it, the place kept across it, and two pets making a whole lap without a jump. Mutant checks, one fault each in a scratch copy, before the wave character was changed (not repeated for it): no tiers (7 tests fail), `>=` at the boundaries (4), pets stacked on one cell (10), 5-pet waves 12 instead of 15 (3), no wrap (7), tier not in the text (7), one-pet track length at every tier (9), the worker stepping on a 12-cell track (1, the lap test), and the place reset on a tier change (1, the place test). Each one fails at least one test.
  - `src/pets.test.ts` (16 tests) covers the scope of this version: no panel in the manifest; an item whose press runs the
    one command; the orca by default; a press to the sauropod and back while asleep, during a run at each speed, while loading and while unreadable;
    a press during a live call and during a pause; quick presses keeping the 250 ms gap; counts and tone unchanged and
    nothing read by a press; the orca again after a restart; and a timed-out call with the old pet not bringing it back.
    Fourteen mutants (of the manifest, the default, the press and how it reaches the writer) failed at least one of these
    before the two-pet change; not repeated since.
  - `src/worker.test.ts` and `src/busy-logic.test.ts` cover the writer: the step rates; every call with the newest state;
    the gap; one live call; a host that never answers, always rejects or always answers late; `retryAfterMs` of 1 ms, 5 s and
    10 minutes; changes during a live call and during a pause; no call and no timer for the pet while loading, asleep,
    unreadable or stale; and deactivate at each stage.
  - 15 tests set the computer's clock back or forward by an hour while the plugin runs. Gaps, pauses, re-reads and speeds do not
    change. The item can show "unable to read" for a few seconds, until the next read.
  - Not run in Orca itself: a real press, and how the real status bar draws 🐋.
- The counting and the reads, in the same files, are built on one shared fixture (`src/test-fixtures.ts`) with Orca's real shapes:
  identity list ids that differ from the raw event id, folder rows, chat agents with no terminal, and a
  status that stays stale for 1 s. Each of F1 to F5 was reverted in a scratch copy: seven mutants, and each
  one fails at least one test. Review 3 added a second set: M1 (one stall, one backoff), L1 (an event's
  count survives the next event), L2 (an event id in a burst that also asks for a full read), L3 (slots
  released after 30 s; timeout grows per stall), L4 (a bot-home folder with no host is counted, while ssh and runtime rows are not; the earlier exclusion of null-host folders was reverted), and the
  1 s read gap. Each of those 7 reverts fails at least one test too. The same suite passes 69 of 69
  unmutated. It covers: chat agents with no
  terminal counted (working, blocked, waiting); an inactive workspace never read on a full read; counting;
  speed thresholds 0/1/2/3/5/6; read failure and one retry; truncated list; 50-row cap (done rows
  included); remote workspaces excluded; each workspace counted from its own rows; a continuous event
  stream still updating within the bounded wait; end to end, idle to working to blocked to done within 2 s,
  in a cached workspace and in a previously inactive one; an event read only for its own workspace; a
  folder event; the reconcile timer re-armed after a publish; the reconcile timer correcting without an
  event; a workspace removed event; a stale reading turned to "unable to read" by the watchdog; a request
  made during a read not lost; a host call that never settles giving up, a backoff with no new call, and
  the in-flight bound; loading not shown as an error; the call bound (idle
  and active); and a worker that leaves a timer running failing with a message.
- Status bar calls per minute, mock host, real timers. Each row is measured over 40 s (walk, trot, sprint) or 240 s (failure rows) after a 3 s warm-up, in a scratch copy of the plugin, not in the repo. The ceiling is in brackets:

| State | Status bar calls per minute |
|---|---|
| Walking (1 working) | 58.5 (60) |
| Trotting (3 working) | 118.5 (120) |
| Sprinting (6 working) | 229.4 (240) |
| Host never answers (6 working) | 2.5 over 4 min; the steady pause is 30 s after a 4 s timeout, about 2 a minute. 11 calls were still unanswered at the end |
| Host always rejects (1 working) | 2.7 over 4 min |
| Host always answers late (5 s, 6 working) | 2.5 over 4 min |

  The rates are a little under the ceiling on this machine because of timer drift. Unanswered calls are the host's: the plugin has given them up and no longer waits for them.
- The pet's steps: one call each, at most 4 a second. A step that falls due while a call is live or the writer is pausing is
  skipped: the pet stays where it is and nothing queues. Steps make no agent or workspace calls, and change neither the counts nor `updatedAt`.
- Calls to Orca, 77 local workspaces, measured over 65 s with real timers (`workspace.list` plus
  `agents.list`):

| Case | bae5487 (before) | This version |
|---|---|---|
| Idle, nothing live | about 936 per minute | about 2 per minute (one list every 30 s) |
| 5 agents working in 5 of the 77 | about 936 per minute | about 72 per minute (one list plus up to 5 reads every 5 s) |
| Steady events 300 ms apart, 1 of the 77 working | not measured | about 120 per minute (65 lists and 65 reads in 65 s, at most one read a second); 416 per minute with the read gap set to 0 |

  In this version the idle window had 3 calls in 65 s, which includes the first read, and the active
  window had 13 lists and 65 reads (78 calls, 72 per minute). The per-minute figures are the steady state.
  An event burst adds one list and one read for the workspace it names. A timed-out call adds nothing
  while its backoff lasts.
- Read-only comparison with Orca's own agent states (`tools/compare-with-orca.mjs`, see
  `docs/compare-with-orca.md`): in this version 3 of 3 live runs and the synthetic fixture agreed on working
  and waiting counts (earlier versions: 5 of 5 live runs). Counts only.
  It checks the counting, not the plugin's host calls.

---

# 忙碌小寵物（Busy Pets）

Agent 越忙，小虎鯨（或蜥腳龍）動得越快。這是 Orca 的外掛，寵物和數字都顯示在底部的狀態列，沒有側邊分頁或面板。

> **狀態：第一版，測試中。** 較早的提交 4d99ed7（當時還有面板）已在 Orca 1.4.322 通過短時間實機測試，之後的提交尚未實機執行。尚未發佈。目前只在 Windows 上驗證（見〈驗證〉）。

## 顯示什麼

`∿∿∿🐋∿∿∿∿∿∿∿∿ 2 個工作中・0 個等你`

- 這台電腦上所有本機工作區中，**工作中**的 Agent 數量。
- **等你**的 Agent 數量（被擋住，或在等你回覆）。兩個數字都會一直顯示；只要有 Agent 在等你，狀態列項目就會變成警示色。
- 寵物在一條由海浪（`∿`）組成的軌道上移動，寵物在軌道上平均分開排列。寵物數目跟著工作中的 Agent 數量變（見下表），等你回覆的不算。小虎鯨（🐋）和蜥腳龍（🦕）都在海浪上游，都面向左邊，所以從右往左走，每一步走一格，走到底會從右邊重新出現。速度或數字改變時，牠會從原來的位置繼續走；寵物數目改變時，新的數目和引起改變的那個數字在同一次更新中出現。工作中的 Agent 越多，寵物數目越多，走得也越快：

| 工作中的 Agent | 寵物數目 | 軌道（格數：`∿` 和寵物） |
|---|---|---|
| 0～10 | 1 | 12（11 個 `∿`，1 隻寵物） |
| 11～50 | 2 | 14（12 個 `∿`，2 隻，相隔 7 格） |
| 51～100 | 3 | 15（12 個 `∿`，3 隻，相隔 5 格） |
| 101～500 | 4 | 16（12 個 `∿`，4 隻，相隔 4 格） |
| 超過 500 | 5 | 20（15 個 `∿`，5 隻，相隔 4 格） |

沒有 Agent 工作中時，那一隻寵物不動，和以前一樣。走得多快：

| 工作中的 Agent | 寵物 |
|---|---|
| 0 | 不動 |
| 1～2 | 每秒一步 |
| 3～5 | 每 500 毫秒一步 |
| 6 以上 | 每 250 毫秒一步（上限） |

**把游標移到項目上**，會看到三個數字，一律三個都顯示，零也顯示：`等我回覆 0・進行中 6・剛完成 16`。等我回覆是被卡住或在等你輸入的 Agent；進行中是正在工作的 Agent，與狀態列的數字相同；剛完成是狀態為完成、且狀態開始時間在過去 24 小時內的 Agent，bot 家目錄中的 Agent 不計（那裡的「完成」只代表一次對話結束）。提示文字不含名稱，也不含時間，最多 256 個 UTF-16 單位。計數超過 9999 顯示「9999+」；讀數有上限時，三個數字都加「+」，與狀態列相同。 在第一次掃描讀完所有非作用中工作區之前，剛完成的數字是下限，顯示「+」。

讀取中和無法讀取時，只顯示文字，沒有寵物。讀不到資料，或資料超過 60 秒沒有更新時，會顯示「無法讀取」，不會顯示 0。

### 換動物

按一下狀態列項目，🐋 就會換成 🦕，通常不到四分之一秒；每按一次就換到下表的下一隻，最後一隻之後回到 🐋。也可以在命令面板執行「忙碌小寵物：換動物」。換動物時，位置、速度和數字都不變，也不會重新讀取資料。讀取中或無法讀取時，畫面上雖然沒有寵物，按了一樣有效，等讀到資料就會顯示另一隻。

寵物依下表的順序輪流，兩隻都面向左邊，都在海浪上游。每一隻、每個位置的寬度都相同（見〈驗證〉）。

| 寵物 | 名稱 |
|---|---|
| 🐋 | 虎鯨（預設） |
| 🦕 | 蜥腳龍 |

**外掛不會儲存你的選擇。** Orca 或外掛重新啟動後，會回到小虎鯨。

如果數字是下限（有一個工作區回傳了 `agents.list` 允許的 50 列），會顯示為「50+」。

它表示的是忙碌程度，不是完成百分比。

這一版不包含：面板、記住選擇的寵物、完成百分比、音效、通知、點擊跳到 Agent，以及遠端電腦（SSH 或配對的 Orca 伺服器）上的 Agent。

## 限制

以下是 Orca 外掛 API 給外掛的資訊本身的限制，外掛無法單獨修正。

- **重啟後還原的 Agent。** Orca 重啟後，從磁碟還原的 Agent 列可能在 Agent 本身確認前就出現在 `agents.list`。Orca 不會把這類列送給外掛的事件，但 `agents.list` 沒有對應的旗標，也沒有其他欄位可分辨。外掛不用逾時猜測，因為那也會漏掉真正的 Agent。Orca 自己的狀態不計入還原或過期的列（`isAgentStatusFresh`），所以外掛只跳過 Orca 顯示為「inactive」的工作區，那裡 Orca 本身也不顯示工作中或等待中的 Agent。在 Orca 顯示為 active 或 working 的工作區裡，還原列在 Agent 回報前仍可能被計入。重啟後一段時間內，數字可能偏高。
- **關閉的窗格。** Orca 關閉窗格時不送事件，外掛也看不到 Orca 內部的對應訊號。被關閉的 Agent 會一直計入，直到下一次重新讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- **50 列上限。** `agents.list` 每個工作區最多回傳 50 列，而且不說明是否被截斷。Orca 狀態不是 inactive 的工作區若回傳 50 列，會顯示「50+」。已完成的列也會佔用這 50 列，因為 `agents.list` 不能依狀態篩選，所以只回傳已完成的列時也可能出現「50+」。Orca 顯示為 inactive 的工作區不會被讀取，所以不會顯示「50+」。
- **語言。** 文字跟隨電腦的系統語言，支援 Orca 的十一種介面語言：英文、簡體中文、繁體中文、韓文、日文、西班牙文、法文、葡萄牙文（巴西）、俄文、土耳其文和德文。其他語言，以及空白或無效的語言代碼，一律顯示英文。外掛讀不到 Orca 自己的語言設定，所以 Orca 的語言與電腦不同的人，看到的是電腦的語言。翻譯未經母語人士審校。命令名稱和 manifest 的固定文字不翻譯。
- **寵物只會移動，身體不會動。** Orca 的 `statusBar.update` 只接受文字、內建圖示、色調、提示，以及是否顯示，不能放自訂的圖片。所以寵物是文字裡的 emoji：位置會變，但尾巴和腳不會動，長相也由系統字型決定。manifest 沒有設定圖示，把位置留給寵物。
- **「減少動態效果」不會讓寵物停下。** 外掛讀不到系統的這項設定，所以就算開啟了，寵物還是會動。
- **狀態列更新失敗或沒有回應時。** 寵物的移動、數字、錯誤訊息和換動物，都由同一個程式依序送出。同一時間最多只有一個呼叫在等回應，兩次呼叫至少相隔 250 毫秒，而且每次都送出最新的完整內容。每次呼叫都帶著最新的懸停提示。只有懸停提示改變（例如過了一分鐘）而寵物沒有移動時，會送出一次呼叫；懸停提示不會自己多送呼叫。
  呼叫被拒絕，或 4 秒內沒有回應，都算失敗，之後會先暫停再重試：第一次停 1 秒，之後每次加倍，最多 30 秒。如果 Orca 指定了等待時間（`retryAfterMs`），就照它的時間，但最短 1 秒、最長 60 秒。**暫停期間就算數字變了，或你按了換動物，也不會提早送出；暫停結束後會直接顯示最新的內容。**
  外掛不會就此放棄，所以如果 Orca 一直沒有回應，大約每分鐘會再試 2 次。逾時的呼叫如果後來才得到回應，而這段期間數字、錯誤狀態或寵物已經改變，外掛會再補送一次最新內容。已經送到 Orca 的呼叫無法取消。
- **外掛停止時。** 如果外掛的背景程式停止（Orca 停用外掛，或程式當掉），狀態列就不會再更新，按了也不能換動物。我們還沒確認 Orca 這時會怎麼處理狀態列上的文字。
- **遠端與沒有工作區的 Agent。** 其他主機上的 Agent 不計入。Orca 沒有列出的工作區中的 Agent 也不計入。沒有主機（`null`）的工作區會計為本機，資料夾也一樣，因為 Orca 本身就把沒有 `executionHostId` 的資料夾視為本機（bot 的家目錄就是常見的例子）。罕見的已知限制是：遠端資料夾的主機沒有被 Orca 記錄，`workspace.list` 會把它列為 `null`，因此會被計為本機。

- **剛完成對非作用中工作區，靠狀態變化與事件。** Orca 的 `lastOutputAt`（`workspace.list` 給的活動時間）隨終端機輸出而動，Agent 完成時不會動。在沒有終端機的工作區裡完成的 Agent，會讓工作區從 `working` 變成 `inactive`，這個狀態變化外掛會讀到；在有終端機的工作區裡完成的，仍是 `active`，由一般讀取計入。只以事件告知的完成，由該事件讀取。既不改變狀態也沒有事件、或事件遺失的完成，要等該工作區下一次讀取時才會看到，外掛不為此另設計時器。

## 呼叫量

- 啟動後，每個非 bot 家目錄的本機 inactive 工作區只讀一次（只用 `agents.list`），同時最多兩個，且只在沒有讀取進行時。這是剛完成數字的來源。之後只有在 `workspace.list` 顯示 `status.state` 或 `lastActivityAt` 改變、事件指名它、或它由 active 變成 inactive 時才會再讀。不再列出的工作區會被丟棄；讀取失敗時依該工作區的退避時間重試，不會拖慢其他讀取。穩定狀態不增加呼叫：完整讀取仍是一次 `workspace.list` 加上每個計數中工作區一次 `agents.list`。擁有者的電腦上，啟動後的掃描為 54 次讀取。
- 每次讀取做一次 `workspace.list`（帶 `includeStatus`），它會給每個工作區 Orca 的狀態。只有狀態不是 inactive 的工作區才會呼叫 `agents.list`，同時最多 4 個。Chat 型 Agent 沒有終端機，所以閘門是狀態，不是終端機數量。
- 變更事件用 `workspace.list` 給該工作區的 id 指名它（git worktree 有 identity 時是 `identity:<key>`），只重新讀取那個工作區。沒有任何列出的工作區擁有的 id，會讓下一次讀取涵蓋所有工作區。事件指名的工作區即使狀態是「inactive」也會讀取，因為 Orca 的狀態可能比 Agent 慢約一秒。事件計入的工作區，在完整重讀之前不會因為之後的事件而被移除。與完整讀取同一批的事件，仍會讀取它指名的工作區。
- 兩次讀取之間至少相隔 1 秒。事件相隔 300 毫秒時，大約每秒讀取一次，而不是每個事件一次。事件仍在約 1.1 秒內顯示，符合 2 秒的規則。
- 有東西被計入時每 5 秒完整重讀一次，沒有時每 30 秒一次。每次新讀數都會重新設定這個計時器，所以較短的間隔會取代已在等待的較長間隔。
- 每個主機呼叫有 4 秒逾時，每次停滯加倍（最多 16 秒），所以比 4 秒慢的主機仍能讀到。Orca 不會取消逾時的呼叫，所以外掛仍把它計為進行中：同時最多 8 個未回應的呼叫。超過 30 秒仍未回應的呼叫不再計入。同時逾時的呼叫算作一次停滯：停滯後 2 秒內不發出新的主機呼叫；之後每再停滯一次加倍，最多 30 秒，收到回應即重設。這段時間內的讀取顯示「無法讀取」。
- 超過 60 秒沒有更新的數字也顯示「無法讀取」。外掛每 5 秒檢查一次，所以就算讀取卡住，也不會一直顯示舊的數字。
- 寵物每走一步，就呼叫一次 `statusBar.update`，每秒最多 4 次；不動時不會因此呼叫。輪到走下一步時，如果上一個呼叫還沒有得到回應，或外掛正在暫停送出，這一步就略過，寵物留在原位，不會累積。移動時不會讀取 Agent 或工作區，也不會改變數字。
- 77 個本機工作區的實測呼叫量見〈驗證〉。

## 權限

| 權限 | 用途 |
|---|---|
| `workspace:read` | 列出本機工作區，才能計算其中的 Agent。 |
| `agent:read` | 讀取每個 Agent 的狀態，並接收狀態變化。 |
| 執行方式：`trusted-worker` | 背景程式負責計算。Orca 會要求你核准。 |

外掛讀取每個 Agent 的 `state` 與 `stateStartedAt`，以及每個本機工作區的路徑。路徑只用來判斷是不是 bot 的家目錄（`.orca/bots/` 底下的路徑）；每次讀取時檢查，不保存。提示文字不含名稱，也不含時間。每個 Agent 列只保留 `terminalId`、`state` 與 `stateStartedAt`，而且只保留仍在計數或掃描中的工作區：當完整讀取不再計入該工作區，或讀取放棄時，這些資料就會清除。不儲存、不記錄。外掛不顯示、不儲存、不記錄標題、任務、工作階段或終端機文字。`busy.state` 仍只回傳數字和寵物。不連網，也不控制 Agent。

## 開發

```sh
orca plugin validate .          # 檢查 manifest
orca plugin test .              # 單元與 worker 測試
orca plugin check .             # Orca 對面板與編輯器的檢查（這裡沒有）
node tools/make-sprite.mjs      # 重新產生 assets/cat-sheet.png
node tools/make-orca-sprite.mjs # 重新產生 assets/orca-sheet.png
orca plugin dev request . busy.state # 查數字（需先以開發外掛載入）
```

## 驗證

大多是模擬測試。4d99ed7 做過短時間的實機測試，數字、更新時間、動畫與狀態列都正常；哪些驗證過、哪些沒有，見 [docs/live-test.md](docs/live-test.md) 第 4 節。

- 五隻寵物：在最大的數字（9999+，每種語言、每個位置）時，狀態列文字最多 59 個 UTF-16 單位，上限是 64。2 到 5 隻寵物的軌道在 Edge 中的像素寬度沒有量測；上面的寬度量測只針對 12 格的軌道。
- 寬度：在無介面的 Edge 以 11 像素量測，使用 Orca 自己的介面字型設定（`"Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`），Geist 檔案是 Orca 內附的那一個。🐋 和 🦕 都是 15.1094 像素，在 1 到 5 隻寵物的每一種軌道、每個位置都一樣寬。海浪字元 `∿`（U+223F SINE WAVE）不在 Geist 裡；在量測的這台 Windows 電腦上，它由備用字型 Cambria 繪製，寬 7.5625 像素，與單獨用 Cambria 時相同；`~` 寬 5.7656 像素。1 到 5 隻寵物的軌道用 `∿` 時寬 98.2344、120.9063、136.0000、151.1094 和 188.8750 像素（用 `~` 時為 78.3906、99.2500、114.3594、129.4531 和 161.8125 像素），每個位置都一樣。量測在暫存頁面進行，不在專案裡，也不是在 Orca 裡的檢查。其他電腦可能用別的字型繪製 `∿`，寬度可能不同；只要兩隻寵物的表情符號在該字型中寬度相同，兩隻寵物在每個位置就都一樣寬。🐬、🐧 和 🦖 在較早的字型設定下比 🐋 窄，所以沒有放進表中。兩隻寵物都面向左邊。
  - 寵物數目與軌道（`src/busy-logic.test.ts`、`src/worker.test.ts`、`src/pets.test.ts`）：每個界線（0、1、10、11、50、51、100、101、500、501、9999 以上）的寵物數目，數字和文字都檢查；軌道長度（12、14、15、16、20 格）與寵物的平均間隔；繞圈，每種軌道走完一整圈；寵物數目在一圈中間增加與減少時，位置保持不變；海浪字元（U+223F）與 Orca 的文字清理相容；五隻寵物時，狀態列文字在每種語言都在 64 個單位以內；worker 測試（假主機、真實計時）：寵物數目改變與引起改變的數字在同一次狀態列更新中出現，位置在改變前後保持，兩隻寵物走完一整圈不跳動。突變檢查，在暫存副本中每次只改壞一處，是在改用海浪字元之前做的（之後沒有重做）：沒有分級（7 項測試失敗）、界線用 `>=`（4）、寵物疊在同一格（10）、五隻寵物的海浪是 12 而不是 15（3）、不繞圈（7）、寵物數目沒有放進文字（7）、每一級都用一隻寵物的軌道長度（9）、worker 在 12 格的軌道上走（1，整圈的測試）、寵物數目改變時位置歸零（1，位置的測試）。每一處至少讓一項測試失敗。
  - `src/pets.test.ts`（16 項）涵蓋這一版的範圍：manifest 裡沒有面板；按一下狀態列項目會執行唯一的命令；預設是小虎鯨；睡覺、以各種速度移動、讀取中、無法讀取、等待回應和暫停期間，按了都會換；連續快按仍保持 250 毫秒的間隔；按了不會改變數字和色調，也不會讀取資料；重新啟動後回到小虎鯨；逾時的舊呼叫不會把原來的寵物帶回來。我們另外在暫存副本裡，用十四種方式故意改壞程式（manifest、預設值、按下的行為，以及送出的方式），每一種都至少讓其中一項測試失敗（在兩隻寵物的改動之前；之後沒有重做）。
  - `src/worker.test.ts` 和 `src/busy-logic.test.ts` 涵蓋狀態列的更新：移動速度；每次都送出最新內容；呼叫間隔；同時只有一個呼叫在等回應；Orca 一直不回應、一直拒絕或一直太晚回應；`retryAfterMs` 為 1 毫秒、5 秒和 10 分鐘；等待回應和暫停期間數字改變；讀取中、睡覺、無法讀取和資料過期時，寵物不動也不送出更新；以及在各個階段停用外掛。
  - 另有 15 項測試涵蓋執行途中把電腦時鐘調慢或調快一小時：呼叫間隔、暫停、重新讀取和移動速度都不受影響。狀態列可能會顯示幾秒「無法讀取」，下一次讀取後就會恢復。
  - 尚未在 Orca 裡實際驗證：真正按下去，以及狀態列實際畫出的 🐋。
- 計數與讀取的測試也在這兩個檔案裡，共用一組夾具（`src/test-fixtures.ts`），形狀與 Orca 相同：list id 與原始事件 id 不同的 identity、資料夾列、沒有終端機的 Chat 型 Agent，以及維持 1 秒過期的狀態。F1 到 F5 各自在暫存副本中還原，共七個突變，每一個都至少讓一項測試失敗。第三輪另外新增七個還原（M1、L1、L2、L3 兩種、L4 與讀取間隔），每一個同樣至少讓一項測試失敗；未突變的同一組測試 69 項全部通過。涵蓋：沒有存活終端機的 Chat 型 Agent 也會計入（工作中、等你）；完整讀取時不讀 inactive 工作區；計數；速度門檻 0/1/2/3/5/6；讀取失敗與重試一次；清單截斷；50 列上限（含已完成的列）；排除遠端；每個工作區依自己的列計數；事件連續湧入時仍在上限時間內更新；端到端，從閒置到工作中、等你、完成，在已快取的工作區與先前閒置的工作區中都在 2 秒內更新；事件只讀取它指名的工作區；資料夾事件；發布後重新設定定時重讀；沒有事件時定時重讀仍會修正；工作區移除事件；超過期限的讀數由看門狗改為「無法讀取」；讀取期間的請求不會遺失；永不回應的主機呼叫會放棄、逾時後的退避不發出新呼叫、未回應呼叫的上限；讀取中不顯示為錯誤；呼叫量上限（閒置與忙碌）；以及 worker 沒有清除計時器時會以訊息失敗。
- 狀態列每分鐘的呼叫次數，使用模擬的 Orca 和真實的計時器。先等 3 秒，再量測 40 秒（散步、小跑、衝刺）或 240 秒（失敗的情況）。這是在暫存副本裡量的，程式不在儲存庫中。括號內是上限：

| 狀態 | 每分鐘呼叫次數 |
|---|---|
| 散步（1 個工作中） | 58.5（60） |
| 小跑（3 個工作中） | 118.5（120） |
| 衝刺（6 個工作中） | 229.4（240） |
| Orca 一直不回應（6 個工作中） | 2.5（4 分鐘的平均）。穩定後每次等 4 秒逾時，再暫停 30 秒，約每分鐘 2 次。結束時有 11 個呼叫始終沒有回應 |
| Orca 一直拒絕（1 個工作中） | 2.7（4 分鐘的平均） |
| Orca 每次都晚 5 秒才回應（6 個工作中） | 2.5（4 分鐘的平均） |

  次數略低於上限，是因為這台電腦的計時器有些誤差。沒有得到回應的呼叫，外掛已經放棄，不會再等。
- 呼叫 Orca 的次數（77 個本機工作區，以真實計時器量測 65 秒，含 `workspace.list` 與 `agents.list`）：

| 情況 | bae5487（之前） | 這一版 |
|---|---|---|
| 閒置，沒有存活的 Agent | 約每分鐘 936 次 | 約每分鐘 2 次（每 30 秒一次清單） |
| 77 個中 5 個工作區各有一個工作中的 Agent | 約每分鐘 936 次 | 約每分鐘 72 次（每 5 秒一次清單加最多 5 次讀取） |
| 77 個中 1 個工作中，每 300 毫秒一個事件 | 未量測 | 約每分鐘 120 次（65 秒內 65 次清單與 65 次讀取，最多每秒一次讀取）；若讀取間隔設為 0，則為每分鐘 416 次 |

  這一版的閒置時間窗內有 3 次呼叫（包含第一次讀取），忙碌時間窗內有 13 次清單與 65 次讀取（共 78 次，每分鐘 72 次）。表中的每分鐘數字是穩定狀態。事件湧入時，會額外多一次清單與一次該工作區的讀取。逾時的呼叫在退避期間不會增加呼叫。
- 唯讀比對 Orca 自己的 Agent 狀態（`tools/compare-with-orca.mjs`，見 `docs/compare-with-orca.md`）：這一版實機 3 次與合成夾具都一致；先前版本實機 5 次全部一致。只輸出數字。它檢查的是計數，不是外掛的主機呼叫。
