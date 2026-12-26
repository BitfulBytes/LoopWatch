import type { CreateEventMapper } from "./event-mapper.ts";
import { asString, type JsonObject } from "./record.ts";
import { stripTerminalCodes } from "./strip-terminal-codes.ts";

/** What Claude Code itself told the user, which the model does not see. */
export const createNoticeMapper: CreateEventMapper =
  () =>
  ({ type, data }) => {
    if (type !== "system") return [];
    if (data.subtype === "agents_killed") {
      return [{ type: "subagents.stopped", actor: "system", payload: {} }];
    }
    if (data.subtype !== "informational") return [];
    const text = stripTerminalCodes(asString(data.content) ?? "").trim();
    if (isHookProgress(data, text)) return [];
    const payload = { level: asString(data.level), text };
    return [{ type: "agent.notice", actor: "system", payload }];
  };

/** Early versions announced every hook that ran. Hooks that worked are left out everywhere. */
function isHookProgress({ level, toolUseID }: JsonObject, text: string): boolean {
  if (level !== "info" || asString(toolUseID) === null) return false;
  return /^Running \S.*\.\.\.$/.test(text) || text.endsWith("] completed successfully");
}
