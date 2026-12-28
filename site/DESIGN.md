# Busy Pets landing page: design note

**Subject.** A small animal swimming in a thin status bar. The page is the bar: the first screen is a live copy of the plugin's track, true to size (14 px monospace, one row) and driven by the same rules.

**Type.** System fonts only (no webfont, no licence to track). Sans for text, monospace for the bar so every track has the same width.

**Colour.** Paper and ink, with one sea-teal accent (#0a6670 on paper, #7fd0d6 on dark). The warning colour (#7a4300 / #f2bd6a) is used only for the waiting count, as Orca uses its warning tone. Contrast was not measured with a tool yet (see the report).

**Layout.** One column, 58 rem wide at most, left-aligned text, tables for the tiers. No cards, no gradients, no shadows, no imagery.

**Motion.** The pet moves only while the page is visible and the system does not ask for reduced motion. Speed comes from the plugin's rule (src/busy-logic.js, CAT_STEP_MS).

**Refusals.** No logo or Orca imagery. No invented users, ratings or measured benefits. No external requests, no tracking, no framework.

**Rules to keep.** Pet names: 鯨魚 and 長頸龍 in Chinese, orca and sauropod in English. Tiers and speeds must match `site/tests/track.test.mjs`.
