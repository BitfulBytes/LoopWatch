import type { CreateEventMapper } from "./event-mapper.ts";
import { asObject, asString } from "./record.ts";

/** A goal that the user set with `/goal`, and each check of it when the agent wanted to stop. */
export const createGoalMapper: CreateEventMapper = () => (record) => {
  const goal = record.type === "attachment" ? asObject(record.data.attachment) : null;
  if (goal?.type !== "goal_status") return [];
  // Claude Code marks the record that starts a goal as a sentinel.
  const unmet = goal.sentinel === true ? "set" : "not-reached";
  const payload = {
    status: goal.met === true ? ("reached" as const) : unmet,
    goal: asString(goal.condition) ?? "",
    reason: asString(goal.reason),
  } as const;
  return [{ type: "goal.updated", actor: "system", payload }];
};
