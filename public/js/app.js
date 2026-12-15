import { createTileElement, getTileLabel } from './tiles-svg.js';
import { sound } from './sound.js';

const STORAGE_PLAYER_ID = 'tz_mahjong_player_id';
const STORAGE_NICKNAME = 'tz_mahjong_nickname';
const STORAGE_ROOM = 'tz_mahjong_last_room';

function getOrCreatePlayerId() {
  let id = localStorage.getItem(STORAGE_PLAYER_ID);
  if (!id) {
    id = 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem(STORAGE_PLAYER_ID, id);
  }
  return id;
}

const state = {
  ws: null,
  connected: false,
  playerId: getOrCreatePlayerId(),
  room: null,
  game: null,
  selectedHandIndex: null,
  lastProcessedEventId: 0,
  pendingConfirmCallback: null,
  toastTimer: null,
  bannerTimer: null,
};

// ==================== DOM 引用 ====================
const $ = (id) => document.getElementById(id);

const els = {
  lobbyView: $('lobby-view'),
  waitingView: $('waiting-view'),
  tableView: $('table-view'),
  nicknameInput: $('nickname-input'),
  roomCodeInput: $('room-code-input'),
  btnQuickStart: $('btn-quick-start'),
  btnCreateRoom: $('btn-create-room'),
  btnJoinRoom: $('btn-join-room'),
  btnLobbyRules: $('btn-lobby-rules'),

  waitRoomCode: $('wait-room-code'),
  waitSeatsGrid: $('wait-seats-grid'),
  btnCopyInvite: $('btn-copy-invite'),
  btnWaitLeave: $('btn-wait-leave'),
  btnToggleReady: $('btn-toggle-ready'),
  btnStartMatch: $('btn-start-match'),
  waitStatusHint: $('wait-status-hint'),

  hudRoomCode: $('hud-room-code'),
  hudRoundInfo: $('hud-round-info'),
  hudWallInfo: $('hud-wall-info'),
  hudBaoBadge: $('hud-bao-badge'),
  hudCaishenTile: $('hud-caishen-tile'),
  hudGangHuaTile: $('hud-ganghua-tile'),
  btnCopyInviteInGame: $('btn-copy-invite-ingame'),
  btnToggleSound: $('btn-toggle-sound'),
  btnTableRules: $('btn-table-rules'),
  btnLeaveTable: $('btn-leave-table'),

  compassPlayable: $('compass-playable'),
  selfHand: $('self-hand'),
  tenpaiBar: $('tenpai-bar'),
  actionBar: $('action-bar'),
  chowPicker: $('chow-picker'),
  actionBanner: $('action-banner'),

  settlementModal: $('settlement-modal'),
  settleTitle: $('settle-title'),
  settleSubtitle: $('settle-subtitle'),
  settleBadges: $('settle-badges'),
  settleWinningHand: $('settle-winning-hand'),
  settleBreakdown: $('settle-breakdown'),
  settlePlayersTable: $('settle-players-table'),
  settleNextDealer: $('settle-next-dealer'),
  btnNextRound: $('btn-next-round'),

  confirmModal: $('confirm-modal'),
  confirmTitle: $('confirm-title'),
  confirmMessage: $('confirm-message'),
  btnConfirmCancel: $('btn-confirm-cancel'),
  btnConfirmOk: $('btn-confirm-ok'),

  rulesDrawer: $('rules-drawer'),
  btnCloseRules: $('btn-close-rules'),
  toast: $('toast'),
};

// ==================== 工具函数 ====================
function showToast(msg, duration = 2600) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, duration);
}

function showBanner(text, isDanger = false, duration = 1350) {
  els.actionBanner.textContent = text;
  els.actionBanner.classList.toggle('is-danger', isDanger);
  els.actionBanner.classList.remove('hidden');
  clearTimeout(state.bannerTimer);
  state.bannerTimer = setTimeout(() => {
    els.actionBanner.classList.add('hidden');
  }, duration);
}

function openConfirm(title, message, onConfirm) {
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  state.pendingConfirmCallback = onConfirm;
  els.confirmModal.classList.remove('hidden');
}

function closeConfirm() {
  els.confirmModal.classList.add('hidden');
  state.pendingConfirmCallback = null;
}

function copyInviteLink(code) {
  const url = `${window.location.origin}/?room=${code}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(
      () => showToast(`已复制邀请链接（房间 ${code}），发给朋友即可加入！`),
      () => showToast(`房间号：${code}（可手动分享给好友）`)
    );
  } else {
    showToast(`房间号：${code}（可手动分享给好友）`);
  }
}

function getNickname() {
  const name = els.nicknameInput.value.trim() || '台州牌友';
  localStorage.setItem(STORAGE_NICKNAME, name);
  return name;
}

// ==================== WebSocket 通信 ====================
function sendMsg(payload) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    showToast('正在连接服务器，请稍候...');
    return false;
  }
  state.ws.send(JSON.stringify(payload));
  return true;
}

function connectWebSocket() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    state.connected = true;
    // 如果之前在某个房间中，自动重连回座位
    const resumeRoom = state.room?.code || sessionStorage.getItem(STORAGE_ROOM);
    if (resumeRoom) {
      sendMsg({
        type: 'join_room',
        roomCode: resumeRoom,
        playerId: state.playerId,
        nickname: getNickname(),
      });
    }
  });

  ws.addEventListener('message', (evt) => {
    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch {
      return;
    }

    if (msg.type === 'error') {
      showToast(msg.message);
      if (msg.message.includes('不存在')) {
        sessionStorage.removeItem(STORAGE_ROOM);
      }
      return;
    }

    if (msg.type === 'left_room') {
      state.room = null;
      state.game = null;
      state.selectedHandIndex = null;
      sessionStorage.removeItem(STORAGE_ROOM);
      render();
      return;
    }

    if (msg.type === 'room_state') {
      state.room = msg.room;
      state.game = msg.game;
      sessionStorage.setItem(STORAGE_ROOM, msg.room.code);
      handleGameEventEffects(msg.game);
      render();
    }
  });

  ws.addEventListener('close', () => {
    state.connected = false;
    setTimeout(connectWebSocket, 1800);
  });
}

function handleGameEventEffects(game) {
  if (!game || !game.lastEvent) return;
  const evt = game.lastEvent;
  if (evt.id === state.lastProcessedEventId) return;
  state.lastProcessedEventId = evt.id;

  const seatName = (s) => state.room?.seats?.[s]?.name || `座位${s + 1}`;

  switch (evt.type) {
    case 'round_start':
      state.selectedHandIndex = null;
      sound.playMeldChime();
      showBanner(`第 ${evt.roundNumber} 局 · 财神 ${getTileLabel(evt.caishenTile)}`);
      break;
    case 'discard':
      sound.playTileClack();
      break;
    case 'chow':
      sound.playMeldChime();
      showBanner(`${seatName(evt.seat)} · 吃！`);
      break;
    case 'pong':
      sound.playMeldChime();
      showBanner(`${seatName(evt.seat)} · 碰！`);
      break;
    case 'exposed_kong':
    case 'concealed_kong':
    case 'add_kong':
      sound.playMeldChime();
      showBanner(`${seatName(evt.seat)} · 杠！`);
      break;
    case 'gang_hua':
      sound.playMeldChime();
      showBanner(`${seatName(evt.seat)} · 杠花补牌！`);
      break;
    case 'lao_gui_ning':
      sound.playWarning();
      showBanner(`${seatName(evt.seat)} 老鬼宁（${evt.reason}）`, true, 2000);
      break;
    case 'round_win':
      sound.playWinFanfare();
      if (evt.baoPaySeat !== null && evt.baoPaySeat !== undefined) {
        showBanner(`生章承包！${seatName(evt.winnerSeat)} 胡牌！`, true, 2200);
      } else {
        showBanner(`${seatName(evt.winnerSeat)} 胡牌！`, false, 2000);
      }
      break;
    case 'round_draw':
      sound.playWarning();
      showBanner('荒牌流局 · 庄家连庄', false, 2000);
      break;
  }
}

// ==================== 视图渲染 ====================
function render() {
  if (!state.room) {
    els.lobbyView.classList.remove('hidden');
    els.waitingView.classList.add('hidden');
    els.tableView.classList.add('hidden');
    els.settlementModal.classList.add('hidden');
    return;
  }

  if (state.room.status === 'WAITING') {
    els.lobbyView.classList.add('hidden');
    els.waitingView.classList.remove('hidden');
    els.tableView.classList.add('hidden');
    els.settlementModal.classList.add('hidden');
    renderWaitingRoom();
    return;
  }

  els.lobbyView.classList.add('hidden');
  els.waitingView.classList.add('hidden');
  els.tableView.classList.remove('hidden');
  renderTable();
}

function renderWaitingRoom() {
  const room = state.room;
  const isHost = room.hostPlayerId === room.myPlayerId;
  els.waitRoomCode.textContent = room.code;

  els.waitSeatsGrid.innerHTML = '';
  const seatLabels = ['东位 (1号)', '南位 (2号)', '西位 (3号)', '北位 (4号)'];

  room.seats.forEach((seat, idx) => {
    const card = document.createElement('div');
    card.className = `wait-seat-card ${seat ? '' : 'is-empty'}`;

    if (seat) {
      const tags = [];
      if (seat.isHost) tags.push('<span class="tag tag-gold">房主</span>');
      if (seat.isBot) tags.push('<span class="tag tag-jade">AI</span>');
      if (!seat.connected && !seat.isBot) tags.push('<span class="tag tag-red">离线</span>');

      card.innerHTML = `
        <div class="wait-seat-info">
          <div class="wait-seat-name">${escapeHtml(seat.name)} ${tags.join('')}</div>
          <div class="wait-seat-meta">${seatLabels[idx]} · ${seat.ready ? '已准备' : '未准备'}</div>
        </div>
      `;

      if (isHost && seat.isBot) {
        const rmBtn = document.createElement('button');
        rmBtn.className = 'btn btn-sm btn-ghost';
        rmBtn.textContent = '移除';
        rmBtn.onclick = () => sendMsg({ type: 'remove_bot', seatIndex: idx });
        card.appendChild(rmBtn);
      }
    } else {
      card.innerHTML = `
        <div class="wait-seat-info">
          <div class="wait-seat-name" style="color: var(--text-muted)">等待好友加入...</div>
          <div class="wait-seat-meta">${seatLabels[idx]}</div>
        </div>
      `;
      if (isHost) {
        const addBtn = document.createElement('button');
        addBtn.className = 'btn btn-sm btn-outline';
        addBtn.textContent = '+ AI补位';
        addBtn.onclick = () => sendMsg({ type: 'add_bot', seatIndex: idx });
        card.appendChild(addBtn);
      }
    }
    els.waitSeatsGrid.appendChild(card);
  });

  if (isHost) {
    els.btnStartMatch.classList.remove('hidden');
    els.btnToggleReady.classList.add('hidden');
    els.waitStatusHint.textContent = '复制链接邀请好友，人数不足4人时点击开始将自动补足 AI 机器人';
  } else {
    els.btnStartMatch.classList.add('hidden');
    els.btnToggleReady.classList.remove('hidden');
    const mySeatObj = room.seats[room.mySeat];
    els.btnToggleReady.textContent = mySeatObj?.ready ? '取消准备' : '点击准备';
    els.waitStatusHint.textContent = '等待房主开始对局...';
  }
}

function renderTable() {
  const room = state.room;
  const game = state.game;
  if (!game) return;

  const mySeat = room.mySeat;

  // 1. 顶部 HUD
  els.hudRoomCode.textContent = room.code;
  const streakText = game.dealerStreak > 0 ? ` · 连庄 ${game.dealerStreak}` : '';
  els.hudRoundInfo.textContent = `第 ${game.roundNumber} 局${streakText}`;
  els.hudWallInfo.textContent = `余牌 ${game.wallRemaining} · 距流局 ${game.playableRemaining}`;
  els.hudBaoBadge.classList.toggle('hidden', !game.isBaoZone || game.phase === 'ROUND_OVER');

  els.compassPlayable.textContent = String(game.playableRemaining);
  els.compassPlayable.classList.toggle('danger', game.isBaoZone);

  els.hudCaishenTile.innerHTML = '';
  if (game.caishenTile) {
    els.hudCaishenTile.appendChild(
      createTileElement(game.caishenTile, {
        size: 'xs',
        caishenTile: game.caishenTile,
        gangHuaTile: game.gangHuaTile,
      })
    );
  }
  els.hudGangHuaTile.innerHTML = '';
  if (game.gangHuaTile) {
    els.hudGangHuaTile.appendChild(
      createTileElement(game.gangHuaTile, {
        size: 'xs',
        caishenTile: game.caishenTile,
        gangHuaTile: game.gangHuaTile,
      })
    );
  }

  // 2. 渲染四个相对方位（rel=0 本家底, rel=1 下家右, rel=2 对家上, rel=3 上家左）
  for (let rel = 0; rel < 4; rel++) {
    const absSeat = (mySeat + rel) % 4;
    const p = game.players[absSeat];
    const seatMeta = room.seats[absSeat];
    const isTurn = game.phase === 'TURN_ACTION' && game.currentTurn === absSeat;

    // 中央罗盘风位高亮
    const cw = $(`cw-${rel}`);
    cw.textContent = p.seatWindName;
    cw.classList.toggle('active', isTurn);

    // 玩家铭牌
    const badge = $(`badge-${rel}`);
    badge.classList.toggle('is-turn', isTurn);
    const scoreClass = p.score < 0 ? 'neg' : '';
    const scoreStr = p.score > 0 ? `+${p.score}` : String(p.score);
    badge.innerHTML = `
      <span class="wind-chip">${p.seatWindName}</span>
      ${absSeat === game.dealerSeat ? '<span class="dealer-chip">庄</span>' : ''}
      <span class="player-name" title="${escapeHtml(seatMeta?.name || '')}">${escapeHtml(seatMeta?.name || `座位${absSeat + 1}`)}</span>
      <span class="player-score ${scoreClass}">${scoreStr}</span>
      ${p.laoGuiNing ? '<span class="lgn-chip" title="本局已触发老鬼宁，禁止胡牌">老鬼宁</span>' : ''}
    `;

    // 副露区（吃/碰/杠）
    const meldsEl = $(`melds-${rel}`);
    meldsEl.innerHTML = '';
    for (const m of p.exposedMelds) {
      const grp = document.createElement('div');
      grp.className = 'meld-group';
      m.tiles.forEach((t, idx) => {
        // 暗杠背面显示中间或前两张（本家可见最后一张明牌识别）
        const faceDown = m.type === 'concealed_kong' && (rel !== 0 ? idx < 3 : idx < 2);
        grp.appendChild(
          createTileElement(t, {
            size: 'xs',
            caishenTile: game.caishenTile,
            gangHuaTile: game.gangHuaTile,
            faceDown,
          })
        );
      });
      meldsEl.appendChild(grp);
    }

    // 杠花区
    const ghEl = $(`ganghua-${rel}`);
    ghEl.innerHTML = '';
    for (const t of p.gangHuaTiles) {
      ghEl.appendChild(
        createTileElement(t, {
          size: 'xs',
          caishenTile: game.caishenTile,
          gangHuaTile: game.gangHuaTile,
        })
      );
    }

    // 弃牌河
    const discEl = $(`discards-${rel}`);
    discEl.innerHTML = '';
    p.discards.forEach((t, idx) => {
      const isLatest =
        game.lastDiscard &&
        game.lastDiscard.seat === absSeat &&
        idx === p.discards.length - 1;
      discEl.appendChild(
        createTileElement(t, {
          size: 'sm',
          caishenTile: game.caishenTile,
          gangHuaTile: game.gangHuaTile,
          extraClasses: isLatest ? ['latest-discard'] : [],
        })
      );
    });

    // 对手手牌背面
    if (rel !== 0) {
      const handEl = $(`hand-${rel}`);
      handEl.innerHTML = '';
      for (let i = 0; i < p.handCount; i++) {
        const b = document.createElement('div');
        b.className = 'tile-back-sm';
        handEl.appendChild(b);
      }
    }
  }

  // 3. 渲染本家手牌、听牌提示与动作按钮
  renderSelfHand(game, mySeat);
  renderActionControls(game);

  // 4. 结算弹窗
  if (game.phase === 'ROUND_OVER' && game.roundSettlement) {
    renderSettlementModal(game);
    els.settlementModal.classList.remove('hidden');
  } else {
    els.settlementModal.classList.add('hidden');
  }
}

function renderSelfHand(game, mySeat) {
  const p = game.players[mySeat];
  const hand = p.hand || [];
  const actions = game.availableActions;
  const canDiscardNow = actions?.phase === 'TURN_ACTION' && actions.canDiscard;
  const tenpaiMap = game.discardTenpaiMap || {};

  if (state.selectedHandIndex !== null && state.selectedHandIndex >= hand.length) {
    state.selectedHandIndex = null;
  }

  // 将刚摸到的牌视觉上抽出一张放到最右并留出空隙（仅在轮到自己出牌时）
  const ordered = hand.map((tile, origIdx) => ({ tile, origIdx }));
  let separatedLast = false;
  if (canDiscardNow && game.lastDrawSeat === mySeat && game.lastDrawnTile) {
    const pos = ordered.findIndex((item) => item.tile === game.lastDrawnTile);
    if (pos !== -1) {
      const [drawnItem] = ordered.splice(pos, 1);
      ordered.push(drawnItem);
      separatedLast = true;
    }
  }

  els.selfHand.innerHTML = '';
  ordered.forEach((item, visualIdx) => {
    const isLastDrawn = separatedLast && visualIdx === ordered.length - 1;
    const isTenpaiDiscard = canDiscardNow && Boolean(tenpaiMap[item.tile]);
    const isSelected = state.selectedHandIndex === visualIdx;

    const tileEl = createTileElement(item.tile, {
      size: 'hand',
      caishenTile: game.caishenTile,
      gangHuaTile: game.gangHuaTile,
      extraClasses: [
        isLastDrawn ? 'drawn-gap' : '',
        isTenpaiDiscard ? 'tenpai-discard' : '',
        isSelected ? 'selected' : '',
      ],
    });

    tileEl.setAttribute('role', 'listitem');
    tileEl.addEventListener('click', () => {
      if (!canDiscardNow) return;
      if (state.selectedHandIndex === visualIdx) {
        attemptDiscard(item.tile, game, p);
      } else {
        state.selectedHandIndex = visualIdx;
        renderSelfHand(game, mySeat);
        renderTenpaiBar(game, item.tile);
      }
    });
    tileEl.addEventListener('dblclick', () => {
      if (!canDiscardNow) return;
      attemptDiscard(item.tile, game, p);
    });

    els.selfHand.appendChild(tileEl);
  });

  const selectedTile =
    state.selectedHandIndex !== null && ordered[state.selectedHandIndex]
      ? ordered[state.selectedHandIndex].tile
      : null;
  renderTenpaiBar(game, selectedTile);
}

function attemptDiscard(tile, game, selfPlayer) {
  const willTriggerCaishenLgn = tile === game.caishenTile && !selfPlayer.laoGuiNing;
  const willTriggerGangHuaLgn =
    selfPlayer.hand.includes(game.gangHuaTile) && !selfPlayer.laoGuiNing;

  const doDiscard = () => {
    state.selectedHandIndex = null;
    sendMsg({ type: 'action', action: { type: 'discard', tile } });
  };

  if (willTriggerCaishenLgn) {
    openConfirm(
      '确认打出财神？',
      `你即将打出本局财神【${getTileLabel(tile)}】。根据台州麻将规则，打出财神将立即成为「老鬼宁」，本局不允许胡牌！`,
      doDiscard
    );
    return;
  }

  if (willTriggerGangHuaLgn) {
    openConfirm(
      '手牌有杠花尚未补杠',
      `你手牌中还有杠花【${getTileLabel(game.gangHuaTile)}】。跳过杠花直接打牌将触发「老鬼宁」，本局不允许胡牌！建议先点击绿色「杠花」按钮补牌。`,
      doDiscard
    );
    return;
  }

  doDiscard();
}

function renderTenpaiBar(game, selectedTile) {
  const tenpaiMap = game.discardTenpaiMap;
  let waits = null;
  let prefix = '';

  if (selectedTile && tenpaiMap && tenpaiMap[selectedTile]) {
    waits = tenpaiMap[selectedTile];
    prefix = `打 ${getTileLabel(selectedTile)} 听：`;
  } else if (game.currentTenpaiWaits && game.currentTenpaiWaits.length > 0) {
    waits = game.currentTenpaiWaits;
    prefix = '已听牌：';
  }

  if (!waits || waits.length === 0) {
    els.tenpaiBar.classList.add('hidden');
    return;
  }

  els.tenpaiBar.classList.remove('hidden');
  els.tenpaiBar.innerHTML = `<span>${prefix}</span>`;
  const list = document.createElement('div');
  list.className = 'tenpai-tiles-list';
  for (const t of waits.slice(0, 12)) {
    list.appendChild(
      createTileElement(t, {
        size: 'xs',
        caishenTile: game.caishenTile,
        gangHuaTile: game.gangHuaTile,
      })
    );
  }
  if (waits.length > 12) {
    const more = document.createElement('span');
    more.textContent = `等${waits.length}张`;
    list.appendChild(more);
  }
  els.tenpaiBar.appendChild(list);
}

function renderActionControls(game) {
  const actions = game.availableActions;
  els.chowPicker.classList.add('hidden');
  els.chowPicker.innerHTML = '';

  if (!actions) {
    els.actionBar.classList.add('hidden');
    return;
  }

  const buttons = [];

  if (actions.phase === 'TURN_ACTION') {
    if (actions.canHu) {
      buttons.push({
        label: '胡',
        cls: 'act-btn-hu',
        title: actions.huPreview
          ? `${actions.huPreview.baseHu}胡 ${actions.huPreview.finalTai}台 (${actions.huPreview.totalScore}分)`
          : '自摸胡牌',
        onClick: () => sendMsg({ type: 'action', action: { type: 'hu' } }),
      });
    }
    if (actions.canGangHua) {
      buttons.push({
        label: `杠花(${getTileLabel(actions.gangHuaTile)})`,
        cls: 'act-btn-ganghua',
        onClick: () => sendMsg({ type: 'action', action: { type: 'gang_hua' } }),
      });
    }
    for (const tile of actions.concealedKongs || []) {
      buttons.push({
        label: `暗杠 ${getTileLabel(tile)}`,
        cls: 'act-btn-kong',
        onClick: () => sendMsg({ type: 'action', action: { type: 'concealed_kong', tile } }),
      });
    }
    for (const tile of actions.addKongs || []) {
      buttons.push({
        label: `补杠 ${getTileLabel(tile)}`,
        cls: 'act-btn-kong',
        onClick: () => sendMsg({ type: 'action', action: { type: 'add_kong', tile } }),
      });
    }
  } else if (actions.phase === 'CLAIM_WINDOW') {
    const isRob = actions.claimKind === 'rob_kong';
    if (actions.canHu) {
      buttons.push({
        label: isRob ? '抢杠胡' : '胡',
        cls: 'act-btn-hu',
        title: actions.huPreview
          ? `${actions.huPreview.baseHu}胡 ${actions.huPreview.finalTai}台 (${actions.huPreview.totalScore}分)`
          : '胡牌',
        onClick: () => sendMsg({ type: 'action', action: { type: 'hu' } }),
      });
    }
    if (actions.canKong) {
      buttons.push({
        label: '杠',
        cls: 'act-btn-kong',
        onClick: () => sendMsg({ type: 'action', action: { type: 'exposed_kong' } }),
      });
    }
    if (actions.canPong) {
      buttons.push({
        label: '碰',
        cls: 'act-btn-pong',
        onClick: () => sendMsg({ type: 'action', action: { type: 'pong' } }),
      });
    }
    if (actions.chowOptions && actions.chowOptions.length > 0) {
      buttons.push({
        label: '吃',
        cls: 'act-btn-chow',
        onClick: () => {
          if (actions.chowOptions.length === 1) {
            sendMsg({
              type: 'action',
              action: { type: 'chow', useFromHand: actions.chowOptions[0].useFromHand },
            });
          } else {
            showChowPicker(actions.chowOptions, game);
          }
        },
      });
    }
    buttons.push({
      label: '过',
      cls: 'act-btn-pass',
      onClick: () => sendMsg({ type: 'action', action: { type: 'pass' } }),
    });
  }

  if (buttons.length === 0) {
    els.actionBar.classList.add('hidden');
    return;
  }

  els.actionBar.innerHTML = '';
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `act-btn ${b.cls}`;
    btn.textContent = b.label;
    if (b.title) btn.title = b.title;
    btn.onclick = b.onClick;
    els.actionBar.appendChild(btn);
  }
  els.actionBar.classList.remove('hidden');
}

function showChowPicker(options, game) {
  els.chowPicker.innerHTML = '<span style="font-size:12px;color:var(--gold-bright)">选择吃法：</span>';
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chow-option-btn';
    for (const t of opt.tiles) {
      btn.appendChild(
        createTileElement(t, {
          size: 'xs',
          caishenTile: game.caishenTile,
          gangHuaTile: game.gangHuaTile,
        })
      );
    }
    btn.onclick = () => {
      sendMsg({ type: 'action', action: { type: 'chow', useFromHand: opt.useFromHand } });
    };
    els.chowPicker.appendChild(btn);
  }
  els.chowPicker.classList.remove('hidden');
}

function renderSettlementModal(game) {
  const st = game.roundSettlement;
  const room = state.room;
  const seatName = (s) => room.seats[s]?.name || `座位${s + 1}`;

  els.settleBadges.innerHTML = '';
  els.settleWinningHand.innerHTML = '';
  els.settleBreakdown.innerHTML = '';

  if (st.isDraw) {
    els.settleTitle.textContent = `第 ${st.roundNumber} 局 · 荒牌流局`;
    els.settleSubtitle.textContent = '剩余 16 张牌无人胡牌，本局不结算胡数，庄家继续连庄。';
    els.settleWinningHand.classList.add('hidden');
    els.settleBreakdown.classList.add('hidden');
  } else {
    const methodNames = {
      self_draw: '自摸胡牌',
      kong_flower: '杠上开花',
      discard_win: `${seatName(st.fromSeat)} 点炮`,
      rob_kong: `抢 ${seatName(st.fromSeat)} 补杠`,
    };
    const winBreakdown = st.playerBreakdowns.find((b) => b.seat === st.winnerSeat);
    els.settleTitle.textContent = `${seatName(st.winnerSeat)} 胡牌！`;
    els.settleSubtitle.textContent = `第 ${st.roundNumber} 局 · ${methodNames[st.winMethod] || ''} · 胡张 ${getTileLabel(st.winTile)}`;

    // 牌型标签
    const tags = [
      `<span class="tag tag-gold">${winBreakdown.baseHu}胡 × 2^${winBreakdown.finalTai}台 = ${winBreakdown.totalScore}分</span>`,
    ];
    if (winBreakdown.isLazi) tags.push('<span class="tag tag-red">4台腊子</span>');
    if (st.baoPaySeat !== null && st.baoPaySeat !== undefined) {
      tags.push(`<span class="tag tag-red">${escapeHtml(seatName(st.baoPaySeat))} 生章承包三家</span>`);
    }
    for (const pat of winBreakdown.patterns || []) {
      tags.push(`<span class="tag tag-jade">${escapeHtml(pat)}</span>`);
    }
    els.settleBadges.innerHTML = tags.join('');

    // 赢家手牌与副露展示
    els.settleWinningHand.classList.remove('hidden');
    const wp = game.players[st.winnerSeat];
    const handWrap = document.createElement('div');
    handWrap.className = 'settle-hand-tiles';
    for (const t of wp.hand || []) {
      handWrap.appendChild(
        createTileElement(t, {
          size: 'sm',
          caishenTile: st.caishenTile,
          gangHuaTile: st.gangHuaTile,
        })
      );
    }
    els.settleWinningHand.appendChild(handWrap);

    for (const m of wp.exposedMelds) {
      const grp = document.createElement('div');
      grp.className = 'meld-group';
      for (const t of m.tiles) {
        grp.appendChild(
          createTileElement(t, {
            size: 'xs',
            caishenTile: st.caishenTile,
            gangHuaTile: st.gangHuaTile,
          })
        );
      }
      els.settleWinningHand.appendChild(grp);
    }
    if (wp.gangHuaTiles.length > 0) {
      const gh = document.createElement('div');
      gh.className = 'ganghua-strip';
      for (const t of wp.gangHuaTiles) {
        gh.appendChild(
          createTileElement(t, {
            size: 'xs',
            caishenTile: st.caishenTile,
            gangHuaTile: st.gangHuaTile,
          })
        );
      }
      els.settleWinningHand.appendChild(gh);
    }

    // 胡数与台数明细
    els.settleBreakdown.classList.remove('hidden');
    const huItems = (winBreakdown.huBreakdown || [])
      .map((x) => `<span class="breakdown-chip">${escapeHtml(x.label)} +${x.hu}胡</span>`)
      .join('');
    const taiItems = (winBreakdown.taiBreakdown || [])
      .map((x) => `<span class="breakdown-chip">${escapeHtml(x.label)} +${x.tai}台</span>`)
      .join('') || '<span class="breakdown-chip">0 台（×1）</span>';

    els.settleBreakdown.innerHTML = `
      <div class="breakdown-card">
        <h4>赢家基础胡数明细（共 ${winBreakdown.baseHu} 胡）</h4>
        <div class="breakdown-list">${huItems}</div>
      </div>
      <div class="breakdown-card">
        <h4>赢家台数明细（实得 ${winBreakdown.finalTai} 台${winBreakdown.rawTai > 4 ? `，原始${winBreakdown.rawTai}台封顶` : ''}）</h4>
        <div class="breakdown-list">${taiItems}</div>
      </div>
    `;
  }

  // 四家全员结算表
  const rows = st.playerBreakdowns
    .map((b) => {
      const p = game.players[b.seat];
      const deltaCls = b.delta > 0 ? 'delta-pos' : b.delta < 0 ? 'delta-neg' : '';
      const deltaTxt = b.delta > 0 ? `+${b.delta}` : String(b.delta);
      const roleTags = [];
      if (b.isWinner) roleTags.push('<span class="tag tag-gold">胡</span>');
      if (b.seat === st.baoPaySeat) roleTags.push('<span class="tag tag-red">承包</span>');
      if (b.laoGuiNing) roleTags.push('<span class="tag tag-red">老鬼宁</span>');
      const cardDetail =
        b.totalScore > 0 ? `${b.baseHu}胡 × 2^${b.finalTai} = ${b.totalScore}` : '0';

      return `
        <tr>
          <td>${escapeHtml(seatName(b.seat))} (${p.seatWindName}) ${roleTags.join(' ')}</td>
          <td>${cardDetail}</td>
          <td class="${deltaCls}">${deltaTxt}</td>
          <td>${st.scoresAfter[b.seat]}</td>
        </tr>
      `;
    })
    .join('');

  els.settlePlayersTable.innerHTML = `
    <table class="settle-table">
      <thead>
        <tr>
          <th>玩家</th>
          <th>牌面胡数/台数</th>
          <th>本局盈亏</th>
          <th>累计总分</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  const streakStr = st.nextDealerStreak > 0 ? `（连庄 ${st.nextDealerStreak}）` : '（下庄轮转）';
  els.settleNextDealer.textContent = `下局庄家：${seatName(st.nextDealerSeat)}${streakStr}`;

  const iAmReady = room.nextRoundReadyIds.includes(room.myPlayerId);
  els.btnNextRound.disabled = iAmReady;
  els.btnNextRound.textContent = iAmReady ? '已准备，等待其他玩家...' : '下一局';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==================== 事件绑定 ====================
function initEvents() {
  // 恢复上次昵称 & 解析邀请链接 ?room=XXXXXX
  const savedName = localStorage.getItem(STORAGE_NICKNAME);
  if (savedName) els.nicknameInput.value = savedName;

  const urlParams = new URLSearchParams(window.location.search);
  const invitedRoom = urlParams.get('room');
  if (invitedRoom) {
    els.roomCodeInput.value = invitedRoom.toUpperCase();
  }

  els.btnQuickStart.addEventListener('click', () => {
    sendMsg({
      type: 'create_room',
      playerId: state.playerId,
      nickname: getNickname(),
      quickStart: true,
    });
  });

  els.btnCreateRoom.addEventListener('click', () => {
    sendMsg({
      type: 'create_room',
      playerId: state.playerId,
      nickname: getNickname(),
      quickStart: false,
    });
  });

  els.btnJoinRoom.addEventListener('click', () => {
    const code = els.roomCodeInput.value.trim().toUpperCase();
    if (!code) {
      showToast('请输入6位房间号');
      return;
    }
    sendMsg({
      type: 'join_room',
      roomCode: code,
      playerId: state.playerId,
      nickname: getNickname(),
    });
  });

  els.roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') els.btnJoinRoom.click();
  });

  els.btnCopyInvite.addEventListener('click', () => {
    if (state.room) copyInviteLink(state.room.code);
  });

  els.btnCopyInviteInGame.addEventListener('click', () => {
    if (state.room) copyInviteLink(state.room.code);
  });

  els.btnWaitLeave.addEventListener('click', () => {
    sendMsg({ type: 'leave_room' });
  });

  els.btnLeaveTable.addEventListener('click', () => {
    openConfirm('退出当前房间', '确定要离开当前牌桌返回大厅吗？', () => {
      sendMsg({ type: 'leave_room' });
    });
  });

  els.btnToggleReady.addEventListener('click', () => {
    sendMsg({ type: 'toggle_ready' });
  });

  els.btnStartMatch.addEventListener('click', () => {
    sendMsg({ type: 'start_game' });
  });

  els.btnNextRound.addEventListener('click', () => {
    sendMsg({ type: 'next_round' });
  });

  els.btnToggleSound.addEventListener('click', () => {
    const on = sound.toggle();
    els.btnToggleSound.textContent = on ? '音效开' : '音效关';
  });

  const openRules = () => els.rulesDrawer.classList.remove('hidden');
  const closeRules = () => els.rulesDrawer.classList.add('hidden');
  els.btnLobbyRules.addEventListener('click', openRules);
  els.btnTableRules.addEventListener('click', openRules);
  els.btnCloseRules.addEventListener('click', closeRules);
  els.rulesDrawer.addEventListener('click', (e) => {
    if (e.target === els.rulesDrawer) closeRules();
  });

  els.btnConfirmCancel.addEventListener('click', closeConfirm);
  els.btnConfirmOk.addEventListener('click', () => {
    const cb = state.pendingConfirmCallback;
    closeConfirm();
    if (cb) cb();
  });
}

initEvents();
connectWebSocket();
render();
