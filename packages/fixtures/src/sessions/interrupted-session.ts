import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/**
 * Interrupted twice. The first time was before any reply, which LoopWatch can only infer. The second
 * stopped a running command, which Claude Code records. Nothing follows it.
 */
const session = recordSession({
  id: "interrupted-session",
  repository: bookshop,
  startedAt: "2026-12-07T08:30:00.000Z",
});

session.start();
session.wait(1);
session.promptWithoutReply("Update the prices in the");
session.wait(12);
session.prompt("Update the prices in the seed data to euros.");
session.wait(4);
session.say("I'll reset the database first, so the new prices are loaded.");
const seed = session.run("bun run seed --reset");
session.wait(9);
session.fail(seed, "The user interrupted this command.", "interrupted");
session.interrupt();

export const interruptedSession = session.events;
