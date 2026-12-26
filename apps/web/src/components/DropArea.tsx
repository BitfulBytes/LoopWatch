import { plural } from "@loopwatch/shared/plural";
import { useEffect, useState } from "react";
import { useFileOpening } from "../opened-files.ts";
import { useOpenFiles } from "../use-open-files.ts";

/** Opens files that are dropped anywhere on the page. Covers it while files are above it or being read. */
export function DropArea() {
  const isDragging = useDroppedFiles(useOpenFiles());
  const { reading } = useFileOpening();
  const isShown = isDragging || reading > 0;

  return (
    // Always there, because screen readers only announce changes inside a status they know.
    <div role="status" aria-label="Opening files">
      {isShown && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-background/85 p-3">
          <div className="flex h-full flex-col items-center justify-center rounded-lg border-2 border-primary border-dashed text-center">
            {/* Solid, because the page shines through around it. */}
            <div className="rounded-lg border bg-background px-8 py-6">
              <p className="font-semibold text-2xl text-primary">
                {isDragging ? "Drop to open" : `Reading ${plural(reading, "file")}…`}
              </p>
              {isDragging && (
                <p className="mt-1 text-base">You can drop several transcripts at once.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Returns whether files are being dragged over the page. */
function useDroppedFiles(onDrop: (files: File[]) => void): boolean {
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const listening = new AbortController();
    const { signal } = listening;
    window.addEventListener(
      "dragover",
      (event) => {
        if (!hasFiles(event)) return;
        // Without this, the browser would leave the page to show the file.
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        setIsDragging(true);
      },
      { signal },
    );
    window.addEventListener(
      "dragleave",
      // It also happens between elements. Only outside the window is there nothing to go to.
      ({ relatedTarget }) => {
        if (!relatedTarget) setIsDragging(false);
      },
      { signal },
    );
    window.addEventListener(
      "drop",
      (event) => {
        setIsDragging(false);
        if (!hasFiles(event)) return;
        event.preventDefault();
        onDrop([...(event.dataTransfer?.files ?? [])]);
      },
      { signal },
    );
    return () => listening.abort();
  }, [onDrop]);

  return isDragging;
}

/** Text and links can be dragged too. */
function hasFiles({ dataTransfer }: DragEvent): boolean {
  return dataTransfer?.types.includes("Files") ?? false;
}
