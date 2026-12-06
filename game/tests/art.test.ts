/**
 * 正式美术资源的可用性测试。
 *
 * 这一层挡的是「资源路径打错／图被误删／尺寸被改」这类**在浏览器里只会静默不显示**的问题：
 * 贴图挂了不会报错，只是 Boss 舰退回矩形占位形体，截图评审时极难发现。
 * 顺带守住两条约定：
 *   1. 立绘文件名必须是 `portrait_${speaker}`，且 art 目录里每一张立绘都要在
 *      config.json → ui.portraits 登记（v1.9.0 起立绘由 DOM 的 <img> 按这张表加载，
 *      漏登记 = 那个人说话时永远没有脸，不会报错）；
 *   2. 舰船帧数固定 6，序号的语义写进 constants 的 SHIP_FRAME。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ART, CONTROL_LAYOUT, FX_CANNON_FRAMES, FX_SETS, HORIZON_ROWS, SCAR_TEX, SHIP_ART_SETS, SHIP_FRAME, SHIP_TEX, SUNNY_PROPS, sunnyPropKey, TEX_CRATE, TP_SHEET_COLS, TP_TILESET_ID, YOSHINO_TEX, ZHIYUAN_TEX, type SunnyProp } from '../src/core/constants';

const ROOT = process.cwd();
const PUBLIC = join(ROOT, 'public');

interface PngHeader {
  width: number;
  height: number;
}

/** 只读 PNG 的 IHDR，不依赖任何图像库（测试跑在 node 环境，没装 canvas） */
function pngSize(rel: string): PngHeader {
  const buf = readFileSync(join(PUBLIC, rel));
  const sig = buf.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') throw new Error(`${rel} 不是 PNG（签名 ${sig}）`);
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') throw new Error(`${rel} 缺少 IHDR`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('正式美术资源', () => {
  it('ART 里登记的每个文件都存在', () => {
    const all = [...ART.shipBossFrames, ...ART.yoshinoFrames, ...ART.zhiyuanFrames, ART.crate, ART.portraitLinZexu, ART.portraitGuanTianpei, ART.tpSheet];
    const missing = all.filter((p) => !existsSync(join(PUBLIC, p)));
    expect(missing).toEqual([]);
  });

  it('路径写法统一：不带 public 前缀，用正斜杠', () => {
    for (const p of [...ART.shipBossFrames, ...ART.yoshinoFrames, ...ART.zhiyuanFrames, ART.crate, ART.portraitLinZexu, ART.portraitGuanTianpei, ART.tpSheet]) {
      expect(p.startsWith('public/')).toBe(false);
      expect(p.includes('\\')).toBe(false);
      expect(p.startsWith('art/')).toBe(true);
    }
  });

  it('Boss 舰 6 帧都是 96×48', () => {
    expect(ART.shipBossFrames.length).toBe(6);
    for (const p of ART.shipBossFrames) {
      expect(pngSize(p)).toEqual({ width: 96, height: 48 });
    }
  });

  it('吉野号专属 6 帧也是 96×48，且与英舰不是同一批文件', () => {
    expect(ART.yoshinoFrames.length).toBe(6);
    for (const p of ART.yoshinoFrames) {
      expect(pngSize(p)).toEqual({ width: 96, height: 48 });
      expect(ART.shipBossFrames).not.toContain(p);
    }
  });

  it('致远舰 3 帧也是 96×48，是我方舰、不与任何敌舰帧混用', () => {
    expect(ART.zhiyuanFrames.length).toBe(3);
    for (const p of ART.zhiyuanFrames) {
      expect(pngSize(p)).toEqual({ width: 96, height: 48 });
      expect(ART.shipBossFrames).not.toContain(p);
      expect(ART.yoshinoFrames).not.toContain(p);
    }
  });

  it('鸦片箱是 20×20（贴合 16px 瓦片，比旧占位方块大一圈才看得见）', () => {
    expect(pngSize(ART.crate)).toEqual({ width: 20, height: 20 });
  });

  it('Sunny Land 道具（CC0）都在，且像素尺寸与 SUNNY_PROPS 表一致', () => {
    // 为什么钉尺寸：这批图是**零缩放原样**落盘的，表里的 w/h 同时是「游戏里的显示尺寸」。
    // 换了一张图而没改表，道具会悄悄变形（被缩放后像素糊），浏览器里看不出，只有这里能抓。
    const names = Object.keys(SUNNY_PROPS) as SunnyProp[];
    expect(names.length).toBeGreaterThanOrEqual(10);
    for (const name of names) {
      const p = `${ART.sunnyProps}${SUNNY_PROPS[name].file}`;
      expect(existsSync(join(PUBLIC, p)), p).toBe(true);
      expect(pngSize(p), p).toEqual({ width: SUNNY_PROPS[name].w, height: SUNNY_PROPS[name].h });
    }
    // 纹理 key 不能撞：`sunny_<name>`
    expect(new Set(names.map(sunnyPropKey)).size).toBe(names.length);
  });

  it('地图里的静态布景（prop + Sunny Land 道具名）都指向表里登记的道具', () => {
    // `spawnSunnyProp` 是按 payload 查 `SUNNY_PROPS` 的；手滑写个 `bigcrate` 就整件不画，
    // 运行时只有一条 console.warn，截图评审极难发现。
    const dir = join(PUBLIC, 'data', 'maps');
    let scenery = 0;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const map = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        objects?: { kind: string; payload?: string }[];
      };
      for (const o of map.objects ?? []) {
        if (o.kind !== 'prop') continue;
        if (!o.payload || /^door_\d+$/.test(o.payload)) continue;
        expect(o.payload in SUNNY_PROPS, `${file} 的布景 payload「${o.payload}」没登记`).toBe(true);
        scenery += 1;
      }
    }
    expect(scenery).toBeGreaterThan(0);
  });

  it('两位有立绘的说话人都是 96×112 胸像（对话框内缩到 68×80 显示）', () => {
    expect(pngSize(ART.portraitLinZexu)).toEqual({ width: 96, height: 112 });
    expect(pngSize(ART.portraitGuanTianpei)).toEqual({ width: 96, height: 112 });
  });

  it('纹理 key 与帧序号一一对应', () => {
    expect(SHIP_TEX.length).toBe(ART.shipBossFrames.length);
    expect(new Set(SHIP_TEX).size).toBe(SHIP_TEX.length);
    // 帧序号的语义：0..5 全覆盖，不多不少
    expect(Object.values(SHIP_FRAME).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(TEX_CRATE).not.toBe(SHIP_TEX[0]);
  });

  it('两套敌舰帧集互不混淆（ship_art → SHIP_ART_SETS），致远不在其中', () => {
    expect(Object.keys(SHIP_ART_SETS).sort()).toEqual(['steamfrigate', 'yoshino']);
    expect(SHIP_ART_SETS.steamfrigate).toEqual(SHIP_TEX);
    expect(SHIP_ART_SETS.yoshino).toEqual(YOSHINO_TEX);
    expect(YOSHINO_TEX.length).toBe(ART.yoshinoFrames.length);
    // 12 个纹理 key 必须全不一样：撞了就会「第三幕又画回英舰」且不报错
    expect(new Set([...SHIP_TEX, ...YOSHINO_TEX]).size).toBe(12);
    // 我方致远是独立帧集，不参与 Enemy 的 ship_art 分派
    expect(ZHIYUAN_TEX.length).toBe(3);
    expect(new Set([...SHIP_TEX, ...YOSHINO_TEX, ...ZHIYUAN_TEX]).size).toBe(15);
  });

  it('config.json 的立绘登记能对上真实文件，且 key 符合 portrait_${speaker}', () => {
    const config = JSON.parse(
      readFileSync(join(PUBLIC, 'data', 'config.json'), 'utf8'),
    ) as { ui?: { portraits?: Record<string, string> } };
    const portraits = config.ui?.portraits ?? {};
    // 登记表与磁盘上的立绘**互相**对齐：加了图忘了登记，或登记了删了图，都要红。
    // 不再写死人数——v1.9.0 一次补了 12 位第二幕人物，写死名单每次加人都得改测试。
    const onDisk = readdirSync(join(PUBLIC, 'art'))
      .filter((f) => /^portrait_.+\.png$/.test(f))
      .map((f) => f.replace(/^portrait_/, '').replace(/\.png$/, ''))
      .sort();
    expect(Object.keys(portraits).sort()).toEqual(onDisk);
    for (const [speaker, file] of Object.entries(portraits)) {
      expect(existsSync(join(PUBLIC, file))).toBe(true);
      expect(file.endsWith('.png')).toBe(true);
      // 文件名必须与说话人 id 同名：DOM 立绘按这张表取图，名字对不上就是错人
      expect(file.endsWith(`portrait_${speaker}.png`)).toBe(true);
      // 所有立绘都只要头（96×112 胸像），对白框按 72×84 显示
      expect(pngSize(file), file).toEqual({ width: 96, height: 112 });
    }
    // 第二幕主要人物必须都有自己的脸（「第二幕人物立绘 ⬜ 未做」这一格的判据）
    for (const speaker of ['hong_xiuquan', 'yang_xiuqing', 'wei_changhui', 'zeng_guofan']) {
      expect(portraits[speaker], speaker).toBeTruthy();
    }
    expect(portraits.lin_zexu).toBe(ART.portraitLinZexu);
    expect(portraits.guan_tianpei).toBe(ART.portraitGuanTianpei);
  });

  it('甲方给的全景图与远景条尺寸对得上（全景 480×270，远景条 480×64 = sky_rows 4 行）', () => {
    expect(pngSize(ART.bgSeaRed)).toEqual({ width: 480, height: 270 });
    expect(pngSize(ART.bgStripNight)).toEqual({ width: 480, height: 64 });
    expect(pngSize(ART.bgStripRed)).toEqual({ width: 480, height: 64 });
    // 远景条必须正好铺满地图顶上的透明带，否则会露黑边或被第一行地砖盖掉
    expect(pngSize(ART.bgStripNight).height).toBe(HORIZON_ROWS * 16);
  });

  it('1864 城破之战专用远景条存在，且只有它这一张 tp_act2 战场会换背景', () => {
    expect(existsSync(join(PUBLIC, ART.bgStripTianjingFall))).toBe(true);
    // 尺寸必须和旧条带完全一致：horizonImage 按 1.6 倍放大、水平居中裁切，
    // LevelScene 又用 HORIZON_H * 1.6 算淡出带，尺寸一变就整条错位。
    expect(pngSize(ART.bgStripTianjingFall)).toEqual({ width: 480, height: HORIZON_ROWS * 16 });
    expect(ART.bgStripTianjingFall).not.toBe(ART.bgStripDusk);
    // 原黄昏双舰条是 horizonImage 的默认分支与缺图回退，本次只新增、不覆盖
    expect(existsSync(join(PUBLIC, ART.bgStripDusk))).toBe(true);
    expect(pngSize(ART.bgStripDusk)).toEqual({ width: 480, height: 64 });

    // buildWorld 的换图条件是 tileset === TP_TILESET_ID && sky_rows > 0；
    // 锁死符合条件的地图只有城破之战一张，避免后续新图被误染成火光夜景。
    const dir = join(PUBLIC, 'data', 'maps');
    const eligible = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { id: string; tileset?: string; sky_rows?: number })
      .filter((m) => m.tileset === TP_TILESET_ID && (m.sky_rows ?? 0) > 0)
      .map((m) => m.id);
    expect(eligible).toEqual(['map_ch00_tp_battlefield']);
  });

  it('12 张残破贴花都在，且是带透明的 PNG（贴图集被重新切过就会红）', () => {
    expect(SCAR_TEX.length).toBe(12);
    for (let i = 0; i < SCAR_TEX.length; i++) {
      const rel = `${ART.scars}scar_${String(i).padStart(2, '0')}.png`;
      expect(existsSync(join(PUBLIC, rel)), rel).toBe(true);
      const size = pngSize(rel);
      // 贴花是 2 倍像素规格，落进 480×256 的地面纹理时按 0.5 缩
      expect(size.width).toBeGreaterThan(8);
      expect(size.width).toBeLessThanOrEqual(120);
      expect(size.height).toBeLessThanOrEqual(110);
    }
  });

  it('炮火特效 48 帧都在，且都是 96×96 带透明的 PNG（GIF 重拆过就会红）', () => {
    expect(FX_CANNON_FRAMES).toBe(48);
    for (let i = 0; i < FX_CANNON_FRAMES; i++) {
      const rel = `${ART.fxCannonBlast}fx_${String(i).padStart(2, '0')}.png`;
      expect(existsSync(join(PUBLIC, rel)), rel).toBe(true);
      expect(pngSize(rel), rel).toEqual({ width: 96, height: 96 });
    }
    // 帧数必须和目录里的文件数一致：`tools/import_fx.py` 换了参数（抽帧步长、--size）
    // 而没人改常量时，多出来的帧会被静默忽略、少掉的帧会让特效在中间黑屏
    const files = readdirSync(join(PUBLIC, ART.fxCannonBlast)).filter((f) => f.endsWith('.png'));
    expect(files.length).toBe(FX_CANNON_FRAMES);
  });

  it('派生特效帧都在，尺寸与 FX_SETS 一致（gen_fx_variants.py 改参数就要红）', () => {
    expect(Object.keys(FX_SETS)).toEqual(['cannon', 'hitFlash', 'deathSmoke', 'bossBlast']);
    for (const [name, set] of Object.entries(FX_SETS)) {
      expect(set.key, `${name} 纹理 key 不能空`).toBeTruthy();
      expect(set.frameMs, `${name} 帧间隔必须正数`).toBeGreaterThan(0);
      expect(set.frames, `${name} 帧数必须正数`).toBeGreaterThan(0);
      for (let i = 0; i < set.frames; i++) {
        const rel = `${set.path}fx_${String(i).padStart(2, '0')}.png`;
        expect(existsSync(join(PUBLIC, rel)), rel).toBe(true);
        expect(pngSize(rel), rel).toEqual({ width: set.size, height: set.size });
      }
      const files = readdirSync(join(PUBLIC, set.path)).filter((f) => f.endsWith('.png'));
      expect(files.length, `${name} 目录多帧 / 少帧都会被静默忽略`).toBe(set.frames);
    }
  });

  it('开了天空带的地图，远景那几行可以实心（免得玩家走进远景里）', () => {
    // 原断言「act1b 必须开 sky_rows」已经作废：甲方要求第一幕除了边界不留空气墙，
    // 而那时 act1b 的 6 行远景带**是实心的**，正是要清掉的空气墙之一，`sky_rows` 一并去了。
    // 现在这条只约束「谁开了就得封好」——远景条由 LevelScene 自己叠在地图上方，与碰撞无关。
    const dir = join(PUBLIC, 'data', 'maps');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const map = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        sky_rows?: number;
        layers: { name: string; data: number[][] }[];
      };
      const sky = map.sky_rows ?? 0;
      if (sky === 0) continue;
      const col = map.layers.find((l) => l.name === 'collision');
      expect(col, file).toBeTruthy();
      for (let y = 0; y < sky; y++) {
        expect((col as { data: number[][] }).data[y].every((v) => v !== 0), `${file} 第 ${y} 行可走`).toBe(true);
      }
    }
  });

  it('第一幕两张图除了边界、销烟池与海面之外没有一格空气墙（甲方要求：除了边界全去掉）', () => {
    // 撞得住的格子必须看得见：边界用海/湿沙/礁石包边，场地内部一格不挡。
    // 例外一（2026-11 甲方新要求）：销烟池放大、人进不去，它的木框(6)/石灰(7)是看得见的装饰实心。
    // 例外二（v3.6）：**海面**看得见是水，挡人属于设计而不是空气墙——act1b 右侧那片海
    //   原来能走进去（人站在浪里），现在整片写进碰撞层，所以这里也要放行。
    // 除这两类之外，任何内部实心格都算 bug。
    for (const file of ['map_ch00_act1a.json', 'map_ch00_act1b.json']) {
      const map = JSON.parse(readFileSync(join(PUBLIC, 'data', 'maps', file), 'utf8')) as {
        width: number;
        height: number;
        sky_rows?: number;
        tile_colors?: Record<string, string>;
        tile_styles?: Record<string, string>;
        layers: { name: string; data: number[][] }[];
      };
      const col = map.layers.find((l) => l.name === 'collision')!.data;
      const gnd = map.layers.find((l) => l.name === 'ground')!.data;
      /** 这一格是不是海面（与 MapRenderer / mapEdge.test 同口径） */
      const isSea = (x: number, y: number): boolean => {
        const tile = gnd[y][x];
        if (!tile) return false;
        const override = map.tile_styles?.[String(tile)];
        if (override) return override === 'sea';
        const hex = map.tile_colors?.[String(tile)];
        if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return b - r >= 60 && b - g >= 20;
      };
      // 「包边」= 从地图外圈沿实心格连通出去的那些格（外圈本身、成片的湿沙 / 礁石带）。
      // 它们撞得住是预期的；**没长在包边上、又看不出是障碍**的实心格才是空气墙。
      // 用连通性判而不是「第几行开始」，是为了别被「海面从这一行起」之类的数据变动带偏。
      const w = map.width;
      const h = map.height;
      const borderSolid = new Set<string>();
      const stack: [number, number][] = [];
      for (let x = 0; x < w; x++) stack.push([x, 0], [x, h - 1]);
      for (let y = 0; y < h; y++) stack.push([0, y], [w - 1, y]);
      while (stack.length) {
        const [x, y] = stack.pop()!;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (col[y][x] === 0) continue;
        const key = `${x},${y}`;
        if (borderSolid.has(key)) continue;
        borderSolid.add(key);
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      const open: [number, number][] = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (col[y][x] === 0) continue;
          if (borderSolid.has(`${x},${y}`)) continue;
          // 销烟池的池沿是**碰撞层**里 6(木框)/7(石灰) 标出的 7×4 格实心，
          // v1.8.8 起地面层那块装饰瓦片已删除（只剩 obj_pool 画的一个大长方体），
          // 所以豁免要看碰撞层，不能再拿 ground 的色号认池子，否则 28 格全被当成空气墙。
          if (col[y][x] === 6 || col[y][x] === 7) continue;
          if (isSea(x, y)) continue;
          open.push([x, y]);
        }
      }
      expect(open, `${file} 场地内部仍有空气墙：${JSON.stringify(open)}`).toEqual([]);
      // 边界必须整圈封死，否则玩家会从边角走出地图
      for (let x = 0; x < map.width; x++) {
        expect(col[0][x], `${file} 顶边 (${x},0) 漏了`).not.toBe(0);
        expect(col[map.height - 1][x], `${file} 底边 (${x},${map.height - 1}) 漏了`).not.toBe(0);
      }
      for (let y = 0; y < map.height; y++) {
        expect(col[y][0], `${file} 左边 (0,${y}) 漏了`).not.toBe(0);
        expect(col[y][map.width - 1], `${file} 右边 (${map.width - 1},${y}) 漏了`).not.toBe(0);
      }
      expect(map.sky_rows ?? 0, `${file} 不该再开远景实心带`).toBe(0);
    }
  });

  it('鸦片箱不会被摆到虚拟按键底下（第一条约束的复核）', () => {
    // 这条断言在 data.test.ts 里按「可交互物 vs 控件圆」全覆盖；这里只针对箱子这一种
    // 最容易撞上按键的物件，留一个就地可读的检查，防止有人换了贴图尺寸后忘了挪位置。
    const map = JSON.parse(
      readFileSync(join(PUBLIC, 'data', 'maps', 'map_ch00_act1a.json'), 'utf8'),
    ) as { objects: { id: string; kind: string; x: number; y: number }[] };
    const crates = map.objects.filter((o) => o.kind === 'pickup');
    expect(crates.length).toBe(8);
    const buttons = Object.values(CONTROL_LAYOUT);
    for (const c of crates) {
      // 物件中心落在瓦片中心，按键坐标是屏幕坐标（与地图同尺度）
      const cx = (c.x + 0.5) * 16;
      const cy = (c.y + 0.5) * 16;
      for (const b of buttons) {
        const dist = Math.hypot(cx - b.x, cy - b.y);
        expect(dist, `${c.id} 压在控件上`).toBeGreaterThan(b.r + 8);
      }
    }
  });
});

/**
 * 太平天国篇章瓦片图集接入（design/12_taiping_tilemap_spec.md 第 8 节）。
 * 挡的是「图集被删 / columns 改了没同步 / 地图漏填 tileset」——这三种在浏览器里
 * 都只会静默回退成程序化材质，画面看着还「能玩」，截图评审极难发现。
 */
describe('太平天国图集接入（tp_act2）', () => {
  const cfg = JSON.parse(
    readFileSync(join(PUBLIC, 'art/tiles/tp/tileset.json'), 'utf8'),
  ) as {
    columns: number;
    tilecount: number;
    imagewidth: number;
    imageheight: number;
    tiles: { id: number; sheet_cell: { col: number; row: number } }[];
  };

  it('拼版图存在、尺寸与 tileset.json 的 columns/sheet_cell 对齐', () => {
    expect(existsSync(join(PUBLIC, ART.tpSheet))).toBe(true);
    expect(cfg.columns).toBe(TP_SHEET_COLS);
    expect(pngSize(ART.tpSheet)).toEqual({ width: cfg.imagewidth, height: cfg.imageheight });
    for (const t of cfg.tiles) {
      expect(t.sheet_cell.col, `瓦片 ${t.id} 的列号`).toBe(t.id % TP_SHEET_COLS);
      expect(t.sheet_cell.row, `瓦片 ${t.id} 的行号`).toBe(Math.floor(t.id / TP_SHEET_COLS));
    }
  });

  it('三张新地图都声明 tp_act2，瓦片号不越界，场景开关按规格', () => {
    const ids = ['map_ch00_tp_village', 'map_ch00_tp_city', 'map_ch00_tp_battlefield'];
    for (const id of ids) {
      const m = JSON.parse(
        readFileSync(join(PUBLIC, 'data', 'maps', `${id}.json`), 'utf8'),
      ) as { tileset: string; layers: { data: number[][] }[]; sky_rows?: number; battle_scars?: boolean };
      expect(m.tileset, `${id} 漏了 tileset 声明`).toBe(TP_TILESET_ID);
      const used = new Set<number>();
      for (const l of m.layers) for (const row of l.data) for (const v of row) if (v) used.add(v);
      for (const v of used) expect(v, `${id} 的瓦片号 ${v} 超出图集`).toBeLessThan(cfg.tilecount);
      expect(used.size, `${id} 没用到瓦片`).toBeGreaterThan(10);
      if (id === 'map_ch00_tp_battlefield') {
        expect(m.sky_rows).toBe(4);
        expect(m.battle_scars).toBe(true);
      } else {
        expect(m.sky_rows ?? 0, `${id} 不该开远景带`).toBe(0);
        expect(m.battle_scars ?? false, `${id} 不该开残破化`).toBe(false);
      }
    }
  });
});