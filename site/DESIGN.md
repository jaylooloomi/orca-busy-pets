# Busy Pets landing page

The enlarged track uses inline whale, sauropod and wave drawings. The 14 px emoji bar below it shares the same position and counts. The eight slider stops cover each speed and pet tier. The 24-hour count is sample data.

Pages publishes only index.html. It contains all eleven translations, system fonts, inline SVG and local JavaScript. A shared grid cell measures inactive translations (visibility hidden) alongside each visible label. The language button opens a floating listbox. Selection updates the URL without navigating and saves the locale locally when storage is available. The URL language overrides the saved choice, then the browser locale. Reduced motion starts the demo paused.

Run from the repository root with Node 24 and Python 3:

    node --test site/tests/track.test.mjs
    python -m pip install playwright
    python -m playwright install chromium
    python site/tests/layout.py

The browser test reads the plugin strings from src/i18n.js using Node. It compares each locale with English at six viewport widths, using up to three tabs at a time. When changing the plugin catalog, update the corresponding status and tooltip templates in the page too.
