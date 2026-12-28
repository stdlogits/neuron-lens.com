import { IN, OUT } from "@stdlogits/logprob";
import type { ModelInfo } from "../lib/models";
import { syntheticAt, tintAt, type Kind } from "../lib/units";

const EASE = "cubic-bezier(0.2, 0, 0, 1)";

/** What a part of the page is coloured for: a unit, or a kind of them at a layer. */
export interface Shown { model: ModelInfo; kind: Kind; layer: number }

/** Sets a part's --tint, which glides along a ramp as the depth changes (its own transition). From one ramp to the other
 * (a synthetic neuron after one the model has, or back) it leaves and arrives as content does, out and then in: halfway
 * between violet and yellow is grey, which is on neither. */
export function accent(node: HTMLElement, at: Shown) {
  const rampOf = ({ model, kind, layer }: Shown) => kind !== "token" && syntheticAt(model, kind, layer);
  let ramp = rampOf(at);
  let crossing: Animation | null = null;
  node.style.setProperty("--tint", tintAt(at.model, at.kind, at.layer));
  return {
    update(next: Shown) {
      if (rampOf(next) !== ramp) {
        ramp = !ramp;
        const from = getComputedStyle(node).getPropertyValue("--tint");
        node.style.transitionProperty = "none";
        const motion = (crossing = node.animate([{ "--tint": from, easing: EASE }, { "--tint": "transparent", offset: OUT / (OUT + IN), easing: EASE }], OUT + IN));
        motion.onfinish = () => { if (crossing === motion) node.style.transitionProperty = ""; };
      }
      node.style.setProperty("--tint", tintAt(next.model, next.kind, next.layer));
    },
  };
}
