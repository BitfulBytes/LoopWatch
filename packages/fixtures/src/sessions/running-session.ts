import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/**
 * Stops in the middle of a test run. The fixture server moves it to the present, so that it shows as a
 * session that is running now. Later its tests are ones that never finished.
 */
const session = recordSession({
  id: "running-session",
  repository: bookshop,
  startedAt: "2026-12-12T10:00:00.000Z",
});

session.start();
session.wait(1);
session.prompt("Send customers an email when their order ships.");
session.wait(5);
session.say("I'll add it where an order is marked as shipped.");
const read = session.call("Read", { file_path: "/work/bookshop-api/src/shipping.ts" });
session.wait(0.3);
session.complete(
  read,
  "1\texport function markShipped(order: Order) {\n2\t  order.shipped = true;",
);
session.wait(7);
session.edit(
  "src/shipping.ts",
  2,
  "  order.shipped = true;",
  "  order.shipped = sendShippedEmail(order);",
);
session.wait(4);
session.run("bun test");

export const runningSession = session.events;
