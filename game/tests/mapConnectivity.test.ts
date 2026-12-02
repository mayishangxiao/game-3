/**
 * 地图可达性审计（v3.5 建立 / v3.22 改跑「有效阻挡」）。
 *
 * 甲方反馈「明明看得见一块地，走过去却进不去」——查下来是地图数据里有
 * **被墙完全围住的可走格**（`map_ch00_act4_beijing` 的 (16,3)、
 * `map_ch00_act5_wuchang` 右上角 (28,1)~(28,3)+(27,4)）。这些格子铺的还是
 * 街面色 `#6B6489`，视觉上就是「能走的地砖」，但四邻全实心，永远走不进去。
 *
 * **v3.22 换了审计对象**：以前 BFS 跑的是地图 JSON 里的 `collision` 层，而
 * v3.19 之后玩家读的是 `MapRenderer.blockSolid`（边框内随便走 + 水面例外 +
 * 孤格封口）。两张网格早就不是一回事了——审计一张没人用的网格，等于没审计。
 * 现在这里调 `buildBlocking()`，和 `MapRenderer` 构造函数里那一次**完全同一份**
 * 装配逻辑，所以「测试说能走」和「游戏里能走」不会再分家。
 *
 * 锁五件事，任何一条红了都说明数据或口径被改坏了：
 *  1. 出生点在可走格上、且不是水；
 *  2. 每个可走格都能从出生点 BFS 走到（不允许孤岛）；
 *  3. 画成水的格子一定走不进去（水没写进碰撞层 = 能踩着水走）；
 *  4. 关键门洞不得退化成 1 格宽——1 格门洞对 14px 脚盒只剩 2px 容差；
 *  5. 出口 / 拾取 / 交付 / NPC 的脚下一定是可走格，而且走得到。
 */

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildBlocking } from '../src/core/collisionMode';
import { COLLISION_BORDER_ONLY } from '../src/core/constants';
import { isWaterCell, type TileStyle } from '../src/core/tileStyle';

const ROOT = path.resolve(__dirname, '..');
const MAP_DIR = path.join(ROOT, 'public', 'data', 'maps');

interface MapFile {
  id: string;
  width: number;
  height: number;
  tileset?: string;
  sky_rows?: number;
  spawn?: { x: number; y: number };
  tile_colors?: Record<string, string>;
  tile_styles?: Record<string, TileStyle>;
  layers: { name: string; collidable?: boolean; data: number[][] }[];
  objects?: { id: string; kind: string; x: number; y: number }[];
  triggers?: { x: number; y: number; w: number; h: number }[];
}

function loadMaps(): MapFile[] {
  return fs
    .readdirSync(MAP_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(MAP_DIR, f), 'utf8')) as MapFile)
    .filter((m) => Array.isArray(m.layers) && m.layers.length >= 2);
}

function collisionOf(m: MapFile): number[][] {
  const layer = m.layers.find((l) => l.name === 'collision') ?? m.layers[1];
  return layer.data;
}

function groundOf(m: MapFile): number[][] {
  return (m.layers.find((l) => l.name === 'ground') ?? m.layers[0]).data;
}

/** 碰撞层是 0/1 也可能带物件编号（老地图 2..7），统一归一成布尔 */
function solidOf(m: MapFile): boolean[][] {
  return collisionOf(m).map((row) => row.map((v) => v !== 0));
}

/** 与 `MapRenderer` 同一条装配：原因 → 封孤格 → 布尔网格 */
function runtimeGrid(m: MapFile) {
  const ground = groundOf(m);
  const lut = { tile_colors: m.tile_colors ?? {}, tile_styles: m.tile_styles };
  return buildBlocking(
    solidOf(m),
    COLLISION_BORDER_ONLY,
    m.sky_rows ?? 0,
    (x, y) => isWaterCell(lut, ground, x, y),
    m.spawn ?? { x: 0, y: 0 },
  );
}

const maps = loadMaps();

/** 从出生点出发的可达集合（四邻接，越界算不可走） */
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

const waterAt = (m: MapFile, x: number, y: number): boolean =>
  isWaterCell({ tile_colors: m.tile_colors ?? {}, tile_styles: m.tile_styles }, groundOf(m), x, y);

describe('地图可达性（按运行时阻挡网格审计）', () => {
  it('地图数量与层结构正常（防止读空导致下面全部空转）', () => {
    expect(maps.length).toBeGreaterThanOrEqual(10);
    for (const m of maps) {
      expect(Array.isArray(m.layers)).toBe(true);
      const col = collisionOf(m);
      expect(col.length).toBeGreaterThan(0);
      expect(col[0].length).toBeGreaterThan(0);
      // 有效网格的尺寸必须和地图一致，否则 `isSolidAtTile` 会越界读到 undefined
      const r = runtimeGrid(m);
      expect(r.block.length).toBe(col.length);
      expect(r.block[0].length).toBe(col[0].length);
    }
  });

  it('布尔网格与原因网格同源（F2 叠层看到什么就该撞到什么）', () => {
    for (const m of maps) {
      const r = runtimeGrid(m);
      for (let y = 0; y < r.block.length; y++) {
        for (let x = 0; x < r.block[y].length; x++) {
          if (r.block[y][x] !== (r.reasons[y][x] !== null)) {
            throw new Error(`${m.id} 的 (${x},${y}) 布尔值与原因对不上`);
          }
        }
      }
    }
  });

  it('出生点必须落在可走格上，而且不能在水里', () => {
    const bad = maps.filter((m) => {
      const { block } = runtimeGrid(m);
      const sx = Number(m.spawn?.x ?? -1);
      const sy = Number(m.spawn?.y ?? -1);
      if (sy < 0 || sy >= block.length || sx < 0 || sx >= block[0].length) return true;
      if (block[sy][sx]) return true;
      return waterAt(m, sx, sy);
    });
    expect(bad.map((m) => m.id)).toEqual([]);
  });

  it('所有可走格都必须从出生点走到（不允许孤岛）', () => {
    const offenders: { id: string; count: number; sample: [number, number][] }[] = [];
    for (const m of maps) {
      const { block } = runtimeGrid(m);
      const seen = reachable(m, block);
      const unreachable: [number, number][] = [];
      for (let y = 0; y < block.length; y++) {
        for (let x = 0; x < block[y].length; x++) {
          if (!block[y][x] && !seen.has(`${x},${y}`)) unreachable.push([x, y]);
        }
      }
      if (unreachable.length > 0) {
        offenders.push({ id: m.id, count: unreachable.length, sample: unreachable.slice(0, 8) });
      }
    }
    // 报错信息里带坐标，改图时一眼能定位
    expect(offenders).toEqual([]);
  });

  it('画成水的格子一律走不进去（水没进碰撞层 = 能踩着水走）', () => {
    const leaked: { id: string; cells: [number, number][] }[] = [];
    for (const m of maps) {
      const { block } = runtimeGrid(m);
      const sky = m.sky_rows ?? 0;
      const bad: [number, number][] = [];
      for (let y = Math.max(1, sky); y < block.length - 1; y++) {
        for (let x = 1; x < block[y].length - 1; x++) {
          // 只查「画成水但画面里能站」的格子：边框与远景带另有口径
          if (waterAt(m, x, y) && !block[y][x]) bad.push([x, y]);
        }
      }
      if (bad.length > 0) leaked.push({ id: m.id, cells: bad.slice(0, 8) });
    }
    expect(leaked).toEqual([]);
  });

  it('关键门洞的对位容差 >= 4px（门洞宽 − 脚盒宽）', () => {
    const playerSrc = fs.readFileSync(path.join(ROOT, 'src', 'entities', 'Player.ts'), 'utf8');
    const footW = Number(/const FOOT_W = (\d+);/.exec(playerSrc)?.[1] ?? 0);
    expect(footW).toBeGreaterThan(0);
    // 图集里没有「宽门」瓦片（id 15 每格一扇小门），窄门只能靠收脚盒补容差
    expect(footW).toBeLessThanOrEqual(12);

    const m = maps.find((x) => x.id === 'map_ch00_tp_city') as MapFile;
    // 量的是**运行时**网格：数据里那排墙已经放开，门洞宽度要看玩家实际能过的宽度
    const { block } = runtimeGrid(m);
    let width = 0;
    for (let x = 18; x < block[6].length; x++) {
      if (!block[6][x]) width += 1;
      else if (width > 0) break;
    }
    expect(width).toBeGreaterThanOrEqual(1);
    // 1 格 = 16px；脚盒 12 → 容差 4px，玩家「对着门推」就能进
    expect(width * 16 - footW).toBeGreaterThanOrEqual(4);
  });

  it('出口 / 拾取 / 交付 / NPC 的脚下可走，而且走得到', () => {
    const missing: string[] = [];
    for (const m of maps) {
      const { block } = runtimeGrid(m);
      const seen = reachable(m, block);
      for (const o of m.objects ?? []) {
        if (!['exit', 'pickup', 'deposit', 'npc'].includes(o.kind)) continue;
        // 物件坐标可以是半格（销烟池 x=18,y=9.5 / 林则徐 13.5），取整再查格
        const ox = Math.floor(o.x);
        const oy = Math.floor(o.y);
        const inRange = oy >= 0 && oy < block.length && ox >= 0 && ox < block[0].length;
        if (!inRange || block[oy][ox]) missing.push(`${m.id} ${o.id}(${ox},${oy}) 站不住`);
        else if (!seen.has(`${ox},${oy}`)) missing.push(`${m.id} ${o.id}(${ox},${oy}) 走不到`);
      }
      // 触发区（传送口）整块都得站得住，否则玩家踩上去也触发不了
      for (const t of m.triggers ?? []) {
        for (let y = Math.floor(t.y); y < Math.floor(t.y + t.h); y++) {
          for (let x = Math.floor(t.x); x < Math.floor(t.x + t.w); x++) {
            if (y < 0 || y >= block.length || x < 0 || x >= block[0].length) continue;
            if (block[y][x]) missing.push(`${m.id} trigger(${x},${y}) 站不住`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('开关开着时：内部除了水和封口格一律能走（回滚成 false 时这条不适用）', () => {
    if (!COLLISION_BORDER_ONLY) return;
    for (const m of maps) {
      const { block, reasons } = runtimeGrid(m);
      const sky = m.sky_rows ?? 0;
      for (let y = Math.max(1, sky); y < block.length - 1; y++) {
        for (let x = 1; x < block[y].length - 1; x++) {
          // pocket 是「本来实心、又被水围死」的孤格（海里的货箱），封回去是对的
          if (reasons[y][x] === 'pocket') continue;
          if (block[y][x] && !waterAt(m, x, y)) {
            throw new Error(`${m.id} 的 (${x},${y}) 既不是水也不是边框，却还挡人`);
          }
        }
      }
    }
  });
});

describe('窄口对位的接线', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'entities', 'Player.ts'), 'utf8');

  it('moveWithCollision 里调了 fitNarrowPass（否则 1 格门洞又要靠运气）', () => {
    expect(src).toContain('fitNarrowPass(');
    expect(src).toContain("from '../core/narrowPass'");
  });

  it('吸附只做另一轴、不改被挡的那条轴（防止穿墙）', () => {
    const body = src.slice(src.indexOf('private moveWithCollision'));
    expect(body).toContain('this.rig.y += nudge');
    expect(body).toContain('this.rig.x += nudge');
    // 吸附不能反过来再推进被挡的轴
    expect(body).not.toMatch(/this\.rig\.x \+= nudge;[\s\S]{0,80}this\.rig\.x \+= dx/);
  });
});
