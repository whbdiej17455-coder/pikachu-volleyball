'use strict';
/* Pikachu Volleyball V3 test server (clean-room).
   Sync model: server-authoritative fixed-timestep simulation using the SAME
   shared/engine.js as the browser; clients send inputs, receive snapshots
   (25/30 Hz) and interpolate. Chosen over lockstep for Taiwan friend play:
   one authority = no desync, reconnect = resend snapshot, latency hidden by
   interpolation; cost is input delay ~1 RTT (acceptable on TW broadband). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game } = require('./shared/engine');

const PORT = process.env.PORT || 3000;
const RECONNECT_MS = +(process.env.RECONNECT_MS || 60000);
const ROOM_IDLE_MS = +(process.env.ROOM_IDLE_MS || 10 * 60 * 1000);
const ROOT = __dirname;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
               '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8' };

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') url = '/public/index.html';
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, queue: queue.length })); }
  const file = path.normalize(path.join(ROOT, url));
  if (!file.startsWith(ROOT) || file.includes('node_modules') || file.includes('/test/')) {
    res.writeHead(403); return res.end('forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
                         'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const rooms = new Map();   // code -> room
const queue = [];          // quick-match waiting sockets
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  let c;
  do { c = Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join(''); }
  while (rooms.has(c));
  return c;
}
const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

function makeRoom(settings) {
  const room = {
    code: newCode(), createdAt: Date.now(), lastActivity: Date.now(),
    settings: sanitizeSettings(settings),
    players: [null, null],      // {ws, name, token, ready, input, powerPulse, online, disconnectedAt}
    spectators: new Set(),
    game: null, timer: null, state: 'lobby', // lobby|playing|ended
    rematch: [false, false], paused: false,
  };
  rooms.set(room.code, room);
  return room;
}
function sanitizeSettings(s) {
  s = s || {};
  return {
    winScore: [1, 5, 10, 15, 21].includes(+s.winScore) ? +s.winScore : 15,
    fps: +s.fps === 30 ? 30 : 25,
  };
}
function roomInfo(room) {
  return {
    code: room.code, state: room.state, settings: room.settings, paused: room.paused,
    players: room.players.map(p => p ? { name: p.name, ready: p.ready, online: p.online } : null),
    rematch: room.rematch.slice(),
  };
}
function broadcast(room, obj) {
  room.players.forEach(p => { if (p) send(p.ws, obj); });
  room.spectators.forEach(ws => send(ws, obj));
}
function broadcastInfo(room) { broadcast(room, { t: 'room', room: roomInfo(room) }); }

function startGame(room) {
  room.game = new Game({ winScore: room.settings.winScore, fps: room.settings.fps,
                         seed: crypto.randomInt(1, 2 ** 31), server: 0 });
  room.state = 'playing'; room.rematch = [false, false]; room.paused = false;
  room.players.forEach(p => { if (p) { p.input = { x: 0, y: 0 }; p.powerPulse = 0; } });
  broadcast(room, { t: 'start', settings: room.settings, snap: room.game.snapshot(), hash: room.game.hash() });
  broadcastInfo(room);
  if (room.timer) clearInterval(room.timer);
  const stepMs = 1000 / room.settings.fps;
  let last = Date.now(), acc = 0;
  room.timer = setInterval(() => {
    const now = Date.now(); acc += now - last; last = now;
    if (room.paused || room.players.some(p => p && !p.online)) { acc = 0; return; } // hold state during reconnect grace
    let steps = 0;
    while (acc >= stepMs && steps < 5) {
      acc -= stepMs; steps += 1;
      const inputs = room.players.map(p => p
        ? { x: p.input.x, y: p.input.y, p: p.powerPulse ? 1 : 0 } : { x: 0, y: 0, p: 0 });
      room.players.forEach(p => { if (p) p.powerPulse = 0; });
      const events = room.game.step(inputs);
      broadcast(room, { t: 'snap', snap: room.game.snapshot(), hash: room.game.hash(), events });
      if (room.game.phase === 'ended' && room.state !== 'ended') {
        room.state = 'ended'; broadcastInfo(room);
      }
    }
    if (steps === 5) acc = 0;
  }, Math.max(4, Math.floor(stepMs / 2)));
}
function stopRoom(room) {
  if (room.timer) clearInterval(room.timer);
  rooms.delete(room.code);
}
// expiry sweep: idle lobby rooms, rooms whose players all left beyond grace
setInterval(() => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const anyOnline = room.players.some(p => p && p.online) || room.spectators.size > 0;
    const allGoneLong = room.players.every(p => !p || (!p.online && now - (p.disconnectedAt || room.createdAt) > RECONNECT_MS));
    if ((!anyOnline && allGoneLong) || (room.state === 'lobby' && now - room.lastActivity > ROOM_IDLE_MS && !anyOnline)) {
      broadcast(room, { t: 'roomClosed', reason: 'expired' });
      stopRoom(room);
    }
  }
}, 1000).unref();

function joinRoom(ws, room, name, spectate) {
  const slot = room.players.findIndex(p => !p);
  if (slot === -1) {
    if (spectate) {
      room.spectators.add(ws); ws._room = room; ws._spectator = true;
      send(ws, { t: 'joined', code: room.code, side: -1, spectator: true, room: roomInfo(room),
                 snap: room.game ? room.game.snapshot() : null });
      return true;
    }
    send(ws, { t: 'error', code: 'roomFull', message: '房間已滿（可改用觀戰加入）' });
    return false;
  }
  const player = { ws, name: String(name || ('玩家' + (slot + 1))).slice(0, 12),
                   token: crypto.randomBytes(12).toString('hex'),
                   ready: false, input: { x: 0, y: 0 }, powerPulse: 0,
                   online: true, disconnectedAt: 0 };
  room.players[slot] = player;
  ws._room = room; ws._side = slot;
  room.lastActivity = Date.now();
  send(ws, { t: 'joined', code: room.code, side: slot, token: player.token, room: roomInfo(room) });
  broadcastInfo(room);
  return true;
}

const wss = new WebSocketServer({ server });
wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const room = ws._room;
    switch (m.t) {
      case 'create': {
        const r = makeRoom(m.settings);
        joinRoom(ws, r, m.name, false);
        break;
      }
      case 'join': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) { send(ws, { t: 'error', code: 'roomNotFound', message: '房間不存在或已過期' }); break; }
        joinRoom(ws, r, m.name, !!m.spectate);
        break;
      }
      case 'quick': {
        ws._name = String(m.name || '玩家').slice(0, 12);
        ws._settings = m.settings;
        // drop stale queue entries
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].readyState !== 1) queue.splice(i, 1);
        const other = queue.find(q => q !== ws);
        if (other) {
          queue.splice(queue.indexOf(other), 1);
          const r = makeRoom(other._settings || m.settings);
          joinRoom(other, r, other._name, false);
          joinRoom(ws, r, ws._name, false);
          broadcast(r, { t: 'matched', code: r.code });
        } else {
          if (!queue.includes(ws)) queue.push(ws);
          send(ws, { t: 'queued', waiting: queue.length });
        }
        break;
      }
      case 'cancelQuick': {
        const i = queue.indexOf(ws); if (i >= 0) queue.splice(i, 1);
        send(ws, { t: 'queueCancelled' });
        break;
      }
      case 'reconnect': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) { send(ws, { t: 'error', code: 'roomNotFound', message: '房間不存在或已過期，無法重連' }); break; }
        const slot = r.players.findIndex(p => p && p.token === m.token);
        if (slot === -1) { send(ws, { t: 'error', code: 'badToken', message: '重連憑證無效' }); break; }
        const p = r.players[slot];
        p.ws = ws; p.online = true; p.disconnectedAt = 0;
        ws._room = r; ws._side = slot;
        send(ws, { t: 'rejoined', code: r.code, side: slot, room: roomInfo(r),
                   snap: r.game ? r.game.snapshot() : null, hash: r.game ? r.game.hash() : null });
        broadcast(r, { t: 'opponentBack', side: slot });
        broadcastInfo(r);
        break;
      }
      case 'ready': {
        if (!room || ws._spectator) break;
        room.players[ws._side].ready = !!m.ready;
        room.lastActivity = Date.now();
        broadcastInfo(room);
        if (room.state === 'lobby' && room.players.every(p => p && p.ready && p.online)) startGame(room);
        break;
      }
      case 'settings': {
        if (!room || ws._side !== 0 || room.state === 'playing') break;
        room.settings = sanitizeSettings(m.settings);
        broadcastInfo(room);
        break;
      }
      case 'input': {
        if (!room || ws._spectator || !room.players[ws._side]) break;
        const p = room.players[ws._side];
        p.input.x = Math.max(-1, Math.min(1, m.x | 0));
        p.input.y = Math.max(-1, Math.min(1, m.y | 0));
        if (m.p) p.powerPulse = 1;   // edge-triggered pulse, consumed by next logic frame
        break;
      }
      case 'pause': {
        if (!room || ws._spectator) break;
        room.paused = !!m.paused;
        broadcast(room, { t: 'paused', paused: room.paused, by: ws._side });
        broadcastInfo(room);
        break;
      }
      case 'rematch': {
        if (!room || ws._spectator) break;
        room.rematch[ws._side] = !!m.agree;
        broadcastInfo(room);
        if (room.rematch.every(Boolean) && room.players.every(p => p && p.online)) {
          room.players.forEach(p => { p.ready = true; });
          startGame(room);
        }
        break;
      }
      case 'ping': send(ws, { t: 'pong', ts: m.ts, serverTime: Date.now() }); break;
      case 'leave': {
        detach(ws, true);
        break;
      }
    }
  });
  ws.on('close', () => detach(ws, false));
});

function detach(ws, explicit) {
  const i = queue.indexOf(ws); if (i >= 0) queue.splice(i, 1);
  const room = ws._room;
  if (!room) return;
  ws._room = null;
  if (ws._spectator) { room.spectators.delete(ws); return; }
  const p = room.players[ws._side];
  if (!p || p.ws !== ws) return;   // already replaced by reconnect
  if (explicit && room.state === 'lobby') {
    room.players[ws._side] = null;
    broadcastInfo(room);
    if (room.players.every(x => !x)) stopRoom(room);
    return;
  }
  // keep slot + game state for reconnect grace period
  p.online = false; p.disconnectedAt = Date.now(); p.ready = room.state === 'playing' ? p.ready : false;
  broadcast(room, { t: 'opponentLeft', side: ws._side, graceMs: RECONNECT_MS });
  broadcastInfo(room);
}

setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false; ws.ping();
  });
}, 15000).unref();

server.listen(PORT, () => console.log('pikachu-volleyball-v3 listening on ' + PORT));
module.exports = { server, rooms };
