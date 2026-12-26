import type { StoredLine } from "./record.ts";

const NEWLINE = 0x0a;
const CARRIAGE_RETURN = 0x0d;

/**
 * Splits a whole transcript into lines. It takes bytes, because offsets counted in decoded text are wrong
 * after anything that is not valid UTF-8. Lines can end with `\n` or `\r\n`, and the last one with nothing.
 */
export function splitLines(
  bytes: Uint8Array,
  { file, receivedAt }: Pick<StoredLine, "file" | "receivedAt">,
): StoredLine[] {
  const decoder = new TextDecoder();
  const lines: StoredLine[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const newline = bytes.indexOf(NEWLINE, offset);
    const next = newline === -1 ? bytes.length : newline + 1;
    let end = newline === -1 ? bytes.length : newline;
    if (end > offset && bytes[end - 1] === CARRIAGE_RETURN) end -= 1;
    lines.push({ file, offset, text: decoder.decode(bytes.subarray(offset, end)), receivedAt });
    offset = next;
  }
  return lines;
}
