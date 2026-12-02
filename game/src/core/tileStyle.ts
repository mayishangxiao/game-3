/**
 * 瓦片材质：色阶推断 + 地图数据覆盖（v3.22）。
 *
 * 为什么要有这个文件：材质以前是 `MapRenderer.tileStyleOf(hex)` 一处色阶推断，
 * 而地图 JSON 里的 `tile_styles` 只在**两行注释**里被提到过——`act3_factory` /
 * `act4_beijing` / `act5_wuchang` 三张图各写了 36 条，一个字节都没被读过。
 * 于是「这块蓝是浅滩不是深海」「这块灰是木头不是石头」在数据上根本说不出口，
 * 只能去调色阶阈值，而调阈值又会牵动所有地图。
 *
 * 现在口径两条：
 *   1. `tile_styles["<瓦片号>"]` 写了就用它（数据优先，改动只影响这一张图）；
 *   2. 没写才走色阶推断（`tileStyleOfHex`，与 v3.7 的阈值逐字一致）。
 *
 * **纯函数、不 import Phaser**：`MapRenderer` 用它画地面与判水面，
 * `tests/` 与 `tools/` 里的 Python/Node 脚本也能用同一套规则算「哪一格是水」，
 * 不会出现「测试说水、游戏说陆地」的两套口径。
 *
 * 为什么不把材质直接写进每张图：8 张地图共用同一套色号，全量写等于把
 * 「调一个颜色」变成「改 8 份表」，而且一旦抄错只是难看、不影响可玩性。
 */

/** 地面材质：海 / 沙 / 石 / 木 / 素色（素色只加硬阴影） */
export type TileStyle = 'sea' | 'sand' | 'stone' | 'wood' | 'plain';

/** 合法材质值 —— 数据里写成 `"seaa"` 这类错字时当没写，回落到色阶 */
const STYLES: ReadonlySet<string> = new Set<string>(['sea', 'sand', 'stone', 'wood', 'plain']);

/** 带材质表的地图数据（`MapDef` 是它的超集） */
export interface TileStyleLut {
  tile_colors: Record<string, string>;
  /** 瓦片号 → 材质，覆盖色阶推断；只影响本图 */
  tile_styles?: Record<string, TileStyle>;
}

/** `#rgb` / `#rrggbb` / 不带井号 都吃，非法返回 null */
function rgbOf(hex: string): [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  const body = hex.trim().replace(/^#/, '');
  const full =
    body.length === 3
      ? body
          .split('')
          .map((c) => c + c)
          .join('')
      : body.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/**
 * 按颜色推材质：蓝→海、浅黄→沙、灰→石、棕→木。
 *
 * 阈值取的是「偏蓝多少」而不是「蓝分量大」：第一版写成 `b > r + 20`，
 * 结果 `#6B6489`（紫灰的炮台地面）也被判成海，整片场地被画上浪花，
 * 截图里看着像站在水上。改成必须蓝得明显（b−r ≥ 60 且 b−g ≥ 20）才认海。
 */
export function tileStyleOfHex(hex: string): TileStyle {
  const rgb = rgbOf(hex);
  if (!rgb) return 'plain';
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (b - r >= 60 && b - g >= 20) return 'sea';
  // 灰紫色（低饱和、偏冷）是炮台地面与石墙的色板，按「石」处理画砖缝
  if (mx - mn <= 46 && mx >= 60 && b >= g) return 'stone';
  if (r > 130 && g > 100 && b < g + 10) return 'sand';
  if (r > 90 && r > b + 30) return 'wood';
  return 'plain';
}

/** 瓦片号对应的材质：先查数据覆盖，再回落到色阶；瓦片号没颜色也返回 null */
export function styleOfTileId(lut: TileStyleLut, id: number): TileStyle | null {
  const key = String(id);
  const override = lut.tile_styles?.[key];
  if (override && STYLES.has(override)) return override;
  const hex = lut.tile_colors[key];
  return hex ? tileStyleOfHex(hex) : null;
}

/** 某一格的材质（越界 / 空格返回 null） */
export function styleOfCell(
  lut: TileStyleLut,
  data: number[][] | null | undefined,
  gx: number,
  gy: number,
): TileStyle | null {
  const row = data?.[gy];
  if (!row) return null;
  const id = row[gx];
  if (!id) return null;
  return styleOfTileId(lut, id);
}

/**
 * 这一格是不是水 —— 「不可走」判定与残破化跳过共用这一条。
 *
 * 只认 `sea`：`sand`（浅滩、江滩）照旧能走，`plain` 里那种被涂蓝的装饰块
 * 只要没被标成 `sea` 就不会凭空变成墙。
 */
export function isWaterCell(
  lut: TileStyleLut,
  data: number[][] | null | undefined,
  gx: number,
  gy: number,
): boolean {
  return styleOfCell(lut, data, gx, gy) === 'sea';
}
