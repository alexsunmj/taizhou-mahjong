import crypto from 'node:crypto';
import { TaizhouGame } from '../engine/game.js';
import { decideBotAction } from '../engine/bot.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['椒江阿芳', '临海老张', '温岭小陈', '黄岩阿明', '玉环晓敏', '天台大伟'];

function generateRoomCode(existing) {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export class RoomManager {
  constructor() {
    this.rooms = new Map(); // code -> Room
    this.socketContext = new Map(); // ws -> { roomCode, playerId }
  }

  _createSeatEntry({ playerId, name, isBot, ready = false }) {
    return {
      playerId,
      name,
      isBot,
      ready,
      connected: !isBot,
      ws: null,
    };
  }

  createRoom(ws, { playerId, nickname, quickStart = false }) {
    this.leaveCurrentRoom(ws);

    const code = generateRoomCode(this.rooms);
    const cleanName = (nickname || '牌友').trim().slice(0, 12) || '牌友';
    const pid = playerId || crypto.randomUUID();

    const room = {
      code,
      hostPlayerId: pid,
      status: 'WAITING', // WAITING | PLAYING
      seats: [null, null, null, null],
      game: new TaizhouGame(),
      botTimer: null,
      nextRoundReady: new Set(),
      createdAt: Date.now(),
    };

    const hostSeat = this._createSeatEntry({
      playerId: pid,
      name: cleanName,
      isBot: false,
      ready: true,
    });
    hostSeat.ws = ws;
    room.seats[0] = hostSeat;

    this.rooms.set(code, room);
    this.socketContext.set(ws, { roomCode: code, playerId: pid });

    if (quickStart) {
      this._fillWithBots(room);
      this._startGame(room);
    } else {
      this.broadcastRoom(room);
    }

    return room;
  }

  joinRoom(ws, { roomCode, playerId, nickname }) {
    const code = (roomCode || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this._sendError(ws, `房间 ${code} 不存在或已解散`);
      return null;
    }

    const cleanName = (nickname || '牌友').trim().slice(0, 12) || '牌友';
    const pid = playerId || crypto.randomUUID();

    // 1. 先检查是否为断线重连（同 playerId）
    const existingSeatIdx = room.seats.findIndex((s) => s && s.playerId === pid);
    if (existingSeatIdx !== -1) {
      this.leaveCurrentRoom(ws, { keepSeat: true });
      const seat = room.seats[existingSeatIdx];
      seat.ws = ws;
      seat.connected = true;
      if (nickname && nickname.trim()) seat.name = cleanName;
      this.socketContext.set(ws, { roomCode: code, playerId: pid });
      this.broadcastRoom(room);
      return room;
    }

    // 2. 新玩家加入：仅允许在等待阶段加入空位，或在开局前顶替机器人
    if (room.status === 'PLAYING') {
      this._sendError(ws, '该房间对局已开始，暂时无法加入');
      return null;
    }

    let emptyIdx = room.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      // 允许顶替一个 AI 机器人座位
      emptyIdx = room.seats.findIndex((s) => s && s.isBot);
    }
    if (emptyIdx === -1) {
      this._sendError(ws, '房间已满（4/4）');
      return null;
    }

    this.leaveCurrentRoom(ws);
    const entry = this._createSeatEntry({
      playerId: pid,
      name: cleanName,
      isBot: false,
      ready: true,
    });
    entry.ws = ws;
    room.seats[emptyIdx] = entry;
    this.socketContext.set(ws, { roomCode: code, playerId: pid });

    this.broadcastRoom(room);
    return room;
  }

  addBot(ws, { seatIndex }) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    if (!room || room.status !== 'WAITING') return;
    if (room.hostPlayerId !== ctx.playerId) {
      this._sendError(ws, '只有房主可以添加机器人');
      return;
    }

    const idx =
      seatIndex !== undefined && seatIndex >= 0 && seatIndex < 4 && !room.seats[seatIndex]
        ? seatIndex
        : room.seats.findIndex((s) => s === null);

    if (idx === -1) return;

    const usedNames = new Set(room.seats.filter(Boolean).map((s) => s.name));
    const botName =
      BOT_NAMES.find((n) => !usedNames.has(n)) || `台州AI-${idx + 1}`;
    room.seats[idx] = this._createSeatEntry({
      playerId: `bot-${crypto.randomUUID().slice(0, 8)}`,
      name: botName,
      isBot: true,
      ready: true,
    });
    this.broadcastRoom(room);
  }

  removeBot(ws, { seatIndex }) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    if (!room || room.status !== 'WAITING') return;
    if (room.hostPlayerId !== ctx.playerId) {
      this._sendError(ws, '只有房主可以移除机器人');
      return;
    }
    const target = room.seats[seatIndex];
    if (target && target.isBot) {
      room.seats[seatIndex] = null;
      this.broadcastRoom(room);
    }
  }

  toggleReady(ws) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    if (!room || room.status !== 'WAITING') return;
    const seat = room.seats.find((s) => s && s.playerId === ctx.playerId);
    if (!seat) return;
    seat.ready = !seat.ready;
    this.broadcastRoom(room);
  }

  startMatch(ws) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    if (!room || room.status !== 'WAITING') return;
    if (room.hostPlayerId !== ctx.playerId) {
      this._sendError(ws, '只有房主可以开始游戏');
      return;
    }

    // 空位自动补 AI 机器人
    this._fillWithBots(room);
    this._startGame(room);
  }

  _fillWithBots(room) {
    const usedNames = new Set(room.seats.filter(Boolean).map((s) => s.name));
    for (let i = 0; i < 4; i++) {
      if (!room.seats[i]) {
        const botName =
          BOT_NAMES.find((n) => !usedNames.has(n)) || `台州AI-${i + 1}`;
        usedNames.add(botName);
        room.seats[i] = this._createSeatEntry({
          playerId: `bot-${crypto.randomUUID().slice(0, 8)}`,
          name: botName,
          isBot: true,
          ready: true,
        });
      }
    }
  }

  _startGame(room) {
    room.status = 'PLAYING';
    room.nextRoundReady.clear();
    room.game.startRound();
    this.broadcastRoom(room);
    this._scheduleBots(room);
  }

  handleGameAction(ws, action) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    if (!room || room.status !== 'PLAYING') return;

    const seatIdx = room.seats.findIndex((s) => s && s.playerId === ctx.playerId);
    if (seatIdx === -1) return;

    const result = room.game.performAction(seatIdx, action);
    if (!result.ok) {
      this._sendError(ws, result.error);
      return;
    }

    if (room.game.phase === 'ROUND_OVER') {
      this._clearBotTimer(room);
      // 机器人自动准备好进入下一局
      room.nextRoundReady.clear();
      for (const s of room.seats) {
        if (s && s.isBot) room.nextRoundReady.add(s.playerId);
      }
    }

    this.broadcastRoom(room);
    if (room.game.phase !== 'ROUND_OVER') {
      this._scheduleBots(room);
    }
  }

  requestNextRound(ws) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    if (!room || room.status !== 'PLAYING' || room.game.phase !== 'ROUND_OVER') return;

    room.nextRoundReady.add(ctx.playerId);

    // 当所有在线真人玩家都已准备，或房主在仅剩自己在线时点击下一局，则开下一局
    const activeHumans = room.seats.filter((s) => s && !s.isBot && s.connected);
    const allReady = activeHumans.every((h) => room.nextRoundReady.has(h.playerId));

    if (allReady) {
      room.nextRoundReady.clear();
      room.game.startRound();
      this.broadcastRoom(room);
      this._scheduleBots(room);
    } else {
      this.broadcastRoom(room);
    }
  }

  _clearBotTimer(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  _scheduleBots(room) {
    this._clearBotTimer(room);
    if (room.status !== 'PLAYING' || room.game.phase === 'ROUND_OVER') return;

    const game = room.game;

    // 找出所有当前可以行动的 AI 机器人座位
    const botSeatsToAct = [];
    if (game.phase === 'TURN_ACTION') {
      const s = game.currentTurn;
      if (room.seats[s]?.isBot) {
        botSeatsToAct.push(s);
      }
    } else if (game.phase === 'CLAIM_WINDOW' && game.pendingClaim) {
      for (const seatStr of Object.keys(game.pendingClaim.claimsBySeat)) {
        const s = Number(seatStr);
        if (room.seats[s]?.isBot && !game.pendingClaim.decisions[s]) {
          botSeatsToAct.push(s);
        }
      }
    }

    if (botSeatsToAct.length === 0) return;

    const delay = game.phase === 'CLAIM_WINDOW' ? 450 : 650;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (room.status !== 'PLAYING' || room.game.phase === 'ROUND_OVER') return;

      for (const s of botSeatsToAct) {
        if (room.game.phase === 'ROUND_OVER') break;
        const action = decideBotAction(room.game, s);
        if (action) {
          room.game.performAction(s, action);
        }
      }

      if (room.game.phase === 'ROUND_OVER') {
        room.nextRoundReady.clear();
        for (const s of room.seats) {
          if (s && s.isBot) room.nextRoundReady.add(s.playerId);
        }
      }

      this.broadcastRoom(room);
      if (room.game.phase !== 'ROUND_OVER') {
        this._scheduleBots(room);
      }
    }, delay);
  }

  leaveCurrentRoom(ws, opts = {}) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    this.socketContext.delete(ws);

    const room = this.rooms.get(ctx.roomCode);
    if (!room) return;

    const seatIdx = room.seats.findIndex((s) => s && s.playerId === ctx.playerId);
    if (seatIdx === -1) return;

    if (opts.keepSeat) {
      room.seats[seatIdx].ws = null;
      return;
    }

    if (room.status === 'WAITING') {
      room.seats[seatIdx] = null;
      // 转移房主或销毁空房间
      const nextHuman = room.seats.find((s) => s && !s.isBot);
      if (!nextHuman) {
        this._clearBotTimer(room);
        this.rooms.delete(room.code);
        return;
      }
      if (room.hostPlayerId === ctx.playerId) {
        room.hostPlayerId = nextHuman.playerId;
      }
      this.broadcastRoom(room);
    } else {
      // 对局中主动退出：标记离线，若无人在线则延时清理房间
      room.seats[seatIdx].ws = null;
      room.seats[seatIdx].connected = false;
      const anyConnected = room.seats.some((s) => s && !s.isBot && s.connected);
      if (!anyConnected) {
        this._clearBotTimer(room);
        this.rooms.delete(room.code);
      } else {
        this.broadcastRoom(room);
      }
    }
  }

  handleDisconnect(ws) {
    const ctx = this.socketContext.get(ws);
    if (!ctx) return;
    const room = this.rooms.get(ctx.roomCode);
    this.socketContext.delete(ws);
    if (!room) return;

    const seat = room.seats.find((s) => s && s.playerId === ctx.playerId);
    if (seat && seat.ws === ws) {
      seat.ws = null;
      seat.connected = false;
      this.broadcastRoom(room);
    }
  }

  broadcastRoom(room) {
    for (let seatIdx = 0; seatIdx < 4; seatIdx++) {
      const seat = room.seats[seatIdx];
      if (!seat || seat.isBot || !seat.ws) continue;

      const payload = {
        type: 'room_state',
        room: {
          code: room.code,
          status: room.status,
          hostPlayerId: room.hostPlayerId,
          mySeat: seatIdx,
          myPlayerId: seat.playerId,
          nextRoundReadyIds: [...room.nextRoundReady],
          seats: room.seats.map((s, idx) =>
            s
              ? {
                  seat: idx,
                  playerId: s.playerId,
                  name: s.name,
                  isBot: s.isBot,
                  ready: s.ready,
                  connected: s.connected,
                  isHost: s.playerId === room.hostPlayerId,
                }
              : null
          ),
        },
        game: room.status === 'PLAYING' ? room.game.getStateForSeat(seatIdx) : null,
      };

      seat.ws.send(payload);
    }
  }

  _sendError(ws, message) {
    ws.send({ type: 'error', message });
  }
}
