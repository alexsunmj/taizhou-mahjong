import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './ws.js';
import { RoomManager } from './roomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const roomManager = new RoomManager();

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: roomManager.rooms.size,
        uptime: Math.floor(process.uptime()),
      })
    );
    return;
  }

  let filePath = urlPath === '/' ? '/index.html' : urlPath;
  const resolved = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(resolved);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

const wss = attachWebSocketServer(server, '/ws');

wss.on('connection', (ws) => {
  ws.send({ type: 'welcome', ts: Date.now() });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      ws.send({ type: 'error', message: '消息格式错误' });
      return;
    }

    switch (msg.type) {
      case 'create_room':
        roomManager.createRoom(ws, msg);
        break;
      case 'join_room':
        roomManager.joinRoom(ws, msg);
        break;
      case 'add_bot':
        roomManager.addBot(ws, msg);
        break;
      case 'remove_bot':
        roomManager.removeBot(ws, msg);
        break;
      case 'toggle_ready':
        roomManager.toggleReady(ws);
        break;
      case 'start_game':
        roomManager.startMatch(ws);
        break;
      case 'action':
        roomManager.handleGameAction(ws, msg.action);
        break;
      case 'next_round':
        roomManager.requestNextRound(ws);
        break;
      case 'leave_room':
        roomManager.leaveCurrentRoom(ws);
        ws.send({ type: 'left_room' });
        break;
      default:
        ws.send({ type: 'error', message: `未知指令: ${msg.type}` });
    }
  });

  ws.on('close', () => {
    roomManager.handleDisconnect(ws);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`台州麻将联机服务已启动: http://localhost:${PORT}`);
});
