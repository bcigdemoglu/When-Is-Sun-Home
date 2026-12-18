// @vitest-environment jsdom
/**
 * The browser and the server run the SAME fetch plan for the Property
 * section: the hook (one query per step) and `runPlan` (the server), on the
 * same fixtures, hand over identical records.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPropertyData } from "@/lib/report/propertyPlan";

import { createFakeUpstream } from "../../../tests/upstream/fakeUpstream";
import { createCityFetcher } from "./cityFetch";
import { useProperty } from "./useProperty";

const HOUSE = { lat: 45.53822, lng: -122.62575, name: "2124 NE 36th Ave" };

afterEach(() => vi.unstubAllGlobals());

describe("the Property fetch plan", () => {
  it("gives the browser's hook and the server's runner the same records", async () => {
    const server = await loadPropertyData(
      HOUSE,
      createCityFetcher(createFakeUpstream().fetch),
      new AbortController().signal,
    );

    vi.stubGlobal("fetch", createFakeUpstream().fetch);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProperty(HOUSE, true), { wrapper });
    await waitFor(
      () => {
        const states = Object.entries(result.current).filter(
          ([key]) => key !== "retry" && key !== "inCity",
        );
        expect(states.every(([, value]) => (value as { state: string }).state !== "loading")).toBe(
          true,
        );
      },
      { timeout: 10_000 },
    );
    const { retry: _retry, ...browser } = result.current;
    void _retry;
    expect(browser).toEqual(server);
    expect(server.lot.state).toBe("ready");
    expect(server.permits.state).toBe("ready");
  });
});
