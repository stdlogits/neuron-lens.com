// Whether the viewer has keys for the shortcuts (j, k, /, r): a mouse or trackpad (which comes with a keyboard), or a
// key pressed outside a text field (a phone's or tablet's on-screen keyboard only shows in one). A phone or a tablet on
// its own has neither, and the page doesn't name keys it can't press.
const fine = typeof matchMedia === "function" ? matchMedia("(any-pointer: fine)") : null;
export const keys = $state({ on: fine?.matches ?? true });

export function watchKeys() {
  const look = () => { if (fine?.matches) keys.on = true; };
  const pressed = (event: KeyboardEvent) => {
    if (!(event.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) keys.on = true;
  };
  fine?.addEventListener("change", look);
  document.addEventListener("keydown", pressed, { capture: true });
  return () => {
    fine?.removeEventListener("change", look);
    document.removeEventListener("keydown", pressed, { capture: true });
  };
}
