// ---------- the MCP server at /mcp
//
// Neuron Lens as a remote MCP server, so an assistant (Claude's custom connectors, ChatGPT's, any MCP client) can
// search and read the catalog's units. It is the same worker as unfurl.js (meta.ts joins this file to it, so it uses
// that file's catalog readers and SITE) and costs nothing beyond the Pages project's Function requests: no session, no
// Durable Object, no storage. Its tools are the ones src/lib/agent-tools.ts describes (SITE.tools, less the ones that
// act on the explorer in a page), which the site also offers in the page through WebMCP (src/lib/webmcp.ts).
//
// It speaks both eras of the protocol over Streamable HTTP, as the 2026-07-28 revision allows a server to: a request
// that carries its version in _meta (2026-07-28: no handshake, no session) is served statelessly, with the request
// headers that revision requires checked against the body; an `initialize` (2025-11-25, 2025-06-18, 2025-03-26) is
// answered, and that client's later requests are served the same, without a session (those revisions make one
// optional). Each answer is one JSON object; there is no stream to open (GET is 405). Every result is public and the
// same for everyone. Within the Free plan's 10 ms of CPU a request: search reads the labels of each model's easiest
// MLP neurons and of its heads (the explorer's own search covers every unit), and a unit's reads, which need the model's
// vocabulary, are left to the explorer.

const MCP_MODERN = ["2026-07-28"];
const MCP_LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MCP_SERVER = { name: "neuron-lens", title: SITE.name, version: SITE.mcpVersion, websiteUrl: SITE.origin };
const MCP_CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, OPTIONS", "access-control-allow-headers": "*", "access-control-max-age": "86400" };
const MCP_MOST = 65536;   // bytes of a request body
/** As ROLES and PATTERN_NAMES in src/lib/data.ts. */
const HEAD_ROLES = [[1, "Induction head"], [2, "Duplicate-token head"], [4, "Previous-token head"], [8, "Self-attending head"], [16, "Sink head"], [32, "Carries the image"], [64, "Names the image"]];
const HEAD_PATTERN = ["sink", "previous", "self", "induction", "duplicate"];
/** A letter or digit of any script; a script written without spaces between words. */
const WORDISH = /[\p{L}\p{N}]/u, UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/** Where a word stands in a lowercased text: 2 as a whole word, 1 as a word's start, 0 not at all. */
function wordIn(lower, word) {
  let best = 0;
  for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + 1)) {
    if (at > 0 && WORDISH.test(lower[at - 1])) continue;
    const after = lower[at + word.length];
    if (after === undefined || !WORDISH.test(after)) return 2;
    best = 1;
  }
  return best;
}
const STOP_WORDS = new Set(["a", "an", "the", "of", "and", "or", "in", "on", "to", "for", "with", "that", "is", "are", "neuron", "neurons", "mlp", "head", "heads", "unit", "units", "about", "fires", "fire"]);

const mcpReply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), {
  status, headers: { ...(body === null ? {} : { "content-type": "application/json" }), "cache-control": "no-store", "x-content-type-options": "nosniff", ...MCP_CORS, ...headers },
});
const mcpError = (id, code, message, data, status = 200) => mcpReply({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error: { code, message, ...(data ? { data } : {}) } }, status);
/** An Mcp-Name header as sent: plain, or Base64 between =?base64? and ?= (the 2026-07-28 transport's value encoding). */
function mcpHeaderValue(value) {
  const sentinel = value?.match(/^=\?base64\?(.*)\?=$/);
  if (!sentinel) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(sentinel[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}
/** Any https origin may call (the server is public and reads only), and a local page's, for a developer's own tools.
 *  Another (a plain-http site's, or a sandboxed frame's "null") is refused, as the transport asks of every server. */
const mcpOriginAllowed = (origin) => !origin || /^https:\/\/[^/]+$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);

/** /mcp and its Server Card. */
async function mcp(request, url) {
  if (url.pathname === "/mcp/server-card") return request.method === "GET" || request.method === "HEAD" ? serverCard() : notFound();
  if (request.method === "OPTIONS") return mcpReply(null, 204);
  if (request.method !== "POST") return mcpReply(null, 405, { allow: "POST, OPTIONS" });
  if (!mcpOriginAllowed(request.headers.get("origin"))) return mcpError(undefined, -32600, "Origin not allowed", null, 403);
  const text = await request.text();
  if (text.length > MCP_MOST) return mcpError(undefined, -32600, "Request too large", null, 413);
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    return mcpError(undefined, -32700, "Parse error", null, 400);
  }
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return mcpError(message?.id, -32600, "Invalid request: one JSON-RPC 2.0 message a POST", null, 400);
  const { id, method } = message, params = message.params ?? {};
  // A notification (notifications/initialized from a client of an earlier revision) needs no answer.
  if (id === undefined) return mcpReply(null, 202);
  if (method === "initialize") {
    const asked = params.protocolVersion;
    return mcpReply({ jsonrpc: "2.0", id, result: { protocolVersion: MCP_LEGACY.includes(asked) ? asked : MCP_LEGACY[0], capabilities: { tools: { listChanged: false } }, serverInfo: MCP_SERVER, instructions: SITE.instructions } });
  }
  const version = params._meta?.["io.modelcontextprotocol/protocolVersion"], header = request.headers.get("mcp-protocol-version");
  if (version !== undefined || MCP_MODERN.includes(header)) return mcpModern(request, id, method, params, version, header);
  // A client of an earlier revision, after its initialize.
  if (header && !MCP_LEGACY.includes(header)) return mcpError(id, -32600, `Unsupported MCP-Protocol-Version ${header}`, { supported: [...MCP_MODERN, ...MCP_LEGACY] }, 400);
  if (method === "ping") return mcpReply({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") return mcpReply({ jsonrpc: "2.0", id, result: { tools: mcpTools() } });
  if (method === "tools/call") return mcpCall(id, params, {});
  return mcpError(id, -32601, `Method not found: ${method}`);
}

/** A request of the 2026-07-28 revision: its version, its headers against its body, then the method. */
function mcpModern(request, id, method, params, version, header) {
  const done = { resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": { name: MCP_SERVER.name, version: MCP_SERVER.version } } };
  if (!MCP_MODERN.includes(version)) return mcpError(id, -32022, "Unsupported protocol version", { supported: [...MCP_MODERN, ...MCP_LEGACY], requested: version ?? null }, 400);
  const mismatch = (name, sent, body) => mcpError(id, -32020, `Header mismatch: ${name} ${sent === null ? "is missing" : `'${sent}' does not match the body's '${body}'`}`, null, 400);
  if (header !== version) return mismatch("MCP-Protocol-Version", header, version);
  const sentMethod = request.headers.get("mcp-method");
  if (sentMethod !== method) return mismatch("Mcp-Method", sentMethod, method);
  if (method === "tools/call") {
    const sentName = request.headers.get("mcp-name");
    if (mcpHeaderValue(sentName) !== params.name) return mismatch("Mcp-Name", sentName, params.name);
  }
  if (method === "server/discover") {
    return mcpReply({ jsonrpc: "2.0", id, result: { ...done, supportedVersions: [...MCP_MODERN, ...MCP_LEGACY], capabilities: { tools: {} }, instructions: SITE.instructions, ttlMs: 3600000, cacheScope: "public" } });
  }
  if (method === "tools/list") return mcpReply({ jsonrpc: "2.0", id, result: { ...done, tools: mcpTools(), ttlMs: 3600000, cacheScope: "public" } });
  if (method === "tools/call") return mcpCall(id, params, done);
  return mcpError(id, -32601, `Method not found: ${method}`, null, 404);
}

/** The tools, as tools/list gives them, in a fixed order. */
const mcpTools = () => SITE.tools.map((tool) => ({
  name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema,
  ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
  annotations: { title: tool.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}));

class ToolRefusal extends Error {}
const TOOL_RUN = { list_models: toolModels, search_units: toolSearch, get_unit: toolUnit, get_layer: toolGetLayer };

/** tools/call: its result as text and as structured content; a tool given what names nothing says why, as the result
 *  of a failed call (isError), so the model can correct itself. */
async function mcpCall(id, params, done) {
  const tool = typeof params.name === "string" && Object.hasOwn(TOOL_RUN, params.name) ? TOOL_RUN[params.name] : null;
  if (!tool) return mcpError(id, -32602, `Unknown tool: ${params.name}`);
  const input = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {};
  try {
    const value = await tool(input, AbortSignal.timeout(8000));
    return mcpReply({ jsonrpc: "2.0", id, result: { ...done, content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError: false } });
  } catch (error) {
    const said = error instanceof ToolRefusal ? error.message : `The catalog couldn't be read just now (${error?.name === "TimeoutError" ? "it took too long" : "an error"}); try again.`;
    return mcpReply({ jsonrpc: "2.0", id, result: { ...done, content: [{ type: "text", text: said }], isError: true } });
  }
}

// ---------- the tools

const toolAddress = (path) => `${SITE.origin}${path}`;
/** Each kind's letters in its id and address: a unit's in lower case (an MLP neuron's n, an OV neuron's ov, a QK neuron's
 *  qk), and a block's (what owns the weights its units are channels of) in capitals. A head's are its layer's kind: Q in a
 *  softmax attention layer, V in a Gated DeltaNet layer (lettersOf in unfurl.js). The search also returns a sparse layer's
 *  experts (N) and a DeltaNet layer's key heads (QK heads), which get_unit doesn't read. */
const TOOL_LETTERS = { mlp_neuron: "n", ov_neuron: "ov", qk_neuron: "qk", expert: "N", qk_head: "QK" };
const toolLetters = (model, layer, kind) => (kind === "head" ? (deltaNetAt(model, layer) ? "V" : "Q") : TOOL_LETTERS[kind]);
/** A kind as a reader says it: "MLP neuron", "head", "OV neuron", "QK neuron", "expert", "QK head". */
const TOOL_NOUNS = { mlp_neuron: "MLP neuron", head: "head", ov_neuron: "OV neuron", qk_neuron: "QK neuron", expert: "expert", qk_head: "QK head" };
const toolId = (model, layer, kind, index) => `L${layer}${toolLetters(model, layer, kind)}${index}`;
const toolUnitPath = (id, model, layer, kind, index) => `/${id}/L${layer}/${toolLetters(model, layer, kind)}${index}`;
/** How many units of a kind a layer has (an OV neuron's and a QK neuron's layers differ: models.ts's attnAt). */
const toolCount = (model, layer, kind) => (kind === "head" ? headsAt(model, layer) : kind === "ov_neuron" ? model.attnLayers?.[layer] ?? model.attn
  : kind === "qk_neuron" ? model.queryLayers?.[layer] ?? 0 : kind === "expert" ? model.experts ?? 0 : kind === "qk_head" ? keyHeadsAt(model, layer) : model.mlp);
/** What an id names, as the explorer's search reads one (parseRefs in src/lib/data.ts): its letters in any case, and as
 *  ids were written before. Where only case separates two readings, both: n<k> (or mlp<k>) an MLP neuron and, in a sparse
 *  layer, an expert; qk<k> a QK neuron and the QK head of that number; q<k> a Q head in a softmax layer and, as QK neurons
 *  were first written, a QK neuron in a DeltaNet layer (a layer is one or the other). */
function toolReadings(model, layer, letters) {
  const delta = deltaNetAt(model, layer);
  return {
    n: ["mlp_neuron", "expert"], mlp: ["mlp_neuron", "expert"], ov: ["ov_neuron"], a: ["ov_neuron"], qk: ["qk_neuron", "qk_head"],
    q: [delta ? "qk_neuron" : "head"], v: delta ? ["head"] : [], h: ["head"], e: ["expert"],
  }[letters] ?? [];
}
const toolTotal = (model, kind) => Array.from({ length: model.layers }, (_, layer) => toolCount(model, layer, kind)).reduce((sum, n) => sum + n, 0);
function toolModel(input) {
  const id = input.model ?? SITE.defaultModel;
  if (typeof id !== "string" || !Object.hasOwn(SITE.models, id)) throw new ToolRefusal(`No model "${String(id)}". list_models gives the ids: ${SITE.order.join(", ")}.`);
  return { id, model: SITE.models[id] };
}
function toolLayerOf(input, model) {
  const layer = input.layer;
  if (!Number.isInteger(layer) || layer < 0 || layer >= model.layers) throw new ToolRefusal(`${model.name} has layers 0 to ${model.layers - 1}.`);
  return layer;
}
/** The kind a tool is asked for, of those it takes (default the first); any other is refused, naming them. */
function toolKindOf(input, kinds) {
  if (input.kind === undefined) return kinds[0];
  if (typeof input.kind === "string" && kinds.includes(input.kind)) return input.kind;
  throw new ToolRefusal(`No kind "${String(input.kind)}": kind is one of ${kinds.map((kind) => `"${kind}"`).join(", ")}.`);
}
const toolKind = (input) => toolKindOf(input, ["mlp_neuron", "head"]);
const toolUnitKind = (input) => toolKindOf(input, ["mlp_neuron", "head", "ov_neuron", "qk_neuron"]);
const toolBand = (model, layer) => model.bands.find((b) => layer <= b.last) ?? model.bands[model.bands.length - 1];
const toolLabels = (id, model) => (!model.labels ? "none" : model.labels === id ? "own" : "lent");
/** A firing: its text with the token it fires on marked ⟦ ⟧ (and a head's attended token ⟪ ⟫), and its English. */
const toolFiring = ([text, en]) => (en ? { text, english: en } : { text });
const sure = (value) => (typeof value === "number" ? Math.round(percent(value)) : null);
/** A layer's heads' rows, with a borrower's lent labels. */
async function toolHeadRows(id, model, signal) {
  const own = (await json(id, "heads/index.json", signal)).heads;
  if (!model.labels || model.labels === id) return own;
  const lent = new Map((await json(model.labels, "heads/index.json", signal)).heads.map((row) => [`${row[0]}:${row[1]}`, row]));
  return own.map((row) => { const theirs = lent.get(`${row[0]}:${row[1]}`); return theirs ? [row[0], row[1], row[2], theirs[3], theirs[4], theirs[5], theirs[6], theirs[7], theirs[8], row[9], theirs[10]] : row; });
}

async function toolModels() {
  return {
    models: SITE.order.map((id) => {
      const model = SITE.models[id];
      return {
        id, name: model.name, huggingFace: `https://huggingface.co/${model.hub}`,
        layers: model.layers, mlpNeuronsPerLayer: model.mlp, headsPerLayer: model.heads,
        mlpNeurons: model.layers * model.mlp, heads: model.totalHeads ?? model.layers * model.heads,
        ...(model.attn ? { ovNeurons: toolTotal(model, "ov_neuron") } : {}), ...(model.queryLayers ? { qkNeurons: toolTotal(model, "qk_neuron") } : {}),
        labels: toolLabels(id, model), ...(model.labels && model.labels !== id ? { labelsFrom: model.labels } : {}),
        bands: model.bands.map((band) => ({ name: band.full, layers: [band.first, band.last], summary: band.summary })),
        address: toolAddress(id === SITE.defaultModel ? "/" : `/${id}`),
      };
    }),
  };
}

async function toolSearch(input, signal) {
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 200) : "";
  const kind = toolKindOf(input, ["any", "mlp_neuron", "head"]);
  const limit = Math.min(50, Math.max(1, Number.isInteger(input.limit) ? input.limit : 10));
  const { id, model } = toolModel(input);
  const out = (results, note) => ({ model: id, query, results, ...(note ? { note } : {}) });
  if (!query) return out([], "Give some words to find, or a unit's id.");
  // An id ("L8 n344", "L8n344", "8n344", "L20Q17", "L21V19", "L10ov371", "L7qk440", "L24N17", "L21QK9", or as ids
  // were written before, "L8mlp344", "L20h17", "L10a371", "L7q440", "L24e17") or a unit's address, in any case.
  const ref = query.match(/^(?:https?:\/\/[^/]+)?\/?(?:([a-z0-9.-]+)\/)?(?:L(\d{1,2})\s*[·./ ]?\s*|(\d{1,2})(?=mlp|ov|qk|[nhaqve]))(mlp|ov|qk|[nhaqve])\s*(\d{1,6})$/i);
  if (ref) {
    const there = ref[1] && Object.hasOwn(SITE.models, ref[1].toLowerCase()) ? ref[1].toLowerCase() : id, at = SITE.models[there];
    const layer = Number(ref[2] ?? ref[3]), letters = ref[4].toLowerCase(), index = Number(ref[5]);
    // (Where only case tells two apart, the one the case typed names comes first, as in the explorer's search.)
    const read = toolReadings(at, layer, letters), kinds = layer < at.layers ? (ref[4] !== letters ? [...read].reverse() : read).filter((kind) => index < toolCount(at, layer, kind)) : [];
    if (!kinds.length) return { model: there, query, results: [], note: `${at.name} has no unit ${ref[4]}${index} in layer ${layer}.` };
    return {
      model: there, query,
      results: kinds.map((kind) => ({ id: toolId(at, layer, kind, index), model: there, kind, layer, index, label: "", address: toolAddress(toolUnitPath(there, at, layer, kind, index)) })),
      note: `${kinds.length > 1 ? letters === "n" || letters === "mlp" ? "Only case tells these two apart: n is an MLP neuron, N an expert, which owns the weights. " : "Only case tells these two apart: qk is a QK neuron, QK a QK head, which owns the weights. " : ""}Matched by its id: read ${kinds.length > 1 ? "a unit" : "it"} with get_unit${kinds.some((kind) => kind === "expert" || kind === "qk_head") ? " (an expert or a QK head is read in the explorer, at its address)" : ""}.`,
    };
  }
  const words = (/\s/.test(query) ? query.split(/\s+/) : [query]).map((word) => word.toLowerCase()).filter((word) => word && !STOP_WORDS.has(word));
  const asked = (words.length ? words : [query.toLowerCase()]).slice(0, 8);
  const hits = [];
  // A word counts where a label has it as a word or a word's start ("owl" in "owls" and "owl-related", not in "Bowl" or
  // "slowly"), and counts more whole; in a script written without spaces (Chinese, Japanese), wherever it appears.
  // (By indexOf and one character either side: the free plan gives a request 10 ms of CPU.)
  const spaced = asked.map((word) => !UNSPACED.test(word));
  const score = (text) => {
    const lower = text.toLowerCase();
    let found = 0, whole = 0;
    asked.forEach((word, i) => {
      const at = spaced[i] ? wordIn(lower, word) : lower.includes(word) ? 2 : 0;
      if (at) found += 1, whole += at === 2 ? 1 : 0;
    });
    return found && found + whole / (2 * asked.length);
  };
  if (kind !== "head" && model.labels) {
    for (const [layer, n, plus, minus, , , plusSure, minusSure] of (await json(model.labels, "index.json", signal)).neurons) {
      for (const [side, label, certainty] of [["+", plus, plusSure], ["−", minus, minusSure]]) {
        const matched = label ? score(label) : 0;
        if (matched) hits.push({ matched, certainty, result: { id: `L${layer}n${n}`, model: id, kind: "mlp_neuron", layer, index: n, side, label, address: toolAddress(toolUnitPath(id, model, layer, "mlp_neuron", n)) } });
      }
    }
  }
  if (kind !== "mlp_neuron") {
    for (const [layer, h, , fires, attends, writes, fc, ac, wc] of await toolHeadRows(id, model, signal)) {
      const label = [fires, attends, writes].filter(Boolean).join(" · "), matched = label ? score(label) : 0;
      if (matched) hits.push({ matched, certainty: Math.max(fc, ac, wc), result: { id: toolId(model, layer, "head", h), model: id, kind: "head", layer, index: h, label, address: toolAddress(toolUnitPath(id, model, layer, "head", h)) } });
    }
  }
  const all = hits.filter((hit) => Math.floor(hit.matched) === asked.length), best = all.length ? all : hits;
  best.sort((a, b) => b.matched - a.matched || b.certainty - a.certainty);
  const scope = model.labels ? `Searched the labels of ${model.name}'s easiest MLP neurons (the ones the labeller was surest of) and of its heads; the explorer's search at ${toolAddress(id === SITE.defaultModel ? "/" : `/${id}`)} covers every unit.` : `${model.name} isn't labelled yet, so only an id finds its units.`;
  return out(best.slice(0, limit).map((hit) => hit.result), `${!all.length && hits.length ? "No unit matches every word; these match some. " : ""}${scope}`);
}

/** An MLP neuron's two records and its detail, from a build: the model's own, or the one whose labels it shows. */
async function toolNeuron(source, model, layer, index, signal) {
  const records = await Promise.all(Array.from({ length: model.poles ?? 2 }, (_, side) => readPole(source, model, layer, index + side * model.mlp, signal)));
  const { pack, offset, length } = record(records[0].bytes);
  const detail = length ? JSON.parse(await inflate((await range(await objectUrl(source, `mlp/L${pad(layer)}/units-${pad(pack)}.bin`, signal), offset, length, signal)).bytes)) : null;
  return { records, detail };
}

async function toolUnit(input, signal) {
  const { id, model } = toolModel(input), layer = toolLayerOf(input, model), kind = toolUnitKind(input), index = input.index;
  const most = toolCount(model, layer, kind), noun = kind === "head" ? `${toolLetters(model, layer, kind)} head` : TOOL_NOUNS[kind];
  if (!most) throw new ToolRefusal(`Layer ${layer} of ${model.name} has no ${noun}s.`);
  if (!Number.isInteger(index) || index < 0 || index >= most) throw new ToolRefusal(`Layer ${layer} of ${model.name} has ${noun}s 0 to ${most - 1}.`);
  const source = model.labels ?? id, band = toolBand(model, layer);
  const base = {
    id: toolId(model, layer, kind, index), model: id, modelName: model.name, kind, layer, index, band: band.full,
    address: toolAddress(toolUnitPath(id, model, layer, kind, index)),
    labelledBy: !model.labels ? null : model.labels === id ? "Claude Haiku 5.5" : `Claude Haiku 5.5, written for ${SITE.models[model.labels].name}`,
  };
  if (kind === "head") {
    const file = `heads/L${pad(layer)}.json`;
    const [own, lent] = await Promise.all([json(id, file, signal), source === id ? null : json(source, file, signal)]);
    const head = own.heads.find((h) => h.h === index), label = (lent?.heads.find((h) => h.h === index) ?? head)?.label ?? {};
    if (!head) throw new ToolRefusal(`${base.id} of ${model.name} isn't in the catalog.`);
    return {
      ...base, headKind: noun,
      ...(model.labels ? { firesOn: label.fires, firesOnSure: sure(label.fc), attendsTo: label.attends, attendsToSure: sure(label.ac), writes: label.writes, writesSure: sure(label.wc) } : {}),
      roles: HEAD_ROLES.filter(([bit]) => (head.roles & bit) !== 0).map(([, name]) => name),
      pattern: Object.fromEntries(HEAD_PATTERN.map((name, i) => [name, head.pattern?.[i] ?? null])),
      kvHead: head.kv,
      // A V head reads its key head's memory: that QK head's id.
      ...(deltaNetAt(model, layer) && Number.isInteger(head.kv) ? { keyHeadId: toolId(model, layer, "qk_head", head.kv) } : {}),
      topTokens: (head.peaks ?? []).slice(0, 12).map(([token]) => token),
      firings: (head.contexts ?? []).slice(0, 5).map(toolFiring),
      note: `The explorer shows its weight reads, drivers and connections: ${base.address}`,
    };
  }
  if (kind === "ov_neuron" || kind === "qk_neuron") return toolChannel(base, id, model, layer, kind, index, signal);
  const [own, lent] = await Promise.all([toolNeuron(id, model, layer, index, signal), source === id ? null : toolNeuron(source, model, layer, index, signal)]);
  if (!own.detail) return { ...base, sides: [], note: "A near-silent MLP neuron: it almost never fires, so the catalog keeps no detail for it." };
  const soon = AbortSignal.any([signal, AbortSignal.timeout(3000)]);
  const sides = await Promise.all(own.detail.poles.map(async (pole, i) => {
    const label = (lent?.detail ?? own.detail).poles[i]?.label ?? {};
    const facts = { side: i === 0 ? "+" : "−" };
    if (pole.silent) return { ...facts, nearSilent: true };
    const named = async (list) => (await Promise.allSettled(links(own.records[i].bytes, list, model).slice(0, 5).map((link) => namedRow(link, id, source, model, soon))))
      .filter((row) => row.status === "fulfilled" && row.value).map(({ value }) => ({ id: value.name, label: value.title, pushes: value.against ? "against" : "toward", address: toolAddress(value.path) }));
    const [drivenBy, drives] = await Promise.all([named(DRIVEN), named(DRIVES)]);
    return {
      ...facts,
      ...(model.labels ? { firesOn: label.fires, firesOnSure: sure(label.fc), makesTheModelSay: label.writes, makesTheModelSaySure: sure(label.wc) } : {}),
      firesOnShareOfTokens: pole.act?.rate ?? null,
      topTokens: (pole.peaks ?? []).slice(0, 12).map(([token]) => token),
      firings: (pole.contexts ?? []).slice(0, 5).map(toolFiring),
      nextTokens: (pole.next ?? []).slice(0, 8).map(([token]) => token),
      drivenBy, drives,
    };
  }));
  return { ...base, sides, note: `The explorer shows each side's weight reads and exact drivers too: ${base.address}` };
}

/** An OV neuron or a QK neuron, from its model's own build (unfurl.js's readChannel): each side with its labels and its
 *  firings. A QK neuron's faces are its query side's (fires on), its key side's (attends to) and its write's, and each
 *  sign has its key side's evidence and its query side's. Its connections are left to the explorer. */
async function toolChannel(base, id, model, layer, kind, index, signal) {
  const query = kind === "qk_neuron", { detail } = await readChannel(id, model, layer, query ? "qk" : "ov", index, signal);
  if (!detail) return { ...base, sides: [], note: `A near-silent ${TOOL_NOUNS[kind]}: it almost never fires, so the catalog keeps no detail for it.` };
  const named = detail.poles.some((pole) => Object.values(pole.label ?? {}).some((value) => typeof value === "string" && value));
  const evidence = (side) => side.silent ? { nearSilent: true } : {
    firesOnShareOfTokens: side.act?.rate ?? null,
    topTokens: (side.peaks ?? []).slice(0, 12).map(([token]) => token),
    firings: (side.contexts ?? []).slice(0, 5).map(toolFiring),
    nextTokens: (side.next ?? []).slice(0, 8).map(([token]) => token),
    ...(side.sources ? { attendedTokens: side.sources.slice(0, 10).map(([token]) => token) } : {}),
  };
  const sides = detail.poles.map((pole, i) => {
    const facts = { side: i === 0 ? "+" : "−" }, label = pole.label ?? {};
    if (pole.silent) return { ...facts, nearSilent: true };
    const labels = !named ? {} : query
      ? { firesOn: label.query, firesOnSure: sure(label.qc), attendsTo: label.key, attendsToSure: sure(label.kc), writes: label.writes, writesSure: sure(label.wc) }
      : { firesOn: label.fires, firesOnSure: sure(label.fc), attendsTo: label.attends, attendsToSure: sure(label.ac), writes: label.writes, writesSure: sure(label.wc) };
    return { ...facts, ...labels, ...(query ? { query: evidence(pole.q), key: evidence(pole.k), keyQueryCosine: pole.cos ?? null } : evidence(pole)) };
  });
  return {
    ...base, ...(named ? {} : { labelledBy: null }),
    ...(query ? { keyHead: detail.h, keyHeadId: toolId(model, layer, "qk_head", detail.h) } : { head: detail.h, headId: toolId(model, layer, "head", detail.h) }), channel: detail.c,
    sides,
    note: `The explorer shows each side's weight reads, the stream at its firings and its connections: ${base.address}`,
  };
}

async function toolGetLayer(input, signal) {
  const { id, model } = toolModel(input), layer = toolLayerOf(input, model), kind = toolKind(input), band = toolBand(model, layer);
  const facts = { model: id, modelName: model.name, layer, kind, band: band.full, bandSummary: band.summary, address: toolAddress(`/${id}/L${layer}${kind === "head" ? "/heads" : ""}`) };
  if (kind === "head") {
    const rows = (await toolHeadRows(id, model, signal)).filter((row) => row[0] === layer).sort((a, b) => a[1] - b[1]);
    return {
      ...facts,
      headKind: `${toolLetters(model, layer, "head")} head`,
      heads: rows.map(([, h, kv, fires, attends, writes, fc, ac, wc]) => ({ id: toolId(model, layer, "head", h), index: h, kvHead: kv, firesOn: fires, firesOnSure: fc, attendsTo: attends, attendsToSure: ac, writes, writesSure: wc, address: toolAddress(toolUnitPath(id, model, layer, "head", h)) })),
    };
  }
  if (!model.labels) return { ...facts, mlpNeurons: [], note: `${model.name} isn't labelled yet: the explorer lists every MLP neuron of the layer with its evidence at ${facts.address}.` };
  const rows = (await json(model.labels, "index.json", signal)).neurons.filter((row) => row[0] === layer).sort((a, b) => a[1] - b[1]);
  return {
    ...facts, listed: "the MLP neurons the labeller was surest of",
    mlpNeurons: rows.map(([, n, plus, minus, , , plusSure, minusSure]) => ({ id: `L${layer}n${n}`, index: n, plus, plusSure, minus, minusSure, address: toolAddress(toolUnitPath(id, model, layer, "mlp_neuron", n)) })),
  };
}

// ---------- telling agents the server is here: its Server Card, and the site's AI Catalog naming it

/** The MCP Server Card (the Server Cards extension, SEP-2127), at the address that extension reserves: /mcp/server-card. */
function serverCard() {
  return new Response(JSON.stringify({
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: SITE.mcpName,
    version: MCP_SERVER.version,
    title: SITE.name,
    description: "Search and read the labelled MLP neurons, attention heads (Q heads and V heads), OV neurons and QK neurons of open language models, by their labels or their ids (L8n344, L20Q17).",
    websiteUrl: SITE.origin,
    repository: { url: SITE.source, source: "github" },
    icons: [{ src: `${SITE.origin}/icon-192.png`, mimeType: "image/png", sizes: ["192x192"] }, { src: `${SITE.origin}/favicon.svg`, mimeType: "image/svg+xml", sizes: ["any"] }],
    remotes: [{ type: "streamable-http", url: `${SITE.origin}/mcp`, supportedProtocolVersions: [...MCP_MODERN, ...MCP_LEGACY] }],
  }, null, 2), { headers: { "content-type": "application/mcp-server-card+json", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}

/** /.well-known/ai-catalog.json: the AI Catalog that the Server Cards extension's discovery reads first. */
function aiCatalog() {
  return new Response(JSON.stringify({
    specVersion: "1.0",
    entries: [{ identifier: `urn:air:${new URL(SITE.origin).host}:mcp:neuron-lens`, type: "application/mcp-server-card+json", url: `${SITE.origin}/mcp/server-card` }],
  }, null, 2), { headers: { "content-type": "application/ai-catalog+json", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}

/** /.well-known/api-catalog (RFC 9727): the site's one API, the MCP server, as a Linkset, with its Server Card as the
 *  description a machine reads and the Guide's part on assistants and llms.txt as those a person or agent reads. A
 *  HEAD gets the same headers, the Link to itself the RFC asks for among them. */
function apiCatalog() {
  const self = `${SITE.origin}/.well-known/api-catalog`;
  return new Response(JSON.stringify({
    linkset: [{
      anchor: `${SITE.origin}/mcp`,
      "service-desc": [{ href: `${SITE.origin}/mcp/server-card`, type: "application/mcp-server-card+json" }],
      "service-doc": [{ href: `${SITE.origin}/guide#assistants`, type: "text/html" }, { href: `${SITE.origin}/llms.txt`, type: "text/markdown" }],
    }],
  }, null, 2), { headers: { "content-type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"', link: `<${self}>; rel="api-catalog"`, "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}
