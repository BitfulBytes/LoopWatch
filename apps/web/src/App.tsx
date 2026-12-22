import { HEALTH_PATH, isHealthResponse } from "@loopwatch/shared";
import { useEffect, useState } from "react";

type ServerState = "checking" | "ok" | "unreachable";

const LABELS: Record<ServerState, string> = {
  checking: "Checking server…",
  ok: "Server is healthy",
  unreachable: "Server is unreachable",
};

async function checkHealth(signal: AbortSignal): Promise<ServerState> {
  const response = await fetch(HEALTH_PATH, { signal });
  return response.ok && isHealthResponse(await response.json()) ? "ok" : "unreachable";
}

export function App() {
  const [state, setState] = useState<ServerState>("checking");

  useEffect(() => {
    const controller = new AbortController();
    checkHealth(controller.signal)
      .catch((): ServerState => "unreachable")
      .then((next) => {
        if (!controller.signal.aborted) setState(next);
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="font-semibold text-2xl">LoopWatch</h1>
      <p role="status" className="mt-4 text-gray-600">
        {LABELS[state]}
      </p>
    </main>
  );
}
