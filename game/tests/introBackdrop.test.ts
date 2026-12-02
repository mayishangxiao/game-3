/**
 * 战斗开场卡底图（v3.7）。
 *
 * 起因是甲方一张截图：1851 年金田村的开场卡，背后停着一排炮舰和一海面浪花。
 * `backdropImage()` 只有一张 `bg_sea_red`（虎门海战的黄昏海面），九个开场卡全往上套。
 * 现在按**地图 id** 画对应的陆战底图（山村 / 城池 / 城破 / 胡同 / 衙门），
 * 海战仍用甲方那张全景，并用一层逐行渐变的遮罩替掉原来两块硬边压暗条。
 *
 * 这组测试锁五条，都是「改回去就复发」的：
 *  1. 每个开场卡节点的底图必须和它 `map_ref` 指的那张地图是同一个地方；
 *  2. 底图只许用 24 色盘（不许出现裸色号）；
 *  3. **必须先铺一整块不透明底色**——地平线余晖是半透明叠色，画在透明画布上会留下
 *     一条 6px 的缝，把身下的地图透出来（实拍是一条横贯全屏的橄榄绿噪带）；
 *  4. 文字安全区：`INTRO_LAYOUT` 里各块不能互相压，遮罩在文字区要够暗、且不能有硬边跳变；
 *  5. 天光是**黄昏**不是夜色：六段色阶逐段变亮、地平线够亮，但顶上仍压得住金字标题。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  INTRO_LAYOUT,
  INTRO_SCRIM_STOPS,
  artDimAt,
  introKindLabel,
  introKindOf,
  scrimAlphaAt,
  type IntroKind,
} from '../src/core/introCard';
import { PALETTE } from '../src/core/constants';

const ROOT = process.cwd();
const src = readFileSync(join(ROOT, 'src', 'gfx', 'IntroBackdrop.ts'), 'utf8');
const sceneSrc = readFileSync(join(ROOT, 'src', 'scenes', 'LevelScene.ts'), 'utf8');
const constSrc = readFileSync(join(ROOT, 'src', 'core', 'constants.ts'), 'utf8');

/** 相对亮度（只用来比「哪一段更亮」，不做显示） */
function luminance(c: number): number {
  return 0.299 * ((c >> 16) & 0xff) + 0.587 * ((c >> 8) & 0xff) + 0.114 * (c & 0xff);
}

interface NodeDef {
  id: string;
  map_ref?: string | null;
  banner?: { time: string; place: string; scene?: 'sea' | 'land' };
}
const nodes = (
  JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8')) as {
    nodes: NodeDef[];
  }
).nodes.filter((n) => n.banner);

describe('开场卡底图：按地图 id 认地方', () => {
  it('每个开场卡节点的底图都和它那张地图对得上', () => {
    const expected: Record<string, IntroKind> = {
      map_ch00_act1b: 'sea', // 虎门：海面
      map_ch00_tp_village: 'village', // 金田村
      map_ch00_tp_city: 'city', // 天王府 / 东王府
      map_ch00_tp_battlefield: 'fall', // 天京城墙缺口
      map_ch00_act3_sea: 'sea', // 黄海大东沟
      map_ch00_act4_beijing: 'alley',
      map_ch00_act5_wuchang: 'yamen',
    };
    expect(nodes.length).toBeGreaterThanOrEqual(9);
    for (const n of nodes) {
      const key = String(n.map_ref ?? '');
      expect(expected[key], `${n.id} 的 map_ref=${key} 没有对应的底图`).toBeTruthy();
      expect(introKindOf(key), `${n.id}（${n.banner?.place}）底图认错了`).toBe(expected[key]);
    }
  });

  it('陆战的底图和海战的不一样（老版九张卡全是海面图）', () => {
    const landNodes = nodes.filter((n) => n.banner?.scene === 'land');
    expect(landNodes.length).toBeGreaterThanOrEqual(7);
    const kinds = new Set(landNodes.map((n) => introKindOf(n.map_ref)));
    expect(kinds.has('sea')).toBe(false);
    // 七张陆战卡至少分出四种地方，否则等于没做
    expect(kinds.size).toBeGreaterThanOrEqual(4);
    for (const k of kinds) expect(introKindLabel(k)).not.toBe('');
  });

  it('认不出来的地图回落到海面（新增地图不会突然没背景）', () => {
    expect(introKindOf(undefined)).toBe('sea');
    expect(introKindOf(null)).toBe('sea');
    expect(introKindOf('map_not_here')).toBe('sea');
  });

  it('五种陆战底图都登记了画法', () => {
    for (const k of ['village', 'city', 'fall', 'alley', 'yamen'] as const) {
      expect(src, `${k} 没登记画笔`).toContain(`${k}: draw`);
    }
  });
});

describe('开场卡底图：只用 24 色盘', () => {
  it('源码里没有裸色号（颜色必须从 PALETTE 取）', () => {
    // 注释里也不许写 #RRGGBB，否则很容易被后来的人复制成真色值
    const hexLiteral = src.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    expect(hexLiteral, `发现裸色号：${hexLiteral.join(', ')}`).toEqual([]);
    // 0xffffff 是 hex() 里的位掩码，不是颜色
    const numLiteral = (src.match(/\b0x[0-9a-fA-F]{6}\b/g) ?? []).filter((v) => v !== '0xffffff');
    expect(numLiteral, `发现裸色号：${numLiteral.join(', ')}`).toEqual([]);
  });

  it('用到的 PALETTE 键都存在', () => {
    const used = [...src.matchAll(/PALETTE\.([a-zA-Z]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(20);
    for (const key of new Set(used)) {
      expect(PALETTE, `PALETTE 里没有 ${key}`).toHaveProperty(key);
    }
  });
});

describe('开场卡底图：不许留透明缝', () => {
  it('先铺满不透明底色，再叠半透明的天光 / 余晖', () => {
    const baseAt = src.indexOf('band(ctx, 0, VIEW_H, PALETTE.night)');
    const painterAt = src.indexOf('PAINTERS[kind](ctx, horizon)');
    expect(baseAt, '缺整屏不透明底色：半透明余晖带会把身下的地图透出来').toBeGreaterThan(0);
    expect(painterAt).toBeGreaterThan(baseAt);
  });
});

describe('开场卡排版：文字安全区', () => {
  it('标题 / 地点 / 文字块 / 提示行按顺序排开，互不重叠', () => {
    expect(INTRO_LAYOUT.titleBottom).toBeLessThanOrEqual(INTRO_LAYOUT.placeTop);
    expect(INTRO_LAYOUT.placeBottom).toBeLessThanOrEqual(96);
    expect(INTRO_LAYOUT.horizon).toBeLessThanOrEqual(INTRO_LAYOUT.textTop);
    // 文字块实测底边落在 245，提示行在 252
    expect(INTRO_LAYOUT.textBottom).toBeGreaterThanOrEqual(240);
    expect(INTRO_LAYOUT.textBottom).toBeLessThan(INTRO_LAYOUT.hintTop);
    // 近景地面带不许横穿最后一行字
    expect(INTRO_LAYOUT.groundTop).toBeGreaterThan(INTRO_LAYOUT.textBottom - 4);
    expect(INTRO_LAYOUT.groundTop).toBeLessThanOrEqual(INTRO_LAYOUT.hintTop);
  });

  it('遮罩：文字区有底但不糊图，顶部与底部更暗，且没有硬边跳变', () => {
    const textRow = Math.round((INTRO_LAYOUT.textTop + INTRO_LAYOUT.textBottom) / 2);
    expect(scrimAlphaAt(textRow)).toBeGreaterThanOrEqual(0.18);
    expect(scrimAlphaAt(textRow)).toBeLessThanOrEqual(0.32);
    expect(scrimAlphaAt(0)).toBeGreaterThanOrEqual(0.45);
    expect(scrimAlphaAt(269)).toBeGreaterThanOrEqual(0.5);
    // 老版是两块硬边矩形，在 y=92 / y=226 各留一条横线；逐行渐变不许有 0.1 以上的台阶
    for (let y = 1; y < 270; y++) {
      expect(Math.abs(scrimAlphaAt(y) - scrimAlphaAt(y - 1)), `y=${y} 遮罩跳变过大`).toBeLessThan(0.1);
    }
    // 断点必须递增，否则插值会倒回去
    for (let i = 1; i < INTRO_SCRIM_STOPS.length; i++) {
      expect(INTRO_SCRIM_STOPS[i][0]).toBeGreaterThan(INTRO_SCRIM_STOPS[i - 1][0]);
    }
  });
});

describe('开场卡底图：黄昏天光', () => {
  it('天光带由暗到亮逐级递进，地平线足够亮（是黄昏不是深夜）', () => {
    // 只取天光带：`band(ctx, y0, y1, PALETTE.key)`，且 y0 / y1 都是数字或 horizon。
    // 下面那些 band(horizon+6, textTop) / band(groundTop, VIEW_H) 是地面层，不在此列。
    const bands = [...src.matchAll(/band\(ctx, (\d+), (\d+|horizon), PALETTE\.(\w+)\)/g)].map((m) => ({
      y0: Number(m[1]),
      y1: m[2] === 'horizon' ? INTRO_LAYOUT.horizon : Number(m[2]),
      key: m[3],
      lum: luminance((PALETTE as Record<string, number>)[m[3]]),
    }));
    expect(bands.length, '天光带至少要五段，太少会读成一块平色').toBeGreaterThanOrEqual(5);
    // 首尾相接、不许有缝也不许叠（叠了会出「比上下都亮」的一条）
    for (let i = 1; i < bands.length; i++) {
      expect(bands[i].y0, `第 ${i + 1} 段天光没接上一段`).toBe(bands[i - 1].y1);
    }
    expect(bands[0].y0).toBe(0);
    // 逐段变亮：调色盘是硬边色阶，落差靠的是色阶本身
    for (let i = 1; i < bands.length; i++) {
      expect(bands[i].lum, `第 ${i + 1} 段（${bands[i].key}）比上一段还暗`).toBeGreaterThan(
        bands[i - 1].lum,
      );
    }
    // 顶上得压得住 22px 金字标题
    expect(bands[0].lum, '最上面那段太亮，金字标题会糊').toBeLessThanOrEqual(32);
    // 地平线那段要真的是「落日把天边漂白」，否则又退回夜色（v3.7 首版就是这个问题）
    expect(bands[bands.length - 1].key).not.toMatch(/^(ink|night)$/);
    expect(bands[bands.length - 1].lum, '地平线不够亮 —— 这是夜色，不是黄昏').toBeGreaterThanOrEqual(100);
    // 一处细节：标题（y18）所在的那段不能已经亮起来
    const atTitle = bands.find((b) => b.y0 <= INTRO_LAYOUT.titleTop && b.y1 > INTRO_LAYOUT.titleTop);
    expect(atTitle?.lum ?? 0).toBeLessThanOrEqual(48);
  });
});

describe('开场卡接线', () => {
  it('LevelScene 用新底图 + 一张遮罩，不再画那两块硬边压暗条', () => {
    expect(sceneSrc).toContain("from '../gfx/IntroBackdrop'");
    expect(sceneSrc).toContain("from '../core/introCard'");
    expect(sceneSrc).toContain('introBackdropImage(this, introKind)');
    expect(sceneSrc).toContain('introScrimImage(this)');
    expect(sceneSrc, '两块硬边压暗条又回来了').not.toContain('VIEW_W, 92, PALETTE.ink');
    expect(sceneSrc, '底部硬边压暗条又回来了').not.toContain('VIEW_H - 44, VIEW_W, 88');
  });

  it('卡片文字的位置读 INTRO_LAYOUT（底图按同一份分区避让）', () => {
    expect(sceneSrc).toContain('${INTRO_LAYOUT.titleTop}');
    expect(sceneSrc).toContain('${INTRO_LAYOUT.placeTop}');
    // 文字块锚在底边（textBottom），内容多了往上长 —— 见 tests/introCard.test.ts
    expect(sceneSrc).toContain('INTRO_LAYOUT.textBottom');
    expect(sceneSrc).toContain('${INTRO_LAYOUT.hintTop}');
  });
});

/**
 * v3.11：五类开场卡底图**全部**换成「几何风格」位图（圆 / 方 / 三角 + 干净线条）。
 *
 * 甲方连着两轮提要求：先是「按当前这种画风生成更简单的几何版本」，再是
 * 「所有背景都按这种风格处理，但要比现在更充实」。所以 v3.9 那张 AI 像素画退役，
 * 五类地方统一由 `tools/gen_intro_geo.py` 用项目 24 色盘程序化生成。
 *
 * 锁四件事：
 *  1. 五张图都在、都是 480×270、都小到能证明「没有纹理」（>2KB 挡色块占位，<24KB 挡噪点）；
 *  2. 常量 / preload / `ART_BACKDROPS` 三处一一对齐 —— 少一处就静默回落剪影；
 *  3. 地物基座不压文字块（GROUND_Y ≤ textTop），城门拱落在墙身之内；
 *  4. 位图分支「先画图、再压暗」，顺序反了图会把人肩膀盖到字上。
 */
describe('开场卡底图：五张几何风格位图（v3.11）', () => {
  const genSrc = readFileSync(join(ROOT, 'tools', 'gen_intro_geo.py'), 'utf8');
  /** kind → 文件名：顺序就是 `ART_BACKDROPS` 的期望顺序 */
  const ARTS: ReadonlyArray<readonly [string, string]> = [
    ['village', 'intro_jintian_geo.png'],
    ['city', 'intro_tianjing_geo.png'],
    ['fall', 'intro_battlefield_geo.png'],
    ['alley', 'intro_hutong_geo.png'],
    ['yamen', 'intro_yamen_geo.png'],
  ];

  it('五张图都在 public/art/bg 下：480×270，且体积证明「没有纹理」', () => {
    for (const [, name] of ARTS) {
      const buf = readFileSync(join(ROOT, 'public', 'art', 'bg', name));
      expect(buf.slice(1, 4).toString('latin1'), `${name} 不是 PNG`).toBe('PNG');
      expect(buf.readUInt32BE(16), `${name} 宽不是 480`).toBe(480);
      expect(buf.readUInt32BE(20), `${name} 高不是 270`).toBe(270);
      // 纯几何色块压得很小（当前 3.4~7.4KB）；超过 24KB 说明混进了噪点 / 渐变
      expect(buf.length, `${name} 混进纹理了，几何风格就没了`).toBeLessThan(24 * 1024);
      expect(buf.length, `${name} 太小，疑似被换成一块纯色占位`).toBeGreaterThan(2 * 1024);
    }
  });

  it('生成器的调色表就是 PALETTE 那 24 色（一个都不许自己调）', () => {
    const pairs = [...genSrc.matchAll(/"(\w+)": 0x([0-9A-Fa-f]{6})/g)].map(
      (m) => [m[1], parseInt(m[2], 16)] as const,
    );
    expect(pairs.length, '调色表条目数不对').toBe(Object.keys(PALETTE).length);
    for (const [key, value] of pairs) {
      expect((PALETTE as Record<string, number>)[key], `PALETTE 里没有 ${key}`).toBe(value);
    }
  });

  it('生成器自带两道自检：越界色号 / 体积超限都直接非零退出', () => {
    expect(genSrc, '缺「每像素都在 24 色盘内」的自检').toContain('stray');
    expect(genSrc, '缺体积上限（混进纹理时不会报错）').toContain('MAX_BYTES');
    expect(genSrc, '自检失败没有返回非零').toMatch(/return 1 if bad else 0/);
  });

  it('五类全部登记：ART 路径 / BG_TEX / preload / ART_BACKDROPS 一处不落', () => {
    const block = src.match(/const ART_BACKDROPS[^{]*\{([\s\S]*?)\};/);
    expect(block, 'ART_BACKDROPS 被删了').toBeTruthy();
    const keys = [...(block?.[1] ?? '').matchAll(/^\s*(\w+):/gm)].map((m) => m[1]);
    expect(keys).toEqual(ARTS.map(([k]) => k));
    ARTS.forEach(([kind, name], i) => {
      const texKey = ['introVillage', 'introCity', 'introFall', 'introAlley', 'introYamen'][i];
      expect(constSrc, `ART 里没有 /bg/${name}`).toContain(`/bg/${name}`);
      expect(src, `ART_BACKDROPS.${kind} 没接上`).toContain(`${kind}: BG_TEX.${texKey}`);
      expect(sceneSrc, `preload 没加载 ${texKey} —— 线上会静默回落剪影`).toContain(
        `BG_TEX.${texKey}`,
      );
    });
    // 回落必须还在：缺图时走 PAINTERS，不能白屏
    expect(src).toContain('PAINTERS[kind](ctx, horizon)');
    for (const k of ['village', 'city', 'fall', 'alley', 'yamen'] as const) {
      expect(src).toContain(`${k}: draw`);
    }
  });

  it('v3.12：马面是斜切梯形、豁口是逐级塌进去的漏斗（改回去就复发）', () => {
    const fallSrc =
      genSrc.slice(genSrc.indexOf('def scene_fall'), genSrc.indexOf('def scene_alley')) || '';
    const bastionSrc = genSrc.slice(genSrc.indexOf('def bastion('), genSrc.indexOf('def hut('));

    // 马面：本体必须是梯形（收分），且不许再自戴一道压顶帽 ——
    // 「矩形 + 自己的压顶 + 两排箭孔」在夜色墙身上就是甲方说的「带窗的楼」。
    expect(bastionSrc, 'bastion 没了').toContain('chamfer');
    expect(bastionSrc, '马面本体必须是梯形 poly').toContain('poly(d, [(x0 + chamfer, top)');
    expect(bastionSrc, '马面又戴回压顶帽了').not.toMatch(/rect\(d, x0 - 2, top/);

    // 豁口：逐行把天回填 = 缺口长在剪影上；不是墙上挖一个矩形洞再摆几块阶梯。
    // v3.13 起回填**不再染红**（红色全交给洞底的火池），但「逐行取天光」这件事不许丢。
    // v3.14 起「天」是一张独立的烟图，回填改成**读那张图的像素**（见下一条用例）：
    // 再写一个和画笔并行的采样器，两份数据迟早对不上，豁口里就会露出颜色不对的天。
    expect(fallSrc, '豁口没有回填天（会变成墙上的矩形洞）').toContain('smoke_px[lx, y]');
    // 错台剖面：左段的墙边越往上越靠右、右段越往上越靠左 —— 也就是「缺口上宽下窄」。
    // 反过来画，砖石就成了往上飘的，破口立刻读成一座牌坊。
    const profileXs = (name: string): number[] => {
      const line = fallSrc.split('\n').find((l) => l.trim().startsWith(`${name} =`)) ?? '';
      expect(line, `${name} 剖面读数被删了`).toContain('GROUND_Y');
      return [...line.matchAll(/\(\s*[^,]+,\s*[^,]+,\s*([^)]+)\)/g)]
        .slice(0, -1)
        .map((m) => Number(m[1].trim()));
    };
    const left = profileXs('LSTEP');
    const right = profileXs('RSTEP');
    expect(left.length, '左段至少要两级错台').toBeGreaterThanOrEqual(2);
    for (let i = 1; i < left.length; i++) {
      expect(left[i], '左段错台没有越往上越窄').toBeGreaterThan(left[i - 1]);
    }
    for (let i = 1; i < right.length; i++) {
      expect(right[i], '右段错台没有越往上越窄').toBeLessThan(right[i - 1]);
    }

    // 墙面必须比夜色亮一档：night 压暗后和 ink 地面只差五六个色阶，墙就没了
    expect(fallSrc, '墙身又铺回 night 了').toContain('rect(d, x0, top, x1, GROUND_Y, "plumDark")');
    expect(fallSrc, '马面该比墙面亮一档').toContain('body="plumMid"');
  });

  it('v3.13：城破卡的「交战」是打出来的（双方、血、地面杂物各有唯一画法）', () => {
    const fallSrc =
      genSrc.slice(genSrc.indexOf('def scene_fall'), genSrc.indexOf('def scene_alley')) || '';

    // 双方必须**接上**：两排人隔着一条真空站着，读出来就是「两支军队在墙下集合」。
    expect(fallSrc, '清军没有近战姿态（抡枪托）').toContain('pose="parry"');
    expect(fallSrc, '太平军没有冲锋姿态').toContain('pose="charge"');

    // 阵营靠「旗 + 号衣」分开：红旗给太平军、indigo 号旗给清军，都插在墙头上。
    // 全卡只有这两杆旗能一眼分出「谁是谁」，删了就只能靠数人头。
    expect(fallSrc, '太平军的红旗没了').toMatch(/flag\(d, \d+, \d+, \d+, face="red"/);
    expect(fallSrc, '清军的号旗没了').toMatch(/flag\(d, \d+, \d+, \d+, face="indigo"/);

    // 血：泊 + 溅两种都要有 —— 只有泊是「打完了」，只有溅是「刚打中」。
    expect(fallSrc, '没有血泊').toContain('blood_pool(');
    expect(fallSrc, '没有溅血').toContain('blood_spray(');

    // 路面必须是**一个梯形**：一段段错台在 480 宽下读成一级级台阶（像 bug）。
    expect(fallSrc, '路面的梯形没了').toContain(
      'poly(d, [(210, GROUND_Y), (270, GROUND_Y), (372, H), (108, H)], "plumDark")',
    );

    // 地面杂物：一样都不能少（少一样就退回「空荡荡的一片黑」）
    for (const [call, what] of [
      ['rubble(d, rnd,', '碎石'],
      ['arrows_stuck(d, rnd,', '插在地上的箭'],
      ['cart_down(d,', '翻倒的车'],
      ['cannon(d,', '洋炮'],
      ['shield_down(d,', '丢下的盾'],
      ['drum_down(d,', '军鼓'],
      ['barrel_down(d,', '翻倒的水桶'],
      ['footprints(d,', '脚印'],
    ] as const) {
      expect(fallSrc, `地上没有${what}`).toContain(call);
    }

    // 尘土只能是空气里 1px 的浮尘：贴地的扁椭圆试过两版，都读成「一排水坑 / 荷叶」。
    expect(fallSrc, '尘土又画成贴地的扁片了').toContain('rect(d, mx, my, mx + 1, my + 1, "plumMid")');
  });

  it('v3.15：城破卡的天是被火烤红的浓烟（云块成团、光从云缝透、天空随机与主体解耦）', () => {
    // 从注释块起截，才包含 SKY_RAMP / SKY_BANKS / SMOKE_SKY_SEED 这些常量定义
    const skySrc =
      genSrc.slice(genSrc.indexOf('火红硝烟天（城破专用）'), genSrc.indexOf('def smoke_column')) || '';
    const colSrc =
      genSrc.slice(genSrc.indexOf('def smoke_column'), genSrc.indexOf('def canvas_of')) || '';
    const fallSrc =
      genSrc.slice(genSrc.indexOf('def scene_fall'), genSrc.indexOf('def scene_alley')) || '';

    expect(skySrc, '火红硝烟天没了').not.toHaveLength(0);
    expect(fallSrc, 'scene_fall 没用硝烟天').toContain('make_smoke_sky(rnd)');

    // ① 天空随机**必须与主体解耦**：独立 seed + 不碰传进来的共享 rnd。
    //    天空里多消耗/少消耗一次 rnd，地面火星 / 碎石 / 浮尘就整体漂一次位
    //    （v3.15 中途换画法时曾漂移 3558px）。形参写成 `_rnd` 就是「故意不用」的标记。
    expect(skySrc, '天空没用独立 seed').toContain('SMOKE_SKY_SEED');
    expect(skySrc, '天空又去消耗共享 rnd 了').toContain('def make_smoke_sky(_rnd: random.Random)');
    expect(skySrc, '没有真的新建独立 Random').toContain('random.Random(SMOKE_SKY_SEED)');

    // ② 色阶只能**从下往上（亮→暗）**铺：底色先通铺最亮的 red，再按边界从大到小
    //    逐层往上压暗。反了整片天只剩最后一层的颜色（v3.14 中途糊成过一块灰）。
    expect(skySrc, '底色不是火红 red').toContain('Image.new("RGB", (W, HORIZON), rgb("red"))');
    const ramp = skySrc.match(/SKY_RAMP:[^=]*=\s*\(([\s\S]*?)\n\)/);
    expect(ramp, 'SKY_RAMP 没了').not.toBeNull();
    const edges = [...(ramp?.[1] ?? '').matchAll(/"(\w+)",\s*(\d+),\s*(\d+)/g)]
      .map((m) => ({ color: m[1], y: Number(m[2]) }));
    expect(edges.length, '色阶不足四层').toBeGreaterThanOrEqual(4);
    for (let i = 1; i < edges.length; i++) {
      expect(edges[i].y, '色界没有从下往上递减（顺序反了天会只剩一色）').toBeLessThan(edges[i - 1].y);
    }
    expect(edges[0].color, '最下面那层该最亮（redDark 压在 red 上）').toBe('redDark');
    expect(edges[edges.length - 1].color, '天顶该是墨，压得住金字标题').toBe('ink');

    // ③ 火红必须是主色，三档红都在 —— **和 v3.14 正好相反**。
    //    v3.14 冷灰硝烟的规矩是「天上不画红光」；v3.15 甲方要的是「更浓烈的火红色」，
    //    所以 red / redDark / redBright 都得到场，谁删掉谁就是把这轮需求改回去了。
    for (const red of ['"red"', '"redDark"', '"redBright"']) {
      expect(skySrc, `火红天里缺了 ${red}`).toContain(red);
    }

    // ④ 暗云必须是**有厚度的块**，不是圆 / 扁椭圆 / 向下半圆 / 满屏独立 1px 横条：
    //    一排圆＝黑泡泡、扁椭圆＝飞碟、向下半圆＝吊环拱门、逐行独立横条＝红黑百叶窗。
    expect(skySrc, '云块 bank() 没了').toContain('def bank(');
    expect(skySrc, '云块没有「底平顶台阶」的厚度').toContain('steps = (1.0, 1.0, 0.72, 0.45, 0.24)');
    for (const bad of ['disc(', 'oval(', 'pieslice']) {
      expect(skySrc, `天空又用 ${bad} 拼云了（泡泡 / 飞碟 / 拱门）`).not.toContain(bad);
    }
    expect(skySrc, '又逐行独立铺满全天横条了（百叶窗）').not.toContain('while x < W');

    // ⑤ 火光靠**云缝透红**：越靠中轴云越稀（sparse*near）、中央云被烤暖（brownDeep），
    //    不铺满全宽亮带（＝红纸），也不逐段抽样染红碎条（＝条纹布）。
    expect(skySrc, '中央云缝稀疏度没了').toContain('sparse * near');
    expect(skySrc, '中央云没被烤成暖褐，光影对比会塌').toContain('tone = "brownDeep"');
    expect(skySrc, '又逐段抽样染红碎条了').not.toContain('SKY_LIFT');

    // ⑥ 烟柱仍是**逐行定宽**横杠，不许用圆拼（等半径＝柱子、变粗＝烟囱、忽大忽小＝蘑菇）。
    expect(colSrc, '烟柱又用圆拼了').not.toContain('disc(');
    expect(colSrc, '烟柱不是逐行横杠').toMatch(/rect\(d, cx - max\(2, int\(w\)\), yy,/);

    // ⑦ 天顶保金字标题：一条极暗带 + 几条 night 短杠，别死黑成一块板（＝黑山脊）。
    expect(skySrc, '天顶没压暗，金字会花').toContain('rect(d, 0, 0, W, 6, "ink")');

    // ⑧ 豁口回填读的是**同一张烟图**（不再有第二份采样器），且 plumDark 必须换 night ——
    //    照抄的话豁口整块隐形，只剩上下两截暗，读成一个断层。
    expect(fallSrc, '豁口没有读烟图像素').toContain('smoke_px = smoke.load()');
    expect(fallSrc, 'plumDark 没换 night，豁口会隐形').toContain('"night" if run_name == "plumDark"');
    expect(genSrc, 'RGB_TO_NAME 没了').toContain('RGB_TO_NAME = {rgb(k): k for k in PALETTE}');
  });

  it('地物基座在文字块上方（压进 110 就等于把「战力对比」摁在墙上）', () => {
    const num = (name: string) => Number(genSrc.match(new RegExp(`^${name} = (\\d+)`, 'm'))?.[1] ?? 0);
    const ground = num('GROUND_Y');
    const horizon = num('HORIZON');
    const gateTop = num('GATE_TOP');
    const gateR = num('GATE_R');
    expect(ground).toBeGreaterThan(0);
    expect(horizon).toBeLessThan(ground);
    expect(ground, '地平面压进文字区了').toBeLessThanOrEqual(INTRO_LAYOUT.textTop);
    // 城门拱也要落在墙里：拱顶在墙头以上、起拱线不越过地面线
    expect(gateTop).toBeLessThan(ground);
    expect(gateTop + gateR).toBeLessThanOrEqual(ground);
  });

  it('先铺图再压暗（顺序反了压暗层会被图盖掉）', () => {
    const drawAt = src.indexOf('ctx.drawImage(src, 0, 0, VIEW_W, VIEW_H)');
    const dimAt = src.indexOf('paintArtDim(ctx)');
    expect(drawAt, '没有把整幅图铺到画布上').toBeGreaterThan(0);
    expect(dimAt, '位图分支没压暗').toBeGreaterThan(drawAt);
    // 图必须铺在「不透明底色」之后，缺图 / 尺寸不足时不透出身下的地图
    const baseAt = src.indexOf('band(ctx, 0, VIEW_H, PALETTE.night)');
    expect(baseAt).toBeLessThan(drawAt);
  });

  it('压暗曲线：天光不被压死、文字区压得住、逐行无跳变', () => {
    expect(artDimAt(0)).toBeLessThanOrEqual(0.12);
    expect(artDimAt(30)).toBeLessThanOrEqual(0.12);
    for (const y of [INTRO_LAYOUT.textTop, 150, 200, INTRO_LAYOUT.textBottom]) {
      expect(artDimAt(y), `y=${y} 压得不够，13px 正文会花`).toBeGreaterThanOrEqual(0.4);
    }
    for (const y of [INTRO_LAYOUT.textTop, 180, INTRO_LAYOUT.textBottom]) {
      const keep = (1 - artDimAt(y)) * (1 - scrimAlphaAt(y));
      expect(keep, `y=${y} 底图太亮`).toBeLessThanOrEqual(0.45);
    }
    for (let y = 1; y < 270; y++) {
      expect(Math.abs(artDimAt(y) - artDimAt(y - 1)), `y=${y} 压暗跳变过大`).toBeLessThan(0.02);
    }
  });
});
