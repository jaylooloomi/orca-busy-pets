<h1 align="center">🐋 Orca Busy Pets</h1>

<p align="center"><img src="docs/media/readme-hero.png" width="900" alt="Orca Busy Pets plugin concept art showing a whale and a dinosaur alongside working and waiting agent counts."></p>

<p align="center">
  <b>How many agents are working? Is anyone waiting for you?</b><br>
  Orca Busy Pets is a community plugin for <a href="https://orca.dev">Orca</a>. A small pet lives in the status bar and swims faster as more agents work. When an agent needs you, the item changes color, and one press takes you there.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <a href="https://orca.dev/plugins/jaylooloomi/orca-busy-pets"><img src="https://img.shields.io/badge/version-0.2.1-informational" alt="version 0.2.1"></a>
  <a href="https://orca.dev/plugins/jaylooloomi/orca-busy-pets"><img src="https://img.shields.io/badge/Orca%20community-listed-brightgreen" alt="Listed in the Orca community catalog"></a>
  <a href="src"><img src="https://img.shields.io/badge/tests-231%20passing-brightgreen" alt="231 tests passing"></a>
  <a href="#more-agents-more-pets"><img src="https://img.shields.io/badge/pets-%F0%9F%90%8B%20%C2%B7%20%F0%9F%A6%95-b3301e" alt="Pets: whale and sauropod"></a>
  <a href="#settings"><img src="https://img.shields.io/badge/languages-11-c98a2b" alt="11 languages"></a>
  <a href="#privacy-and-permissions"><img src="https://img.shields.io/badge/network%20requests-none-637e64" alt="No network requests"></a>
  <img src="https://img.shields.io/badge/platform-Windows-lightgrey" alt="Tested on Windows">
  <img src="https://img.shields.io/badge/Orca-1.4.260%2B-black" alt="Orca 1.4.260 or later">
  <a href="README.zh-TW.md"><img src="https://img.shields.io/badge/lang-%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87-green" alt="繁體中文"></a>
</p>

<p align="center"><a href="#install"><b>Install</b></a> · <a href="https://jaylooloomi.github.io/orca-busy-pets/">Try it in your browser</a> · <a href="#why-busy-pets">Why use it</a> · <a href="#how-to-use-it">How to use it</a> · <a href="#settings">Settings</a> · <a href="#what-has-been-tested">Test results</a></p>

<p align="center">
  <a href="docs/media/busy-pets-en.mp4"><img src="docs/media/busy-pets-en.webp" width="900" alt="Animated preview: a whale swims in the status bar beside the working and waiting counts, the item turns amber when an agent waits, and one press opens the agent that waited longest. Click to watch the full demo."></a><br>
  <sub>▶ Click for the full 30-second silent demo. This is a simulation, not a screen recording.</sub>
</p>

> **Available in the [Orca community catalog](https://orca.dev/plugins/jaylooloomi/orca-busy-pets)** · Independent plugin, not an official Orca product. Community listings pass automated checks without human review.

## Why Busy Pets?

**When many agents run at once, the hard part is noticing the one that stopped to ask you something.** Busy Pets keeps the answer in the status bar, so you don't have to open a panel or switch screens to check.

| What you get | How it works |
| --- | --- |
| **See how busy it is** | The pet swims faster as more agents work, and more pets appear from 10 agents up. |
| **Know when you're needed** | The item switches to a warning color as soon as Busy Pets sees an agent waiting for you. |
| **Get there in one press** | Press the item to visit waiting agents, longest wait first. |
| **Real numbers, always visible** | The working and waiting counts sit next to the pet. Hover to add what finished in the last 24 hours. |
| **Make it yours** | Pick a whale or a sauropod, choose from 11 languages, pause the animation or hide the pet. |
| **Nothing leaves your computer** | No network requests and no logs. |

## Install

You need Orca 1.4.260 or later. Busy Pets has been tested only on Windows.

```sh
orca plugin install jaylooloomi.busy-pets --catalog community
```

1. Run the command on the computer running Orca.
2. If Orca asks for approval, review the [permissions](#privacy-and-permissions), then run the command it prints ending in `--approve <fingerprint>`.
3. Look for the whale in the bottom bar.

<details>
<summary><strong>Install from source</strong></summary>

```sh
git clone https://github.com/jaylooloomi/orca-busy-pets.git
orca plugin validate orca-busy-pets
orca plugin install ./orca-busy-pets
```

</details>

## How to use it

<p align="center">
  <img src="docs/media/bar-en.png" width="720" alt="Three Orca status bar states: two whales with 14 agents working, an amber warning with 2 agents waiting, and a sauropod with 6 agents working"><br>
  <sub>What the status bar item looks like. Drawn at high resolution with the plugin's own text and the Windows emoji font; not a screen capture.</sub>
</p>

| Action | What happens |
| --- | --- |
| **Glance** | Read how many agents are working and how many are waiting for you. |
| **Hover** | See `Waiting on you 0 · Working 6 · Just done 18 · Press to switch pets`. |
| **Press while someone waits** | Go to the agent that has waited longest. Press again for the next one. Chat agents open their workspace. |
| **Press at any other time** | Switch 🐋 ⇄ 🦕. This also happens if no waiting agent can be opened. |
| **Command palette** | Run **Busy Pets: switch pet**. |

“Just done” covers the last 24 hours and excludes agents in bot home directories.

<p align="center">
  <a href="https://jaylooloomi.github.io/orca-busy-pets/"><img src="docs/media/site-en.png" width="720" alt="Busy Pets browser demo: two whales swim under an amber sky with 10 agents working and 2 waiting, and one press has opened Agent B, which has waited longest"></a><br>
  <sub><a href="https://jaylooloomi.github.io/orca-busy-pets/">Try Busy Pets in your browser</a>, no installation required</sub>
</p>

## More agents, more pets

Only working agents affect the number of pets and their speed.

| Working | Pets | One step every |
| --- | --- | --- |
| **0** | 🐋 | Resting |
| **1–4** | 🐋 | 1000 ms |
| **5–9** | 🐋 | 750 ms |
| **10–14** | 🐋🐋 | 500 ms |
| **15–19** | 🐋🐋 | 350 ms |
| **20–49** | 🐋🐋 | 250 ms (fastest) |
| **50–100** | 🐋🐋🐋 | 250 ms |
| **101–500** | 🐋🐋🐋🐋 | 250 ms |
| **501+** | 🐋🐋🐋🐋🐋 | 250 ms |

## Settings

Open Busy Pets in Orca Settings. Changes apply immediately and are kept.

| Setting | Choices |
| --- | --- |
| **Pet** | 🐋 Whale (default) or 🦕 Sauropod. Switching from the status bar updates this too. |
| **Language** | Automatic (default, follows your computer), English, 简体中文, 繁體中文, 한국어, 日本語, Español, Français, Português, Русский, Türkçe, Deutsch |
| **Pause animation** | Keeps the pet still while the counts keep updating. Off by default. |
| **Show pet** | Turn off to show the counts alone. On by default. |

## Privacy and permissions

**No network requests or logs.** Busy Pets doesn't control agents. Orca's approval prompt lists broader access than the plugin uses.

| Permission | What Busy Pets does with it |
| --- | --- |
| `workspace:read` | Lists local workspaces. Workspace IDs stay in memory for navigation. Folder paths identify bot homes and are discarded. |
| `agent:read` | Reads agent status. Terminal IDs, states and state start times stay in memory only. It skips titles, tasks, session IDs and terminal text. |
| `settings:own` | Reads and saves only this plugin's preferences through Orca. |
| `workspace:write` | Focuses waiting terminals, and opens workspaces for chats or when terminal focus fails. |

`workspace:write` also allows renaming workspaces, hiding projects, opening files and running built-in commands. Busy Pets uses none of those. Typing in or closing terminals requires a separate permission it does not request.

## What has been tested

Tested on Windows with Orca 1.4.322. macOS and Linux have not been tested.

| Area | Result |
| --- | --- |
| Two whales with 14 agents working | ✅ Seen live |
| Warning color, and pressing through two waiting agents in turn | ✅ Seen live |
| Opening the workspace of a waiting chat agent | ✅ Seen live |
| Pet choice kept after the plugin's worker restarts | ✅ Seen live |
| Pausing and resuming, hiding and showing the pet | ✅ Seen live |
| Choosing a pet or language from the settings menus | ⏳ Not yet tested live |
| Three or more pets, and a full Orca restart | ⏳ Not yet tested live |

<details>
<summary><strong>Known limits</strong></summary>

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

</details>

## Development

Use `orca plugin dev load <folder>` for automatic reloads. Tests require Node 20 or later.

<details>
<summary><strong>Developer documents</strong></summary>

- [Architecture (English only)](docs/architecture.md): what is read and kept, how the counts are made, Orca's API limits, the status bar writer, the code layout and the development commands.
- [Verification (English only)](docs/verification.md): the test run, mutant checks, pet widths, call measurements, and what is not verified.
- [Live test steps (English only)](docs/live-test.md), [comparison with Orca's states (English only)](docs/compare-with-orca.md), [open questions from Orca's source (English only)](docs/section8-findings.md), [scope plan (Traditional Chinese only)](docs/plan.md), [images and their origin](docs/assets.md).

</details>

## License

[MIT](LICENSE)
