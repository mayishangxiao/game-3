/**
 * 《太平天国运动》三幕重做（v3.0）—— 结构、胜负与两条血条的机器凭据。
 *
 * 甲方要求：除了三张地图，原来的剧情 / 角色 / 战斗全部推倒重做，改成
 *   第一幕 金田起义（太平军胜）
 *   第二幕 天京事变（天王对东王 → 北王诛东王 → 北王伏诛；内讧让太平军血条减少）
 *   第三幕 天京殉国（太平军对清军 + 英军联军；太平军血条清零、清王朝血条减少）
 * 并且「血条减少」要有鸦片战争失败那套结尾特效。
 *
 * 这些是**内容契约**：节点顺序、谁死在哪一场、哪一场掉哪条血、结尾走不走
 * `defeat_continues`，任何一条被后来的改动碰掉，玩家看到的史实就错了，
 * 而这种错在浏览器里不会报错——只能靠这里红。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TAIPING_MAX,
  TAIPING_NAME,
  applyTaipingDelta,
  clampTaiping,
  taipingDeltaText,
  taipingExhausted,
} from '../src/core/taiping';
import { UNIT_ART } from '../src/core/constants';

const ROOT = process.cwd();
const readJson = <T>(rel: string): T =>
  JSON.parse(readFileSync(join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '')) as T;

interface NodeLike {
  id: string;
  type: string;
  title?: string;
  map_ref?: string | null;
  dialogue_ref?: string | null;
  outro_dialogue_ref?: string | null;
  participants?: string[];
  params: Record<string, unknown>;
}
interface DlgLike {
  dialogues: { id: string; lines: { text: string }[] }[];
}

const index = readJson<{ chapters: { id: string; acts: string[] }[] }>('public/data/index.json');
const chapter = index.chapters.find((c) => c.id === 'ch00')!;
const act = readJson<{
  id: string;
  name: string;
  nodes: string[];
  events: string[];
  map_refs: string[];
  dynasty_after?: number;
  taiping_start?: number;
  taiping_after?: number;
  player_unit?: string;
}>('public/data/acts/ch00_act2.json');
const allNodes = readJson<{ nodes: NodeLike[] }>('public/data/nodes/nodes_ch00.json').nodes;
const nodes = act.nodes.map((id) => {
  const n = allNodes.find((x) => x.id === id);
  if (!n) throw new Error(`幕里引用了不存在的节点 ${id}`);
  return n;
});
const dlg = readJson<DlgLike>('public/data/dialogues/dlg_ch00.json');
const enemies = readJson<{
  enemies: { id: string; tier?: string; boss_phases: unknown[] | null; final_strike?: unknown }[];
}>('public/data/enemies/enemies_ch00.json').enemies;

const blockText = (ref: string | null | undefined): string =>
  (dlg.dialogues.find((b) => b.id === ref)?.lines ?? []).map((l) => l.text).join('');

describe('core/taiping 纯函数：太平军血条', () => {
  it('上下限夹在 0..100，脏输入按满格处理', () => {
    expect(TAIPING_MAX).toBe(100);
    expect(clampTaiping(-30)).toBe(0);
    expect(clampTaiping(55.4)).toBe(55);
    expect(clampTaiping(160)).toBe(100);
    expect(clampTaiping(Number.NaN)).toBe(TAIPING_MAX);
    expect(clampTaiping(undefined)).toBe(TAIPING_MAX);
  });

  it('增量写入不会越界，非数字增量等于没变化', () => {
    expect(applyTaipingDelta(100, -45)).toBe(55);
    expect(applyTaipingDelta(10, -45)).toBe(0);
    expect(applyTaipingDelta(95, 20)).toBe(100);
    expect(applyTaipingDelta(55, Number.NaN)).toBe(55);
  });

  it('清零判定与面板文案', () => {
    expect(taipingExhausted(0)).toBe(true);
    expect(taipingExhausted(1)).toBe(false);
    expect(taipingDeltaText(100, 55)).toContain('−45');
    expect(taipingDeltaText(55, 0)).toContain('清零');
    expect(taipingDeltaText(55, 55)).toBe('');
    expect(TAIPING_NAME).toBe('太平军');
  });
});

describe('三幕结构：地图保留，剧情全部重做', () => {
  it('第二幕仍挂在序章五幕里，地图仍是原来那三张', () => {
    expect(chapter.acts[1]).toBe('ch00_act2');
    expect(act.map_refs).toEqual([
      'map_ch00_tp_village',
      'map_ch00_tp_city',
      'map_ch00_tp_battlefield',
    ]);
  });

  it('一共五场仗，分属三幕：金田起义 → 天京事变 ①②③ → 天京殉国', () => {
    expect(nodes).toHaveLength(5);
    const titles = nodes.map((n) => n.title ?? '');
    expect(titles[0]).toContain('第一幕');
    expect(titles[0]).toContain('金田起义');
    for (let i = 1; i <= 3; i++) {
      expect(titles[i], `第 ${i + 1} 场应属第二幕`).toContain('第二幕');
      expect(titles[i]).toContain('天京事变');
    }
    expect(titles[4]).toContain('第三幕');
    expect(titles[4]).toContain('天京');
    // 三场事变按「① ② ③」排，顺序不能乱
    expect(titles[1]).toContain('①');
    expect(titles[2]).toContain('②');
    expect(titles[3]).toContain('③');
  });

  it('五场都是战斗，且都还落在第二幕（金田村 / 天京城 / 城墙战场）', () => {
    for (const n of nodes) {
      expect(n.type, `${n.id} 应为战斗`).toBe('combat');
      expect(n.params.mode).toBe('combat');
      expect(n.map_ref).toBeTruthy();
    }
    expect(nodes[0].map_ref).toBe('map_ch00_tp_village');
    expect(nodes[1].map_ref).toBe('map_ch00_tp_city');
    expect(nodes[2].map_ref).toBe('map_ch00_tp_city');
    expect(nodes[3].map_ref).toBe('map_ch00_tp_city');
    expect(nodes[4].map_ref).toBe('map_ch00_tp_battlefield');
  });

  it('旧五场的节点 id 全部退出第二幕（不是挂在幕外偷偷跑）', () => {
    const old = [
      'nd_1851_jintian_escort',
      'nd_1853_tianjing_manage',
      'nd_1856_intrigue',
      'nd_1864_limitation',
    ];
    const ids = new Set(allNodes.map((n) => n.id));
    for (const id of old) expect(ids.has(id), `${id} 应该已经删除`).toBe(false);
  });

  it('每场都有开场 + 收尾对白，参与人物与两段实际说话人一致', () => {
    for (const n of nodes) {
      expect(n.dialogue_ref, `${n.id} 缺开场`).toBeTruthy();
      expect(n.outro_dialogue_ref, `${n.id} 缺收尾`).toBeTruthy();
      expect(n.outro_dialogue_ref).not.toBe(n.dialogue_ref);
      expect(blockText(n.dialogue_ref).length).toBeGreaterThan(0);
      expect(blockText(n.outro_dialogue_ref).length).toBeGreaterThan(0);
      expect((n.participants ?? []).length).toBeGreaterThan(0);
    }
  });
});

describe('每一幕的参战方与胜负', () => {
  const boss = (n: NodeLike): string => String(n.params.boss ?? '');

  it('第一幕：太平军在金田村打赢清军，没有战败剧情', () => {
    const n = nodes[0];
    expect(boss(n)).toBe('en_boss_qing_fujiang');
    expect(n.params.defeat_continues).toBeUndefined();
    expect(readJson<{ enemies: { id: string }[] }>('public/data/enemies/enemies_ch00.json').enemies.map((e) => e.id)).toContain(
      'en_boss_qing_fujiang',
    );
    expect(blockText(n.outro_dialogue_ref)).toContain('太平军');
  });

  it('第二幕 ①：天王对东王，boss 是杨秀清（东王）', () => {
    expect(boss(nodes[1])).toBe('en_boss_dongwang');
    expect(blockText(nodes[1].dialogue_ref)).toContain('东王');
  });

  it('第二幕 ②：北王韦昌辉诛东王，收尾写明杨秀清死', () => {
    expect(boss(nodes[2])).toBe('en_boss_dongwang');
    expect(blockText(nodes[2].dialogue_ref)).toContain('韦昌辉');
    expect(blockText(nodes[2].outro_dialogue_ref)).toContain('杨秀清死于');
  });

  it('第二幕 ③：北王对天王，韦昌辉伏诛', () => {
    expect(boss(nodes[3])).toBe('en_boss_beiwang');
    expect(blockText(nodes[3].dialogue_ref)).toContain('北王');
    expect(blockText(nodes[3].outro_dialogue_ref)).toContain('韦昌辉被擒处死');
  });

  it('第三幕：太平军对清军 + 英军联军，打光后走「战败也继续」而不是重打', () => {
    const n = nodes[4];
    expect(boss(n)).toBe('en_boss_lianjun');
    expect(n.params.defeat_continues).toBe(true);
    expect(blockText(n.dialogue_ref)).toContain('洋枪队');
    const waves = JSON.stringify(n.params.waves);
    expect(waves).toContain('en_uk_infantry');
    expect(waves).toContain('en_qing_green');
    // Boss 半血剧情杀：保证「太平军全灭」这一史实一定演得出来
    const lianjun = enemies.find((e) => e.id === 'en_boss_lianjun');
    expect(lianjun?.final_strike, '联军统领没有半血剧情杀，太平军可能反打赢').toBeTruthy();
  });

  it('《太平天国运动》四仗用了三种不同的战斗模板（v4.0：不再全是刷波次）', () => {
    // 整改前五仗全是「右侧刷波次 → 打 Boss」。现在：
    //   金田 = 刷波次；天京事变① = 斩首；② = 突围；③ = 斩首；天京陷落 = 守点
    const tpl = (i: number): string => String(nodes[i].params.template ?? 'waves');
    expect(tpl(0)).toBe('waves');
    expect(tpl(1)).toBe('assassinate');
    expect(tpl(2)).toBe('breakout');
    expect(tpl(3)).toBe('assassinate');
    expect(tpl(4)).toBe('defend');
  });

  it('斩首与突围关不再带波次，援军 / 追兵另有来源', () => {
    for (const i of [1, 2, 3]) {
      const n = nodes[i];
      expect(n.params.waves, `${n.id} 是非波次模板，不该再带 waves`).toBeUndefined();
      const key = n.params.template === 'breakout' ? 'breakout_enemy' : 'reinforce_enemy';
      expect(n.params[key], `${n.id} 没写 ${key}，援军不会来`).toBeTruthy();
    }
  });

  it('金田与天京陷落的波次小兵数量不变（沿用「小兵翻倍」的老规矩）', () => {
    // 只数「翻倍」那条老规矩管的小兵（绿营兵 / 太平军战士）；
    // v4.0 新加的旗手虽然也是 mob 档，但它是「先杀它」的机制兵，不参与这条。
    const mobIds = new Set(['en_qing_green', 'en_taiping_bing']);
    const groups = [nodes[0], nodes[4]].flatMap((n) =>
      ((n.params.waves ?? []) as { spawns: { enemy: string; count: number }[] }[]).flatMap((w) => w.spawns),
    );
    expect(groups.filter((g) => mobIds.has(g.enemy)).map((g) => g.count)).toEqual([8, 6, 6, 10, 8, 6]);
  });
});

describe('两条血条：内讧只掉太平军，殉国才掉清王朝', () => {
  it('进幕满格、事变三场逐场掉到 55、幕末清零', () => {
    expect(act.taiping_start).toBe(100);
    // v4.4：内讧三场各掉一截（85 → 70 → 55），头两场以前没有结算动画
    expect(nodes[1].params.taiping_after).toBe(85);
    expect(nodes[2].params.taiping_after).toBe(70);
    expect(nodes[3].params.taiping_after).toBe(55);
    expect(act.taiping_after).toBe(0);
    expect(act.dynasty_after, '国运史实刻度不许动（70 → 55 → 35）').toBe(55);
  });

  it('内讧那一场不许碰清王朝血条', () => {
    for (const i of [1, 2, 3]) {
      expect(nodes[i].params.dynasty_delta, `第 ${i + 1} 场不该扣国运`).toBeUndefined();
    }
  });

  it('内讧有「城破同款」演出参数（大字 / 副行 / 落款），不是一句 toast 了事', () => {
    // v4.4：①②③ 三场都要有（头两场以前完全没有结算动画）
    for (const i of [1, 2, 3]) {
      const n = nodes[i];
      expect(n.params.drop_cinema_title, `第 ${i + 1} 场缺大字`).toBeTruthy();
      expect(n.params.drop_cinema_line, `第 ${i + 1} 场缺副行`).toBeTruthy();
      expect(n.params.drop_cinema_note, `第 ${i + 1} 场缺落款`).toBeTruthy();
      expect((n.params.drop_note_lines as string[]).length, `第 ${i + 1} 场缺血条卡文案`).toBeGreaterThan(0);
    }
  });

  it('殉国那一场太平军清零、清王朝 −15，且血条卡有结论文案', () => {
    const n = nodes[4];
    expect(n.params.taiping_after).toBe(0);
    expect(n.params.dynasty_delta).toBe(-15);
    expect(n.params.breach_title).toBeTruthy();
    expect(n.params.defeat_title).toBeTruthy();
    expect(n.params.treaty_title).toBeTruthy();
    expect(n.params.sacrifice_title).toBeTruthy();
    expect((n.params.sacrifice_lines as string[]).length).toBeGreaterThan(0);
    expect((n.params.drop_note_lines as string[]).length).toBeGreaterThan(0);
  });

  it('玩家在这一幕是太平军（贴图必须真实存在）', () => {
    expect(act.player_unit).toBe('taiping_soldier');
    expect(act.player_unit && act.player_unit in UNIT_ART).toBe(true);
    expect('taiping_dongwang' in UNIT_ART).toBe(true);
    expect('taiping_beiwang' in UNIT_ART).toBe(true);
  });

  it('两个王的敌兵都有完整阶段（否则 Boss 血条会卡在某个阶段）', () => {
    for (const id of ['en_boss_dongwang', 'en_boss_beiwang', 'en_boss_lianjun', 'en_boss_qing_fujiang']) {
      const e = enemies.find((x) => x.id === id);
      expect(e, `${id} 不存在`).toBeTruthy();
      expect(Array.isArray(e?.boss_phases) && (e?.boss_phases.length ?? 0) > 0, `${id} 缺 boss_phases`).toBe(true);
    }
  });
});

describe('剧情资产：只剩三张事件卡，旧剧情文案不再出现', () => {
  it('第二幕只挂金田起义 / 天京事变 / 天京陷落三张事件卡', () => {
    expect(act.events).toEqual(['ev_1851_jintian', 'ev_1856_intrigue', 'ev_1864_tianjing_fall']);
  });

  it('旧的对白块（经营 / 内讧过场 / 局限性）已经清掉', () => {
    const ids = new Set(dlg.dialogues.map((b) => b.id));
    for (const id of [
      'dlg_ch00_act2_tianjing',
      'dlg_ch00_act2_tianjing_outro',
      'dlg_ch00_act2_intrigue',
      'dlg_ch00_act2_intrigue_outro',
      'dlg_ch00_act2_fall',
      'dlg_ch00_act2_limit_outro',
      'dlg_ch00_act2_intro',
      'dlg_ch00_act2_intro_outro',
    ]) {
      expect(ids.has(id), `${id} 应该已经删除`).toBe(false);
    }
  });
});

/* ==================== 结束动画只演一遍（v4.2） ==================== */

/**
 * 用户反馈「天京陷落结束动画显示了两边」。实机探针（`tools/_cdp/tianjing-fall.mjs`）
 * 确认是**整段演了两遍**：战败链演完「城破演出 → 战报 → 这一战的账 → 李秀成」之后，
 * 结算时的 `playNodeFactionDrop()` 又按 `taiping_after` 再演一遍，而且第二遍用的是
 * 写死的「天京事变」文案、太平军血条再清零一次。
 *
 * 这层只锁源码接线（真机判据靠探针）：战败链要打标记、结算要认标记、
 * 标记要随节点复位、文案回退不许写死事变、动了国运就要画清王朝那一行。
 */
describe('结束动画只演一遍（天京殉国）', () => {
  const scene = readFileSync(join(ROOT, 'src', 'scenes', 'LevelScene.ts'), 'utf8');

  it('战败链演完血条卡要打标记', () => {
    expect(scene).toContain('this.factionDropFor = this.node?.id ?? null;');
    // 标记必须打在 showFactionDrop 之前，否则等于没打
    const mark = scene.indexOf('this.factionDropFor = this.node?.id ?? null;');
    const show = scene.indexOf('this.showFactionDrop(', mark);
    expect(show).toBeGreaterThan(mark);
  });

  it('结算时的血条演出要认这个标记，演过就直接跳过', () => {
    expect(scene).toContain('if (this.node && this.factionDropFor === this.node.id) {');
    const start = scene.indexOf('  private playNodeFactionDrop(next: () => void): void {');
    const end = scene.indexOf('  private finishAct(): void {', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = scene.slice(start, end);
    expect(body).toContain('this.factionDropFor === this.node.id');
    // 必须先判标记再起演出，否则第二遍还是照演
    expect(body.indexOf('this.factionDropFor === this.node.id')).toBeLessThan(
      body.indexOf('this.startBreachCinematic('),
    );
  });

  it('标记随节点复位（换节点 / 重试都要能再演一次）', () => {
    expect(scene.match(/this\.factionDropFor = null;/g)?.length).toBe(2);
  });

  it('结算演出的文案回退读这一场自己的 breach_*，不许写死「天京事变」', () => {
    expect(scene).toContain("breach_title: p.drop_cinema_title ?? p.breach_title ?? '天京事变'");
    expect(scene).toContain("breach_line: p.drop_cinema_line ?? p.breach_line ?? '自相残杀'");
    expect(scene).toContain("breach_note: p.drop_cinema_note ?? p.breach_note ?? '1856 年 9 月 · 天京'");
  });

  it('这一场动了国运（dynasty_delta）就要画清王朝那一行', () => {
    const start = scene.indexOf('  private playNodeFactionDrop(next: () => void): void {');
    const end = scene.indexOf('  private finishAct(): void {', start);
    const body = scene.slice(start, end);
    expect(body).toContain('if (typeof p.dynasty_delta === \'number\') {');
    expect(body).toContain("label: '清王朝'");
  });
});
