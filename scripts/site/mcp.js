// ---------- the MCP server at /mcp
//
// Neuron Lens as a remote MCP server, so an assistant (Claude's custom connectors, ChatGPT's, any MCP client) can
// search and read the catalog's units. It is the same worker as unfurl.js and costs nothing beyond the Pages project's
// Function requests: no session, no Durable Object, no storage. Its tools are the ones src/lib/agent-tools.ts describes
// (less the ones that act on the explorer in a page), which the site also offers in the page through WebMCP, and their
// answers are src/lib/agent-answers.ts's, for both.
//
// It speaks both eras of the protocol over Streamable HTTP, as the 2026-07-28 revision allows a server to: a request
// that carries its version in _meta (2026-07-28: no handshake, no session) is served statelessly, with the request
// headers that revision requires checked against the body; an `initialize` (2025-11-25, 2025-06-18, 2025-03-26) is
// answered, and that client's later requests are served the same, without a session (those revisions make one
// optional). Each answer is one JSON object; there is no stream to open (GET is 405). Every result is public and the
// same for everyone.
import SITE from "virtual:site";
import { Refused, addressOf, getLayer, getUnit, listModels, searchUnits } from "../../src/lib/agent-answers.ts";
import { AGENT_INSTRUCTIONS, AGENT_TOOLS } from "../../src/lib/agent-tools.ts";
import { DEFAULT_MODEL } from "../../src/lib/models.ts";
import { ATTENTION_SITES, hasSite } from "../../src/lib/units.ts";
import { readBlocks, readEasiest, readRows, readTitle, readUnit } from "./reader.js";

const MCP_MODERN = ["2026-07-28"];
const MCP_LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MCP_SERVER = { name: "neuron-lens", title: SITE.name, version: SITE.mcpVersion, websiteUrl: SITE.origin };
const MCP_CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, OPTIONS", "access-control-allow-headers": "*", "access-control-max-age": "86400" };
const MCP_MOST = 65536;   // bytes of a request body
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
export async function mcp(request, url) {
  if (url.pathname === "/mcp/server-card") return request.method === "GET" || request.method === "HEAD" ? serverCard() : new Response("Not found.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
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
    return mcpReply({ jsonrpc: "2.0", id, result: { protocolVersion: MCP_LEGACY.includes(asked) ? asked : MCP_LEGACY[0], capabilities: { tools: { listChanged: false } }, serverInfo: MCP_SERVER, instructions: AGENT_INSTRUCTIONS } });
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
    return mcpReply({ jsonrpc: "2.0", id, result: { ...done, supportedVersions: [...MCP_MODERN, ...MCP_LEGACY], capabilities: { tools: {} }, instructions: AGENT_INSTRUCTIONS, ttlMs: 3600000, cacheScope: "public" } });
  }
  if (method === "tools/list") return mcpReply({ jsonrpc: "2.0", id, result: { ...done, tools: mcpTools(), ttlMs: 3600000, cacheScope: "public" } });
  if (method === "tools/call") return mcpCall(id, params, done);
  return mcpError(id, -32601, `Method not found: ${method}`, null, 404);
}

/** The tools, as tools/list gives them, in a fixed order. */
const mcpTools = () => AGENT_TOOLS.filter((tool) => !tool.page).map((tool) => ({
  name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema,
  ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
  annotations: { title: tool.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}));

/** Each tool, given its input and how it reads the catalog (src/lib/agent-answers.ts). */
const TOOL_RUN = { list_models: listModels, search_units: searchUnits, get_unit: getUnit, get_layer: getLayer };

/** tools/call: its result as text and as structured content; a tool given what names nothing says why, as the result
 *  of a failed call (isError), so the model can correct itself. */
async function mcpCall(id, params, done) {
  const tool = typeof params.name === "string" && Object.hasOwn(TOOL_RUN, params.name) ? TOOL_RUN[params.name] : null;
  if (!tool) return mcpError(id, -32602, `Unknown tool: ${params.name}`);
  const input = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {};
  try {
    const value = await tool(input, readerFor(AbortSignal.timeout(8000)));
    return mcpReply({ jsonrpc: "2.0", id, result: { ...done, content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError: false } });
  } catch (error) {
    const said = error instanceof Refused ? error.message : `The catalog couldn't be read just now (${error?.name === "TimeoutError" ? "it took too long" : "an error"}); try again.`;
    return mcpReply({ jsonrpc: "2.0", id, result: { ...done, content: [{ type: "text", text: said }], isError: true } });
  }
}

// ---------- how the tools read here

/** A unit found by the words of its labels: every one of a query's words in a unit's label, or failing that some. A word
 *  counts where a label has it as a word or a word's start ("owl" in "owls" and "owl-related", not in "Bowl" or
 *  "slowly"), and counts more whole; in a script written without spaces (Chinese, Japanese), wherever it appears. */
function scorer(query) {
  const words = (/\s/.test(query) ? query.split(/\s+/) : [query]).map((word) => word.toLowerCase()).filter((word) => word && !STOP_WORDS.has(word));
  const asked = (words.length ? words : [query.toLowerCase()]).slice(0, 8), spaced = asked.map((word) => !UNSPACED.test(word));
  const score = (text) => {
    const lower = text.toLowerCase();
    let found = 0, whole = 0;
    asked.forEach((word, i) => {
      const at = spaced[i] ? wordIn(lower, word) : lower.includes(word) ? 2 : 0;
      if (at) found += 1, whole += at === 2 ? 1 : 0;
    });
    return found && found + whole / (2 * asked.length);
  };
  return { score, most: asked.length };
}
/** The labels searched here: each model's easiest MLP neurons' and its heads' and experts'. (The word index the explorer
 *  searches covers every unit, and is megabytes to read.) */
async function findWords(model, query, sites, most, signal) {
  if (!model.labelled) return { hits: [], note: `${model.name} isn't labelled yet, so only an id finds its units.` };
  const { score, most: all } = scorer(query), found = [];
  if (sites.includes("mlp")) {
    for (const { layer, unit, plus, minus, plusConf, minusConf } of await readEasiest(model.id, signal)) {
      for (const [pole, label, sure] of [[1, plus, plusConf], [-1, minus, minusConf]]) {
        const matched = label ? score(label) : 0;
        if (matched) found.push({ matched, sure, site: "mlp", layer, unit, pole, label });
      }
    }
  }
  for (const site of ["head", "expert"].filter((site) => sites.includes(site) && hasSite(model, site))) {
    for (const { layer, unit, labels } of await readBlocks(model.id, site, signal)) {
      const said = Object.values(labels).filter(([text]) => text), label = said.map(([text]) => text).join(" · "), matched = label ? score(label) : 0;
      if (matched) found.push({ matched, sure: 100 * Math.max(...said.map(([, sure]) => sure)), site, layer, unit, label });
    }
  }
  const every = found.filter(({ matched }) => Math.floor(matched) === all), best = (every.length ? every : found).sort((a, b) => b.matched - a.matched || b.sure - a.sure);
  const left = sites.filter((site) => ATTENTION_SITES.includes(site) && hasSite(model, site));
  const scope = `Searched the labels of ${model.name}'s easiest MLP neurons (the ones the labeller was surest of) and of its heads${model.experts ? " and experts" : ""}${left.length ? ", not of its attention's neurons" : ""}; the explorer's search at ${addressOf(model.id === DEFAULT_MODEL ? "/" : `/${model.id}`)} covers every unit.`;
  return { hits: best.slice(0, most), note: `${!every.length && found.length ? "No unit matches every word; these match some. " : ""}${scope}` };
}
/** The catalog as the answers read it (agent-answers.ts, AgentReader), within a request's time. A unit's reads and
 *  drivers name tokens by id, and need the model's whole vocabulary, so they are left to the explorer. */
const readerFor = (signal) => ({
  async unit(model, site, layer, unit) {
    const { detail, wires } = await readUnit(model.id, site, layer, unit, signal);
    return detail && { detail, wires };
  },
  titles(model, ids) {
    const soon = AbortSignal.any([signal, AbortSignal.timeout(3000)]);
    return Promise.all(ids.map((id) => readTitle(model.id, id, soon).catch(() => null)));
  },
  blocks: (model, site) => readBlocks(model.id, site, signal),
  rows: async (model, site, layer) => (site === "mlp" && model.labelled ? (await readEasiest(model.id, signal)).filter((row) => row.layer === layer) : readRows(model.id, site, layer, signal)),
  words: (model, query, sites, most) => findWords(model, query, sites, most, signal),
});

// ---------- telling agents the server is here: its Server Card, and the site's AI Catalog naming it

/** The MCP Server Card (the Server Cards extension, SEP-2127), at the address that extension reserves: /mcp/server-card. */
function serverCard() {
  return new Response(JSON.stringify({
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: SITE.mcpName,
    version: MCP_SERVER.version,
    title: SITE.name,
    description: "Search and read the labelled neurons of open language models, those of their MLPs and of their attention (OV, K, Q and QK), and their heads and experts, by their labels or their ids (L8n344, L20Q17, L20k300).",
    websiteUrl: SITE.origin,
    repository: { url: SITE.source, source: "github" },
    icons: [{ src: `${SITE.origin}/icon-192.png`, mimeType: "image/png", sizes: ["192x192"] }, { src: `${SITE.origin}/favicon.svg`, mimeType: "image/svg+xml", sizes: ["any"] }],
    remotes: [{ type: "streamable-http", url: `${SITE.origin}/mcp`, supportedProtocolVersions: [...MCP_MODERN, ...MCP_LEGACY] }],
  }, null, 2), { headers: { "content-type": "application/mcp-server-card+json", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}

/** /.well-known/ai-catalog.json: the AI Catalog that the Server Cards extension's discovery reads first. */
export function aiCatalog() {
  return new Response(JSON.stringify({
    specVersion: "1.0",
    entries: [{ identifier: `urn:air:${new URL(SITE.origin).host}:mcp:neuron-lens`, type: "application/mcp-server-card+json", url: `${SITE.origin}/mcp/server-card` }],
  }, null, 2), { headers: { "content-type": "application/ai-catalog+json", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}

/** /.well-known/api-catalog (RFC 9727): the site's one API, the MCP server, as a Linkset, with its Server Card as the
 *  description a machine reads and the Guide's part on assistants and llms.txt as those a person or agent reads. A
 *  HEAD gets the same headers, the Link to itself the RFC asks for among them. */
export function apiCatalog() {
  const self = `${SITE.origin}/.well-known/api-catalog`;
  return new Response(JSON.stringify({
    linkset: [{
      anchor: `${SITE.origin}/mcp`,
      "service-desc": [{ href: `${SITE.origin}/mcp/server-card`, type: "application/mcp-server-card+json" }],
      "service-doc": [{ href: `${SITE.origin}/guide#assistants`, type: "text/html" }, { href: `${SITE.origin}/llms.txt`, type: "text/markdown" }],
    }],
  }, null, 2), { headers: { "content-type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"', link: `<${self}>; rel="api-catalog"`, "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}
