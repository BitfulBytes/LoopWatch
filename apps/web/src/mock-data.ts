import { createContext, useEffect, useState } from "react";
import { api } from "./api.ts";

/** Whether the server serves invented sessions. False until it says so. */
export const MockDataContext = createContext(false);

export function useMockData(): boolean {
  const [mockData, setMockData] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      const response = await api.health.$get({}, { init: { signal } });
      if (!response.ok) return;
      const health = await response.json();
      if (!signal.aborted) setMockData(health.mockData);
    }

    // Each page reports an unreachable server itself.
    load().catch(() => {});
    return () => controller.abort();
  }, []);

  return mockData;
}
