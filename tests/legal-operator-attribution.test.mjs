import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pages = [
  "about.html",
  "hotel-operations.html",
  "inventory-management.html",
  "restaurant-operations.html",
  "privacy-draft.html",
  "terms-draft.html",
];

for (const page of pages) {
  test(`${page} identifies Melyqra Tech as the iHotel operator`, () => {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    assert.ok(html.includes("Melyqra Tech"), "Melyqra Tech attribution is present");
    assert.ok(!html.includes("MUNYI FOUNDATION"), "retired operator attribution is absent");
  });
}
