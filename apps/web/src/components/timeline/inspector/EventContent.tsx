import { type EventOf, type EventRow, eventOf, type Row, type StepRow } from "../rows.ts";
import { outputText, relativePath } from "../step-text.ts";
import { TextBlock } from "./TextBlock.tsx";

/** What was said, asked for or returned, in full. The timeline only shows an excerpt of it. */
export function EventContent({ row }: { row: Row }) {
  return row.kind === "step" ? <StepContent step={row} /> : <SingleEventContent row={row} />;
}

function SingleEventContent({ row: { event } }: { row: EventRow }) {
  switch (event.type) {
    case "prompt.submitted":
      // Without text, the facts already say what the prompt was.
      if (event.payload.text === "" && event.payload.attachments) return null;
      return <TextBlock title="Prompt" text={event.payload.text} prose />;
    case "message.relayed":
      return <TextBlock title="Message" text={event.payload.text} prose />;
    case "assistant.message":
      return (
        <>
          {event.payload.error !== null && <TextBlock title="Error" text={event.payload.error} />}
          <TextBlock title="Message" text={event.payload.text} prose />
        </>
      );
    case "model.changed":
      return <TextBlock title="Message" text={event.payload.message} prose />;
    case "agent.notice":
      return <TextBlock title="Notice" text={event.payload.text} prose />;
    case "collector.warning":
      return <TextBlock title="Warning" text={event.payload.message} prose />;
    default:
      return null;
  }
}

function StepContent({ step }: { step: StepRow }) {
  const { call, events } = step;
  const input = eventOf(step, "tool.call.started")?.payload.input;
  return (
    <>
      {call.isCommand ? (
        <TextBlock title="Command" text={call.command} />
      ) : (
        <TextBlock title="Input" text={input === undefined ? null : inputText(input)} />
      )}
      {events.map(
        (event) =>
          event.type === "file.changed" && (
            <TextBlock
              key={event.id}
              title={`Change to ${relativePath(event.payload.path, event.repository.path)}`}
              text={event.payload.diff}
            />
          ),
      )}
      {!step.mayBeRunning && <TextBlock title="Output" text={stepOutput(step)} />}
    </>
  );
}

/** One line per input. Text keeps its line breaks, which JSON would escape. */
function inputText(input: EventOf<"tool.call.started">["payload"]["input"]): string {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return asText(input);
  return Object.entries(input)
    .map(([name, value]) => {
      const text = asText(value);
      return `${name}:${text.includes("\n") ? "\n" : " "}${text}`;
    })
    .join("\n");
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function stepOutput(step: StepRow): string | null {
  const command = eventOf(step, "command.completed") ?? eventOf(step, "command.failed");
  if (command) return command.payload.output;
  const result = eventOf(step, "tool.call.completed") ?? eventOf(step, "tool.call.failed");
  return result ? outputText(result.payload.output) : null;
}
