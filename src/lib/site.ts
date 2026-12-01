// The site's name and address. The app's canonical links and everything the build writes about the
// site (scripts/site/meta.ts: the head, llms.txt, the sitemap) take them from here.
export const SITE_NAME = "Neuron Lens";
export const ORIGIN = "https://neuron-lens.com";
/** Chrome's WebMCP origin trial token for https://neuron-lens.com (https://developer.chrome.com/origintrials, "WebMCP",
 * Chrome 149 to 162): with one, Chrome offers the site's agent tools (lib/webmcp.ts) to every visitor's agent, not only
 * where the testing flag is on. meta.ts writes it into every page; empty, nothing is written. Tokens expire: renew it. */
export const WEBMCP_ORIGIN_TRIAL = "";
/** The home page's title, in words a search for it would use (index.html's, set by meta.ts; the explorer's at /). */
export const HOME_TITLE = "Neuron Lens: what each neuron and attention head in open LLMs does";
