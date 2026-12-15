import test from 'node:test';
import assert from 'node:assert/strict';

import { MAHJONG_CONFIG } from '../src/engine/config.js';
import { createFullDeck, getGangHuaTile, getChowOptions } from '../src/engine/tiles.js';
import { analyzeWin, settleRound, getTenpaiWaits } from '../src/engine/scoring.js';
import { TaizhouGame } from '../src/engine/game.js';

test('基础设定：136张牌，庄家17张，闲家16张，下张翻财神，杠花切换正确', () => {
  const deck = createFullDeck();
  assert.equal(deck.length, 136);
  assert.equal(MAHJONG_CONFIG.TOTAL_TILES, 136);

  const game = new TaizhouGame();
  game.startRound({ forcedDealer: 1 });
  assert.equal(game.dealerSeat, 1);
  assert.equal(game.players[1].hand.length, 17);
  assert.equal(game.players[0].hand.length, 16);
  assert.equal(game.players[2].hand.length, 16);
  assert.equal(game.players[3].hand.length, 16);
  // 136 - (17 + 16*3) - 1(财神) = 70
  assert.equal(game.wall.length, 70);
  assert.ok(game.caishenTile);

  // 白板非财神 -> 白板是杠花；白板是财神 -> 红中是杠花
  assert.equal(getGangHuaTile('5w'), 'B');
  assert.equal(getGangHuaTile('B'), 'Z');
});

test('平胡判定：全顺子 + 非中发门风对子 + 两面听 = 平胡(+1台)，坎档/靠壁/将牌/门风对不算平胡', () => {
  // 5副顺子 + 5t对子，最后摸 4w（两面听 2w-3w 听 1w/4w），无财神(+1台) + 平胡(+1台) = 2台
  // 胡数：底胡20 + 自摸2 = 22，总分 22 * 4 = 88
  const pingHu = analyzeWin({
    concealedTiles: [
      '2w', '3w', '4w',
      '4w', '5w', '6w',
      '2t', '3t', '4t',
      '5s', '6s', '7s',
      '6s', '7s', '8s',
      '5t', '5t',
    ],
    exposedMelds: [],
    winTile: '4w',
    caishenTile: '9s',
    gangHuaTile: 'B',
    seatWind: 'E',
    gangHuaCount: 0,
    isSelfDraw: true,
  });
  assert.equal(pingHu.canWin, true);
  assert.ok(pingHu.patterns.includes('平胡'));
  assert.equal(pingHu.baseHu, 22);
  assert.equal(pingHu.finalTai, 2); // 平胡1 + 无财神1
  assert.equal(pingHu.totalScore, 88);

  // 靠壁：1w-2w 听 3w，不算平胡，自摸加4胡（底胡20 + 4 = 24），无财神1台 -> 48
  const kaobi = analyzeWin({
    concealedTiles: [
      '1w', '2w', '3w',
      '4w', '5w', '6w',
      '2t', '3t', '4t',
      '5s', '6s', '7s',
      '6s', '7s', '8s',
      '5t', '5t',
    ],
    exposedMelds: [],
    winTile: '3w',
    caishenTile: '9s',
    gangHuaTile: 'B',
    seatWind: 'E',
    gangHuaCount: 0,
    isSelfDraw: true,
  });
  assert.equal(kaobi.canWin, true);
  assert.ok(!kaobi.patterns.includes('平胡'));
  assert.equal(kaobi.baseHu, 24);
  assert.equal(kaobi.finalTai, 1);
  assert.equal(kaobi.totalScore, 48);

  // 坎档：4w-6w 听 5w，放冲加2胡（底胡20 + 2 = 22），不算平胡
  const kandang = analyzeWin({
    concealedTiles: [
      '1w', '2w', '3w',
      '4w', '5w', '6w',
      '2t', '3t', '4t',
      '5s', '6s', '7s',
      '6s', '7s', '8s',
      '5t', '5t',
    ],
    exposedMelds: [],
    winTile: '5w',
    caishenTile: '9s',
    gangHuaTile: 'B',
    seatWind: 'E',
    gangHuaCount: 0,
    isSelfDraw: false,
  });
  assert.equal(kandang.canWin, true);
  assert.ok(!kandang.patterns.includes('平胡'));
  assert.equal(kandang.baseHu, 22);
  assert.equal(kandang.finalTai, 1); // 仅无财神1台

  // 门风做对子（东风），不算平胡，但有将牌+2胡
  const seatWindPair = analyzeWin({
    concealedTiles: [
      '2w', '3w', '4w',
      '4w', '5w', '6w',
      '2t', '3t', '4t',
      '5s', '6s', '7s',
      '6s', '7s', '8s',
      'E', 'E',
    ],
    exposedMelds: [],
    winTile: '4w',
    caishenTile: '9s',
    gangHuaTile: 'B',
    seatWind: 'E',
    gangHuaCount: 0,
    isSelfDraw: true,
  });
  assert.equal(seatWindPair.canWin, true);
  assert.ok(!seatWindPair.patterns.includes('平胡'));
  assert.equal(seatWindPair.baseHu, 24); // 底20 + 门风对2 + 自摸2
});

test('清一色(3台)、混一色(2台)、碰碰胡(2台)、财神台数与4台腊子封顶', () => {
  // 清一色 + 1财神(0台) + 杠花1个(+1台,+4胡) = 4台封顶
  const pureSuit = analyzeWin({
    concealedTiles: [
      '1w', '2w', '3w',
      '4w', '5w', '6w',
      '7w', '8w', '9w',
      '2w', '3w', '4w',
      '5w', '5w', '9s', // 9s 是财神，替代 5w 构成暗刻
      '8w', '8w',
    ],
    exposedMelds: [],
    winTile: '8w',
    caishenTile: '9s',
    gangHuaTile: 'B',
    seatWind: 'E',
    gangHuaCount: 1,
    isSelfDraw: true,
  });
  assert.equal(pureSuit.canWin, true);
  assert.ok(pureSuit.patterns.includes('清一色'));
  assert.equal(pureSuit.finalTai, 4); // 清一色3 + 杠花1 = 4台腊子
  assert.equal(pureSuit.isLazi, true);

  // 混一色(2台) + 碰碰胡(2台) + 红中暗刻(1台) + 无财神(1台) => 原始6台，封顶4台腊子
  const mixedPong = analyzeWin({
    concealedTiles: [
      '1t', '1t', '1t',
      '5t', '5t', '5t',
      'Z', 'Z', 'Z',
      '9t', '9t',
    ],
    exposedMelds: [
      { type: 'pong', tiles: ['2t', '2t', '2t'], fromSeat: 1 },
      { type: 'concealed_kong', tiles: ['E', 'E', 'E', 'E'] },
    ],
    winTile: '9t',
    caishenTile: '3s',
    gangHuaTile: 'B',
    seatWind: 'E',
    gangHuaCount: 0,
    isSelfDraw: true,
  });
  assert.equal(mixedPong.canWin, true);
  assert.ok(mixedPong.patterns.includes('混一色'));
  assert.ok(mixedPong.patterns.includes('碰碰胡'));
  assert.equal(mixedPong.finalTai, 4);
  assert.ok(mixedPong.rawTai >= 6);
  // 胡数：底20 + 碰2t(2) + 暗杠E(32) + 暗刻1t(8) + 暗刻5t(4) + 暗刻Z(8) + 单钓将自摸(4) = 78
  assert.equal(mixedPong.baseHu, 78);
  assert.equal(mixedPong.totalScore, 78 * 16);

  // 三财神直接 4 台腊子
  const threeCaishen = analyzeWin({
    concealedTiles: [
      '2w', '3w', '4w',
      '5t', '6t', '7t',
      '2s', '3s', '4s',
      '6s', '7s', '8s',
      '9s', '9s', '9s', // 3个财神
      '5w', '5w',
    ],
    exposedMelds: [],
    winTile: '5w',
    caishenTile: '9s',
    gangHuaTile: 'B',
    seatWind: 'S',
    gangHuaCount: 0,
    isSelfDraw: true,
  });
  assert.equal(threeCaishen.canWin, true);
  assert.ok(threeCaishen.patterns.includes('三财神'));
  assert.equal(threeCaishen.finalTai, 4);
});

test('财神不能被吃、碰、杠；打财神或杠花不杠触发老鬼宁且不能胡牌', () => {
  // 财神不能参与吃牌组合
  const chows = getChowOptions(['2w', '3w', '5w'], '4w', '3w');
  // 2w+3w 包含财神 3w，必须被排除；3w+5w 也包含财神 3w，排除
  assert.equal(chows.length, 0);

  // 构造一局：庄家(0)起手有杠花(B)和财神(9s)
  const filler = [];
  for (let i = 0; i < 80; i++) filler.push('2t');
  const dealerHand = [
    '1w', '2w', '3w', '4w', '5w', '6w', '7w', '8w', '9w',
    '1s', '2s', '3s', '5s', '5s', '9s', 'B', '4t',
  ];
  const p1Hand = Array(16).fill('6t');
  const p2Hand = Array(16).fill('7t');
  const p3Hand = Array(16).fill('8t');
  // deck 顺序：dealer(17), p1(16), p2(16), p3(16), caishen(1='9s'), rest
  const deck = [...dealerHand, ...p1Hand, ...p2Hand, ...p3Hand, '9s', ...filler];

  const game = new TaizhouGame();
  game.startRound({ forcedDealer: 0, customDeck: deck });
  assert.equal(game.caishenTile, '9s');
  assert.equal(game.gangHuaTile, 'B');

  // 庄家此时手上有杠花 B，但选择不杠直接打 4t -> 触发老鬼宁（杠花不杠）
  const actions = game.getAvailableActions(0);
  assert.equal(actions.canGangHua, true);
  const res = game.performAction(0, { type: 'discard', tile: '4t' });
  assert.equal(res.ok, true);
  assert.equal(game.players[0].laoGuiNing, true);
  assert.equal(game.players[0].laoGuiNingReason, '杠花不杠');

  // 验证打出财神不能被其他玩家碰/杠/胡，且出牌者变老鬼宁
  const deck2 = [
    ...['1w', '2w', '3w', '4w', '5w', '6w', '7w', '8w', '9w', '1s', '2s', '3s', '5s', '5s', '9s', '4t', '5t'],
    ...['9s', '9s', '9s', '1t', '2t', '3t', '4t', '5t', '6t', '7t', '8t', '9t', 'E', 'E', 'S', 'S'],
    ...Array(16).fill('7t'),
    ...Array(16).fill('8t'),
    '9s',
    ...filler,
  ];
  const game2 = new TaizhouGame();
  game2.startRound({ forcedDealer: 0, customDeck: deck2 });
  const r2 = game2.performAction(0, { type: 'discard', tile: '9s' });
  assert.equal(r2.ok, true);
  assert.equal(game2.players[0].laoGuiNing, true);
  assert.equal(game2.players[0].laoGuiNingReason, '打出财神');
  // 尽管 p1 手上有3张 9s，也不能碰/杠财神，直接轮到 p1 摸牌
  assert.equal(game2.phase, 'TURN_ACTION');
  assert.equal(game2.currentTurn, 1);
});

test('杠花补牌 + 杠上开花(+1台)', () => {
  // 庄家起手16张听 5s + 1张杠花 B；牌尾最后一张是 5s
  const dealerHand = [
    '1w', '2w', '3w',
    '4w', '5w', '6w',
    '2t', '3t', '4t',
    '6s', '7s', '8s',
    '2s', '3s', '4s',
    '5s', 'B',
  ];
  const restWall = Array(69).fill('7t');
  restWall[restWall.length - 1] = '5s'; // 牌尾补牌正好是 5s
  const deck = [
    ...dealerHand,
    ...Array(16).fill('1t'),
    ...Array(16).fill('8t'),
    ...Array(16).fill('9t'),
    '9s', // caishen
    ...restWall,
  ];

  const game = new TaizhouGame();
  game.startRound({ forcedDealer: 0, customDeck: deck });
  assert.equal(game.getAvailableActions(0).canGangHua, true);

  const gRes = game.performAction(0, { type: 'gang_hua' });
  assert.equal(gRes.ok, true);
  assert.equal(game.players[0].gangHuaTiles.length, 1);

  const afterGang = game.getAvailableActions(0);
  assert.equal(afterGang.canHu, true);
  assert.ok(afterGang.huPreview.patterns.includes('杠上开花'));

  const winRes = game.performAction(0, { type: 'hu' });
  assert.equal(winRes.ok, true);
  assert.equal(game.phase, 'ROUND_OVER');
  assert.equal(game.roundSettlement.winMethod, 'kong_flower');
  // 庄家胡牌 -> 连庄
  assert.equal(game.dealerSeat, 0);
  assert.equal(game.dealerStreak, 1);
});

test('抢杠胡（拉杠 +1台）与闲家胡牌下庄', () => {
  const game = new TaizhouGame();
  game.startRound({ forcedDealer: 0 });
  game.caishenTile = '9s';
  game.gangHuaTile = 'B';

  // 庄家(0)已有碰 5w，手上摸到第4张 5w
  game.players[0].exposedMelds = [{ type: 'pong', tiles: ['5w', '5w', '5w'], fromSeat: 2 }];
  game.players[0].hand = [
    '1w', '2w', '3w', '4t', '5t', '6t', '1s', '2s', '3s', '7s', '8s', '9s', '5w', 'E',
  ];
  // 闲家(1)正听 5w
  game.players[1].exposedMelds = [];
  game.players[1].hand = [
    '1w', '2w', '3w',
    '4w', '6w', // 坎档听 5w
    '2t', '3t', '4t',
    '5s', '6s', '7s',
    '6s', '7s', '8s',
    '4t', '4t',
  ];
  game.currentTurn = 0;
  game.phase = 'TURN_ACTION';

  const actRes = game.performAction(0, { type: 'add_kong', tile: '5w' });
  assert.equal(actRes.ok, true);
  assert.equal(game.phase, 'CLAIM_WINDOW');
  assert.equal(game.pendingClaim.kind, 'rob_kong');

  const p1Actions = game.getAvailableActions(1);
  assert.equal(p1Actions.canHu, true);
  assert.ok(p1Actions.huPreview.patterns.includes('抢杠'));

  const robRes = game.performAction(1, { type: 'hu' });
  assert.equal(robRes.ok, true);
  assert.equal(game.phase, 'ROUND_OVER');
  assert.equal(game.roundSettlement.winMethod, 'rob_kong');
  assert.equal(game.roundSettlement.winnerSeat, 1);
  // 闲家胡牌 -> 庄家下家(1)做庄，连庄归零
  assert.equal(game.dealerSeat, 1);
  assert.equal(game.dealerStreak, 0);
});

test('承包规则：流局前9张打出生章放冲，放冲者包赔三家；熟章不承包', () => {
  const game = new TaizhouGame();
  game.startRound({ forcedDealer: 0 });
  game.caishenTile = '9s';
  game.gangHuaTile = 'B';
  // 让剩余牌正好为 25 张（流局线16张 + 9张 = 25，处于流局前9张承包区！）
  game.wall = Array(25).fill('1t');
  assert.equal(game.isInBaoZone(), true);

  // 庄家0打出一张场上从未见过的生章 5w，闲家1胡牌
  game.players[0].hand = [
    '1w', '2w', '3w', '4t', '5t', '6t', '1s', '2s', '3s', '7s', '8s', 'E', 'E', 'S', 'S', 'W', '5w',
  ];
  game.players[1].hand = [
    '1w', '2w', '3w',
    '4w', '6w',
    '2t', '3t', '4t',
    '5s', '6s', '7s',
    '6s', '7s', '8s',
    '4t', '4t',
  ];
  game.currentTurn = 0;
  game.phase = 'TURN_ACTION';

  game.performAction(0, { type: 'discard', tile: '5w' });
  assert.equal(game.phase, 'CLAIM_WINDOW');
  const winRes = game.performAction(1, { type: 'hu' });
  assert.equal(winRes.ok, true);

  const st = game.roundSettlement;
  assert.equal(st.baoPaySeat, 0);
  const winScore = st.playerBreakdowns.find((p) => p.seat === 1).totalScore;
  assert.equal(st.deltas[1], winScore * 3);
  assert.equal(st.deltas[0], -winScore * 3);
  assert.equal(st.deltas[2], 0);
  assert.equal(st.deltas[3], 0);
});

test('流局判定（剩16张牌）与全员互结零和验证', () => {
  const game = new TaizhouGame();
  game.startRound({ forcedDealer: 2 });
  game.caishenTile = '9s';
  game.gangHuaTile = 'B';
  // 剩16张牌，打出一张无人要的牌，下一家尝试摸牌即触发流局
  game.wall = Array(16).fill('1t');
  game.players[2].hand = [
    '1w', '2w', '3w', '4t', '5t', '6t', '1s', '2s', '3s', '7s', '8s', 'E', 'E', 'S', 'S', 'W', 'N',
  ];
  game.players[0].hand = Array(16).fill('2t');
  game.players[1].hand = Array(16).fill('3t');
  game.players[3].hand = Array(16).fill('4t');
  game.currentTurn = 2;
  game.phase = 'TURN_ACTION';

  game.performAction(2, { type: 'discard', tile: 'N' });
  assert.equal(game.phase, 'ROUND_OVER');
  assert.equal(game.roundSettlement.isDraw, true);
  assert.deepEqual(game.roundSettlement.deltas, [0, 0, 0, 0]);
  // 流局连庄
  assert.equal(game.dealerSeat, 2);
  assert.equal(game.dealerStreak, 1);

  // 验证标准全员结算零和性（含未胡三家互结与老鬼宁参与未胡结算）
  const winResult = { totalScore: 100, baseHu: 25, finalTai: 2, patterns: ['平胡', '无财神'] };
  const s = settleRound({
    winnerSeat: 0,
    winResult,
    caishenTile: '9s',
    gangHuaTile: 'B',
    players: [
      { seat: 0, hand: [], exposedMelds: [], gangHuaCount: 0, seatWind: 'E', laoGuiNing: false },
      { seat: 1, hand: ['Z', 'Z', 'Z'], exposedMelds: [], gangHuaCount: 1, seatWind: 'S', laoGuiNing: true }, // 老鬼宁：杠花4胡+1台 + 红中暗刻8胡+1台 = 12*4 = 48
      { seat: 2, hand: ['F', 'F'], exposedMelds: [], gangHuaCount: 0, seatWind: 'W', laoGuiNing: false }, // 发财对子 2胡 * 1 = 2
      { seat: 3, hand: [], exposedMelds: [], gangHuaCount: 0, seatWind: 'N', laoGuiNing: false }, // 0
    ],
  });
  // 零和
  const sum = s.deltas.reduce((a, b) => a + b, 0);
  assert.equal(sum, 0);
  assert.equal(s.deltas[0], 300);
  // 座位1向0付100，从2收(48-2)=46，从3收48 => -100 + 46 + 48 = -6
  assert.equal(s.deltas[1], -6);
  // 座位2向0付100，向1付46，从3收2 => -144
  assert.equal(s.deltas[2], -144);
  // 座位3向0付100，向1付48，向2付2 => -150
  assert.equal(s.deltas[3], -150);
});

test('听牌提示正确返回听牌张', () => {
  const waits = getTenpaiWaits(
    [
      '1w', '2w', '3w',
      '4w', '5w', '6w',
      '2t', '3t', '4t',
      '5s', '6s', '7s',
      '2s', '3s', // 两面听 1s, 4s
      '5t', '5t',
    ],
    [],
    '9s',
    'B',
    'E'
  );
  assert.ok(waits.includes('1s'));
  assert.ok(waits.includes('4s'));
  assert.ok(waits.includes('9s')); // 财神也能自摸胡
});
