// Shared test fixtures for the worker tests: a fake Orca host whose answers have Orca's real shapes.
// Synthetic data only. The shapes follow Orca v1.4.322:
// - workspace.list rows: a git worktree with an identity key is listed as `identity:<key>`, while agent
//   events carry the raw workspace id (plugin-host-api-workspace-methods.ts pluginWorkspaceId;
//   plugin-agent-status-event.ts). A folder row has no identity: its list id is the raw id.
// - status: Orca's own state for the row, which can lag the agents by about a second. A row can be set
//   to answer its previous state for a while (`staleMs`).
// - agents.list rows: a chat agent has no terminal (terminalId null); a pane agent has one.
//   agents.list returns the newest 50 and says nothing when it cut (plugin-workspace-projection.ts).
// - agent.status.changed payloads: workspaceListId only when Orca has one (plugin-agent-status-event.ts).
// No test hands the same made-up id to both sides: the list id and the raw id always differ for a worktree.
import { hostError } from 'orca/testing'

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'
export type Agent = {
  terminalId: string | null
  title: null
  agent: string | null
  state: AgentState
  stateStartedAt: number
}
export type WorkspaceSpec = {
  /** Orca's raw workspace id: what agent events carry as `workspaceId`. */
  raw: string
  kind?: 'worktree' | 'folder'
  /** Git worktrees only: the identity key. The list id becomes `identity:<key>`. */
  identityKey?: string
  /** Default 'local'. Use 'ssh:example' for a remote workspace (excluded from counts). */
  hostId?: string | null
  /** A bot's home: the workspace path is under .orca/bots/ (its done agents never count as just finished). */
  bot?: boolean
}

/** A chat agent: no terminal. */
export const chat = (state: AgentState): Agent => ({ terminalId: null, title: null, agent: 'claude', state, stateStartedAt: 1 })
/** A pane agent: its terminal id names it. */
export const pane = (terminalId: string, state: AgentState): Agent => ({
  terminalId,
  title: null,
  agent: 'claude',
  state,
  stateStartedAt: 1
})

/** The id `workspace.list` uses for a workspace (what `workspaceListId` and a read must agree on). */
export function listedIdOf(spec: WorkspaceSpec): string {
  return spec.kind !== 'folder' && spec.identityKey ? `identity:${spec.identityKey}` : spec.raw
}

type Row = {
  spec: WorkspaceSpec
  listed: string
  agents: Agent[]
  /** Status Orca answers now. `shown` is what it answers until `until` (a stale window). */
  state: string
  shown: string
  until: number
}

const AGENT_LIST_LIMIT = 50

/**
 * A fake Orca: `results` is what `mockHost` answers, and the setters change what Orca would report
 * next. `eventFor` and `removedFor` build payloads the way Orca emits them.
 */
export function createFleet(specs: WorkspaceSpec[], initial: Record<string, string> = {}) {
  const rows = new Map<string, Row>()
  for (const spec of specs) {
    const state = initial[spec.raw] ?? 'inactive'
    rows.set(spec.raw, { spec, listed: listedIdOf(spec), agents: [], state, shown: state, until: 0 })
  }
  const row = (raw: string): Row => {
    const found = rows.get(raw)
    if (!found) throw new Error(`fixture: no workspace ${raw}`)
    return found
  }

  const listRow = (r: Row) => {
    const shown = Date.now() < r.until ? r.shown : r.state
    return {
      id: r.listed,
      kind: r.spec.kind ?? 'worktree',
      name: `synthetic-${r.spec.raw}`,
      branch: r.spec.raw,
      hostId: r.spec.hostId === undefined ? 'local' : r.spec.hostId,
      path: r.spec.bot ? `/synthetic/.orca/bots/${r.spec.raw}` : `/synthetic/${r.spec.raw}`,
      status: {
        state: shown,
        unread: false,
        terminalCount: shown === 'inactive' ? 0 : 1,
        lastActivityAt: null
      }
    }
  }

  const results = {
    'workspace.list': (params: unknown) => {
      if ((params as { includeStatus?: boolean }).includeStatus !== true) throw hostError('invalid_params', 'includeStatus')
      return { workspaces: [...rows.values()].map(listRow), truncated: false, statusTruncated: false }
    },
    'agents.list': (params: unknown) => {
      const id = (params as { workspaceId: string }).workspaceId
      const found = [...rows.values()].find((r) => r.listed === id)
      if (!found) throw hostError('not_found', 'synthetic: no such workspace')
      return { agents: found.agents.slice(0, AGENT_LIST_LIMIT) }
    }
  }

  return {
    results,
    /** Replace the agents Orca reports for a workspace (newest first). */
    setAgents(raw: string, agents: Agent[]) {
      row(raw).agents = agents
    },
    /**
     * Orca's status for a workspace becomes `state`. With `staleMs`, Orca keeps answering the old
     * state for that long first (the status lags the agents).
     */
    setStatus(raw: string, state: string, staleMs = 0) {
      const r = row(raw)
      r.shown = Date.now() < r.until ? r.shown : r.state
      r.state = state
      r.until = staleMs > 0 ? Date.now() + staleMs : 0
    },
    /**
     * The agent.status.changed payload Orca emits for this workspace. `workspaceId` is the raw id;
     * `workspaceListId` is the id `workspace.list` uses (plugin-event-workspace-id.ts: defined for
     * folders too, where it is the raw folder key).
     */
    eventFor(raw: string, state: AgentState = 'working', paneKey = 'p1') {
      const r = row(raw)
      return {
        workspaceId: raw,
        workspaceListId: r.listed,
        paneKey,
        state,
        receivedAt: Date.now()
      }
    },
    /** The workspace.removed payload: the listed fields of the removed workspace (worktree-like). */
    removedFor(raw: string) {
      const r = row(raw)
      return { ...listRow(r), workspaceId: raw, workspaceListId: r.listed }
    },
    /** The listed id of a raw id, for assertions. */
    listedId(raw: string): string {
      return row(raw).listed
    }
  }
}
