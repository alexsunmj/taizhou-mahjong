/**
 * 定制高清 SVG 麻将牌面渲染器 (万 / 筒 / 条 / 风 / 箭)
 */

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

const RED = '#c32a22';
const GREEN = '#167847';
const NAVY = '#1b3a63';
const INK = '#1d2420';

export function getTileLabel(tile) {
  if (!tile) return '';
  if (HONOR_NAMES[tile]) return HONOR_NAMES[tile];
  return `${CN_NUMS[Number(tile[0])]}${SUIT_NAMES[tile[1]]}`;
}

function renderCircle(cx, cy, r, color) {
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" />
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.56).toFixed(1)}" fill="none" stroke="#fbf8ee" stroke-width="${Math.max(1.2, r * 0.16).toFixed(1)}" />
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.22).toFixed(1)}" fill="#fbf8ee" />
  `;
}

function renderTongSvg(rank) {
  const layouts = {
    1: [[30, 42, 17, RED]],
    2: [[30, 24, 11, GREEN], [30, 60, 11, NAVY]],
    3: [[18, 20, 9.5, NAVY], [30, 42, 9.5, RED], [42, 64, 9.5, GREEN]],
    4: [[19, 24, 9.5, NAVY], [41, 24, 9.5, GREEN], [19, 60, 9.5, GREEN], [41, 60, 9.5, NAVY]],
    5: [[18, 22, 8.8, NAVY], [42, 22, 8.8, GREEN], [30, 42, 8.8, RED], [18, 62, 8.8, GREEN], [42, 62, 8.8, NAVY]],
    6: [[20, 19, 8.5, GREEN], [40, 19, 8.5, GREEN], [20, 45, 8.5, RED], [40, 45, 8.5, RED], [20, 65, 8.5, RED], [40, 65, 8.5, RED]],
    7: [
      [16, 17, 7.6, GREEN], [30, 22, 7.6, GREEN], [44, 27, 7.6, GREEN],
      [20, 48, 8, RED], [40, 48, 8, RED], [20, 66, 8, RED], [40, 66, 8, RED],
    ],
    8: [
      [20, 16, 7.5, NAVY], [40, 16, 7.5, NAVY],
      [20, 33, 7.5, NAVY], [40, 33, 7.5, NAVY],
      [20, 51, 7.5, NAVY], [40, 51, 7.5, NAVY],
      [20, 68, 7.5, NAVY], [40, 68, 7.5, NAVY],
    ],
    9: [
      [15, 19, 7.2, GREEN], [30, 19, 7.2, GREEN], [45, 19, 7.2, GREEN],
      [15, 42, 7.2, RED], [30, 42, 7.2, RED], [45, 42, 7.2, RED],
      [15, 65, 7.2, NAVY], [30, 65, 7.2, NAVY], [45, 65, 7.2, NAVY],
    ],
  };

  let inner = '';
  if (rank === 1) {
    inner = `
      <circle cx="30" cy="42" r="20" fill="${GREEN}" opacity="0.16" />
      <circle cx="30" cy="42" r="18" fill="none" stroke="${GREEN}" stroke-width="2.6" stroke-dasharray="4 2.5" />
      ${renderCircle(30, 42, 12.5, RED)}
    `;
  } else {
    inner = layouts[rank].map(([x, y, r, c]) => renderCircle(x, y, r, c)).join('');
  }
  return `<svg viewBox="0 0 60 84" aria-hidden="true">${inner}</svg>`;
}

function renderBambooStick(x, y, h, color) {
  const w = 6.2;
  const rx = 2.8;
  return `
    <rect x="${(x - w / 2).toFixed(1)}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${color}" />
    <line x1="${(x - w / 2 - 0.6).toFixed(1)}" y1="${(y + h / 2).toFixed(1)}" x2="${(x + w / 2 + 0.6).toFixed(1)}" y2="${(y + h / 2).toFixed(1)}" stroke="#fbf8ee" stroke-width="1.6" />
  `;
}

function renderTiaoSvg(rank) {
  if (rank === 1) {
    // 幺鸡经典孔雀/小鸟纹样
    return `
      <svg viewBox="0 0 60 84" aria-hidden="true">
        <path d="M30 16 C37 16 40 22 36 28 C44 34 46 49 38 60 L44 69 L34 65 L30 71 L26 65 L16 69 L22 60 C14 49 16 34 24 28 C20 22 23 16 30 16 Z" fill="${GREEN}" />
        <path d="M30 31 C36 35 37 47 30 56 C23 47 24 35 30 31 Z" fill="${RED}" />
        <circle cx="28" cy="22" r="2" fill="#fbf8ee" />
        <path d="M35 21 L42 20 L36 25 Z" fill="${RED}" />
      </svg>
    `;
  }

  const sticks = {
    2: [[30, 14, 24, NAVY], [30, 46, 24, GREEN]],
    3: [[30, 12, 24, NAVY], [20, 46, 24, GREEN], [40, 46, 24, GREEN]],
    4: [[20, 14, 24, NAVY], [40, 14, 24, GREEN], [20, 46, 24, GREEN], [40, 46, 24, NAVY]],
    5: [[17, 14, 23, GREEN], [43, 14, 23, NAVY], [30, 30, 23, RED], [17, 47, 23, NAVY], [43, 47, 23, GREEN]],
    6: [
      [18, 14, 24, GREEN], [30, 14, 24, GREEN], [42, 14, 24, GREEN],
      [18, 46, 24, NAVY], [30, 46, 24, NAVY], [42, 46, 24, NAVY],
    ],
    7: [
      [30, 9, 19, RED],
      [18, 32, 19, GREEN], [30, 32, 19, GREEN], [42, 32, 19, GREEN],
      [18, 56, 19, NAVY], [30, 56, 19, NAVY], [42, 56, 19, NAVY],
    ],
    8: [
      [16, 12, 22, GREEN], [25, 16, 18, GREEN], [35, 16, 18, GREEN], [44, 12, 22, GREEN],
      [16, 50, 22, NAVY], [25, 50, 18, NAVY], [35, 50, 18, NAVY], [44, 50, 22, NAVY],
    ],
    9: [
      [17, 11, 18, RED], [30, 11, 18, NAVY], [43, 11, 18, GREEN],
      [17, 33, 18, RED], [30, 33, 18, NAVY], [43, 33, 18, GREEN],
      [17, 55, 18, RED], [30, 55, 18, NAVY], [43, 55, 18, GREEN],
    ],
  };

  const inner = sticks[rank].map(([x, y, h, c]) => renderBambooStick(x, y, h, c)).join('');
  return `<svg viewBox="0 0 60 84" aria-hidden="true">${inner}</svg>`;
}

function renderWanSvg(rank) {
  return `
    <svg viewBox="0 0 60 84" aria-hidden="true">
      <text x="30" y="34" text-anchor="middle" font-family="Songti SC, Noto Serif SC, SimSun, serif" font-size="27" font-weight="800" fill="${INK}">${CN_NUMS[rank]}</text>
      <text x="30" y="69" text-anchor="middle" font-family="Songti SC, Noto Serif SC, SimSun, serif" font-size="31" font-weight="800" fill="${RED}">萬</text>
    </svg>
  `;
}

function renderHonorSvg(tile) {
  if (tile === 'B') {
    return `
      <svg viewBox="0 0 60 84" aria-hidden="true">
        <rect x="11" y="13" width="38" height="58" rx="4" fill="none" stroke="${NAVY}" stroke-width="3.2" />
        <rect x="15" y="17" width="30" height="50" rx="2" fill="none" stroke="${NAVY}" stroke-width="1.2" opacity="0.65" />
      </svg>
    `;
  }
  const map = {
    E: ['東', INK],
    S: ['南', INK],
    W: ['西', INK],
    N: ['北', INK],
    Z: ['中', RED],
    F: ['發', GREEN],
  };
  const [char, color] = map[tile] || ['?', INK];
  return `
    <svg viewBox="0 0 60 84" aria-hidden="true">
      <text x="30" y="57" text-anchor="middle" font-family="Songti SC, Noto Serif SC, SimSun, serif" font-size="40" font-weight="800" fill="${color}">${char}</text>
    </svg>
  `;
}

const svgCache = new Map();

export function getTileSvg(tile) {
  if (svgCache.has(tile)) return svgCache.get(tile);
  let svg;
  if (tile.length === 2) {
    const rank = Number(tile[0]);
    const suit = tile[1];
    if (suit === 'w') svg = renderWanSvg(rank);
    else if (suit === 't') svg = renderTongSvg(rank);
    else svg = renderTiaoSvg(rank);
  } else {
    svg = renderHonorSvg(tile);
  }
  svgCache.set(tile, svg);
  return svg;
}

/**
 * 创建麻将牌 DOM 元素
 */
export function createTileElement(tile, options = {}) {
  const {
    size = 'hand', // 'hand' | 'sm' | 'xs'
    caishenTile = null,
    gangHuaTile = null,
    faceDown = false,
    extraClasses = [],
    title = null,
  } = options;

  const el = document.createElement('div');
  el.className = `mj-tile mj-tile-${size}`;
  if (faceDown) {
    el.classList.add('mj-tile-back');
    return el;
  }

  if (tile === caishenTile) el.classList.add('is-caishen');
  else if (tile === gangHuaTile) el.classList.add('is-ganghua');

  for (const c of extraClasses) {
    if (c) el.classList.add(c);
  }

  el.dataset.tile = tile;
  el.title = title || getTileLabel(tile);
  el.innerHTML = getTileSvg(tile);
  return el;
}
