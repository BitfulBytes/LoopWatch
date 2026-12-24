export const SESSION_LIST_ROUTE = "/";
export const SESSION_ROUTE = "/sessions/:sessionId";

/** A percent sign is encoded once more, because the router decodes it before `sessionIdFromRoute` does. */
export function sessionPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId.replaceAll("%", "%25"))}`;
}

/** Decodes what the router leaves encoded, such as a slash. */
export function sessionIdFromRoute(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    // A malformed address that was typed by hand.
    return param;
  }
}
