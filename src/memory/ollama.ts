/**
 * Minimal Ollama embeddings client. Runs entirely locally — SyncClaw is
 * local-first, so long-term memory embeddings never leave the machine.
 *
 * If Ollama is unreachable, `embed` returns null and the memory layer falls
 * back to keyword matching. Nothing throws on the caller's path.
 */
export class OllamaEmbeddings {
  private warned = false;

  // Host + model are read live from Settings so the settings page can retarget
  // Ollama without a restart.
  constructor(private settings: { get(): { ollamaHost: string; ollamaEmbedModel: string } }) {}

  async embed(text: string): Promise<number[] | null> {
    const { ollamaHost, ollamaEmbedModel } = this.settings.get();
    const host = ollamaHost.replace(/\/$/, "");
    try {
      const res = await fetch(`${host}/api/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: ollamaEmbedModel, prompt: text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { embedding?: number[] };
      return Array.isArray(data.embedding) ? data.embedding : null;
    } catch {
      if (!this.warned) {
        console.warn(
          `[memory] Ollama unreachable at ${host} — falling back to keyword memory search.`,
        );
        this.warned = true;
      }
      return null;
    }
  }
}

/** Cosine similarity between two equal-length vectors. */
export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}
