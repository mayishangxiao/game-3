/**
 * 地图边界与海面的数据锁 —— v3.4 起，v3.6 收口径。
 *
 * 甲方两次反馈的完整链路，别把结论搞反：
 *   - v3.4「走着走着突然不能动，看不出为什么」：`MapRenderer` 那圈描边的循环从
 *     `x=1 / y=max(1, sky_rows)` 起，**整圈外边框一格都不画**；而 `map_ch00_tp_city`
 *     的外圈瓦片和街面同为 `#6B6489`，单屏地图上就是一圈隐形墙。
 *   - v3.6「移除多余内容，只保留边框」：v3.4 改成「邻居是实心就画一条」之后，
 *     每栋房子 / 每段围墙 / 每块石头都被勾了一圈，整张图像被荧光笔描过，反而盖住美术。
 *
 * 现在 `core/mapEdge.ts → borderEdgeHints` 只算**可通行区域的外轮廓**（每列取最上/
 * 最下一格可走、每行取最左/最右一格可走）。本文件锁四件事：
 *   1. 极值法的几何口径（内部障碍不勾、外圈照画、`sky_rows` 不越界）；
 *   2. 真实地图上每条提示都真的落在轮廓上（朝外方向到边界全是实心）；
 *   3. **海面必须全部在碰撞层里**（角色不能下海），显示仍走瓦片原画；
 *   4. 地面瓦片不许「同一张图里既当可走又当实心」——那才是玩家眼里真正的伪装格。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  blockReasonAt,
  blocksProjectile,
  blockingGrid,
  borderOnlySolid,
  buildBlocking,
  reasonGrid,
  sealPockets,
} from '../src/core/collisionMode';
import { borderEdgeHints, type WalkEdge } from '../src/core/mapEdge';
import { isBlockingCell, styleOfTileId, type TileStyle } from '../src/core/tileStyle';
import { COLLISION_BORDER_ONLY } from '../src/core/constants';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const mapsDir = path.join(ROOT, 'public/data/maps');

type Layer = { name: string; collidable?: boolean; data: number[][] };
type MapDef = {
  id: string;
  tileset?: string;
  sky_rows?: number;
  width: number;
  height: number;
  layers: Layer[];
  objects?: { x: number; y: number }[];
  tile_colors?: Record<string, string>;
  tile_styles?: Record<string, TileStyle>;
};

function load(id: string): MapDef {
  return JSON.parse(fs.readFileSync(path.join(mapsDir, `${id}.json`), 'utf8')) as MapDef;
}

function allMaps(): MapDef[] {
  return fs
    .readdirSync(mapsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(mapsDir, f), 'utf8')) as MapDef)
    .filter((m) => Array.isArray(m.layers));
}

function ground(def: MapDef): number[][] {
  return def.layers.find((l) => l.name === 'ground')!.data;
}

function collision(def: MapDef): number[][] {
  return def.layers.find((l) => l.name === 'collision' && l.collidable)!.data;
}

function solidGrid(def: MapDef): boolean[][] {
  return collision(def).map((row) => row.map((v) => v !== 0));
}

/**
 * 这一格是不是海 —— 直接用运行时那条 `styleOfTileId`（v3.22）。
 *
 * 以前这里抄了一份色阶阈值 + 覆盖判断，两边各写一遍：渲染侧改了阈值、测试没跟，
 * 就会出现「测试说这是水、游戏说这块能走」。现在 `tile_styles` 真的会被读，
 * 测试也不再自带一套规则。
 */
function isSeaCell(def: MapDef, tile: number): boolean {
  return (
    styleOfTileId({ tile_colors: def.tile_colors ?? {}, tile_styles: def.tile_styles }, tile) === 'sea'
  );
}

/**
 * 「贴图上是实体边界、不可放开」——海或船舷（v3.29）。
 * 运行时 MapRenderer 走 core/tileStyle.ts → isBlockingCell()，这里同源，
 * 别再抄一份：否则「测试说能走、游戏说撞墙」。
 */
function isBlockingTileCell(def: MapDef, tile: number): boolean {
  return isBlockingCell(
    { tile_colors: def.tile_colors ?? {}, tile_styles: def.tile_styles },
    [[tile]],
    0,
    0,
  );
}

/**
 * 允许「同一瓦片既实心又可走」的白名单。
 *
 * 每条都必须写清为什么不算伪装格；`solid` 是登记时的格数，多一格就红——
 * 免得有人往这些区域里悄悄补一块同色空气墙。
 */
const AMBIGUOUS_ALLOW: { map: string; tile: number; solid: number; why: string }[] = [
  {
    map: 'map_ch00_act1a',
    tile: 1,
    solid: 28,
    why: '销烟池池底：28 格被 obj_pool（112×64）整块盖住，玩家看不到地面',
  },
  {
    map: 'map_ch00_tp_village',
    tile: 26,
    solid: 18,
    why: '只剩第 0/15 行**边框上**的竹丛（v3.16 已把第 1/14 行内部那 19 格清成可走：'
      + '它们在图集里 collidable=false，玩家看得见却撞得住，正是甲方报的「空气墙」）',
  },
];

const grid = (rows: string[]): boolean[][] => rows.map((r) => [...r].map((c) => c === '#'));

/** 一条提示指向的格：`up` 表示「上面那格是墙」，所以指向 (x, y-1) */
function aimedCell(h: WalkEdge): [number, number] {
  const dx = h.side === 'left' ? -1 : h.side === 'right' ? 1 : 0;
  const dy = h.side === 'up' ? -1 : h.side === 'down' ? 1 : 0;
  return [h.x + dx, h.y + dy];
}

describe('borderEdgeHints：只画可通行区域的外轮廓', () => {
  it('全实心不画；全可走时只有外框 12 条，中间那条格一条线都没有', () => {
    expect(borderEdgeHints(grid(['###', '###', '###']))).toEqual([]);
    const hints = borderEdgeHints(grid(['...', '...', '...']));
    expect(hints).toHaveLength(12);
    // (1,1) 是内部格，四个方向都不该有提示
    expect(hints.filter((h) => h.x === 1 && h.y === 1)).toEqual([]);
  });

  it('单格可走 → 四条边都画', () => {
    const hints = borderEdgeHints(grid(['.']));
    expect(hints.map((h) => h.side).sort()).toEqual(['down', 'left', 'right', 'up']);
  });

  it('**内部孤立石块不勾**（v3.6 的核心变化，别改回「邻居是实心就画」）', () => {
    const hints = borderEdgeHints(grid(['...', '.#.', '...']));
    const aimedAtRock = hints.filter((h) => {
      const [ax, ay] = aimedCell(h);
      return ax === 1 && ay === 1;
    });
    expect(aimedAtRock).toEqual([]);
    // 外框仍然是满的：上下各 3 条 + 左右各 3 条
    expect(hints).toHaveLength(12);
  });

  it('外圈是实心时，贴边那圈可走格照画（旧版整圈漏画的 bug）', () => {
    const hints = borderEdgeHints(grid(['###', '#.#', '###']));
    expect(hints.map((h) => h.side).sort()).toEqual(['down', 'left', 'right', 'up']);
    expect(hints.every((h) => h.x === 1 && h.y === 1)).toBe(true);
  });

  it('sky_rows：远景带里不产出，带子正下方那行照画', () => {
    const solid = grid(['###', '###', '...', '...']);
    const hints = borderEdgeHints(solid, 2);
    expect(hints.every((h) => h.y >= 2)).toBe(true);
    expect(hints.filter((h) => h.y === 2 && h.side === 'up')).toHaveLength(3);
  });

  it('阶梯形：每列按自己的最上一格画，不做成一整条直线', () => {
    // 列 0 最上面可走的是 y=2，列 1 是 y=1，列 2 是 y=0
    const hints = borderEdgeHints(grid(['##.', '#..', '...']));
    expect(
      hints
        .filter((h) => h.side === 'up')
        .map((h) => `${h.x},${h.y}`)
        .sort(),
    ).toEqual(['0,2', '1,1', '2,0']);
  });

  it('skyRows 越界或为负也不会崩', () => {
    const solid = grid(['#.', '..']);
    expect(borderEdgeHints(solid, 99)).toEqual([]);
    expect(borderEdgeHints(solid, -3).length).toBeGreaterThan(0);
    expect(borderEdgeHints([])).toEqual([]);
  });
});

describe('真实地图：提示必须落在轮廓上', () => {
  it('map_ch00_tp_city：左侧一整列都画（旧版 0 条）', () => {
    const def = load('map_ch00_tp_city');
    const solid = solidGrid(def);
    const sky = Number(def.sky_rows ?? 0);
    const hints = borderEdgeHints(solid, sky);
    const rows = solid.length;
    let walkRows = 0;
    for (let y = sky; y < rows; y++) if (!solid[y][1]) walkRows += 1;
    expect(walkRows).toBeGreaterThan(8);
    expect(hints.filter((h) => h.x === 1 && h.side === 'left')).toHaveLength(walkRows);
  });

  it('map_ch00_tp_battlefield：城墙缺口那四格才有 up（远景带下沿不再隐形）', () => {
    const def = load('map_ch00_tp_battlefield');
    const solid = solidGrid(def);
    const sky = Number(def.sky_rows ?? 0);
    const atSky = borderEdgeHints(solid, sky).filter((h) => h.y === sky && h.side === 'up');
    expect(sky).toBeGreaterThan(0);
    expect(atSky.map((h) => h.x).sort((a, b) => a - b)).toEqual([14, 15, 16, 17]);
  });

  it('所有地图：每条提示的朝外方向到边界全是实心（图形上真的在轮廓上）', () => {
    for (const def of allMaps()) {
      const solid = solidGrid(def);
      const sky = Number(def.sky_rows ?? 0);
      const rows = solid.length;
      const cols = solid[0].length;
      for (const h of borderEdgeHints(solid, sky)) {
        expect(solid[h.y][h.x], `${def.id} (${h.x},${h.y}) 提示压在实心格上`).toBe(false);
        expect(h.y).toBeGreaterThanOrEqual(sky);
        if (h.side === 'up') {
          for (let y = sky; y < h.y; y++) expect(solid[y][h.x]).toBe(true);
        } else if (h.side === 'down') {
          for (let y = h.y + 1; y < rows; y++) expect(solid[y][h.x]).toBe(true);
        } else if (h.side === 'left') {
          for (let x = 0; x < h.x; x++) expect(solid[h.y][x]).toBe(true);
        } else {
          for (let x = h.x + 1; x < cols; x++) expect(solid[h.y][x]).toBe(true);
        }
      }
    }
  });
});

describe('海面必须整片进碰撞层（角色不能下海）', () => {
  it('没有任何一格海面是可走的', () => {
    const failures: string[] = [];
    for (const def of allMaps()) {
      const g = ground(def);
      const solid = solidGrid(def);
      for (let y = 0; y < g.length; y++) {
        for (let x = 0; x < g[y].length; x++) {
          const tile = g[y][x];
          if (!tile || solid[y][x]) continue;
          if (isSeaCell(def, tile)) failures.push(`${def.id} (${x},${y}) 瓦片 ${tile}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('两张曾经能下海的地图：海面格数写死，改回可走立刻红', () => {
    const count = (id: string): number => {
      const def = load(id);
      const g = ground(def);
      const solid = solidGrid(def);
      let n = 0;
      for (let y = 0; y < g.length; y++) {
        for (let x = 0; x < g[y].length; x++) {
          if (g[y][x] && solid[y][x] && isSeaCell(def, g[y][x])) n += 1;
        }
      }
      return n;
    };
    // 虎门海滩右侧一整片海（原有 14 格实心 + 这次补的 70 格）+ 北京街头那条排水明沟 15 格
    expect(count('map_ch00_act1b')).toBe(84);
    expect(count('map_ch00_act4_beijing')).toBe(15);
    // 海战图本来就是整片海挡住的
    expect(count('map_ch00_act3_sea')).toBeGreaterThan(150);
  });
});

describe('地面瓦片不许一格能走一格走不动（伪装格）', () => {
  it('除了白名单，没有同 id 既实心又可走的地面瓦片', () => {
    const failures: string[] = [];
    for (const def of allMaps()) {
      const g = ground(def);
      const solid = solidGrid(def);
      const colors = def.tile_colors ?? {};
      const covered = new Set((def.objects ?? []).map((o) => `${o.x},${o.y}`));
      const walk = new Map<number, number>();
      const block = new Map<number, number>();
      for (let y = 0; y < g.length; y++) {
        for (let x = 0; x < g[y].length; x++) {
          const tile = g[y][x];
          if (!tile) continue;
          if (!solid[y][x]) walk.set(tile, (walk.get(tile) ?? 0) + 1);
          else if (!covered.has(`${x},${y}`)) block.set(tile, (block.get(tile) ?? 0) + 1);
        }
      }
      for (const [tile, blocked] of block) {
        if (!walk.get(tile)) continue;
        if (AMBIGUOUS_ALLOW.some((a) => a.map === def.id && a.tile === tile)) continue;
        failures.push(
          `${def.id} 瓦片 ${tile}（${colors[String(tile)]}）：可走 ${walk.get(tile)} 格 / 实心 ${blocked} 格`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  it('白名单没有过期：登记的格数必须与数据一致', () => {
    for (const entry of AMBIGUOUS_ALLOW) {
      const def = load(entry.map);
      const g = ground(def);
      const solid = solidGrid(def);
      const covered = new Set((def.objects ?? []).map((o) => `${o.x},${o.y}`));
      let blocked = 0;
      for (let y = 0; y < g.length; y++) {
        for (let x = 0; x < g[y].length; x++) {
          if (g[y][x] === entry.tile && solid[y][x] && !covered.has(`${x},${y}`)) blocked += 1;
        }
      }
      expect(blocked, `${entry.map} 瓦片 ${entry.tile}：${entry.why}`).toBe(entry.solid);
    }
  });
});

describe('渲染侧接线', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/gfx/MapRenderer.ts'), 'utf8');
  /** 只取 paintBorder 的函数体：paintWalls 里还留着给老地图用的 `Math.max(1, …)` */
  const start = src.indexOf('private paintBorder');
  const body = src.slice(start, src.indexOf('\n  }\n', start));

  it('轮廓走 borderEdgeHints，前两版的两个基准都已移除', () => {
    expect(body).toContain('borderEdgeHints(');
    expect(src).not.toContain('walkEdgeHints');
    expect(src).not.toContain('paintSolidEdges');
    // 旧版循环起点：外圈与远景带下方整圈被跳过
    expect(body).not.toContain('Math.max(1');
    expect(body).not.toContain('< rows - 1');
    expect(body).not.toContain('< cols - 1');
  });

  it('所有地图都画轮廓（不再只是图集地图），海战图仍然跳过', () => {
    expect(src).toContain('if (!NO_SOLID_HINT.has(this.def.tileset)) this.paintBorder();');
  });

  it('paintWalls 会跳过海面：水面不能刷成紫灰石墙', () => {
    const walls = src.slice(src.indexOf('private paintWalls'), src.indexOf('private paintBorder'));
    expect(walls).toContain('isSeaPixel(');
  });

  it('v3.19：走位读 blockSolid，两张画布仍读数据网格（清墙不清美术）', () => {
    // 甲方「把这些墙全去掉，所有地图的」——只关**阻挡**。要是顺手把 `grid.solid`
    // 一起改了，`paintWalls()` 就画不出墙皮：老地图（第一幕村道 / 第二幕战场 / 三个副本）
    // 的墙就是拿碰撞层画的，改完村子会变成一块空地。
    expect(src).toContain('this.blockSolid = block.block;');
    expect(src, '开关没接上').toContain('COLLISION_BORDER_ONLY,');
    expect(src, 'isSolidAtTile 没读有效阻挡').toContain('return this.blockSolid[gy][gx];');
    const walls2 = src.slice(src.indexOf('private paintWalls'), src.indexOf('private paintBorder'));
    expect(walls2, 'paintWalls 读了阻挡网格 —— 老地图的墙会消失').toContain('this.grid.solid');
    expect(body, 'paintBorder 读了阻挡网格 —— 墙根会多出一条线').toContain('this.grid.solid');
  });

  it('v3.20 / v3.22：水面谓词接到唯一装配点 buildBlocking 上', () => {
    // 只写 `keepSolid` 参数不接线 = 水位照样能走（海战图直接走出船外）；
    // v3.22 起连「原因网格」一起走这个装配点，别再自己 map 一遍。
    const call = src.slice(src.indexOf('buildBlocking('));
    const wired = call.slice(0, call.indexOf(');') + 2);
    expect(wired, 'buildBlocking 没拿到不可走瓦片谓词（海 + 船舷）').toContain('isBlocking');
    expect(wired, 'buildBlocking 没拿到出生点（封孤格要用）').toContain('this.def.spawn');
    // 不可走判定要真的走 core/tileStyle（blockingReasonOfCell），不是自己比颜色
    expect(src).toContain('isBlockingTileAt(gx: number, gy: number): boolean {');
    expect(src).toContain('blockingReasonOfCell(this.def, this.groundData, gx, gy)');
    // 水边提示 / 落水打捞仍只认海，别把船舷当成水
    expect(src).toContain('isWaterAt(gx: number, gy: number): boolean {');
  });

  it('v3.22：原因网格与阻挡网格同源（F2 看到什么就该撞到什么）', () => {
    expect(src).toContain('this.reasons = block.reasons;');
    expect(src, '别在别处再算一遍阻挡').not.toContain('blockingGrid(');
    // 走位必须读 blockSolid 的投影，而不是另建一张表
    expect(src).toContain('this.blockSolid[gy][gx]');
  });
});

describe('边框内随便走（v3.19 / v3.20 补水面）', () => {
  /** 碰撞层是 0/1 也可能带物件编号（老地图 2..7），统一先归一成布尔 */
  const solidOf = (def: MapDef): boolean[][] => collision(def).map((row) => row.map((v) => v !== 0));
  const border = (def: MapDef): boolean[][] => {
    const data = solidOf(def);
    return data.map((row, y) =>
      row.map((v, x) =>
        y === 0 || y === data.length - 1 || x === 0 || x === row.length - 1 ? v : false,
      ),
    );
  };
  /** 水面不跟着放开（v3.20）：与渲染侧 `isSeaPixel` 同口径 */
  const blockingOf = (def: MapDef) => {
    const g = ground(def);
    return (x: number, y: number) => isBlockingTileCell(def, g[y][x]);
  };

  it('纯几何：内部一格不留，边框原样照抄', () => {
    const all: boolean[][] = [
      [true, true, true],
      [true, true, true],
      [true, true, true],
    ];
    expect(borderOnlySolid(all)).toEqual([
      [true, true, true],
      [true, false, true],
      [true, true, true],
    ]);
    // 边框本来就开口的（act2a / dg01 / dg03 的河岸码头）：不许硬封，否则凭空长出一道空气墙
    const openEdge: boolean[][] = [
      [true, false, true],
      [true, true, true],
      [true, true, true],
    ];
    expect(borderOnlySolid(openEdge)[0]).toEqual([true, false, true]);
    // 开关关掉时原样返回（同一个引用），保证能一键回滚
    expect(blockingGrid(all, false)).toBe(all);
  });

  it('水面不跟着放开：keepSolid 命中的内部格照数据留实心（v3.20）', () => {
    const all: boolean[][] = [
      [true, true, true, true],
      [true, true, true, true],
      [true, true, true, true],
      [true, true, true, true],
    ];
    // 只把 (2,1) 当水面：它留下，其余内部格照旧放开
    expect(borderOnlySolid(all, 0, (x, y) => x === 2 && y === 1)).toEqual([
      [true, true, true, true],
      [true, false, true, true],
      [true, false, false, true],
      [true, true, true, true],
    ]);
    // blockingGrid 要把谓词透传下去，否则接线漏了等于没做
    expect(blockingGrid(all, true, 0, (x, y) => x === 2 && y === 1)).toEqual(
      borderOnlySolid(all, 0, (x, y) => x === 2 && y === 1),
    );
  });

  it('所有地图：有效阻挡只剩边框 + 水面，出生点在可走格上', () => {
    for (const def of allMaps()) {
      const sea = blockingOf(def);
      const data = solidOf(def);
      const grid = borderOnlySolid(data, def.sky_rows ?? 0, sea);
      const inner: string[] = [];
      const dry: string[] = [];
      // 远景带（sky_rows）本来就不是地面，它的阻挡要保留，别算进「内部」
      for (let y = Math.max(1, def.sky_rows ?? 0); y < grid.length - 1; y++) {
        for (let x = 1; x < grid[y].length - 1; x++) {
          if (!grid[y][x]) continue;
          inner.push(`${x},${y}`);
          // 剩下的内部实心格**只许是水**：房子 / 城墙 / 松树 / 石狮子一律不该再挡人
          if (!sea(x, y)) dry.push(`${x},${y}`);
        }
      }
      expect(dry, `${def.id} 内部还有 ${dry.length} 格非海/船舷的阻挡`).toHaveLength(0);
      // 水面得真的留下（不然这轮改动等于没做）：逐格对着数据核一遍
      for (const cell of inner) {
        const [x, y] = cell.split(',').map(Number);
        expect(data[y][x], `${def.id} 的 (${x},${y}) 是海/船舷却不是实心`).toBe(true);
      }
      // 顶部远景带（`sky_rows`）不画地砖，清了角色会踩在天空/远海上 —— 必须照旧实心
      for (let y = 0; y < (def.sky_rows ?? 0); y++) {
        expect(grid[y], `${def.id} 的远景带 y=${y} 被清空了（角色会站到天上）`).toEqual(
          data[y],
        );
      }
      // 边框不能因为「内部清空」被一起抹掉：最外圈逐格等于数据
      expect(grid[0], `${def.id} 上边框变了`).toEqual(border(def)[0]);
      expect(grid[grid.length - 1], `${def.id} 下边框变了`).toEqual(
        border(def)[grid.length - 1],
      );
      const sp = (def as MapDef & { spawn: { x: number; y: number } }).spawn;
      expect(grid[sp.y][sp.x], `${def.id} 出生点被挡在实心格里`).toBe(false);
    }
  });
});

describe('阻挡原因与孤格封口（v3.22）', () => {
  const all: boolean[][] = [
    [true, true, true],
    [true, true, true],
    [true, true, true],
  ];

  it('blockReasonAt 按优先级给原因：远景带 > 数据 > 边框 > 水面', () => {
    // 远景带那几行即使是实心也报 sky（不画地面，清了角色会站到天上）
    expect(blockReasonAt(all, 1, undefined, 0, 0)).toBe('sky');
    // 边框按数据原样，永远是 border
    expect(blockReasonAt(all, 0, () => true, 0, 1)).toBe('border');
    expect(blockReasonAt(all, 0, () => true, 1, 2)).toBe('border');
    // 内部实心但没水：放开（null = 能走），这就是「边框内随便走」
    expect(blockReasonAt(all, 0, () => false, 1, 1)).toBeNull();
    // 内部实心且是水：water
    expect(blockReasonAt(all, 0, () => true, 1, 1)).toBe('water');
    // 数据本来就可走：任何谓词都不该把它变成墙
    const hole: boolean[][] = [
      [true, true, true],
      [true, false, true],
      [true, true, true],
    ];
    expect(blockReasonAt(hole, 0, () => true, 1, 1)).toBeNull();
    // 越界一律算墙（玩家走不出画面）
    expect(blockReasonAt(all, 0, undefined, -1, 1)).toBe('border');
    expect(blockReasonAt(all, 0, undefined, 1, 9)).toBe('border');
  });

  it('blocksProjectile：水 / 船舷 / 天空挡走位但不挡子弹，实体墙才挡（v3.34 海战命中）', () => {
    // 甲午海战敌舰钉在右舷外的海面上，子弹要从甲板飞过舷墙 + 水面才打得到，
    // 否则「只有炮能打中」（炮走 planCannonShot 范围结算，不飞弹道）。
    expect(blocksProjectile(null)).toBe(false);
    expect(blocksProjectile('water')).toBe(false);
    expect(blocksProjectile('hull')).toBe(false);
    expect(blocksProjectile('sky')).toBe(false);
    expect(blocksProjectile('border')).toBe(true);
    expect(blocksProjectile('data')).toBe(true);
    expect(blocksProjectile('pocket')).toBe(true);
  });

  it('reasonGrid：开关关掉时数据实心记 data，开着时只留 border/water/sky', () => {
    const off = reasonGrid(all, false);
    expect(off[1][1]).toBe('data');
    const on = reasonGrid(all, true, 0, () => false);
    expect(on[0][0]).toBe('border');
    expect(on[1][1]).toBeNull();
  });

  it('sealPockets：只封「数据实心 + 走不到」的孤格，数据本来能走的绝不封', () => {
    // 5×6：中间一圈数据实心的水，正中有个数据实心的孤格（海战图那个海里的货箱）
    const dataSolid: boolean[][] = [
      [true, true, true, true, true, true],
      [true, true, true, true, false, true],
      [true, true, true, true, false, true],
      [true, true, true, true, false, true],
      [true, true, true, true, true, true],
    ];
    const plain = reasonGrid(dataSolid, true, 0, () => false);
    // data-solid 的 (2,2) 先被放开（null = 能走）
    expect(plain[2][2]).toBeNull();
    const water = reasonGrid(dataSolid, true, 0, (x, y) => y >= 1 && y <= 3 && x >= 1 && x <= 3 && !(x === 2 && y === 2));
    const { reasons, sealed } = sealPockets(dataSolid, water, { x: 4, y: 2 });
    expect(sealed).toBe(1);
    expect(reasons[2][2]).toBe('pocket');
    // 走得到的照旧能走
    expect(reasons[2][4]).toBeNull();

    // 数据本来就是「可走」的孤岛：不封，留给可达性审计报出来（那是要改图的 bug）
    const openIsland: boolean[][] = [
      [true, true, true, true, true],
      [true, true, true, true, true],
      [true, true, false, true, true],
      [true, true, true, true, true],
      [true, true, true, true, true],
    ];
    const island = sealPockets(openIsland, reasonGrid(openIsland, true, 0, () => true), { x: 1, y: 1 });
    expect(island.sealed).toBe(0);
  });

  it('buildBlocking：block 就是 reasons 的非空投影，封口后没有走不到的可走格', () => {
    const dataSolid: boolean[][] = [
      [true, true, true, true, true, true],
      [true, true, true, true, false, true],
      [true, true, true, true, false, true],
      [true, true, true, true, false, true],
      [true, true, true, true, true, true],
    ];
    const r = buildBlocking(
      dataSolid,
      true,
      0,
      (x, y) => y >= 1 && y <= 3 && x >= 1 && x <= 3 && !(x === 2 && y === 2),
      { x: 4, y: 2 },
    );
    for (let y = 0; y < r.block.length; y++) {
      for (let x = 0; x < r.block[y].length; x++) {
        expect(r.block[y][x], `(${x},${y}) 的布尔值与原因对不上`).toBe(r.reasons[y][x] !== null);
      }
    }
    // 从出生点 BFS：一个走不到的可走格都不许剩
    const seen = new Set<string>(['4,2']);
    const stack: [number, number][] = [[4, 2]];
    while (stack.length) {
      const [x, y] = stack.pop() as [number, number];
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        if (nx < 0 || ny < 0 || ny >= r.block.length || nx >= r.block[0].length) continue;
        if (r.block[ny][nx] || seen.has(`${nx},${ny}`)) continue;
        seen.add(`${nx},${ny}`);
        stack.push([nx, ny]);
      }
    }
    for (let y = 0; y < r.block.length; y++) {
      for (let x = 0; x < r.block[y].length; x++) {
        if (!r.block[y][x]) expect(seen.has(`${x},${y}`), `(${x},${y}) 走不到`).toBe(true);
      }
    }
  });

  it('真实地图：按运行时口径装配后一律没有走不到的可走格', () => {
    for (const def of allMaps()) {
      const data = solidGrid(def);
      const g = ground(def);
      const r = buildBlocking(
        data,
        COLLISION_BORDER_ONLY,
        def.sky_rows ?? 0,
        (x, y) => isBlockingTileCell(def, g[y][x]),
        (def as MapDef & { spawn: { x: number; y: number } }).spawn,
      );
      const sp = (def as MapDef & { spawn: { x: number; y: number } }).spawn;
      const seen = new Set<string>([`${sp.x},${sp.y}`]);
      const stack: [number, number][] = [[sp.x, sp.y]];
      while (stack.length) {
        const [x, y] = stack.pop() as [number, number];
        for (const [nx, ny] of [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ]) {
          if (nx < 0 || ny < 0 || ny >= r.block.length || nx >= r.block[0].length) continue;
          if (r.block[ny][nx] || seen.has(`${nx},${ny}`)) continue;
          seen.add(`${nx},${ny}`);
          stack.push([nx, ny]);
        }
      }
      const lost: string[] = [];
      for (let y = 0; y < r.block.length; y++) {
        for (let x = 0; x < r.block[y].length; x++) {
          if (!r.block[y][x] && !seen.has(`${x},${y}`)) lost.push(`${x},${y}`);
        }
      }
      expect(lost, `${def.id} 还有 ${lost.length} 格走不到的可走格`).toHaveLength(0);
      // 出生点永远不许被封口封掉
      expect(r.reasons[sp.y][sp.x], `${def.id} 出生点被封口封了`).not.toBe('pocket');
    }
  });
});

describe('水边提示（v3.22）', () => {
  const player = fs.readFileSync(path.join(ROOT, 'src/entities/Player.ts'), 'utf8');
  const level = fs.readFileSync(path.join(ROOT, 'src/scenes/LevelScene.ts'), 'utf8');

  it('「撞的是不是水」在 Player 里判：只有它知道正往哪个方向推', () => {
    expect(player).toContain('waterBump = false;');
    expect(player).toContain('map.isSeaAtWorld(this.rig.x + dx');
    expect(player).toContain('map.isSeaAtWorld(this.rig.x, this.rig.y + dy + FOOT_Y)');
    // 松手要清掉，否则站着不动也会一直弹
    expect(player, '松手没清 waterBump').toMatch(/else \{[\s\S]{0,140}waterBump = false;/);
  });

  it('提示在关卡侧节流：8 秒一次，且只在没有对白时', () => {
    expect(level).toContain('this.player.waterBump');
    expect(level).toContain("emitToast('水太深，过不去'");
    expect(level).toContain('this.waterHintAt = this.time.now + 8000;');
    expect(level, '对白期间不该弹').toContain('!this.dialogue?.isActive && this.time.now >= this.waterHintAt');
  });

  it('F2 调试叠层接到键盘上，且原因色与判定同源', () => {
    expect(level).toContain("keydown-F2");
    expect(level).toContain('this.map?.toggleBlockDebug()');
    const renderer = fs.readFileSync(path.join(ROOT, 'src/gfx/MapRenderer.ts'), 'utf8');
    expect(renderer).toContain('blockReasonAtTile(x, y)');
    // 场景切换要销毁叠层，否则会留在新地图上
    expect(renderer).toMatch(/blockDebug\?\.destroy\(\);/);
  });
});
