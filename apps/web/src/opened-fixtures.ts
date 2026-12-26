import { fixtures } from "@loopwatch/fixtures";
import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import { toListed } from "@loopwatch/shared/listed-session";
import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";

const sessions = Object.entries(fixtures);

/** The invented sessions, as if their files were opened. Only for development and tests. */
export const openedFixtures: OpenedSessions = {
  repositories: groupByRepository(sessions.flatMap(([id, events]) => toListed(id, events) ?? [])),
  events: new Map(sessions),
};
