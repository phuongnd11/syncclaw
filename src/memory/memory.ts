import type { Store } from "../db/store.js";
import type { MemoryItem, MemoryScope, Source } from "../types.js";
import { cosine, OllamaEmbeddings } from "./ollama.js";

export interface Recall {
  item: MemoryItem;
  score: number;
}

/**
 * Long-term memory. Remembers project context over time and recalls the most
 * relevant items for a new conversation.
 *
 * Scope separates private from shared knowledge:
 *  - `local`  — this machine/user only (e.g. a personal note from a CLI session)
 *  - `shared` — team-visible context that syncs with teammates
 *
 * A dashboard/CLI conversation recalls both scopes; a message arriving from
 * Slack/Discord recalls shared memory (plus local, since the operator owns the
 * machine) — the attribution on each item lets the UI show provenance.
 */
export class Memory {
  constructor(
    private store: Store,
    private embeddings: OllamaEmbeddings,
  ) {}

  /** Persist a fact. Embeds it if Ollama is available; keyword-only otherwise. */
  async remember(input: { scope: MemoryScope; text: string; source?: Source }): Promise<void> {
    const embedding = await this.embeddings.embed(input.text);
    this.store.addMemory({ ...input, embedding });
  }

  /** Recall the top-k most relevant memories for a query. */
  async recall(query: string, opts: { scopes?: MemoryScope[]; k?: number } = {}): Promise<Recall[]> {
    const scopes = opts.scopes ?? ["local", "shared"];
    const k = opts.k ?? 5;
    const items = this.store.listMemory(scopes);
    if (items.length === 0) return [];

    const queryVec = await this.embeddings.embed(query);
    const scored: Recall[] = items.map((item) => ({
      item,
      score:
        queryVec && item.embedding
          ? cosine(queryVec, item.embedding)
          : keywordScore(query, item.text),
    }));

    return scored
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  /** Render recalled memories as a system-prompt block. */
  async contextBlock(query: string, scopes?: MemoryScope[]): Promise<string> {
    const hits = await this.recall(query, { scopes });
    if (hits.length === 0) return "";
    const lines = hits.map((h) => `- (${h.item.scope}) ${h.item.text}`);
    return `Relevant remembered context:\n${lines.join("\n")}`;
  }
}

/** Simple overlap score for the no-embeddings fallback. */
function keywordScore(query: string, text: string): number {
  const q = new Set(tokenize(query));
  if (q.size === 0) return 0;
  const t = tokenize(text);
  let hits = 0;
  for (const tok of t) if (q.has(tok)) hits++;
  return hits / q.size;
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}
