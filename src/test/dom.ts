/**
 * DOM helpers for component tests: real objects of the types the code reads,
 * and the focused element as the type a test expects (anything else fails
 * the test, naming what was there).
 */

/** The focused element, which the test expects to be a `type`. */
export function focusedAs<T extends Element>(type: abstract new (...args: never[]) => T): T {
  const element = document.activeElement;
  if (!(element instanceof type)) {
    throw new Error(`Expected a focused ${type.name}, found ${element?.tagName ?? "nothing"}`);
  }
  return element;
}

/** A box as `getBoundingClientRect` reports it. */
export function rectAt(top: number, left = 0, width = 0, height = 0): DOMRect {
  return DOMRect.fromRect({ x: left, y: top, width, height });
}
