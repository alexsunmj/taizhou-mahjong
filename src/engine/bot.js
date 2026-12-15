import { getSuit, getRank, isNumberTile, countTiles } from './tiles.js';
import { getDiscardTenpaiMap } from './scoring.js';

/**
 * 评估手牌结构完整度（用于 AI 机器人判断吃/碰/杠/舍牌）
 */
function evaluateHandShape(hand, caishenTile, seatWind) {
  const counts = countTiles(hand);
  let score = 0;

  for (const [tile, cnt] of Object.entries(counts)) {
    if (tile === caishenTile) {
      score += cnt * 35;
      continue;
    }
    const isBonusHonor = tile === 'Z' || tile === 'F' || tile === seatWind;
    if (cnt >= 3) score += isBonusHonor ? 24 : 18;
    else if (cnt === 2) score += isBonusHonor ? 12 : 8;

    if (isNumberTile(tile)) {
      const s = getSuit(tile);
      const r = getRank(tile);
      const hasPrev = counts[`${r - 1}${s}`] > 0;
      const hasNext = counts[`${r + 1}${s}`] > 0;
      const hasPrev2 = counts[`${r - 2}${s}`] > 0;
      const hasNext2 = counts[`${r + 2}${s}`] > 0;
      if (hasPrev && hasNext) score += 10 * cnt;
      else if (hasPrev || hasNext) score += 5 * cnt;
      else if (hasPrev2 || hasNext2) score += 2 * cnt;
      // 中张牌比边张更易成顺
      if (r >= 3 && r <= 7) score += 1.5 * cnt;
    }
  }
  return score;
}

/**
 * 为 AI 机器人决定下一步合法操作
 * @param {import('./game.js').TaizhouGame} game
 * @param {number} seat
 */
export function decideBotAction(game, seat) {
  const actions = game.getAvailableActions(seat);
  if (!actions) return null;

  const player = game.players[seat];
  const seatWind = game.getSeatWind(seat);

  if (actions.phase === 'TURN_ACTION') {
    // 1. 能自摸胡牌立刻胡
    if (actions.canHu) {
      return { type: 'hu' };
    }
    // 2. 有杠花必须杠花（避免触发老鬼宁，同时白拿4胡+1台）
    if (actions.canGangHua) {
      return { type: 'gang_hua' };
    }
    // 3. 有暗杠优先暗杠（高胡数）
    if (actions.concealedKongs.length > 0) {
      return { type: 'concealed_kong', tile: actions.concealedKongs[0] };
    }
    // 4. 有补杠优先补杠
    if (actions.addKongs.length > 0) {
      return { type: 'add_kong', tile: actions.addKongs[0] };
    }

    // 5. 选择舍牌
    // 5a. 先看打出哪张可以直接听牌
    const tenpaiMap = getDiscardTenpaiMap(
      player.hand,
      player.exposedMelds,
      game.caishenTile,
      game.gangHuaTile,
      seatWind
    );
    const tenpaiCandidates = Object.entries(tenpaiMap);
    if (tenpaiCandidates.length > 0) {
      tenpaiCandidates.sort((a, b) => {
        // 优先听张数最多；在承包警戒区优先打熟章
        const scoreA =
          a[1].length * 10 +
          (game.isInBaoZone() && game.countVisibleOnTable(a[0]) > 0 ? 15 : 0);
        const scoreB =
          b[1].length * 10 +
          (game.isInBaoZone() && game.countVisibleOnTable(b[0]) > 0 ? 15 : 0);
        return scoreB - scoreA;
      });
      return { type: 'discard', tile: tenpaiCandidates[0][0] };
    }

    // 5b. 否则选择打掉后剩余手牌结构分最高的非财神、非杠花牌
    const uniqueTiles = [...new Set(player.hand)];
    const safeCandidates = uniqueTiles.filter(
      (t) => t !== game.caishenTile && t !== game.gangHuaTile
    );
    const pool = safeCandidates.length > 0 ? safeCandidates : uniqueTiles;

    let bestTile = pool[0];
    let bestScore = -Infinity;
    const inBao = game.isInBaoZone();

    for (const tile of pool) {
      const idx = player.hand.indexOf(tile);
      const remaining = player.hand.slice(0, idx).concat(player.hand.slice(idx + 1));
      let val = evaluateHandShape(remaining, game.caishenTile, seatWind);
      // 承包警戒区尽量避免打生章
      if (inBao) {
        const visible = game.countVisibleOnTable(tile);
        val += visible > 0 ? 12 : -18;
      }
      if (val > bestScore) {
        bestScore = val;
        bestTile = tile;
      }
    }
    return { type: 'discard', tile: bestTile };
  }

  if (actions.phase === 'CLAIM_WINDOW') {
    // 1. 能胡立刻胡（含抢杠胡）
    if (actions.canHu) {
      return { type: 'hu' };
    }
    // 2. 能明杠直接杠
    if (actions.canKong) {
      return { type: 'exposed_kong' };
    }
    // 3. 碰牌判断：中/发/门风必碰，或碰完后手牌更整洁时碰
    if (actions.canPong) {
      const tile = actions.tile;
      const isBonus = tile === 'Z' || tile === 'F' || tile === seatWind;
      if (isBonus) return { type: 'pong' };
      const currentVal = evaluateHandShape(player.hand, game.caishenTile, seatWind);
      let removed = 0;
      const afterHand = player.hand.filter((t) => {
        if (t === tile && removed < 2) {
          removed++;
          return false;
        }
        return true;
      });
      const afterVal = evaluateHandShape(afterHand, game.caishenTile, seatWind) + 20;
      if (afterVal >= currentVal) {
        return { type: 'pong' };
      }
    }
    // 4. 吃牌判断：如果已经有很多碰牌且想走碰碰胡则少吃，否则吃顺子推进听牌
    if (actions.chowOptions && actions.chowOptions.length > 0) {
      const hasPong = player.exposedMelds.some((m) => m.type !== 'chow');
      if (!hasPong || player.exposedMelds.length <= 2) {
        let bestOpt = null;
        let bestGain = -Infinity;
        const baseVal = evaluateHandShape(player.hand, game.caishenTile, seatWind);
        for (const opt of actions.chowOptions) {
          const copy = [...player.hand];
          for (const t of opt.useFromHand) {
            const i = copy.indexOf(t);
            if (i !== -1) copy.splice(i, 1);
          }
          const gain = evaluateHandShape(copy, game.caishenTile, seatWind) + 18 - baseVal;
          if (gain > bestGain) {
            bestGain = gain;
            bestOpt = opt;
          }
        }
        if (bestOpt && bestGain >= 4) {
          return { type: 'chow', useFromHand: bestOpt.useFromHand };
        }
      }
    }
    return { type: 'pass' };
  }

  return null;
}
