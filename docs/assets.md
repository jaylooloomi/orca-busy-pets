# 圖片來源與授權 / Asset origin and licence

| 檔案 File | 內容 Content | 來源 Origin | 授權 Licence |
|---|---|---|---|
| `docs/media/cover.png`, `status.png` | 市集圖片，示意圖，不是螢幕截圖 / Marketplace pictures, illustrations and not screen captures | 以影片原始檔的寵物圖、外掛文字和 Windows emoji 字型繪製 / Rendered from the video source artwork, the plugin's text and the Windows emoji font | [MIT](../LICENSE) |
| `docs/media/bar-*.png` | 狀態列示意圖 / Status bar illustrations | 以外掛文字和 Windows emoji 字型繪製 / Rendered from the plugin's text with the Windows emoji font | [MIT](../LICENSE) |
| `docs/media/busy-pets-*.mp4`, `busy-pets-*.webp` | 0.2.0 示範影片與預覽，無聲的模擬動畫，不是螢幕錄影 / Demo videos and previews for 0.2.0: a silent simulation, not a recording | 由 `docs/media/source/busy-pets-video` 產生，圖案與網站相同 / Rendered from `docs/media/source/busy-pets-video`, with the website's drawings | [MIT](../LICENSE) |
| `docs/media/real-*.png` | 實機截圖 / Live captures | Windows, Orca 1.4.322 | [MIT](../LICENSE) |

## 重新產生示範影片 / Rendering the demo videos

- `art.svg`：鯨魚、長頸龍和波浪，複製自 `site/index.html`。換圖只改這個檔案。 / The whale, sauropod and wave, copied from `site/index.html`. Change the drawings only here.
- `index.html`：畫面與時間軸。數字、狀態列文字和每步間隔直接取自 `src/`，設定名稱取自 `orca-plugin.json`。 / The scenes and timeline. Counts, status bar text and step times come from `src/`, setting names from `orca-plugin.json`.
- `render.py`：需要 Python 3、Playwright（Chromium）和 ffmpeg，執行方式寫在檔案開頭。 / Needs Python 3, Playwright (Chromium) and ffmpeg; usage is at the top of the file.

影片的文字使用 Windows 內建的 Segoe UI、Cascadia Mono、Yu Gothic UI 與 Noto Sans TC，儲存庫沒有附帶字型。
The text uses fonts installed with Windows (Segoe UI, Cascadia Mono, Yu Gothic UI, Noto Sans TC); no font is in the repository.

## 狀態列圖案 / Status bar pets

狀態列的 🐋 與 🦕 是文字 emoji，由系統字型畫出，外掛沒有附帶它們的圖。
The status bar's 🐋 and 🦕 are text emoji drawn by the system font; the plugin ships no image of them.

不使用 Nyan Cat 或其他外掛的圖（計畫書第 5 節）。
No Nyan Cat or other plugin artwork is used (plan section 5).
