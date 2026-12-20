import { mount } from "svelte";
import App from "./App.svelte";
import "@stdlogits/logprob/logprob.css";
import "./styles/site.css";
import { setTranslator } from "@stdlogits/logprob";
import { translator } from "./lib/translate.svelte";
import { holdSnapshot } from "./lib/snapshot";
import type { ModelContext } from "./lib/webmcp";

// Logprob draws the English for foreign text; the site's translations supply it.
setTranslator(translator);
const target = document.getElementById("app")!;
// The page's words for readers that run no script give way to the app, which keeps them in case its first view
// can't load (lib/snapshot.ts).
holdSnapshot(target);
mount(App, { target });

// An AI agent in a browser with WebMCP (lib/webmcp.ts) gets the site's tools; the module loads only there, and agents
// are told to wait for the tools while it does.
const context = (document as Document & { modelContext?: ModelContext }).modelContext;
if (context) {
  const registered = import("./lib/webmcp").then(({ registerAgentTools }) => registerAgentTools(context));
  context.waitForToolsUntil?.(registered);
}
