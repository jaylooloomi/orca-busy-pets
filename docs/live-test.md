# 實機測試步驟 / Live test steps (not run yet)

These steps need the owner's own Orca. They have **not** been run. The plan (section 7, step 3)
requires the owner to approve the permissions first.

## 0. Before you start

- The plugin asks for: `workspace:read`, `agent:read`, execution `trusted-worker`, a panel, three
  events (`agent.status.changed`, `workspace.created`, `workspace.removed`) and one status bar item.
  `orca plugin inspect <dir>` prints the same list.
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
| 6. Reduced motion | Turn on "Reduce motion" in Windows (Settings → Accessibility → Visual effects → Animation effects off). Reopen the panel. | The cat is still; numbers still update. |
| 7. Read failure | Hard to force live. Try to disconnect a remote host or stop Orca's status service while the panel is open. | "unable to read" shows, never 0. Not verified if it cannot be forced. |
| Status bar | Look at the status bar item. | Text matches the panel's numbers. |
| Limit: restored agents (README "Limits") | Quit Orca with agents working, start it again, and watch the panel for 2 minutes. Compare with the sidebar after each minute. | Not a fail if the count runs high until each agent reports. Record how long it lasts and what the sidebar showed. |
| Limit: closed pane (README "Limits") | Close one working agent's pane. Start a stopwatch. | The count drops within 5 s while anything is counted. Record the time. If it takes longer, record it; it is a limit, not a fail. |
| Limit: status bar language | Start Orca with Traditional Chinese, and look at the status bar before opening the panel. | English until the panel opens, then Traditional Chinese. "loading" is neutral, not red. |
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
