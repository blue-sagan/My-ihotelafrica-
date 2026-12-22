import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../seo-worker-core.js", import.meta.url), "utf8");

test("public iHotel pages receive a PNG Open Graph image when one is missing", () => {
  assert.match(worker, /property=\["']og:image\["']/);
  assert.match(worker, /icons\/icon-512\.png/);
});

test("public iHotel pages receive complete Twitter card metadata when missing", () => {
  assert.match(worker, /twitter:card/);
  assert.match(worker, /twitter:title/);
  assert.match(worker, /twitter:description/);
  assert.match(worker, /twitter:image/);
  assert.match(worker, /summary_large_image/);
});
