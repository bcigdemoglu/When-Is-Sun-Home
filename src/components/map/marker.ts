/** Strip the "Map marker" button semantics MapLibre gives every marker wrapper. */
export function makePresentational(element: HTMLElement | undefined): void {
  if (!element) return;
  element.removeAttribute("aria-label");
  element.setAttribute("role", "presentation");
}
