/** Identifies events captured by this adapter. Mapping is not implemented yet. */
export const ADAPTER_SOURCE = "claude-code";

export { transcriptRoot } from "./find-transcripts.ts";
export { type Follower, type FollowOptions, followTranscripts } from "./follow-transcripts.ts";
export type { TranscriptLine } from "./read-lines.ts";
