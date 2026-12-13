/**
 * 开场卡文案（v3.8）。
 *
 * 卡片是 480×270 的定尺版面，文字挤在 `INTRO_LAYOUT.textTop..textBottom` 这 136px 里：
 * 小标题 + 我 / 敌 / 差距 + （可选）这一仗的分量 + 两行兵力，一共最多六行。
 * 这里锁的是**行数**，不是字面：一行装不下就会自动折成两行，整块往下顶，
 * 最后压到「点击开始战斗」上（老版就是这么撞的，甲方截图里的「文字重叠」）。
 *
 * 判据是「估算行宽」而不是「字数」：中文按 1em、ASCII 按 0.5em 折算，
 * 再和容器的可用宽度比。改文案时只要没超，就不用担心某张卡在手机端折行。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { INTRO_LAYOUT, introKindOf, scrimAlphaAt } from '../src/core/introCard';

const ROOT = process.cwd();

interface PowerDef {
  title?: string;
  ours: string;
  enemy: string;
  gap?: string;
  impact?: string;
}
interface BannerNode {
  id: string;
  banner?: {
    time: string;
    /** v3.21 事件名：卡片版头的第二行，写清「这一仗是什么事」 */
    event?: string;
    place: string;
    ours?: string;
    enemy?: string;
    scene?: 'sea' | 'land';
    power?: PowerDef;
  };
}

const nodes: BannerNode[] = readdirSync(join(ROOT, 'public', 'data', 'nodes'))
  .filter((f) => f.endsWith('.json'))
  .flatMap(
    (f) =>
      (
        JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'nodes', f), 'utf8')) as {
          nodes: BannerNode[];
        }
      ).nodes.filter((n) => n.banner),
  );

/** 文案宽度：中文 / 全角标点算 1em，ASCII（数字、空格、字母）算 0.5em */
function widthEm(s: string): number {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) < 0x2000 ? 0.5 : 1;
  return w;
}

/** 文字块左右留的量：left:96 + right:38（与 `showBattleIntro()` 的 HTML 一致） */
const BLOCK_W = 480 - 96 - 38;
/** 「我 / 敌」这两个标签占的宽：1 字 13px + 右边距 6px */
const TAG_W = 19;
/** 兵力块的内边距 + 「我方 / 敌军」标签（2 字 12px + 右边距 10px） */
const TROOP_CHROME = 14 + 34;

/** 一行最多能放多少 em（13px 正文） */
const powerLineLimit = (BLOCK_W - TAG_W) / 13;
const troopLineLimit = (BLOCK_W - TROOP_CHROME) / 13;
/** 分量行是 12px，没有标签 */
const impactLineLimit = BLOCK_W / 12;

/**
 * 事件名那一行（16px）的最宽：`INTRO_LAYOUT.centerGap` 是 130..350 = 220px，
 * 220 / 16 ≈ 13.75em，留一点余量取 13.5。超了就会压到两侧剪影、并在手机上折行。
 */
const EVENT_EM_LIMIT = 13.5;

describe('开场卡文案：一行装得下', () => {
  it('九张卡都在（少一张说明数据被误删）', () => {
    expect(nodes.length).toBe(9);
  });

  it('战力对比三行各自不折行', () => {
    for (const n of nodes) {
      const p = n.banner?.power;
      expect(p, `${n.id} 没有 power 块`).toBeTruthy();
      if (!p) continue;
      for (const [key, val] of [
        ['ours', p.ours],
        ['enemy', p.enemy],
      ] as const) {
        expect(widthEm(val), `${n.id} 的 ${key} 太长，会折行：${val}`).toBeLessThanOrEqual(powerLineLimit);
      }
      if (p.gap) {
        // gap 没有标签，整行都归它
        expect(widthEm(p.gap), `${n.id} 的差距行太长，会折行：${p.gap}`).toBeLessThanOrEqual(
          BLOCK_W / 13,
        );
      }
    }
  });

  it('兵力两行不折行（标签占掉一截，容得下的字更少）', () => {
    for (const n of nodes) {
      for (const [key, val] of [
        ['ours', n.banner?.ours],
        ['enemy', n.banner?.enemy],
      ] as const) {
        if (!val) continue;
        expect(widthEm(val), `${n.id} 的兵力行（${key}）会折行：${val}`).toBeLessThanOrEqual(
          troopLineLimit,
        );
      }
    }
  });

  it('「这一仗的分量」只有金田那张用，且一行装得下', () => {
    const withImpact = nodes.filter((n) => n.banner?.power?.impact);
    expect(withImpact.map((n) => n.id)).toContain('nd_1851_jintian_uprising');
    for (const n of withImpact) {
      const t = n.banner?.power?.impact ?? '';
      expect(widthEm(t), `${n.id} 的分量行太长，会折行：${t}`).toBeLessThanOrEqual(impactLineLimit);
      // 这行是补白，不许塞参数（参数在上面的我 / 敌 里）
      expect(t, `${n.id} 的分量行不像「影响」：${t}`).toMatch(/此后|后来|此后|十四年|年间|自此/);
    }
  });

  it('九张卡都有事件名：写清「这一仗是什么事」，不是只写地点（v3.21）', () => {
    // 甲方原话「不要[只]说地点，给我写上事件名称，有信息量，比如
    // 「天王洪秀全vs东王杨秀清」「金田起义」」——事件名是版头第二行大字，
    // 地点退成小字；两行同文就说明又退回「只有地点」了。
    for (const n of nodes) {
      const ev = n.banner?.event?.trim() ?? '';
      expect(ev, `${n.id} 缺事件名（只剩地点：${n.banner?.place}）`).toBeTruthy();
      expect(ev, `${n.id} 的事件名与地点重复：${ev}`).not.toBe(n.banner?.place);
      // 至少带一个「结构」：事件 · 细节，或者 A vs B（关键人物直接对撞）
      expect(ev, `${n.id} 的事件名没有冲突结构（缺「·」或「vs」）：${ev}`).toMatch(/·|vs/);
      expect(widthEm(ev), `${n.id} 的事件名太长，版头会折行：${ev}`).toBeLessThanOrEqual(
        EVENT_EM_LIMIT,
      );
    }
  });

  it('文案里没有换行符与连续空格（会把估算的行高全打乱）', () => {
    for (const n of nodes) {
      const all = [
        n.banner?.power?.ours,
        n.banner?.power?.enemy,
        n.banner?.power?.gap,
        n.banner?.power?.impact,
        n.banner?.ours,
        n.banner?.enemy,
      ].filter(Boolean) as string[];
      for (const s of all) {
        expect(s, `${n.id} 的文案里有换行：${s}`).not.toMatch(/[\n\r]/);
        expect(s, `${n.id} 的文案里有连续空格：${s}`).not.toMatch(/ {2,}/);
      }
    }
  });
});

describe('开场卡文案：整块高度放得进安全区', () => {
  it('五行文字 + 两行兵力不超过 textTop..textBottom', () => {
    // 与 `showBattleIntro()` 的样式同步：标题 13px/1.25 + 2 底边距、正文 13px/1.3、
    // 差距行上边距 4、分量行 12px/1.3 + 上边距 3、兵力块 上边距 4 + 上下内边距 2 + 两行 13px/1.3。
    const H = {
      title: 13 * 1.25 + 2,
      line: 13 * 1.3,
      gapTop: 4,
      impact: 12 * 1.3 + 3,
      troopTop: 4,
      troopPad: 4,
    };
    const tallest = Math.max(
      ...nodes.map((n) => {
        const p = n.banner?.power;
        let h = H.title + H.line * 2; // 小标题 + 我 / 敌
        if (p?.gap) h += H.gapTop + H.line;
        if (p?.impact) h += H.impact;
        if (n.banner?.ours || n.banner?.enemy) h += H.troopTop + H.troopPad + H.line * 2;
        return h;
      }),
    );
    const room = INTRO_LAYOUT.textBottom - INTRO_LAYOUT.textTop;
    expect(room, '文字安全区被改窄了').toBeGreaterThanOrEqual(130);
    expect(tallest, `最高的那张卡要 ${Math.round(tallest)}px，安全区只有 ${room}px`).toBeLessThanOrEqual(room);
  });

  it('块级元素是锚在底边往上长的（锚顶部时多一行就压到提示行）', () => {
    const sceneSrc = readFileSync(join(ROOT, 'src', 'scenes', 'LevelScene.ts'), 'utf8');
    expect(sceneSrc, '文字块又改回 top 锚定了').toContain(
      'bottom:${VIEW_H - INTRO_LAYOUT.textBottom}px',
    );
    // 提示行在安全区下面，中间必须留出气口
    expect(INTRO_LAYOUT.textBottom).toBeLessThan(INTRO_LAYOUT.hintTop);
    expect(scrimAlphaAt(INTRO_LAYOUT.textBottom)).toBeGreaterThanOrEqual(0.18);
  });

  it('版头三行各就各位：时间 → 事件名 → 地点，谁都不许压到下一行', () => {
    expect(INTRO_LAYOUT.titleBottom).toBeLessThanOrEqual(INTRO_LAYOUT.eventTop);
    expect(INTRO_LAYOUT.eventBottom).toBeLessThanOrEqual(INTRO_LAYOUT.placeTop);
    expect(INTRO_LAYOUT.placeBottom).toBeLessThan(INTRO_LAYOUT.textTop);
    // 事件名是版头主体：行高要够 16px 的字（×1.3 ≈ 21px）
    expect(INTRO_LAYOUT.eventBottom - INTRO_LAYOUT.eventTop).toBeGreaterThanOrEqual(21);
    // 地点行也得有 12px 的字高（×1.3 ≈ 16px）
    expect(INTRO_LAYOUT.placeBottom - INTRO_LAYOUT.placeTop).toBeGreaterThanOrEqual(14);
    // 事件名与地点两行都要压在遮罩上，不能落在渐亮的天光里
    expect(scrimAlphaAt(INTRO_LAYOUT.eventTop)).toBeGreaterThanOrEqual(0.4);
    expect(scrimAlphaAt(INTRO_LAYOUT.placeBottom)).toBeGreaterThanOrEqual(0.35);
  });

  it('模板真的画了事件名那行（数据里有 event，模板不读等于没做）', () => {
    const sceneSrc = readFileSync(join(ROOT, 'src', 'scenes', 'LevelScene.ts'), 'utf8');
    expect(sceneSrc).toContain('INTRO_LAYOUT.eventTop');
    expect(sceneSrc).toContain('${b.event}');
    // 地点已经退成小字：不许再写成 15px 的版头大字
    expect(sceneSrc, '地点行又变回版头大字了').not.toContain(
      'font-size:15px;line-height:1.3;">${b.place}',
    );
  });
});

describe('城破演出也认地方（v3.23）', () => {
  const cinematic = () =>
    readFileSync(join(ROOT, 'src', 'systems', 'DefeatCinematic.ts'), 'utf8');

  it('海战仍用舰队全景，陆战复用开场卡那张「同一个地方」的底图', () => {
    const src = cinematic();
    // 海战那条路必须还在：虎门 / 黄海本来就该看见江面上的炮舰
    expect(src, '海战底图被删了').toContain('backdropImage(scene, DEPTH.overlay + 2)');
    // 陆战那条路必须接开场卡的底图构造器，不能再画一张新的
    expect(src, '城破演出没有复用开场卡底图').toContain('introBackdropImage(scene, kind)');
    // 缺省仍是海面（老调用方不传 kind 时行为不变）
    expect(src).toContain("opts.kind ?? 'sea'");
    expect(src).toContain("kind === 'sea'");
  });

  it('调用方把地图 id 传进去（写死舰队全景 = 天京城里飘着炮舰）', () => {
    const sceneSrc = readFileSync(join(ROOT, 'src', 'scenes', 'LevelScene.ts'), 'utf8');
    // v4.4：无地图节点（抉择 / 过场）的 `map_ref` 是 null，再退到 `backdrop_map`，
    // 数据里写死 `drop_cinema_kind` 的优先（清帝退位发生在北京，布景却还是武昌的衙门）
    expect(sceneSrc, '城破演出又写死海面底图了').toContain(
      'this.node?.map_ref ?? this.node?.backdrop_map ?? this.map?.def.id',
    );
    expect(sceneSrc).toContain('drop_cinema_kind');
  });

  it('这四种地图各有各的画，别都退回海面', () => {
    expect(introKindOf('map_ch00_tp_city')).toBe('city');
    expect(introKindOf('map_ch00_tp_battlefield')).toBe('fall');
    expect(introKindOf('map_ch00_act1b')).toBe('sea');
    expect(introKindOf('map_ch00_act3_sea')).toBe('sea');
  });
});
