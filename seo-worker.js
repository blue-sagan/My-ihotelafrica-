import { ChatRoom } from './chat-room.js';
import worker from './seo-worker-core.js';

export { ChatRoom };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if ((request.method === 'GET' || request.method === 'HEAD') &&
        ['/llms.txt', '/robots.txt', '/sitemap.xml'].includes(url.pathname)) {
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) return assetResponse;
    }
    return worker.fetch(request, env, ctx);
  },
};
