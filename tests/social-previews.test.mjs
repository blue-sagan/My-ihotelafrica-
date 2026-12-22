import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pages = [
  "index.html",
  "about.html",
  "privacy.html",
  "terms.html",
  "software-license.html",
  "third-party-notices.html",
  "hotel-operations.html",
  "restaurant-operations.html",
  "inventory-management.html",
  "guide-getting-started.html",
  "guide-stock-import.html",
  "guide-room-housekeeping.html",
  "guide-notifications.html",
  "guide-ai-assistant.html",
  "knowledge-base.html",
];

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("hotel inventory page answers common stock-management questions accurately", async () => {
  const html = await read("inventory-management.html");
  assert.match(html, /FAQPage/);
  assert.match(html, /What is hotel stock management/);
  assert.match(html, /How should a hotel track stock/);
  assert.match(html, /Do not assume that an order automatically changes inventory/);
  assert.match(html, /not a complete accounting valuation/);
});

test("every public iHotel page has a complete WhatsApp/Open Graph preview", async () => {
  for (const path of pages) {
    const html = await read(path);
    const title = html.match(/<title>([^<]+)<\/title>/i)?.[1] ?? "";
    const description = html.match(/<meta name="description" content="([^"]+)"/i)?.[1] ?? "";
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/i)?.[1] ?? "";
    const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"/i)?.[1] ?? "";
    const ogDescription = html.match(/<meta property="og:description" content="([^"]+)"/i)?.[1] ?? "";
    const ogUrl = html.match(/<meta property="og:url" content="([^"]+)"/i)?.[1] ?? "";
    const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/i)?.[1] ?? "";
    const twitterImage = html.match(/<meta name="twitter:image" content="([^"]+)"/i)?.[1] ?? "";

    assert.ok(title.length > 0, path + " has a title");
    assert.ok(description.length > 0, path + " has an SEO description");
    assert.ok(canonical.startsWith("https://ihotel.melyqratech.site/"), path + " has a canonical URL");
    assert.ok(ogTitle.length > 0 && ogTitle.length <= 70, path + " has a concise Open Graph title");
    assert.ok(ogDescription.length > 0 && ogDescription.length <= 80, path + " has a concise Open Graph description");
    assert.equal(ogUrl, canonical, path + " Open Graph URL matches canonical URL");
    assert.ok(ogImage.startsWith("https://ihotel.melyqratech.site/"), path + " has an absolute Open Graph image");
    assert.equal(twitterImage, ogImage, path + " uses the same image for Twitter and Open Graph");
    assert.match(html, /property="og:image:type" content="image\/png"/, path + " declares PNG preview type");
    assert.match(html, /property="og:image:width" content="512"/, path + " declares image width");
    assert.match(html, /property="og:image:height" content="512"/, path + " declares image height");
    assert.match(html, /name="twitter:card" content="summary_large_image"/, path + " enables large-image previews");
  }
});
