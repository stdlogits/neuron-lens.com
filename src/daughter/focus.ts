/** Tab goes round inside what lies over the page. */
export function stayIn(root: HTMLElement, event: KeyboardEvent) {
  const stops = [...root.querySelectorAll<HTMLElement>("button, a[href]")].filter((one) => one.offsetParent && !one.closest("[inert]"));
  const by = event.shiftKey ? -1 : 1, at = stops.indexOf(document.activeElement as HTMLElement), next = at < 0 ? (by > 0 ? 0 : stops.length - 1) : at + by;
  if (at >= 0 && next >= 0 && next < stops.length) return;
  event.preventDefault();
  stops[(next + stops.length) % stops.length]?.focus();
}
