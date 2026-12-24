// Run this after a mapper fix. It can run beside the server, once that uses the new mapper.
import { dataFolder } from "./data-folder.ts";
import { openEventStore } from "./event-store.ts";
import { remapTranscripts } from "./remap.ts";

const folder = dataFolder();
const events = openEventStore(folder);
try {
  const { transcripts, events: count, failed } = remapTranscripts(events, folder);
  console.log(`Mapped ${transcripts} transcripts again, into ${count} events.`);
  for (const { file, error } of failed) console.error(`Left ${file} as it was: ${error}`);
  if (failed.length > 0) process.exitCode = 1;
} finally {
  events.close();
}
