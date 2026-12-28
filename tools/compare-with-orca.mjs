// Read-only comparison (not part of the plugin). Runs the plugin's own reader (src/reader.js)
// over `orca worktree ps --json` data through a small adapter, then prints only counts beside
// Orca's own agent states: working, waiting and just finished (done within 24 hours, not in a bot's home). It prints no workspace names, ids, paths, titles or prompts.
//
// Usage:
//   node tools/compare-with-orca.mjs                 run `orca worktree ps --json` now (read-only)
//   node tools/compare-with-orca.mjs --input <file>  read a saved `worktree ps --json` output
//   node tools/compare-with-orca.mjs --runs 5 --gap-ms 10000   repeat, printing one line per run
//
// What the adapter does and does not prove: see docs/compare-with-orca.md.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}
const inputFile = opt('--input', null)
const runs = Number(opt('--runs', '1'))
const gapMs = Number(opt('--gap-ms', '10000'))

// Load the plugin's own pure logic from source, as data URLs: the repo has no package.json, so Node 20 would
// not read a .js file as a module. A data URL cannot resolve a relative import, so each one is loaded the same way.
function moduleUrl(file) {
  const source = fs
    .readFileSync(file, 'utf8')
    .replace(/from '(\.[^']+)'/g, (_, spec) => `from '${moduleUrl(path.resolve(path.dirname(file), spec))}'`)
  return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
}
const readerModule = await import(moduleUrl(path.join(root, 'src', 'reader.js')))
const countsModule = await import(moduleUrl(path.join(root, 'src', 'counts.js')))

// The just-finished rule, written out again here so the check does not reuse the reader's own helpers.
const DAY_MS = 24 * 60 * 60 * 1000
const botHomePath = (p) => /(^|\/)\.orca\/bots\//i.test(String(p ?? '').replace(/\\/g, '/'))
const justFinished = (agent, now) =>
  agent.state === 'done' && typeof agent.stateStartedAt === 'number' && agent.stateStartedAt <= now && now - agent.stateStartedAt <= DAY_MS

function loadWorktreePs() {
  if (inputFile) return JSON.parse(fs.readFileSync(inputFile, 'utf8'))
  const run = spawnSync('orca', ['worktree', 'ps', '--json'], { encoding: 'utf8', shell: true, timeout: 120000 })
  if (run.status !== 0) {
    throw new Error(`orca worktree ps --json exited ${run.status}: ${(run.stderr || '').trim().slice(0, 300)}`)
  }
  return JSON.parse(run.stdout)
}

/** A folder workspace row (worktree ps: `folder-workspace`, or a `folder:` id). */
function isFolderRow(row) {
  return row.workspaceKind === 'folder-workspace' || row.worktreeId.startsWith('folder:')
}

/**
 * The id `workspace.list` gives a row (stablyai/orca plugin-host-api-workspace-methods.ts pluginWorkspaceId):
 * `identity:<key>` for a non-folder row that has an identity key, else the raw id. Agent events name the
 * raw id, so the plugin must map them; the adapter answers with the listed id, as Orca does.
 */
function listedIdOf(row) {
  const key = row.identity?.key
  return key && !row.worktreeId.startsWith('folder:') ? `identity:${key}` : row.worktreeId
}

/** Adapter: worktree.ps rows as the plugin's host calls answer them. Chat agents have no terminal id. */
function adapter(result) {
  const rows = result.worktrees
  const byId = new Map(rows.map((row) => [listedIdOf(row), row]))
  let agentCalls = 0
  let listCalls = 0
  const call = async (method, params) => {
    if (method === 'workspace.list') {
      listCalls += 1
      return {
        workspaces: rows.map((row) => ({
          id: listedIdOf(row),
          path: row.path ?? '',
          // Folder rows: workspace.list reports executionHostId ?? null, so null (worktree ps fills in "local",
          // which would hide the difference; the adapter cannot verify the host of a folder).
          hostId: isFolderRow(row) ? null : (row.hostId ?? null),
          status: {
            state: row.status,
            unread: row.unread === true,
            terminalCount: row.liveTerminalCount ?? 0,
            lastActivityAt: row.lastOutputAt ?? null
          }
        })),
        truncated: result.truncated === true,
        statusTruncated: false
      }
    }
    if (method === 'agents.list') {
      agentCalls += 1
      const row = byId.get(params.workspaceId)
      const agents = (row?.agents ?? []).slice(0, 50).map((agent) => ({
        // A terminal agent is keyed by its pane; a chat agent has no terminal.
        terminalId: agent.orcaSessionId ? null : (agent.paneKey ?? null),
        title: null,
        agent: null,
        state: agent.state,
        stateStartedAt: agent.stateStartedAt ?? 0
      }))
      return { agents }
    }
    throw new Error(`adapter: unexpected host method ${method}`)
  }
  return { call, agentCalls: () => agentCalls, listCalls: () => listCalls }
}

const isLocal = (row) => row.hostId === null || row.hostId === 'local'

function orcaSide(result) {
  const rows = result.worktrees.filter(isLocal)
  const agentStates = {}
  const workspaceStatus = {}
  // Agents the plugin can see: those in workspaces Orca does not report as inactive.
  let workingVisible = 0
  let waitingVisible = 0
  // Agents the gate skips on purpose: working or waiting rows in an "inactive" workspace.
  let hiddenByGate = 0
  let sweptWorkingOrWaiting = 0
  // Just finished (done within 24 hours, not in a bot's home): the reader sees only the visible ones.
  const now = Date.now()
  let doneVisible = 0
  let doneInactive = 0
  let doneInBotHome = 0
  for (const row of rows) {
    workspaceStatus[row.status] = (workspaceStatus[row.status] ?? 0) + 1
    for (const agent of row.agents ?? []) {
      agentStates[agent.state] = (agentStates[agent.state] ?? 0) + 1
      const working = agent.state === 'working'
      const waiting = agent.state === 'blocked' || agent.state === 'waiting'
      if (row.status === 'inactive') {
        if (working || waiting) hiddenByGate += 1
        // The sweep reads inactive workspaces that are not bot homes: its working and waiting rows are what it reports.
        if ((working || waiting) && !botHomePath(row.path)) sweptWorkingOrWaiting += 1
      } else {
        if (working) workingVisible += 1
        if (waiting) waitingVisible += 1
      }
      if (justFinished(agent, now)) {
        if (botHomePath(row.path)) doneInBotHome += 1
        else if (row.status === 'inactive') doneInactive += 1
        else doneVisible += 1
      }
    }
  }
  return {
    localWorkspaces: rows.length,
    remoteWorkspacesExcluded: result.worktrees.length - rows.length,
    agentStates,
    workingVisible,
    waitingVisible,
    workspaceStatus,
    hiddenByGate,
    sweptWorkingOrWaiting,
    doneVisible,
    doneInactive,
    doneInBotHome,
    doneAllNonBot: doneVisible + doneInactive
  }
}

async function oneRun(index) {
  const data = loadWorktreePs()
  const result = data.result ?? data
  const ad = adapter(result)
  const reader = readerModule.createReader({ call: ad.call, isLocal })
  // The first read, as the worker makes it; then the sweep runs in the background, as in the worker.
  await reader(null)
  const atStart = { workspaceList: ad.listCalls(), agentsList: ad.agentCalls() }
  const began = Date.now()
  while (reader.sweepPending() > 0 && Date.now() - began < 120000) await new Promise((resolve) => setTimeout(resolve, 20))
  const sweep = reader.sweepStats()
  const settled = reader.recount(Date.now())
  const complete = reader.sweepPending() === 0
  reader.close()
  const plugin = countsModule.makeState(settled, Date.now(), !complete)
  const orca = orcaSide(result)
  // Agreement: working and waiting on the visible workspaces (as before), the sweep's working and waiting rows,
  // and just finished over every local non-bot workspace (the rule), all three from the same rows.
  const agree =
    plugin.status === 'ok' &&
    complete &&
    plugin.working === orca.workingVisible &&
    plugin.waiting === orca.waitingVisible &&
    plugin.done === orca.doneAllNonBot &&
    sweep.workingOrWaiting === orca.sweptWorkingOrWaiting
  return {
    run: index,
    plugin: { status: plugin.status, working: plugin.working, waiting: plugin.waiting, done: plugin.done, capped: plugin.capped, doneCapped: plugin.doneCapped, sweepComplete: complete },
    calls: { atStart, total: { workspaceList: ad.listCalls(), agentsList: ad.agentCalls() } },
    sweep,
    orca: {
      localWorkspaces: orca.localWorkspaces,
      remoteExcluded: orca.remoteWorkspacesExcluded,
      workingInVisibleWorkspaces: orca.workingVisible,
      waitingInVisibleWorkspaces: orca.waitingVisible,
      justFinishedAllNonBot: orca.doneAllNonBot,
      justFinishedInVisibleWorkspaces: orca.doneVisible,
      justFinishedInInactiveWorkspaces: orca.doneInactive,
      justFinishedInBotHomes: orca.doneInBotHome,
      workingOrWaitingInSweptWorkspaces: orca.sweptWorkingOrWaiting,
      workspaceStatus: orca.workspaceStatus
    },
    agree
  }
}

const results = []
for (let i = 1; i <= runs; i++) {
  const r = await oneRun(i)
  results.push(r)
  console.log(JSON.stringify(r))
  if (i < runs) await new Promise((resolve) => setTimeout(resolve, gapMs))
}
const allAgree = results.every((r) => r.agree)
console.log(`agree on working, waiting and just finished (all non-bot) in ${results.filter((r) => r.agree).length}/${results.length} runs`)
process.exitCode = allAgree ? 0 : 1
