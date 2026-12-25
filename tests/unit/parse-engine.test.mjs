import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUrlVars } from "../helpers/load-engine.mjs";

test("parse: full imgur image URL with query", () => {
  const v = parseUrlVars("https://i.imgur.com/AbC123.jpg?w=600&h=400");
  assert.equal(v.fullUrl, "https://i.imgur.com/AbC123.jpg?w=600&h=400");
  assert.equal(v.scheme, "https");
  assert.equal(v.hostname, "i.imgur.com");
  assert.equal(v.port, "");
  assert.equal(v.host, "i.imgur.com");
  assert.equal(v.urlPath, "AbC123.jpg");
  assert.equal(v.urlQuery, "w=600&h=400");
});

test("parse: fullUrl is the exact input, not re-normalized", () => {
  const raw = "https://i.imgur.com/x.png?a=1&a=2";
  assert.equal(parseUrlVars(raw).fullUrl, raw);
});

test("parse: nested path, no leading slash", () => {
  const v = parseUrlVars("https://i.imgur.com/a/b/c.gif");
  assert.equal(v.urlPath, "a/b/c.gif");
});

test("parse: missing query is empty string", () => {
  const v = parseUrlVars("https://i.imgur.com/x.jpg");
  assert.equal(v.urlQuery, "");
});

test("parse: explicit port populates port and host", () => {
  const v = parseUrlVars("http://i.imgur.com:8080/x.jpg");
  assert.equal(v.scheme, "http");
  assert.equal(v.port, "8080");
  assert.equal(v.host, "i.imgur.com:8080");
  assert.equal(v.hostname, "i.imgur.com");
});

test("parse: subdomain hostname is preserved", () => {
  assert.equal(parseUrlVars("https://www.imgur.com/gallery/x").hostname, "www.imgur.com");
});

test("parse: root path is empty string", () => {
  assert.equal(parseUrlVars("https://i.imgur.com/").urlPath, "");
});
