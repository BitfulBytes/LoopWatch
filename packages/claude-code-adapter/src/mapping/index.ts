// What a browser can use, like `opening`. `tsconfig.browser.json` checks that nothing here needs Bun or Node.
export { identifyRecords, type TranscriptIdentity } from "./identify-records.ts";
export { createTranscriptMapper } from "./map-transcript.ts";
export { type StoredLine, workingFolder } from "./record.ts";
export {
  addRecords,
  createRepeatFinder,
  createSessionRecords,
  type SessionRecords,
  sharedRecords,
} from "./repeated-records.ts";
export { splitLines } from "./split-lines.ts";
