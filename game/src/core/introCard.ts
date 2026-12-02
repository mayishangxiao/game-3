/**
 * 开场卡的分区与「这是哪儿」（v3.7）—— 纯数据，**不 import Phaser**。
 *
 * 单独拆出来是因为 `gfx/IntroBackdrop.ts` 要 import Phaser 画 canvas，
 * 而测试跑在 node 环境（没有 window），常量留在那边连 import 都进不去。
 * 这里只管三件事：卡片各块在 480×270 里的位置、地图 id 对应哪种地方、遮罩的逐行强度。
 * 真正画像素的仍在 `gfx/IntroBackdrop.ts`。
 */

/** 开场卡能画出来的几种「地方」。`sea` 不在这里出图，仍走原来的海面底图。 */
export type IntroKind = 'village' | 'city' | 'fall' | 'alley' | 'yamen' | 'sea';

/**
 * 开场卡与底图共用的纵向分区（逻辑像素，480×270）。
 *
 * 之前这些数字散在 `LevelScene.showBattleIntro()` 的 HTML 模板里（top:18 / 52 / 110 / 252），
 * 底图另有一套写死的 y 值，改一边另一边不会跟着动。收到这里当唯一真值：
 * 底图按它避开文字，卡片按它排版。
 */
export const INTRO_LAYOUT = {
  /** 时间（22px 金色） */
  titleTop: 18,
  titleBottom: 46,
  /**
   * **事件名**（v3.21，17px 亮白粗体）：写清「这一仗是什么事」，例如
   * 「天王洪秀全 vs 东王杨秀清」。甲方「不要[只]说地点，给我写上事件名称」。
   * 这一行是版头的主信息，地点退到下面那行小字。
   */
  eventTop: 50,
  eventBottom: 72,
  /** 地点（12px，灰紫）：只交代在哪儿，不再当版头主体 */
  placeTop: 76,
  placeBottom: 92,
  /** 天际线剪影 / 烟柱允许的最高处（再高就会顶到事件名与地点那两行） */
  silhouetteTop: 58,
  /** 剪影只在两侧活动，中间这条留白给标题、事件名与地点 */
  centerGap: [130, 350] as const,
  /** 地平线：往上是天，往下是背光地面 */
  horizon: 96,
  /** 战力对比 / 兵力块的**上限**：文字块锚在 `textBottom` 往上长，最多长到这里 */
  textTop: 110,
  /**
   * 文字块的底边（距底 24px）。卡片内容锚在这条线上往上排：
   * 兵力块这条深色页脚在九张卡上落在同一条基线，某张卡多一行「这一仗的分量」时
   * 只是往上一行行顶，不会把「点击开始战斗」挤掉（实测最高的金田卡顶到 113）。
   */
  textBottom: 246,
  /** 近景地面带（比文字下沿再低 2px，否则那条地平线会横穿最后一行字） */
  groundTop: 248,
  /** 提示行 */
  hintTop: 252,
} as const;

/**
 * 遮罩的逐行不透明度：文字区压到 0.24（够压住海面波光，又不把底图糊死），
 * 顶部标题区 0.46，底部提示带 0.52→0.66。段间线性过渡 —— 老版是两块硬边矩形，
 * 在 y=92 / y=226 各留一条看得见的横线。
 *
 * v3.21：地点从 52 挪到 76，那一段原来是 0.4→0.26 的下坡，12px 小字压不住
 * 位图底图的人头，所以把 0.46 的台阶延到 92 再落到 0.34（96）—— 事件名与地点
 * 两行都有底，文字安全区（110 起）仍是 0.24，正文对比度不变。
 */
export const INTRO_SCRIM_STOPS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.56],
  [18, 0.46],
  [72, 0.46],
  [92, 0.46],
  [96, 0.34],
  [110, 0.24],
  [242, 0.24],
  [252, 0.52],
  [270, 0.66],
];

const KIND_LABEL: Record<IntroKind, string> = {
  village: '山村',
  city: '城池',
  fall: '城破',
  alley: '胡同',
  yamen: '衙门',
  sea: '海面',
};

/** 给测试与调试用的中文名 */
export function introKindLabel(kind: IntroKind): string {
  return KIND_LABEL[kind];
}

/**
 * 这一关的底图用哪种地方。
 *
 * 判据是**地图 id**（不是幕 id）：开场卡的底图要和玩家马上要走进去的那张图是同一个地方。
 * 天王府与东王府共用 `map_ch00_tp_city`，天京城破用 `map_ch00_tp_battlefield`，
 * 认不出来的一律回 `sea`（老行为：海面底图），这样新增地图不会突然没背景。
 */
export function introKindOf(mapId?: string | null): IntroKind {
  switch (mapId) {
    case 'map_ch00_tp_village':
      return 'village';
    case 'map_ch00_tp_city':
      return 'city';
    case 'map_ch00_tp_battlefield':
      return 'fall';
    case 'map_ch00_act4_beijing':
      return 'alley';
    case 'map_ch00_act5_wuchang':
      return 'yamen';
    default:
      return 'sea';
  }
}

/** 第 y 行的遮罩不透明度（按 `INTRO_SCRIM_STOPS` 线性插值；`gfx` 画图与测试共用） */
export function scrimAlphaAt(y: number): number {
  const stops = INTRO_SCRIM_STOPS;
  if (y <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [y1, a1] = stops[i];
    const [y0, a0] = stops[i - 1];
    if (y <= y1) {
      const t = (y - y0) / (y1 - y0);
      return a0 + (a1 - a0) * t;
    }
  }
  return stops[stops.length - 1][1];
}

/**
 * 整幅背景画（金田团营，v3.9）的**额外**压暗曲线，按行给 alpha。
 *
 * 剪影底图在 `textTop..groundTop` 这条文字安全区里本来就是 night 纯色，正文压上去毫无问题；
 * 位图底图那一带全是举着锄头的人，对比度极高，只叠 `INTRO_SCRIM_STOPS`（文字区 0.24）
 * 压不住人的肩膀。所以位图分支要再压一层：
 *   · 0..30 只压 0.10 —— 黄昏紫红是这张画的气氛，压没了就退回「一片黑」；
 *   · 30..80 缓升到 0.42 —— 峰林与人群头顶略暗，地点行（52..72）压得住；
 *   · 80..110 升到 0.45，保持到 246 —— 文字块整条安全区（实测文字区平均亮度 23.6/255，
 *     正文与背景亮度比 8:1；再压到 0.58 会把两面「太平」黄旗一起压没，画就只剩人头）；
 *   · 246..270 收到 0.70 —— 近景土路带，和底边遮罩呼应。
 *
 * 与 `scrimAlphaAt` 相乘（不是相加）才是屏幕上的结果：两层各压一遍。
 */
export const INTRO_ART_DIM_STOPS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.1],
  [30, 0.1],
  [80, 0.42],
  [110, 0.45],
  [246, 0.45],
  [270, 0.7],
];

/** 位图底图第 y 行的额外压暗强度（线性插值；`gfx` 画图与测试共用） */
export function artDimAt(y: number): number {
  const stops = INTRO_ART_DIM_STOPS;
  if (y <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [y1, a1] = stops[i];
    const [y0, a0] = stops[i - 1];
    if (y <= y1) {
      const t = (y - y0) / (y1 - y0);
      return a0 + (a1 - a0) * t;
    }
  }
  return stops[stops.length - 1][1];
}
