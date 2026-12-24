"use client";

import { useEffect, useId, useRef, type JSX, type ReactNode, type RefObject } from "react";
import { CloseIcon } from "./icons";

interface DialogProps {
  open: boolean;
  /** Asked to close: Escape, a tap on the backdrop, or the close button. */
  onClose: () => void;
  title: string;
  /**
   * - "sheet": a bottom sheet on phones, a centred card on desktop.
   * - "menu":  a bottom sheet on phones; on desktop a small card anchored
   *            above the element in `anchorRef` (what opened it).
   */
  variant?: "sheet" | "menu";
  anchorRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * A modal on the native `<dialog>` element: the browser provides the top
 * layer, the focus trap, Escape and the inert background. Its content is
 * only mounted while it is open.
 */
export function Dialog({
  open,
  onClose,
  title,
  variant = "sheet",
  anchorRef,
  children,
}: DialogProps): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      const anchor = anchorRef ? anchorRef.current : null;
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        dialog.style.setProperty("--anchor-top", `${rect.top}px`);
        dialog.style.setProperty(
          "--anchor-left",
          `${Math.max(16, Math.min(rect.left, window.innerWidth - 336))}px`,
        );
      }
      // Older engines (and jsdom) lack showModal: fall back to a plain open dialog.
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    } else if (!open && dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
  }, [open, anchorRef]);

  // New content in an open dialog can take the focused button away with it:
  // go on from the title, unless the content has put the focus somewhere.
  useEffect(() => {
    const heading = headingRef.current;
    if (!open || !heading || ref.current?.contains(document.activeElement) !== false) return;
    // Only now: a title that can always take the focus would get it at every opening.
    heading.tabIndex = -1;
    heading.focus();
  }, [open, title]);

  return (
    <dialog
      ref={ref}
      className="app-dialog"
      data-variant={variant}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        // Let React own the open state (the effect above closes it).
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click that lands on the dialog element itself is on its backdrop.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="px-4 pt-2 pb-4 lg:px-5 lg:pt-4 lg:pb-5">
          <div
            aria-hidden="true"
            className="mx-auto mb-2 h-[5px] w-9 rounded-full bg-line lg:hidden"
          />
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 id={titleId} ref={headingRef} className="type-title text-ink">
              {title}
            </h2>
            <button
              type="button"
              aria-label="Close"
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"
              onClick={onClose}
            >
              <CloseIcon />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
