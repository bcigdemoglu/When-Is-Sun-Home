"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PLACES_LIMITS, entryAddress, entryLabel, selectEntry, usePlaces } from "@/state/places";

interface RenameDialogProps {
  entryId: string;
  onClose: () => void;
}

const FOCUSABLE = "button:not([disabled]), input:not([disabled])";

/** A compact dialog to name a place: one field, Save / Cancel, Enter saves. */
function RenameDialog({ entryId, onClose }: RenameDialogProps) {
  const entry = usePlaces((state) => selectEntry(state, entryId));
  const [text, setText] = useState(() => (entry ? entryLabel(entry) : ""));
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cardRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const hintId = useId();
  const gone = entry === null;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      // Engines without showModal (and jsdom) get a plain open dialog; the Tab
      // and Escape handling below keeps it usable there.
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  }, []);

  // The place was removed meanwhile (here or in another tab): nothing to name.
  useEffect(() => {
    // Deferred: a root cannot unmount itself in the middle of its own commit.
    if (gone) queueMicrotask(onClose);
  }, [gone, onClose]);

  if (!entry) return null;

  const canSave = text.trim().length > 0;
  const submit = () => {
    if (!canSave) return;
    usePlaces.getState().rename(entry.id, text);
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const card = cardRef.current;
    if (!card) return;
    const focusable = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first === undefined || last === undefined) return;
    const current = document.activeElement;
    if (event.shiftKey && (current === first || !card.contains(current))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (current === last || !card.contains(current))) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    // A native modal dialog: it joins the browser's top layer, so it opens
    // ABOVE whatever is already there (the Places sheet is a modal too) and
    // takes the focus with it.
    <dialog
      ref={dialogRef}
      className="app-dialog"
      data-variant="prompt"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={hintId}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        // A press on the dialog element itself is a press on its backdrop.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        ref={cardRef}
        className="p-4 text-ink"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <h2 id={titleId} className="text-[17px] leading-[22px] font-semibold">
          Name this place
        </h2>
        <p id={hintId} className="mt-0.5 truncate text-[13px] leading-[18px] text-ink-2">
          {entryAddress(entry)}
        </p>
        <input
          ref={inputRef}
          type="text"
          aria-label="Name"
          maxLength={PLACES_LIMITS.labelMaxLength}
          enterKeyHint="done"
          autoComplete="off"
          autoCapitalize="sentences"
          placeholder="Elm St backyard"
          className="mt-3 h-12 w-full rounded-xl border border-line bg-page px-3.5 text-[16px] leading-[22px] text-ink placeholder:text-ink-3 focus:border-ink-2"
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value);
          }}
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="h-11 rounded-full px-4 text-[15px] leading-[22px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            aria-disabled={!canSave}
            className={`h-11 rounded-full bg-ink px-5 text-[15px] leading-[22px] font-medium text-surface ${
              canSave ? "" : "opacity-40"
            }`}
          >
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}

let mounted: { root: Root; container: HTMLElement } | null = null;

/** Close the rename dialog, if one is open. */
export function closeRenameDialog(): void {
  if (!mounted) return;
  const { root, container } = mounted;
  mounted = null;
  root.unmount();
  container.remove();
}

/**
 * Ask for a new name for a saved place. The dialog mounts itself next to the
 * app (its own React root on `document.body`), so it opens no matter which
 * component asked — including from a toast that outlived the button that
 * raised it — and, being a native modal, on top of any sheet that is already
 * open. Focus returns to `returnFocus` when it closes.
 */
export function openRenameDialog(
  entryId: string,
  options: { returnFocus?: HTMLElement | null } = {},
): void {
  if (typeof document === "undefined") return;
  closeRenameDialog();
  const container = document.createElement("div");
  container.dataset["renameDialog"] = "";
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted = { root, container };
  const close = () => {
    if (mounted?.root !== root) return;
    closeRenameDialog();
    const target = options.returnFocus;
    if (target?.isConnected === true) target.focus({ preventScroll: true });
  };
  root.render(<RenameDialog entryId={entryId} onClose={close} />);
}
