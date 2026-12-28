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

**Live capture** from Orca 1.4.322 on Windows with 14 agents working. Only the pets are shown here. The status text follows your computer’s language.

| Action | What you see |
| --- | --- |
| **Hover** | `Waiting on you 0 · Working 6 · Just done 18` |
| **Press** | 🐋 Whale ⇄ 🦕 Sauropod. Position, speed and counts stay the same. |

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

Only working agents set the pace. At zero the pet rests. With 1–2 working it moves one step per second, with 3–5 it moves twice a second, and with 6 or more it moves four times a second. Pets wrap from left to right when they reach the edge.

## Privacy

**No network requests, disk writes or logs.** Busy Pets doesn’t control agents. Orca’s approval prompt lists broader access than the plugin uses.

- `workspace:read` lists local workspaces. Folder paths identify bot homes and are discarded.
- `agent:read` gives the plugin agent status. It keeps terminal IDs, states, state start times and your pet choice in memory only. It skips titles, tasks, session IDs and terminal text.

<details>
<summary>Known limits and Windows test coverage</summary>

- After Orca restarts, agents it restored from disk can be counted until they report.
- A closed pane's agent stays counted until the next read: within 5 seconds while anything is counted, within 30 seconds when nothing is.
- A workspace that returns 50 agent rows adds a "+" to the counts (for example "3+"), because the real total may be higher. Finished rows fill those 50 rows too.
- Agents on other computers (SSH, a paired Orca server) are not counted.
- The text follows the computer's system language, not Orca's own setting. The translations are not checked by native speakers.
- The pet is an emoji in text: it moves, but its legs and tail do not, and it looks as your system font draws it.
- "Reduce motion" does not stop the pet.
- If the plugin stops, the bar keeps its last text, and a press does nothing.
- The pet you chose is not saved: after a restart, the whale comes back.
- "Just done" carries a "+" until the first sweep of inactive workspaces has finished after start.
- It measures how busy the agents are, not how far along they are.
- There is no panel, no sound, no notification, and no click to jump to an agent.
- Verified on Windows only.
- **Unable to read** replaces the counts if reading fails or the last reading is over 60 seconds old.
- The plugin uses system emoji and supports 11 languages.

We tested Busy Pets on Windows with Orca 1.4.322 and saw two whales with 14 agents working. We haven’t yet observed an agent waiting, three or more pets, or a full Orca restart in live testing.

</details>

<details>
<summary>Developer documents</summary>

Use `orca plugin dev load <folder>` for automatic reloads. Tests require Node 20 or later.

- [Architecture (English only)](docs/architecture.md): what is read and kept, how the counts are made, Orca's API limits, the status bar writer, the code layout and the development commands.
- [Verification (English only)](docs/verification.md): the test run, mutant checks, pet widths, call measurements, and what is not verified.
- [Live test steps (English only)](docs/live-test.md), [comparison with Orca's states (English only)](docs/compare-with-orca.md), [open questions from Orca's source (English only)](docs/section8-findings.md), [scope plan (Traditional Chinese only)](docs/plan.md), [images and their origin](docs/assets.md).

</details>

**License** · [MIT](LICENSE)
