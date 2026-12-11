/**
 * 模板关卡的可玩性审计（v4.0 补）。
 *
 * 背景：`combatTemplates.test.ts` 锁的是「数据写了没有 / 场景接没接线」，
 * 但**模板的胜负条件是几何问题**，源码锁一个都测不到：
 *
 *   - 突围的终点线默认摆在 `地图宽 - 3 格`，如果那几列是海、是墙、或者从出生点
 *     根本走不到，玩家就会在倒计时里干耗到失败 —— 一个「关卡本身无解」的软锁；
 *   - 守点目标默认摆在出生点，落在墙里 / 水里就永远打不到也守不住；
 *   - 模板节点引用的地图不存在时，场景会静默 fallback，玩家看到的是上一张图。
 *
 * 这里统一走 `buildBlocking()`（和 `MapRenderer` 构造函数同一条装配），
 * 所以「测试说走得到」和「游戏里走得到」是同一份网格。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildBlocking } from '../src/core/collisionMode';
import { COLLISION_BORDER_ONLY, TILE } from '../src/core/constants';
import { isWaterCell, type TileStyle } from '../src/core/tileStyle';

const ROOT = process.cwd();
const MAP_DIR = join(ROOT, 'public', 'data', 'maps');

interface MapFile {
  id: string;
  width: number;
  height: number;
  tileset?: string;
  sky_rows?: number;
  spawn?: { x: number; y: number };
  tile_colors?: Record<string, string>;
  tile_styles?: Record<string, TileStyle>;
  layers: { name: string; data: number[][] }[];
}

interface NodeRow {
  id: string;
  type: string;
  map_ref?: string | null;
  params: Record<string, unknown>;
}

const maps = new Map<string, MapFile>();
for (const f of readdirSync(MAP_DIR).filter((n) => n.endsWith('.json'))) {
  const m = JSON.parse(readFileSync(join(MAP_DIR, f), 'utf8')) as MapFile;
  maps.set(m.id, m);
}

const nodes: NodeRow[] = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8'),
).nodes as NodeRow[];
const templated = nodes.filter((n) => n.type === 'combat' && n.params.template);

const groundOf = (m: MapFile): number[][] =>
  (m.layers.find((l) => l.name === 'ground') ?? m.layers[0]).data;
const solidOf = (m: MapFile): boolean[][] =>
  (m.layers.find((l) => l.name === 'collision') ?? m.layers[1]).data.map((r) => r.map((v) => v !== 0));

/** 与 `MapRenderer` 同一条装配：原因 → 封孤格 → 布尔网格 */
function runtimeGrid(m: MapFile): boolean[][] {
  const ground = groundOf(m);
  const lut = { tile_colors: m.tile_colors ?? {}, tile_styles: m.tile_styles };
  return buildBlocking(
    solidOf(m),
    COLLISION_BORDER_ONLY,
    m.sky_rows ?? 0,
    (x, y) => isWaterCell(lut, ground, x, y),
    m.spawn ?? { x: 0, y: 0 },
  ).block;
}

/** 从出生点 BFS（四邻接） */
function reachable(m: MapFile, block: boolean[][]): Set<string> {
  const rows = block.length;
  const cols = block[0].length;
  const sx = Number(m.spawn?.x ?? 0);
  const sy = Number(m.spawn?.y ?? 0);
  const seen = new Set<string>([`${sx},${sy}`]);
  const queue: [number, number][] = [[sx, sy]];
  while (queue.length > 0) {
    const [x, y] = queue.pop() as [number, number];
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (block[ny][nx]) continue;
      const key = `${nx},${ny}`;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

describe('模板关卡的可玩性（地图几何）', () => {
  it('模板节点引用的地图都存在', () => {
    const missing = templated.filter((n) => !n.map_ref || !maps.has(n.map_ref)).map((n) => `${n.id}→${n.map_ref}`);
    expect(missing, `这些模板关的地图找不到：${missing.join('、')}`).toEqual([]);
  });

  it('守点目标站在可走格上，而且走得到', () => {
    for (const n of templated.filter((x) => x.params.template === 'defend')) {
      const m = maps.get(n.map_ref as string) as MapFile;
      const block = runtimeGrid(m);
      const reach = reachable(m, block);
      const d = (n.params.defend ?? {}) as { x?: number; y?: number };
      const cx = d.x ?? Number(m.spawn?.x ?? 4);
      const cy = d.y ?? Number(m.spawn?.y ?? 8);
      expect(block[cy]?.[cx], `${n.id} 的守点 (${cx},${cy}) 在墙/水里`).toBe(false);
      expect(reach.has(`${cx},${cy}`), `${n.id} 的守点 (${cx},${cy}) 从出生点走不到`).toBe(true);
    }
  });

  it('突围的终点线真的冲得到（否则是「关卡无解」的软锁）', () => {
    for (const n of templated.filter((x) => x.params.template === 'breakout')) {
      const m = maps.get(n.map_ref as string) as MapFile;
      const block = runtimeGrid(m);
      const reach = reachable(m, block);
      const p = (n.params.breakout ?? {}) as { goal_x?: number };
      // 与 `LevelScene.setupBreakout()` 同一套换算：没写 goal_x 就是「地图宽 - 3 格」
      const goalX = p.goal_x !== undefined ? (p.goal_x + 0.5) * TILE : m.width * TILE - TILE * 3;
      const goalCol = Math.floor(goalX / TILE);
      // 判定用的是 `player.x >= goalX`，玩家中心落在一格里就是 (col + 0.5) * TILE
      const hits: string[] = [];
      for (const key of reach) {
        const [cx, cy] = key.split(',').map(Number);
        if ((cx + 0.5) * TILE >= goalX) hits.push(`(${cx},${cy})`);
        void cy;
      }
      expect(
        hits.length,
        `${n.id}（${m.id}）的终点线在 x=${goalX}（第 ${goalCol} 列），` +
          `但从出生点走不到任何一格中心 x ≥ 终点线的格子 —— 这一关冲不出去`,
      ).toBeGreaterThan(0);
    }
  });

  it('突围的终点线不贴着地图最右边的边框（留一格容差，别让玩家被空气墙卡住）', () => {
    for (const n of templated.filter((x) => x.params.template === 'breakout')) {
      const m = maps.get(n.map_ref as string) as MapFile;
      const p = (n.params.breakout ?? {}) as { goal_x?: number };
      const goalX = p.goal_x !== undefined ? (p.goal_x + 0.5) * TILE : m.width * TILE - TILE * 3;
      expect(goalX, `${n.id} 的终点线在地图外`).toBeLessThan(m.width * TILE - TILE);
    }
  });

  it('模板关的时限够跑完全程（按「最慢也要走到终点线」估一个下限）', () => {
    // 玩家基础速度在 core/constants 里；这里只做一个保守的下限估算：
    // 从出生点直线走到终点线的像素距离 ÷ 60px/s（留足战斗与绕路余量）。
    for (const n of templated.filter((x) => x.params.template === 'breakout')) {
      const m = maps.get(n.map_ref as string) as MapFile;
      const p = (n.params.breakout ?? {}) as { goal_x?: number; time_ms?: number };
      const goalX = p.goal_x !== undefined ? (p.goal_x + 0.5) * TILE : m.width * TILE - TILE * 3;
      const fromX = (Number(m.spawn?.x ?? 0) + 0.5) * TILE;
      const dist = Math.abs(goalX - fromX);
      const needMs = (dist / 60) * 1000;
      expect(p.time_ms ?? 0, `${n.id} 只给 ${p.time_ms}ms，直线 ${dist}px 就要 ${Math.round(needMs)}ms`).toBeGreaterThan(
        needMs * 2,
      );
    }
  });
});
