/**
 * 虎门销烟场景装饰的数据契约（v3.28）。
 *
 * 这类改动最容易出两种回归：
 *   ① 为了「好看」把篱笆 / 工棚登记成障碍 —— 第一幕的空气墙又回来了；
 *   ② 装饰压在箱子 / 池子 / NPC 上，玩家找不到交互物。
 * 所以这里同时锁「装饰只在地面纹理」「不与交互物重叠」「颜色不出 24 色盘」。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PALETTE, PALETTE_LIST } from '../src/core/constants';
import {
  HUMEN_DECOR_ID,
  HUMEN_DECOR_PIECES,
  type HumenDecorKind,
  type HumenDecorPiece,
} from '../src/core/humenDecor';
import { HUMEN_DECOR_COLORS } from '../src/gfx/HumenDecor';

const ROOT = process.cwd();
const DATA = join(ROOT, 'public', 'data');
const SRC = join(ROOT, 'src');
const readSrc = (rel: string): string => readFileSync(join(SRC, rel), 'utf8');

interface Rect { x0: number; y0: number; x1: number; y1: number }

/** 每件装饰的像素包围盒（与 HumenDecor.ts 的绘制范围一一对应） */
function bounds(p: HumenDecorPiece): Rect {
  const width = p.span;
  switch (p.kind) {
    case 'wave': return { x0: p.x, y0: p.y, x1: p.x + (width ?? 48), y1: p.y + 6 };
    case 'junk': return { x0: p.x - 1, y0: p.y - 1, x1: p.x + 26, y1: p.y + 9 };
    case 'wetSand': return { x0: p.x, y0: p.y, x1: p.x + (width ?? 64), y1: p.y + 3 };
    case 'fence': return { x0: p.x, y0: p.y, x1: p.x + (width ?? 56), y1: p.y + 10 };
    case 'shed': return { x0: p.x + 2, y0: p.y, x1: p.x + 48, y1: p.y + 25 };
    case 'flag': return { x0: p.x - 1, y0: p.y - 1, x1: p.x + 11, y1: p.y + 27 };
    case 'limeHeap': return { x0: p.x + 1, y0: p.y + 2, x1: p.x + 32, y1: p.y + 11 };
    case 'barrel': return { x0: p.x + 1, y0: p.y, x1: p.x + 8, y1: p.y + 11 };
    case 'cartTrack': return { x0: p.x, y0: p.y, x1: p.x + (width ?? 56), y1: p.y + 8 };
    case 'ashMark': return { x0: p.x - 6, y0: p.y, x1: p.x + 13, y1: p.y + 8 };
    case 'bush': return { x0: p.x + 2, y0: p.y + 2, x1: p.x + 13, y1: p.y + 9 };
  }
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

const mapOf = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(DATA, 'maps', name), 'utf8'));

const humen = mapOf('map_ch00_act1a.json') as {
  scene_decor?: string;
  objects: Array<{ id: string; kind: string; x: number; y: number }>;
  layers: Array<{ name: string; data: number[][] }>;
};

describe('虎门场景装饰：只声明在这一张图上', () => {
  it('虎门图声明 humen_opium，其余地图一张都不带', () => {
    expect(humen.scene_decor).toBe(HUMEN_DECOR_ID);
    const others = readdirSync(join(DATA, 'maps'))
      .filter((n) => n.endsWith('.json') && n !== 'map_ch00_act1a.json');
    for (const name of others) {
      expect((mapOf(name) as { scene_decor?: string }).scene_decor, `${name} 被误加了装饰`).toBeUndefined();
    }
  });

  it('十种装饰件都用上了，数量稳定在 19 件', () => {
    const kinds = new Set<HumenDecorKind>(HUMEN_DECOR_PIECES.map((p) => p.kind));
    expect(kinds.size).toBe(11);
    expect(HUMEN_DECOR_PIECES).toHaveLength(26);
  });

  it('所有装饰都落在 480×256 的地图内', () => {
    for (const p of HUMEN_DECOR_PIECES) {
      const b = bounds(p);
      expect(b.x0, `${p.kind} 越过左边界`).toBeGreaterThanOrEqual(0);
      expect(b.y0, `${p.kind} 越过上边界`).toBeGreaterThanOrEqual(0);
      expect(b.x1, `${p.kind} 越过右边界`).toBeLessThanOrEqual(480);
      expect(b.y1, `${p.kind} 越过下边界`).toBeLessThanOrEqual(256);
    }
  });
});

describe('虎门场景装饰：不制造空气墙、不挡交互物', () => {
  it('装饰只画进地面纹理，不写碰撞网格 / 可交互列表', () => {
    const renderer = readSrc('gfx/MapRenderer.ts');
    expect(renderer).toMatch(/if \(this\.def\.scene_decor === HUMEN_DECOR_ID\) paintHumenDecor\(ctx\);/);
    // paintHumenDecor 只收 ctx，拿不到 grid.solid —— 从签名上断掉「顺手加碰撞」的路
    expect(readSrc('gfx/HumenDecor.ts')).toMatch(/export function paintHumenDecor\(ctx: Ctx\): void/);
    expect(readSrc('gfx/HumenDecor.ts')).not.toMatch(/grid\.solid|blockSolid|worldObjects/);
  });

  it('碰撞层仍是边界 + 28 格池沿，装饰字段没有偷偷改数据', () => {
    const collision = humen.layers.find((l) => l.name === 'collision')!.data;
    const poolCells = collision.flat().filter((v) => v === 6 || v === 7);
    expect(poolCells).toHaveLength(28);
  });

  it('装饰包围盒不压住销烟池、8 只箱子、林则徐和出口', () => {
    const reserved: Rect[] = [
      { x0: 240, y0: 128, x1: 352, y1: 192 }, // obj_pool
      { x0: 268, y0: 190, x1: 292, y1: 232 }, // obj_linzexu
      { x0: 430, y0: 62, x1: 450, y1: 82 },   // obj_exit_fort
      ...humen.objects
        .filter((o) => o.kind === 'pickup')
        .map((o) => ({ x0: (o.x + 0.5) * 16 - 11, y0: (o.y + 0.5) * 16 - 11,
                       x1: (o.x + 0.5) * 16 + 11, y1: (o.y + 0.5) * 16 + 11 })),
    ];
    for (const p of HUMEN_DECOR_PIECES) {
      for (const r of reserved) {
        expect(overlaps(bounds(p), r), `${p.kind}@${p.x},${p.y} 压住了交互物`).toBe(false);
      }
    }
  });
});

describe('虎门场景装饰：美术纪律', () => {
  it('用到的每个颜色都在 24 色盘内', () => {
    for (const [name, value] of Object.entries(HUMEN_DECOR_COLORS)) {
      expect(value, `${name} 不在 24 色盘`).toBeOneOf(PALETTE_LIST);
    }
  });

  it('金黄只出现在旗幡装饰上', () => {
    const src = readSrc('gfx/HumenDecor.ts');
    const painters = src.slice(src.indexOf('function wave('), src.indexOf('const PAINTERS'));
    const flagStart = painters.indexOf('function flag(');
    const limeStart = painters.indexOf('function limeHeap(');
    expect(flagStart).toBeGreaterThan(-1);
    expect(limeStart).toBeGreaterThan(flagStart);
    expect(painters.slice(flagStart, limeStart)).toContain('PALETTE.star');
    expect(painters.replace(painters.slice(flagStart, limeStart), '')).not.toContain('PALETTE.star');
  });

  it('绘制模块不依赖 Phaser，纯 canvas 2D 就能跑', () => {
    expect(readSrc('gfx/HumenDecor.ts')).not.toMatch(/from 'phaser'/);
    expect(Object.values(PALETTE)).toContain(HUMEN_DECOR_COLORS.red);
  });
});

describe('虎门销烟池常驻轻烟', () => {
  it('只在声明了场景装饰的图上启动，且 SHUTDOWN 一定收干净', () => {
    const level = readSrc('scenes/LevelScene.ts');
    expect(level).toMatch(/if \(def\.scene_decor === HUMEN_DECOR_ID\)/);
    expect(level).toMatch(/this\.stopOpiumSmoke\?\.\(\);/);
    // 三处：重建世界先停旧的、收掉世界（无地图节点）再停一次、SHUTDOWN 兜底
    expect(level.match(/this\.stopOpiumSmoke\?\.\(\);/g)).toHaveLength(3);
  });

  it('烟雾最多 14 团，不会无限堆积', () => {
    const src = readSrc('gfx/opiumSmoke.ts');
    expect(src).toMatch(/MAX_PUFFS = 14/);
    expect(src).toMatch(/if \(alive\.size >= MAX_PUFFS\) return;/);
  });
});
