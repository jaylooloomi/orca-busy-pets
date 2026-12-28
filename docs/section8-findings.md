# 第 8 節待確認問題：查證結果 / Section 8 open questions: findings

Sources are stablyai/orca on GitHub (`main`, fetched during this work) plus the Orca 1.4.322 install
the owner uses (`resources/plugins/types/orca-host.d.ts`, `resources/app.asar`). The line numbers are
for the `main` copy; 1.4.322 may differ. Nothing here was checked live in the owner's Orca.

## 1. Bot chats: do they appear in `workspace.list` and `agents.list`?

**Could not settle from source.** What the source does show:

- `workspace.list` builds its rows from `worktree.list`, `repo.list` and `folderWorkspace.list`
  (`src/main/plugins/workers/host-api/plugin-host-workspace-list.ts`, lines 186–190). A chat appears
  there only if Orca lists it as a workspace or folder.
- `agents.list({ workspaceId })` returns only the status rows whose `worktreeId` equals that
  workspace (`src/main/plugins/workers/host-api/plugin-workspace-projection.ts`, lines 172–181).
  An agent with no workspace is therefore counted in no workspace total.
- `agent.status.changed` reports `workspaceId: null` for a pane Orca cannot tie to a workspace
  (`src/main/plugins/events/plugin-agent-status-event.ts`, line 34).

Consequence: a cross-workspace total is a lower bound. Agents with no workspace are not counted.
This is a gap that the plugin cannot detect. **Not verified live.**

## 2. Subagents: are they listed as separate agents?

**Could not settle from source.** What the source does show:

- Each `agents.list` row comes from one status row per pane, after dropping rows with
  `providerSessionOnly` (`plugin-workspace-projection.ts`, lines 172–181). Rows are keyed by pane,
  not by subagent.
- `agent.status.changed` carries an optional `mainAgent` object with its own `state`
  (`plugin-host-api.md`, event table; `src/main/plugins/events/plugin-agent-status-event.ts`, lines 27–38). This suggests
  the top-level `state` may describe a subagent when one is running. Which one is reported was not
  determined.
- Subagent transcripts are excluded from Agent Session History (`plugin-host-api.md`, `agent.listSessions`).

Plugin behaviour: counts follow what `agents.list` returns, so a subagent is counted only if Orca
lists it as its own row. **Not verified live.**

## 3. Does `agent.status.changed` cover every workspace, or only the focused one?

**Every workspace, from source.** The forwarder emits for each status payload it receives, with no
focus filter (`src/main/plugins/runtime/plugin-runtime-binding.ts`, lines 180–215, emit at line 210).
The status snapshot it reads is the hook server's full list, not the focused workspace's
(`plugin-runtime-binding.ts`, lines 119–127). The payload's `workspaceId` may be null (see 1).

The plugin therefore subscribes to the event and also reconciles every 5 s, so a missed event is
corrected. **Not verified live.**

## 4. Is per-workspace polling fast enough for 2 s with many workspaces?

**Partly answered; the timing is not measured.**

- `workspace.list` returns at most 500 rows (`src/shared/plugins/workers/plugin-host-api-workspace-methods.ts`,
  line 18; `plugin-host-workspace-list.ts`, lines 188 and 228–236). It sets `truncated` when rows are
  cut. The worker treats a truncated list as unreadable, so it never shows a partial total.
- `agents.list` returns at most 50 rows per workspace (`src/shared/plugins/workers/plugin-host-api-panel-methods.ts`,
  line 35; `plugin-workspace-projection.ts`, line 181). **It has no `truncated` flag.** A workspace with
  more than 50 agent rows would be undercounted silently. The plugin cannot detect this.
- The worker makes one `workspace.list` call and then one `agents.list` per local workspace, in parallel.
  Events are debounced 200 ms. Timing with many workspaces was not measured here.

## 5. `hostId: null`

Plugin host API doc: `hostId` is "the host a row records (`local`, `ssh:…`, `runtime:…`), or null
when it records none, as for a project-group folder on this machine" (`plugin-host-api.md`,
`workspace.list`). The plugin counts `null` as local, as the doc describes.

## Summary

| Question | Answer | Status |
|---|---|---|
| Bot chats counted? | Only if they have a listed workspace. Otherwise not counted. | Lower bound. Not verified live. |
| Subagents separate? | Unknown from source. | Not verified live. |
| Events cover all workspaces? | Yes, from source. | Not verified live. |
| 2 s with many workspaces? | Caps: 500 workspaces, 50 agents each (silent). Timing not measured. | Not verified live. |
| `hostId: null` | Local, per the doc. | From doc. |
