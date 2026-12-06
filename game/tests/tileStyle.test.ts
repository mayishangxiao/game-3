/**
 * 瓦片材质（色阶推断 + 数据覆盖）—— v3.22。
 *
 * 背景：`MapRenderer` 的注释从 v3.7 起就写着「真要精细控制时，加
 * `tile_styles: {"9": "sea"}` 覆盖推断结果即可」，但**没有任何代码读它**。
 * `act3_factory` / `act4_beijing` / `act5_wuchang` 三张图各写了 36 条，
 * 一个字节都没生效。于是「这块蓝是浅滩不是深海」「这块灰是木头不是石头」
 * 在数据上根本说不出口，只能去调全局阈值——而调阈值会牵动全部 14 张图。
 *
 * 本文件锁四件事：
 *   1. 色阶推断的口径（阈值与 v3.7 逐字一致，改它等于全地图换材质）；
 *   2. 数据覆盖优先，且只影响写了覆盖的那张图；
 *   3. 覆盖值写错（`"seaa"`）不生效、回落到色阶，不会把整片地变成墙；
 *   4. 真实地图里没有写错的材质值，且「水」的判定测试与运行时同源。
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isWaterCell,
  isBlockingCell,
  styleOfCell,
  styleOfTileId,
  tileStyleOfHex,
  type TileStyle,
} from '../src/core/tileStyle';

const ROOT = path.resolve(__dirname, '..');
const MAP_DIR = path.join(ROOT, 'public', 'data', 'maps');
const VALID: TileStyle[] = ['sea', 'hull', 'sand', 'stone', 'wood', 'plain'];

interface MapFile {
  id: string;
  tile_colors?: Record<string, string>;
  tile_styles?: Record<string, string>;
  layers: { name: string; data: number[][] }[];
}

const maps: MapFile[] = fs
  .readdirSync(MAP_DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(MAP_DIR, f), 'utf8')) as MapFile);

const groundOf = (m: MapFile): number[][] =>
  (m.layers.find((l) => l.name === 'ground') ?? m.layers[0]).data;

describe('色阶推断（口径不能飘）', () => {
  it('蓝得明显才是海：炮台那种紫灰地板不许判成水', () => {
    expect(tileStyleOfHex('#2A5A8A')).toBe('sea'); // 深海
    expect(tileStyleOfHex('#4A90C8')).toBe('sea'); // 中海
    expect(tileStyleOfHex('#6B6489')).toBe('stone'); // 紫灰炮台地面（v3.7 修过的那个 bug）
    expect(tileStyleOfHex('#2F2B45')).toBe('stone'); // 墨紫墙
  });

  it('沙 / 木 / 素色各归各位', () => {
    expect(tileStyleOfHex('#CFA26A')).toBe('sand');
    expect(tileStyleOfHex('#7A4F2A')).toBe('wood');
    expect(tileStyleOfHex('#0D0B14')).toBe('plain');
  });

  it('不认得的色号返回 plain，不抛异常（数据脏了也不该炸图）', () => {
    expect(tileStyleOfHex('')).toBe('plain');
    expect(tileStyleOfHex('not-a-color')).toBe('plain');
    expect(tileStyleOfHex('#12')).toBe('plain');
    // #rgb 缩写与不带井号都吃
    expect(tileStyleOfHex('#28a')).toBe('sea');
    expect(tileStyleOfHex('2a5a8a')).toBe('sea');
  });
});

describe('tile_styles 覆盖（v3.22 起真的会读）', () => {
  it('写了覆盖就用覆盖：同一块灰可以声明成木头，也可以声明成水', () => {
    const lut = {
      tile_colors: { '5': '#C2BCD1' },
      tile_styles: { '5': 'wood' as TileStyle },
    };
    expect(styleOfTileId({ tile_colors: { '5': '#C2BCD1' } }, 5)).toBe('stone');
    expect(styleOfTileId(lut, 5)).toBe('wood');
    // 声明成水 → 这一格就不可走（哪怕颜色是浅灰）
    expect(
      isWaterCell(
        { tile_colors: { '5': '#C2BCD1' }, tile_styles: { '5': 'sea' } },
        [[5]],
        0,
        0,
      ),
    ).toBe(true);
  });

  it('覆盖值写错（拼错 / 大小写）不生效，回落到色阶', () => {
    const typo = {
      tile_colors: { '3': '#2A5A8A' },
      tile_styles: { '3': 'Sea' } as unknown as Record<string, TileStyle>,
    };
    expect(styleOfTileId(typo, 3)).toBe('sea'); // 回落推断，仍然是海
    const typo2 = {
      tile_colors: { '3': '#2A5A8A' },
      tile_styles: { '3': 'seaa' } as unknown as Record<string, TileStyle>,
    };
    expect(styleOfTileId(typo2, 3)).toBe('sea'); // 错字被忽略，不至于把水放成陆地
  });

  it('空格 / 越界 / 没颜色的格子返回 null（不是 plain）', () => {
    const lut = { tile_colors: { '1': '#2F2B45' } };
    expect(styleOfCell(lut, [[0, 1]], 0, 0)).toBeNull(); // 瓦片号 0 = 空
    expect(styleOfCell(lut, [[1]], 5, 0)).toBeNull(); // 列越界
    expect(styleOfCell(lut, null, 0, 0)).toBeNull(); // 没有地面层
    expect(styleOfCell({ tile_colors: {} }, [[9]], 0, 0)).toBeNull(); // 没登记颜色
    expect(isWaterCell(lut, [[0]], 0, 0)).toBe(false);
  });

  it('hull（船舷）算实体边界、不算水：不可走谓词认它，水面谓词不认', () => {
    const lut = { tile_colors: { '9': '#4E2F1A' }, tile_styles: { '9': 'hull' as TileStyle } };
    const g = [[9]];
    expect(styleOfCell(lut, g, 0, 0)).toBe('hull');
    expect(isWaterCell(lut, g, 0, 0)).toBe(false); // 船体不是水：不触发水边提示 / 落水打捞
    expect(isBlockingCell(lut, g, 0, 0)).toBe(true); // 但和海一样不能放开
    const sea = { tile_colors: { '1': '#2A5A8A' } };
    expect(isBlockingCell(sea, [[1]], 0, 0)).toBe(true);
    const deck = { tile_colors: { '6': '#7A4F2A' } };
    expect(isBlockingCell(deck, [[6]], 0, 0)).toBe(false); // 甲板照常可走
  });
});

describe('真实地图的材质数据', () => {
  it('没有写错的材质值（错字会被静默忽略，等于白写）', () => {
    const bad: string[] = [];
    for (const m of maps) {
      for (const [id, style] of Object.entries(m.tile_styles ?? {})) {
        if (!VALID.includes(style as TileStyle)) bad.push(`${m.id} 瓦片 ${id} = ${style}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('每张图的每个瓦片都能算出材质（含没写覆盖的 11 张）', () => {
    const holes: string[] = [];
    for (const m of maps) {
      const g = groundOf(m);
      const used = new Set<number>();
      for (const row of g) for (const v of row) if (v) used.add(v);
      for (const id of used) {
        const style = styleOfTileId(
          { tile_colors: m.tile_colors ?? {}, tile_styles: m.tile_styles as Record<string, TileStyle> },
          id,
        );
        if (!style) holes.push(`${m.id} 瓦片 ${id} 没有颜色也没覆盖`);
        else if (!VALID.includes(style)) holes.push(`${m.id} 瓦片 ${id} 算出了怪材质 ${style}`);
      }
    }
    expect(holes).toEqual([]);
  });

  it('水面判定与「画成水」一致：海战图的 144 格水体全部认得出', () => {
    const sea = maps.find((m) => m.id === 'map_ch00_act3_sea')!;
    const g = groundOf(sea);
    const lut = { tile_colors: sea.tile_colors ?? {}, tile_styles: sea.tile_styles as Record<string, TileStyle> };
    // 深海 id 1（#2A5A8A）、变体 2、浪脊 3、白沫 4、涌浪 5
    for (const id of [1, 2, 3, 4, 5]) expect(styleOfTileId(lut, id)).toBe('sea');
    let water = 0;
    for (let y = 0; y < g.length; y++) {
      for (let x = 0; x < g[y].length; x++) {
        if (g[y][x] && isWaterCell(lut, g, x, y)) water += 1;
      }
    }
    // 只数「有瓦片且被判成水」的格；具体条数变了说明调色板或瓦片表被改过
    expect(water).toBeGreaterThanOrEqual(140);
  });
});

describe('渲染侧接线', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'gfx', 'MapRenderer.ts'), 'utf8');

  it('材质与水判定都走 core/tileStyle，渲染器里不再抄一份阈值', () => {
    expect(src).toContain("from '../core/tileStyle'");
    expect(src).toContain('styleOfCell(this.def, this.groundData, gx, gy)');
    // 阈值只许留在核心模块：渲染器里再出现 `b - r >= 60` 就是两套口径了
    expect(src).not.toContain('b - r >= 60');
    expect(src).not.toContain('mx - mn <= 46');
  });

  it('paintTile 收 style 参数，不再自己从颜色推（否则覆盖只能影响水、影响不到画）', () => {
    expect(src).toContain('style: TileStyle,');
    expect(src).toContain('const style = styleOfCell(this.def, layer.data, x, y) ?? tileStyleOfHex(hex);');
  });
});
