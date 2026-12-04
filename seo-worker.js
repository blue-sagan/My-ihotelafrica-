const INDEXNOW_KEY = "b050eaf5099644ee98df14fa194bca04";
const ROBOTS = "User-agent: *\nAllow: /\n\nSitemap: https://ihotel.melyqratech.site/sitemap.xml\n";
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://ihotel.melyqratech.site/</loc></url>
  <url><loc>https://ihotel.melyqratech.site/about</loc></url>
  <url><loc>https://ihotel.melyqratech.site/privacy</loc></url>
  <url><loc>https://ihotel.melyqratech.site/terms</loc></url>
  <url><loc>https://ihotel.melyqratech.site/software-license</loc></url>
  <url><loc>https://ihotel.melyqratech.site/third-party-notices</loc></url>
  <url><loc>https://ihotel.melyqratech.site/hotel-operations</loc></url>
  <url><loc>https://ihotel.melyqratech.site/restaurant-operations</loc></url>
  <url><loc>https://ihotel.melyqratech.site/inventory-management</loc></url>
  <url><loc>https://ihotel.melyqratech.site/guide-getting-started</loc></url>
  <url><loc>https://ihotel.melyqratech.site/guide-stock-import</loc></url>
  <url><loc>https://ihotel.melyqratech.site/guide-room-housekeeping</loc></url>
  <url><loc>https://ihotel.melyqratech.site/guide-notifications</loc></url>
  <url><loc>https://ihotel.melyqratech.site/guide-ai-assistant</loc></url>
  <url><loc>https://ihotel.melyqratech.site/knowledge-base</loc></url>
</urlset>`;
const PUBLIC_PATHS = new Set([
  "/", "/about", "/privacy", "/terms", "/software-license", "/third-party-notices",
  "/hotel-operations", "/restaurant-operations", "/inventory-management",
  "/guide-getting-started", "/guide-stock-import", "/guide-room-housekeeping",
  "/guide-notifications", "/guide-ai-assistant", "/knowledge-base", "/app"
]);
function textResponse(body, type, method) {
  return new Response(method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
function htmlResponse(response, html) {
  const headers = new Headers(response.headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "public, max-age=300");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(html, {status: response.status, statusText: response.statusText, headers});
}
const HOME_SCHEMA = "<script type=\"application/ld+json\">\n{\n  \"@context\": \"https://schema.org\",\n  \"@graph\": [\n    {\n      \"@type\": \"Organization\",\n      \"@id\": \"https://ihotel.melyqratech.site/#organization\",\n      \"name\": \"MUNYI FOUNDATION\",\n      \"url\": \"https://ihotel.melyqratech.site/\",\n      \"brand\": {\n        \"@type\": \"Brand\",\n        \"name\": \"iHotel\"\n      },\n      \"logo\": {\n        \"@type\": \"ImageObject\",\n        \"url\": \"https://ihotel.melyqratech.site/icons/icon-512.png\"\n      },\n      \"areaServed\": {\n        \"@type\": \"Country\",\n        \"name\": \"Kenya\"\n      }\n    },\n    {\n      \"@type\": \"WebSite\",\n      \"@id\": \"https://ihotel.melyqratech.site/#website\",\n      \"url\": \"https://ihotel.melyqratech.site/\",\n      \"name\": \"iHotel\",\n      \"inLanguage\": \"en-KE\",\n      \"publisher\": {\n        \"@id\": \"https://ihotel.melyqratech.site/#organization\"\n      }\n    },\n    {\n      \"@type\": \"SoftwareApplication\",\n      \"@id\": \"https://ihotel.melyqratech.site/#software\",\n      \"name\": \"iHotel\",\n      \"applicationCategory\": \"BusinessApplication\",\n      \"operatingSystem\": \"Web\",\n      \"url\": \"https://ihotel.melyqratech.site/\",\n      \"description\": \"Hotel and restaurant management software for hospitality teams in Kenya, including rooms, staff, stock, restaurant menus and QR table orders.\",\n      \"publisher\": {\n        \"@id\": \"https://ihotel.melyqratech.site/#organization\"\n      },\n      \"inLanguage\": \"en-KE\",\n      \"featureList\": [\n        \"Room and housekeeping operations\",\n        \"Restaurant menus and QR table orders\",\n        \"Stock and inventory management\",\n        \"Staff access and operational reporting\"\n      ],\n      \"offers\": {
        \"@type\": \"AggregateOffer\",
        \"priceCurrency\": \"KES\",
        \"lowPrice\": \"1200\",
        \"highPrice\": \"2700\",
        \"offerCount\": 3,
        \"offers\": [
          { \"@type\": \"Offer\", \"name\": \"Starter\", \"price\": \"1200\", \"priceCurrency\": \"KES\", \"description\": \"One hotel or restaurant; hotel limit 15 rooms and 5 staff.\" },
          { \"@type\": \"Offer\", \"name\": \"Pro / Growth\", \"price\": \"2000\", \"priceCurrency\": \"KES\", \"description\": \"50 rooms, 10 staff, one POS outlet and up to two AI CCTV feeds.\" },
          { \"@type\": \"Offer\", \"name\": \"Enterprise / Plus\", \"price\": \"2700\", \"priceCurrency\": \"KES\", \"description\": \"Unlimited rooms and staff, multiple properties and outlets, expanded reporting.\" }
        ],
        \"url\": \"https://ihotel.melyqratech.site/#pricing\"
      }\n    }\n  ]\n}\n</script>";
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname === `/${INDEXNOW_KEY}.txt`) return textResponse(INDEXNOW_KEY, "text/plain; charset=utf-8", request.method);
      if (url.pathname === "/robots.txt") return textResponse(ROBOTS, "text/plain; charset=utf-8", request.method);
      if (url.pathname === "/sitemap.xml") return textResponse(SITEMAP, "application/xml; charset=utf-8", request.method);
    }
    const response = await env.ASSETS.fetch(request);
    if (request.method !== "GET" || !response.ok || !response.headers.get("content-type")?.includes("text/html")) return response;
    const path = url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "").replace(/\.html$/i, "");
    if (!PUBLIC_PATHS.has(path)) return response;
    let html = await response.text();
    html = html.replaceAll("https://ihotel.netlify.app", "https://ihotel.melyqratech.site");
    html = html.replaceAll("https://ihotelafrica.ihotel.workers.dev", "https://ihotel.melyqratech.site");
    if (path === "/") {
      html = html.replace(/<title>[\s\S]*?<\/title>/i, "<title>Hotel &amp; Restaurant Management Software in Kenya | iHotel</title>");
      html = html.replace(/<meta\s+name=["']description["'][^>]*>/i, '<meta name="description" content="Manage hotel rooms, staff, restaurant menus, QR table orders and stock in Kenya. Plans start at KES 1,200/month with a 7-day Pro trial.">');
      html = html.replace(/<meta\s+property=["']og:title["'][^>]*>/i, '<meta property="og:title" content="Hotel &amp; Restaurant Management Software in Kenya | iHotel">');
      html = html.replace(/<meta\s+property=["']og:description["'][^>]*>/i, '<meta property="og:description" content="Manage hotel rooms, staff, restaurant menus, QR table orders and stock in one hotel management system built for hospitality teams in Kenya.">');
      const schemaPattern = /<script\b(?=[^>]*type=["']application\/ld\+json["'])[^>]*>[\s\S]*?<\/script>/i;
      if (schemaPattern.test(html)) html = html.replace(schemaPattern, HOME_SCHEMA);
      else html = html.replace("</head>", HOME_SCHEMA + "</head>");
    }
    const noindex = /<meta\b(?=[^>]*name=["']robots["'])(?=[^>]*content=["'][^"']*noindex)[^>]*>/i.test(html)
      || /noindex/i.test(response.headers.get("X-Robots-Tag") || "");
    if (!noindex) {
      const canonical = "https://ihotel.melyqratech.site" + (path === "/" ? "/" : path);
      if (/<link\b(?=[^>]*rel=["']canonical["'])[^>]*>/i.test(html)) {
        html = html.replace(/<link\b(?=[^>]*rel=["']canonical["'])[^>]*>/i, '<link rel="canonical" href="' + canonical + '">');
      } else {
        html = html.replace("</head>", '<link rel="canonical" href="' + canonical + '"></head>');
      }
      if (/<meta\b(?=[^>]*property=["']og:url["'])[^>]*>/i.test(html)) {
        html = html.replace(/<meta\b(?=[^>]*property=["']og:url["'])[^>]*>/i, '<meta property="og:url" content="' + canonical + '">');
      } else {
        html = html.replace("</head>", '<meta property="og:url" content="' + canonical + '"></head>');
      }
    }
    return htmlResponse(response, html);
  }
};