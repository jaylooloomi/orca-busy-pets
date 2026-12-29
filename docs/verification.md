# Verification

## 0.2.0

Run `orca plugin validate .`, `orca plugin check .`, `orca plugin test .`, `node --test site/tests/track.test.mjs` and `python site/tests/layout.py`. Mocked workers exercise oldest-first rotation, focus failure and fallback, saved preferences, live changes and failed reads. The site checks compare timing and layout across all eleven languages. The [owner’s live test](live-test.md) at 0c80171 confirmed the warning tone, rotation between two waiting agents, idle switching and persistence after a worker restart. The owner also verified all four settings were visible and both toggles worked at 0c80171 through 75f8e36. Chat navigation and terminal fallback are covered by mocks only.

## Earlier verification records

What has been checked, how, and what has not. The user-facing summary is in the [README](../README.md); the design is in
[architecture.md](architecture.md). Most of what follows is simulated. Only the live results below come from Orca itself.

## Live status

- **Commit 4243995 (main), owner's Orca 1.4.322 on Windows:** seen live: both pets (🐋 and 🦕), press to switch, the
  three counts in the hover text, and equal counts.
- Two whales were seen live with 14 agents working. Three or more pets and a full Orca restart remain unverified.
- **Earlier commit 4d99ed7** (it still had a panel): a short live test in Orca 1.4.322 passed for counts, update time,
  motion and the status bar. See [live-test.md](live-test.md), section 4.
- Not run in Orca: what happens to the status bar text when the plugin's worker stops, and the restored-agents and
  closed-pane limits as timed events (the steps are in [live-test.md](live-test.md)).

## Commands run on this commit

Run from the repository root on 4243995 (`git rev-parse --short HEAD`):

- `orca plugin validate .`: ok.
- `orca plugin check .`: ok. No components panels or custom editors to check.
- `orca plugin test .`: 218 tests in 29 suites, all pass (8 test files, Node 24).

The test files and what they cover:

- `src/i18n.test.ts`: the table, the language matching and the length limits in every language.
- `src/tooltip.test.ts`: the three counts and their wording in every language, the minimum flag, the 24-hour window, bot
  homes, the reader's gate and what it keeps.
- `src/sweep.test.ts`: one sweep of N workspaces, steady-state calls, a change of activity gives one read, removal, a
  failed read, an event during the sweep, bot homes, the 24-hour edge with no call.
- `src/hover.test.ts`: late answers with idle and working agents, and a rename that sends nothing.
- `src/track.test.ts`, `src/worker.test.ts`, `src/pets.test.ts`: the tier at each boundary (0, 1, 9, 10, 49, 50, 100,
  101, 500, 501, 9999 and above), in the number and in the text; the track lengths (12, 14, 15, 16 and 20 cells) and the even
  spacing; the wrap, one full lap of each track; a tier change in the middle of a lap, with the place kept; the wave
  character and that Orca's cleaning keeps it; the bar text at five pets within 64 units in every language.
- `src/pets.test.ts` (16 tests): no panel in the manifest; the item's press runs the one command; the orca by default;
  a press to the sauropod and back while asleep, during a run at each speed, while loading and while unreadable; a press
  during a live call and during a pause; quick presses keep the 250 ms gap; counts and tone unchanged and nothing read by
  a press; the orca again after a restart; a timed-out call does not bring the old pet back.
- `src/worker.test.ts`, `src/timing.test.ts`: the writer (step rates, every call with the newest state, the gap, one
  live call, a host that never answers, always rejects or always answers late, `retryAfterMs` of 1 ms, 5 s and 10 minutes,
  changes during a live call and during a pause, no call and no timer while loading, asleep, unreadable or stale, and
  deactivate at each stage).
- 15 tests set the computer's clock back or forward by an hour while the plugin runs. Gaps, pauses, re-reads and speeds
  do not change. The item can show "unable to read" for a few seconds, until the next read.
- The counting and reading tests share one fixture (`src/test-fixtures.ts`) with Orca's real shapes: identity list ids
  that differ from the raw event id, folder rows, chat agents with no terminal, and a status that stays stale for 1 s.
  They cover: chat agents with no terminal counted (working, blocked, waiting); an inactive workspace never read on a full
  read; speed thresholds 0/1/2/3/5/6; read failure and one retry; a truncated list; the 50-row cap (done rows included);
  remote workspaces excluded; each workspace counted from its own rows; a continuous event stream still updating within
  the bounded wait; end to end, idle to working to blocked to done within 2 s, in a cached workspace and in a previously
  inactive one; an event read only for its own workspace; a folder event; the reconcile timer re-armed after a publish;
  the reconcile timer correcting without an event; a workspace removed event; a stale reading turned to "unable to read"
  by the watchdog; a request made during a read not lost; a host call that never settles giving up, a backoff with no new
  call, and the in-flight bound; loading not shown as an error; the call bound (idle and active); and a worker that leaves
  a timer running failing with a message.

Not run here: `orca plugin dev load` and `orca plugin install` on the owner's Orca. Those change the owner's installed
plugins, so they were not run from this work.

## Mutant checks

A mutant is one deliberate fault put into a scratch copy of the code (never into the repository). Each one should make at
least one test fail.

- Before the wave character was changed (not repeated for it): no tiers (7 tests fail), `>=` at the boundaries (4), pets
  stacked on one cell (10), five-pet waves 12 instead of 15 (3), no wrap (7), tier not in the text (7), one-pet track
  length at every tier (9), the worker stepping on a 12-cell track (1, the lap test), the place reset on a tier change
  (1, the place test). Each one fails at least one test.
- Pet table, default, press and how a press reaches the writer: fourteen mutants, each failing at least one test in
  `src/pets.test.ts` or the writer tests, before the two-pet change. Not repeated since.
- Reading (F1 to F5, then a second set M1, L1, L2, L3 and L4, and the 1 s read gap): each revert fails at least one test.
  The same suite passes 69 of 69 unmutated. This count is from that review round; it is not repeated for this commit.

## Pet widths

Measured in headless Edge at 11 px, with Orca's interface font stack (`"Geist", -apple-system, BlinkMacSystemFont,
"Segoe UI", sans-serif`), using the Geist file that Orca ships. This is a scratch page outside the repository; it is not a
check inside Orca.

- 🐋 and 🦕 are 15.1094 px each, and the same width at every position of every track (1 to 5 pets).
- The wave `∿` (U+223F SINE WAVE) is not in Geist. On the Windows computer measured it is drawn from the fallback font
  Cambria: 7.5625 px, the same as Cambria alone. `~` is 5.7656 px.
- Track widths with `∿` for 1 to 5 pets: 98.2344, 120.9063, 136.0000, 151.1094 and 188.8750 px (with `~`: 78.3906,
  99.2500, 114.3594, 129.4531 and 161.8125 px). The same at every position.
- Other computers may draw `∿` from another font, so its width may differ. The two pets stay equal as long as their emoji
  are the same width in that font.
- 🐬, 🐧 and 🦖 measured narrower than 🐋 in an earlier font stack, so they are not in the pet table.
- Five pets: the bar text at the largest counts (9999+, every language, every position) is at most 59 UTF-16 units,
  against Orca's limit of 64. The pixel width of the 2- to 5-pet tracks was not measured; only the 12-cell track was.

## Status bar calls per minute

Mock host, real timers. Each row is measured over 40 s (walk, trot, sprint) or 240 s (failure rows) after a 3 s warm-up,
in a scratch copy of the plugin. The ceiling is in brackets.

| State | Status bar calls per minute |
|---|---|
| Walking (1 working) | 58.5 (60) |
| Trotting (3 working) | 118.5 (120) |
| Sprinting (6 working) | 229.4 (240) |
| Host never answers (6 working) | 2.5 over 4 min; the steady pause is 30 s after a 4 s timeout, about 2 a minute. 11 calls were still unanswered at the end |
| Host always rejects (1 working) | 2.7 over 4 min |
| Host always answers late (5 s, 6 working) | 2.5 over 4 min |

The rates sit a little under the ceiling because of timer drift. Unanswered calls are the host's: the plugin has given
them up and no longer waits for them.

Hover text: seven steady working agents at sprint speed, 40 s after a 3 s warm-up, mock host: 229.4 calls a minute
before the hover text (main), 229.5 after. The hover text adds no call of its own.

## Calls to Orca, 77 local workspaces

Measured over 65 s with real timers (`workspace.list` plus `agents.list`):

| Case | bae5487 (before) | This version |
|---|---|---|
| Idle, nothing live | about 936 per minute | about 2 per minute (one list every 30 s) |
| 5 agents working in 5 of the 77 | about 936 per minute | about 72 per minute (one list plus up to 5 reads every 5 s) |
| Steady events 300 ms apart, 1 of the 77 working | not measured | about 120 per minute (65 lists and 65 reads in 65 s, at most one read a second); 416 per minute with the read gap set to 0 |

In this version the idle window had 3 calls in 65 s, which includes the first read, and the active window had 13 lists
and 65 reads (78 calls, 72 per minute). The per-minute figures are the steady state. An event burst adds one list and one
read for the workspace it names. A timed-out call adds nothing while its backoff lasts.

## Comparison with Orca's own states

`tools/compare-with-orca.mjs` (see [compare-with-orca.md](compare-with-orca.md)) reads `orca worktree ps --json` and prints
only counts. In this version 3 of 3 live runs and the synthetic fixture agreed on working and waiting counts (earlier
versions: 5 of 5 live runs). It checks the counting, not the plugin's host calls.

## Not verified

- The real status bar, drawing 🐋 and 🦕 on a computer other than the owner's. The widths above are from a headless page.
- Three or more pets, chat workspace navigation, terminal fallback, selecting a pet or language in Settings and a full Orca restart.
- What Orca does to the status bar text when the plugin stops.
- Other Orca versions. The source reading in [architecture.md](architecture.md) is not re-checked against each release.
- The translations, by native speakers.
- Worker tests use real timers and could be flaky under heavy load.
