import { MAHJONG_CONFIG } from './config.js';
import {
  ALL_TILE_TYPES,
  TILE_INDEX,
  SUITS,
  getSuit,
  getRank,
  getTileName,
  isNumberTile,
  isHonorTile,
  isTerminalOrHonor,
} from './tiles.js';

const NUM_TYPES = ALL_TILE_TYPES.length; // 34

/**
 * 判断听牌方式（坎档 / 靠壁 / 将牌 / 其他）
 * @param {'pair'|'triplet'|'chow'} groupType
 * @param {string[]} groupTiles - 顺子时已按点数升序排列的3张牌
 * @param {string} targetTile - 胡牌的那张具体牌（若胡财神，则指财神在组中扮演的牌）
 */
export function classifyWaitType(groupType, groupTiles, targetTile) {
  if (groupType === 'pair') return 'pair'; // 单钓将
  if (groupType === 'triplet') return 'dual_pong'; // 双碰/碰听 -> 其他

  // 顺子：groupTiles = [r, r+1, r+2]
  const r0 = getRank(groupTiles[0]);
  const rWin = getRank(targetTile);
  if (rWin === r0 + 1) return 'kandang'; // 坎档（嵌张）
  if (r0 === 1 && rWin === 3) return 'kaobi'; // 1-2 听 3（靠壁）
  if (r0 === 7 && rWin === 7) return 'kaobi'; // 8-9 听 7（靠壁）
  return 'two_sided'; // 两面听 -> 其他
}

/**
 * 枚举手牌（含胡牌张，不含杠花）在指定财神下的所有合法拆解方案
 * 返回数组：[{ pairTile, pairWilds, concealedMelds: [{ type, tiles, wildPositions }] }]
 */
export function decomposeWinningHand(
  concealedTiles,
  neededMelds,
  caishenTile,
  gangHuaTile,
  seatWind
) {
  if (concealedTiles.length !== neededMelds * 3 + 2) return [];

  const counts = new Int8Array(NUM_TYPES);
  let wildCount = 0;

  for (const t of concealedTiles) {
    if (t === caishenTile) {
      wildCount++;
    } else if (t === gangHuaTile) {
      // 未杠出的杠花不可参与胡牌拆解
      return [];
    } else {
      const idx = TILE_INDEX[t];
      if (idx === undefined) return [];
      counts[idx]++;
    }
  }

  // 收集场上/手牌中出现的花色，用于给全财神对子/全财神面子生成代表性候选牌
  const presentSuits = new Set();
  for (let i = 0; i < NUM_TYPES; i++) {
    if (counts[i] > 0 && isNumberTile(ALL_TILE_TYPES[i])) {
      presentSuits.add(getSuit(ALL_TILE_TYPES[i]));
    }
  }
  const fallbackSuit = presentSuits.size === 1 ? [...presentSuits][0] : 'w';

  const results = [];
  const seenKeys = new Set();

  // 生成“全财神组成一个面子”的代表性候选方案（仅在剩3张财神且无实牌时触发）
  function getPureWildMeldCandidates() {
    const cands = [];
    // 1. 顺子（兼容平胡 & 清一色）
    for (const s of presentSuits.size > 0 ? presentSuits : [fallbackSuit]) {
      cands.push({
        type: 'chow',
        tiles: [`2${s}`, `3${s}`, `4${s}`],
        wildPositions: [0, 1, 2],
      });
    }
    // 2. 幺九刻子（兼容清一色 & 碰碰胡 & 高胡数）
    for (const s of presentSuits.size > 0 ? presentSuits : [fallbackSuit]) {
      cands.push({
        type: 'triplet',
        tiles: [`1${s}`, `1${s}`, `1${s}`],
        wildPositions: [0, 1, 2],
      });
    }
    // 3. 番台字牌刻子（红中/发财/门风，剔除杠花）
    for (const h of ['Z', 'F', seatWind]) {
      if (h && h !== gangHuaTile) {
        cands.push({
          type: 'triplet',
          tiles: [h, h, h],
          wildPositions: [0, 1, 2],
        });
      }
    }
    return cands;
  }

  function recordSolution(pairTile, pairWilds, melds) {
    // 规范化 key 去重，避免等价拆解重复计算
    const meldKeys = melds
      .map((m) => `${m.type}:${m.tiles.join(',')}:${m.wildPositions.join('')}`)
      .sort()
      .join('|');
    const key = `${pairTile}:${pairWilds}#${meldKeys}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push({
      pairTile,
      pairWilds,
      concealedMelds: melds.map((m) => ({
        type: m.type,
        tiles: [...m.tiles],
        wildPositions: [...m.wildPositions],
      })),
    });
  }

  function searchMelds(remWilds, meldsLeft, pairTile, pairWilds, accMelds) {
    if (meldsLeft === 0) {
      if (remWilds === 0) {
        recordSolution(pairTile, pairWilds, accMelds);
      }
      return;
    }

    // 找到第一个数量 > 0 的实牌
    let firstIdx = -1;
    for (let i = 0; i < NUM_TYPES; i++) {
      if (counts[i] > 0) {
        firstIdx = i;
        break;
      }
    }

    // 全部实牌已用完，仅剩财神
    if (firstIdx === -1) {
      if (remWilds === meldsLeft * 3) {
        // 最多3张财神，故 meldsLeft === 1
        for (const cand of getPureWildMeldCandidates()) {
          accMelds.push(cand);
          searchMelds(remWilds - 3, meldsLeft - 1, pairTile, pairWilds, accMelds);
          accMelds.pop();
        }
      }
      return;
    }

    const tile = ALL_TILE_TYPES[firstIdx];

    // 方案 A：以 firstIdx 组成刻子 AAA
    const have = counts[firstIdx];
    const takeReal = Math.min(3, have);
    const needWild = 3 - takeReal;
    if (needWild <= remWilds) {
      counts[firstIdx] -= takeReal;
      const wildPositions = [];
      for (let p = takeReal; p < 3; p++) wildPositions.push(p);
      accMelds.push({
        type: 'triplet',
        tiles: [tile, tile, tile],
        wildPositions,
      });
      searchMelds(remWilds - needWild, meldsLeft - 1, pairTile, pairWilds, accMelds);
      accMelds.pop();
      counts[firstIdx] += takeReal;
    }

    // 方案 B：若为数牌，尝试以包含 firstIdx 的顺子 ABC 拆解
    if (isNumberTile(tile)) {
      const suit = getSuit(tile);
      const rank = getRank(tile);
      // 起始点可为 rank, rank-1(需rank-1用财神), rank-2(需rank-2和rank-1用财神)
      const startCandidates = [rank, rank - 1, rank - 2];
      for (const startRank of startCandidates) {
        if (startRank < 1 || startRank > 7) continue;
        // 仅当 startRank < rank 且其间实牌均为 0（因为 firstIdx 是最小非零实牌，必然为 0）时才允许
        const t0 = `${startRank}${suit}`;
        const t1 = `${startRank + 1}${suit}`;
        const t2 = `${startRank + 2}${suit}`;
        const idxs = [TILE_INDEX[t0], TILE_INDEX[t1], TILE_INDEX[t2]];

        const usedReal = [];
        const wildPositions = [];
        let wildsNeeded = 0;

        for (let pos = 0; pos < 3; pos++) {
          const idx = idxs[pos];
          if (counts[idx] > 0) {
            usedReal.push(idx);
          } else {
            wildPositions.push(pos);
            wildsNeeded++;
          }
        }

        if (wildsNeeded <= remWilds) {
          for (const idx of usedReal) counts[idx]--;
          accMelds.push({
            type: 'chow',
            tiles: [t0, t1, t2],
            wildPositions,
          });
          searchMelds(remWilds - wildsNeeded, meldsLeft - 1, pairTile, pairWilds, accMelds);
          accMelds.pop();
          for (const idx of usedReal) counts[idx]++;
        }
      }
    }
  }

  // 枚举将牌（对子 DD）
  // 1. 使用至少1张实牌作为将牌
  for (let i = 0; i < NUM_TYPES; i++) {
    if (counts[i] === 0) continue;
    const tile = ALL_TILE_TYPES[i];
    if (counts[i] >= 2) {
      counts[i] -= 2;
      searchMelds(wildCount, neededMelds, tile, 0, []);
      counts[i] += 2;
    }
    if (wildCount >= 1) {
      counts[i] -= 1;
      searchMelds(wildCount - 1, neededMelds, tile, 1, []);
      counts[i] += 1;
    }
  }

  // 2. 使用2张财神直接做将牌
  if (wildCount >= 2) {
    const wildPairCandidates = new Set();
    for (const s of presentSuits.size > 0 ? presentSuits : [fallbackSuit]) {
      wildPairCandidates.add(`5${s}`); // 普通数牌对子（兼容平胡 & 清一色）
    }
    for (const h of ['Z', 'F', seatWind]) {
      if (h && h !== gangHuaTile) wildPairCandidates.add(h); // 番胡字牌对子 (+2胡)
    }
    for (const candPair of wildPairCandidates) {
      searchMelds(wildCount - 2, neededMelds, candPair, 2, []);
    }
  }

  return results;
}

/**
 * 判断一个完整胡牌拆解（含已副露 + 手牌拆解 + 胡牌归属）的精确胡数与台数
 */
function evaluateWinAssignment(decomp, winGroupRef, context) {
  const {
    exposedMelds,
    gangHuaCount,
    caishenCount,
    seatWind,
    isSelfDraw,
    isKongFlowerWin,
    isRobKong,
  } = context;

  const huBreakdown = [];
  const taiBreakdown = [];

  // 1. 底胡 20
  let baseHu = MAHJONG_CONFIG.WIN_BASE_HU;
  huBreakdown.push({ label: '胡牌底胡', hu: MAHJONG_CONFIG.WIN_BASE_HU });

  // 2. 杠花（每个 4 胡 + 1 台）
  if (gangHuaCount > 0) {
    const ghHu = gangHuaCount * MAHJONG_CONFIG.GANG_HUA_HU;
    const ghTai = gangHuaCount * MAHJONG_CONFIG.GANG_HUA_TAI;
    baseHu += ghHu;
    huBreakdown.push({ label: `杠花 ×${gangHuaCount}`, hu: ghHu });
    taiBreakdown.push({ label: `杠花 ×${gangHuaCount}`, tai: ghTai });
  }

  // 3. 将牌对子：中、发、门风 算 2 胡
  const pairTile = decomp.pairTile;
  const isBonusHonorPair = pairTile === 'Z' || pairTile === 'F' || pairTile === seatWind;
  if (isBonusHonorPair) {
    baseHu += MAHJONG_CONFIG.HONOR_PAIR_HU;
    huBreakdown.push({
      label: `将牌(${getTileName(pairTile)})`,
      hu: MAHJONG_CONFIG.HONOR_PAIR_HU,
    });
  }

  // 4. 汇总所有 5 组面子（副露 + 暗面子）计算刻/杠胡数及中/发/门风台数
  let allChows = true;
  let allTripletsOrKongs = true;
  const suitsPresent = new Set();
  let hasHonors = false;

  const trackTileSuit = (tile) => {
    if (isHonorTile(tile)) {
      hasHonors = true;
    } else {
      suitsPresent.add(getSuit(tile));
    }
  };

  trackTileSuit(pairTile);

  // 4a. 已副露的面子
  for (const meld of exposedMelds) {
    for (const t of meld.tiles) trackTileSuit(t);

    if (meld.type === 'chow') {
      allTripletsOrKongs = false;
      continue;
    }

    allChows = false;
    const tile = meld.tiles[0];
    const table = isTerminalOrHonor(tile)
      ? MAHJONG_CONFIG.HU_VALUES.TERMINAL_OR_HONOR
      : MAHJONG_CONFIG.HU_VALUES.SIMPLE;

    let hu = 0;
    let kindLabel = '';
    if (meld.type === 'pong') {
      hu = table.PONG;
      kindLabel = '碰';
    } else if (meld.type === 'exposed_kong') {
      hu = table.EXPOSED_KONG;
      kindLabel = '明杠';
    } else if (meld.type === 'concealed_kong') {
      hu = table.CONCEALED_KONG;
      kindLabel = '暗杠';
    }

    baseHu += hu;
    huBreakdown.push({ label: `${kindLabel}${getTileName(tile)}`, hu });

    if (tile === 'Z' || tile === 'F' || tile === seatWind) {
      taiBreakdown.push({
        label: `${getTileName(tile)}${kindLabel}`,
        tai: MAHJONG_CONFIG.TAI_VALUES.DRAGON_OR_SEAT_WIND_SET,
      });
    }
  }

  // 4b. 手牌中的暗面子
  decomp.concealedMelds.forEach((meld, idx) => {
    for (const t of meld.tiles) trackTileSuit(t);

    if (meld.type === 'chow') {
      allTripletsOrKongs = false;
      return;
    }

    allChows = false;
    const tile = meld.tiles[0];
    const table = isTerminalOrHonor(tile)
      ? MAHJONG_CONFIG.HU_VALUES.TERMINAL_OR_HONOR
      : MAHJONG_CONFIG.HU_VALUES.SIMPLE;

    // 若为放冲且胡牌张正好凑成此刻子，则按明刻(碰)算胡；否则按暗刻算胡
    const completedByDiscard =
      !isSelfDraw && winGroupRef.kind === 'meld' && winGroupRef.index === idx;
    const hu = completedByDiscard ? table.PONG : table.CONCEALED_TRIPLET;
    const kindLabel = completedByDiscard ? '明刻' : '暗刻';

    baseHu += hu;
    huBreakdown.push({ label: `${kindLabel}${getTileName(tile)}`, hu });

    if (tile === 'Z' || tile === 'F' || tile === seatWind) {
      taiBreakdown.push({
        label: `${getTileName(tile)}${kindLabel}`,
        tai: MAHJONG_CONFIG.TAI_VALUES.DRAGON_OR_SEAT_WIND_SET,
      });
    }
  });

  // 5. 听牌型与自摸/放冲加胡
  const waitType = winGroupRef.waitType;
  const isSpecialWait =
    waitType === 'kandang' || waitType === 'kaobi' || waitType === 'pair';

  const waitLabelMap = {
    kandang: '坎档',
    kaobi: '靠壁',
    pair: '单钓将',
    two_sided: '两面听',
    dual_pong: '双碰听',
  };

  let waitHu = 0;
  if (isSpecialWait) {
    waitHu = isSelfDraw
      ? MAHJONG_CONFIG.WAIT_HU.SPECIAL_WAIT_SELF_DRAW
      : MAHJONG_CONFIG.WAIT_HU.SPECIAL_WAIT_DISCARD;
  } else {
    waitHu = isSelfDraw
      ? MAHJONG_CONFIG.WAIT_HU.NORMAL_WAIT_SELF_DRAW
      : MAHJONG_CONFIG.WAIT_HU.NORMAL_WAIT_DISCARD;
  }
  if (waitHu > 0) {
    baseHu += waitHu;
    huBreakdown.push({
      label: `${waitLabelMap[waitType]}${isSelfDraw ? '自摸' : '放冲'}`,
      hu: waitHu,
    });
  }

  // 6. 特殊牌型台数
  const patterns = [];

  // 清一色 / 混一色
  if (suitsPresent.size === 1 && !hasHonors) {
    patterns.push('清一色');
    taiBreakdown.push({ label: '清一色', tai: MAHJONG_CONFIG.TAI_VALUES.PURE_ONE_SUIT });
  } else if (suitsPresent.size === 1 && hasHonors) {
    patterns.push('混一色');
    taiBreakdown.push({ label: '混一色', tai: MAHJONG_CONFIG.TAI_VALUES.MIXED_ONE_SUIT });
  }

  // 碰碰胡（5副刻/杠 + 1对将）
  if (allTripletsOrKongs) {
    patterns.push('碰碰胡');
    taiBreakdown.push({ label: '碰碰胡', tai: MAHJONG_CONFIG.TAI_VALUES.ALL_PONGS });
  }

  // 平胡：全是顺子 + 1个非中/发/门风对子 + 最后胡的不是坎档/靠壁/将牌
  if (allChows && !isBonusHonorPair && !isSpecialWait) {
    patterns.push('平胡');
    taiBreakdown.push({ label: '平胡', tai: MAHJONG_CONFIG.TAI_VALUES.PING_HU });
  }

  // 杠上开花
  if (isKongFlowerWin) {
    patterns.push('杠上开花');
    taiBreakdown.push({ label: '杠上开花', tai: MAHJONG_CONFIG.TAI_VALUES.KONG_FLOWER_WIN });
  }

  // 抢杠（拉杠）
  if (isRobKong) {
    patterns.push('抢杠');
    taiBreakdown.push({ label: '抢杠(拉杠)', tai: MAHJONG_CONFIG.TAI_VALUES.ROB_KONG });
  }

  // 财神台数：0个+1台，1个0台，2个+1台，3个+4台
  if (caishenCount === 0) {
    patterns.push('无财神');
    taiBreakdown.push({ label: '无财神', tai: MAHJONG_CONFIG.TAI_VALUES.CAISHEN_NONE });
  } else if (caishenCount === 2) {
    patterns.push('二财神');
    taiBreakdown.push({ label: '二财神', tai: MAHJONG_CONFIG.TAI_VALUES.CAISHEN_TWO });
  } else if (caishenCount >= 3) {
    patterns.push('三财神');
    taiBreakdown.push({ label: '三财神', tai: MAHJONG_CONFIG.TAI_VALUES.CAISHEN_THREE });
  }

  const rawTai = taiBreakdown.reduce((sum, item) => sum + item.tai, 0);
  const finalTai = Math.min(MAHJONG_CONFIG.MAX_TAI, rawTai);
  const isLazi = finalTai >= MAHJONG_CONFIG.MAX_TAI;
  const totalScore = baseHu * Math.pow(2, finalTai);

  return {
    canWin: true,
    baseHu,
    rawTai,
    finalTai,
    isLazi,
    totalScore,
    patterns,
    waitType,
    huBreakdown,
    taiBreakdown,
    decomposition: decomp,
  };
}

/**
 * 分析手牌是否能胡，并返回分数最高的最优胡牌方案
 * @param {object} params
 * @param {string[]} params.concealedTiles - 含胡牌张的手牌（不含杠花，长度应为 (5-exposed)*3 + 2）
 * @param {object[]} params.exposedMelds - 副露数组
 * @param {string} params.winTile - 最后摸到或点炮的那张牌
 * @param {string} params.caishenTile - 财神牌类型
 * @param {string} params.gangHuaTile - 杠花牌类型
 * @param {string} params.seatWind - 门风 ('E'|'S'|'W'|'N')
 * @param {number} params.gangHuaCount - 已杠出的杠花数量
 * @param {boolean} params.isSelfDraw - 是否自摸
 * @param {boolean} [params.isKongFlowerWin=false] - 是否杠上开花
 * @param {boolean} [params.isRobKong=false] - 是否抢杠
 */
export function analyzeWin(params) {
  const {
    concealedTiles,
    exposedMelds = [],
    winTile,
    caishenTile,
    gangHuaTile,
    seatWind = 'E',
    gangHuaCount = 0,
    isSelfDraw = false,
    isKongFlowerWin = false,
    isRobKong = false,
  } = params;

  const neededMelds = MAHJONG_CONFIG.REQUIRED_MELDS - exposedMelds.length;
  if (neededMelds < 0) return { canWin: false };

  const decomps = decomposeWinningHand(
    concealedTiles,
    neededMelds,
    caishenTile,
    gangHuaTile,
    seatWind
  );
  if (decomps.length === 0) return { canWin: false };

  const caishenCount = concealedTiles.filter((t) => t === caishenTile).length;
  const winIsCaishen = winTile === caishenTile;

  let best = null;

  for (const decomp of decomps) {
    // 找出 winTile 可以归属的所有暗面子/将牌位置
    const winGroupCandidates = [];

    // 检查是否归属将牌
    const pairRealCount = 2 - decomp.pairWilds;
    if (
      (winIsCaishen && decomp.pairWilds > 0) ||
      (!winIsCaishen && decomp.pairTile === winTile && pairRealCount > 0)
    ) {
      winGroupCandidates.push({
        kind: 'pair',
        index: -1,
        waitType: 'pair',
      });
    }

    // 检查是否归属某个暗面子
    decomp.concealedMelds.forEach((meld, idx) => {
      if (winIsCaishen) {
        // 财神可以充当该面子中的任意一个财神位
        for (const pos of meld.wildPositions) {
          winGroupCandidates.push({
            kind: 'meld',
            index: idx,
            waitType: classifyWaitType(meld.type, meld.tiles, meld.tiles[pos]),
          });
        }
      } else {
        // 实牌匹配该面子中非财神占位的对应牌
        for (let pos = 0; pos < 3; pos++) {
          if (!meld.wildPositions.includes(pos) && meld.tiles[pos] === winTile) {
            winGroupCandidates.push({
              kind: 'meld',
              index: idx,
              waitType: classifyWaitType(meld.type, meld.tiles, winTile),
            });
            break;
          }
        }
      }
    });

    for (const ref of winGroupCandidates) {
      const evaluated = evaluateWinAssignment(decomp, ref, {
        exposedMelds,
        gangHuaCount,
        caishenCount,
        seatWind,
        isSelfDraw,
        isKongFlowerWin,
        isRobKong,
      });

      if (
        !best ||
        evaluated.totalScore > best.totalScore ||
        (evaluated.totalScore === best.totalScore && evaluated.finalTai > best.finalTai) ||
        (evaluated.totalScore === best.totalScore &&
          evaluated.finalTai === best.finalTai &&
          evaluated.baseHu > best.baseHu)
      ) {
        best = evaluated;
      }
    }
  }

  return best || { canWin: false };
}

/**
 * 快速判断是否能胡（用于听牌提示与机器人决策）
 */
export function canWinQuick(concealedTiles, exposedMelds, caishenTile, gangHuaTile, seatWind = 'E') {
  const neededMelds = MAHJONG_CONFIG.REQUIRED_MELDS - exposedMelds.length;
  if (concealedTiles.length !== neededMelds * 3 + 2) return false;
  const decomps = decomposeWinningHand(
    concealedTiles,
    neededMelds,
    caishenTile,
    gangHuaTile,
    seatWind
  );
  return decomps.length > 0;
}

/**
 * 获取当前16张手牌（已除副露）听哪些牌（听牌列表）
 */
export function getTenpaiWaits(hand, exposedMelds, caishenTile, gangHuaTile, seatWind = 'E') {
  const neededMelds = MAHJONG_CONFIG.REQUIRED_MELDS - exposedMelds.length;
  if (hand.length !== neededMelds * 3 + 1) return [];
  // 手里有未杠出的杠花不能听牌胡牌
  if (hand.includes(gangHuaTile)) return [];

  const waits = [];
  for (const tile of ALL_TILE_TYPES) {
    if (tile === gangHuaTile) continue;
    const testHand = [...hand, tile];
    if (canWinQuick(testHand, exposedMelds, caishenTile, gangHuaTile, seatWind)) {
      waits.push(tile);
    }
  }
  return waits;
}

/**
 * 17张手牌时，计算打出哪张牌可以听牌 -> { [discardTile]: string[] waits }
 */
export function getDiscardTenpaiMap(hand17, exposedMelds, caishenTile, gangHuaTile, seatWind = 'E') {
  const neededMelds = MAHJONG_CONFIG.REQUIRED_MELDS - exposedMelds.length;
  if (hand17.length !== neededMelds * 3 + 2) return {};

  const map = {};
  const uniqueTiles = [...new Set(hand17)];
  for (const discard of uniqueTiles) {
    // 打财神会变老鬼宁，不作为听牌推荐
    if (discard === caishenTile) continue;
    const idx = hand17.indexOf(discard);
    const remaining = hand17.slice(0, idx).concat(hand17.slice(idx + 1));
    if (remaining.includes(gangHuaTile)) continue;
    const waits = getTenpaiWaits(remaining, exposedMelds, caishenTile, gangHuaTile, seatWind);
    if (waits.length > 0) {
      map[discard] = waits;
    }
  }
  return map;
}

/**
 * 计算未胡牌玩家（含老鬼宁）的牌面胡数与台数（用于台州麻将全员结算）
 */
export function scoreNonWinner({
  hand = [],
  exposedMelds = [],
  gangHuaCount = 0,
  caishenTile,
  gangHuaTile,
  seatWind = 'E',
}) {
  let baseHu = 0;
  const huBreakdown = [];
  const taiBreakdown = [];

  // 1. 杠花：每个 4 胡 + 1 台
  if (gangHuaCount > 0) {
    const ghHu = gangHuaCount * MAHJONG_CONFIG.GANG_HUA_HU;
    const ghTai = gangHuaCount * MAHJONG_CONFIG.GANG_HUA_TAI;
    baseHu += ghHu;
    huBreakdown.push({ label: `杠花 ×${gangHuaCount}`, hu: ghHu });
    taiBreakdown.push({ label: `杠花 ×${gangHuaCount}`, tai: ghTai });
  }

  // 2. 已副露的碰、明杠、暗杠
  for (const meld of exposedMelds) {
    if (meld.type === 'chow') continue;
    const tile = meld.tiles[0];
    const table = isTerminalOrHonor(tile)
      ? MAHJONG_CONFIG.HU_VALUES.TERMINAL_OR_HONOR
      : MAHJONG_CONFIG.HU_VALUES.SIMPLE;

    let hu = 0;
    let kindLabel = '';
    if (meld.type === 'pong') {
      hu = table.PONG;
      kindLabel = '碰';
    } else if (meld.type === 'exposed_kong') {
      hu = table.EXPOSED_KONG;
      kindLabel = '明杠';
    } else if (meld.type === 'concealed_kong') {
      hu = table.CONCEALED_KONG;
      kindLabel = '暗杠';
    }

    baseHu += hu;
    huBreakdown.push({ label: `${kindLabel}${getTileName(tile)}`, hu });

    if (tile === 'Z' || tile === 'F' || tile === seatWind) {
      taiBreakdown.push({
        label: `${getTileName(tile)}${kindLabel}`,
        tai: MAHJONG_CONFIG.TAI_VALUES.DRAGON_OR_SEAT_WIND_SET,
      });
    }
  }

  // 3. 手牌中的自然暗刻与中/发/门风对子（财神与杠花不计自然刻/对）
  const counts = {};
  for (const t of hand) {
    if (t === caishenTile || t === gangHuaTile) continue;
    counts[t] = (counts[t] || 0) + 1;
  }

  for (const [tile, count] of Object.entries(counts)) {
    if (count >= 3) {
      const table = isTerminalOrHonor(tile)
        ? MAHJONG_CONFIG.HU_VALUES.TERMINAL_OR_HONOR
        : MAHJONG_CONFIG.HU_VALUES.SIMPLE;
      baseHu += table.CONCEALED_TRIPLET;
      huBreakdown.push({ label: `暗刻${getTileName(tile)}`, hu: table.CONCEALED_TRIPLET });

      if (tile === 'Z' || tile === 'F' || tile === seatWind) {
        taiBreakdown.push({
          label: `${getTileName(tile)}暗刻`,
          tai: MAHJONG_CONFIG.TAI_VALUES.DRAGON_OR_SEAT_WIND_SET,
        });
      }
    } else if (count === 2 && (tile === 'Z' || tile === 'F' || tile === seatWind)) {
      baseHu += MAHJONG_CONFIG.HONOR_PAIR_HU;
      huBreakdown.push({
        label: `对子(${getTileName(tile)})`,
        hu: MAHJONG_CONFIG.HONOR_PAIR_HU,
      });
    }
  }

  const rawTai = taiBreakdown.reduce((sum, item) => sum + item.tai, 0);
  const finalTai = Math.min(MAHJONG_CONFIG.MAX_TAI, rawTai);
  const totalScore = baseHu * Math.pow(2, finalTai);

  return {
    baseHu,
    rawTai,
    finalTai,
    isLazi: finalTai >= MAHJONG_CONFIG.MAX_TAI,
    totalScore,
    huBreakdown,
    taiBreakdown,
  };
}

/**
 * 标准台州麻将全员结算
 * - 常规胡牌：胡牌者向其余三家各收 winResult.totalScore；同时三家未胡者之间按各自牌面胡数×2^台数互结差额
 * - 承包（流局前9张打出生章放冲）：放冲者一人支付 3 × winResult.totalScore 给胡牌者，其余两家不支付
 * - 流局：全员 0 分
 */
export function settleRound({
  winnerSeat,
  winResult,
  players, // [{ seat, hand, exposedMelds, gangHuaCount, seatWind, laoGuiNing }]
  caishenTile,
  gangHuaTile,
  baoPaySeat = null, // 承包者座位号（非 null 时触发承包）
}) {
  const deltas = [0, 0, 0, 0];
  const playerBreakdowns = [];
  const transfers = []; // { from, to, amount, reason }

  if (winnerSeat === null || winnerSeat === undefined) {
    return {
      isDraw: true,
      winnerSeat: null,
      baoPaySeat: null,
      deltas,
      playerBreakdowns: players.map((p) => ({
        seat: p.seat,
        isWinner: false,
        laoGuiNing: p.laoGuiNing,
        baseHu: 0,
        finalTai: 0,
        totalScore: 0,
        huBreakdown: [],
        taiBreakdown: [],
        patterns: [],
        delta: 0,
      })),
      transfers,
    };
  }

  // 计算未胡三家的牌面得分
  const nonWinnerScores = {};
  for (const p of players) {
    if (p.seat === winnerSeat) {
      playerBreakdowns.push({
        seat: p.seat,
        isWinner: true,
        laoGuiNing: p.laoGuiNing,
        ...winResult,
        delta: 0,
      });
    } else {
      const nw = scoreNonWinner({
        hand: p.hand,
        exposedMelds: p.exposedMelds,
        gangHuaCount: p.gangHuaCount,
        caishenTile,
        gangHuaTile,
        seatWind: p.seatWind,
      });
      nonWinnerScores[p.seat] = nw;
      playerBreakdowns.push({
        seat: p.seat,
        isWinner: false,
        laoGuiNing: p.laoGuiNing,
        ...nw,
        patterns: [],
        delta: 0,
      });
    }
  }

  const winScore = winResult.totalScore;
  const losers = players.filter((p) => p.seat !== winnerSeat).map((p) => p.seat);

  if (baoPaySeat !== null && baoPaySeat !== undefined && baoPaySeat !== winnerSeat) {
    // 承包：放冲者一人包赔三家应支付给胡牌者的所有胡数，其余两家不用支付
    const baoAmount = winScore * 3;
    deltas[winnerSeat] += baoAmount;
    deltas[baoPaySeat] -= baoAmount;
    transfers.push({
      from: baoPaySeat,
      to: winnerSeat,
      amount: baoAmount,
      reason: '生章放冲承包三家',
    });
  } else {
    // 常规：三家各向胡牌者赔付 winScore
    for (const loserSeat of losers) {
      deltas[winnerSeat] += winScore;
      deltas[loserSeat] -= winScore;
      transfers.push({
        from: loserSeat,
        to: winnerSeat,
        amount: winScore,
        reason: '胡牌赔付',
      });
    }

    // 标准台州麻将：未胡三家互结牌面分差
    for (let i = 0; i < losers.length; i++) {
      for (let j = i + 1; j < losers.length; j++) {
        const sA = losers[i];
        const sB = losers[j];
        const diff = nonWinnerScores[sA].totalScore - nonWinnerScores[sB].totalScore;
        if (diff > 0) {
          deltas[sA] += diff;
          deltas[sB] -= diff;
          transfers.push({
            from: sB,
            to: sA,
            amount: diff,
            reason: '未胡牌面互结',
          });
        } else if (diff < 0) {
          deltas[sB] += -diff;
          deltas[sA] -= -diff;
          transfers.push({
            from: sA,
            to: sB,
            amount: -diff,
            reason: '未胡牌面互结',
          });
        }
      }
    }
  }

  for (const item of playerBreakdowns) {
    item.delta = deltas[item.seat];
  }

  return {
    isDraw: false,
    winnerSeat,
    baoPaySeat,
    deltas,
    playerBreakdowns,
    transfers,
  };
}
