# 實機測試步驟 / Live test steps

These steps need the owner's own Orca. A short run on 4d99ed7 covered some of them (section 4). The plan (section 7, step 3)
requires the owner to approve the permissions first.

The plugin is now only a status bar item (the owner decided on 2026-12-28); sections 0 to 3 are for this version.
Section 4 is the record of a run of an earlier version that still had a panel. 外掛現在只有狀態列項目；第 4 節是舊版（還有面板）的紀錄。

## 0. Before you start

- The plugin asks for: `workspace:read`, `agent:read`, `settings:own`, `workspace:write`, execution `trusted-worker`, three
  events (`agent.status.changed`, `workspace.created`, `workspace.removed`), one status bar item and two commands
  (`busy.switchPet` and the item’s `busy.press`). `orca plugin inspect <dir>` prints the same list. There is no panel.
- Check out the commit you want to test into a fresh folder, so the test copy cannot change while you
  watch it: `git clone --branch <branch> https://github.com/jaylooloomi/orca-busy-pets.git <clean-dir>`.

## 1. Load (owner approval needed)

```
orca plugin dev load <clean-dir> --json          # exits 3 and prints a fingerprint
orca plugin dev load <clean-dir> --approve <fingerprint> --json
orca plugin dev request <clean-dir> busy.state --json   # the counts behind the status bar
```

Only run the `--approve` line with the fingerprint Orca printed, after the owner says yes.

## 2. Criteria to check live

For a safe waiting state, open two local **terminal** agents with interactive questions enabled. In each, a few seconds apart, ask “Use your interactive question tool to ask me to pick tea or coffee. Wait for my answer. Do not run commands or change files.” Leave both prompts open and verify Orca marks them waiting or blocked. A plain text reply may just finish. Press three times and expect oldest, newest, oldest. Run the switch command while they wait and verify the pet changes. Dismiss the prompts. Run the switch-only checks below with no waiting agents.

For chat navigation, repeat the interactive question in two chats in one local workspace and one chat in a second workspace. Verify that all three count, while presses alternate between the two workspaces, starting with the oldest wait. Orca may leave another tab selected. A waiting terminal in either workspace should have its own stop. Dismiss the prompts when finished.

In Settings → Busy Pets, change the pet and language, pause with agents working and check the counts still change. Turn off Show pet and check counts alone. Restore the defaults and compare a saved pet across worker and app restarts.

| Check | Steps | Pass when |
|---|---|---|
| No panel | Look through Orca's sidebar tabs. | There is no Busy Pets tab. |
| Count matches Orca | Start one agent that works. Compare the status bar with the agents in Orca's own sidebar. Repeat with one blocked agent (needs input). | Working and waiting counts match Orca's sidebar, and `busy.state` gives the same numbers. |
| Update within 2 s | Stop or start an agent while watching the status bar with a stopwatch. | The number changes within 2 s of the change in Orca. |
| Two projects | Start agents in two different projects. | The total counts both projects. |
| Default pet | Load the plugin and look at the status bar. | `🐋∿∿∿∿∿∿∿∿∿∿∿` comes first, then the counts, with no "Busy Pets:" prefix. |
| Press, asleep | With 0 working, press the item. Press again. | 🦕 within about a quarter of a second, then 🐋. The numbers do not change. |
| Press, during a run | Hold 1 or more working agents and press the item. | The other pet is in the same place and goes on at the same speed. |
| Press, keyboard | Move the focus to the item with Tab, then press Enter. | The pet changes. |
| Command palette | Run "Busy Pets: switch pet". | The pet changes. |
| Tooltip | Point at the item. | It shows counts and the current press action in the selected language. |
| Restart | Switch to the sauropod. Restart Orca, or `orca plugin restart <plugin-key>` (owner's OK needed). | 🦕 remains selected in Settings and on the bar. |
| Steps | Observe 1, 5, 10, 15 and 20 working agents when available, with a stopwatch or a count of the moves. | About 1000, 750, 500, 350 and 250 ms per step, at most 4 a second, right to left. Record the observed rate; the timer is not exact. |
| Still | Hold 0 working but 1 or more waiting. | The pet is still and the item keeps its warning tone. |
| Light and dark | Switch Orca's theme. | The text and both pets are readable in both. |
| Language | Choose Automatic and compare the text with the system language. | It follows the system, also when Orca's own language differs (architecture.md, "Limits of Orca's plugin API"). |
| Reduced motion | Turn on "Reduce motion" in Windows. | Known limit: the pet keeps moving, because the worker cannot read this setting. Record what you see. |
| Read failure, stale reading, backoff | Not forced live. Do not stop the plugin or make Orca slow in the owner's Orca. | "unable to read" shows, never 0. Covered by tests; recorded as not verified live. |
| Limit: restored agents (architecture.md, "Limits of Orca's plugin API") | Quit Orca with agents working, start it again, and watch the status bar for 2 minutes. Compare with the sidebar after each minute. | Not a fail if the count runs high until each agent reports. Record how long it lasts and what the sidebar showed. |
| Limit: closed pane (architecture.md, "Limits of Orca's plugin API") | Close one working agent's pane. Start a stopwatch. | The count drops within 5 s while anything is counted. If it takes longer, record it; it is a limit, not a fail. |
| Git worktree with an identity (review F1) | Start one agent in a git worktree (not a folder). Watch the count with a stopwatch. | The count changes within 2 s. Orca's event names the raw workspace id, while the list uses `identity:<key>`; this checks that the plugin maps one to the other. |
| Limit: worker stopped (architecture.md, "Limits of Orca's plugin API") | Not run. Stopping or disabling the plugin is a change to the owner's Orca. | What Orca does to the text when a plugin stops is not verified. |
| Counts beside Orca's states (read-only, no load needed) | Run `node tools/compare-with-orca.mjs --runs 3` while agents are working. It reads `orca worktree ps --json` and prints only counts. | Plugin working and waiting match the visible workspaces' agent states in each run. Chat agents with no terminal are included. |

## 3. Unload

```
orca plugin dev unload <clean-dir> --json        # or by key: local.busy-pets
```

Or disable it: `orca plugin disable local.busy-pets --json`. Delete the clean folder after the test.

## 4. Results of an earlier version with a panel: live test of 4d99ed7 (Orca 1.4.322, Windows, 77 workspaces)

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
- This earlier run had no waiting agents. Section 5 records a later run with two.
- Light theme.
- Reduced motion.
- The animation stopping when the panel is hidden.
- The count after an Orca restart (restored rows).
- Identity-worktree updates were not named separately in the report; treat them as not verified live.
- Stale-reading and backoff behaviour under a real slow host (covered by tests only).

## 5. Owner’s live test passed at 0c80171 on Orca 1.4.322

- With two agents waiting, the status bar showed the warning tone.
- Three presses focused the first waiting agent, then the second, then the first again.
- An idle press switched pets.
- The sauropod remained selected after a worker restart.

## 6. Owner’s settings test at 0c80171 through 75f8e36

All four settings appeared. Pause stopped the pet and turning it off resumed animation. Turning Show pet off left counts alone and turning it on restored the pet. The owner did not select a pet or language from the menus.

## 7. Chat test at fa44c7c

Two chat agents waited in two workspaces and the plugin counted both. The owner pressed the item and reported that the waiting workspaces opened. No screenshot was taken.

**Still awaiting live verification**

- fallback after terminal focus fails, pet and language menu selections, a full Orca restart and the shorter hover hint;
- keyboard activation and the command palette;
- the real step rate under Orca's load;
- what Orca does to the status bar text when the plugin stops.
