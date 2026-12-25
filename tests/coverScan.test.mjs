import test from "node:test";
import assert from "node:assert/strict";
import { cleanCoverText, coverQueryFromIdentity, extractCoverQuery, parseVisionResponse } from "../js/coverScan.js";

test("cover text cleanup strips bestseller and edition noise", () => {
  const cleaned = cleanCoverText("NEW YORK TIMES BESTSELLER\nPiranesi\nA NOVEL\nSusanna Clarke\nINTERNATIONAL BESTSELLER");
  assert.match(cleaned, /Piranesi/);
  assert.match(cleaned, /Susanna Clarke/);
  assert.doesNotMatch(cleaned, /BESTSELLER|A NOVEL/i);
});

test("cover query extraction prefers title and author lines", () => {
  const extracted = extractCoverQuery("THE STARLESS SEA\nA Novel\nErin Morgenstern\nEdition");
  assert.equal(extracted.title, "THE STARLESS SEA");
  assert.equal(extracted.author, "Erin Morgenstern");
  assert.match(extracted.query, /STARLESS SEA/);
  assert.match(extracted.query, /Erin Morgenstern/);
});

test("vision response parser reads strict JSON and fenced JSON", () => {
  assert.deepEqual(parseVisionResponse('{"title":"Circe","author":"Madeline Miller","isbn":"9780316556347"}'), {
    title: "Circe",
    author: "Madeline Miller",
    isbn: "9780316556347",
  });
  assert.equal(parseVisionResponse('```json\n{"title":"Uprooted","author":"Naomi Novik","isbn":""}\n```').title, "Uprooted");
  assert.equal(coverQueryFromIdentity({ title: "Circe", author: "Madeline Miller", isbn: "" }), "Circe Madeline Miller");
  assert.equal(coverQueryFromIdentity({ title: "Circe", author: "Madeline Miller", isbn: "9780316556347" }), "9780316556347");
});

test("vision response parser rejects missing identity", () => {
  assert.throws(() => parseVisionResponse("not json"), /JSON/);
  assert.throws(() => parseVisionResponse('{"title":"","author":"","isbn":""}'), /title or ISBN/);
});
