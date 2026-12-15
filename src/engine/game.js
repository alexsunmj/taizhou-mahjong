import { MAHJONG_CONFIG, SEAT_WINDS, WIND_NAMES } from './config.js';
import {
  createFullDeck,
  shuffleDeck,
  sortHand,
  getGangHuaTile,
  getChowOptions,
  getTileName,
  countTiles,
} from './tiles.js';
import {
  analyzeWin,
  getDiscardTenpaiMap,
  getTenpaiWaits,
  settleRound,
} from './scoring.js';

/**
 * 台州麻将完整对局状态机 (Taizhou Mahjong Engine)
 */
export class TaizhouGame {
  constructor(options = {}) {
    this.rng = options.rng || Math.random;
    this.roundNumber = 0;
    this.dealerSeat = null;
    this.dealerStreak = 0;
    this.dice = [1, 1];
    this.scores = [0, 0, 0, 0];

    this.phase = 'IDLE'; // IDLE | TURN_ACTION | CLAIM_WINDOW | ROUND_OVER
    this.wall = [];
    this.caishenTile = null;
    this.gangHuaTile = null;
    this.currentTurn = 0;
    this.lastDrawSeat = null;
    this.lastDrawnTile = null;
    this.lastActionWasKongDraw = false;
    this.lastDiscard = null; // { seat, tile }
    this.pendingClaim = null;
    this.roundSettlement = null;
    this.eventLog = [];
    this.lastEvent = null;

    this.players = [0, 1, 2, 3].map((seat) => this._createEmptyPlayer(seat));
  }

  _createEmptyPlayer(seat) {
    return {
      seat,
      hand: [],
      exposedMelds: [], // { type: 'chow'|'pong'|'exposed_kong'|'concealed_kong', tiles: [], fromSeat? }
      gangHuaTiles: [],
      discards: [],
      laoGuiNing: false,
      laoGuiNingReason: null,
    };
  }

  getSeatWind(seat) {
    if (this.dealerSeat === null) return SEAT_WINDS[seat];
    const rel = (seat - this.dealerSeat + 4) % 4;
    return SEAT_WINDS[rel];
  }

  getRemainingBeforeDraw() {
    return Math.max(0, this.wall.length - MAHJONG_CONFIG.DEAD_WALL_COUNT);
  }

  isInBaoZone() {
    // 流局前9张（含第9张至最后1张可摸牌）
    const rem = this.getRemainingBeforeDraw();
    return rem <= MAHJONG_CONFIG.BAO_PAY_BEFORE_DRAW_TILES;
  }

  /**
   * 统计某张牌在当前牌桌上明面已出现的次数（用于判断生章）
   * 包含：各家弃牌 + 各家明副露（吃/碰/明杠）+ 翻出的财神指示牌
   */
  countVisibleOnTable(tile) {
    let count = 0;
    if (this.caishenTile === tile) count++;
    for (const p of this.players) {
      for (const d of p.discards) {
        if (d === tile) count++;
      }
      for (const m of p.exposedMelds) {
        if (m.type === 'concealed_kong') continue;
        for (const t of m.tiles) {
          if (t === tile) count++;
        }
      }
    }
    return count;
  }

  _recordEvent(type, payload = {}) {
    const evt = {
      id: this.eventLog.length + 1,
      type,
      ts: Date.now(),
      ...payload,
    };
    this.eventLog.push(evt);
    if (this.eventLog.length > 60) this.eventLog.shift();
    this.lastEvent = evt;
    return evt;
  }

  /**
   * 开始新一局
   * @param {object} [opts] - 测试时可注入 customDeck / forcedDealer
   */
  startRound(opts = {}) {
    this.roundNumber++;

    // 第一局随机掷骰子定庄；后续局由上一局结算后的 dealerSeat 决定
    if (this.roundNumber === 1 || this.dealerSeat === null) {
      const d1 = Math.floor(this.rng() * 6) + 1;
      const d2 = Math.floor(this.rng() * 6) + 1;
      this.dice = [d1, d2];
      this.dealerSeat =
        opts.forcedDealer !== undefined ? opts.forcedDealer : (d1 + d2 - 1) % 4;
      this.dealerStreak = 0;
    }

    this.wall = opts.customDeck
      ? [...opts.customDeck]
      : shuffleDeck(createFullDeck(), this.rng);

    this.players = [0, 1, 2, 3].map((seat) => this._createEmptyPlayer(seat));
    this.lastDiscard = null;
    this.pendingClaim = null;
    this.roundSettlement = null;
    this.lastActionWasKongDraw = false;

    // 发牌：按庄家开始逆时针依次发，庄家17张，闲家16张
    for (let i = 0; i < 4; i++) {
      const seat = (this.dealerSeat + i) % 4;
      const count =
        seat === this.dealerSeat
          ? MAHJONG_CONFIG.DEALER_INITIAL_HAND
          : MAHJONG_CONFIG.PLAYER_INITIAL_HAND;
      this.players[seat].hand = this.wall.splice(0, count);
    }

    // 翻财神：四家拿完牌之后，牌堆下一张牌即为财神
    this.caishenTile = this.wall.shift();
    this.gangHuaTile = getGangHuaTile(this.caishenTile);

    // 整理手牌
    for (const p of this.players) {
      p.hand = sortHand(p.hand, this.caishenTile);
    }

    this.currentTurn = this.dealerSeat;
    this.lastDrawSeat = this.dealerSeat;
    this.lastDrawnTile = this.players[this.dealerSeat].hand[
      this.players[this.dealerSeat].hand.length - 1
    ];
    this.phase = 'TURN_ACTION';

    this._recordEvent('round_start', {
      roundNumber: this.roundNumber,
      dealerSeat: this.dealerSeat,
      dealerStreak: this.dealerStreak,
      dice: this.dice,
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
    });

    return this.lastEvent;
  }

  /**
   * 获取某座位在当前阶段允许执行的所有动作
   */
  getAvailableActions(seat) {
    if (this.phase === 'TURN_ACTION') {
      if (seat !== this.currentTurn) return null;
      const p = this.players[seat];
      const canDrawMore = this.wall.length > MAHJONG_CONFIG.DEAD_WALL_COUNT;
      const hasGangHua = p.hand.includes(this.gangHuaTile);

      // 1. 自摸胡牌
      let canHu = false;
      let huPreview = null;
      if (!p.laoGuiNing && !hasGangHua) {
        const res = analyzeWin({
          concealedTiles: p.hand,
          exposedMelds: p.exposedMelds,
          winTile: this.lastDrawnTile || p.hand[p.hand.length - 1],
          caishenTile: this.caishenTile,
          gangHuaTile: this.gangHuaTile,
          seatWind: this.getSeatWind(seat),
          gangHuaCount: p.gangHuaTiles.length,
          isSelfDraw: true,
          isKongFlowerWin: this.lastActionWasKongDraw,
          isRobKong: false,
        });
        if (res.canWin) {
          canHu = true;
          huPreview = {
            baseHu: res.baseHu,
            finalTai: res.finalTai,
            totalScore: res.totalScore,
            patterns: res.patterns,
          };
        }
      }

      // 2. 杠花（手里有杠花牌，且牌墙未到流局线）
      const canGangHua = hasGangHua && canDrawMore;

      // 3. 暗杠（手牌4张相同，非财神、非杠花）
      const concealedKongs = [];
      if (canDrawMore) {
        const counts = countTiles(p.hand);
        for (const [tile, cnt] of Object.entries(counts)) {
          if (cnt === 4 && tile !== this.caishenTile && tile !== this.gangHuaTile) {
            concealedKongs.push(tile);
          }
        }
      }

      // 4. 补杠（已碰的牌，手牌中又有第4张，非财神、非杠花）
      const addKongs = [];
      if (canDrawMore) {
        for (const meld of p.exposedMelds) {
          if (meld.type === 'pong') {
            const t = meld.tiles[0];
            if (
              t !== this.caishenTile &&
              t !== this.gangHuaTile &&
              p.hand.includes(t)
            ) {
              addKongs.push(t);
            }
          }
        }
      }

      return {
        phase: 'TURN_ACTION',
        canDiscard: true,
        canHu,
        huPreview,
        canGangHua,
        gangHuaTile: this.gangHuaTile,
        concealedKongs,
        addKongs,
      };
    }

    if (this.phase === 'CLAIM_WINDOW' && this.pendingClaim) {
      const claim = this.pendingClaim.claimsBySeat[seat];
      if (!claim || this.pendingClaim.decisions[seat]) return null;
      return {
        phase: 'CLAIM_WINDOW',
        claimKind: this.pendingClaim.kind,
        fromSeat: this.pendingClaim.fromSeat,
        tile: this.pendingClaim.tile,
        ...claim,
      };
    }

    return null;
  }

  /**
   * 玩家执行行动入口
   * @param {number} seat
   * @param {object} action - { type: 'discard'|'hu'|'gang_hua'|'concealed_kong'|'add_kong'|'exposed_kong'|'pong'|'chow'|'pass', tile?, chowTiles? }
   */
  performAction(seat, action) {
    if (!action || !action.type) {
      return { ok: false, error: '无效操作' };
    }

    if (this.phase === 'TURN_ACTION') {
      if (seat !== this.currentTurn) {
        return { ok: false, error: '当前不是你的回合' };
      }
      switch (action.type) {
        case 'hu':
          return this._handleSelfDrawHu(seat);
        case 'gang_hua':
          return this._handleGangHua(seat);
        case 'concealed_kong':
          return this._handleConcealedKong(seat, action.tile);
        case 'add_kong':
          return this._handleAddKong(seat, action.tile);
        case 'discard':
          return this._handleDiscard(seat, action.tile);
        default:
          return { ok: false, error: `回合阶段不支持操作: ${action.type}` };
      }
    }

    if (this.phase === 'CLAIM_WINDOW') {
      return this._handleClaimDecision(seat, action);
    }

    return { ok: false, error: '当前阶段不可操作' };
  }

  _handleSelfDrawHu(seat) {
    const p = this.players[seat];
    if (p.laoGuiNing) return { ok: false, error: '老鬼宁本局不允许胡牌' };
    if (p.hand.includes(this.gangHuaTile)) {
      return { ok: false, error: '手牌中仍有未杠出的杠花，请先杠花' };
    }

    const res = analyzeWin({
      concealedTiles: p.hand,
      exposedMelds: p.exposedMelds,
      winTile: this.lastDrawnTile || p.hand[p.hand.length - 1],
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
      seatWind: this.getSeatWind(seat),
      gangHuaCount: p.gangHuaTiles.length,
      isSelfDraw: true,
      isKongFlowerWin: this.lastActionWasKongDraw,
      isRobKong: false,
    });

    if (!res.canWin) {
      return { ok: false, error: '当前手牌未构成胡牌牌型' };
    }

    return this._finishRoundWithWinner({
      winnerSeat: seat,
      winResult: res,
      winTile: this.lastDrawnTile || p.hand[p.hand.length - 1],
      winMethod: this.lastActionWasKongDraw ? 'kong_flower' : 'self_draw',
      fromSeat: seat,
      baoPaySeat: null,
    });
  }

  _handleGangHua(seat) {
    const p = this.players[seat];
    const idx = p.hand.indexOf(this.gangHuaTile);
    if (idx === -1) return { ok: false, error: '手牌中没有杠花' };
    if (this.wall.length <= MAHJONG_CONFIG.DEAD_WALL_COUNT) {
      return { ok: false, error: '已到流局牌数，无法继续补牌' };
    }

    p.hand.splice(idx, 1);
    p.gangHuaTiles.push(this.gangHuaTile);

    this._recordEvent('gang_hua', {
      seat,
      tile: this.gangHuaTile,
      totalGangHua: p.gangHuaTiles.length,
    });

    return this._drawTailReplacement(seat);
  }

  _handleConcealedKong(seat, tile) {
    const p = this.players[seat];
    if (!tile || tile === this.caishenTile || tile === this.gangHuaTile) {
      return { ok: false, error: '财神或杠花不能暗杠' };
    }
    const matching = p.hand.filter((t) => t === tile);
    if (matching.length < 4) return { ok: false, error: '手牌不足四张，无法暗杠' };
    if (this.wall.length <= MAHJONG_CONFIG.DEAD_WALL_COUNT) {
      return { ok: false, error: '已到流局牌数，无法杠牌补牌' };
    }

    // 移除4张牌
    let removed = 0;
    p.hand = p.hand.filter((t) => {
      if (t === tile && removed < 4) {
        removed++;
        return false;
      }
      return true;
    });

    p.exposedMelds.push({
      type: 'concealed_kong',
      tiles: [tile, tile, tile, tile],
    });

    this._recordEvent('concealed_kong', { seat, tile });
    return this._drawTailReplacement(seat);
  }

  _handleAddKong(seat, tile) {
    const p = this.players[seat];
    if (!tile || tile === this.caishenTile || tile === this.gangHuaTile) {
      return { ok: false, error: '财神或杠花不能补杠' };
    }
    const meldIdx = p.exposedMelds.findIndex(
      (m) => m.type === 'pong' && m.tiles[0] === tile
    );
    if (meldIdx === -1) return { ok: false, error: '没有对应的碰牌，无法补杠' };
    if (!p.hand.includes(tile)) return { ok: false, error: '手牌中没有该张牌' };
    if (this.wall.length <= MAHJONG_CONFIG.DEAD_WALL_COUNT) {
      return { ok: false, error: '已到流局牌数，无法补杠补牌' };
    }

    // 检查其他三家是否可以“抢杠胡”（拉杠）
    const robClaims = {};
    for (let s = 0; s < 4; s++) {
      if (s === seat) continue;
      const other = this.players[s];
      if (other.laoGuiNing || other.hand.includes(this.gangHuaTile)) continue;
      const res = analyzeWin({
        concealedTiles: [...other.hand, tile],
        exposedMelds: other.exposedMelds,
        winTile: tile,
        caishenTile: this.caishenTile,
        gangHuaTile: this.gangHuaTile,
        seatWind: this.getSeatWind(s),
        gangHuaCount: other.gangHuaTiles.length,
        isSelfDraw: false,
        isKongFlowerWin: false,
        isRobKong: true,
      });
      if (res.canWin) {
        robClaims[s] = {
          canHu: true,
          canPong: false,
          canKong: false,
          chowOptions: [],
          huPreview: {
            baseHu: res.baseHu,
            finalTai: res.finalTai,
            totalScore: res.totalScore,
            patterns: res.patterns,
          },
        };
      }
    }

    if (Object.keys(robClaims).length > 0) {
      this.pendingClaim = {
        kind: 'rob_kong',
        fromSeat: seat,
        tile,
        meldIdx,
        isBaoZone: false,
        isFreshTile: false,
        claimsBySeat: robClaims,
        decisions: {},
      };
      this.phase = 'CLAIM_WINDOW';
      this._recordEvent('rob_kong_window', { seat, tile });
      return { ok: true, event: this.lastEvent };
    }

    return this._executeAddKong(seat, tile, meldIdx);
  }

  _executeAddKong(seat, tile, meldIdx) {
    const p = this.players[seat];
    const handIdx = p.hand.indexOf(tile);
    p.hand.splice(handIdx, 1);
    p.exposedMelds[meldIdx] = {
      ...p.exposedMelds[meldIdx],
      type: 'exposed_kong',
      tiles: [tile, tile, tile, tile],
    };

    this._recordEvent('add_kong', { seat, tile });
    return this._drawTailReplacement(seat);
  }

  _drawTailReplacement(seat) {
    if (this.wall.length <= MAHJONG_CONFIG.DEAD_WALL_COUNT) {
      return this._finishRoundWithDraw();
    }
    const drawn = this.wall.pop();
    const p = this.players[seat];
    p.hand.push(drawn);
    p.hand = sortHand(p.hand, this.caishenTile);

    this.currentTurn = seat;
    this.lastDrawSeat = seat;
    this.lastDrawnTile = drawn;
    this.lastActionWasKongDraw = true;
    this.phase = 'TURN_ACTION';

    this._recordEvent('draw_tail', { seat, remaining: this.wall.length });
    return { ok: true, event: this.lastEvent };
  }

  _handleDiscard(seat, tile) {
    const p = this.players[seat];
    const idx = p.hand.indexOf(tile);
    if (idx === -1) return { ok: false, error: `手牌中没有 ${getTileName(tile)}` };

    // 在真正移除前先检查：是否为流局前9张的生章？
    const isBaoZone = this.isInBaoZone();
    const isFreshTile = this.countVisibleOnTable(tile) === 0;

    // 检查是否触发“老鬼宁”
    const hadGangHuaBeforeDiscard = p.hand.includes(this.gangHuaTile);
    if (tile === this.caishenTile) {
      if (!p.laoGuiNing) {
        p.laoGuiNing = true;
        p.laoGuiNingReason = '打出财神';
        this._recordEvent('lao_gui_ning', { seat, reason: '打出财神', tile });
      }
    } else if (hadGangHuaBeforeDiscard) {
      if (!p.laoGuiNing) {
        p.laoGuiNing = true;
        p.laoGuiNingReason = '杠花不杠';
        this._recordEvent('lao_gui_ning', { seat, reason: '杠花不杠', tile });
      }
    }

    p.hand.splice(idx, 1);
    p.hand = sortHand(p.hand, this.caishenTile);
    p.discards.push(tile);

    this.lastDiscard = { seat, tile };
    this.lastDrawnTile = null;
    this.lastActionWasKongDraw = false;

    this._recordEvent('discard', {
      seat,
      tile,
      isBaoZone,
      isFreshTile,
    });

    // 财神与杠花打出后不能被任何人吃、碰、杠、胡
    if (tile === this.caishenTile || tile === this.gangHuaTile) {
      return this._advanceTurnAndDraw((seat + 1) % 4);
    }

    // 计算其他三家的吃/碰/杠/胡响应权限
    const claimsBySeat = {};
    const canDrawMore = this.wall.length > MAHJONG_CONFIG.DEAD_WALL_COUNT;

    for (let s = 0; s < 4; s++) {
      if (s === seat) continue;
      const other = this.players[s];
      const counts = countTiles(other.hand);

      let canHu = false;
      let huPreview = null;
      if (!other.laoGuiNing && !other.hand.includes(this.gangHuaTile)) {
        const res = analyzeWin({
          concealedTiles: [...other.hand, tile],
          exposedMelds: other.exposedMelds,
          winTile: tile,
          caishenTile: this.caishenTile,
          gangHuaTile: this.gangHuaTile,
          seatWind: this.getSeatWind(s),
          gangHuaCount: other.gangHuaTiles.length,
          isSelfDraw: false,
          isKongFlowerWin: false,
          isRobKong: false,
        });
        if (res.canWin) {
          canHu = true;
          huPreview = {
            baseHu: res.baseHu,
            finalTai: res.finalTai,
            totalScore: res.totalScore,
            patterns: res.patterns,
          };
        }
      }

      const canPong = (counts[tile] || 0) >= 2;
      const canKong = (counts[tile] || 0) >= 3 && canDrawMore;
      const isNextSeat = s === (seat + 1) % 4;
      const chowOptions = isNextSeat
        ? getChowOptions(other.hand, tile, this.caishenTile)
        : [];

      if (canHu || canPong || canKong || chowOptions.length > 0) {
        claimsBySeat[s] = {
          canHu,
          huPreview,
          canPong,
          canKong,
          chowOptions,
        };
      }
    }

    if (Object.keys(claimsBySeat).length === 0) {
      return this._advanceTurnAndDraw((seat + 1) % 4);
    }

    this.pendingClaim = {
      kind: 'discard',
      fromSeat: seat,
      tile,
      isBaoZone,
      isFreshTile,
      claimsBySeat,
      decisions: {},
    };
    this.phase = 'CLAIM_WINDOW';
    return { ok: true, event: this.lastEvent };
  }

  _handleClaimDecision(seat, action) {
    const pc = this.pendingClaim;
    if (!pc || !pc.claimsBySeat[seat]) {
      return { ok: false, error: '当前无需你的响应' };
    }
    if (pc.decisions[seat]) {
      return { ok: false, error: '你已提交响应，等待其他玩家' };
    }

    const allowed = pc.claimsBySeat[seat];
    if (action.type === 'hu') {
      if (!allowed.canHu) return { ok: false, error: '当前不可胡牌' };
      pc.decisions[seat] = { type: 'hu', priority: 3 };
    } else if (action.type === 'exposed_kong') {
      if (!allowed.canKong) return { ok: false, error: '当前不可明杠' };
      pc.decisions[seat] = { type: 'exposed_kong', priority: 2 };
    } else if (action.type === 'pong') {
      if (!allowed.canPong) return { ok: false, error: '当前不可碰牌' };
      pc.decisions[seat] = { type: 'pong', priority: 2 };
    } else if (action.type === 'chow') {
      if (!allowed.chowOptions || allowed.chowOptions.length === 0) {
        return { ok: false, error: '当前不可吃牌' };
      }
      // 匹配玩家选择的吃法（若未指定则默认第一种）
      let chosen = allowed.chowOptions[0];
      if (action.useFromHand && action.useFromHand.length === 2) {
        const match = allowed.chowOptions.find(
          (opt) =>
            opt.useFromHand[0] === action.useFromHand[0] &&
            opt.useFromHand[1] === action.useFromHand[1]
        );
        if (!match) return { ok: false, error: '无效的吃牌组合' };
        chosen = match;
      }
      pc.decisions[seat] = { type: 'chow', priority: 1, chosen };
    } else if (action.type === 'pass') {
      pc.decisions[seat] = { type: 'pass', priority: 0 };
    } else {
      return { ok: false, error: `响应阶段不支持操作: ${action.type}` };
    }

    return this._tryResolveClaims();
  }

  _tryResolveClaims() {
    const pc = this.pendingClaim;
    const eligibleSeats = Object.keys(pc.claimsBySeat).map(Number);

    // 计算当前已提交响应中的最高优先级，以及按逆时针最近座位排序
    const relDist = (s) => (s - pc.fromSeat + 4) % 4;

    let bestSeat = null;
    let bestDecision = null;
    for (const s of eligibleSeats) {
      const dec = pc.decisions[s];
      if (!dec || dec.priority === 0) continue;
      if (
        !bestDecision ||
        dec.priority > bestDecision.priority ||
        (dec.priority === bestDecision.priority && relDist(s) < relDist(bestSeat))
      ) {
        bestSeat = s;
        bestDecision = dec;
      }
    }

    // 检查是否还有未响应玩家可能做出更高优先级（或同优先级更靠前）的响应
    for (const s of eligibleSeats) {
      if (pc.decisions[s]) continue;
      const cap = pc.claimsBySeat[s];
      const maxPossiblePriority = cap.canHu
        ? 3
        : cap.canKong || cap.canPong
        ? 2
        : cap.chowOptions.length > 0
        ? 1
        : 0;

      if (
        !bestDecision ||
        maxPossiblePriority > bestDecision.priority ||
        (maxPossiblePriority === bestDecision.priority && relDist(s) < relDist(bestSeat))
      ) {
        // 仍需等待该座位决策
        return { ok: true, waiting: true };
      }
    }

    // 响应结果已确定！
    this.pendingClaim = null;

    if (!bestDecision) {
      // 全员过牌
      if (pc.kind === 'rob_kong') {
        return this._executeAddKong(pc.fromSeat, pc.tile, pc.meldIdx);
      }
      return this._advanceTurnAndDraw((pc.fromSeat + 1) % 4);
    }

    const winnerSeat = bestSeat;
    const p = this.players[winnerSeat];

    if (bestDecision.type === 'hu') {
      const isRobKong = pc.kind === 'rob_kong';
      const winHand = [...p.hand, pc.tile];
      const res = analyzeWin({
        concealedTiles: winHand,
        exposedMelds: p.exposedMelds,
        winTile: pc.tile,
        caishenTile: this.caishenTile,
        gangHuaTile: this.gangHuaTile,
        seatWind: this.getSeatWind(winnerSeat),
        gangHuaCount: p.gangHuaTiles.length,
        isSelfDraw: false,
        isKongFlowerWin: false,
        isRobKong,
      });

      // 把点炮/被抢杠牌加入赢家手牌以便结算展示
      p.hand = sortHand(winHand, this.caishenTile);
      if (pc.kind === 'discard') {
        this.players[pc.fromSeat].discards.pop();
      } else if (pc.kind === 'rob_kong') {
        // 从补杠者手中移除那张被抢的牌
        const idx = this.players[pc.fromSeat].hand.indexOf(pc.tile);
        if (idx !== -1) this.players[pc.fromSeat].hand.splice(idx, 1);
      }

      const baoPaySeat =
        pc.kind === 'discard' && pc.isBaoZone && pc.isFreshTile ? pc.fromSeat : null;

      return this._finishRoundWithWinner({
        winnerSeat,
        winResult: res,
        winTile: pc.tile,
        winMethod: isRobKong ? 'rob_kong' : 'discard_win',
        fromSeat: pc.fromSeat,
        baoPaySeat,
      });
    }

    // 吃 / 碰 / 明杠：先从出牌者弃牌堆拿走最后一张牌
    this.players[pc.fromSeat].discards.pop();

    if (bestDecision.type === 'exposed_kong') {
      let removed = 0;
      p.hand = p.hand.filter((t) => {
        if (t === pc.tile && removed < 3) {
          removed++;
          return false;
        }
        return true;
      });
      p.exposedMelds.push({
        type: 'exposed_kong',
        tiles: [pc.tile, pc.tile, pc.tile, pc.tile],
        fromSeat: pc.fromSeat,
      });
      this._recordEvent('exposed_kong', {
        seat: winnerSeat,
        fromSeat: pc.fromSeat,
        tile: pc.tile,
      });
      return this._drawTailReplacement(winnerSeat);
    }

    if (bestDecision.type === 'pong') {
      let removed = 0;
      p.hand = p.hand.filter((t) => {
        if (t === pc.tile && removed < 2) {
          removed++;
          return false;
        }
        return true;
      });
      p.exposedMelds.push({
        type: 'pong',
        tiles: [pc.tile, pc.tile, pc.tile],
        fromSeat: pc.fromSeat,
      });
      this.currentTurn = winnerSeat;
      this.lastDrawSeat = null;
      this.lastDrawnTile = null;
      this.lastActionWasKongDraw = false;
      this.phase = 'TURN_ACTION';
      this._recordEvent('pong', {
        seat: winnerSeat,
        fromSeat: pc.fromSeat,
        tile: pc.tile,
      });
      return { ok: true, event: this.lastEvent };
    }

    if (bestDecision.type === 'chow') {
      const { useFromHand, tiles } = bestDecision.chosen;
      for (const t of useFromHand) {
        const idx = p.hand.indexOf(t);
        if (idx !== -1) p.hand.splice(idx, 1);
      }
      p.exposedMelds.push({
        type: 'chow',
        tiles,
        fromSeat: pc.fromSeat,
      });
      this.currentTurn = winnerSeat;
      this.lastDrawSeat = null;
      this.lastDrawnTile = null;
      this.lastActionWasKongDraw = false;
      this.phase = 'TURN_ACTION';
      this._recordEvent('chow', {
        seat: winnerSeat,
        fromSeat: pc.fromSeat,
        tile: pc.tile,
        tiles,
      });
      return { ok: true, event: this.lastEvent };
    }

    return { ok: false, error: '未知响应结果' };
  }

  _advanceTurnAndDraw(nextSeat) {
    // 剩余16张牌无人胡牌即流局
    if (this.wall.length <= MAHJONG_CONFIG.DEAD_WALL_COUNT) {
      return this._finishRoundWithDraw();
    }

    const drawn = this.wall.shift();
    const p = this.players[nextSeat];
    p.hand.push(drawn);
    p.hand = sortHand(p.hand, this.caishenTile);

    this.currentTurn = nextSeat;
    this.lastDrawSeat = nextSeat;
    this.lastDrawnTile = drawn;
    this.lastActionWasKongDraw = false;
    this.phase = 'TURN_ACTION';

    this._recordEvent('draw', { seat: nextSeat, remaining: this.wall.length });
    return { ok: true, event: this.lastEvent };
  }

  _finishRoundWithWinner({
    winnerSeat,
    winResult,
    winTile,
    winMethod,
    fromSeat,
    baoPaySeat,
  }) {
    const settlement = settleRound({
      winnerSeat,
      winResult,
      players: this.players.map((p) => ({
        seat: p.seat,
        hand: p.hand,
        exposedMelds: p.exposedMelds,
        gangHuaCount: p.gangHuaTiles.length,
        seatWind: this.getSeatWind(p.seat),
        laoGuiNing: p.laoGuiNing,
      })),
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
      baoPaySeat,
    });

    for (let s = 0; s < 4; s++) {
      this.scores[s] += settlement.deltas[s];
    }

    const prevDealer = this.dealerSeat;
    let nextDealer;
    let nextStreak;
    if (winnerSeat === this.dealerSeat) {
      // 庄家胡牌：连庄
      nextDealer = this.dealerSeat;
      nextStreak = this.dealerStreak + 1;
    } else {
      // 闲家胡牌：庄家下家做庄
      nextDealer = (this.dealerSeat + 1) % 4;
      nextStreak = 0;
    }

    this.roundSettlement = {
      ...settlement,
      roundNumber: this.roundNumber,
      dealerSeat: prevDealer,
      dealerStreak: this.dealerStreak,
      nextDealerSeat: nextDealer,
      nextDealerStreak: nextStreak,
      winTile,
      winMethod, // 'self_draw' | 'kong_flower' | 'discard_win' | 'rob_kong'
      fromSeat,
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
      scoresAfter: [...this.scores],
    };

    this.dealerSeat = nextDealer;
    this.dealerStreak = nextStreak;
    this.phase = 'ROUND_OVER';

    this._recordEvent('round_win', {
      winnerSeat,
      fromSeat,
      winTile,
      winMethod,
      baoPaySeat,
      totalScore: winResult.totalScore,
      finalTai: winResult.finalTai,
      baseHu: winResult.baseHu,
    });

    return { ok: true, event: this.lastEvent, settlement: this.roundSettlement };
  }

  _finishRoundWithDraw() {
    const settlement = settleRound({
      winnerSeat: null,
      winResult: null,
      players: this.players.map((p) => ({
        seat: p.seat,
        hand: p.hand,
        exposedMelds: p.exposedMelds,
        gangHuaCount: p.gangHuaTiles.length,
        seatWind: this.getSeatWind(p.seat),
        laoGuiNing: p.laoGuiNing,
      })),
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
    });

    // 流局：庄家继续连庄，不结算胡数
    const prevDealer = this.dealerSeat;
    const nextStreak = this.dealerStreak + 1;

    this.roundSettlement = {
      ...settlement,
      roundNumber: this.roundNumber,
      dealerSeat: prevDealer,
      dealerStreak: this.dealerStreak,
      nextDealerSeat: prevDealer,
      nextDealerStreak: nextStreak,
      winTile: null,
      winMethod: 'draw',
      fromSeat: null,
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
      scoresAfter: [...this.scores],
    };

    this.dealerStreak = nextStreak;
    this.phase = 'ROUND_OVER';

    this._recordEvent('round_draw', {
      roundNumber: this.roundNumber,
      dealerSeat: prevDealer,
      nextDealerStreak: nextStreak,
    });

    return { ok: true, event: this.lastEvent, settlement: this.roundSettlement };
  }

  /**
   * 为指定座位生成脱敏后的客户端视图状态
   */
  getStateForSeat(viewerSeat) {
    const revealAllHands = this.phase === 'ROUND_OVER';
    const availableActions =
      viewerSeat >= 0 && viewerSeat < 4 ? this.getAvailableActions(viewerSeat) : null;

    // 听牌提示（仅对当前视角玩家自身计算）
    let discardTenpaiMap = null;
    let currentTenpaiWaits = [];
    if (viewerSeat >= 0 && viewerSeat < 4 && this.phase !== 'IDLE' && this.phase !== 'ROUND_OVER') {
      const vp = this.players[viewerSeat];
      if (!vp.laoGuiNing && !vp.hand.includes(this.gangHuaTile)) {
        const neededMelds = MAHJONG_CONFIG.REQUIRED_MELDS - vp.exposedMelds.length;
        if (this.phase === 'TURN_ACTION' && this.currentTurn === viewerSeat && vp.hand.length === neededMelds * 3 + 2) {
          discardTenpaiMap = getDiscardTenpaiMap(
            vp.hand,
            vp.exposedMelds,
            this.caishenTile,
            this.gangHuaTile,
            this.getSeatWind(viewerSeat)
          );
        } else if (vp.hand.length === neededMelds * 3 + 1) {
          currentTenpaiWaits = getTenpaiWaits(
            vp.hand,
            vp.exposedMelds,
            this.caishenTile,
            this.gangHuaTile,
            this.getSeatWind(viewerSeat)
          );
        }
      }
    }

    return {
      phase: this.phase,
      roundNumber: this.roundNumber,
      dealerSeat: this.phase === 'ROUND_OVER' && this.roundSettlement
        ? this.roundSettlement.dealerSeat
        : this.dealerSeat,
      dealerStreak: this.phase === 'ROUND_OVER' && this.roundSettlement
        ? this.roundSettlement.dealerStreak
        : this.dealerStreak,
      dice: this.dice,
      wallRemaining: this.wall.length,
      playableRemaining: this.getRemainingBeforeDraw(),
      deadWallCount: MAHJONG_CONFIG.DEAD_WALL_COUNT,
      isBaoZone: this.isInBaoZone(),
      caishenTile: this.caishenTile,
      gangHuaTile: this.gangHuaTile,
      currentTurn: this.currentTurn,
      lastDrawSeat: this.lastDrawSeat,
      lastDrawnTile:
        viewerSeat === this.lastDrawSeat || revealAllHands ? this.lastDrawnTile : null,
      lastDiscard: this.lastDiscard,
      lastEvent: this.lastEvent,
      availableActions,
      discardTenpaiMap,
      currentTenpaiWaits,
      roundSettlement: this.roundSettlement,
      players: this.players.map((p) => {
        const wind = this.getSeatWind(p.seat);
        const showHand = p.seat === viewerSeat || revealAllHands;
        return {
          seat: p.seat,
          seatWind: wind,
          seatWindName: WIND_NAMES[wind],
          score: this.scores[p.seat],
          handCount: p.hand.length,
          hand: showHand ? [...p.hand] : null,
          exposedMelds: p.exposedMelds,
          gangHuaTiles: p.gangHuaTiles,
          discards: p.discards,
          laoGuiNing: p.laoGuiNing,
          laoGuiNingReason: p.laoGuiNingReason,
        };
      }),
    };
  }
}
