import type { Config } from "../config.js";
import type { Store } from "../db/store.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** Effective LLM-provider configuration, editable at runtime from the dashboard. */
export interface LlmSettings {
  /** Only "anthropic" today; the driver abstraction leaves room for more. */
  provider: "anthropic";
  /** Empty means "use the ambient credential" (env var or `ant auth login`). */
  apiKey: string;
  model: string;
  effort: Effort;
  ollamaHost: string;
  ollamaEmbedModel: string;
}

/** Settings as sent to the UI — the secret is never returned, only described. */
export interface PublicSettings extends Omit<LlmSettings, "apiKey"> {
  apiKeyPresent: boolean;
  apiKeyLast4: string;
  /** True if a credential exists in the environment (so a blank key still works). */
  envKeyPresent: boolean;
}

/**
 * Runtime configuration for the LLM provider and local memory. Loaded from the
 * store (which overrides the env/`.env` defaults from {@link Config}) and
 * mutated live via the settings page — no restart required.
 *
 * The API key is stored in the local SQLite DB. That is consistent with the
 * local-first identity model: it is SyncClaw's own provider credential on the
 * machine owner's box, not a per-user secret we manage on anyone's behalf.
 */
export class Settings {
  private current: LlmSettings;
  private envKeyPresent: boolean;

  constructor(
    private store: Store,
    cfg: Config,
  ) {
    const saved = store.getSettings();
    this.envKeyPresent = cfg.hasAnthropicCreds;
    this.current = {
      provider: "anthropic",
      apiKey: str(saved.apiKey, ""),
      model: str(saved.model, cfg.model),
      effort: (str(saved.effort, cfg.effort) as Effort),
      ollamaHost: str(saved.ollamaHost, cfg.ollamaHost),
      ollamaEmbedModel: str(saved.ollamaEmbedModel, cfg.ollamaEmbedModel),
    };
  }

  get(): LlmSettings {
    return this.current;
  }

  /** Whether the Claude driver can run: a saved key, or an ambient credential. */
  hasAnthropicCreds(): boolean {
    return Boolean(this.current.apiKey) || this.envKeyPresent;
  }

  /**
   * Apply a partial update and persist it. `apiKey` is only changed when a
   * non-undefined value is supplied; pass an empty string to clear it (fall
   * back to the ambient credential).
   */
  update(patch: Partial<LlmSettings>): void {
    const next: LlmSettings = { ...this.current };
    if (patch.apiKey !== undefined) next.apiKey = patch.apiKey.trim();
    if (patch.model) next.model = patch.model.trim();
    if (patch.effort) next.effort = patch.effort;
    if (patch.ollamaHost) next.ollamaHost = patch.ollamaHost.trim();
    if (patch.ollamaEmbedModel) next.ollamaEmbedModel = patch.ollamaEmbedModel.trim();
    this.current = next;
    this.store.saveSettings({ ...next });
  }

  publicView(): PublicSettings {
    const { apiKey, ...rest } = this.current;
    return {
      ...rest,
      apiKeyPresent: Boolean(apiKey),
      apiKeyLast4: apiKey ? apiKey.slice(-4) : "",
      envKeyPresent: this.envKeyPresent,
    };
  }
}

function str(v: unknown, fallback: string): string {
  return typeof v === "string" && v.length > 0 ? v : fallback;
}
