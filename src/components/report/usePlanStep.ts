"use client";

/**
 * One step of a fetch plan (`lib/report/plan.ts`) as a TanStack query: the
 * browser's way of running the plan the server runs with `runPlan`. A hook
 * per step, called in the plan's order, so each step reads the states of the
 * steps before it in the same render.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { isAsk, NONE, type JsonFetcher, type Loadable, type Step } from "@/lib/report/plan";
import { CITY_QUERY_DEFAULTS } from "./cityFetch";

export interface PlanStepResult<T> {
  state: Loadable<T>;
  query: UseQueryResult<T>;
}

export function usePlanStep<I, S, K extends keyof S>(
  step: Step<I, S, K>,
  input: I,
  before: Partial<{ [P in keyof S]: Loadable<S[P]> }>,
  enabled: boolean,
  fetchJson: JsonFetcher,
): PlanStepResult<S[K]> {
  const decision = enabled ? step.decide(input, before) : NONE;
  const asked = isAsk(decision) ? decision : null;
  const query = useQuery<S[K]>({
    queryKey: asked ? asked.key : ["plan", String(step.id), "not-asked"],
    enabled: asked !== null,
    queryFn: ({ signal }) => (asked as NonNullable<typeof asked>).run(fetchJson, signal),
    ...CITY_QUERY_DEFAULTS,
  });
  let state: Loadable<S[K]>;
  if (!asked) state = decision as Loadable<S[K]>;
  else if (query.isSuccess) state = { state: "ready", value: query.data };
  else if (query.isError) state = { state: "error" };
  else state = { state: "loading" };
  return { state, query };
}

/** Ask again for whatever failed. */
export function retryFailed(steps: readonly PlanStepResult<unknown>[]): void {
  for (const { query } of steps) if (query.isError) void query.refetch();
}
