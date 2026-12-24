import type { CreateEventMapper } from "./event-mapper.ts";
import { shapesOf } from "./shapes.ts";

/**
 * Reports what nobody has looked at yet, so that a format change is noticed: a record type, or
 * something inside a known record, such as a new kind of attachment.
 */
export const createUnmappedMapper: CreateEventMapper = () => (record) => {
  const names = shapesOf(record).flatMap(({ kind, value, known }) => {
    // A tag at the start of a message can also be something the user pasted.
    if (known || kind === "message tag") return [];
    return [kind === "record" ? value : `${kind}: ${value ?? "no name"}`];
  });
  return [...new Set(names)].map((recordType) => ({
    type: "unmapped",
    actor: "collector",
    payload: { recordType },
  }));
};
