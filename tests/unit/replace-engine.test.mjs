import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyTemplate,
  renderRedirect,
  parseUrlVars,
  DEFAULT_REDIRECT_TEMPLATE,
} from "../helpers/load-engine.mjs";

const SAMPLE = "https://i.imgur.com/AbC123.jpg?w=600";

test("replace: single variable", () => {
  assert.equal(applyTemplate("{hostname}", parseUrlVars(SAMPLE)), "i.imgur.com");
});

test("replace: reconstruct the original URL from parts", () => {
  const out = renderRedirect(SAMPLE, "{scheme}://{host}/{urlPath}?{urlQuery}");
  assert.equal(out, "https://i.imgur.com/AbC123.jpg?w=600");
});

test("replace: host swap keeping path and query", () => {
  const out = renderRedirect(SAMPLE, "https://imgur2.com/{urlPath}?{urlQuery}");
  assert.equal(out, "https://imgur2.com/AbC123.jpg?w=600");
});

test("replace: {fullUrl} passes the whole URL through", () => {
  assert.equal(renderRedirect(SAMPLE, "{fullUrl}"), SAMPLE);
});

test("replace: .urlencode filter encodes a value", () => {
  const out = renderRedirect(SAMPLE, "{fullUrl.urlencode}");
  assert.equal(out, "https%3A%2F%2Fi.imgur.com%2FAbC123.jpg%3Fw%3D600");
});

test("replace: the DDG default encodes the imgur URL into the gate", () => {
  const out = renderRedirect(SAMPLE, DEFAULT_REDIRECT_TEMPLATE);
  assert.equal(
    out,
    "https://external-content.duckduckgo.com/iu/?u=" +
      "https%3A%2F%2Fi.imgur.com%2FAbC123.jpg%3Fw%3D600"
  );
});

test("replace: urlencode then urldecode round-trips", () => {
  assert.equal(renderRedirect(SAMPLE, "{fullUrl.urlencode.urldecode}"), SAMPLE);
});

test("replace: chained case filters apply left-to-right", () => {
  const vars = parseUrlVars(SAMPLE);
  assert.equal(applyTemplate("{hostname.upper}", vars), "I.IMGUR.COM");
  assert.equal(applyTemplate("{urlPath.upper.lower}", vars), "abc123.jpg");
});

test("replace: unknown variable resolves to empty string", () => {
  assert.equal(applyTemplate("[{nope}]", parseUrlVars(SAMPLE)), "[]");
});

test("replace: unknown filter passes the value through unchanged", () => {
  assert.equal(applyTemplate("{hostname.bogus}", parseUrlVars(SAMPLE)), "i.imgur.com");
});

test("replace: missing query token yields empty (the `??` optional case)", () => {
  const out = renderRedirect("https://i.imgur.com/x.jpg", "https://p.net/{urlPath}?{urlQuery}");
  assert.equal(out, "https://p.net/x.jpg?");
});

test("replace: multiple distinct tokens in one template", () => {
  const out = renderRedirect(SAMPLE, "{scheme}|{hostname}|{urlPath}|{urlQuery}");
  assert.equal(out, "https|i.imgur.com|AbC123.jpg|w=600");
});

test("replace: literal text outside tokens is preserved", () => {
  assert.equal(applyTemplate("prefix-{hostname}-suffix", parseUrlVars(SAMPLE)), "prefix-i.imgur.com-suffix");
});
