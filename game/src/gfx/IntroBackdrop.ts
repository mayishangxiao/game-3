/**
 * 战斗开场卡的情境底图（v3.7）——陆战的「地点感」+ 统一的暗场文字区。
 *
 * 甲方给的截图里，1851 年金田村那张开场卡后面是**海战图**（远处一排炮舰、黑烟、
 * 海面浪花），地点写着「广西桂平 · 金田村」。这是 `backdropImage()` 的老账：
 * 它只有一张 `bg_sea_red`（虎门海战的黄昏海面），所有战役都往上套。
 * 同一张图还带来第二个毛病——文字块（y=110..242）正好压在浪花与红天光上，
 * 13px 的「我 / 敌 / 差距」在波光里读得很吃力。
 *
 * 这里按「这一关打的是哪儿」画一张 30×16 逻辑尺寸的底图，画面自上而下四层：
 *
 *   L0 天光带  y 0..96    六段硬边色阶（ink → night → plumDark → plumMid →
 *                        plumLight → greyPlum），黄昏而非夜色：最靠地平线的
 *                        6px 是「落日把天边漂白」的灰紫，剪影压在这层上最清楚。
 *                        标题（y18）仍落在最暗的两段上，金字压得住。
 *   L1 天际线  y 78..96   两岸/屋脊剪影 + 地平线余晖。**高的地标只放左右两侧**
 *                        （x<130 或 x>350），把中间让给「1851 年 1 月 11 日」
 *                        与「广西桂平 · 金田起义」这两行居中文字（v3.8.1 把地点行
 *                        从村名改成事件名，位置与字号没动）。
 *   L2 暗场    y 96..244  背光的地面 / 街面，只留极淡的横向纹理（alpha ≤ 0.18）。
 *                        这一整条是**文字安全区**：不放松散的高对比细节。
 *   L3 前景带  y 244..270 近处地面 + 草簇 / 砖缝，给卡片收个底边。
 *
 * 全部色号取自 24 色盘（`core/constants.PALETTE`），像素风一律硬边、不用 CSS 渐变。
 * 与 `Backdrop.ts` 的分工：那边是**战场上**的远景条与海战全景，这边只服务开场卡。
 *
 * **v3.11 起五类地方全部走位图**：`ART_BACKDROPS` 里五项齐全（village / city / fall /
 * alley / yamen），全部由 `tools/gen_intro_geo.py` 用项目 24 色盘**纯几何**生成 ——
 * 圆（月 / 灯笼 / 人头 / 树冠）、方（门窗 / 台阶 / 沙袋）、三角 / 梯形（屋顶 / 山峰 /
 * 草垛 / 火焰）、线（旗杆 / 栅栏 / 田埂 / 石板缝），一块纹理都没有。
 * 铺完图立刻 `paintArtDim()` 把文字安全区逐行压暗到 0.45（曲线在 `core/introCard`）。
 *
 * 下面那五支剪影画笔（`drawVillage/drawCity/drawFall/drawAlley/drawYamen`）**保留**：
 * 任何一张位图加载失败都回落到它，不会白屏，也不再出现「五张卡风格断层」。
 */

import Phaser from 'phaser';
import { BG_TEX, PALETTE, VIEW_H, VIEW_W } from '../core/constants';
import { INTRO_LAYOUT, artDimAt, scrimAlphaAt, type IntroKind } from '../core/introCard';
import { markPixel } from './PixelArt';

function hex(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** 一块横向色带（硬边，像素风不用渐变） */
function band(ctx: CanvasRenderingContext2D, y0: number, y1: number, color: number, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = hex(color);
  ctx.fillRect(0, y0, VIEW_W, y1 - y0);
  ctx.globalAlpha = 1;
}

/** 由一组 [x,y] 连成的实心山脊 / 屋脊剪影，底边自动封到 baseY */
function ridge(
  ctx: CanvasRenderingContext2D,
  points: Array<[number, number]>,
  baseY: number,
  color: number,
  alpha = 1,
): void {
  if (points.length < 2) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = hex(color);
  ctx.beginPath();
  ctx.moveTo(points[0][0], baseY);
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.lineTo(points[points.length - 1][0], baseY);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** 硬边矩形（像素块的通用口子） */
function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = hex(color);
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
}

/** 烟柱：小团叠大团往上飘，末端淡出（不能画成大圆饼，会像气球） */
function plume(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  w: number,
  hgt: number,
  alpha = 0.5,
): void {
  // 14 团、横向只推 0.4w、半径几乎不长：团一散开就不是烟柱而是蘑菇云
  // （天光调亮之后尤其明显 —— 半透明的团压在亮天上会变成两个浅色穹顶）
  const steps = 14;
  const top = INTRO_LAYOUT.silhouetteTop;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const cy = baseY - hgt * t;
    // 烟飘进标题区就停 —— 淡色圆斑压在「1851 年 1 月 11 日」后面极难看
    if (cy < top) break;
    const r = w * 0.26 * (0.85 + t * 0.5);
    ctx.globalAlpha = alpha * (1 - t * 0.9);
    // 只用 ink / plumDark：greyPlum 的团在亮天上会变成一颗颗浅色泡泡
    ctx.fillStyle = hex(i < 4 ? PALETTE.ink : PALETTE.plumDark);
    ctx.beginPath();
    ctx.ellipse(x + t * w * 0.4 + (i % 2 ? 1 : -1), cy, r, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** 一点火 / 一盏灯：红橙三角 + 亮黄核心 + 一圈很淡的光晕 */
function ember(ctx: CanvasRenderingContext2D, x: number, baseY: number, size = 5, halo = 9): void {
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = hex(PALETTE.red);
  ctx.beginPath();
  ctx.arc(x, baseY - 2, halo, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  box(ctx, x - 1, baseY - size, 2, size, PALETTE.red, 1);
  box(ctx, x - 1, baseY - size, 2, 2, PALETTE.star, 1);
}

/** 一棵背光的树：一截干 + 三个错落的冠团 */
function tree(ctx: CanvasRenderingContext2D, x: number, baseY: number, h: number, color: number): void {
  box(ctx, x, baseY - h, 2, h, color, 1);
  // 冠必须是一簇：单团 + 一根杆在亮天光前就是个棒棒糖，远看像蘑菇
  ctx.fillStyle = hex(color);
  for (const [ox, oy, rx, ry] of [
    [-5, 4, 6, 5],
    [1, -1, 7, 6],
    [6, 5, 5, 4],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(x + 1 + ox, baseY - h + oy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 远处那层山的公共底：全宽低丘，中间压平，不抢标题 */
function farHills(ctx: CanvasRenderingContext2D, baseY: number, peaks: Array<[number, number]>): void {
  ridge(ctx, [[0, baseY - 4], ...peaks, [VIEW_W, baseY - 4]], baseY, PALETTE.plumDark, 0.85);
}

/** 广西桂平 · 金田村：丘陵、村舍、田埂、一支火把 */
function drawVillage(ctx: CanvasRenderingContext2D, baseY: number): void {
  farHills(ctx, baseY, [
    [70, baseY - 14],
    [120, baseY - 8],
    [200, baseY - 6],
    [280, baseY - 5],
    [360, baseY - 12],
    [430, baseY - 7],
  ]);
  // 近一层山脊：两侧高、中间低，把中央让给标题
  ridge(
    ctx,
    [
      [0, baseY - 16],
      [52, baseY - 20],
      [104, baseY - 11],
      [136, baseY - 4],
      [344, baseY - 4],
      [382, baseY - 12],
      [428, baseY - 22],
      [VIEW_W, baseY - 15],
    ],
    baseY,
    PALETTE.night,
    1,
  );
  // 村舍：坡顶 + 泥墙（左侧两组、右侧一组，中间不摆）
  for (const [x, w, h] of [
    [40, 34, 12],
    [84, 26, 9],
    [372, 30, 10],
  ] as const) {
    box(ctx, x, baseY - h, w, h, PALETTE.ink, 1);
    ridge(
      ctx,
      [
        [x - 4, baseY - h],
        [x + w / 2, baseY - h - 7],
        [x + w + 4, baseY - h],
      ],
      baseY - h,
      PALETTE.ink,
      1,
    );
    // 窗：一点暖黄，读作「屋里有人」
    box(ctx, x + w / 2 - 2, baseY - h + 3, 3, 3, PALETTE.star, 0.85);
  }
  // 两侧的梯田台阶：三级矮台，别画成亮线（1px 亮线远看像划痕）
  for (let i = 0; i < 3; i++) {
    box(ctx, 6, baseY - 3 - i * 4, 88 - i * 10, 2, PALETTE.ink, 0.55);
    box(ctx, 366 + i * 10, baseY - 3 - i * 4, 88 - i * 10, 2, PALETTE.ink, 0.55);
  }
  tree(ctx, 126, baseY, 16, PALETTE.ink);
  tree(ctx, 352, baseY, 13, PALETTE.ink);
  tree(ctx, 424, baseY, 18, PALETTE.ink);
  // 金田村团营的火把（唯一的高光点，放在右侧偏外）
  ember(ctx, 404, baseY, 6, 16);
  plume(ctx, 406, baseY - 6, 9, 30, 0.32);
}

/** 天京 · 天王府 / 东王府：城墙垛口 + 门楼 + 灯笼 */
function drawCity(ctx: CanvasRenderingContext2D, baseY: number): void {
  farHills(ctx, baseY, [
    [60, baseY - 10],
    [150, baseY - 6],
    [330, baseY - 6],
    [420, baseY - 11],
  ]);
  // 城墙主体（night）+ 垛口与门楼（ink）：两级暗部叠起来才有「墙」的厚度
  box(ctx, 0, baseY - 12, VIEW_W, 12, PALETTE.night, 1);
  // 垛口
  for (let x = 0; x < VIEW_W; x += 12) box(ctx, x, baseY - 15, 7, 3, PALETTE.ink, 1);
  // 门楼（左右各一座，中间留空）
  for (const [cx, w, roofH] of [
    [86, 60, 14],
    [392, 56, 12],
  ] as const) {
    box(ctx, cx - w / 2, baseY - 30, w, 16, PALETTE.ink, 1);
    ridge(
      ctx,
      [
        [cx - w / 2 - 8, baseY - 30],
        [cx - w / 2 + 6, baseY - 30 - roofH],
        [cx + w / 2 - 6, baseY - 30 - roofH],
        [cx + w / 2 + 8, baseY - 30],
      ],
      baseY - 30,
      PALETTE.ink,
      1,
    );
    // 灯笼
    box(ctx, cx - w / 2 + 8, baseY - 22, 3, 4, PALETTE.redBright, 0.95);
    box(ctx, cx + w / 2 - 11, baseY - 22, 3, 4, PALETTE.redBright, 0.95);
  }
  // 城头两点火把
  ember(ctx, 176, baseY - 15, 4, 10);
  ember(ctx, 306, baseY - 15, 4, 10);
}

/** 1864 天京城破：带垛口的城墙、中间豁开的缺口、缺口里的火与烟 */
function drawFall(ctx: CanvasRenderingContext2D, baseY: number): void {
  const gapL = 208;
  const gapR = 276;

  // 城墙本体：night（比天空暗、比前景亮）。断口是**陡的**——缓坡读成「两座土丘夹一条谷」，
  // 陡下来才像一段被轰开的墙。
  ridge(
    ctx,
    [
      [0, baseY - 20],
      [gapL - 7, baseY - 20],
      [gapL - 1, baseY - 12],
      [gapL + 1, baseY - 3],
    ],
    baseY,
    PALETTE.night,
    1,
  );
  ridge(
    ctx,
    [
      [gapR - 1, baseY - 3],
      [gapR + 1, baseY - 12],
      [gapR + 7, baseY - 20],
      [VIEW_W, baseY - 20],
    ],
    baseY,
    PALETTE.night,
    1,
  );
  // 垛口：只在两段平整的墙头上，缺口处不能有
  for (const [x0, x1] of [
    [0, gapL - 9],
    [gapR + 9, VIEW_W],
  ] as const) {
    for (let x = x0; x < x1; x += 12) box(ctx, x, baseY - 24, 7, 5, PALETTE.ink, 1);
  }
  // 缺口背后不是亮天光，是**烧起来的天**：暖红从地平线往上淡出成烟紫。
  // 直接让天光透过去，缺口会读成一个发亮的门洞；盖一块平的暗板又是挡板。
  // 四条硬边色阶（像素风的渐变）由下往上：红 → 暗红 → 烟紫 → 融进天光。
  const gapW = gapR - gapL - 2;
  for (let i = 0; i < 4; i++) {
    box(
      ctx,
      gapL + 1,
      baseY - 4 - i * 5,
      gapW,
      5,
      i < 2 ? PALETTE.redDark : PALETTE.plumDark,
      0.45 - i * 0.1,
    );
  }
  // 缺口里的碎石堆
  for (let i = 0; i < 16; i++) {
    const x = gapL + ((i * 37) % (gapR - gapL));
    const h = 2 + ((i * 13) % 5);
    box(ctx, x, baseY - h, 4, h, PALETTE.ink, 1);
  }
  // 火：缺口中央最大，两侧各一小堆；火光顺带把墙根染红
  ember(ctx, (gapL + gapR) / 2, baseY - 2, 9, 18);
  ember(ctx, gapL + 10, baseY - 1, 5, 12);
  ember(ctx, gapR - 12, baseY - 1, 6, 13);
  box(ctx, gapL - 22, baseY - 7, 5, 7, PALETTE.redDark, 0.22);
  box(ctx, gapR + 16, baseY - 7, 5, 7, PALETTE.redDark, 0.22);
  // 烟：两缕细的，贴着火苗往上。宽 18 时团半径到 7px，两团叠起来像一只蘑菇
  plume(ctx, (gapL + gapR) / 2 + 2, baseY - 8, 10, 30, 0.55);
  plume(ctx, (gapL + gapR) / 2 - 13, baseY - 6, 8, 22, 0.4);
}

/** 1898 北京 · 南海会馆外：灰瓦屋脊连绵 + 一座门楼 + 两盏灯笼 */
function drawAlley(ctx: CanvasRenderingContext2D, baseY: number): void {
  // 远处的屋脊（第二层瓦顶）
  ridge(
    ctx,
    [
      [0, baseY - 8],
      [70, baseY - 8],
      [70, baseY - 14],
      [230, baseY - 14],
      [230, baseY - 9],
      [300, baseY - 9],
      [300, baseY - 13],
      [VIEW_W, baseY - 13],
    ],
    baseY,
    PALETTE.plumDark,
    0.9,
  );
  // 近处的一排瓦顶：起脊 + 瓦垄
  ridge(
    ctx,
    [
      [0, baseY - 6],
      [40, baseY - 16],
      [250, baseY - 16],
      [290, baseY - 6],
      [330, baseY - 6],
      [372, baseY - 15],
      [VIEW_W, baseY - 15],
    ],
    baseY,
    PALETTE.ink,
    1,
  );
  for (let x = 6; x < VIEW_W; x += 9) box(ctx, x, baseY - 15, 1, 9, PALETTE.night, 0.55);
  // 会馆门楼：只放在左侧（x 54..126），中间/右侧留白给标题与地点。
  // 立面比屋顶亮一档（night vs ink），否则整座门楼糊成一块黑
  box(ctx, 54, baseY - 26, 72, 20, PALETTE.night, 1);
  ridge(
    ctx,
    [
      [44, baseY - 26],
      [60, baseY - 38],
      [120, baseY - 38],
      [136, baseY - 26],
    ],
    baseY - 26,
    PALETTE.ink,
    1,
  );
  // 门洞 + 两盏灯笼
  box(ctx, 80, baseY - 18, 20, 12, PALETTE.brownDeep, 1);
  box(ctx, 64, baseY - 20, 4, 5, PALETTE.redBright, 0.95);
  box(ctx, 112, baseY - 20, 4, 5, PALETTE.redBright, 0.95);
  // 右侧那棵槐树压住构图
  tree(ctx, 402, baseY, 22, PALETTE.ink);
}

/** 1911 武昌 · 总督衙门：院墙、门柱、石狮、街垒、煤气路灯 */
function drawYamen(ctx: CanvasRenderingContext2D, baseY: number): void {
  farHills(ctx, baseY, [
    [100, baseY - 8],
    [240, baseY - 5],
    [380, baseY - 9],
  ]);
  // 院墙（night）——门柱、石狮、沙袋都用 ink，压在墙上才看得出轮廓
  box(ctx, 0, baseY - 14, VIEW_W, 14, PALETTE.night, 1);
  box(ctx, 0, baseY - 16, VIEW_W, 2, PALETTE.plumDark, 1);
  // 衙门门楼：左侧，立柱 + 横梁 + 匾额
  box(ctx, 56, baseY - 34, 6, 20, PALETTE.ink, 1);
  box(ctx, 118, baseY - 34, 6, 20, PALETTE.ink, 1);
  box(ctx, 50, baseY - 38, 80, 5, PALETTE.ink, 1);
  box(ctx, 78, baseY - 34, 24, 8, PALETTE.brownDeep, 1);
  // 石狮（门前的剪影，个子矮，压在地平线上）
  ridge(
    ctx,
    [
      [138, baseY],
      [140, baseY - 9],
      [148, baseY - 11],
      [154, baseY - 6],
      [158, baseY],
    ],
    baseY,
    PALETTE.ink,
    1,
  );
  // 街垒沙袋：右侧一堆
  for (let i = 0; i < 5; i++) {
    const x = 292 + i * 14;
    const h = 5 + ((i * 5) % 4);
    box(ctx, x, baseY - h, 13, h, PALETTE.brownDark, 0.85);
  }
  // 煤气路灯（唯一高光）+ 新军旗
  box(ctx, 396, baseY - 30, 2, 30, PALETTE.ink, 1);
  ember(ctx, 397, baseY - 30, 5, 13);
  box(ctx, 430, baseY - 42, 2, 42, PALETTE.ink, 1);
  ridge(
    ctx,
    [
      [432, baseY - 42],
      [456, baseY - 38],
      [432, baseY - 30],
    ],
    baseY - 30,
    PALETTE.redDark,
    0.9,
  );
}

const PAINTERS: Record<Exclude<IntroKind, 'sea'>, (ctx: CanvasRenderingContext2D, baseY: number) => void> = {
  village: drawVillage,
  city: drawCity,
  fall: drawFall,
  alley: drawAlley,
  yamen: drawYamen,
};

/**
 * 已经有一整幅背景画的「地方」（v3.9）。
 *
 * 只有金田团营这张：甲方要求远景喀斯特峰林、中景数百乡民团营、近景黄泥路三层都要有，
 * 剪影画笔只能给轮廓，画不出「人的密集」。其余四类仍是剪影 —— 宁可少一张，
 * 也不要让九张卡里混进一两张写实图，风格会断层。
 *
 * 纹理由 `LevelScene.preload()` 按 `BG_TEX.introVillage` 加载；**缺图时这里返回 undefined
 * 的 artKey，自动回落 `drawVillage()`**（不发新图也不会白屏）。
 */
const ART_BACKDROPS: Partial<Record<IntroKind, string>> = {
  village: BG_TEX.introVillage,
  city: BG_TEX.introCity,
  fall: BG_TEX.introFall,
  alley: BG_TEX.introAlley,
  yamen: BG_TEX.introYamen,
};

/**
 * 位图背景的压暗（曲线读数在 `core/introCard.INTRO_ART_DIM_STOPS`，那边是纯数据，
 * 测试能直接断言数字；这里只负责按行刷上去）。
 */
function paintArtDim(ctx: CanvasRenderingContext2D): void {
  // 逐行 1px 硬边填充（像素风不叠渐变），和 `introScrimTexture` 同一套写法
  ctx.fillStyle = hex(PALETTE.ink);
  for (let y = 0; y < VIEW_H; y++) {
    ctx.globalAlpha = artDimAt(y);
    ctx.fillRect(0, y, VIEW_W, 1);
  }
  ctx.globalAlpha = 1;
}

/** 生成（或复用）某一种「地方」的底图纹理，返回纹理 key */
export function introBackdropTexture(scene: Phaser.Scene, kind: IntroKind): string {
  const key = `bg_intro_${kind}`;
  if (kind === 'sea' || scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, VIEW_W, VIEW_H);
  if (!tex) return key;
  const ctx = tex.getContext();
  const { horizon, groundTop } = INTRO_LAYOUT;

  // 先铺满一整块不透明的底色。
  // **不能省**：后面地平线余晖 / 暗角 / 云带都是半透明叠色，画在透明画布上得到的是
  // 「半透明的一层」而不是「暗一点的颜色」—— y=96..102 那条余晖带会变成一个 6px 的洞，
  // 把身下的地图（金田村那张是草绿）直接透出来，实拍是一条横贯全屏的橄榄色噪带。
  band(ctx, 0, VIEW_H, PALETTE.night);

  // v3.9：这一类「地方」已经有整幅背景画（金田团营），直接铺上来再压暗；
  // 没有就走下面的剪影画笔。底色必须先铺（图加载失败 / 尺寸不足时不留透明缝）。
  const artKey = ART_BACKDROPS[kind];
  if (artKey && scene.textures.exists(artKey)) {
    const src = scene.textures.get(artKey).getSourceImage() as unknown as CanvasImageSource;
    ctx.drawImage(src, 0, 0, VIEW_W, VIEW_H);
    paintArtDim(ctx);
    tex.refresh();
    return key;
  }

  // L0 天光带：黄昏六段硬边色阶 —— 越靠地平线越亮，剪影是纯墨色，天光得亮到能把它顶出来。
  // 顶上留 12px ink 收个边（没有它，整屏最上面一条会和屏幕边框糊在一起）；
  // 最靠地平线的 6px 是 greyPlum：落日把天边漂白的那一瞬间，剪影的锯齿全靠它读出来。
  band(ctx, 0, 12, PALETTE.ink);
  band(ctx, 12, 38, PALETTE.night);
  band(ctx, 38, 60, PALETTE.plumDark);
  band(ctx, 60, 78, PALETTE.plumMid);
  band(ctx, 78, 90, PALETTE.plumLight);
  band(ctx, 90, horizon, PALETTE.greyPlum);
  // 极淡的横向云带：高处冷灰、贴近地平线两条带落日红（黄昏的味道全在这两条上）
  for (let i = 0; i < 5; i++) {
    const w = 90 + ((i * 53) % 120);
    box(ctx, 20 + ((i * 97) % 300), 14 + i * 11, w, 1, PALETTE.greyPlum, 0.14);
  }
  for (const [cy, x0, w] of [
    [68, 30, 150],
    [73, 252, 176],
    [83, 86, 124],
    [88, 298, 152],
  ] as const) {
    box(ctx, x0, cy, w, 2, PALETTE.redSoft, 0.1);
  }
  // 落日余晖：贴地平线往上渗 6px 暖红。画在剪影**之前**，剪影仍旧压得住
  box(ctx, 0, horizon - 6, VIEW_W, 6, PALETTE.redDark, 0.12);

  // L1 天际线：剪影站在地平线上
  PAINTERS[kind](ctx, horizon);

  // 地平线余晖：一条亮线 + 往下渗的暖光
  box(ctx, 0, horizon, VIEW_W, 1, PALETTE.redSoft, 0.45);
  box(ctx, 0, horizon + 1, VIEW_W, 5, PALETTE.redDark, 0.18);

  // L2 暗场（文字安全区）：背光地面，只留极淡的横向纹理。
  // 地平线下方先留 8px 受光的 plumDark，把余晖接住（露天的地面总会沾一点落日），
  // 到 textTop 才压回 night —— 文字块那一整条必须是 night，否则 13px 的字读着发飘。
  // 交接处用 3 行递进（像素风的抖动）收，别留一条横贯全屏的硬边。
  band(ctx, horizon + 6, INTRO_LAYOUT.textTop - 3, PALETTE.plumDark);
  for (let i = 0; i < 3; i++) {
    box(ctx, 0, INTRO_LAYOUT.textTop - 3 + i, VIEW_W, 1, PALETTE.night, 0.35 + i * 0.3);
  }
  band(ctx, INTRO_LAYOUT.textTop, groundTop, PALETTE.night);
  for (let i = 0; i < 9; i++) {
    const y = horizon + 14 + i * 15;
    if (y > groundTop - 6) break;
    const x = (i * 61) % 240;
    box(ctx, x, y, 40 + ((i * 29) % 70), 1, PALETTE.plumDark, 0.18);
    box(ctx, x + 190, y + 5, 30 + ((i * 17) % 50), 1, PALETTE.plumDark, 0.14);
  }
  // 左右两侧各一条很淡的暗角，给文字块收边（不压中间）
  for (let i = 0; i < 14; i++) {
    box(ctx, i * 2, horizon, 2, groundTop - horizon, PALETTE.ink, 0.05);
    box(ctx, VIEW_W - 2 - i * 2, horizon, 2, groundTop - horizon, PALETTE.ink, 0.05);
  }

  // L3 前景带：近处地面 + 草簇 / 砖缝
  band(ctx, groundTop, VIEW_H, PALETTE.ink);
  box(ctx, 0, groundTop, VIEW_W, 1, PALETTE.plumDark, 0.55);
  for (let i = 0; i < 22; i++) {
    const x = (i * 47) % VIEW_W;
    const h = 2 + ((i * 7) % 3);
    box(ctx, x, groundTop + 4 + ((i * 11) % 18), 3, h, PALETTE.plumDark, 0.5);
  }

  tex.refresh();
  return key;
}

/** 铺满屏幕的底图（调用方自己加进容器） */
export function introBackdropImage(scene: Phaser.Scene, kind: IntroKind): Phaser.GameObjects.Image {
  return markPixel(scene.add.image(0, 0, introBackdropTexture(scene, kind)).setOrigin(0, 0));
}

/** 生成（或复用）文字遮罩：逐行 alpha 渐变，替代两块硬边压暗条 */
export function introScrimTexture(scene: Phaser.Scene, key = 'bg_intro_scrim'): string {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, VIEW_W, VIEW_H);
  if (!tex) return key;
  const ctx = tex.getContext();
  ctx.fillStyle = hex(PALETTE.ink);
  for (let y = 0; y < VIEW_H; y++) {
    ctx.globalAlpha = scrimAlphaAt(y);
    ctx.fillRect(0, y, VIEW_W, 1);
  }
  ctx.globalAlpha = 1;
  tex.refresh();
  return key;
}

export function introScrimImage(scene: Phaser.Scene): Phaser.GameObjects.Image {
  return markPixel(scene.add.image(0, 0, introScrimTexture(scene)).setOrigin(0, 0));
}
