export const SESSION_LIST_ROUTE = "/";
export const SESSION_ROUTE = "/sessions/:sessionId";

export function sessionPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}`;
}

/** The router leaves characters such as an encoded slash as they are. */
export function sessionIdFromRoute(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}
