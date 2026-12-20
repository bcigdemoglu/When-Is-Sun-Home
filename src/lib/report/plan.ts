/**
 * A fetch plan: the order in which a report section asks the city for its
 * records, and which answer each question waits for — written ONCE, and run
 * both by the browser (one TanStack query per step, `components/report/
 * usePlanStep.ts`) and by the server (`runPlan` below).
 *
 * A step looks at the states of the steps before it and decides: not here
 * (`none`), not yet (`loading`), cannot (`error`, an earlier answer failed),
 * or an `Ask` — the question, with the cache key the browser files it under.
 * Pure: no React, no DOM; the fetching itself is handed in.
 */
import type { Loadable } from "@/components/report/treesModel";

export type { Loadable } from "@/components/report/treesModel";

/** Fetches a city JSON document (through a section's own queue). */
export type JsonFetcher = (url: string, signal: AbortSignal) => Promise<unknown>;

export interface Ask<T> {
  /** The browser's query key: the same spot asks the same question once. */
  key: readonly unknown[];
  run(fetchJson: JsonFetcher, signal: AbortSignal): Promise<T>;
}

/** What a step decides: a state it is in without asking, or the question to ask. */
export type Decision<T> = { state: "none" } | { state: "loading" } | { state: "error" } | Ask<T>;

export type States<S> = { [K in keyof S]: Loadable<S[K]> };

export interface Step<I, S, K extends keyof S = keyof S> {
  id: K;
  /** Only the states of the steps before this one are read. */
  decide(input: I, before: Partial<States<S>>): Decision<S[K]>;
}

export type Plan<I, S> = readonly Step<I, S>[];

export const NONE = { state: "none" } as const;
export const WAIT = { state: "loading" } as const;
export const FAILED = { state: "error" } as const;

export function isAsk<T>(decision: Decision<T>): decision is Ask<T> {
  return "run" in decision;
}

/** One question: fetch `url`, read it with `parse`. */
export function ask<T>(key: readonly unknown[], url: string, parse: (json: unknown) => T): Ask<T> {
  return { key, run: async (fetchJson, signal) => parse(await fetchJson(url, signal)) };
}

/**
 * Wait for an earlier step: its own state while it is not ready (or `none`
 * when it never will be), else what `then` decides with its value.
 */
export function after<T, U>(
  state: Loadable<T> | undefined,
  then: (value: T) => Decision<U>,
): Decision<U> {
  if (state === undefined || state.state === "loading") return WAIT;
  if (state.state === "error") return FAILED;
  if (state.state === "none") return NONE;
  return then(state.value);
}

/** One settled step: its id and its state, kept together. */
type Settled<S> = { [K in keyof S]: { id: K; state: Loadable<S[K]> } }[keyof S];

function settle<S, K extends keyof S>(
  states: Partial<States<S>>,
  entry: { id: K; state: Loadable<S[K]> },
): void {
  states[entry.id] = entry.state;
}

/** Every step of the plan has settled (checked, not assumed). */
function isComplete<I, S>(plan: Plan<I, S>, states: Partial<States<S>>): states is States<S> {
  return plan.every((step) => states[step.id] !== undefined);
}

/**
 * Run a whole plan: every step as soon as the steps it reads have settled,
 * questions in parallel (the fetcher's queue decides how many at once). A
 * failed question is that step's `error`, never the plan's.
 */
export async function runPlan<I, S>(
  plan: Plan<I, S>,
  input: I,
  fetchJson: JsonFetcher,
  signal: AbortSignal,
): Promise<States<S>> {
  const states: Partial<States<S>> = {};
  const running = new Map<keyof S, Promise<Settled<S>>>();

  for (;;) {
    let settled = false;
    for (const step of plan) {
      if (states[step.id] !== undefined || running.has(step.id)) continue;
      const decision = step.decide(input, states);
      if (isAsk(decision)) {
        const { id } = step;
        running.set(
          id,
          decision.run(fetchJson, signal).then(
            (value): Settled<S> => ({ id, state: { state: "ready", value } }),
            (): Settled<S> => ({ id, state: FAILED }),
          ),
        );
      } else if (decision.state !== "loading") {
        settle(states, { id: step.id, state: decision });
        settled = true;
      }
    }
    if (settled) continue;
    if (running.size === 0) break;
    const done = await Promise.race(running.values());
    running.delete(done.id);
    settle(states, done);
  }
  // A step still waiting here waits for nothing that will come: it is not here.
  for (const step of plan)
    if (states[step.id] === undefined) settle(states, { id: step.id, state: NONE });
  if (!isComplete(plan, states)) throw new Error("A plan step was left without a state");
  return states;
}
