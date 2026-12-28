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

- `orca plugin test`: 26 tests. Counting, speed thresholds 0/1/2/3/5/6, read failure and one retry,
  truncated list, 50-row cap, remote workspaces excluded, a continuous event stream still updating
  within the bounded wait, update within 2 s, the locale sent by the panel.
- `node test/panel-checks.mjs`: 116 browser checks. Speeds, waiting (including "0 waiting"), error,
  hidden panel stops animation, reduced motion, no frame skipped across a speed change, the "!"
  mirrored when the cat faces left, Traditional Chinese, light and dark, 320 px and 900 px, no
  horizontal overflow.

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

- `orca plugin test`：26 項測試（計數、速度門檻 0/1/2/3/5/6、讀取失敗與重試一次、清單截斷、50 列上限、排除遠端、事件連續湧入時仍在上限時間內更新、2 秒內更新、面板傳來的語言）。
- `node test/panel-checks.mjs`：116 項瀏覽器檢查（速度、等你（含「0 個等你」）、錯誤、面板隱藏、減少動態效果、速度改變不跳格、往左走時「！」跟著鏡像、繁體中文、深色與淺色、320 px 與 900 px、無水平捲動）。
