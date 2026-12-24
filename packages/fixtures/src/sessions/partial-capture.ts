import { recordSession } from "../record-session.ts";

/**
 * LoopWatch could not read or understand everything, so the timeline has gaps: no session start, a
 * call without a result, a result without a call, cut output, and a subagent that nothing links to
 * the call that launched it.
 */
const session = recordSession({
  id: "partial-capture",
  repository: { path: "/work/recipe-box", branch: null },
  startedAt: "2026-12-08T11:15:00.000Z",
  sourceVersion: null,
});

session.unreadableLine(0);
session.wait(1);
session.prompt("Export all recipes as a printable page.");
session.wait(4);
session.say("I'll check which recipes exist.");
session.call("Glob", { pattern: "recipes/*.json" });
session.wait(1);
session.unreadableLine(4210);
session.wait(3);
session.resultWithoutCall('{ "title": "Lentil soup", "minutes": 40 }');
session.wait(3);
const list = session.run("bun run list-recipes --all");
session.wait(2);
session.complete(list, "Apple pie\nBean stew\nCarrot cake\n... [output cut]");
session.warn("missing-output", "The full output of this command is no longer on disk");
session.wait(3);
session.unmapped("example-new-record");
session.wait(1);
session.warn("mapping-failed", "This record does not have the expected fields");

const subagent = session.subagent("agent-1", null);
session.wait(2);
const read = subagent.call("Read", { file_path: "/work/recipe-box/src/print.css" });
session.wait(0.3);
subagent.complete(read, "1\t@page { margin: 2cm; }");
session.wait(3);
subagent.say("The print stylesheet only sets the page margin.");
session.wait(4);
session.run("bun run export --format html");

export const partialCapture = session.events;
