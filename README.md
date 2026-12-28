# Busy Pets

A little orca (or a cat) in Orca's status bar that moves faster as more of your agents work, next to the numbers. An Orca
plugin. It has no sidebar tab or panel: the status bar item is all of it.

> **Status: first version, under test.** An earlier commit (4d99ed7), which still had a panel, passed a short live test in Orca 1.4.322; later commits have not run live. Not published.
> Verified only on Windows, and only in simulation so far (see [Verification](#verification)).

## What it shows

`🐋····· 2 working · 0 waiting`

- How many agents are **working** on this computer, across all local workspaces.
- How many agents are **waiting for you** (blocked, or waiting for input). Both numbers always show. Above 0, the item takes Orca's warning tone.
- The pet, on a track of six cells. It faces left, so it moves from right to left and wraps around. It keeps its place
  when the speed or the counts change. Its speed follows the working count:

| Working agents | The pet |
|---|---|
| 0 | still (no timer at all) |
| 1–2 | one step a second |
| 3–5 | one step every 500 ms |
| 6 or more | one step every 250 ms (the ceiling) |

Loading and "unable to read" show text with no pet. If the plugin cannot read agent status, it shows
**unable to read**, never 0. The same goes for a reading older than 60 s. The tooltip names the plugin; the text does not.

### Switch pet

Press the status bar item: 🐋 becomes 🐈 at once, and the next press brings 🐋 back. The command palette has the same
command, "Busy Pets: switch pet". The place on the track, the speed and the numbers stay, and a press reads nothing from
Orca. A press while the item shows no pet (loading, or unable to read) counts too: the other pet shows with the next good reading.

**The choice is not stored.** It is kept in memory only, so after Orca or the plugin restarts it is the orca again.

If the count is a minimum (one workspace returned the full 50 rows that `agents.list` allows), it shows as "50+".

It measures how busy your agents are, not how far along they are.

Not in this version: a panel, more pets, a stored choice of pet, percentages, sounds, notifications, clicking to jump to an agent,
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
- **Language.** The text follows the computer's system language: Traditional or other Chinese gives Traditional Chinese,
  everything else English. The plugin cannot read Orca's own language setting, so if the two differ, the status bar
  follows the system. The tooltip and the command's title are in both languages.
- **The pet has no moving parts.** Orca's `statusBar.update` takes only text, a built-in icon name, a tone, a
  tooltip and visibility. It cannot take a custom sprite or SVG, so the pet is an emoji in text: it changes place, but its
  tail or legs do not move. How it looks depends on the system font. The manifest declares no icon, so that the pet takes its place.
- **Reduced motion does not stop the pet.** The worker cannot read the system's reduced-motion setting,
  so the pet moves even when "Reduce motion" is on.
- **One status bar frame at a time.** A frame waits for the answer to the previous one. If the host never answers,
  the pet stays where it is until it does, while the counts keep updating. After a failed or rate-limited
  frame, the pet pauses: for `retryAfterMs` when the host gives it, otherwise 2 s, doubling up to 30 s.
- **A worker that stops.** If the worker stops (Orca stops the plugin, or the worker crashes), nothing
  updates the status bar, and a press cannot switch the pet. We have not verified what Orca does to the
  status bar text when a plugin stops.
- **Remote and folder-less agents.** Agents on other hosts are not counted. Agents in a workspace that
  Orca does not list are not counted either. A workspace with no host counts as local, as Orca does: a
  folder with no host is local in Orca's own code, and bot-home folders are the usual case. The rare known
  limit is a remote folder whose host Orca does not record: `workspace.list` reports it as `null`, so it
  is counted as local.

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
- `src/worker.ts`: reads local agents, keeps the status bar item up to date and switches the pet. Orca runs it for as long as the
  plugin is enabled, because the manifest has `main` and a status bar item.
- `assets/`, and the generators in `tools/`: pixel art of both pets from the version with a panel. Nothing shows it now: [docs/assets.md](docs/assets.md).
- `docs/plan.md`: the approved scope (Traditional Chinese). `docs/section8-findings.md`: what the
  source says about the open questions. `docs/live-test.md`: steps for the live checks.

## Verification

Mostly simulated. A short live test of 4d99ed7 passed for counts, update time, motion and the status bar; see [docs/live-test.md](docs/live-test.md), section 4, for what was and was not checked.

- This version: 105 tests pass (`orca plugin test .`). 11 of them, in `src/pets.test.ts`, cover the scope of this version: no panel in the
  manifest; an item whose press runs the one command; the orca by default; a press both ways while asleep, during a run at
  each speed, while loading and while unreadable; counts, tone and tooltip unchanged and nothing read by a press; the orca again
  after a restart; and a late frame of the old pet not bringing it back. Ten mutants, each in a scratch copy, fail at least one of the 11.
  Not run in Orca itself: a real press, and how the real status bar draws 🐋.
- The three tests that only concerned the panel were removed with it. The entries below are from before this version; the counting, the
  reads and the step rates they describe have not changed since.
- `orca plugin test`, before the orca and with a panel: 97 tests. 74 are the earlier ones; 23 cover the status bar cat: the text in both languages at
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
- Frames of the pet: a `statusBar.update` with only `id` and `text`, at most 4 a second. Frames make no agent or
  workspace calls, and change neither the counts nor `updatedAt`.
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

Agent 越忙，小虎鯨（或小貓）動得越快。這是 Orca 的外掛，寵物和數字都在狀態列。它沒有側邊分頁或面板，狀態列項目就是全部。

> **狀態：第一版，測試中。** 較早的提交 4d99ed7（當時還有面板）已在 Orca 1.4.322 通過短時間實機測試，之後的提交尚未實機執行。尚未發佈。目前只在 Windows 上驗證（見〈驗證〉）。

## 顯示什麼

`🐋····· 2 個工作中・0 個等你`

- 這台電腦上所有本機工作區中，**工作中**的 Agent 數量。
- **等你**的 Agent 數量（被擋住，或在等你回覆）。兩個數字都會顯示；大於 0 時，狀態列項目會變成 Orca 的警示色。
- 寵物走在六格的軌道上。牠面向左邊，所以從右往左移動，走到尾端會繞回來。速度或數字改變時，牠會維持原來的位置。速度跟著工作中的數量：

| 工作中的 Agent | 寵物 |
|---|---|
| 0 | 不動（完全沒有計時器） |
| 1～2 | 每秒一步 |
| 3～5 | 每 500 毫秒一步 |
| 6 以上 | 每 250 毫秒一步（上限） |

讀取中與「無法讀取」只顯示文字，不帶寵物。讀不到資料時顯示「無法讀取」，不會顯示 0；超過 60 秒的讀數也一樣。提示（tooltip）會寫出外掛名稱，文字裡則沒有。

### 換動物

按一下狀態列項目，🐋 會立刻換成 🐈，再按一次換回 🐋。命令面板裡也有同一個命令「忙碌小寵物：換動物」。軌道上的位置、速度和數字都不變，按的時候也不會向 Orca 讀取任何資料。畫面上沒有寵物時（讀取中或無法讀取）按也算數，下一次讀取成功時就會顯示另一隻。

**選擇不會儲存。** 它只放在記憶體，所以 Orca 或外掛重新啟動後，會回到小虎鯨。

如果數字是下限（有一個工作區回傳了 `agents.list` 允許的 50 列），會顯示為「50+」。

它表示的是忙碌程度，不是完成百分比。

這一版不包含：面板、更多寵物、記住選擇的寵物、完成百分比、音效、通知、點擊跳到 Agent，以及遠端電腦（SSH 或配對的 Orca 伺服器）上的 Agent。

## 限制

以下是 Orca 外掛 API 給外掛的資訊本身的限制，外掛無法單獨修正。

- **重啟後還原的 Agent。** Orca 重啟後，從磁碟還原的 Agent 列可能在 Agent 本身確認前就出現在 `agents.list`。Orca 不會把這類列送給外掛的事件，但 `agents.list` 沒有對應的旗標，也沒有其他欄位可分辨。外掛不用逾時猜測，因為那也會漏掉真正的 Agent。Orca 自己的狀態不計入還原或過期的列（`isAgentStatusFresh`），所以外掛只跳過 Orca 顯示為「inactive」的工作區，那裡 Orca 本身也不顯示工作中或等待中的 Agent。在 Orca 顯示為 active 或 working 的工作區裡，還原列在 Agent 回報前仍可能被計入。重啟後一段時間內，數字可能偏高。
- **關閉的窗格。** Orca 關閉窗格時不送事件，外掛也看不到 Orca 內部的對應訊號。被關閉的 Agent 會一直計入，直到下一次重新讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- **50 列上限。** `agents.list` 每個工作區最多回傳 50 列，而且不說明是否被截斷。Orca 狀態不是 inactive 的工作區若回傳 50 列，會顯示「50+」。已完成的列也會佔用這 50 列，因為 `agents.list` 不能依狀態篩選，所以只回傳已完成的列時也可能出現「50+」。Orca 顯示為 inactive 的工作區不會被讀取，所以不會顯示「50+」。
- **語言。** 文字跟隨電腦的系統語言：中文系統顯示繁體中文，其他顯示英文。外掛讀不到 Orca 自己的語言設定，所以兩者不同時，以系統語言為準。提示和命令名稱則是兩種語言並列。
- **寵物的身體不會動。** Orca 的 `statusBar.update` 只接受文字、內建圖示名稱、色調、提示與是否顯示，不能放自訂的圖片或 SVG，所以寵物是文字中的 emoji：位置會變，但尾巴或腳不會動。長相由系統字型決定。manifest 沒有宣告圖示，讓寵物取代它的位置。
- **減少動態效果不會讓寵物停下。** worker 讀不到系統的「減少動態效果」設定，所以即使開啟，寵物仍會動。
- **狀態列一次只有一個畫面更新在途。** 每一步都要等前一步得到回應。若主機一直不回應，寵物會停在原位，直到回應為止；數字仍會更新。畫面更新失敗或被限流後，寵物會暫停：主機有給 `retryAfterMs` 時依其等待，否則等 2 秒，每次加倍，最多 30 秒。
- **worker 停止時。** 如果 worker 停止（Orca 停用外掛，或 worker 當機），狀態列不會再更新，按了也不能換動物。我們尚未確認 Orca 在外掛停止時會如何處理狀態列文字。
- **遠端與沒有工作區的 Agent。** 其他主機上的 Agent 不計入。Orca 沒有列出的工作區中的 Agent 也不計入。沒有主機（`null`）的工作區會計為本機，資料夾也一樣，因為 Orca 本身就把沒有 `executionHostId` 的資料夾視為本機（bot 的家目錄就是常見的例子）。罕見的已知限制是：遠端資料夾的主機沒有被 Orca 記錄，`workspace.list` 會把它列為 `null`，因此會被計為本機。

## 呼叫量

- 每次讀取做一次 `workspace.list`（帶 `includeStatus`），它會給每個工作區 Orca 的狀態。只有狀態不是 inactive 的工作區才會呼叫 `agents.list`，同時最多 4 個。Chat 型 Agent 沒有終端機，所以閘門是狀態，不是終端機數量。
- 變更事件用 `workspace.list` 給該工作區的 id 指名它（git worktree 有 identity 時是 `identity:<key>`），只重新讀取那個工作區。沒有任何列出的工作區擁有的 id，會讓下一次讀取涵蓋所有工作區。事件指名的工作區即使狀態是「inactive」也會讀取，因為 Orca 的狀態可能比 Agent 慢約一秒。事件計入的工作區，在完整重讀之前不會因為之後的事件而被移除。與完整讀取同一批的事件，仍會讀取它指名的工作區。
- 兩次讀取之間至少相隔 1 秒。事件相隔 300 毫秒時，大約每秒讀取一次，而不是每個事件一次。事件仍在約 1.1 秒內顯示，符合 2 秒的規則。
- 有東西被計入時每 5 秒完整重讀一次，沒有時每 30 秒一次。每次新讀數都會重新設定這個計時器，所以較短的間隔會取代已在等待的較長間隔。
- 每個主機呼叫有 4 秒逾時，每次停滯加倍（最多 16 秒），所以比 4 秒慢的主機仍能讀到。Orca 不會取消逾時的呼叫，所以外掛仍把它計為進行中：同時最多 8 個未回應的呼叫。超過 30 秒仍未回應的呼叫不再計入。同時逾時的呼叫算作一次停滯：停滯後 2 秒內不發出新的主機呼叫；之後每再停滯一次加倍，最多 30 秒，收到回應即重設。這段時間內的讀取顯示「無法讀取」。
- 超過 60 秒沒有更新的數字也顯示「無法讀取」。worker 每 5 秒檢查一次，所以讀取迴圈停住時數字不會凍結。
- 寵物的畫面更新（frame）：只有 `id` 與 `text` 的 `statusBar.update`，每秒最多 4 次，不動時為 0。畫面更新不會讀取 Agent 或工作區，也不改變數字與 `updatedAt`。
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
orca plugin check .             # Orca 對面板與編輯器的檢查（這裡沒有）
node tools/make-sprite.mjs      # 重新產生 assets/cat-sheet.png
node tools/make-orca-sprite.mjs # 重新產生 assets/orca-sheet.png
orca plugin dev request . busy.state # 查數字（需先以開發外掛載入）
```

## 驗證

大多是模擬。4d99ed7 的短時間實機測試已通過數字、更新時間、動畫與狀態列；哪些驗證過、哪些沒有，見 [docs/live-test.md](docs/live-test.md) 第 4 節。

- 這一版：105 項測試全部通過（`orca plugin test .`）。其中 `src/pets.test.ts` 的 11 項涵蓋這一版的範圍：manifest 裡沒有面板；按下狀態列項目會執行唯一的命令；預設是小虎鯨；睡覺、各種速度移動中、讀取中與無法讀取時，按了都會換；按了不改變數字、色調與提示，也不讀取資料；重新啟動後回到小虎鯨；舊寵物延遲的畫面更新不會讓牠回來。十個突變體各自在暫存副本中執行，每一個都至少讓這 11 項中的一項失敗。尚未在 Orca 裡實際驗證：真正按下去，以及狀態列實際畫出的 🐋。
- 只和面板有關的三項測試已隨面板移除。以下各項是這一版之前的紀錄；它們描述的計數、讀取與步進速度之後都沒有改變。
- `orca plugin test`，加入小虎鯨之前、還有面板時：97 項測試。其中 74 項是原本的；另外 23 項涵蓋狀態列的小貓：兩種語言在每個位置的文字，並且在大量上限計數下仍不超過 64 字元；步進速度（1000、500、250 毫秒，以真實計時器量測）；睡覺、讀取中、無法讀取與過期時沒有計時器、也不發出狀態列呼叫；畫面更新不改變數字、`updatedAt` 或讀取；同時只有一個畫面更新在途（之後的略過）；延遲的畫面更新不會覆蓋較新的數字或錯誤；失敗與被限流的畫面更新會暫停並恢復；速度與數字改變時位置不跳格；畫面更新只帶 `id` 與 `text`；deactivate 會停止小貓。小貓程式碼的十個突變體（關掉略過、延遲後不重送、睡覺時會動、忽略過期、忽略 `retryAfterMs`、衝刺為 500 毫秒、畫面更新帶提示、deactivate 後仍發出畫面更新、位置重設、失敗後不暫停）各自至少讓其中一項測試失敗。先前的 74 項測試全部保留，只有本功能改變的 ok 狀態文字有更新。（舊版說明寫 69 項，那是過時的數字。）共用一組夾具（`src/test-fixtures.ts`），形狀與 Orca 相同：list id 與原始事件 id 不同的 identity、資料夾列、沒有終端機的 Chat 型 Agent，以及維持 1 秒過期的狀態。F1 到 F5 各自在暫存副本中還原，共七個突變，每一個都至少讓一項測試失敗。第三輪另外新增七個還原（M1、L1、L2、L3 兩種、L4 與讀取間隔），每一個同樣至少讓一項測試失敗；未突變的同一組測試 69 項全部通過。涵蓋：沒有存活終端機的 Chat 型 Agent 也會計入（工作中、等你）；完整讀取時不讀 inactive 工作區；計數；速度門檻 0/1/2/3/5/6；讀取失敗與重試一次；清單截斷；50 列上限（含已完成的列）；排除遠端；每個工作區依自己的列計數；事件連續湧入時仍在上限時間內更新；端到端，從閒置到工作中、等你、完成，在已快取的工作區與先前閒置的工作區中都在 2 秒內更新；事件只讀取它指名的工作區；資料夾事件；發布後重新設定定時重讀；沒有事件時定時重讀仍會修正；工作區移除事件；超過期限的讀數由看門狗改為「無法讀取」；讀取期間的請求不會遺失；永不回應的主機呼叫會放棄、逾時後的退避不發出新呼叫、未回應呼叫的上限；載入中不顯示為錯誤；面板傳來的語言；呼叫量上限（閒置與忙碌）；以及 worker 沒有清除計時器時會以訊息失敗。
- 狀態列小貓，模擬主機，每種狀態 20 秒（在暫存副本中以 `orca plugin test` 量測，不在儲存庫中）。括號內為穩定狀態的上限：

| 狀態 | 每分鐘小貓畫面更新 | 每分鐘完整更新 |
|---|---|---|
| 睡覺（0 個工作中） | 0（沒有計時器） | 20 秒內 3 次，來自第一次讀取與閒置時每 30 秒的重讀 |
| 散步（1 個工作中） | 57（60） | 12（工作中時每 5 秒重讀） |
| 小跑（3 個工作中） | 117（120） | 12 |
| 衝刺（6 個工作中） | 228（240） | 12 |

  這台電腦上畫面更新略低於上限，原因是計時器的誤差。完整更新是原本的數字更新，不是小貓造成的。
- 呼叫 Orca 的次數（77 個本機工作區，以真實計時器量測 65 秒，含 `workspace.list` 與 `agents.list`）：

| 情況 | bae5487（之前） | 這一版 |
|---|---|---|
| 閒置，沒有存活的 Agent | 約每分鐘 936 次 | 約每分鐘 2 次（每 30 秒一次清單） |
| 77 個中 5 個工作區各有一個工作中的 Agent | 約每分鐘 936 次 | 約每分鐘 72 次（每 5 秒一次清單加最多 5 次讀取） |
| 77 個中 1 個工作中，每 300 毫秒一個事件 | 未量測 | 約每分鐘 120 次（65 秒內 65 次清單與 65 次讀取，最多每秒一次讀取）；若讀取間隔設為 0，則為每分鐘 416 次 |

  這一版的閒置時間窗內有 3 次呼叫（包含第一次讀取），忙碌時間窗內有 13 次清單與 65 次讀取（共 78 次，每分鐘 72 次）。表中的每分鐘數字是穩定狀態。事件湧入時，會額外多一次清單與一次該工作區的讀取。逾時的呼叫在退避期間不會增加呼叫。
- 唯讀比對 Orca 自己的 Agent 狀態（`tools/compare-with-orca.mjs`，見 `docs/compare-with-orca.md`）：這一版實機 3 次與合成夾具都一致；先前版本實機 5 次全部一致。只輸出數字。它檢查的是計數，不是外掛的主機呼叫。
