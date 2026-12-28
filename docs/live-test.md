# 實機測試步驟 / Live test steps

These steps need the owner's own Orca. A short run on 4d99ed7 covered some of them (section 4). The plan (section 7, step 3)
requires the owner to approve the permissions first.

## 0. Before you start

- The plugin asks for: `workspace:read`, `agent:read`, execution `trusted-worker`, a panel, three
  events (`agent.status.changed`, `workspace.created`, `workspace.removed`) and one status bar item.
  `orca plugin inspect <dir>` prints the same list. The status bar item no longer declares the `bot` icon, so
  its text carries the status bar cat instead; no capability, event or permission was added.
- Check out the commit you want to test into a fresh folder, so the test copy cannot change while you
  watch it: `git clone --branch busy-pets-v1 https://github.com/jaylooloomi/orca-busy-pets.git <clean-dir>`.

## 1. Load (owner approval needed)

```
orca plugin dev load <clean-dir> --json          # exits 3 and prints a fingerprint
orca plugin dev load <clean-dir> --approve <fingerprint> --json
orca plugin open local.busy-pets --panel busy-pets --json
```

Only run the `--approve` line with the fingerprint Orca printed, after the owner says yes.

## 2. Criteria to check live

| Plan criterion | Steps | Pass when |
|---|---|---|
| 1. Count matches Orca | Start one agent that works. Compare the panel with the agents in Orca's own sidebar. Repeat with one blocked agent (needs input). | Working and waiting counts match Orca's sidebar. |
| 1. Update within 2 s | Stop or start an agent while watching the panel with a stopwatch. | The number changes within 2 s of the change in Orca. |
| 2. Two projects | Start agents in two different projects. | The total counts both projects. |
| 3. Speeds look different | Use 0, 2, 4 and 6 working agents. | Sleep, walk, trot and sprint are visibly different. |
| 4. Hidden stops animation | Switch the sidebar to another tab, or close it. | The cat stops moving; the status bar still updates. |
| 5. Light and dark | Switch Orca's theme. | The cat and text are readable in both. |
| 6. Reduced motion | Turn on "Reduce motion" in Windows (Settings → Accessibility → Visual effects → Animation effects off). Reopen the panel. | The panel cat is still; numbers still update. The status bar cat keeps moving: the worker cannot read this setting, so it moves even with reduced motion on. Record what you see. |
| 7. Read failure | Hard to force live. Try to disconnect a remote host or stop Orca's status service while the panel is open. | "unable to read" shows, never 0. Not verified if it cannot be forced. |
| Status bar | Look at the status bar item. | Text matches the panel's numbers (the track `🐈·····` comes first, then the counts, with no "Busy Pets:" prefix; the tooltip keeps the name). |
| Status bar cat steps | Hold 1–2 working agents for 20 s, then 3–5, then 6 or more, with a stopwatch or a count of the cat's moves. | About 1, 2 and 4 steps a second, at most 4 a second. Still with 0 working. Record the observed rate; the timer is not exact. |
| Status bar cat still | Hold 0 working but 1 or more waiting. | The cat is still and the status bar keeps its warning tone. |
| Status bar cat legs | Look at the cat in the status bar. | Not a pass criterion: its legs do not move, because Orca's status bar takes only text and built-in icons. The panel's cat does move. |
| Limit: restored agents (README "Limits") | Quit Orca with agents working, start it again, and watch the panel for 2 minutes. Compare with the sidebar after each minute. | Not a fail if the count runs high until each agent reports. Record how long it lasts and what the sidebar showed. |
| Limit: closed pane (README "Limits") | Close one working agent's pane. Start a stopwatch. | The count drops within 5 s while anything is counted. Record the time. If it takes longer, record it; it is a limit, not a fail. |
| Limit: status bar language | Start Orca with Traditional Chinese, and look at the status bar before opening the panel. | The computer's system language until the panel opens, then Orca's language. "loading" is neutral, not red. |
| Stale reading (review M2) | Not forced live. If the status bar stops changing for more than a minute while agents change, note it. | The panel shows "unable to read" after 60 s with no update. Not verified live if it cannot be forced. |
| Git worktree with an identity (review F1) | Start one agent in a git worktree (not a folder), with the panel open. Watch the count with a stopwatch. | The count changes within 2 s. Orca's event names the raw workspace id, while the list uses `identity:<key>`; this checks that the plugin maps one to the other. |
| Watchdog and backoff (review F4, F5) | Not forced live. Do not stop the plugin or make Orca slow in the owner's Orca. | Covered by tests (stale reading, backoff, in-flight bound). Recorded as not verified live. |
| Limit: worker stopped (review F4, README "Limits") | Not run. Stopping or disabling the plugin is a change to the owner's Orca. | Recorded as a limit: the status bar keeps its last text. What Orca does to it when a plugin stops is not verified. |
| Counts beside Orca's states (read-only, no load needed) | Run `node tools/compare-with-orca.mjs --runs 3` while agents are working. It reads `orca worktree ps --json` and prints only counts. | Plugin working and waiting match the visible workspaces' agent states in each run. Chat agents with no terminal are included. |
| Limit: blank panel (README "Limits") | Only if the owner has turned off `experimentalPluginIsolatedFrames`. Do not change that setting for this test. | Recorded as a known limit; no change to the owner's settings. |

## 3. Unload

```
orca plugin dev unload <clean-dir> --json        # or by key: local.busy-pets
```

Or disable it: `orca plugin disable local.busy-pets --json`. Delete the clean folder after the test.

## 4. Results: live test of 4d99ed7 (Orca 1.4.322, Windows, 77 workspaces)

The owner approved this test. It ran from a separate dev folder (not this repository's worktree), which was
not changed by the review work. The results below are the ones recorded by whoever ran the live test on 2026-12-28 (not by the code reviewer);
they are copied here, not re-run. The plugin was **not** unloaded after the test: the owner chose to keep
4d99ed7 running. The report's recommendation to unload was not followed. The copy Orca runs is therefore
4d99ed7; the later commits (ef3c5e8 and the L4 revert) are not loaded.

**Verified live**

- Counts equalled `orca worktree ps` at every check (3 working / 0 waiting, 6 / 0, 7 / 0).
- Three agent starts and stops reached the plugin 0.2 to 0.3 s after Orca's own list showed them.
- The panel ran in Orca's real frame, in dark theme, in Traditional Chinese, showing trot and sprint.
- The status bar matched the panel.
- No log lines were written.

**Not verified live**

- Orca's CPU load: it varied as much with the plugin off as on, so the load result is inconclusive.
- A waiting agent (blocked or waiting counts above 0 in Orca).
- Light theme.
- Reduced motion.
- The animation stopping when the panel is hidden.
- The count after an Orca restart (restored rows).
- Identity-worktree updates were not named separately in the report; treat them as not verified live.
- Stale-reading and backoff behaviour under a real slow host (covered by tests only).

## 5. Status bar cat (not run live yet)

The status bar cat is in this change and has not been run in the owner's Orca. Its checks are in section 2
(status bar rows above). What the tests and mock runs cover, and what they do not:

- Covered by tests (`orca plugin test`, 97 tests): text in both languages and its length, the step rates
  (measured with real timers), no timer or call while asleep, loading, unable to read or stale, one frame in
  flight, failure and rate-limit pauses, a late frame not overwriting newer counts or an error, the position kept
  across changes, frames carrying only `id` and `text`, and deactivate stopping everything.
- Mock host, 20 s per state, frames per minute (ceiling in brackets): sleeping 0 (no timer); walking 57 (60);
  trotting 117 (120); sprinting 228 (240). Full updates stay at about 12 a minute while agents are counted (the
  5 s re-read), as before this change.
- Not verified: how the real Orca status bar draws the 🐈 and the track width; the real step rate under Orca's
  load; reduced motion (expected to be ignored by the status bar cat, by design); what Orca does to the status bar
  text when the plugin stops.

## 6. Choice of pet and the little orca (not run live yet)

Run these only after the owner has approved loading this version. No capability, event or permission was added.

| Check | Steps | Pass when |
|---|---|---|
| Default | Load the plugin for the first time and open the panel. | The cat is chosen; the status bar shows 🐈. |
| Change | Choose 小虎鯨 / Little orca. | The panel shows the orca in the sea at once, and the status bar shows 🐋 within a second, with the same numbers. |
| Keyboard | Press Tab until the choice has a ring, then the left and right arrow keys. | The pet changes and the ring stays visible. |
| Direction | Hold 1 or more working agents and look at the status bar. | 🐋 moves the way it faces: right to left. |
| Speeds | Use 0, 2, 4 and 6 working agents with the orca. | 睡覺 / 慢游 / 快游 / 衝刺, as fast as the cat. |
| Waiting | Have one agent wait for you. | The "!" is over the orca's head, on the side it faces. |
| Themes, 320 px | Switch between light and dark, with the sidebar at its narrowest. | The choice is whole and the orca is easy to see in the water. |
| Reduced motion | As in section 2, row 6, with the orca. | The panel's orca is still. |
| Reopen | Choose the orca, close the panel, open it. | Still the orca. |
| Worker restart, panel open | `orca plugin restart <plugin-key>` (owner's OK needed). | The panel keeps the orca; the status bar is back to 🐋 within about a second of the first reading. |
| Worker restart, panel closed | The same with the panel closed. | Known limit: 🐈 until the panel is opened, then 🐋. |
| Orca restart | Choose the orca, wait 10 s, quit Orca and start it. | The panel opens with the orca. The status bar shows 🐈 until then (known limit). |

Not verified: all of the above in a real Orca. That `localStorage` lasts across an Orca restart comes from Orca's
`docs/reference/plugin-authoring.md` ("`localStorage` and IndexedDB persist per plugin") and `plugin-isolated-frames.md` (partition
`persist:orca-plugin-<key>`, cleared on uninstall). The installed 1.4.322 build contains the same partition name, with isolated frames on by default.
