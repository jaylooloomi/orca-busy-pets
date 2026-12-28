# Busy Pets

A pet that runs faster as more of your agents work. An Orca plugin: a cat in a sidebar panel, plus a
status bar item with the same numbers.

> **Status: first version, under test.** Not loaded into any running Orca yet. Not published.
> Verified only on Windows, and only in simulation so far (see [Verification](#verification)).

| Sleeping, 0 working | Sprinting, 7 working, 3 waiting |
|---|---|
| ![Sleeping cat, light, wide](screenshots/panel-sleep-light-900.png) | ![Sprinting cat with the waiting mark, light, narrow](screenshots/panel-sprint-light-320.png) |

| Walking, dark, narrow | Error, light, narrow |
|---|---|
| ![Walking cat, dark, narrow](screenshots/panel-walk-dark-320.png) | ![Unable to read, light, narrow](screenshots/panel-error-light-320.png) |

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

When something waits for you, the cat keeps its speed and shows a "!" above its head, on the side it faces.
If the plugin cannot read agent status, it shows **unable to read**. It never shows 0.

If the count is a minimum (one workspace returned the full 50 rows that `agents.list` allows), it shows as "50+".

It measures how busy your agents are, not how far along they are.

Not in this version: other animals, percentages, sounds, notifications, clicking to jump to an agent,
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
- **Status bar language.** The worker cannot read Orca's locale. The status bar says English until the
  panel opens and reports its locale. Loading shows "Busy Pets: loading…", which is neutral, not an error.
- **Remote and folder-less agents.** Agents on other hosts are not counted. Agents in a workspace that
  Orca does not list are not counted either.
- **The panel can stay blank.** The panel runs in Orca's isolated plugin frame. That is on by default
  (Orca's `experimentalPluginIsolatedFrames` setting, or `ORCA_PLUGIN_ISOLATED_FRAMES=1`). If someone has
  turned it off (`experimentalPluginIsolatedFrames` set to false, or `ORCA_PLUGIN_ISOLATED_FRAMES=0`),
  the panel's content security policy blocks it and the panel can stay blank. Nothing in the plugin can
  change this.

## How much it asks Orca

- Each read makes one `workspace.list` call with `includeStatus`. That call gives each workspace Orca's
  status. Only workspaces that are not "inactive" get an `agents.list` call. Chat agents have no terminal,
  so the status is the gate, not the terminal count. At most 4 run at once.
- A change event re-reads only the workspace it names. A full re-read runs every 5 s while anything is
  counted, and every 30 s when nothing is.
- Every host call has a 4 s timeout. If a read still fails, the panel shows "unable to read". A reading
  older than 60 s also shows "unable to read", so a stalled worker cannot freeze the numbers.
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
node test/panel-checks.mjs           # browser checks of the panel (needs Microsoft Edge)
node test/panel-checks.mjs --shots   # the same, plus screenshots into screenshots/
```

Layout:

- `src/busy-logic.js`: counting, caps, the read with one retry, speed rules and text, shared by the worker and the tests.
- `src/worker.ts`: reads local agents, publishes counts to the panel and the status bar.
- `panel/`: the sidebar panel (HTML, CSS and a small script).
- `assets/cat-sheet.png`: the sprite sheet. Origin and licence: [docs/assets.md](docs/assets.md).
- `docs/plan.md`: the approved scope (Traditional Chinese). `docs/section8-findings.md`: what the
  source says about the open questions. `docs/live-test.md`: steps for the live checks.

## Verification

Simulated only so far. Live checks are listed in [docs/live-test.md](docs/live-test.md).

- `orca plugin test`: 51 tests. Chat agents with no terminal counted (working, blocked, waiting), an
  inactive workspace never read, counting, speed thresholds 0/1/2/3/5/6, read failure and one retry,
  truncated list, 50-row cap (done rows included), remote workspaces excluded, each workspace counted
  from its own rows, a continuous event stream still updating within the bounded wait, update within
  2 s, workspace events and the reconcile timer re-reading, a request made during a read not lost,
  a host call that never settles giving up, loading not shown as an error, the locale sent by the panel,
  the call bound (idle and active), and a worker that leaves a timer running failing with a message.
- `node test/panel-checks.mjs`: 117 browser checks. Speeds, waiting (including "0 waiting"), error,
  a reading two minutes old shown as "unable to read", hidden panel stops animation, reduced motion,
  no frame skipped across a speed change, the "!" mirrored when the cat faces left, Traditional
  Chinese, light and dark, 320 px and 900 px, no horizontal overflow.
- Calls to Orca, 77 local workspaces, measured over 65 s with real timers (`workspace.list` plus
  `agents.list`):

| Case | bae5487 (before) | This version |
|---|---|---|
| Idle, nothing live | about 936 per minute | about 2 per minute (one list every 30 s) |
| 5 agents working in 5 of the 77 | about 936 per minute | about 72 per minute (one list plus up to 5 reads every 5 s) |

  The measured window includes the first read, so the idle case shows 3 calls in 65 s. An event burst
  adds one list and one read for the workspace it names.
- Read-only comparison with Orca's own agent states (`tools/compare-with-orca.mjs`, see
  `docs/compare-with-orca.md`): 5 of 5 live runs agreed on working and waiting counts, with counts only.
  It checks the counting, not the plugin's host calls.

## Traditional Chinese

Those same screenshots, in Traditional Chinese:

| 小跑，淺色，寬 | 等你，深色，窄 |
|---|---|
| ![小跑，淺色，寬](screenshots/panel-zh-trot-light-900.png) | ![等你，深色，窄](screenshots/panel-zh-waiting-dark-320.png) |

---

# 忙碌小寵物（Busy Pets）

Agent 越忙，小貓跑越快。這是 Orca 的外掛：側邊面板裡有一隻小貓，狀態列則顯示同樣的數字。

> **狀態：第一版，測試中。** 尚未載入到任何正在執行的 Orca，尚未發佈。目前只在 Windows 上驗證，而且只做了模擬（見〈驗證〉）。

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

有 Agent 在等你時，小貓維持原本的速度，頭上（面向的那一側）會出現「！」。讀不到資料時顯示「無法讀取」，不會顯示 0。

如果數字是下限（有一個工作區回傳了 `agents.list` 允許的 50 列），會顯示為「50+」。

它表示的是忙碌程度，不是完成百分比。

第一版不包含：其他動物、完成百分比、音效、通知、點擊跳到 Agent，以及遠端電腦（SSH 或配對的 Orca 伺服器）上的 Agent。

## 限制

以下是 Orca 外掛 API 給外掛的資訊本身的限制，外掛無法單獨修正。

- **重啟後還原的 Agent。** Orca 重啟後，從磁碟還原的 Agent 列可能在 Agent 本身確認前就出現在 `agents.list`。Orca 不會把這類列送給外掛的事件，但 `agents.list` 沒有對應的旗標，也沒有其他欄位可分辨。外掛不用逾時猜測，因為那也會漏掉真正的 Agent。Orca 自己的狀態不計入還原或過期的列（`isAgentStatusFresh`），所以外掛只跳過 Orca 顯示為「inactive」的工作區，那裡 Orca 本身也不顯示工作中或等待中的 Agent。在 Orca 顯示為 active 或 working 的工作區裡，還原列在 Agent 回報前仍可能被計入。重啟後一段時間內，數字可能偏高。
- **關閉的窗格。** Orca 關閉窗格時不送事件，外掛也看不到 Orca 內部的對應訊號。被關閉的 Agent 會一直計入，直到下一次重新讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- **50 列上限。** `agents.list` 每個工作區最多回傳 50 列，而且不說明是否被截斷。Orca 狀態不是 inactive 的工作區若回傳 50 列，會顯示「50+」。已完成的列也會佔用這 50 列，因為 `agents.list` 不能依狀態篩選，所以只回傳已完成的列時也可能出現「50+」。Orca 顯示為 inactive 的工作區不會被讀取，所以不會顯示「50+」。
- **狀態列語言。** 外掛的 worker 讀不到 Orca 的語言設定。面板開啟並回報語言前，狀態列是英文。讀取中顯示 "Busy Pets: loading…"，這是中性色，不是錯誤。
- **遠端與沒有工作區的 Agent。** 其他主機上的 Agent 不計入。Orca 沒有列出的工作區中的 Agent 也不計入。
- **面板可能空白。** 面板在 Orca 的隔離外掛框架中執行，預設開啟（Orca 的 `experimentalPluginIsolatedFrames` 設定，或環境變數 `ORCA_PLUGIN_ISOLATED_FRAMES=1`）。若有人關掉它（設為 false，或 `ORCA_PLUGIN_ISOLATED_FRAMES=0`），面板的內容安全政策會擋住它，面板可能空白。外掛本身無法改變這一點。

## 呼叫量

- 每次讀取做一次 `workspace.list`（帶 `includeStatus`），它會給每個工作區 Orca 的狀態。只有狀態不是 inactive 的工作區才會呼叫 `agents.list`，同時最多 4 個。Chat 型 Agent 沒有終端機，所以閘門是狀態，不是終端機數量。
- 變更事件只重新讀取它指名的工作區。有東西被計入時每 5 秒完整重讀一次，沒有時每 30 秒一次。
- 每個主機呼叫有 4 秒逾時。讀取仍失敗時，面板顯示「無法讀取」。超過 60 秒沒有更新的數字也顯示「無法讀取」，所以外掛停住時數字不會凍結。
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
node test/panel-checks.mjs      # 面板的瀏覽器檢查（需要 Microsoft Edge）
```

## 驗證

目前只做了模擬。實機檢查步驟見 [docs/live-test.md](docs/live-test.md)。

- `orca plugin test`：51 項測試（沒有存活終端機的 Chat 型 Agent 也會計入（工作中、等你）、inactive 工作區不被讀取、計數、速度門檻 0/1/2/3/5/6、讀取失敗與重試一次、清單截斷、50 列上限（含已完成的列）、排除遠端、每個工作區依自己的列計數、事件連續湧入時仍在上限時間內更新、2 秒內更新、工作區事件與定時重讀、讀取期間的請求不會遺失、永不結束的主機呼叫會放棄、載入中不顯示為錯誤、面板傳來的語言、呼叫量上限（閒置與忙碌），以及 worker 沒有清除計時器時會以訊息失敗）。
- `node test/panel-checks.mjs`：117 項瀏覽器檢查（速度、等你（含「0 個等你」）、錯誤、兩分鐘前的讀數顯示「無法讀取」、面板隱藏、減少動態效果、速度改變不跳格、往左走時「！」跟著鏡像、繁體中文、深色與淺色、320 px 與 900 px、無水平捲動）。
- 呼叫 Orca 的次數（77 個本機工作區，以真實計時器量測 65 秒，含 `workspace.list` 與 `agents.list`）：

| 情況 | bae5487（之前） | 這一版 |
|---|---|---|
| 閒置，沒有存活的 Agent | 約每分鐘 936 次 | 約每分鐘 2 次（每 30 秒一次清單） |
| 77 個中 5 個工作區各有一個工作中的 Agent | 約每分鐘 936 次 | 約每分鐘 72 次（每 5 秒一次清單加最多 5 次讀取） |

  量測的時間窗包含第一次讀取，所以閒置那一列在 65 秒內是 3 次呼叫。事件湧入時，會額外多一次清單與一次該工作區的讀取。
- 唯讀比對 Orca 自己的 Agent 狀態（`tools/compare-with-orca.mjs`，見 `docs/compare-with-orca.md`）：實機 5 次中有 5 次的工作中與等你數字一致，只輸出數字。它檢查的是計數，不是外掛的主機呼叫。
