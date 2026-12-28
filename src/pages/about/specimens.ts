// The real units the About page draws, each chosen because it shows one thing plainly.
import { loadDetail, type Detail } from "../../lib/data";
import type { ModelId } from "../../lib/models";
import type { Site } from "../../lib/units";

export interface Specimen { model: ModelId; site: Site; layer: number; unit: number }
/** A specimen's detail, or a failure where its model's build hasn't got it. */
export const read = ({ model, site, layer, unit }: Specimen): Promise<Detail> => loadDetail(model, site, layer, unit).then((detail) => detail ?? Promise.reject(new Error(`${model} has no such ${site}`)));

/** Qwen3-8B L8n344: owls on one side, rot and rust on the other, at the layer where both lenses read best. */
export const OWL: Specimen = { model: "qwen3-8b", site: "mlp", layer: 8, unit: 344 };
/** Gemma 4 12B L33n12225: the word Apple, and apples in doodles and speech. */
export const APPLE: Specimen = { model: "gemma-4-12b", site: "mlp", layer: 33, unit: 12225 };
/** Gemma 4 12B L35Q14: an induction head, the strongest in the set. */
export const INDUCTION: Specimen = { model: "gemma-4-12b", site: "head", layer: 35, unit: 14 };
/** Gemma 4 12B L27Q4: at a word for a group ("both", "respectively", "three religions"), it looks back at the
 * members just listed, and writes "each" and "respectively". */
export const GROUPS: Specimen = { model: "gemma-4-12b", site: "head", layer: 27, unit: 4 };
/** Its top firings that show it, by place in the catalog's list: "两位" looking at 余, "The dorms" at Jane, "three
 * religions … as" at Islam. */
export const GROUPS_FIRINGS = [1, 2, 4];
/** Qwen3-8B L31Q0: copies British spellings (realised, colour, organised), one of the clearest heads through the lenses. */
export const BRITISH: Specimen = { model: "qwen3-8b", site: "head", layer: 31, unit: 0 };
/** Qwen3.5-9B L7ov4027: a gated head's channel that carries a topic, mathematics, forward from where it was named. */
export const MATHS: Specimen = { model: "qwen3.5-9b", site: "ov", layer: 7, unit: 4027 };
/** Qwen3.5-9B L20qk1779: a slot of a DeltaNet layer's memory. The first ordinal of a list ("First", "第一") writes it, a
 * later ordinal reads it back, and the read writes the next one ("second", "其次"). */
export const ORDINALS: Specimen = { model: "qwen3.5-9b", site: "qk", layer: 20, unit: 1779 };
