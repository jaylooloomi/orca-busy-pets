<h1 align="center">🐋 Orca Busy Pets 忙碌小寵物</h1>

<p align="center"><img src="docs/media/readme-hero.png" width="900" alt="Orca Busy Pets 外掛概念圖，鯨魚與恐龍搭配工作中和等待回應的 Agent 數量。"></p>

<p align="center">
  <b>幾個 Agent 在工作？有沒有人在等你？瞄一眼就知道。</b><br>
  Orca Busy Pets（忙碌小寵物）是 <a href="https://orca.dev">Orca</a> 的社群外掛。一隻小寵物住在底部狀態列，工作中的 Agent 越多，牠游得越快。有 Agent 需要你時會變成警示色，按一下就能過去。
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT 授權"></a>
  <a href="https://orca.dev/plugins/jaylooloomi/orca-busy-pets"><img src="https://img.shields.io/badge/version-0.2.1-informational" alt="版本 0.2.1"></a>
  <a href="https://orca.dev/plugins/jaylooloomi/orca-busy-pets"><img src="https://img.shields.io/badge/Orca%20community-listed-brightgreen" alt="已上架 Orca 社群市集"></a>
  <a href="src"><img src="https://img.shields.io/badge/tests-231%20passing-brightgreen" alt="231 項測試通過"></a>
  <a href="#越忙寵物越多"><img src="https://img.shields.io/badge/pets-%F0%9F%90%8B%20%C2%B7%20%F0%9F%A6%95-b3301e" alt="寵物：鯨魚和長頸龍"></a>
  <a href="#設定"><img src="https://img.shields.io/badge/languages-11-c98a2b" alt="11 種語言"></a>
  <a href="#隱私與權限"><img src="https://img.shields.io/badge/network%20requests-none-637e64" alt="不連網"></a>
  <img src="https://img.shields.io/badge/platform-Windows-lightgrey" alt="在 Windows 上測試過">
  <img src="https://img.shields.io/badge/Orca-1.4.260%2B-black" alt="Orca 1.4.260 以上">
  <a href="README.md"><img src="https://img.shields.io/badge/lang-English-green" alt="English"></a>
</p>

<p align="center"><a href="#安裝"><b>安裝</b></a> · <a href="https://jaylooloomi.github.io/orca-busy-pets/">在瀏覽器試玩</a> · <a href="#核心價值">核心價值</a> · <a href="#怎麼用">怎麼用</a> · <a href="#設定">設定</a> · <a href="#測試情況">測試情況</a></p>

<p align="center">
  <a href="docs/media/busy-pets-zh-TW.mp4"><img src="docs/media/busy-pets-zh-TW.webp" width="900" alt="動態預覽：鯨魚在狀態列游動，旁邊是工作中和等你的數量。有 Agent 在等你時變成警示色，按一下就前往等最久的 Agent。點擊可觀看完整示範。"></a><br>
  <sub>▶ 點擊觀看 30 秒無聲完整示範。畫面為模擬動畫，並非實際螢幕錄影。</sub>
</p>

> **已上架 [Orca 社群市集](https://orca.dev/plugins/jaylooloomi/orca-busy-pets)** · 由社群獨立開發，並非 Orca 官方產品。社群市集的外掛只經過自動檢查，未經人工審查。

## 核心價值

**同時跑很多 Agent 時，最容易漏掉的，是那個停下來等你回覆的。** 忙碌小寵物把答案放在狀態列，不必開面板，也不必切換畫面去找。

| 你得到什麼 | 怎麼做到 |
| --- | --- |
| **看得出有多忙** | 工作中的 Agent 越多，寵物游得越快。從 10 個起，寵物也會變多。 |
| **知道有人在等你** | 外掛一偵測到有 Agent 在等你，狀態列上的項目就會變成警示色。 |
| **按一下就過去** | 點一下項目，從等最久的 Agent 開始逐一前往。 |
| **數字一直都在** | 寵物旁邊就是工作中和等你的數量。滑鼠移上去，還能看到過去 24 小時完成了幾個。 |
| **照你的喜好調整** | 可選鯨魚或長頸龍、11 種語言，也能暫停動畫或隱藏寵物。 |
| **資料留在你的電腦** | 不連網，也不寫記錄檔。 |

## 安裝

需要 Orca 1.4.260 以上版本。目前只在 Windows 上測試過。

```sh
orca plugin install jaylooloomi.busy-pets --catalog community
```

1. 在執行 Orca 的電腦上執行上面的命令。
2. 如果 Orca 要求核准，先看過[權限說明](#隱私與權限)，再執行 Orca 顯示的命令，結尾是 `--approve <fingerprint>`。
3. 看看底部狀態列，鯨魚已經在那裡了。

<details>
<summary><strong>從原始碼安裝</strong></summary>

```sh
git clone https://github.com/jaylooloomi/orca-busy-pets.git
orca plugin validate orca-busy-pets
orca plugin install ./orca-busy-pets
```

</details>

## 怎麼用

<p align="center">
  <img src="docs/media/bar-zh-TW.png" width="720" alt="Orca 狀態列的三種樣子：14 個工作中時有兩隻鯨魚，2 個等你時變成琥珀色警示，6 個工作中時換成長頸龍"><br>
  <sub>狀態列上的樣子。用外掛的實際文字和 Windows emoji 字型以高解析度繪製，並非螢幕截圖。</sub>
</p>

| 操作 | 會發生什麼 |
| --- | --- |
| **看一眼** | 知道幾個 Agent 在工作、幾個在等你。 |
| **滑鼠移上去** | 顯示 `等我回覆 0・進行中 6・剛完成 18 · 按一下換動物`。 |
| **有人在等你時點一下** | 前往等最久的 Agent，再點一下換下一個。聊天 Agent 會開啟所在的工作區。 |
| **其他時候點一下** | 切換 🐋 鯨魚 ⇄ 🦕 長頸龍。等待中的 Agent 都無法前往時也會切換。 |
| **命令面板** | 執行「忙碌小寵物：換動物」。 |

「剛完成」只計入過去 24 小時內完成的 Agent，不含 Bot 家目錄裡的 Agent。

<p align="center">
  <a href="https://jaylooloomi.github.io/orca-busy-pets/"><img src="docs/media/site-zh-TW.png" width="720" alt="忙碌小寵物瀏覽器示範，天空變成警示的橘黃色，兩隻鯨魚在游，10 個 Agent 工作中、2 個等你，按一下就到了等最久的 Agent B"></a><br>
  <sub><a href="https://jaylooloomi.github.io/orca-busy-pets/">在瀏覽器試玩</a>，不必安裝</sub>
</p>

## 越忙，寵物越多

只有工作中的 Agent 會影響寵物數量和速度。

| 工作中 | 寵物 | 每步間隔 |
| --- | --- | --- |
| **0** | 🐋 | 停著休息 |
| **1–4** | 🐋 | 1000 毫秒 |
| **5–9** | 🐋 | 750 毫秒 |
| **10–14** | 🐋🐋 | 500 毫秒 |
| **15–19** | 🐋🐋 | 350 毫秒 |
| **20–49** | 🐋🐋 | 250 毫秒（最快） |
| **50–100** | 🐋🐋🐋 | 250 毫秒 |
| **101–500** | 🐋🐋🐋🐋 | 250 毫秒 |
| **501+** | 🐋🐋🐋🐋🐋 | 250 毫秒 |

## 設定

在 Orca 設定中開啟 Busy Pets。變更立即生效，也會保留下來。

| 設定 | 選項 |
| --- | --- |
| **寵物** | 🐋 鯨魚（預設）或 🦕 長頸龍。從狀態列換動物也會更新這裡。 |
| **語言** | 自動（預設，跟隨電腦的系統語言）、English、简体中文、繁體中文、한국어、日本語、Español、Français、Português、Русский、Türkçe、Deutsch |
| **暫停動畫** | 寵物停在原地，數字照常更新。預設關閉。 |
| **顯示寵物** | 關閉後只顯示計數。預設開啟。 |

## 隱私與權限

**不連網，也不寫記錄檔。** 外掛不會控制 Agent。Orca 核准畫面列出的權限範圍比外掛實際使用的更廣。

| 權限 | 外掛用來做什麼 |
| --- | --- |
| `workspace:read` | 讀取本機工作區清單。工作區編號只保留在記憶體中，供跳轉使用。資料夾路徑只用來辨識 Bot 的家目錄，用完就丟棄。 |
| `agent:read` | 讀取 Agent 狀態。終端機編號、狀態和狀態開始時間只保留在記憶體中。不讀取標題、任務、工作階段編號或終端機文字。 |
| `settings:own` | 透過 Orca 讀寫本外掛的偏好設定。 |
| `workspace:write` | 切換到等待中的終端機。遇到聊天 Agent 或無法切換到終端機時，開啟所在的工作區。 |

`workspace:write` 也能重新命名工作區、隱藏專案、開啟檔案和執行內建命令，外掛不會使用這些功能。輸入文字或關閉終端機需要另一項權限，外掛並未申請。

## 測試情況

在 Windows 上使用 Orca 1.4.322 測試。macOS 和 Linux 尚未測試。

| 項目 | 結果 |
| --- | --- |
| 14 個 Agent 工作時出現兩隻鯨魚 | ✅ 已實測 |
| 警示色，以及輪流前往兩個等待中的 Agent | ✅ 已實測 |
| 開啟等待中的聊天 Agent 所在的工作區 | ✅ 已實測 |
| 重啟外掛背景程序後保留選擇的寵物 | ✅ 已實測 |
| 暫停與恢復動畫、隱藏與顯示寵物 | ✅ 已實測 |
| 從設定選單選擇寵物或語言 | ⏳ 尚待實測 |
| 同時出現三隻以上的寵物、完整重啟 Orca | ⏳ 尚待實測 |

<details>
<summary><strong>已知限制</strong></summary>

- Orca 重新啟動後，從磁碟還原的 Agent 可能在它們回報前就被計入。
- 關閉窗格後，那個 Agent 會一直計入，直到下一次讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- 一個工作區回傳 50 列時，數字後面會加「+」（例如「3+」），因為實際數目可能更多；已完成的列也佔這 50 列。
- 其他電腦上的 Agent（SSH 或配對的 Orca 伺服器）不計入。
- 自動模式下，文字跟隨電腦的系統語言，不跟隨 Orca 自己的語言設定。翻譯未經母語人士審校。
- 寵物是文字裡的 emoji：會移動，但腳和尾巴不動，長相由系統字型決定。
- 「減少動態效果」不會讓寵物停下。
- 外掛停止時，狀態列保留最後的文字，點了也不會換動物。
- Orca 外掛只能開啟聊天所在的工作區，無法選取特定對話。同一工作區內等待中的聊天 Agent 各自計數，但只停一次，順序以等最久的對話為準。每個等待中的終端機仍各停一次。
- 桌面版 Orca 若無法切換到終端機，外掛會嘗試開啟所在的工作區。若也無法開啟，就繼續前往下一個。
- 啟動時讀取設定失敗會沿用原始預設值，計數照常。儲存失敗時選擇可能無法保留。
- 「剛完成」在啟動後第一次掃描完成前，數字後面會加「+」，只代表下限。
- 它表示的是忙碌程度，不是完成進度。
- 沒有面板、音效或通知。
- 只在 Windows 上驗證過。
- 讀取失敗或最後一次讀取已超過 60 秒時，數字會換成「無法讀取」。
- 外掛使用系統的 emoji，支援 11 種語言。

</details>

## 開發

開發時可用 `orca plugin dev load <資料夾>`，讓 Orca 在檔案變更時自動重新載入。執行測試需要 Node 20 以上版本。

<details>
<summary><strong>開發文件</strong></summary>

- [架構（僅英文）](docs/architecture.md)：讀取與儲存的內容、計數方式、Orca 外掛 API 的限制、狀態列的寫入程式、程式結構與開發命令。
- [驗證（僅英文）](docs/verification.md)：測試結果、突變檢查、寬度、呼叫量的量測，以及尚未驗證的部分。
- [實機測試步驟（僅英文）](docs/live-test.md)、[與 Orca 狀態的比對（僅英文）](docs/compare-with-orca.md)、[Orca 原始碼中的未解問題（僅英文）](docs/section8-findings.md)、[範圍計畫（僅繁體中文）](docs/plan.md)、[圖片來源](docs/assets.md)。

</details>

## 授權

[MIT](LICENSE)
