# Read-only comparison with Orca's own agent states

`tools/compare-with-orca.mjs` is a check, not part of the plugin. It runs the plugin's own reader
(`src/busy-logic.js`, `createReader`) over `orca worktree ps --json` through a small adapter, then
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
  remote folder whose host Orca does not record is the known limit (README "Limits"). Agreement here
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

Note: the snapshot has no blocked or waiting agents, so the waiting path is checked only by the fixture
and the unit tests, not by live data.

Fourth round (after the L4 revert, folder rows answered with hostId null): 3 live runs over 76 local rows, 0 remote; visible working 8, waiting 0, done 65; all 3 agree. The synthetic fixture agrees too. This comparison cannot test the host rule: worktree ps fills in the host, so the agreement says nothing about folder hosts.

## Just finished: the third count

The tool also compares the "just finished" count: done agents whose state began within the last 24 hours,
not in a bot's home (a path under `.orca/bots/`). The tool works this out from the rows itself, with its
own copy of the rule, and compares it with the reader's count. The rule is the same as `src/busy-logic.js`.

A live run (`node tools/compare-with-orca.mjs --runs 3 --gap-ms 5000`, counts only, three runs, same numbers
each time; the owner's machine, 77 local workspaces):

- Working and waiting: the reader's counts agree with Orca's rows in every run (working 6, waiting 0).
- Just finished, in the workspaces the reader reads (`workspaceStatus` not `inactive`): the reader's 3 agree
  with the rule's 3.
- Just finished, in inactive workspaces: 15. The reader does not read those, so they are not counted. The
  rule gives 3 + 15 = 18; the plugin shows 3.
- Just finished, in bot homes: 21. Left out on purpose.

Why the 15 are missed: the reader reads a workspace only when Orca's status for it is not `inactive`, or when an
event names it. A done agent does not make its workspace active, so it stays out of the reads. An event for the
done transition does name the workspace, so the count is right for agents that finished while the worker was
running; the reader drops the workspace again at the next full read. The likely reason for the 15 is that they
finished before the worker started reading, or their event did not reach it. That was not checked live.

What it would cost to include them (not done; the owner decides):

- Reading each inactive workspace on every full read: one `agents.list` per inactive workspace, 71 on this
  machine. That is about 140 a minute at the 30 s idle reconcile and about 850 a minute at the 5 s active one.
- One read of the inactive workspaces when the worker starts, and then keeping the workspaces that have a
  just-finished agent in the cache until that agent is 24 hours old (no new calls after the start, and done
  transitions keep arriving as events; not verified live). About 71 calls once per start.
