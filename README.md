# Busy Pets

[繁體中文](#繁體中文) · [Install](#install)

**How many agents are working? Is anyone waiting for you?** Glance at Orca’s bottom status bar without switching screens. The pets swim faster as more agents work, and the item switches to a warning color when anyone is waiting.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/readme/en-dark-still.svg"><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/en-light-still.svg"><source media="(prefers-color-scheme: dark)" srcset="assets/readme/en-dark.svg"><img src="assets/readme/en-light.svg" alt="Two examples. One whale swims left with 6 working and 0 waiting. Two long-necked dinosaurs swim left with 23 working and 1 waiting." width="100%"></picture>

| Action | What you see |
| --- | --- |
| **Hover** | `Waiting on you 0 · Working 6 · Just done 18` |
| **Press** | 🐋 Whale ⇄ 🦕 Sauropod. Position, speed and counts stay the same. |

“Just done” covers the last 24 hours and excludes agents in bot home directories. You can also use **Busy Pets: switch pet** in the command palette.

## More agents, more pets

| Working | Pets |
| --- | --- |
| 0–9 | 1　🐋 |
| 10–49 | 2　🐋🐋 |
| 50–100 | 3　🐋🐋🐋 |
| 101–500 | 4　🐋🐋🐋🐋 |
| 501+ | 5　🐋🐋🐋🐋🐋 |

Only working agents set the pace. At zero the pet rests. With 1–2 working it moves one step per second, with 3–5 it moves twice a second, and with 6 or more it moves four times a second. Pets wrap from left to right when they reach the edge.

## Install

First version, tested on Windows only. You’ll need Git and Orca 1.4.260 or later. The plugin isn’t in a catalog yet. Run these commands on the computer running Orca.

```sh
git clone https://github.com/jaylooloomi/orca-busy-pets.git
orca plugin validate orca-busy-pets
orca plugin install ./orca-busy-pets
```

If Orca requests approval for the background worker, review the permissions below and run the command Orca prints ending in `--approve <fingerprint>`. Look for the whale in the bottom bar.

## Privacy

**No network requests, disk writes or logs.** Busy Pets doesn’t control agents. Orca’s approval prompt lists broader access than the plugin uses.

- `workspace:read` lists local workspaces. Folder paths identify bot homes and are discarded.
- `agent:read` gives the plugin agent status. It keeps terminal IDs, states, state start times and your pet choice in memory only. It skips titles, tasks, session IDs and terminal text.

<details>
<summary>Known limits and Windows test coverage</summary>

- After Orca restarts, agents it restored from disk can be counted until they report.
- A closed pane's agent stays counted until the next read: within 5 seconds while anything is counted, within 30 seconds when nothing is.
- A workspace that returns 50 agent rows adds a "+" to the counts (for example "3+"), because the real total may be higher. Finished rows fill those 50 rows too.
- Agents on other computers (SSH, a paired Orca server) are not counted.
- The text follows the computer's system language, not Orca's own setting. The translations are not checked by native speakers.
- The pet is an emoji in text: it moves, but its legs and tail do not, and it looks as your system font draws it.
- "Reduce motion" does not stop the pet.
- If the plugin stops, the bar keeps its last text, and a press does nothing.
- The pet you chose is not saved: after a restart, the whale comes back.
- "Just done" carries a "+" until the first sweep of inactive workspaces has finished after start.
- It measures how busy the agents are, not how far along they are.
- There is no panel, no sound, no notification, and no click to jump to an agent.
- Verified on Windows only.

- **Unable to read** replaces the counts if reading fails or the last reading is over 60 seconds old.
- The illustrations above use original drawings. The plugin uses system emoji and supports 11 languages.

On Windows with Orca 1.4.322, commit 4243995 was seen live with both pets, press to switch, the three counts in the hover text, and equal counts. Not yet seen live: two or more pets, an agent waiting for you, and a full Orca restart.

</details>

<details>
<summary>Developer documents</summary>

Use `orca plugin dev load <folder>` for automatic reloads. Tests require Node 20 or later.

- [Architecture](docs/architecture.md): what is read and kept, how the counts are made, Orca's API limits, the status bar writer, the code layout and the development commands.
- [Verification](docs/verification.md): the test run, mutant checks, pet widths, call measurements, and what is not verified.
- [Live test steps](docs/live-test.md), [comparison with Orca's states](docs/compare-with-orca.md), [open questions from Orca's source](docs/section8-findings.md), [scope plan (Traditional Chinese)](docs/plan.md), [images and their origin](docs/assets.md).

</details>

**License** · No license yet. The owner retains all rights.

---

# 繁體中文

[English](#busy-pets) · [安裝](#安裝)

**同時跑很多 Agent，瞄一眼 Orca 底部的狀態列，就知道幾個在工作、幾個在等你回覆。** 不必開面板或切換畫面。工作中的 Agent 越多，寵物游得越快。只要有 Agent 在等你，狀態列上的項目就會變成警示色。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/readme/tw-dark-still.svg"><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/tw-light-still.svg"><source media="(prefers-color-scheme: dark)" srcset="assets/readme/tw-dark.svg"><img src="assets/readme/tw-light.svg" alt="兩個範例。6 個工作中、0 個等你時，一隻鯨魚往左游。23 個工作中、1 個等你時，兩隻長頸龍往左游。" width="100%"></picture>

| 操作 | 狀態列上的變化 |
| --- | --- |
| **滑鼠移上去** | `等我回覆 0・進行中 6・剛完成 18` |
| **點一下** | 🐋 鯨魚 ⇄ 🦕 長頸龍。位置、速度和數字都不變。 |

「剛完成」只計入過去 24 小時內完成的 Agent，不含 bot 家目錄裡的 Agent。也可以在命令面板執行「忙碌小寵物：換動物」。

## 越忙，寵物越多

| 工作中 | 寵物數 |
| --- | --- |
| 0–9 | 1　🐋 |
| 10–49 | 2　🐋🐋 |
| 50–100 | 3　🐋🐋🐋 |
| 101–500 | 4　🐋🐋🐋🐋 |
| 501+ | 5　🐋🐋🐋🐋🐋 |

只有工作中的 Agent 會影響寵物數量和速度。沒有工作時，寵物停在原地。1～2 個工作中，每秒一步，3～5 個每秒兩步，6 個以上每秒四步。游到最左邊後，寵物會從右邊再出現。

## 安裝

第一版只在 Windows 上測試過，尚未上架。請在執行 Orca 的電腦上準備好 Git 和 Orca 1.4.260 以上版本，再執行以下命令。

```sh
git clone https://github.com/jaylooloomi/orca-busy-pets.git
orca plugin validate orca-busy-pets
orca plugin install ./orca-busy-pets
```

如果 Orca 要求核准背景程式，請先確認下方的權限，再執行 Orca 顯示的命令，結尾是 `--approve <fingerprint>`。安裝後就能在底部狀態列看到鯨魚。

## 隱私與權限

**不連網、不寫入磁碟，也不寫記錄檔。** 外掛不會控制 Agent。Orca 核准畫面列出的權限範圍比外掛實際使用的更廣。

- `workspace:read` 讀取本機工作區清單。資料夾路徑只用來辨識 bot 的家目錄，用完就丟棄。
- `agent:read` 讀取 Agent 狀態。終端機編號、狀態、狀態開始時間和你選的寵物只保留在記憶體中。不讀取標題、任務、工作階段編號或終端機文字。

<details>
<summary>已知限制與 Windows 實測範圍</summary>

- Orca 重新啟動後，從磁碟還原的 Agent 可能在它們回報前就被計入。
- 關閉窗格後，那個 Agent 會一直計入，直到下一次讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- 一個工作區回傳 50 列時，數字後面會加「+」（例如「3+」），因為實際數目可能更多；已完成的列也佔這 50 列。
- 其他電腦上的 Agent（SSH 或配對的 Orca 伺服器）不計入。
- 文字跟隨電腦的系統語言，不跟隨 Orca 自己的語言設定。翻譯未經母語人士審校。
- 寵物是文字裡的 emoji：會移動，但腳和尾巴不動，長相由系統字型決定。
- 「減少動態效果」不會讓寵物停下。
- 外掛停止時，狀態列保留最後的文字，點了也不會換動物。
- 你選的寵物不會儲存：重新啟動後會回到鯨魚。
- 「剛完成」在啟動後第一次掃描完成前，數字後面會加「+」，只代表下限。
- 它表示的是忙碌程度，不是完成進度。
- 沒有面板、音效、通知，也不能點一下跳到 Agent。
- 只在 Windows 上驗證過。

- 讀取失敗或最後一次讀取已超過 60 秒時，數字會換成「無法讀取」。
- 上方示意圖是原創插畫。外掛使用系統的 emoji，支援 11 種語言。

在 Windows 的 Orca 1.4.322 上，4243995 已實機看到：兩種寵物、點一下換動物、滑鼠提示的三個數字，以及數字和 Orca 一致。尚未實機看到：兩隻以上的寵物、有 Agent 在等你、整個 Orca 重新啟動。

</details>

<details>
<summary>開發文件</summary>

開發時可用 `orca plugin dev load <資料夾>` 讓 Orca 在檔案變更時自動重新載入。執行測試需要 Node 20 以上版本。

- [架構](docs/architecture.md)（英文）：讀取與儲存的內容、計數方式、Orca 外掛 API 的限制、狀態列的寫入程式、程式結構與開發命令。
- [驗證](docs/verification.md)（英文）：測試結果、突變檢查、寬度、呼叫量的量測，以及尚未驗證的部分。
- [實機測試步驟](docs/live-test.md)、[與 Orca 狀態的比對](docs/compare-with-orca.md)、[Orca 原始碼中的未解問題](docs/section8-findings.md)、[範圍計畫](docs/plan.md)、[圖片來源](docs/assets.md)。

</details>

**授權** · 尚未訂定授權條款，擁有者保留所有權利。
