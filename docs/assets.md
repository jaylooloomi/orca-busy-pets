# 圖片來源與授權 / Asset origin and licence

| 檔案 File | 內容 Content | 來源 Origin | 授權 Licence |
|---|---|---|---|
| `assets/cat-sheet.png` | 小貓的連續圖（睡覺 2 格、散步／小跑／衝刺各 4 格、「！」標記 1 格）。4 欄 × 5 列，每格 48×48 像素。 Cat sprite sheet: sleep (2 frames), walk, trot and sprint (4 each), and the "!" mark (1). 4 columns × 5 rows, 48×48 px per frame. | 原創。由 `tools/make-sprite.mjs` 以程式直接畫出每一個像素（形狀由幾何圖形組成），沒有使用任何第三方圖片、字型或 AI 生成的素材。 Original. Every pixel is drawn in code by `tools/make-sprite.mjs`. No third-party images, fonts or generated artwork were used. | 尚未決定。本專案目前沒有 LICENSE 檔，權利由專案擁有者保留，授權條款需由擁有者確認後再補上。 Not yet chosen. The repository has no LICENSE file yet; the owner holds the rights and must choose the terms before any redistribution. |
| `assets/orca-sheet.png` | 小虎鯨的連續圖，格式與小貓相同（睡覺 2 格、慢游／快游／衝刺各 4 格、「！」標記 1 格）。4 欄 × 5 列，每格 48×48 像素。擁有者已核可。 Little orca sprite sheet in the cat sheet's format: sleep (2 frames), slow swim, fast swim and dash (4 each), and the "!" mark (1). 4 columns × 5 rows, 48×48 px per frame. Approved by the owner. | 原創。由 `tools/make-orca-sprite.mjs` 以程式直接畫出每一個像素（形狀由曲線和幾何圖形組成），依虎鯨的一般外形特徵設計，沒有描摹或使用任何第三方圖片、角色、標誌（包括 Orca 的標誌）、字型或圖像生成模型的素材。產生器的程式碼由 AI 程式助理撰寫。 Original. Every pixel is drawn in code by `tools/make-orca-sprite.mjs` from curves and simple shapes, based on the general look of the animal. No third-party images, characters, logos (including Orca's own), fonts or image-model output were traced or used. The generator code was written by an AI coding assistant. | 尚未決定。本專案目前沒有 LICENSE 檔，權利由專案擁有者保留，授權條款需由擁有者確認後再補上。 Not yet chosen. The repository has no LICENSE file yet; the owner holds the rights and must choose the terms before any redistribution. |

**目前沒有任何地方顯示這兩張圖。** 外掛只剩狀態列項目，而 Orca 的狀態列只接受文字和內建圖示。圖和產生器保留下來，供日後使用。
**Nothing shows these two sheets now.** The plugin is only a status bar item, and Orca's status bar takes only text and built-in icons. The sheets and their generators are kept for later use.

狀態列的 🐋 與 🐈 是文字 emoji，由系統字型畫出，外掛沒有附帶它們的圖。
The status bar's 🐋 and 🐈 are text emoji drawn by the system font; the plugin ships no image of them.

不使用 Nyan Cat 或其他外掛的圖（計畫書第 5 節）。
No Nyan Cat or other plugin artwork is used (plan section 5).

重新產生圖片：`node tools/make-sprite.mjs`、`node tools/make-orca-sprite.mjs`（不需要安裝套件）。
To regenerate: `node tools/make-sprite.mjs`, `node tools/make-orca-sprite.mjs` (no packages needed).
