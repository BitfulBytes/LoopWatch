export const SESSION_LIST_ROUTE = "/";
/** Not a session's address, because the example is never among the sessions that are open. */
export const EXAMPLE_ROUTE = "/example";
export const SESSION_ROUTE = "/sessions/:sessionId";

/** A percent sign is encoded once more, because the router decodes it before `sessionIdFromRoute` does. */
export function sessionPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId.replaceAll("%", "%25"))}`;
}

/** Decodes what the router leaves encoded, such as a slash. */
export function sessionIdFromRoute(param: string): string {
  return decode(param);
}

/** Added to a session's path, it opens the event there. */
export function eventHash(eventId: string): string {
  return `#${encodeURIComponent(eventId)}`;
}

/** For a link to an event on the current page. Without the "~", the router would put its base path first. */
export function eventLink(eventId: string): string {
  return `~${eventHash(eventId)}`;
}

/** Null when the address does not name an event. */
export function eventIdFromHash(hash: string): string | null {
  return decode(hash.slice(1)) || null;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    // A malformed address that was typed by hand.
    return text;
  }
}
