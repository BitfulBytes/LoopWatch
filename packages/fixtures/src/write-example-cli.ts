// Writes the example session to a folder, laid out like Claude Code's own folder for transcripts.
import { resolve } from "node:path";
import { exampleTranscript } from "./example-transcript/index.ts";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: bun run write-example <folder>");
  process.exit(1);
}
for (const { path, text } of exampleTranscript) {
  const file = resolve(folder, path);
  await Bun.write(file, text);
  console.log(file);
}
