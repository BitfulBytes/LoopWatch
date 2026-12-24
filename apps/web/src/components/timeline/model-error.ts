import type { EventOf } from "./rows.ts";

/** Why a request failed, such as "529 Overloaded". */
export function describeModelError({ payload }: EventOf<"model.request.failed">): string {
  const { message, status, code } = payload;
  const reason = message ?? code;
  if (status === null) return reason ?? "The reason was not recorded";
  if (reason === null) return `HTTP status ${status}`;
  return reason.startsWith(String(status)) ? reason : `${status} ${reason}`;
}
