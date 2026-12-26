import { type ComponentProps, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { useOpenFiles } from "../use-open-files.ts";

/** Lets people choose transcripts to open, next to the ones that are open. */
export function ChooseFilesButton(props: Omit<ComponentProps<typeof Button>, "onClick">) {
  const input = useRef<HTMLInputElement>(null);
  const open = useOpenFiles();
  return (
    <>
      <Button {...props} onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        multiple
        accept=".jsonl"
        hidden
        onChange={({ currentTarget }) => {
          void open([...(currentTarget.files ?? [])]);
          // Otherwise choosing the same file again would not be a change.
          currentTarget.value = "";
        }}
      />
    </>
  );
}
