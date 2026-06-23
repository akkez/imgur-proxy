// Load src/common.js into a sandbox exactly as a browser would run the classic
// script (no module system), and expose its functions for the tests.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const code = readFileSync(new URL("../src/common.js", import.meta.url), "utf8");

const sandbox = { URL, console, encodeURIComponent, decodeURIComponent };
vm.createContext(sandbox);

// Collect the const-scoped bindings the engine exposes (function declarations
// land on the context global automatically; const/let do not).
vm.runInContext(
  code +
    "\n;globalThis.__engine = { parseUrlVars, applyTemplate, renderRedirect," +
    " compileTemplateToDnr, DEFAULT_REDIRECT_TEMPLATE, PROXIED_HOSTS, TEMPLATE_FILTERS };",
  sandbox
);

export const {
  parseUrlVars,
  applyTemplate,
  renderRedirect,
  compileTemplateToDnr,
  DEFAULT_REDIRECT_TEMPLATE,
  PROXIED_HOSTS,
  TEMPLATE_FILTERS,
} = sandbox.__engine;
