import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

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

test("SEO Worker core passes Node syntax validation", () => {
  const file = new URL("../seo-worker-core.js", import.meta.url);
  const result = spawnSync(process.execPath, ["--check", file.pathname], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || "seo-worker-core.js syntax check failed");
});

test("iHotel publisher Organization schema uses the Melyqra Tech company logo", () => {
  const schema = worker.slice(worker.indexOf("const HOME_SCHEMA"), worker.indexOf("const CHAT_SUPABASE_URL"));
  assert.ok(schema.includes("https://melyqratech.site/icons/icon-512.png"));
  assert.ok(!schema.includes("https://ihotel.melyqratech.site/icons/icon-512.png"));
});

test("iHotel previews use isolated R2 and Durable Object bindings", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.previews.r2_buckets[0].bucket_name, "ihotel-preview-chat-attachments");
  assert.equal(config.previews.r2_buckets[0].binding, "CHAT_ATTACHMENTS");
  assert.equal(config.previews.durable_objects.bindings[0].name, "CHAT_ROOM");
  assert.equal(config.previews.ai.binding, "AI");
});

test("iHotel robots policy excludes private workspace, authentication and API routes", () => {
  assert.ok(worker.includes("Disallow: /app"));
  assert.ok(worker.includes("Disallow: /api/"));
  assert.ok(worker.includes("Disallow: /admin/"));
  assert.ok(worker.includes("Disallow: /platform-admin/"));
  assert.ok(worker.includes("Disallow: /auth/"));
});
