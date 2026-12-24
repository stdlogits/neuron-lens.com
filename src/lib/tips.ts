// A click leaves the keyboard's focus on what was clicked, and Logprob's tips keep up the tip of whatever has the focus. So
// one that was clicked kept its tip after the mouse had moved on, and as the page scrolled. Unless the focus came by the
// keyboard, its tip is told here that it has gone. (The focus itself stays where it is.)
const TARGET = ".tok, .term, [data-original], [data-tip]";

/** For `pointerout` in its capture phase, ahead of the tips' own. */
export function letTipGo(event: PointerEvent) {
  const { activeElement } = document, target = activeElement?.closest(TARGET);
  if (!target || event.pointerType !== "mouse" || activeElement!.matches(":focus-visible")) return;
  if (target.contains(event.target as Node) && !target.contains(event.relatedTarget as Node | null)) target.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}
