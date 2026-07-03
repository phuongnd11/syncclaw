import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type {
  MemoryItem,
  MemoryScope,
  Message,
  Role,
  Session,
  SessionStatus,
  SessionType,
  Source,
  Task,
} from "../types.js";

/**
 * SQLite-backed store. Everything SyncClaw remembers lives here, on the local
 * machine — sessions, transcripts, extracted tasks, and long-term memory.
 */
export class Store {
  private db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        agent TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        source TEXT NOT NULL,
        parent_id TEXT,
        tool_budget INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        source TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);

      CREATE TABLE IF NOT EXISTS memory (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        text TEXT NOT NULL,
        source TEXT,
        embedding TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        source TEXT,
        session_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL
      );
    `);
  }

  // --- Settings (single-row JSON blob) ---

  getSettings(): Record<string, unknown> {
    const row = this.db.prepare(`SELECT data FROM settings WHERE id = 1`).get() as
      | { data: string }
      | undefined;
    return row ? (JSON.parse(row.data) as Record<string, unknown>) : {};
  }

  saveSettings(data: Record<string, unknown>): void {
    this.db
      .prepare(
        `INSERT INTO settings (id, data) VALUES (1, @data)
         ON CONFLICT(id) DO UPDATE SET data = @data`,
      )
      .run({ data: JSON.stringify(data) });
  }

  // --- Sessions ---

  createSession(input: {
    type: SessionType;
    agent: string;
    title: string;
    source: Source;
    parentId?: string;
    toolBudget?: number;
  }): Session {
    const now = Date.now();
    const session: Session = {
      id: `sess_${randomUUID().slice(0, 8)}`,
      type: input.type,
      agent: input.agent,
      status: "idle",
      title: input.title,
      source: input.source,
      parentId: input.parentId,
      toolBudget: input.toolBudget,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO sessions (id, type, agent, status, title, source, parent_id, tool_budget, created_at, updated_at)
         VALUES (@id, @type, @agent, @status, @title, @source, @parentId, @toolBudget, @createdAt, @updatedAt)`,
      )
      .run({
        ...session,
        source: JSON.stringify(session.source),
        parentId: session.parentId ?? null,
        toolBudget: session.toolBudget ?? null,
      });
    return session;
  }

  getSession(id: string): Session | undefined {
    const row = this.db.prepare(`SELECT * FROM sessions WHERE id = ?`).get(id) as
      | SessionRow
      | undefined;
    return row ? rowToSession(row) : undefined;
  }

  listSessions(limit = 100): Session[] {
    const rows = this.db
      .prepare(`SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?`)
      .all(limit) as SessionRow[];
    return rows.map(rowToSession);
  }

  updateSession(id: string, patch: { status?: SessionStatus; title?: string }): void {
    const current = this.getSession(id);
    if (!current) return;
    this.db
      .prepare(`UPDATE sessions SET status = ?, title = ?, updated_at = ? WHERE id = ?`)
      .run(patch.status ?? current.status, patch.title ?? current.title, Date.now(), id);
  }

  /** Switch which agent runtime handles an existing session. */
  setSessionAgent(id: string, agent: string): void {
    this.db.prepare(`UPDATE sessions SET agent = ?, updated_at = ? WHERE id = ?`).run(agent, Date.now(), id);
  }

  // --- Messages ---

  addMessage(input: {
    sessionId: string;
    role: Role;
    content: string;
    source?: Source;
  }): Message {
    const msg: Message = {
      id: `msg_${randomUUID().slice(0, 8)}`,
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
      source: input.source,
      createdAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO messages (id, session_id, role, content, source, created_at)
         VALUES (@id, @sessionId, @role, @content, @source, @createdAt)`,
      )
      .run({ ...msg, source: msg.source ? JSON.stringify(msg.source) : null });
    this.db.prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`).run(msg.createdAt, input.sessionId);
    return msg;
  }

  listMessages(sessionId: string): Message[] {
    const rows = this.db
      .prepare(`SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC`)
      .all(sessionId) as MessageRow[];
    return rows.map(rowToMessage);
  }

  // --- Memory ---

  addMemory(input: {
    scope: MemoryScope;
    text: string;
    source?: Source;
    embedding: number[] | null;
  }): MemoryItem {
    const item: MemoryItem = {
      id: `mem_${randomUUID().slice(0, 8)}`,
      scope: input.scope,
      text: input.text,
      source: input.source,
      embedding: input.embedding,
      createdAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO memory (id, scope, text, source, embedding, created_at)
         VALUES (@id, @scope, @text, @source, @embedding, @createdAt)`,
      )
      .run({
        ...item,
        source: item.source ? JSON.stringify(item.source) : null,
        embedding: item.embedding ? JSON.stringify(item.embedding) : null,
      });
    return item;
  }

  /** All memory items in scope, for in-process semantic ranking. */
  listMemory(scopes: MemoryScope[]): MemoryItem[] {
    const placeholders = scopes.map(() => "?").join(",");
    const rows = this.db
      .prepare(`SELECT * FROM memory WHERE scope IN (${placeholders}) ORDER BY created_at DESC`)
      .all(...scopes) as MemoryRow[];
    return rows.map(rowToMemory);
  }

  // --- Tasks ---

  addTask(input: { title: string; source?: Source; sessionId?: string }): Task {
    const now = Date.now();
    const task: Task = {
      id: `task_${randomUUID().slice(0, 8)}`,
      title: input.title,
      status: "open",
      source: input.source,
      sessionId: input.sessionId,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO tasks (id, title, status, source, session_id, created_at, updated_at)
         VALUES (@id, @title, @status, @source, @sessionId, @createdAt, @updatedAt)`,
      )
      .run({
        ...task,
        source: task.source ? JSON.stringify(task.source) : null,
        sessionId: task.sessionId ?? null,
      });
    return task;
  }

  listTasks(): Task[] {
    const rows = this.db.prepare(`SELECT * FROM tasks ORDER BY updated_at DESC`).all() as TaskRow[];
    return rows.map(rowToTask);
  }

  setTaskStatus(id: string, status: Task["status"]): void {
    this.db.prepare(`UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?`).run(status, Date.now(), id);
  }
}

// --- Row shapes + mappers ---

interface SessionRow {
  id: string;
  type: string;
  agent: string;
  status: string;
  title: string;
  source: string;
  parent_id: string | null;
  tool_budget: number | null;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  id: string;
  session_id: string;
  role: string;
  content: string;
  source: string | null;
  created_at: number;
}

interface MemoryRow {
  id: string;
  scope: string;
  text: string;
  source: string | null;
  embedding: string | null;
  created_at: number;
}

interface TaskRow {
  id: string;
  title: string;
  status: string;
  source: string | null;
  session_id: string | null;
  created_at: number;
  updated_at: number;
}

function rowToSession(r: SessionRow): Session {
  return {
    id: r.id,
    type: r.type as SessionType,
    agent: r.agent,
    status: r.status as SessionStatus,
    title: r.title,
    source: JSON.parse(r.source) as Source,
    parentId: r.parent_id ?? undefined,
    toolBudget: r.tool_budget ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function rowToMessage(r: MessageRow): Message {
  return {
    id: r.id,
    sessionId: r.session_id,
    role: r.role as Role,
    content: r.content,
    source: r.source ? (JSON.parse(r.source) as Source) : undefined,
    createdAt: r.created_at,
  };
}

function rowToMemory(r: MemoryRow): MemoryItem {
  return {
    id: r.id,
    scope: r.scope as MemoryScope,
    text: r.text,
    source: r.source ? (JSON.parse(r.source) as Source) : undefined,
    embedding: r.embedding ? (JSON.parse(r.embedding) as number[]) : null,
    createdAt: r.created_at,
  };
}

function rowToTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    status: r.status as Task["status"],
    source: r.source ? (JSON.parse(r.source) as Source) : undefined,
    sessionId: r.session_id ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
