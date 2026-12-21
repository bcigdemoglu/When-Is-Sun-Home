"use client";

/**
 * The building blocks of the report's lazy, city-record sections (Trees,
 * Property): opened on first sight, parts with their own headings, and the
 * quiet loading and failure states.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type JSX,
  type ReactNode,
  type RefObject,
} from "react";

import { isShown, SkeletonText } from "./parts";
import type { Loadable } from "./treesModel";

/** The band of the viewport a section must reach to open: its middle 40%. */
const OPEN_BAND = "-30% 0px -30% 0px";

/**
 * Has the section been scrolled into view (by the reader, or by its jump
 * tab) for this place? Nothing is fetched before: the section is lazy.
 */
export function useOpened(placeKey: string): {
  ref: RefObject<HTMLElement | null>;
  opened: boolean;
} {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    // Only the middle of the screen counts: a sliver at an edge (under the
    // sticky tabs, after a jump to the next section) does not open it.
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible(entries.some((entry) => entry.isIntersecting));
      },
      { rootMargin: OPEN_BAND },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  // Once opened, a place stays opened: scrolling away does not drop what came.
  if (visible && openedFor !== placeKey) setOpenedFor(placeKey);
  return { ref, opened: visible || openedFor === placeKey };
}

export function Part({
  title,
  caption,
  children,
}: {
  title: string;
  caption?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-4 border-t border-line pt-4">
      <h3 id={id} className="text-[15px]/[22px] font-semibold text-ink">
        {title}
      </h3>
      {isShown(caption) && <p className="text-xs/4 text-ink-2">{caption}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** "Couldn't load …" with a way to try again; never louder than that. */
export function Failed({ what, onRetry }: { what: string; onRetry: () => void }): JSX.Element {
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-[15px]/[22px] text-ink-2">
      Couldn{"’"}t load {what}.
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-11 cursor-pointer items-center rounded px-1 font-medium text-ink underline decoration-line underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
      >
        Try again
      </button>
    </p>
  );
}

export function Waiting(): JSX.Element {
  return (
    <div className="flex flex-col gap-1" aria-hidden="true">
      <SkeletonText width="70%" className="h-4" />
      <SkeletonText width="45%" className="h-4" />
    </div>
  );
}

/** The four states of a part's data, the ready one rendered by `children`. */
export function Loaded<T>({
  value,
  what,
  onRetry,
  children,
}: {
  value: Loadable<T>;
  what: string;
  onRetry: () => void;
  children: (value: T) => ReactNode;
}): JSX.Element | null {
  if (value.state === "loading") return <Waiting />;
  if (value.state === "error") return <Failed what={what} onRetry={onRetry} />;
  if (value.state === "none") return null;
  return <>{children(value.value)}</>;
}

/** Up to three figures side by side. */
export function Figures({ items }: { items: { value: ReactNode; label: string }[] }): JSX.Element {
  return (
    <dl className="grid grid-cols-3 gap-2">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 rounded-xl bg-surface-2 px-3 py-2">
          <dd className="truncate text-lg/6 font-semibold text-ink tabular-nums">{item.value}</dd>
          <dt className="text-xs/4 text-ink-2">{item.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** Label / value rows. */
export function Facts({ rows }: { rows: [string, ReactNode][] }): JSX.Element {
  const shown = rows.filter(([, value]) => value !== "" && value !== null && value !== undefined);
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]/5">
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-2">{label}</dt>
          <dd className="min-w-0 text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
