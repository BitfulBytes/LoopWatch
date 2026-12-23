import type { FileHandle } from "node:fs/promises";

/** One complete line of a transcript, exactly as written. It may not be valid JSON. */
export interface TranscriptLine {
  /** Absolute path of the transcript. */
  file: string;
  /** Byte offset where the line starts. */
  offset: number;
  /** Byte offset just after the line's newline. Continue from here to read the next line. */
  nextOffset: number;
  /** The line without its newline. Bytes that are not valid UTF-8 become U+FFFD. */
  text: string;
  /** When LoopWatch read the line, as an ISO 8601 timestamp. */
  receivedAt: string;
}

const NEWLINE = 0x0a;
const CHUNK_BYTES = 1024 * 1024;

/**
 * Reads the next batch of complete lines, starting at `offset`. Returns none when only a
 * half-written line is left. The batch is about `chunkBytes` long, or one line if that is longer.
 */
export async function readLines(
  handle: FileHandle,
  file: string,
  offset: number,
  chunkBytes = CHUNK_BYTES,
): Promise<TranscriptLine[]> {
  let buffer = Buffer.alloc(chunkBytes);
  let filled = 0;
  let end = -1;
  while (end === -1) {
    if (filled === buffer.length) buffer = Buffer.concat([buffer], buffer.length * 2);
    const { bytesRead } = await handle.read(
      buffer,
      filled,
      buffer.length - filled,
      offset + filled,
    );
    if (bytesRead === 0) return [];
    end = buffer.subarray(filled, filled + bytesRead).lastIndexOf(NEWLINE);
    if (end !== -1) end += filled;
    filled += bytesRead;
  }

  const receivedAt = new Date().toISOString();
  const lines: TranscriptLine[] = [];
  let start = 0;
  while (start <= end) {
    const newline = buffer.indexOf(NEWLINE, start);
    lines.push({
      file,
      offset: offset + start,
      nextOffset: offset + newline + 1,
      text: buffer.toString("utf8", start, newline),
      receivedAt,
    });
    start = newline + 1;
  }
  return lines;
}

/** True when `offset` is the start of the file or directly follows a newline. */
export async function isLineStart(handle: FileHandle, offset: number): Promise<boolean> {
  if (offset === 0) return true;
  const { bytesRead, buffer } = await handle.read(Buffer.alloc(1), 0, 1, offset - 1);
  return bytesRead === 1 && buffer[0] === NEWLINE;
}
