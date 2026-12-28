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

## 3. Unload

```
orca plugin dev unload <clean-dir> --json        # or by key: local.busy-pets
```

Or disable it: `orca plugin disable local.busy-pets --json`. Delete the clean folder after the test.
