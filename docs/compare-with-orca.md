# Read-only comparison with Orca's own agent states

`tools/compare-with-orca.mjs` is a check, not part of the plugin. It runs the plugin's own reader
(`src/reader.js`, `createReader`, and `src/counts.js`) over `orca worktree ps --json` through a small adapter, then
prints only counts beside Orca's own agent states. It prints no workspace names, ids, paths, titles
or prompts. It never writes to Orca.

```
node tools/compare-with-orca.mjs                          # runs `orca worktree ps --json` now
node tools/compare-with-orca.mjs --runs 5 --gap-ms 10000  # repeat, one JSON line per run
node tools/compare-with-orca.mjs --input tools/fixtures/worktree-ps.synthetic.json
```

Exit code 0 when every run agrees, 1 otherwise. `tools/fixtures/worktree-ps.synthetic.json` has the
same key shape as the real output, with invented values, so the script can be tried without Orca.

## The gate, and why it is not `liveTerminalCount`

The plugin reads `agents.list` only for workspaces whose status is not `inactive`.

Earlier versions gated on `liveTerminalCount > 0`. That skips chat-mode agents, which have no terminal.
Orca's own status for a workspace comes from its agent rows, not from its terminals. Source, Orca
`main` (fetched during this work):

- `plugin-host-workspace-list.ts:105-107`: the plugin's `status.state` is `row.status`, and
  `terminalCount` is `row.liveTerminalCount`.
- `runtime-worktree-agent-rows.ts:235-249`: each agent row that is fresh and not `done` sets the
  workspace status: `working` for a working row, `permission` for any other state (blocked or
  waiting). Fresh means `isFreshNonDoneAgentStatus` (`agent-status-freshness.ts:43`).
- `runtime-worktree-agent-rows.ts:260`: a fresh working row moves the workspace to `working` whether
  or not the agent has a terminal.
- `runtime-worktree-status-projection.ts:231-239`: without a fresh row, the status is `active` when the
  workspace has a live pty, and `inactive` otherwise.
- `agent-status-freshness.ts:5` and `:80`: a row is fresh when it is not `restoredUnconfirmed` and was
  seen within 30 minutes, or when it is owned by a structured host.

So a workspace with a fresh working, blocked or waiting agent cannot be `inactive`. The only way to be
`inactive` with such a row is a row that is stale (quiet for more than 30 minutes, not structured-owned)
or restored and unconfirmed. Orca's own status ignores both of those.

Evidence from the owner's machine (read-only, counts only): 77 local workspaces. 72 are `inactive`,
and none of their agent rows is working or waiting. 2 are `active`, with one done row between them.
3 are `working`, each with a working chat agent and no terminal. The snapshot holds 68 agent rows in
all: 65 done and 3 working. Every working agent was in a `working` workspace, so the gate skips none of
them.

## What the adapter does

- `workspace.list` answers each `worktree.ps` row as `{ id, hostId, status: { state, unread,
  terminalCount, lastActivityAt } }`. The `id` is the listed id, as Orca's `pluginWorkspaceId` gives it:
  `identity:<key>` for a non-folder row with an identity key, else the raw `worktreeId` (review F1; the
  adapter used the raw id before, so it did not exercise the event-id path).
- `agents.list` answers each row's `agents` (first 50) as `{ terminalId, state, ... }`.
  A chat agent (has `orcaSessionId`) has `terminalId: null`. A terminal agent is keyed by its pane key,
  because `worktree.ps` does not carry the terminal id.

## What it proves, and what it does not

It proves that the plugin's counting and gate give the same working and waiting totals as Orca's agent
states in the workspaces the gate reads, on the data it is given.

It does **not** prove:

- that the plugin's host calls return these same rows. The adapter stands in for `workspace.list` and
  `agents.list`. The real calls were not made through the plugin.
- that `worktree.ps` and `agents.list` list the same agents. `agents.list` drops `providerSessionOnly`
  rows, which `worktree.ps` does not show, so the comparison cannot see them.
- anything about agents with no workspace (`workspaceId: null`). Neither side can count them.
- the host of any row. `worktree ps` fills in `local`, so the adapter cannot see a `null` host. Folder rows
  are answered with `hostId: null`, as `workspace.list` reports them (`executionHostId ?? null`), so the
  null-host rule is exercised, but the comparison cannot check that Orca's folder host is really null. A
  remote folder whose host Orca does not record is the known limit (architecture.md, "Limits of Orca's plugin API"). Agreement here
  therefore proves nothing about the host rule.
- the H1 case in full. A stale row in a workspace that is `active` or `working` for another reason
  is counted by `agents.list` but not by Orca's sidebar. The comparison reports this case as
  `workingOrWaitingHiddenByGate` only for `inactive` workspaces; it does not measure the stale-row
  difference inside a visible workspace. The owner's snapshot had none.
- the 50-row cap. The adapter applies it, but Orca's real list may differ.
- live behaviour. The owner's Orca was not loaded or changed.

## Results

Five live runs, 10 s apart, on the owner's machine (counts only):

| Run | Plugin working | Plugin waiting | Orca working (visible) | Orca waiting (visible) | Orca done | Hidden by gate | agents.list calls | Agree |
|---|---|---|---|---|---|---|---|---|
| 1–5 | 3 | 0 | 3 | 0 | 65 | 0 | 5 | yes |

Each run saw 77 local workspaces and 0 remote ones. Status counts: `working` 3, `active` 2, `inactive` 72.
The fixture run gave 1 working and 1 waiting, with one remote workspace excluded, and agreed.

This snapshot had no blocked or waiting agents. A [later live test](live-test.md) at 0c80171 confirmed
the warning tone and focus rotation with two waiting agents.

Fourth round (after the L4 revert, folder rows answered with hostId null): 3 live runs over 76 local rows, 0 remote; visible working 8, waiting 0, done 65; all 3 agree. The synthetic fixture agrees too. This comparison cannot test the host rule: worktree ps fills in the host, so the agreement says nothing about folder hosts.

## Just finished: the third count, and the sweep

The tool also compares the "just finished" count: done agents whose state began within the last 24 hours,
not in a bot's home (a path under `.orca/bots/`, whether or not Orca flags it). The tool works this out from
the rows with its own copy of the rule, and compares it with what the plugin's reader gives. The reader is
run as the worker runs it: one read, then the sweep in the background, waited for. The plugin's counts are
then taken from the kept rows with no further host call (`recount`).

The sweep. After start, each inactive local workspace that is not a bot's home is read once with `agents.list`,
at most two at a time, only while no read is running. Its rows add only to the just-finished count. It is read
again only when `workspace.list` shows a change of `status.state` or `lastActivityAt`, when an event names it, or
when it goes from active to inactive (then its last rows are kept and it is read once more).

Why the sweep is needed. The reader reads a workspace whose status is not `inactive`, or one an event names. A
done agent does not make its workspace active, so the reader never saw the 15 done agents below in inactive
workspaces. Before the sweep the plugin showed 3 where the rule gives 18.

Does a finish show up? From Orca's source (`main`, fetched in this work):

- `lastActivityAt` in a `workspace.list` status is `lastOutputAt ?? lastActivityAt` (`plugin-host-workspace-list.ts`,
  `readWorkspaceStatuses`). `lastOutputAt` is the time of the last PTY output, so it does not move when an agent
  finishes. The sweep checks it anyway, but it is not the trigger that matters.
- The status is set from the agent rows (`runtime-worktree-agent-rows.ts`): a fresh working agent makes the
  workspace `working`, a blocked or waiting one `permission`. `runtime-worktree-status-projection.ts`: without
  such a row the status is `active` when the workspace has a live terminal, and `inactive` when it does not.
  A `done` row sets nothing. So an agent that finishes in a workspace with no terminal takes it from `working`
  to `inactive`: `status.state` changes, and the sweep reads the workspace once more. One that finishes in a
  workspace with a terminal takes it to `active`, which the normal reads count.
- A finish reported only as an event (`agent.status.changed` names the workspace) is read on that event.

Measured on the owner's machine with the read-only tool (`node tools/compare-with-orca.mjs --runs 3 --gap-ms 5000`,
counts only, 77 local workspaces, Orca live):

- Working, waiting and just finished, all three, agree with the rule in 3 of 3 runs, with the sweep complete.
  Run 1: working 9, waiting 0, just finished 17 (2 visible, 15 in inactive workspaces); bot homes left out: 19.
  Runs 2 and 3: working 7, waiting 0, just finished 16 (2 visible, 14 inactive); bot homes left out: 21.
  Orca's counts moved between runs because it is live.
- The sweep read 54 inactive, non-bot workspaces (the other inactive ones are bot homes and are not read).
  No working or waiting agent was seen in them.
- Calls. First read: one `workspace.list` and 7 to 8 `agents.list` (the counted workspaces). Then the sweep: 54
  `agents.list`, one per workspace. Total at the end of a run: 1 `workspace.list` and 61 to 62 `agents.list`.

Steady state. A full read is one `workspace.list` and one `agents.list` for each counted workspace, the same as
before the sweep. The sweep adds calls only at start and when a swept workspace changes. Idle: 2 `workspace.list`
a minute (30 s reconcile); active: 12 a minute (5 s reconcile), plus the counted reads. The test
`src/sweep.test.ts` checks that steady state makes no sweep call.

What is not verified: the live hover text in Orca; whether a finish in a terminal-less workspace always changes
the status as the source says (checked against the source, not in a live run); a finish whose event is lost.
