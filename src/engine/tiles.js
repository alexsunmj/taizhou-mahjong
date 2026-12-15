/**
 * 麻将牌定义与工具函数 (136张：万/筒/条/风/箭)
 */

export const SUITS = Object.freeze(['w', 't', 's']); // 万, 筒, 条
export const WINDS = Object.freeze(['E', 'S', 'W', 'N']);
export const DRAGONS = Object.freeze(['Z', 'F', 'B']); // 中, 发, 白
export const HONORS = Object.freeze([...WINDS, ...DRAGONS]);

export const ALL_TILE_TYPES = Object.freeze([
  ...SUITS.flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}${s}`)),
  ...HONORS,
]);

export const TILE_INDEX = Object.freeze(
  Object.fromEntries(ALL_TILE_TYPES.map((t, i) => [t, i]))
);

const CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_NAMES = { w: '万', t: '筒', s: '条' };
const HONOR_NAMES = {
  E: '东风',
  S: '南风',
  W: '西风',
  N: '北风',
  Z: '红中',
  F: '发财',
  B: '白板',
};

export function getTileName(tile) {
  if (!tile) return '';
  if (HONOR_NAMES[tile]) return HONOR_NAMES[tile];
  const rank = Number(tile[0]);
  const suit = tile[1];
  return `${CN_NUMS[rank]}${SUIT_NAMES[suit]}`;
}

export function isNumberTile(tile) {
  return tile && tile.length === 2 && SUITS.includes(tile[1]);
}

export function isHonorTile(tile) {
  return HONORS.includes(tile);
}

export function getSuit(tile) {
  return isNumberTile(tile) ? tile[1] : 'z';
}

export function getRank(tile) {
  return isNumberTile(tile) ? Number(tile[0]) : 0;
}

/**
 * 是否为幺九牌或字牌（胡数加倍类：1/9万筒条 + 东南西北中发白）
 */
export function isTerminalOrHonor(tile) {
  if (isHonorTile(tile)) return true;
  const r = getRank(tile);
  return r === 1 || r === 9;
}

/**
 * 确定当前局的杠花牌：
 * 白板(B)不为财神时，白板(B)是杠花；
 * 白板(B)是财神时，红中(Z)是杠花。
 */
export function getGangHuaTile(caishenTile) {
  return caishenTile === 'B' ? 'Z' : 'B';
}

/**
 * 生成136张完整牌堆
 */
export function createFullDeck() {
  const deck = [];
  for (const tile of ALL_TILE_TYPES) {
    for (let i = 0; i < 4; i++) {
      deck.push(tile);
    }
  }
  return deck;
}

/**
 * Fisher-Yates 洗牌
 */
export function shuffleDeck(deck, rng = Math.random) {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * 按台州麻将习惯整理手牌：财神放最左，其余按 万 -> 筒 -> 条 -> 东南西北中发白 排序
 */
export function sortHand(hand, caishenTile = null) {
  return [...hand].sort((a, b) => {
    const aIsCai = a === caishenTile ? 0 : 1;
    const bIsCai = b === caishenTile ? 0 : 1;
    if (aIsCai !== bIsCai) return aIsCai - bIsCai;
    return TILE_INDEX[a] - TILE_INDEX[b];
  });
}

/**
 * 判断三张牌能否组成顺子（同一数牌花色且连续）
 */
export function makeSequence(suit, startRank) {
  if (!SUITS.includes(suit) || startRank < 1 || startRank > 7) return null;
  return [`${startRank}${suit}`, `${startRank + 1}${suit}`, `${startRank + 2}${suit}`];
}

/**
 * 获取手牌相对于某张吃牌的所有合法吃牌组合（不包含财神）
 * 返回数组，每项为需要从手牌中打出的两张牌 [t1, t2] 及完整顺子 tiles
 */
export function getChowOptions(hand, targetTile, caishenTile) {
  if (!isNumberTile(targetTile) || targetTile === caishenTile) return [];
  const suit = getSuit(targetTile);
  const rank = getRank(targetTile);
  const counts = countTiles(hand);

  const candidates = [
    [rank - 2, rank - 1],
    [rank - 1, rank + 1],
    [rank + 1, rank + 2],
  ];

  const options = [];
  for (const [r1, r2] of candidates) {
    if (r1 < 1 || r2 > 9) continue;
    const t1 = `${r1}${suit}`;
    const t2 = `${r2}${suit}`;
    // 财神不能参与吃牌
    if (t1 === caishenTile || t2 === caishenTile) continue;
    if ((counts[t1] || 0) >= 1 && (counts[t2] || 0) >= 1) {
      const sorted = [t1, t2, targetTile].sort((a, b) => getRank(a) - getRank(b));
      options.push({
        useFromHand: [t1, t2],
        tiles: sorted,
      });
    }
  }
  return options;
}

export function countTiles(tiles) {
  const counts = {};
  for (const t of tiles) {
    counts[t] = (counts[t] || 0) + 1;
  }
  return counts;
}
