// What a browser can use, like `opening`. `tsconfig.browser.json` checks that nothing here needs Bun or Node.
export { identifyRecords, type TranscriptIdentity } from "./identify-records.ts";
export {
  ADAPTER_SOURCE,
  createTranscriptMapper,
  type TranscriptContext,
} from "./map-transcript.ts";
export { type StoredLine, workingFolder } from "./record.ts";
export {
  addRecords,
  createRepeatFinder,
  createSessionRecords,
  findCopy,
  namesContinuation,
  type SessionRecords,
  sharedRecords,
  startOfOwnWork,
} from "./repeated-records.ts";
export { splitLines } from "./split-lines.ts";
