[繁體中文](README.zh-TW.md) · [Install](#install)

# Busy Pets

**How many agents are working? Is anyone waiting for you?** Glance at Orca’s bottom status bar without switching screens. The pets swim faster as more agents work, and the item switches to a warning color when anyone is waiting.

[![Busy Pets shows working and waiting agent counts in Orca's status bar. Watch the full demo.](docs/media/busy-pets-en.webp)](docs/media/busy-pets-en.mp4)

Select the preview for a 25-second silent UI demo. This is a simulation, not a screen recording.

## Install

Run this command on the computer running Orca 1.4.260 or later. Busy Pets has been tested only on Windows.

```sh
orca plugin install jaylooloomi.busy-pets --catalog community
```

Busy Pets is an independent community plugin, not an official Orca product. Community listings pass automated checks without human review.

If Orca requests approval for the background worker, review the permissions below and run the command Orca prints ending in `--approve <fingerprint>`. Look for the whale in the bottom bar.

### Install from source

```sh
git clone https://github.com/jaylooloomi/orca-busy-pets.git
orca plugin validate orca-busy-pets
orca plugin install ./orca-busy-pets
```

## In Orca

![Two whales in the status bar](docs/media/real-pets.png)

**Live capture** from Orca 1.4.322 on Windows with 14 agents working. Only the pets are shown here. By default the status text follows your computer’s language.

| Action | What you see |
| --- | --- |
| **Hover** | `Waiting on you 0 · Working 6 · Just done 18 · Press to switch pets` |
| **Press** | Visit waiting agents, longest wait first. Press again for the next. Chats open their workspace. If no stop is available, switch 🐋 ⇄ 🦕. |

“Just done” covers the last 24 hours and excludes agents in bot home directories. You can also use **Busy Pets: switch pet** in the command palette.

[Try Busy Pets in your browser](https://jaylooloomi.github.io/orca-busy-pets/)

<a href="https://jaylooloomi.github.io/orca-busy-pets/"><img src="docs/media/site-en.png" alt="Busy Pets demo with two whales, 23 agents working and none waiting" width="480"></a>

## More agents, more pets

| Working | Pets |
| --- | --- |
| 0–9 | 1　🐋 |
| 10–49 | 2　🐋🐋 |
| 50–100 | 3　🐋🐋🐋 |
| 101–500 | 4　🐋🐋🐋🐋 |
| 501+ | 5　🐋🐋🐋🐋🐋 |

At zero working agents the pet rests. At 1, 5, 10, 15 and 20 working agents the step interval falls to 1000, 750, 500, 350 and 250 ms respectively. The bar updates at most four times a second. Pets wrap from left to right when they reach the edge.

## Settings

In Orca Settings, open Busy Pets. Choose **Pet** (whale or sauropod) or **Language** (Automatic follows the system, or pick one of 11 languages). **Pause animation** stops steps while counts keep updating. Turn off **Show pet** for counts alone. Changes apply immediately. Switching pets also updates the saved choice, including while hidden.

## Privacy

**No network requests or logs.** Busy Pets doesn’t control agents. Orca’s approval prompt lists broader access than the plugin uses.

- `workspace:read` lists local workspaces. Workspace IDs stay in memory for navigation. Folder paths identify bot homes and are discarded.
- `agent:read` gives the plugin agent status. It keeps terminal IDs, states and state start times in memory only. It skips titles, tasks, session IDs and terminal text.
- `settings:own` reads and saves only this plugin’s preferences through Orca.
- `workspace:write` focuses waiting terminals and opens workspaces for chats or when terminal focus fails. This also allows renaming workspaces, hiding projects, opening files and running built-in commands. Busy Pets uses none of those extra actions. Typing in or closing terminals requires a separate permission it does not request.

<details>
<summary>Known limits and Windows test coverage</summary>

- After Orca restarts, agents it restored from disk can be counted until they report.
- A closed pane's agent stays counted until the next read: within 5 seconds while anything is counted, within 30 seconds when nothing is.
- A workspace that returns 50 agent rows adds a "+" to the counts (for example "3+"), because the real total may be higher. Finished rows fill those 50 rows too.
- Agents on other computers (SSH, a paired Orca server) are not counted.
- Automatic language follows the computer's system language, not Orca's own setting. The translations are not checked by native speakers.
- The pet is an emoji in text: it moves, but its legs and tail do not, and it looks as your system font draws it.
- "Reduce motion" does not stop the pet.
- If the plugin stops, the bar keeps its last text, and a press does nothing.
- Orca can open a chat’s workspace but cannot select a specific chat through the plugin API. Waiting chats in one workspace count individually and share one stop, ordered by the oldest chat. Each waiting terminal has its own stop.
- If desktop terminal focus fails, Busy Pets tries that workspace. If it cannot open, the next stop is tried.
- If settings cannot be read at startup, counting continues with the original defaults. A failed save may prevent a change from sticking.
- "Just done" carries a "+" until the first sweep of inactive workspaces has finished after start.
- It measures how busy the agents are, not how far along they are.
- There is no panel, sound or notification.
- Verified on Windows only.
- **Unable to read** replaces the counts if reading fails or the last reading is over 60 seconds old.
- The plugin uses system emoji and supports 11 languages.

On Windows with Orca 1.4.322, we saw two whales with 14 agents working. With two agents waiting, the bar showed a warning and three presses visited the first, second and first agent. The sauropod stayed selected after a worker restart. All four settings appeared. Pausing and resuming worked, as did hiding and restoring the pet. Pressing the item opened the workspace of a waiting chat agent. Choosing a pet or language from the menus, three or more pets and a full Orca restart still need live testing.

</details>

<details>
<summary>Developer documents</summary>

Use `orca plugin dev load <folder>` for automatic reloads. Tests require Node 20 or later.

- [Architecture (English only)](docs/architecture.md): what is read and kept, how the counts are made, Orca's API limits, the status bar writer, the code layout and the development commands.
- [Verification (English only)](docs/verification.md): the test run, mutant checks, pet widths, call measurements, and what is not verified.
- [Live test steps (English only)](docs/live-test.md), [comparison with Orca's states (English only)](docs/compare-with-orca.md), [open questions from Orca's source (English only)](docs/section8-findings.md), [scope plan (Traditional Chinese only)](docs/plan.md), [images and their origin](docs/assets.md).

</details>

**License** · [MIT](LICENSE)
