export { transcriptRoot } from "./find-transcripts.ts";
export { type Follower, type FollowOptions, followTranscripts } from "./follow-transcripts.ts";
export {
  ADAPTER_SOURCE,
  createTranscriptMapper,
  type TranscriptContext,
} from "./mapping/map-transcript.ts";
export { identifyTranscript, type StoredLine, workingFolder } from "./mapping/record.ts";
export {
  addRecords,
  createSessionRecords,
  findCopy,
  namesContinuation,
  type SessionRecords,
  sharedRecords,
  startOfOwnWork,
} from "./mapping/repeated-records.ts";
export { readFullOutput } from "./read-full-output.ts";
export { readLaunchingCall } from "./read-launching-call.ts";
export type { TranscriptLine } from "./read-lines.ts";
