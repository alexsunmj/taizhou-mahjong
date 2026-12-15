/**
 * 台州麻将核心配置 (Taizhou Mahjong Configuration)
 */
export const MAHJONG_CONFIG = Object.freeze({
  // 基础设定
  TOTAL_TILES: 136,
  PLAYER_COUNT: 4,
  DEALER_INITIAL_HAND: 17,
  PLAYER_INITIAL_HAND: 16,
  REQUIRED_MELDS: 5, // 16张麻将：5组面子 + 1对将 = 17张胡牌

  // 流局与承包设定
  DEAD_WALL_COUNT: 16, // 剩余16张牌无人胡牌即流局
  BAO_PAY_BEFORE_DRAW_TILES: 9, // 流局前9张打出生章放冲触发承包

  // 胡数与台数设定
  WIN_BASE_HU: 20, // 胡牌底胡
  MAX_TAI: 4, // 最高4台（腊子）
  GANG_HUA_HU: 4, // 每个杠花 4 胡
  GANG_HUA_TAI: 1, // 每个杠花 1 台
  HONOR_PAIR_HU: 2, // 中、发、门风对子 2 胡

  // 刻子与杠胡数
  HU_VALUES: Object.freeze({
    TERMINAL_OR_HONOR: Object.freeze({
      PONG: 4,
      CONCEALED_TRIPLET: 8,
      EXPOSED_KONG: 16,
      CONCEALED_KONG: 32,
    }),
    SIMPLE: Object.freeze({
      PONG: 2,
      CONCEALED_TRIPLET: 4,
      EXPOSED_KONG: 8,
      CONCEALED_KONG: 16,
    }),
  }),

  // 听牌型与胡牌方式胡数
  WAIT_HU: Object.freeze({
    SPECIAL_WAIT_SELF_DRAW: 4, // 坎档、靠壁、单钓将自摸
    SPECIAL_WAIT_DISCARD: 2, // 坎档、靠壁、单钓将放冲
    NORMAL_WAIT_SELF_DRAW: 2, // 其他牌型自摸
    NORMAL_WAIT_DISCARD: 0, // 其他牌型放冲
  }),

  // 牌型台数
  TAI_VALUES: Object.freeze({
    PING_HU: 1, // 平胡
    KONG_FLOWER_WIN: 1, // 杠上开花
    ROB_KONG: 1, // 抢杠（拉杠）
    MIXED_ONE_SUIT: 2, // 混一色
    ALL_PONGS: 2, // 碰碰胡
    PURE_ONE_SUIT: 3, // 清一色
    DRAGON_OR_SEAT_WIND_SET: 1, // 3个中 / 3个发 / 门风刻杠
    CAISHEN_NONE: 1, // 无财神
    CAISHEN_ONE: 0, // 1个财神
    CAISHEN_TWO: 1, // 2个财神
    CAISHEN_THREE: 4, // 3个财神（直接满4台腊子）
  }),

  // 结算方式
  SETTLEMENT_MODE: 'FULL_TAIZHOU', // 全员结算：胡家向三家收分 + 未胡三家互结差额
});

export const SEAT_WINDS = Object.freeze(['E', 'S', 'W', 'N']);
export const WIND_NAMES = Object.freeze({
  E: '东',
  S: '南',
  W: '西',
  N: '北',
});
