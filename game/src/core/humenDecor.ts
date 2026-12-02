/**
 * 虎门销烟地图的场景装饰清单（v3.28）。
 *
 * 这份数据是**纯背景**：只画进烘好的地面纹理（depth 0），不进 `grid.solid`、
 * 不进 `worldObjects`、不参与交互和寻路。原因是甲方反复要求「第一幕别再有空气墙」——
 * 一旦把篱笆 / 工棚登记成障碍，玩家撞上去又是一堵看不见的墙。
 *
 * 坐标是**像素**（地图 480×256，TILE=16），不是格坐标：装饰多为半格宽的笔触，
 * 用格坐标会取整到 16px 网格上，海浪、车辙这种细节就全糊成方块了。
 *
 * 美术纪律来自 `design/10_art_spec_opium.md`：只用 24 色、1px 硬边、无渐变、
 * 金黄只出现在旗帜装饰上。绘制实现在 `src/gfx/HumenDecor.ts`，这里是唯一数据源，
 * 测试 `tests/humenDecor.test.ts` 直接读它，不用启 Phaser。
 */

export const HUMEN_DECOR_ID = 'humen_opium' as const;

export type HumenDecorKind =
  /** 海面远处的木帆船 */
  | 'junk'
  /** 横向长浪纹 */
  | 'wave'
  /** 岸线湿沙的反光笔触 */
  | 'wetSand'
  /** 低矮竹篱（贴着不可走的岸线，不做碰撞） */
  | 'fence'
  /** 岸边销烟工棚，压在湿沙边界上，玩家走不到 */
  | 'shed'
  /** 工棚旁的旗幡（唯一允许用金黄的地方） */
  | 'flag'
  /** 石灰堆与麻袋 */
  | 'limeHeap'
  /** 木桶 */
  | 'barrel'
  /** 运烟土的车辙 */
  | 'cartTrack'
  /** 池沿外圈的灰渍 */
  | 'ashMark'
  /** 岸边低矮灌木（规格里的草绿三阶，只作地面点缀，不挡路） */
  | 'bush';

export interface HumenDecorPiece {
  kind: HumenDecorKind;
  /** 左上角 / 锚点的像素 x */
  x: number;
  /** 左上角 / 锚点的像素 y */
  y: number;
  /** wave / fence / cartTrack 的横向长度（px），其余件忽略 */
  span?: number;
}

/**
 * 位置避让清单（改动前先读）：
 * - 海面 y<48，玩家走不到，所以小船 / 浪纹 / 工棚都压在这一带；
 * - 行 3（y=48..63）是湿沙边界，竹篱贴着它画，不占可玩区；
 * - 池区 px x=240..352 / y=128..192，灰渍只在池沿**外侧**；
 * - 可交互物（8 只箱子、林则徐、出口、栈道）全部避开，详见 `humenDecor.test.ts`。
 */
export const HUMEN_DECOR_PIECES: readonly HumenDecorPiece[] = [
  // 海面：三条错开的浪脊，避免连成一整行亮线
  { kind: 'wave', x: 26, y: 12, span: 68 },
  { kind: 'wave', x: 214, y: 30, span: 76 },
  { kind: 'wave', x: 398, y: 9, span: 58 },
  // 两条小木船（远景剪影，不载人）
  { kind: 'junk', x: 112, y: 18 },
  { kind: 'junk', x: 372, y: 8 },
  // 岸线：湿沙反光 + 竹篱，全部在可玩区上沿
  { kind: 'wetSand', x: 18, y: 64, span: 76 },
  { kind: 'wetSand', x: 190, y: 68, span: 90 },
  { kind: 'wetSand', x: 344, y: 64, span: 76 },
  { kind: 'fence', x: 140, y: 58, span: 64 },
  { kind: 'fence', x: 300, y: 58, span: 72 },
  // 工棚和旗幡：底边压在行 3 的湿沙边界上，玩家不会走进去
  { kind: 'shed', x: 26, y: 40 },
  { kind: 'flag', x: 88, y: 38 },
  // 池区周边：石灰堆只在左右外侧，别盖住 obj_pool 的大长方体
  { kind: 'limeHeap', x: 200, y: 150 },
  { kind: 'limeHeap', x: 368, y: 146 },
  { kind: 'ashMark', x: 224, y: 116 },
  { kind: 'ashMark', x: 330, y: 196 },
  // 空地上的生活痕迹：木桶、车辙
  { kind: 'barrel', x: 198, y: 106 },
  { kind: 'barrel', x: 406, y: 198 },
  { kind: 'barrel', x: 42, y: 194 },
  { kind: 'cartTrack', x: 108, y: 136, span: 72 },
  { kind: 'cartTrack', x: 296, y: 208, span: 64 },
  // 草绿三阶灌木：贴岸线三丛、空地两丛，把通篇沙黄破开；低矮且无碰撞
  { kind: 'bush', x: 104, y: 62 },
  { kind: 'bush', x: 252, y: 62 },
  { kind: 'bush', x: 400, y: 62 },
  { kind: 'bush', x: 36, y: 204 },
  { kind: 'bush', x: 392, y: 220 },
];
