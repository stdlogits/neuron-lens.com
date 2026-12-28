// The tools Neuron Lens offers AI agents, described once: in the page through WebMCP (lib/webmcp.ts, for an agent
// working in the reader's browser) and at /mcp as an MCP server (scripts/site/mcp.js, for any MCP client; the build
// hands it these definitions). Both read the same catalog, so the descriptions say what either returns. A tool marked
// `page` exists only in the page, where there is an explorer to show things in.

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Declared only for the tools whose results carry ids to chain on, as Chrome's guidance advises. */
  outputSchema?: Record<string, unknown>;
  /** Reads and changes nothing. */
  readOnly: boolean;
  /** Its result quotes text the site didn't write: web text from the catalog's corpus, and labels a model wrote. */
  untrusted: boolean;
  /** Only in the page (WebMCP): it acts on the explorer the reader has open. */
  page?: boolean;
}

/** The models' ids, for the inputs' descriptions (the tools check them against the site's list). */
const MODEL = { type: "string", description: 'A model\'s id, as list_models gives it (for example "qwen3.5-9b", "qwen3-8b", "gemma-4-12b", "pythia-1b"). Default "qwen3.5-9b".' };
const LAYER = { type: "integer", minimum: 0, description: "The layer, counted from 0." };
/** Every kind of unit the tools read. */
export const UNIT_KINDS = ["mlp_neuron", "head", "ov_neuron", "k_neuron", "q_neuron", "qk_neuron", "expert"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];
const KINDS = 'An MLP neuron; an attention head (a Q head in a softmax attention layer, a V head in a Gated DeltaNet layer); an attention neuron: an OV neuron (one channel of what a head carries), in a softmax layer a K neuron (what a position can be found by) or a Q neuron (what a position looks for), in a Gated DeltaNet layer a QK neuron (a slot of its memory, which its key side writes and its query side reads); or a sparse layer\'s expert. list_models gives how many of each a model has. A head without channels of its own has its OV neurons, and every softmax layer its K and Q neurons, as directions fitted to the layer\'s activations: get_unit marks them synthetic, with how stable the fit is.';
const UNIT_KIND = { type: "string", enum: [...UNIT_KINDS], description: `${KINDS} Default "mlp_neuron".` };

const UNIT_ID = {
  type: "object",
  properties: {
    id: { type: "string", description: 'The unit\'s id, as its address writes it, a unit in lower case and a block (what owns the weights its units are channels of) in capitals: "L8n344" is MLP neuron 344 of layer 8, "L20Q17" Q head 17 of layer 20 (a softmax attention layer), "L21V19" V head 19 of layer 21 (a Gated DeltaNet layer), "L10ov371" an OV neuron, "L20k300" a K neuron, "L20q300" a Q neuron, "L7qk440" a QK neuron, "L24N17" an expert. A search by id can also find "L20KV3", a KV head, and "L21QK9", a QK head, whose addresses open their neurons.' },
    model: { type: "string" },
    kind: { type: "string", enum: [...UNIT_KINDS, "kv_head", "qk_head"] },
    layer: { type: "integer" },
    index: { type: "integer" },
    address: { type: "string", description: "The unit's page on neuron-lens.com." },
  },
  required: ["id", "model", "kind", "layer", "index", "address"],
};

export const AGENT_TOOLS: AgentTool[] = [
  {
    name: "list_models",
    title: "List the models",
    description: "Lists the language models Neuron Lens covers, with each one's id (which the other tools take), shape (how many units of each kind it has), whether its units are labelled, and its layers' depth bands.",
    inputSchema: { type: "object", properties: {} },
    outputSchema: {
      type: "object",
      properties: {
        models: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" }, name: { type: "string" }, layers: { type: "integer" }, mlpNeuronsPerLayer: { type: "integer" }, headsPerLayer: { type: "integer" },
              mlpNeurons: { type: "integer", description: "How many MLP neurons it has in all." },
              heads: { type: "integer" },
              ovNeurons: { type: "integer", description: "How many OV neurons it has in all: what its heads carry." },
              kNeurons: { type: "integer", description: "How many K neurons, where it has softmax attention layers: what a position can be found by." },
              qNeurons: { type: "integer", description: "How many Q neurons, where it has softmax attention layers: what a position looks for." },
              qkNeurons: { type: "integer", description: "How many QK neurons, where it has Gated DeltaNet layers: the slots of their memory." },
              experts: { type: "integer", description: "How many experts, in a sparse model." },
              labels: { type: "string", enum: ["own", "lent", "none"], description: "own: labelled; lent: shown with a sibling's labels (a base model with its post-trained model's, OLMo 3's other stages with OLMo 3 7B Instruct's, Olmo Hybrid's with Olmo Hybrid 7B Instruct DPO's); none: not labelled yet." },
              address: { type: "string" },
            },
            required: ["id", "name", "layers", "mlpNeuronsPerLayer", "headsPerLayer", "labels", "address"],
          },
        },
      },
      required: ["models"],
    },
    readOnly: true,
    untrusted: false,
  },
  {
    name: "search_units",
    title: "Search neurons and heads",
    description: "Finds a model's units by what their labels say (\"owl\", \"Python indentation\", \"induction\", \"拒绝\"), or any unit by its id such as \"L8n344\", \"L20Q17\", \"L10ov371\", \"L20k300\" or \"L7qk440\", read in any case and in earlier forms (\"L8mlp344\", \"L20h17\"). Where only case tells two apart (\"L20q17\", a Q neuron, and \"L20Q17\", a Q head; \"L24n17\", an MLP neuron, and \"L24N17\", an expert), it returns both, the one the case typed names first. Returns the best matches with their ids, labels and addresses; read one with get_unit. Labels were written by Claude Haiku 5.5 from each unit's evidence.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200, description: "Words to find in the labels, or a unit's id." },
        model: MODEL,
        kind: { type: "string", enum: ["any", ...UNIT_KINDS], description: 'Which kind of unit to find by its labels. Default "any".' },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "How many results at most. Default 10." },
      },
      required: ["query"],
    },
    outputSchema: {
      type: "object",
      properties: {
        model: { type: "string" },
        query: { type: "string" },
        results: { type: "array", items: { ...UNIT_ID, properties: { ...UNIT_ID.properties, side: { type: "string", enum: ["+", "−"], description: "For a neuron (of any kind), the side whose label matched." }, label: { type: "string" } } } },
        note: { type: "string" },
      },
      required: ["model", "query", "results"],
    },
    readOnly: true,
    untrusted: true,
  },
  {
    name: "get_unit",
    title: "Read a unit",
    description: "Reads one unit of any kind: its labels with how sure the labeller was (0–100), the tokens it fires on hardest, its top firings in real text (the token it fires on marked ⟦ ⟧, the other token the firing turns on ⟪ ⟫), what follows them, its strongest connections and its page's address. A neuron has two sides, + and −, read separately; a head or an expert has one. firesOn is what a unit responds to. An MLP neuron makesTheModelSay; every other kind writes. In attention a second position matters: a head or an OV neuron attendsTo an earlier token and carries what is there; a Q neuron looksFor an earlier position, and a K neuron, at that position, is foundBy later ones (a K and a Q neuron that match move the attention between their two positions); a QK neuron's query fires on one token and attendsTo what its key side wrote into the memory's slot. block names the head, KV head, QK head or expert that holds a neuron, and its channel there. A neuron marked synthetic is a direction fitted to the layer's activations, the model having no channels of its own there; stability (0–1) is how well a fit to only half of the text finds it again.",
    inputSchema: {
      type: "object",
      properties: { model: MODEL, layer: LAYER, kind: UNIT_KIND, index: { type: "integer", minimum: 0, description: "The unit's number in its layer." } },
      required: ["layer", "index"],
    },
    readOnly: true,
    untrusted: true,
  },
  {
    name: "get_layer",
    title: "List a layer's units",
    description: "Lists a layer's units of one kind: the neurons the labeller was surest of (its most legible), or all of its heads or experts, each with its id, labels and address, and the layer's depth band.",
    inputSchema: {
      type: "object",
      properties: { model: MODEL, layer: LAYER, kind: UNIT_KIND },
      required: ["layer"],
    },
    readOnly: true,
    untrusted: true,
  },
  {
    name: "open_in_explorer",
    title: "Show in the explorer",
    description: "Shows a model, a layer, or one unit in the explorer the reader has open, as following a link would. Give a layer to open it, and an index (with kind) to open that unit.",
    inputSchema: {
      type: "object",
      properties: { model: MODEL, layer: LAYER, kind: UNIT_KIND, index: { type: "integer", minimum: 0 } },
    },
    readOnly: false,
    untrusted: false,
    page: true,
  },
  {
    name: "get_current_view",
    title: "What the explorer shows",
    description: "Says what the explorer is showing the reader now: the page, the model, the layer, and the selected unit with its address.",
    inputSchema: { type: "object", properties: {} },
    readOnly: true,
    untrusted: false,
    page: true,
  },
];

/** What an agent is told about the tools as a whole (the MCP server's instructions). */
export const AGENT_INSTRUCTIONS =
  "Neuron Lens reads every MLP neuron and attention head of open language models (Qwen3.5, Qwen3, Olmicro, Olmo Hybrid, OLMo 3, Gemma 4, Pythia), " +
  "and the neurons of their attention: what a head carries (OV neurons), what a position is found by and looks for (K and Q neurons), and the slots of a Gated DeltaNet's memory (QK neurons), from their weights, " +
  "their activations over 15M tokens and their exact token drivers, and labels each with Claude Haiku 5.5. Start with list_models or search_units, " +
  "then read a unit with get_unit. Cite a unit by its address on neuron-lens.com. Labels are a model's reading of the evidence, with its confidence; " +
  "firings quote web text verbatim.";
