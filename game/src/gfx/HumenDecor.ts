/**
 * 虎门销烟地面装饰的像素绘制（v3.28）。
 *
 * 只往 `drawGround()` 烘好的那张 canvas 上画，depth 0，在一切人物 / 物件之下；
 * 这里画的任何东西都**不登记碰撞**（见 `core/humenDecor.ts` 的说明）。
 *
 * 美术纪律照 `design/10_art_spec_opium.md`：24 色盘内取色、1px 硬边、无渐变、
 * 金黄 #D4A840 只出现在旗幡装饰上。尺寸全是整数像素，不做缩放/抗锯齿。
 */

import { PALETTE } from '../core/constants';
import { HUMEN_DECOR_PIECES, type HumenDecorKind, type HumenDecorPiece } from '../core/humenDecor';

function css(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** 测试用：这份绘制实际用到的调色板颜色，必须全在 PALETTE 里 */
export const HUMEN_DECOR_COLORS = {
  ink: PALETTE.ink,
  brownDeep: PALETTE.brownDeep,
  brownDark: PALETTE.brownDark,
  brown: PALETTE.brown,
  sand: PALETTE.sand,
  cream: PALETTE.cream,
  paper: PALETTE.paper,
  indigo: PALETTE.indigo,
  blueLight: PALETTE.blueLight,
  greyPlum: PALETTE.greyPlum,
  greyLight: PALETTE.greyLight,
  red: PALETTE.red,
  star: PALETTE.star,
  greenDark: PALETTE.greenDark,
  green: PALETTE.green,
  greenLight: PALETTE.greenLight,
} as const;

type Ctx = CanvasRenderingContext2D;

function wave(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  const span = p.span ?? 48;
  ctx.fillStyle = css(PALETTE.indigo);
  ctx.fillRect(x, y + 6, span, 1);
  ctx.fillStyle = css(PALETTE.blueLight);
  ctx.fillRect(x + 3, y, Math.floor(span * 0.42), 1);
  ctx.fillRect(x + Math.floor(span * 0.56), y + 3, span - Math.floor(span * 0.56) - 2, 1);
  ctx.fillRect(x + 1, y + 1, 2, 1);
  ctx.fillRect(x + span - 4, y + 4, 2, 1);
}

function junk(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  // 水下暗影与船底：一条 1px 深墨把船体和海面分开
  ctx.fillStyle = css(PALETTE.indigo);
  ctx.fillRect(x + 2, y + 9, 24, 1);
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x + 4, y + 8, 20, 1);
  // 船体：三层阶梯，左上受光
  ctx.fillStyle = css(PALETTE.brownDark);
  ctx.fillRect(x + 3, y + 4, 21, 4);
  ctx.fillRect(x + 1, y + 5, 2, 2);
  ctx.fillRect(x + 24, y + 5, 2, 2);
  ctx.fillStyle = css(PALETTE.brown);
  ctx.fillRect(x + 5, y + 4, 16, 1);
  ctx.fillRect(x + 3, y + 6, 18, 1);
  // 桅杆 + 收起的三角帆
  ctx.fillStyle = css(PALETTE.brownDeep);
  ctx.fillRect(x + 13, y - 1, 1, 6);
  ctx.fillStyle = css(PALETTE.paper);
  ctx.fillRect(x + 14, y, 5, 1);
  ctx.fillRect(x + 14, y + 1, 7, 1);
  ctx.fillRect(x + 14, y + 2, 4, 1);
  ctx.fillStyle = css(PALETTE.cream);
  ctx.fillRect(x + 15, y + 3, 3, 1);
}

function wetSand(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  const span = p.span ?? 64;
  // 湿沙反光：4 段错开的短横笔，段间留白，绝不一整行铺满
  for (let i = 0; i < 4; i++) {
    const sx = x + i * Math.floor(span / 4);
    const len = 12 + ((i * 7) % 9);
    ctx.fillStyle = css(PALETTE.brown);
    ctx.fillRect(sx, y + (i % 2), len, 2);
    ctx.fillStyle = css(PALETTE.cream);
    ctx.fillRect(sx + 1, y + (i % 2), len - 3, 1);
  }
}

function fence(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  const span = p.span ?? 56;
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x, y + 10, span, 1);
  ctx.fillStyle = css(PALETTE.brownDark);
  ctx.fillRect(x, y + 2, span, 1);
  ctx.fillRect(x, y + 6, span, 1);
  for (let i = 0; i <= span; i += 12) {
    ctx.fillStyle = css(PALETTE.brownDeep);
    ctx.fillRect(x + i, y, 1, 10);
    ctx.fillStyle = css(PALETTE.cream);
    ctx.fillRect(x + i, y, 1, 1);
  }
}

function shed(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x + 2, y + 25, 48, 1);
  // 两根木柱
  ctx.fillStyle = css(PALETTE.brownDeep);
  ctx.fillRect(x + 7, y + 9, 2, 16);
  ctx.fillRect(x + 43, y + 9, 2, 16);
  // 茅草顶：五层收分，左上受光、右下压暗
  const rows: [number, number, number][] = [
    [0, 24, 5], [1, 18, 13], [3, 12, 25], [5, 6, 37], [7, 2, 45],
  ];
  for (const [dy, from, width] of rows) {
    ctx.fillStyle = css(PALETTE.brownDark);
    ctx.fillRect(x + from, y + dy, width, 2);
    ctx.fillStyle = css(PALETTE.sand);
    ctx.fillRect(x + from + 1, y + dy, width - 3, 1);
  }
  ctx.fillStyle = css(PALETTE.brownDeep);
  ctx.fillRect(x + 2, y + 9, 46, 1); // 屋檐墨线
  // 茅草扎痕：错开的短竖笔，避免屋顶变成光板
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = css(PALETTE.brown);
    ctx.fillRect(x + 10 + i * 9, y + 8, 1, 2);
  }
}

function flag(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  ctx.fillStyle = css(PALETTE.brownDeep);
  ctx.fillRect(x, y, 1, 26);
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x - 1, y + 26, 3, 1);
  ctx.fillStyle = css(PALETTE.star); // 旗顶铜饰：金黄只在这里出现
  ctx.fillRect(x, y - 1, 1, 1);
  ctx.fillStyle = css(PALETTE.red);
  ctx.fillRect(x + 1, y + 1, 10, 2);
  ctx.fillRect(x + 1, y + 3, 7, 2);
  ctx.fillRect(x + 1, y + 5, 4, 2);
  ctx.fillStyle = css(PALETTE.star);
  ctx.fillRect(x + 3, y + 2, 2, 1);
}

function limeHeap(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x + 1, y + 11, 19, 1);
  ctx.fillStyle = css(PALETTE.greyPlum);
  ctx.fillRect(x + 1, y + 8, 19, 3);
  ctx.fillStyle = css(PALETTE.greyLight);
  ctx.fillRect(x + 4, y + 5, 13, 3);
  ctx.fillStyle = css(PALETTE.paper);
  ctx.fillRect(x + 7, y + 2, 7, 3);
  // 两只麻袋，深褐收口 + 中石高光
  ctx.fillStyle = css(PALETTE.brownDark);
  ctx.fillRect(x + 21, y + 7, 6, 5);
  ctx.fillRect(x + 27, y + 8, 5, 4);
  ctx.fillStyle = css(PALETTE.greyPlum);
  ctx.fillRect(x + 22, y + 8, 3, 1);
}

function barrel(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x + 1, y, 7, 12);
  ctx.fillStyle = css(PALETTE.brown);
  ctx.fillRect(x + 2, y + 1, 5, 10);
  ctx.fillStyle = css(PALETTE.brownDark);
  ctx.fillRect(x + 2, y + 3, 5, 1);
  ctx.fillRect(x + 2, y + 8, 5, 1);
  ctx.fillRect(x + 4, y + 1, 1, 10);
  ctx.fillStyle = css(PALETTE.cream);
  ctx.fillRect(x + 2, y + 1, 1, 2);
}

function cartTrack(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  const span = p.span ?? 56;
  ctx.fillStyle = css(PALETTE.brownDark);
  ctx.fillRect(x, y, span, 1);
  ctx.fillRect(x, y + 7, span, 1);
  for (let i = 6; i < span; i += 16) {
    ctx.fillRect(x + i, y + 1, 1, 6);
  }
  ctx.fillStyle = css(PALETTE.sand);
  ctx.fillRect(x, y + 8, span, 1);
}

function ashMark(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  // 四簇灰渍，每簇至少 2px 宽：散开的单像素会变成规格里禁止的「脏点」
  const dots: [number, number, number][] = [
    [0, 0, 4], [9, 2, 3], [-6, 5, 3], [4, 7, 4],
  ];
  for (const [dx, dy, len] of dots) {
    ctx.fillStyle = css(PALETTE.greyPlum);
    ctx.fillRect(x + dx, y + dy + 1, len, 1);
    ctx.fillStyle = css(PALETTE.paper);
    ctx.fillRect(x + dx + 1, y + dy, len - 1, 1);
  }
}

function bush(ctx: Ctx, p: HumenDecorPiece): void {
  const { x, y } = p;
  ctx.fillStyle = css(PALETTE.ink);
  ctx.fillRect(x + 2, y + 9, 11, 1);
  ctx.fillStyle = css(PALETTE.greenDark);
  ctx.fillRect(x + 2, y + 4, 11, 5);
  ctx.fillRect(x + 4, y + 2, 7, 3);
  ctx.fillStyle = css(PALETTE.green);
  ctx.fillRect(x + 3, y + 5, 8, 3);
  ctx.fillRect(x + 5, y + 3, 5, 2);
  ctx.fillStyle = css(PALETTE.greenLight);
  ctx.fillRect(x + 5, y + 4, 3, 1);
  ctx.fillRect(x + 9, y + 6, 2, 1);
}

const PAINTERS: Record<HumenDecorKind, (ctx: Ctx, p: HumenDecorPiece) => void> = {
  junk, wave, wetSand, fence, shed, flag, limeHeap, barrel, cartTrack, ashMark, bush,
};

/** 把整套装饰画进地面纹理；调用方在 `drawGround()` 铺完瓦片之后调一次。 */
export function paintHumenDecor(ctx: Ctx): void {
  for (const piece of HUMEN_DECOR_PIECES) PAINTERS[piece.kind](ctx, piece);
}
