import { test } from "node:test";
import assert from "node:assert/strict";
import { compileTemplateToDnr, DEFAULT_REDIRECT_TEMPLATE } from "./load-engine.mjs";

test("dnr: the urlencode default cannot be compiled (Chrome limitation)", () => {
  assert.equal(compileTemplateToDnr(DEFAULT_REDIRECT_TEMPLATE), null);
});

test("dnr: any filtered token is unsupported", () => {
  assert.equal(compileTemplateToDnr("https://p.net/{urlPath.upper}"), null);
});

test("dnr: filterless host swap compiles to a regexSubstitution", () => {
  const c = compileTemplateToDnr("https://imgur2.com/{urlPath}?{urlQuery}");
  assert.ok(c);
  assert.equal(c.regexSubstitution, "https://imgur2.com/\\3?\\4");
});

test("dnr: capturable parts map to backreferences", () => {
  const c = compileTemplateToDnr("{scheme}://{host}/{urlPath}");
  assert.equal(c.regexSubstitution, "\\1://\\2/\\3");
});

test("dnr: {fullUrl} maps to the whole-match backreference", () => {
  assert.equal(compileTemplateToDnr("x/{fullUrl}").regexSubstitution, "x/\\0");
});
