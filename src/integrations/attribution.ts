import type { Source } from "../types.js";

/**
 * Source-attribution factories. SyncClaw tracks *where* a message came from —
 * not *who* the user is in any managed-identity sense. Attribution is used to
 * reply to the right place, link tasks to their source conversation, and scope
 * memory (local vs shared).
 */
export const attribution = {
  dashboard(sessionLabel = "Dashboard"): Source {
    return { kind: "dashboard", label: sessionLabel };
  },
  cli(): Source {
    return { kind: "cli", label: "Local CLI" };
  },
  slack(input: { userId: string; channelId: string; threadId?: string }): Source {
    return {
      kind: "slack",
      userId: input.userId,
      channelId: input.channelId,
      threadId: input.threadId,
      label: `Slack #${input.channelId}`,
    };
  },
  discord(input: { userId: string; channelId: string }): Source {
    return {
      kind: "discord",
      userId: input.userId,
      channelId: input.channelId,
      label: `Discord #${input.channelId}`,
    };
  },
};

/** Stable key for routing a platform conversation to a persistent session. */
export function conversationKey(source: Source): string {
  return [source.kind, source.channelId ?? "", source.threadId ?? ""].join(":");
}
