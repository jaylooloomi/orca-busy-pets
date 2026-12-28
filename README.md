# Busy Pets

A pet that runs faster as more of your agents work. An Orca plugin: a cat or a little orca in a sidebar panel, plus a
status bar item with the same numbers.

> **Status: first version, under test.** An earlier commit (4d99ed7) passed a short live test in Orca 1.4.322; later commits have not run live. Not published.
> Verified only on Windows, and only in simulation so far (see [Verification](#verification)).

| Sleeping, 0 working | Sprinting, 7 working, 3 waiting |
|---|---|
| ![Sleeping cat, light, wide](screenshots/panel-sleep-light-900.png) | ![Sprinting cat with the waiting mark, light, narrow](screenshots/panel-sprint-light-320.png) |

| Walking, dark, narrow | Error, light, narrow |
|---|---|
| ![Walking cat, dark, narrow](screenshots/panel-walk-dark-320.png) | ![Unable to read, light, narrow](screenshots/panel-error-light-320.png) |

| Little orca, dashing, light, narrow | Little orca, swimming, dark, narrow |
|---|---|
| ![Dashing orca with the waiting mark, light, narrow](screenshots/panel-orca-sprint-light-320.png) | ![Swimming orca, dark, narrow](screenshots/panel-orca-walk-dark-320.png) |

## What it shows

- How many agents are **working** on this computer, across all local workspaces.
- How many agents are **waiting for you** (blocked, or waiting for input). Both numbers always show; "0 waiting" is neutral, anything above 0 is highlighted.
- The cat's speed follows the working count:

| Working agents | Cat |
|---|---|
| 0 | sleeps (curled up, a small "z") |
| 1–2 | walks |
| 3–5 | trots |
| 6 or more | sprints (a stretched gallop with speed lines) |

### Choose a pet

The panel has a choice between **Cat** (the default) and **Little orca**. It works with the mouse or the keyboard (Tab, then the
arrow keys). A change shows at once in the panel, in any other open copy of it, and in the status bar.

| Working agents | Cat | Little orca | Speed |
|---|---|---|---|
| 0 | Sleeping | Sleeping | still |
| 1–2 | Walking | Swimming | the same for both |
| 3–5 | Trotting | Swimming fast | the same for both |
| 6 or more | Sprinting | Dashing | the same for both |

The orca swims in sea water. In the status bar it is 🐋, on the same track as the cat's 🐈, with the same steps. Both
emoji face left on Windows, so both move right to left. Counts, reads and speeds do not depend on the pet.

**What is remembered.** The panel keeps the choice in its own `localStorage`. Orca documents that this lasts, per plugin, and needs no
permission. The worker keeps it only in memory, and cannot read the panel's storage:

| After | Panel | Status bar |
|---|---|---|
| The panel is closed and opened again | remembered | remembered |
| The plugin's worker restarts, panel open | remembered | the cat for a moment, until the panel sends the choice again |
| The plugin's worker restarts, panel closed | remembered when it opens | **the cat until the panel is opened once** |
| Orca restarts | remembered when it opens | **the cat until the panel is opened once** |
| The plugin is uninstalled | forgotten (Orca clears its storage) | the cat |

A development copy and an installed copy have separate storage. If Orca is killed within seconds of a change, that change can be lost.
In a browser client, or with isolated frames turned off, there is no `localStorage`: the choice then lasts only as long as the panel or the worker.
The `storage:own` permission would close the gap in the status bar: the worker could read the choice when it starts, with the panel closed. This version does not ask for it.

When something waits for you, the cat keeps its speed and shows a "!" above its head, on the side it faces.
If the plugin cannot read agent status, it shows **unable to read**. It never shows 0.

The status bar item shows the same numbers, with a second cat on a track of six cells, for example
`🐈····· 2 working · 0 waiting`. The cat faces left, so it walks from right to left and wraps around. It keeps its
place when the speed or the counts change. Its speed follows the working count, and it never steps more than
four times a second:

| Working agents | Status bar cat |
|---|---|
| 0 | still (no timer at all) |
| 1–2 | one step a second |
| 3–5 | one step every 500 ms |
| 6 or more | one step every 250 ms (the ceiling) |

While someone waits, the status bar keeps its warning tone. If nothing is working, the cat is still. Loading and
"unable to read" show their usual text, with no cat, and stop it. A reading older than 60 s stops the cat too.
The tooltip still names the plugin; the text does not.

If the count is a minimum (one workspace returned the full 50 rows that `agents.list` allows), it shows as "50+".

It measures how busy your agents are, not how far along they are.

Not in this version: more pets, percentages, sounds, notifications, clicking to jump to an agent,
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
- **Status bar language.** The worker cannot read Orca's language setting. After a restart, the status bar
  follows the computer's system language until the panel opens and reports Orca's language; then the panel's
  language wins until the next restart. So if Orca's language differs from the system's, the status bar can
  show the wrong language until the panel is opened once after a restart. Loading shows "Busy Pets: loading…",
  which is neutral, not an error.
- **The status bar cat has no legs.** Orca's `statusBar.update` takes only text, a built-in icon name, a tone, a
  tooltip and visibility. It cannot take a custom sprite or SVG, so the status bar cat is an emoji in text and its
  legs do not move (nor does the orca's tail). The panel's pets keep their animation. The manifest's `bot` icon was removed so the cat takes
  its place: an update cannot remove an icon the manifest declares.
- **Reduced motion does not stop the status bar cat.** The worker cannot read the system's reduced-motion setting,
  so the status bar cat moves even when "Reduce motion" is on, and so does the orca. The panel's pets still respect it.
- **One status bar frame at a time.** A frame waits for the answer to the previous one. If the host never answers,
  the status bar cat stays where it is until it does, while the counts keep updating. After a failed or rate-limited
  frame, the cat pauses: for `retryAfterMs` when the host gives it, otherwise 2 s, doubling up to 30 s.
- **A worker that stops.** If the worker stops (Orca stops the plugin, or the worker crashes), nothing
  updates the panel or the status bar. The status bar keeps its last text. An open panel shows "unable to
  read" once its own check sees a reading older than 60 s. We have not verified what Orca does to the
  status bar text when a plugin stops.
- **Remote and folder-less agents.** Agents on other hosts are not counted. Agents in a workspace that
  Orca does not list are not counted either. A workspace with no host counts as local, as Orca does: a
  folder with no host is local in Orca's own code, and bot-home folders are the usual case. The rare known
  limit is a remote folder whose host Orca does not record: `workspace.list` reports it as `null`, so it
  is counted as local.
- **The panel can stay blank.** The panel runs in Orca's isolated plugin frame. That is on by default
  (Orca's `experimentalPluginIsolatedFrames` setting, or `ORCA_PLUGIN_ISOLATED_FRAMES=1`). If someone has
  turned it off (`experimentalPluginIsolatedFrames` set to false, or `ORCA_PLUGIN_ISOLATED_FRAMES=0`),
  the panel's content security policy blocks it and the panel can stay blank. Nothing in the plugin can
  change this.

## How much it asks Orca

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

The plugin reads only each agent's `state`. It does not show, store or log titles, tasks, sessions
or terminal text. It makes no network requests and controls no agent.

## Development

Needs Node 20 or newer, and Microsoft Edge for the browser checks. Nothing is installed from npm.

```sh
orca plugin validate .               # manifest
orca plugin test .                   # unit and worker tests (node:test)
orca plugin check .                  # Orca's own check (the panel is HTML, so it is not rendered here)
node tools/make-sprite.mjs           # regenerate assets/cat-sheet.png (--preview also writes a 6x copy)
node tools/make-orca-sprite.mjs      # the same for assets/orca-sheet.png
node test/panel-checks.mjs           # browser checks of the panel (needs Microsoft Edge)
node test/panel-checks.mjs --shots   # the same, plus screenshots into screenshots/
```

Layout:

- `src/busy-logic.js`: counting, caps, the read with one retry, speed rules and text, shared by the worker and the tests.
- `src/pets.js`: the pets, one table entry each: name, sheet, head position, stage, emoji, direction and words. A new pet is a new entry, a sheet, and a stage in `panel/index.html` if it needs its own.
- `src/worker.ts`: reads local agents, publishes counts to the panel and the status bar.
- `panel/`: the sidebar panel (HTML, CSS and a small script).
- `assets/cat-sheet.png`, `assets/orca-sheet.png`: the sprite sheets. Origin and licence: [docs/assets.md](docs/assets.md).
- `docs/plan.md`: the approved scope (Traditional Chinese). `docs/section8-findings.md`: what the
  source says about the open questions. `docs/live-test.md`: steps for the live checks.

## Verification

Mostly simulated. A short live test of 4d99ed7 passed for counts, update time, motion and the status bar; see [docs/live-test.md](docs/live-test.md), section 4, for what was and was not checked.

- The choice of pet: 12 tests in `src/pets.test.ts` (109 with the 97 below, which pass unchanged) and 73 browser checks. They cover the
  default, an unknown id, a restarted worker, both languages, the same speeds for both pets, the "!" over the orca's head,
  reduced motion, keyboard and screen-reader names, two open copies, a late cat frame, no read made by a choice, contrast, and fit
  at 320 px in both themes. 22 mutants of this feature
  (8 in the worker and the table, 14 in the panel), each in a scratch copy, fail at least one of these. Not run in Orca itself: how `localStorage`
  lasts there comes from Orca's documentation and source, and the installed 1.4.322 build contains the same per-plugin storage area.
- `orca plugin test`, before the orca: 97 tests. 74 are the earlier ones; 23 cover the status bar cat: the text in both languages at
  every track position and within 64 characters even with large capped counts; the step rates (1000, 500 and 250 ms)
  measured with real timers; no timer and no status bar call while asleep, loading, unable to read, or stale; a frame
  that changes no count, `updatedAt` or read; one frame in flight (later frames are skipped); a late frame that does not
  overwrite newer counts or an error; a failed frame and a rate-limited one pausing and recovering; the position kept
  across speed and count changes; a frame carrying only `id` and `text`; and deactivate stopping the cat.
  Ten mutants of the cat code (skipped frames off, no re-send after a late frame, sleep moving, stale ignored,
  `retryAfterMs` ignored, sprint at 500 ms, a tooltip in frames, deactivate keeping frames, position reset, no pause
  after a failure) each fail at least one of these tests. The 74 earlier tests all pass unchanged, apart from the
  ok-state status bar texts this feature changes. (An earlier version of this section said 69; that count was out of date.) Built on one shared fixture (`src/test-fixtures.ts`) with Orca's real shapes:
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
  the in-flight bound; loading not shown as an error; the locale sent by the panel; the call bound (idle
  and active); and a worker that leaves a timer running failing with a message.
- Status bar cat, mock host, 20 s per state (`orca plugin test` in a scratch copy, not in the repo). Steady-state ceiling in brackets:

| State | Cat frames per minute | Full updates per minute |
|---|---|---|
| Sleeping (0 working) | 0 (no timer) | 3 in a 20 s window, from the first reading and the 30 s idle re-read |
| Walking (1 working) | 57 (60) | 12 (the 5 s re-read while active) |
| Trotting (3 working) | 117 (120) | 12 |
| Sprinting (6 working) | 228 (240) | 12 |

  The frame rate is a little under the ceiling on this machine because of timer drift. Full updates are the existing
  counts, not the cat.
- `node test/panel-checks.mjs`: 190 browser checks, 117 of them from before the orca. Speeds, waiting (including "0 waiting"), error,
  a reading two minutes old shown as "unable to read", hidden panel stops animation, reduced motion,
  no frame skipped across a speed change, the "!" mirrored when the cat faces left, Traditional
  Chinese, light and dark, 320 px and 900 px, no horizontal overflow.
- Cat frames (the status bar): a `statusBar.update` with only `id` and `text`, at most 4 a second: 1 a second while
  walking, 2 while trotting, 4 while sprinting, and none while still. Frames make no agent or workspace calls, and
  change neither the counts nor `updatedAt`.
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

## Traditional Chinese

Those same screenshots, in Traditional Chinese:

| 小跑，淺色，寬 | 等你，深色，窄 |
|---|---|
| ![小跑，淺色，寬](screenshots/panel-zh-trot-light-900.png) | ![等你，深色，窄](screenshots/panel-zh-waiting-dark-320.png) |

---

# 忙碌小寵物（Busy Pets）

Agent 越忙，小貓跑越快。這是 Orca 的外掛：側邊面板裡有一隻小貓或小虎鯨，狀態列則顯示同樣的數字。

> **狀態：第一版，測試中。** 較早的提交 4d99ed7 已在 Orca 1.4.322 通過短時間實機測試，之後的提交尚未實機執行。尚未發佈。目前只在 Windows 上驗證（見〈驗證〉）。

## 顯示什麼

- 這台電腦上所有本機工作區中，**工作中**的 Agent 數量。
- **等你**的 Agent 數量（被擋住，或在等你回覆）。兩個數字都會顯示；「0 個等你」是中性色，大於 0 時會醒目標示。
- 小貓的速度跟著工作中的數量：

| 工作中的 Agent | 小貓 |
|---|---|
| 0 | 睡覺（捲成一團，旁邊一個小「z」） |
| 1～2 | 散步 |
| 3～5 | 小跑 |
| 6 以上 | 衝刺（拉長的奔跑姿勢，帶速度線） |

### 選擇寵物

面板上可以選**小貓**（預設）或**小虎鯨**，滑鼠和鍵盤都能操作（Tab 移到選項，再按方向鍵）。選了之後，面板、其他開著的同一面板，以及狀態列都會立刻更換。

| 工作中的 Agent | 小貓 | 小虎鯨 | 速度 |
|---|---|---|---|
| 0 | 睡覺 | 睡覺 | 不動 |
| 1～2 | 散步 | 慢游 | 兩者相同 |
| 3～5 | 小跑 | 快游 | 兩者相同 |
| 6 以上 | 衝刺 | 衝刺 | 兩者相同 |

小虎鯨在海水裡游。在狀態列是 🐋，軌道和步伐都與小貓的 🐈 相同。這兩個 emoji 在 Windows 上都面向左邊，所以都從右往左移動。數字、讀取與速度都和選哪隻寵物無關。

| 小虎鯨，快游，淺色，窄 | 小虎鯨，等你，深色，窄 |
|---|---|
| ![小虎鯨快游，淺色，窄](screenshots/panel-orca-zh-trot-light-320.png) | ![小虎鯨等你，深色，窄](screenshots/panel-orca-zh-waiting-dark-320.png) |

**會記住什麼。** 面板把選擇存在自己的 `localStorage`。依 Orca 的文件，每個外掛各有一份，會長期保留，而且不需要權限。worker 只把選擇放在記憶體，也讀不到面板的儲存區：

| 情況 | 面板 | 狀態列 |
|---|---|---|
| 關閉面板再打開 | 記得 | 記得 |
| 外掛的 worker 重新啟動，面板開著 | 記得 | 短暫顯示小貓，面板會立刻再送一次選擇 |
| 外掛的 worker 重新啟動，面板關著 | 打開時記得 | **顯示小貓，直到面板打開一次** |
| Orca 重新啟動 | 打開時記得 | **顯示小貓，直到面板打開一次** |
| 解除安裝外掛 | 忘記（Orca 會清除它的儲存區） | 小貓 |

開發用的副本和安裝的副本各有自己的儲存區。如果剛選完幾秒內 Orca 被強制結束，那次選擇可能遺失。在瀏覽器用戶端，或關掉隔離框架時，沒有 `localStorage`，選擇只在面板或 worker 存活期間有效。`storage:own` 權限可以補上狀態列的缺口：worker 啟動時就能讀到選擇，不必打開面板。這一版沒有要求這個權限。

有 Agent 在等你時，小貓維持原本的速度，頭上（面向的那一側）會出現「！」。讀不到資料時顯示「無法讀取」，不會顯示 0。

狀態列也顯示同樣的數字，並附上第二隻小貓，走在六格的軌道上，例如 `🐈····· 2 個工作中・0 個等你`。小貓面向左邊，所以從右往左走，走到尾端會繞回來。速度改變或數字改變時，它會維持原來的位置。速度跟著工作中的數量，每秒最多走四步：

| 工作中的 Agent | 狀態列的小貓 |
|---|---|
| 0 | 不動（完全沒有計時器） |
| 1～2 | 每秒一步 |
| 3～5 | 每 500 毫秒一步 |
| 6 以上 | 每 250 毫秒一步（上限） |

有 Agent 在等你時，狀態列維持警示色。沒有工作中的 Agent 時，小貓不動。讀取中與「無法讀取」顯示原本的文字，不帶小貓，也會讓小貓停下。超過 60 秒的讀數也會讓小貓停下。提示（tooltip）仍會寫出外掛名稱，文字裡則沒有。

如果數字是下限（有一個工作區回傳了 `agents.list` 允許的 50 列），會顯示為「50+」。

它表示的是忙碌程度，不是完成百分比。

第一版不包含：更多寵物、完成百分比、音效、通知、點擊跳到 Agent，以及遠端電腦（SSH 或配對的 Orca 伺服器）上的 Agent。

## 限制

以下是 Orca 外掛 API 給外掛的資訊本身的限制，外掛無法單獨修正。

- **重啟後還原的 Agent。** Orca 重啟後，從磁碟還原的 Agent 列可能在 Agent 本身確認前就出現在 `agents.list`。Orca 不會把這類列送給外掛的事件，但 `agents.list` 沒有對應的旗標，也沒有其他欄位可分辨。外掛不用逾時猜測，因為那也會漏掉真正的 Agent。Orca 自己的狀態不計入還原或過期的列（`isAgentStatusFresh`），所以外掛只跳過 Orca 顯示為「inactive」的工作區，那裡 Orca 本身也不顯示工作中或等待中的 Agent。在 Orca 顯示為 active 或 working 的工作區裡，還原列在 Agent 回報前仍可能被計入。重啟後一段時間內，數字可能偏高。
- **關閉的窗格。** Orca 關閉窗格時不送事件，外掛也看不到 Orca 內部的對應訊號。被關閉的 Agent 會一直計入，直到下一次重新讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- **50 列上限。** `agents.list` 每個工作區最多回傳 50 列，而且不說明是否被截斷。Orca 狀態不是 inactive 的工作區若回傳 50 列，會顯示「50+」。已完成的列也會佔用這 50 列，因為 `agents.list` 不能依狀態篩選，所以只回傳已完成的列時也可能出現「50+」。Orca 顯示為 inactive 的工作區不會被讀取，所以不會顯示「50+」。
- **狀態列語言。** 外掛的 worker 讀不到 Orca 的語言設定。重新啟動後，狀態列先跟隨電腦的系統語言，直到面板開啟並回報 Orca 的語言；之後以面板回報的語言為準，直到下次重新啟動。因此若 Orca 的語言與系統語言不同，重新啟動後到面板開啟一次之前，狀態列可能是錯的語言。讀取中顯示 "Busy Pets: loading…"，這是中性色，不是錯誤。
- **狀態列的小貓沒有腳。** Orca 的 `statusBar.update` 只接受文字、內建圖示名稱、色調、提示與是否顯示，不能放自訂的圖片或 SVG，所以狀態列的小貓是文字中的 emoji，腳不會動（小虎鯨的尾巴也一樣）。面板裡的寵物仍有動畫。我們從 manifest 移除了 `bot` 圖示，讓小貓取代它：更新無法移除 manifest 已宣告的圖示。
- **減少動態效果不會讓狀態列的小貓停下。** worker 讀不到系統的「減少動態效果」設定，所以即使開啟「Reduce motion」，狀態列的小貓（和小虎鯨）仍會動。面板裡的寵物仍會遵守這個設定。
- **狀態列一次只有一個畫面更新在途。** 每一步都要等前一步得到回應。若主機一直不回應，狀態列的小貓會停在原位，直到回應為止；數字仍會更新。畫面更新失敗或被限流後，小貓會暫停：主機有給 `retryAfterMs` 時依其等待，否則等 2 秒，每次加倍，最多 30 秒。
- **worker 停止時。** 如果 worker 停止（Orca 停用外掛，或 worker 當機），面板與狀態列都不會再更新。狀態列保留最後的文字；開啟中的面板在自己的檢查看到超過 60 秒的讀數時，才顯示「無法讀取」。我們尚未確認 Orca 在外掛停止時會如何處理狀態列文字。
- **遠端與沒有工作區的 Agent。** 其他主機上的 Agent 不計入。Orca 沒有列出的工作區中的 Agent 也不計入。沒有主機（`null`）的工作區會計為本機，資料夾也一樣，因為 Orca 本身就把沒有 `executionHostId` 的資料夾視為本機（bot 的家目錄就是常見的例子）。罕見的已知限制是：遠端資料夾的主機沒有被 Orca 記錄，`workspace.list` 會把它列為 `null`，因此會被計為本機。
- **面板可能空白。** 面板在 Orca 的隔離外掛框架中執行，預設開啟（Orca 的 `experimentalPluginIsolatedFrames` 設定，或環境變數 `ORCA_PLUGIN_ISOLATED_FRAMES=1`）。若有人關掉它（設為 false，或 `ORCA_PLUGIN_ISOLATED_FRAMES=0`），面板的內容安全政策會擋住它，面板可能空白。外掛本身無法改變這一點。

## 呼叫量

- 每次讀取做一次 `workspace.list`（帶 `includeStatus`），它會給每個工作區 Orca 的狀態。只有狀態不是 inactive 的工作區才會呼叫 `agents.list`，同時最多 4 個。Chat 型 Agent 沒有終端機，所以閘門是狀態，不是終端機數量。
- 變更事件用 `workspace.list` 給該工作區的 id 指名它（git worktree 有 identity 時是 `identity:<key>`），只重新讀取那個工作區。沒有任何列出的工作區擁有的 id，會讓下一次讀取涵蓋所有工作區。事件指名的工作區即使狀態是「inactive」也會讀取，因為 Orca 的狀態可能比 Agent 慢約一秒。事件計入的工作區，在完整重讀之前不會因為之後的事件而被移除。與完整讀取同一批的事件，仍會讀取它指名的工作區。
- 兩次讀取之間至少相隔 1 秒。事件相隔 300 毫秒時，大約每秒讀取一次，而不是每個事件一次。事件仍在約 1.1 秒內顯示，符合 2 秒的規則。
- 有東西被計入時每 5 秒完整重讀一次，沒有時每 30 秒一次。每次新讀數都會重新設定這個計時器，所以較短的間隔會取代已在等待的較長間隔。
- 每個主機呼叫有 4 秒逾時，每次停滯加倍（最多 16 秒），所以比 4 秒慢的主機仍能讀到。Orca 不會取消逾時的呼叫，所以外掛仍把它計為進行中：同時最多 8 個未回應的呼叫。超過 30 秒仍未回應的呼叫不再計入。同時逾時的呼叫算作一次停滯：停滯後 2 秒內不發出新的主機呼叫；之後每再停滯一次加倍，最多 30 秒，收到回應即重設。這段時間內的讀取顯示「無法讀取」。
- 超過 60 秒沒有更新的數字也顯示「無法讀取」。worker 每 5 秒檢查一次，所以讀取迴圈停住時數字不會凍結。
- 狀態列小貓的畫面更新（frame）：只有 `id` 與 `text` 的 `statusBar.update`，每秒最多 4 次：走路時每秒 1 次，小跑時 2 次，衝刺時 4 次，不動時為 0。畫面更新不會讀取 Agent 或工作區，也不改變數字與 `updatedAt`。
- 77 個本機工作區的實測呼叫量見〈驗證〉。

## 權限

| 權限 | 用途 |
|---|---|
| `workspace:read` | 列出本機工作區，才能計算其中的 Agent。 |
| `agent:read` | 讀取每個 Agent 的狀態，並接收狀態變化。 |
| 執行方式：`trusted-worker` | 背景程式負責計算。Orca 會要求你核准。 |

外掛只讀取每個 Agent 的 `state`，不顯示、不儲存、不記錄標題、任務、工作階段或終端機文字。不連網，也不控制 Agent。

## 開發

```sh
orca plugin validate .          # 檢查 manifest
orca plugin test .              # 單元與 worker 測試
orca plugin check .             # Orca 自己的檢查（面板是 HTML，這裡不會渲染）
node tools/make-sprite.mjs      # 重新產生 assets/cat-sheet.png
node tools/make-orca-sprite.mjs # 重新產生 assets/orca-sheet.png
node test/panel-checks.mjs      # 面板的瀏覽器檢查（需要 Microsoft Edge）
```

## 驗證

大多是模擬。4d99ed7 的短時間實機測試已通過數字、更新時間、動畫與狀態列；哪些驗證過、哪些沒有，見 [docs/live-test.md](docs/live-test.md) 第 4 節。

- 選擇寵物：`src/pets.test.ts` 的 12 項測試（連同下面未改動且全部通過的 97 項，共 109 項），以及 73 項瀏覽器檢查。涵蓋預設值、未知的 id、worker 重新啟動、兩種語言、兩隻寵物速度相同、「！」在小虎鯨頭上、減少動態效果、鍵盤與螢幕閱讀器名稱、同時開兩個面板、延遲的小貓畫面、選擇時不多做讀取、對比度，以及深淺色在 320 px 都放得下。針對這項功能的 22 個突變體（worker 與寵物表 8 個、面板 14 個），各自在暫存副本中執行，每一個都至少讓其中一項失敗。尚未在 Orca 裡實際執行：`localStorage` 會保留多久，依據的是 Orca 的文件與原始碼，已安裝的 1.4.322 版也含有同樣的「每個外掛各一份」儲存區。
- `orca plugin test`，加入小虎鯨之前：97 項測試。其中 74 項是原本的；另外 23 項涵蓋狀態列的小貓：兩種語言在每個位置的文字，並且在大量上限計數下仍不超過 64 字元；步進速度（1000、500、250 毫秒，以真實計時器量測）；睡覺、讀取中、無法讀取與過期時沒有計時器、也不發出狀態列呼叫；畫面更新不改變數字、`updatedAt` 或讀取；同時只有一個畫面更新在途（之後的略過）；延遲的畫面更新不會覆蓋較新的數字或錯誤；失敗與被限流的畫面更新會暫停並恢復；速度與數字改變時位置不跳格；畫面更新只帶 `id` 與 `text`；deactivate 會停止小貓。小貓程式碼的十個突變體（關掉略過、延遲後不重送、睡覺時會動、忽略過期、忽略 `retryAfterMs`、衝刺為 500 毫秒、畫面更新帶提示、deactivate 後仍發出畫面更新、位置重設、失敗後不暫停）各自至少讓其中一項測試失敗。先前的 74 項測試全部保留，只有本功能改變的 ok 狀態文字有更新。（舊版說明寫 69 項，那是過時的數字。）共用一組夾具（`src/test-fixtures.ts`），形狀與 Orca 相同：list id 與原始事件 id 不同的 identity、資料夾列、沒有終端機的 Chat 型 Agent，以及維持 1 秒過期的狀態。F1 到 F5 各自在暫存副本中還原，共七個突變，每一個都至少讓一項測試失敗。第三輪另外新增七個還原（M1、L1、L2、L3 兩種、L4 與讀取間隔），每一個同樣至少讓一項測試失敗；未突變的同一組測試 69 項全部通過。涵蓋：沒有存活終端機的 Chat 型 Agent 也會計入（工作中、等你）；完整讀取時不讀 inactive 工作區；計數；速度門檻 0/1/2/3/5/6；讀取失敗與重試一次；清單截斷；50 列上限（含已完成的列）；排除遠端；每個工作區依自己的列計數；事件連續湧入時仍在上限時間內更新；端到端，從閒置到工作中、等你、完成，在已快取的工作區與先前閒置的工作區中都在 2 秒內更新；事件只讀取它指名的工作區；資料夾事件；發布後重新設定定時重讀；沒有事件時定時重讀仍會修正；工作區移除事件；超過期限的讀數由看門狗改為「無法讀取」；讀取期間的請求不會遺失；永不回應的主機呼叫會放棄、逾時後的退避不發出新呼叫、未回應呼叫的上限；載入中不顯示為錯誤；面板傳來的語言；呼叫量上限（閒置與忙碌）；以及 worker 沒有清除計時器時會以訊息失敗。
- 狀態列小貓，模擬主機，每種狀態 20 秒（在暫存副本中以 `orca plugin test` 量測，不在儲存庫中）。括號內為穩定狀態的上限：

| 狀態 | 每分鐘小貓畫面更新 | 每分鐘完整更新 |
|---|---|---|
| 睡覺（0 個工作中） | 0（沒有計時器） | 20 秒內 3 次，來自第一次讀取與閒置時每 30 秒的重讀 |
| 散步（1 個工作中） | 57（60） | 12（工作中時每 5 秒重讀） |
| 小跑（3 個工作中） | 117（120） | 12 |
| 衝刺（6 個工作中） | 228（240） | 12 |

  這台電腦上畫面更新略低於上限，原因是計時器的誤差。完整更新是原本的數字更新，不是小貓造成的。
- `node test/panel-checks.mjs`：190 項瀏覽器檢查，其中 117 項是加入小虎鯨之前的（速度、等你（含「0 個等你」）、錯誤、兩分鐘前的讀數顯示「無法讀取」、面板隱藏、減少動態效果、速度改變不跳格、往左走時「！」跟著鏡像、繁體中文、深色與淺色、320 px 與 900 px、無水平捲動）。
- 呼叫 Orca 的次數（77 個本機工作區，以真實計時器量測 65 秒，含 `workspace.list` 與 `agents.list`）：

| 情況 | bae5487（之前） | 這一版 |
|---|---|---|
| 閒置，沒有存活的 Agent | 約每分鐘 936 次 | 約每分鐘 2 次（每 30 秒一次清單） |
| 77 個中 5 個工作區各有一個工作中的 Agent | 約每分鐘 936 次 | 約每分鐘 72 次（每 5 秒一次清單加最多 5 次讀取） |
| 77 個中 1 個工作中，每 300 毫秒一個事件 | 未量測 | 約每分鐘 120 次（65 秒內 65 次清單與 65 次讀取，最多每秒一次讀取）；若讀取間隔設為 0，則為每分鐘 416 次 |

  這一版的閒置時間窗內有 3 次呼叫（包含第一次讀取），忙碌時間窗內有 13 次清單與 65 次讀取（共 78 次，每分鐘 72 次）。表中的每分鐘數字是穩定狀態。事件湧入時，會額外多一次清單與一次該工作區的讀取。逾時的呼叫在退避期間不會增加呼叫。
- 唯讀比對 Orca 自己的 Agent 狀態（`tools/compare-with-orca.mjs`，見 `docs/compare-with-orca.md`）：這一版實機 3 次與合成夾具都一致；先前版本實機 5 次全部一致。只輸出數字。它檢查的是計數，不是外掛的主機呼叫。
