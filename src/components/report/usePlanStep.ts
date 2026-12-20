"use client";

/**
 * One step of a fetch plan (`lib/report/plan.ts`) as a TanStack query: the
 * browser's way of running the plan the server runs with `runPlan`. A hook
 * per step, called in the plan's order, so each step reads the states of the
 * steps before it in the same render.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  isAsk,
  NONE,
  type Decision,
  type JsonFetcher,
  type Loadable,
  type Step,
} from "@/lib/report/plan";
import { CITY_QUERY_DEFAULTS } from "./cityFetch";

export interface PlanStepResult<T> {
  state: Loadable<T>;
  query: UseQueryResult<T>;
}

/**
 * A query's state as a section shows it: "none" when it was never asked. The
 * same object from render to render until the query's status or data changes,
 * so a memo built from it reruns only when an answer arrives.
 */
export function useLoadable<T>(query: UseQueryResult<T>, asked: boolean): Loadable<T> {
  const { status, data } = query;
  return useMemo((): Loadable<T> => {
    if (!asked) return { state: "none" };
    if (status === "success") return { state: "ready", value: data };
    if (status === "error") return { state: "error" };
    return { state: "loading" };
  }, [asked, status, data]);
}

export function usePlanStep<I, S, K extends keyof S>(
  step: Step<I, S, K>,
  input: I,
  before: Partial<{ [P in keyof S]: Loadable<S[P]> }>,
  enabled: boolean,
  fetchJson: JsonFetcher,
): PlanStepResult<S[K]> {
  const decision: Decision<S[K]> = enabled ? step.decide(input, before) : NONE;
  const asked = isAsk(decision) ? decision : null;
  const query = useQuery<S[K]>({
    queryKey: asked ? asked.key : ["plan", String(step.id), "not-asked"],
    enabled: asked !== null,
    queryFn: ({ signal }) => {
      // The query is disabled unless the step asked, so this never runs without a question.
      if (asked === null) throw new Error(`Plan step ${String(step.id)} ran without a question`);
      return asked.run(fetchJson, signal);
    },
    ...CITY_QUERY_DEFAULTS,
  });
  const answer = useLoadable(query, asked !== null);
  // A step that does not ask is in one of the plan's constant states (NONE, WAIT, FAILED).
  const state = isAsk(decision) ? answer : decision;
  return { state, query };
}

/** Ask again for whatever failed. */
export function retryFailed(steps: readonly PlanStepResult<unknown>[]): void {
  for (const { query } of steps) if (query.isError) void query.refetch();
}
