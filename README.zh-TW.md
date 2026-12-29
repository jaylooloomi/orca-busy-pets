[English](README.md) · [安裝](#安裝)

# Busy Pets（忙碌小寵物）

**同時跑很多 Agent，瞄一眼 Orca 底部的狀態列，就知道幾個在工作、幾個在等你回覆。** 不必開面板或切換畫面。工作中的 Agent 越多，寵物游得越快。只要有 Agent 在等你，狀態列上的項目就會變成警示色。

[![忙碌小寵物在 Orca 狀態列顯示工作中和等待回覆的 Agent 數量。點開觀看完整示範。](docs/media/busy-pets-zh-TW.webp)](docs/media/busy-pets-zh-TW.mp4)

點選預覽觀看 25 秒無聲介面示範。畫面為模擬動畫，並非實際螢幕錄影。

## 安裝

請在執行 Orca 1.4.260 以上版本的電腦上執行以下命令。忙碌小寵物目前只在 Windows 上測試過。

```sh
orca plugin install jaylooloomi.busy-pets --catalog community
```

忙碌小寵物是社群開發的外掛，並非 Orca 官方產品。社群目錄中的外掛只經過自動檢查，未經人工審查。

如果 Orca 要求核准背景程式，請先確認下方的權限，再執行 Orca 顯示的命令，結尾是 `--approve <fingerprint>`。安裝後就能在底部狀態列看到鯨魚。

### 從原始碼安裝

```sh
git clone https://github.com/jaylooloomi/orca-busy-pets.git
orca plugin validate orca-busy-pets
orca plugin install ./orca-busy-pets
```

## 在 Orca 中的樣子

![兩隻鯨魚，14 個工作中，0 個等你](docs/media/real-zh.png)

**實機截圖**：Windows 上的 Orca 1.4.322，當時有 14 個 Agent 正在工作。預設狀態列文字會跟著電腦的系統語言切換。

| 操作 | 狀態列上的變化 |
| --- | --- |
| **滑鼠移上去** | `等我回覆 0・進行中 6・剛完成 18 · 按一下換動物` |
| **點一下** | 從等最久的終端機開始，逐次切換到下一個等待中的 Agent。都無法前往時，切換 🐋 鯨魚 ⇄ 🦕 長頸龍。 |

「剛完成」只計入過去 24 小時內完成的 Agent，不含 bot 家目錄裡的 Agent。也可以在命令面板執行「忙碌小寵物：換動物」。

[在瀏覽器試玩 Busy Pets](https://jaylooloomi.github.io/orca-busy-pets/)

<a href="https://jaylooloomi.github.io/orca-busy-pets/"><img src="docs/media/site-zh-TW.png" alt="Busy Pets 互動示範，兩隻鯨魚在游，23 個 Agent 工作中，沒有人等你回覆" width="480"></a>

## 越忙，寵物越多

| 工作中 | 寵物數 |
| --- | --- |
| 0–9 | 1　🐋 |
| 10–49 | 2　🐋🐋 |
| 50–100 | 3　🐋🐋🐋 |
| 101–500 | 4　🐋🐋🐋🐋 |
| 501+ | 5　🐋🐋🐋🐋🐋 |

只有工作中的 Agent 會影響寵物數量和速度。沒有工作時，寵物停在原地。工作數達到 1、5、10、15、20 時，每步間隔依序為 1000、750、500、350、250 毫秒，狀態列每秒最多更新四次。游到最左邊後，寵物會從右邊再出現。

## 設定

在 Orca 設定中開啟 Busy Pets。**Pet** 選鯨魚或長頸龍，**Language** 自動跟隨系統或指定 11 種語言之一。開啟 **Pause animation** 會暫停游動，計數照常。關閉 **Show pet** 只顯示數字和文字。變更立即生效。點擊換動物或使用命令也會更新同一份設定，重啟後仍保留。

## 隱私與權限

**不連網，也不寫記錄檔。** 外掛不會控制 Agent。Orca 核准畫面列出的權限範圍比外掛實際使用的更廣。

- `workspace:read` 讀取本機工作區清單。資料夾路徑只用來辨識 bot 的家目錄，用完就丟棄。
- `agent:read` 讀取 Agent 狀態。終端機編號、狀態、狀態開始時間只保留在記憶體中。不讀取標題、任務、工作階段編號或終端機文字。
- `settings:own` 透過 Orca 讀寫本外掛的偏好設定。
- `workspace:write` 用來切換到等待中的終端機。此權限也能開啟或重新命名工作區、隱藏專案、開啟檔案和執行內建命令，外掛不會使用這些額外功能。輸入文字或關閉終端機所需的另一項權限並未申請。

<details>
<summary>已知限制與 Windows 實測範圍</summary>

- Orca 重新啟動後，從磁碟還原的 Agent 可能在它們回報前就被計入。
- 關閉窗格後，那個 Agent 會一直計入，直到下一次讀取：有東西被計入時最多 5 秒，沒有時最多 30 秒。
- 一個工作區回傳 50 列時，數字後面會加「+」（例如「3+」），因為實際數目可能更多；已完成的列也佔這 50 列。
- 其他電腦上的 Agent（SSH 或配對的 Orca 伺服器）不計入。
- 自動模式下，文字跟隨電腦的系統語言，不跟隨 Orca 自己的語言設定。翻譯未經母語人士審校。
- 寵物是文字裡的 emoji：會移動，但腳和尾巴不動，長相由系統字型決定。
- 「減少動態效果」不會讓寵物停下。
- 外掛停止時，狀態列保留最後的文字，點了也不會換動物。
- 沒有終端機編號的聊天 Agent 仍會計入。點擊時會略過這些 Agent 及無法聚焦的窗格。此功能需要桌面版 Orca。
- 啟動時讀取設定失敗會沿用原始預設值，計數照常。儲存失敗時選擇可能無法保留。
- 「剛完成」在啟動後第一次掃描完成前，數字後面會加「+」，只代表下限。
- 它表示的是忙碌程度，不是完成進度。
- 沒有面板、音效或通知。
- 只在 Windows 上驗證過。

- 讀取失敗或最後一次讀取已超過 60 秒時，數字會換成「無法讀取」。
- 外掛使用系統的 emoji，支援 11 種語言。

在 Windows 上使用 Orca 1.4.322 實測，14 個 Agent 工作時看到了兩隻鯨魚。兩個 Agent 等你回覆時，狀態列顯示警示色，連按三次依序前往第一個、第二個，再回到第一個。重啟外掛背景程序後，選擇的長頸龍仍然保留。設定頁面、同時出現三隻以上的寵物及完整重啟 Orca 尚待實測。

</details>

<details>
<summary>開發文件</summary>

開發時可用 `orca plugin dev load <資料夾>` 讓 Orca 在檔案變更時自動重新載入。執行測試需要 Node 20 以上版本。

- [架構（僅英文）](docs/architecture.md)：讀取與儲存的內容、計數方式、Orca 外掛 API 的限制、狀態列的寫入程式、程式結構與開發命令。
- [驗證（僅英文）](docs/verification.md)：測試結果、突變檢查、寬度、呼叫量的量測，以及尚未驗證的部分。
- [實機測試步驟（僅英文）](docs/live-test.md)、[與 Orca 狀態的比對（僅英文）](docs/compare-with-orca.md)、[Orca 原始碼中的未解問題（僅英文）](docs/section8-findings.md)、[範圍計畫（僅繁體中文）](docs/plan.md)、[圖片來源](docs/assets.md)。

</details>

**授權** · [MIT](LICENSE)
