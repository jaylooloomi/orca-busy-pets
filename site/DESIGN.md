# Busy Pets landing page: design

The page is one file, `index.html`: eleven languages, system fonts, inline SVG and local JavaScript. It requests nothing.

## The idea

The page is the sea and the visitor sinks through it. The headline is in the sky, the pets swim at the surface, Orca's status bar closes the first screen, and each later section lies in deeper water behind a wave.

The signature is the weather. Calm is a blue day. When an agent waits, the sky and the waves turn to sunset, so the warning is understood before it is read. Replying to the last waiting agent brings the day back. The weather is ours; the bar is not. It shows what Orca shows: a neutral dark bar whose waves and text turn amber, as in `docs/media/bar-en.png`.

We refuse: rows of equal cards with icons, gradients as decoration, and marks on land or animals other than the whale and the sauropod.

## Colour

| Token | Job |
| --- | --- |
| `--sky`, `--w1` to `--w3` | Sky and the three waves of the first screen |
| `--d1` to `--d4` | Deeper water, one per section |
| `--whale`, `--dino` | The pets. Whale blue also fills the slider |
| `--lime` | The sauropod's belly. Copy button, hover and focus on deep water |
| `--amber` | Someone waits, in the scene and the panel. Never used for anything else |
| `--orca`, `--orca-ink`, `--orca-warn` | Orca's status bar: its background, its text and its warning text |
| `--ink`, `--paper` | Text and the two white panels |

The dark scheme is the same sea at night and follows the system. Text meets WCAG AA in all four combinations (light or dark, calm or waiting); the layout test measures it.

## Type and shape

System fonts, with Segoe UI first and each Chinese, Japanese and Korean page on its own system face. Headings use weight 900, body text 400, labels 700. Controls are bubbles: circles and pills. Panels have a 26 px radius.

## Pets and motion

The large pets are our own drawings and swim along a line of `~` strokes, dipping into the front wave. Each pet of the tier keeps its own place and the water streams past, like a camera that swims along, so every pet can be seen whole at any moment and any width; more pets means smaller pets. The water moves one cell in exactly the time the plugin's pet needs for one step, so the pace in the sea is the pace in the bar. The bar below shows the plugin's text, stepping cell by cell and wrapping at the end.

The pets on the scale grow to full size as they scroll into view and never leave their tile.

Everything stops when nobody works, when paused, or when the pet is hidden. Bubbles rise where the sea is pressed. Six seconds in, if the demo is untouched, one sample agent starts waiting; this happens once. With reduced motion the demo starts paused, nothing animates and that scene does not run.

## Icons

One family on a 24 unit grid: a 2 unit round stroke (up to 3.6 for simple marks), arrowheads curved like a whale's tail, `~` for lines, bubbles for boxes and dots. They must read at 16 px and always sit beside a label or an accessible name.

Install dives into a wave. Copy is two bubbles; copied has a check and a small bubble. Pause is two upright waves and play is a fin. The globe has a wave for an equator. The menu arrow is a tail. GitHub is a branch of bubbles. Going to an agent, switching pets and replying are wave arrows. An agent is a wave when working, flat water when idle and a speech bubble when waiting. The pet choice uses an outline whale and sauropod.

To add one, add `<symbol id="i-name">` and use it with the class `i`.

## States

Every control has hover, focus, pressed and, where it applies, open, chosen, disabled, copied and failed. Pause is disabled when nothing moves. If the clipboard is blocked, the command is selected and the button says Ctrl+C. Controls are at least 44 px high.

## Languages

Each `[data-copy]` cell holds all eleven translations and shows one, so the longest reserves the room and nothing moves. `.reserve` does the same for text that changes while the demo runs. Icons live inside the label so both stay centred. The language list is fixed over the page. The address decides the language, then the saved choice, then the browser.

The English text in the HTML is only what shows before the script runs. Edit `TXT` and the HTML together.

## Facts

The slider stops are the first count of every pace and pet tier. Agents, minutes and the 24-hour count are samples, and the page says so. Reply stands for answering the agent in Orca; the plugin itself never replies. The rules in `#track-rules`, the counts, the hover text and both press hints must match `src/`; the tests compare them.

## Checks

Run from the repository root with Node 24 and Python 3:

    node --test site/tests/track.test.mjs
    python -m pip install playwright
    python -m playwright install chromium
    python site/tests/layout.py

The layout test takes about a minute. Add words to run only the checks whose names contain them, for example `python site/tests/layout.py contrast`.

After a visible change, renew `docs/media/site-en.png` and `docs/media/site-zh-TW.png` (1440x900, two agents waiting, after one press) and their alt text in both READMEs.
