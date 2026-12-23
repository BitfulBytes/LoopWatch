// Shows that the reader works on this machine, without printing any session content.
import { existsSync } from "node:fs";
import { relative } from "node:path";
import { followTranscripts, type TranscriptLine, transcriptRoot } from "./index.ts";

const root = transcriptRoot();
const files = new Set<string>();
let lineCount = 0;
let malformedCount = 0;
let live = false;

function describe(line: TranscriptLine): string {
  let type = "malformed";
  let delay = "";
  try {
    const record = JSON.parse(line.text);
    type = String(record?.type ?? "no type");
    const ms = Date.parse(line.receivedAt) - Date.parse(record?.timestamp);
    if (!Number.isNaN(ms)) delay = `${ms} ms after its timestamp`;
  } catch {
    malformedCount++;
  }
  const bytes = line.nextOffset - line.offset;
  return `${relative(root, line.file)} @${line.offset}  ${type}  ${bytes} bytes  ${delay}`;
}

console.log(`Reading ${root}`);
if (!existsSync(root)) console.log("This folder does not exist yet. Waiting for it.");

const follower = followTranscripts({
  root,
  onLines(lines) {
    for (const line of lines) {
      const description = describe(line);
      files.add(line.file);
      lineCount++;
      if (live) console.log(description);
    }
  },
  onError: (error, path) => console.error(`Could not read ${path}:`, error),
});

process.on("SIGINT", async () => {
  await follower.stop();
  process.exit();
});

await follower.caughtUp;
live = true;
console.log(
  `Found ${lineCount} lines in ${files.size} files, ${malformedCount} of them malformed.`,
);
console.log("Now use Claude Code. New lines appear below. Press Ctrl+C to stop.");
