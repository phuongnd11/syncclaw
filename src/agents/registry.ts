import type { Config } from "../config.js";
import type { Settings } from "../core/settings.js";
import { ClaudeDriver } from "./claude.js";
import { CodexDriver } from "./codex.js";
import { EchoDriver } from "./echo.js";
import type { AgentDriver } from "./types.js";

/**
 * Holds the available agent runtimes and resolves one per session. The
 * dashboard exposes this list so a user can pick an agent per session.
 */
export class AgentRegistry {
  private drivers = new Map<string, AgentDriver>();

  constructor(cfg: Config, settings: Settings) {
    this.register(new ClaudeDriver(settings));
    this.register(new CodexDriver(cfg));
    this.register(new EchoDriver());
  }

  private register(driver: AgentDriver): void {
    this.drivers.set(driver.name, driver);
  }

  names(): string[] {
    return [...this.drivers.keys()];
  }

  get(name: string): AgentDriver | undefined {
    return this.drivers.get(name);
  }

  /** The best default: Claude if creds exist, otherwise echo. */
  async defaultAgent(): Promise<string> {
    const claude = this.drivers.get("claude");
    if (claude && (await claude.available())) return "claude";
    return "echo";
  }

  /** Resolve a driver by name, falling back to echo if it isn't usable. */
  async resolve(name: string): Promise<AgentDriver> {
    const wanted = this.drivers.get(name);
    if (wanted && (await wanted.available())) return wanted;
    return this.drivers.get("echo")!;
  }
}
