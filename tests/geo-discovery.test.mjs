import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("iHotel publishes synchronized crawler policy and product guidance", async () => {
  const [robots, llms, worker, landing, entry] = await Promise.all([
    read("../robots.txt"),
    read("../llms.txt"),
    read("../seo-worker-core.js"),
    read("../index.html"),
    read("../seo-worker.js"),
  ]);
  for (const bot of ["OAI-SearchBot", "PerplexityBot", "Claude-SearchBot"]) assert.ok(robots.includes(bot));
  for (const bot of ["GPTBot", "Google-Extended", "ClaudeBot", "CCBot"]) assert.ok(robots.includes(bot));
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Sitemap: https:\/\/ihotel\.melyqratech\.site\/sitemap\.xml/);
  assert.match(worker, /url\.pathname === "\/llms\.txt"/);
  assert.match(worker, /const LLMS =/);
  assert.match(worker, /const ROBOTS =/);
  assert.ok(entry.includes("env.ASSETS.fetch(request)"));
  assert.ok(entry.includes("/llms.txt") && entry.includes("/robots.txt") && entry.includes("/sitemap.xml"));
  assert.ok(entry.includes("return worker.fetch(request, env, ctx)"));
  assert.match(llms, /https:\/\/melyqratech\.site\/#organization/);
  assert.match(llms, /public room booking/);
  assert.match(llms, /appagg\.com\/windows\/foodanddining\/ihotel-africa-45829382\.html/);
  const ogTitle = landing.match(/property="og:title" content="([^"]+)"/)?.[1] ?? "";
  const ogDescription = landing.match(/property="og:description" content="([^"]+)"/)?.[1] ?? "";
  assert.ok(ogTitle.length > 0 && !/iHotel/i.test(ogTitle));
  assert.ok(ogDescription.length > 0 && ogDescription.length <= 80);
  assert.match(landing, /property="og:image:width" content="512"/);
  assert.match(landing, /name="twitter:card" content="summary_large_image"/);
  assert.match(landing, /property="og:image"/);
  const jsonLd = landing.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(jsonLd);
  const schema = JSON.parse(jsonLd);
  const app = schema["@graph"].find((entity) => entity["@type"] === "SoftwareApplication");
  assert.ok(app.sameAs.includes("https://appagg.com/windows/foodanddining/ihotel-africa-45829382.html"));
});
