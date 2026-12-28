# Busy Pets

A pet in Orca's status bar swims faster as more of your agents work. When you run many agents at once, one glance at the status bar tells you how busy they are and whether one is waiting for you, without opening a panel or changing screens. The pet shows the load without reading numbers; the counts sit beside it for when you want them.

![Busy Pets in Orca's status bar with six agents working and none waiting: the orca in a light theme (top) and the sauropod in a dark theme (bottom)](assets/busy-pets-bar.png)

More agents working means more pets on the track. This line shows two pets for 23 working agents: `∿∿∿∿∿🐋∿∿∿∿∿∿🐋∿ 23 working · 1 waiting`.

> **Status: first version, under test, not published.** On Windows with Orca 1.4.322, commit 4243995 was seen live with both pets, press to switch, the three counts in the hover text, and equal counts. Not yet seen live: two or more pets, an agent waiting for you, and a full Orca restart.

## What you see

- **The bar:** a track of waves (`∿`) with the pets swimming along it, then the working count and the waiting count. Both numbers always show. When an agent is waiting for you, the item takes Orca's warning tone.
- **More pets as more agents work.** Waiting agents do not count.

| Working agents | Pets |
|---|---|
| 0–10 | 1 |
| 11–50 | 2 |
| 51–100 | 3 |
| 101–500 | 4 |
| over 500 | 5 |

- **Speed:** with none working, the pet stays still. One or two working: one step a second. Three to five: one step every 500 ms. Six or more: one step every 250 ms, the fastest. Both pets face left and move from right to left, wrapping around the track.
- **Hover** over the item for three counts, always all three, zeros included, for example `Waiting on you 0 · Working 6 · Just done 16`. "Just done" counts agents that finished in the last 24 hours, not counting agents in a bot's home.
- **Press** the item to switch pet: 🐋 orca, then 🦕 sauropod, then back. The command palette has the same command, "Busy Pets: switch pet". Switching reads nothing; the place on the track, the speed and the counts stay.
- **Unable to read** replaces the numbers, and never shows 0, when the plugin cannot read agent status or its last reading is more than 60 seconds old.

## Install and use

The plugin is not in any plugin catalog yet, so install it from a folder:

1. Clone this repository to a folder on the computer that runs Orca.
2. Check the manifest: `orca plugin validate <folder>`
3. Install it: `orca plugin install <folder>`. Orca asks for your approval, because the plugin's background worker runs code and reads agent status. If the command says approval is needed, run the command it prints, which ends in `--approve <fingerprint>`.
4. Look at the bottom status bar. Press the pet to switch.

For development, `orca plugin dev load <folder>` loads the folder directly, and Orca reloads it when its files change. The plugin needs Orca 1.4.260 or newer; the tests need Node 20 or newer.

## Privacy and permissions

Busy Pets asks for two read permissions:

- **Workspaces** (`workspace:read`): the list of local workspaces, so their agents can be counted. The plugin checks a workspace's folder path only to recognise a bot's home. The path is not kept.
- **Agents** (`agent:read`): each agent's state and when that state began. Nothing else is read: no titles, tasks, session ids or terminal text.
- **Kept:** in memory only, for the local workspaces it reads: each agent's terminal id, state and start time, and the pet you chose. Nothing is saved to disk or written to a log.
- **Sent out:** nothing. The plugin makes no network requests and controls no agent.

Orca's approval prompt describes these permissions more broadly, as reading projects, names, branches, paths and terminals. The plugin reads only what is listed here.

## Known limits

- After Orca restarts, agents it restored from disk can be counted until they report.
- A closed pane's agent stays counted until the next read: within 5 seconds while anything is counted, within 30 seconds when nothing is.
- A workspace that returns 50 agent rows adds a "+" to the counts (for example "3+"), because the real total may be higher. Finished rows fill those 50 rows too.
- Agents on other computers (SSH, a paired Orca server) are not counted.
- The text follows the computer's system language, not Orca's own setting. The translations are not checked by native speakers.
- The pet is an emoji in text: it moves, but its legs and tail do not, and it looks as your system font draws it.
- "Reduce motion" does not stop the pet.
- If the plugin stops, the bar keeps its last text, and a press does nothing.
- The pet you chose is not saved: after a restart, the orca comes back.
- "Just done" carries a "+" until the first sweep of inactive workspaces has finished after start.
- It measures how busy the agents are, not how far along they are.
- There is no panel, no sound, no notification, and no click to jump to an agent.
- Verified on Windows only.

## Developer documents

- [Architecture](docs/architecture.md): what is read and kept, how the counts are made, Orca's API limits, the status bar writer, the code layout and the development commands.
- [Verification](docs/verification.md): the test run, mutant checks, pet widths, call measurements, and what is not verified.
- [Live test steps](docs/live-test.md), [comparison with Orca's states](docs/compare-with-orca.md), [open questions from Orca's source](docs/section8-findings.md), [scope plan (Traditional Chinese)](docs/plan.md), [images and their origin](docs/assets.md).

## License

There is no license yet. The repository has no LICENSE file, and the owner has not chosen one. Until the owner chooses terms, the owner keeps all rights.

---

# 忙碌小寵物（Busy Pets）

狀態列上的小寵物，工作中的 Agent 越多游得越快。同時跑很多 Agent 時，只要看一眼底部的狀態列，就知道它們忙不忙、有沒有人在等你，不必打開面板，也不必切換畫面。寵物讓工作量一看就懂，不必讀數字；數字就在旁邊，要看再看。

![忙碌小寵物在 Orca 狀態列上的樣子，6 個 Agent 工作中、沒有人等待：上方是淺色主題的小虎鯨，下方是深色主題的長頸龍](assets/busy-pets-bar.png)

工作的 Agent 越多，軌道上的寵物也越多。這一行是 23 個工作中、1 個等你時的兩隻寵物：`∿∿∿∿∿🐋∿∿∿∿∿∿🐋∿ 23 個工作中・1 個等你`。

> **狀態：第一版，測試中，尚未發布。** 在 Windows 的 Orca 1.4.322 上，4243995 已實機看到：兩種寵物、點一下換動物、滑鼠提示的三個數字，以及數字和 Orca 一致。尚未實機看到：兩隻以上的寵物、有 Agent 在等你、整個 Orca 重新啟動。

## 你會看到什麼

- **狀態列：** 一條由海浪（`∿`）組成的軌道，寵物在上面游；後面是工作中與等你的數字，兩個數字一直顯示。有 Agent 在等你時，項目會變成 Orca 的警示色。
- **工作越多，寵物越多。** 等你回覆的不算。

| 工作中的 Agent | 寵物數目 |
|---|---|
| 0～10 | 1 |
| 11～50 | 2 |
| 51～100 | 3 |
| 101～500 | 4 |
| 超過 500 | 5 |

- **速度：** 沒有 Agent 工作時寵物不動；1 到 2 個工作中，每秒一步；3 到 5 個，每 500 毫秒一步；6 個以上，每 250 毫秒一步，最快。兩種寵物都面向左邊，從右往左游，游到底會從右邊再出現。
- **滑鼠移過去：** 停在狀態列項目上，會看到三個數字，一律三個都顯示，零也顯示，例如 `等我回覆 0・進行中 6・剛完成 16`。「剛完成」是 24 小時內完成的 Agent，不含 bot 家目錄裡的。
- **點一下：** 換寵物，🐋 小虎鯨、🦕 長頸龍輪流。命令面板也有同一個命令「忙碌小寵物：換動物」。換寵物不重新讀取，位置、速度和數字都不變。
- **無法讀取：** 讀不到 Agent 狀態，或最後一次讀數超過 60 秒，就顯示「無法讀取」，不會顯示 0。

## 安裝與使用

這個外掛目前不在任何外掛目錄裡，要從資料夾安裝：

1. 把這個儲存庫複製到執行 Orca 的電腦上的一個資料夾。
2. 檢查 manifest：`orca plugin validate <資料夾>`
3. 安裝：`orca plugin install <資料夾>`。背景程式會執行程式並讀取 Agent 狀態，所以 Orca 要你核准。如果命令說需要核准，就執行它印出的命令，結尾是 `--approve <fingerprint>`。
4. 看底部的狀態列。點一下寵物就換動物。

開發時可用 `orca plugin dev load <資料夾>`，直接以開發外掛載入，檔案變更時 Orca 會重新載入。外掛需要 Orca 1.4.260 以上；執行測試需要 Node 20 以上。

## 隱私與權限

忙碌小寵物要求兩項讀取權限：

- **工作區**（`workspace:read`）：本機工作區的清單，才能計算其中的 Agent。外掛只檢查工作區的資料夾路徑，用來判斷是不是 bot 的家目錄；路徑不儲存。
- **Agent**（`agent:read`）：每個 Agent 的狀態，以及那個狀態開始的時間。不讀標題、任務、工作階段編號或終端機文字。
- **儲存：** 只在記憶體中，儲存本機工作區裡每個 Agent 的終端機編號、狀態與開始時間，另外還有你選的寵物。不寫入磁碟，也不寫入記錄檔。
- **傳出：** 沒有。外掛不連網，也不控制任何 Agent。

Orca 的核准畫面描述的權限比這寬，會列出專案、名稱、分支、路徑和終端機。外掛只讀上面列出的部分。

## 已知限制

- Orca 重新啟動後，從磁碟還原的 Agent 可能在它們回報前就被計入。
- 關閉窗格後，那個 Agent 會一直計入，直到下一次讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- 一個工作區回傳 50 列時，數字後面會加「+」（例如「3+」），因為實際數目可能更多；已完成的列也佔這 50 列。
- 其他電腦上的 Agent（SSH 或配對的 Orca 伺服器）不計入。
- 文字跟隨電腦的系統語言，不跟隨 Orca 自己的語言設定。翻譯未經母語人士審校。
- 寵物是文字裡的 emoji：會移動，但腳和尾巴不動，長相由系統字型決定。
- 「減少動態效果」不會讓寵物停下。
- 外掛停止時，狀態列保留最後的文字，點了也不會換動物。
- 你選的寵物不會儲存：重新啟動後會回到小虎鯨。
- 「剛完成」在啟動後第一次掃描完成前，數字後面會加「+」，只代表下限。
- 它表示的是忙碌程度，不是完成進度。
- 沒有面板、音效、通知，也不能點一下跳到 Agent。
- 只在 Windows 上驗證過。

## 開發文件

- [架構](docs/architecture.md)（英文）：讀取與儲存的內容、計數方式、Orca 外掛 API 的限制、狀態列的寫入程式、程式結構與開發命令。
- [驗證](docs/verification.md)（英文）：測試結果、突變檢查、寬度、呼叫量的量測，以及尚未驗證的部分。
- [實機測試步驟](docs/live-test.md)、[與 Orca 狀態的比對](docs/compare-with-orca.md)、[Orca 原始碼中的未解問題](docs/section8-findings.md)、[範圍計畫](docs/plan.md)、[圖片來源](docs/assets.md)。

## 授權

目前沒有授權條款。儲存庫沒有 LICENSE 檔，擁有者也還沒有選定；在擁有者選定之前，權利由擁有者保留。
