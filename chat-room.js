import { DurableObject } from 'cloudflare:workers';

function validUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function chatJson(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export class ChatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_tickets (ticket TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)');
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_last_seen (user_id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL)');
    });
  }
  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname === '/ticket' && request.method === 'POST') {
      let input; try { input = await request.json(); } catch { return chatJson({ error: 'Invalid ticket request' }, 400); }
      if (!validUuid(input?.userId)) return chatJson({ error: 'Invalid user' }, 400);
      const now = Date.now();
      const recent = this.ctx.storage.sql.exec('SELECT COUNT(*) AS count FROM chat_tickets WHERE user_id = ? AND expires_at > ?', input.userId, now).toArray()[0]?.count || 0;
      if (recent >= 8) return chatJson({ error: 'Too many connection attempts. Try again shortly.' }, 429);
      const ticketBytes = crypto.getRandomValues(new Uint8Array(32));
      const ticket = Array.from(ticketBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      this.ctx.storage.sql.exec('DELETE FROM chat_tickets WHERE expires_at <= ?', now);
      this.ctx.storage.sql.exec('INSERT INTO chat_tickets (ticket, user_id, expires_at) VALUES (?, ?, ?)', ticket, input.userId, now + 30000);
      return chatJson({ ticket });
    }
    if ((url.pathname === '/ws' || url.pathname === '/api/chat/presence/ws') && request.method === 'GET') {
      const ticket = url.searchParams.get('ticket') || '';
      const rows = this.ctx.storage.sql.exec('SELECT user_id FROM chat_tickets WHERE ticket = ? AND expires_at > ?', ticket, Date.now()).toArray();
      this.ctx.storage.sql.exec('DELETE FROM chat_tickets WHERE ticket = ?', ticket);
      if (rows.length !== 1) return chatJson({ error: 'Chat ticket expired or already used' }, 401);
      const peers = this.ctx.getWebSockets();
      const sameUserConnections = peers.filter((peer) => peer.deserializeAttachment()?.userId === rows[0].user_id).length;
      if (sameUserConnections >= 5) return chatJson({ error: 'Too many active devices for this account.' }, 429);
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ userId: rows[0].user_id });
      for (const peer of peers) {
        const attachment = peer.deserializeAttachment() || {};
        if (validUuid(attachment.userId)) server.send(JSON.stringify({ type: 'presence', userId: attachment.userId, status: 'online', at: Date.now() }));
      }
      const lastSeenRows = this.ctx.storage.sql.exec('SELECT user_id, seen_at FROM chat_last_seen').toArray();
      for (const seen of lastSeenRows) {
        if (!peers.some((peer) => peer.deserializeAttachment()?.userId === seen.user_id) && seen.user_id !== rows[0].user_id) {
          server.send(JSON.stringify({ type: 'presence', userId: seen.user_id, status: 'offline', lastSeen: seen.seen_at, at: Date.now() }));
        }
      }
      this.ctx.storage.sql.exec('DELETE FROM chat_last_seen WHERE user_id = ?', rows[0].user_id);
      this.broadcast({ type: 'presence', userId: rows[0].user_id, status: 'online', at: Date.now() }, server);
      return new Response(null, { status: 101, webSocket: client });
    }
    return chatJson({ error: 'Not found' }, 404);
  }
  webSocketMessage(socket, message) {
    if (typeof message !== 'string' || message.length > 1024) { socket.close(1009, 'Message too large'); return; }
    let event; try { event = JSON.parse(message); } catch { socket.close(1003, 'Invalid event'); return; }
    if (!event || event.type !== 'typing' || typeof event.isTyping !== 'boolean') return;
    const attachment = socket.deserializeAttachment() || {};
    if (!validUuid(attachment.userId)) { socket.close(1008, 'Invalid session'); return; }
    this.broadcast({ type: 'typing', userId: attachment.userId, isTyping: event.isTyping, at: Date.now() }, socket);
  }
  webSocketClose(socket) {
    const attachment = socket.deserializeAttachment() || {};
    if (validUuid(attachment.userId)) {
      const stillConnected = this.ctx.getWebSockets().some((peer) => peer !== socket && peer.deserializeAttachment()?.userId === attachment.userId);
      if (!stillConnected) {
        const seenAt = Date.now();
        this.ctx.storage.sql.exec('INSERT INTO chat_last_seen (user_id, seen_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET seen_at=excluded.seen_at', attachment.userId, seenAt);
        this.broadcast({ type: 'presence', userId: attachment.userId, status: 'offline', lastSeen: seenAt, at: seenAt }, socket);
      }
    }
  }
  webSocketError(socket) {
    try { socket.close(1011, 'Connection error'); } catch {}
  }
  broadcast(event, except) {
    const payload = JSON.stringify(event);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;
      try { socket.send(payload); } catch { try { socket.close(1011, 'Delivery failed'); } catch {} }
    }
  }
}
