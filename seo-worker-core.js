const INDEXNOW_KEY = "b050eaf5099644ee98df14fa194bca04";
const LLMS = "# iHotel Africa\n\n> iHotel is hotel and restaurant operations software for hospitality teams in Kenya, bringing room records, internal reservations, staff, guest records, restaurant menus, QR table orders and stock into one workspace.\n\n## Product identity\n- Name: iHotel Africa\n- Product name: iHotel\n- Website: https://ihotel.melyqratech.site/\n- Publisher: Melyqra Tech\n- Publisher website: https://melyqratech.site/\n- Publisher entity: https://melyqratech.site/#organization\n- Category: BusinessApplication / Hospitality operations software\n- Language: English (Kenya)\n\n## Verified product capabilities\n- Room records and internal reservation management for staff.\n- Staff profiles and role-based access.\n- Guest records for authorized hotel management.\n- Restaurant menus and QR table ordering.\n- Stock and inventory records with spreadsheet imports.\n- Operational activity and order reporting.\n\n## Important product limits\n- The public website does not currently provide public room booking.\n- Operational order values are not a substitute for verified payment or accounting reports.\n- Features depend on the deployed product version.\n\n## Public pages\n- Home: https://ihotel.melyqratech.site/\n- About: https://ihotel.melyqratech.site/about\n- Hotel operations: https://ihotel.melyqratech.site/hotel-operations\n- Restaurant operations: https://ihotel.melyqratech.site/restaurant-operations\n- Inventory management: https://ihotel.melyqratech.site/inventory-management\n- Knowledge base: https://ihotel.melyqratech.site/knowledge-base\n\n## Support\n- Melyqra Tech support: support@melyqratech.site\n- Company website: https://melyqratech.site/\n\n## Discovery\n- Sitemap: https://ihotel.melyqratech.site/sitemap.xml\n- Robots policy: https://ihotel.melyqratech.site/robots.txt\n\n## Publisher relationship\niHotel is a Melyqra Tech product. The canonical publisher entity is https://melyqratech.site/#organization. Authenticated hotel workspaces and guest records are private and are not public product documentation.\n";
const ROBOTS = "User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /admin/\nDisallow: /platform-admin/\nDisallow: /login\nDisallow: /auth/\nDisallow: /oauth/\n\nUser-agent: OAI-SearchBot\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /admin/\nDisallow: /platform-admin/\nDisallow: /login\nDisallow: /auth/\nDisallow: /oauth/\n\nUser-agent: PerplexityBot\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /admin/\nDisallow: /platform-admin/\nDisallow: /login\nDisallow: /auth/\nDisallow: /oauth/\n\nUser-agent: Claude-SearchBot\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /admin/\nDisallow: /platform-admin/\nDisallow: /login\nDisallow: /auth/\nDisallow: /oauth/\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: Google-Extended\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: anthropic-ai\nDisallow: /\n\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: Bytespider\nDisallow: /\n\nUser-agent: Applebot-Extended\nDisallow: /\n\nSitemap: https://ihotel.melyqratech.site/sitemap.xml\n";
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://ihotel.melyqratech.site/</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/about</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/privacy</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/terms</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/software-license</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/third-party-notices</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/hotel-operations</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/restaurant-operations</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/inventory-management</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/guide-getting-started</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/guide-stock-import</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/guide-room-housekeeping</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/guide-notifications</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/guide-ai-assistant</loc><lastmod>2026-12-22</lastmod></url>
  <url><loc>https://ihotel.melyqratech.site/knowledge-base</loc><lastmod>2026-12-22</lastmod></url>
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
const HOME_SCHEMA = "<script type=\"application/ld+json\">\n{\n  \"@context\": \"https://schema.org\",\n  \"@graph\": [\n    {\n      \"@type\": \"Organization\",\n      \"@id\": \"https://melyqratech.site/#organization\",\n      \"name\": \"Melyqra Tech\",\n      \"url\": \"https://melyqratech.site/\",\n      \"brand\": {\n        \"@type\": \"Brand\",\n        \"name\": \"iHotel\"\n      },\n      \"logo\": {\n        \"@type\": \"ImageObject\",\n        \"url\": \"https://melyqratech.site/icons/icon-512.png\"\n      },\n      \"areaServed\": {\n        \"@type\": \"Country\",\n        \"name\": \"Kenya\"\n      }\n    },\n    {\n      \"@type\": \"WebSite\",\n      \"@id\": \"https://ihotel.melyqratech.site/#website\",\n      \"url\": \"https://ihotel.melyqratech.site/\",\n      \"name\": \"iHotel\",\n      \"inLanguage\": \"en-KE\",\n      \"publisher\": {\n        \"@id\": \"https://melyqratech.site/#organization\"\n      }\n    },\n    {\n      \"@type\": \"SoftwareApplication\",\n      \"@id\": \"https://ihotel.melyqratech.site/#software\",\n      \"name\": \"iHotel\",\n      \"applicationCategory\": \"BusinessApplication\",\n      \"operatingSystem\": \"Web\",\n      \"url\": \"https://ihotel.melyqratech.site/\",\n      \"description\": \"Hotel and restaurant management software for hospitality teams in Kenya, including rooms, staff, stock, restaurant menus and QR table orders.\",\n      \"publisher\": {\n        \"@id\": \"https://melyqratech.site/#organization\"\n      },\n      \"inLanguage\": \"en-KE\",\n      \"featureList\": [\n        \"Room and housekeeping operations\",\n        \"Restaurant menus and QR table orders\",\n        \"Stock and inventory management\",\n        \"Staff access and operational reporting\"\n      ],\n      \"offers\": {\n        \"@type\": \"Offer\",\n        \"price\": \"1200\",\n        \"priceCurrency\": \"KES\",\n        \"availability\": \"https://schema.org/InStock\",\n        \"url\": \"https://ihotel.melyqratech.site/#pricing\",\n        \"description\": \"KES 1,200 per hotel per month after a 7-day free trial. No setup fee and no per-order fee.\"\n      }\n    }\n  ]\n}\n</script>";

const CHAT_SUPABASE_URL = 'https://uckdgzsfsrpjpskybwnp.supabase.co';
const CHAT_SUPABASE_ANON_KEY = 'sb_publishable_rUSwlrWJxSXfRrrUaYOUhQ_2fURQ7I0';
const CHAT_ORIGINS = new Set(['https://ihotel.melyqratech.site']);
function chatJson(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
function validUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function chatCors(request) {
  const origin = request.headers.get('Origin') || '';
  if (!CHAT_ORIGINS.has(origin)) return null;
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600', 'Vary': 'Origin' };
}
async function authenticateChatUser(request) {
  const authorization = request.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+$/i.test(authorization)) return null;
  const response = await fetch(CHAT_SUPABASE_URL + '/auth/v1/user', { headers: { apikey: CHAT_SUPABASE_ANON_KEY, Authorization: authorization } });
  if (!response.ok) return null;
  const user = await response.json();
  return user && validUuid(user.id) ? { id: user.id, authorization } : null;
}
async function authorizeChatChannel(user, hotelId, channelId) {
  const url = new URL(CHAT_SUPABASE_URL + '/rest/v1/hotel_chat_channels');
  url.searchParams.set('select', 'id,kind');
  url.searchParams.set('id', 'eq.' + channelId);
  url.searchParams.set('hotel_id', 'eq.' + hotelId);
  const response = await fetch(url, { headers: { apikey: CHAT_SUPABASE_ANON_KEY, Authorization: user.authorization } });
  if (!response.ok) return false;
  const rows = await response.json();
  return Array.isArray(rows) && rows.length === 1;
}
async function handleChatTicket(request, env) {
  const cors = chatCors(request);
  if (!cors) return chatJson({ error: 'Origin not allowed' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return chatJson({ error: 'Method not allowed' }, 405);
  const user = await authenticateChatUser(request);
  if (!user) return chatJson({ error: 'Authentication required' }, 401);
  let input;
  try { input = await request.json(); } catch { return chatJson({ error: 'Invalid JSON' }, 400); }
  const hotelId = input?.hotelId;
  const channelId = input?.channelId;
  if (!validUuid(hotelId) || !validUuid(channelId)) return chatJson({ error: 'Invalid hotel or conversation' }, 400);
  if (!await authorizeChatChannel(user, hotelId, channelId)) return chatJson({ error: 'Conversation access denied' }, 403);
  const id = env.CHAT_ROOM.idFromName(hotelId + ':' + channelId);
  const stub = env.CHAT_ROOM.get(id);
  const ticketResponse = await stub.fetch('https://chat-room.internal/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id }) });
  if (!ticketResponse.ok) return chatJson({ error: 'Could not create chat connection' }, 503);
  const { ticket } = await ticketResponse.json();
  return new Response(JSON.stringify({ ticket, expiresIn: 30 }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
async function handleChatSocket(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!CHAT_ORIGINS.has(origin)) return chatJson({ error: 'Origin not allowed' }, 403);
  const url = new URL(request.url);
  const hotelId = url.searchParams.get('hotel_id');
  const channelId = url.searchParams.get('channel_id');
  const ticket = url.searchParams.get('ticket');
  if (!validUuid(hotelId) || !validUuid(channelId) || !ticket || ticket.length > 100) return chatJson({ error: 'Invalid chat connection' }, 400);
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return chatJson({ error: 'WebSocket upgrade required' }, 426);
  const id = env.CHAT_ROOM.idFromName(hotelId + ':' + channelId);
  const stub = env.CHAT_ROOM.get(id);
  return stub.fetch(request);
}



async function handleChatAttachment(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (origin && !CHAT_ORIGINS.has(origin)) return chatJson({ error: 'Origin not allowed' }, 403);
  const cors = origin ? chatCors(request) : {};
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST' && request.method !== 'GET' && request.method !== 'DELETE') return chatJson({ error: 'Method not allowed' }, 405);
  const user = await authenticateChatUser(request);
  if (!user) return chatJson({ error: 'Authentication required' }, 401);
  const url = new URL(request.url);
  const hotelId = request.method === 'POST' ? request.headers.get('X-iHotel-Hotel') : url.searchParams.get('hotel_id');
  const channelId = request.method === 'POST' ? request.headers.get('X-iHotel-Channel') : url.searchParams.get('channel_id');
  const attachmentId = request.method === 'POST' ? request.headers.get('X-iHotel-Attachment') : url.searchParams.get('attachment_id');
  if (!validUuid(hotelId) || !validUuid(channelId) || !validUuid(attachmentId)) return chatJson({ error: 'Invalid attachment reference' }, 400);
  if (!await authorizeChatChannel(user, hotelId, channelId)) return chatJson({ error: 'Conversation access denied' }, 403);
  const key = hotelId + '/' + channelId + '/' + attachmentId;
  if (request.method === 'POST') {
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/octet-stream') return chatJson({ error: 'Encrypted binary uploads only' }, 415);
    const declaredSize = Number(request.headers.get('Content-Length') || 0);
    if (declaredSize > (10 * 1024 * 1024 + 16)) return chatJson({ error: 'Encrypted attachment exceeds the 10 MB limit' }, 413);
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength < 17 || bytes.byteLength > (10 * 1024 * 1024 + 16)) return chatJson({ error: 'Encrypted attachment exceeds the 10 MB limit' }, 413);
    if (await env.CHAT_ATTACHMENTS.head(key)) return chatJson({ error: 'Attachment already exists' }, 409);
    await env.CHAT_ATTACHMENTS.put(key, bytes, {
      httpMetadata: { contentType: 'application/octet-stream' },
      customMetadata: { uploadedBy: user.id }
    });
    return new Response(JSON.stringify({ attachmentId }), { status: 201, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  if (request.method === 'DELETE') { await env.CHAT_ATTACHMENTS.delete(key); return new Response(null, { status: 204, headers: cors }); }
  const object = await env.CHAT_ATTACHMENTS.get(key);
  if (!object) return chatJson({ error: 'Attachment not found' }, 404);
  return new Response(object.body, {
    status: 200,
    headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment' }
  });
}

const PUBLIC_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct";
const PUBLIC_PRIVATE_DATA_PATTERN = /\b(guest|customer)\b.*\b(name|phone|email|details|record|list|data)\b|\b(room|reservation|booking|occupancy|check.?in|check.?out)\b.*\b(status|list|details|record|number|available|occupied|who|which)\b|\b(sales|revenue|profit|income|orders|stock|inventory|supplier|payroll|staff)\b.*\b(today|yesterday|this week|this month|for my hotel|at my hotel|report|figures|records|details|list|how much|which)\b|\b(show|fetch|retrieve|list|tell me|how many|what are) (my|our) (hotel|guest|room|reservation|sales|stock|staff|customer)|\bhotel_id\b/i;
async function handlePublicAssistant(request, env) {
  if (request.method !== "POST") return chatJson({ error: "Method not allowed" }, 405);
  let input;
  try { input = await request.json(); } catch { return chatJson({ error: "Invalid request" }, 400); }
  const message = typeof input?.message === "string" ? input.message.trim() : "";
  if (!message || message.length > 1000) return chatJson({ error: "Please enter a question of up to 1,000 characters." }, 400);
  if (PUBLIC_PRIVATE_DATA_PATTERN.test(message)) return chatJson({ answer: "I can help with general iHotel product information and customer care, but I cannot access or disclose private hotel information such as guest records, room or reservation details, sales, orders, stock, staff records or reports. Please sign in to your authorized workspace for private operational information." });
  if (!env.AI || typeof env.AI.run !== "function") return chatJson({ error: "The AI service is not configured yet. Please contact ihotelke@gmail.com." }, 503);
  const system = "You are iHotel's public AI customer-care assistant. Answer only general questions about the iHotel product, publicly described features, published pricing, getting started, general troubleshooting, and customer support. Public facts: iHotel is a hotel and restaurant management web app for Kenya; public pricing is KES 1,200 per hotel per month after a 7-day free trial, with no setup fee or per-order fee; support email is ihotelke@gmail.com and support phone/WhatsApp is +254 747 325 843; English and Swahili are supported. You have no access to hotel databases, accounts, guest records, rooms, reservations, transactions, sales, orders, inventory, suppliers, staff, payroll, reports, credentials, or sessions. Never claim to see, retrieve, change, or disclose hotel-specific data. If asked for such information or an action, politely refuse and direct the user to sign in to their authorized workspace or contact support. Never ask for passwords, tokens, guest personal data, or secrets. Do not invent capabilities or claim an action was completed. Be concise, helpful, and professional.";
  try {
    const result = await env.AI.run(PUBLIC_AI_MODEL, { messages: [{ role: "system", content: system }, { role: "user", content: message }], max_tokens: 320, temperature: 0.2 });
    const answer = typeof result?.response === "string" ? result.response.trim() : "";
    if (!answer) return chatJson({ error: "The assistant did not return a reply. Please try again." }, 502);
    return chatJson({ answer });
  } catch { return chatJson({ error: "The AI service is temporarily unavailable. Please try again or contact ihotelke@gmail.com." }, 503); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/public-assistant') return handlePublicAssistant(request, env);
    if (url.pathname === '/api/chat/presence/ticket') return handleChatTicket(request, env);
    if (url.pathname === '/api/chat/presence/ws') return handleChatSocket(request, env);
    if (url.pathname === '/api/chat/attachments') return handleChatAttachment(request, env);
    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname === `/${INDEXNOW_KEY}.txt`) return textResponse(INDEXNOW_KEY, "text/plain; charset=utf-8", request.method);
      if (url.pathname === "/llms.txt") return textResponse(LLMS, "text/plain; charset=utf-8", request.method);
      if (url.pathname === "/robots.txt") return textResponse(ROBOTS, "text/plain; charset=utf-8", request.method);
      if (url.pathname === "/sitemap.xml") return textResponse(SITEMAP, "application/xml; charset=utf-8", request.method);
    }
    const response = await env.ASSETS.fetch(request);
    if (request.method !== "GET" || !response.ok || !response.headers.get("content-type")?.includes("text/html")) return response;
    const path = url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "").replace(/\.html$/i, "");
    if (!PUBLIC_PATHS.has(path)) return response;
    let html = await response.text();
    html = html.replaceAll("https://ihotel.melyqratech.site", "https://ihotel.melyqratech.site");
    html = html.replaceAll("https://ihotelafrica.ihotel.workers.dev", "https://ihotel.melyqratech.site");
    if (path === "/") {
      html = html.replace(/<title>[\s\S]*?<\/title>/i, "<title>Hotel &amp; Restaurant Management Software in Kenya | iHotel</title>");
      html = html.replace(/<meta\s+name=["']description["'][^>]*>/i, '<meta name="description" content="Manage hotel rooms, staff, restaurant menus, QR table orders and stock in one hotel management system built for hospitality teams in Kenya.">');
      html = html.replace(/<meta\s+property=["']og:title["'][^>]*>/i, '<meta property="og:title" content="Hotel &amp; Restaurant Management Software in Kenya | iHotel">');
      html = html.replace(/<meta\s+property=["']og:description["'][^>]*>/i, '<meta property="og:description" content="Manage hotel rooms, staff, restaurant menus, QR table orders and stock in one hotel management system built for hospitality teams in Kenya.">');
      const schemaPattern = /<script\b(?=[^>]*type=["']application\/ld\+json["'])[^>]*>[\s\S]*?<\/script>/i;
      if (schemaPattern.test(html)) html = html.replace(schemaPattern, HOME_SCHEMA);
      else html = html.replace("</head>", HOME_SCHEMA + "</head>");
    }
    const noindex = /<meta\b(?=[^>]*name=["']robots["'])(?=[^>]*content=["'][^"']*noindex)[^>]*>/i.test(html)
      || /noindex/i.test(response.headers.get("X-Robots-Tag") || "");
    const socialImage = "https://ihotel.melyqratech.site/icons/icon-512.png";
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const descriptionMatch = html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i);
    const socialTitle = (titleMatch?.[1] || "iHotel | Hotel Management Software in Kenya").replace(/"/g, "&quot;");
    const socialDescription = (descriptionMatch?.[1] || "Hotel and restaurant management software for hospitality teams in Kenya.").replace(/"/g, "&quot;");
    const socialDefaults = [
      [/property=["']og:image["']/i, '<meta property="og:image" content="' + socialImage + '">'],
      [/name=["']twitter:card["']/i, '<meta name="twitter:card" content="summary_large_image">'],
      [/name=["']twitter:title["']/i, '<meta name="twitter:title" content="' + socialTitle + '">'],
      [/name=["']twitter:description["']/i, '<meta name="twitter:description" content="' + socialDescription + '">'],
      [/name=["']twitter:image["']/i, '<meta name="twitter:image" content="' + socialImage + '">'],
    ];
    for (const [pattern, tag] of socialDefaults) {
      if (!pattern.test(html)) html = html.replace("</head>", tag + "</head>");
    }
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
