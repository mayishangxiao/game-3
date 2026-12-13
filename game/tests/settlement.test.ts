/**
 * 结算动画与阵营血条削减的内容契约（v4.4）。
 *
 * 用户反馈：「洋务运动以后的章节打完后没有结算动画……给没有结算动画的都配上相应的图
 * 并加上结算动画和阵营血条削减」。
 *
 * 根因是 `playNodeFactionDrop()` 的闸门只认 `params.taiping_after`（一个只在第二幕出现过的
 * 字段），所以第三、四、五幕**整幕**没有结算动画 —— 这类缺失在浏览器里不会报错，
 * 只会「打完就没了」，只能靠这里红。
 *
 * 这里锁三件事：
 *   1. 每一场战斗、每一幕的最后一场，都带齐结算参数（大字 / 副行 / 落款 + 血条卡文案）
 *      并且至少动了其中一条血条（或显式写了 `settle`）；
 *   2. 结算底图「相应的图」真的存在 —— 按节点地图推出来的 `IntroKind` 对应的位图必须在盘上；
 *   3. 节点级国运预设自洽：一幕之内只降不升，且最后一关必须落在 `ActDef.dynasty_after`
 *      （否则进下一幕血条会倒涨）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dynastyPresetAt, taipingPresetAt, type FactionActDef, type FactionNodeDef } from '../src/core/factionHealth';
import { introKindOf, type IntroKind } from '../src/core/introCard';

const ROOT = process.cwd();
const readJson = <T>(rel: string): T =>
  JSON.parse(readFileSync(join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '')) as T;
const readSrc = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

interface ActLike extends FactionActDef {
  name: string;
  nodes: string[];
}
interface NodeLike extends FactionNodeDef {
  id: string;
  type: string;
  title?: string;
  map_ref?: string | null;
  backdrop_map?: string | null;
  params: Record<string, unknown>;
}

const index = readJson<{ chapters: { id: string; acts: string[] }[] }>('public/data/index.json');
const actIds = index.chapters.find((c) => c.id === 'ch00')!.acts;
const acts = actIds.map((id) => readJson<ActLike>(`public/data/acts/${id}.json`));
const allNodes = readJson<{ nodes: NodeLike[] }>('public/data/nodes/nodes_ch00.json').nodes;
const nodesOf = (act: ActLike): NodeLike[] =>
  act.nodes.map((id) => {
    const n = allNodes.find((x) => x.id === id);
    if (!n) throw new Error(`幕里引用了不存在的节点 ${id}`);
    return n;
  });

/** 结算底图按 kind 用哪张位图（与 `LevelScene.preload` + `gfx/IntroBackdrop` 的登记一致） */
const BACKDROP_FILE: Record<IntroKind, string> = {
  village: 'public/art/bg/intro_jintian_geo.png',
  city: 'public/art/bg/intro_tianjing_geo.png',
  fall: 'public/art/bg/intro_battlefield_geo.png',
  alley: 'public/art/bg/intro_hutong_geo.png',
  yamen: 'public/art/bg/intro_yamen_geo.png',
  sea: 'public/art/bg/bg_sea_red.png',
};

/** 这一场结算用哪张底图：数据写死 > 地图 id > 布景地图 id */
const settleKindOf = (n: NodeLike): IntroKind => {
  const forced = n.params.drop_cinema_kind;
  if (typeof forced === 'string') return forced as IntroKind;
  return introKindOf(n.map_ref ?? n.backdrop_map ?? null);
};

/** 这一场是否「要演结算」：动了太平军 / 动了国运 / 数据显式要求 */
const wantsSettle = (n: NodeLike): boolean =>
  typeof n.params.taiping_after === 'number' ||
  typeof n.params.dynasty_delta === 'number' ||
  n.params.settle === true;

/** 需要结算的节点：每一场战斗 + 每一幕的最后一场 */
const settleTargets: { act: ActLike; node: NodeLike; why: string }[] = [];
for (const act of acts) {
  const nodes = nodesOf(act);
  nodes.forEach((node, i) => {
    const isCombat = node.params.mode === 'combat';
    const isLast = i === nodes.length - 1;
    if (isCombat || isLast) settleTargets.push({ act, node, why: isCombat ? '战斗' : '幕末' });
  });
}

describe('结算动画：每一场战斗与每一幕的收尾都要有', () => {
  it('需要结算的节点一个不漏（战斗 + 幕末）', () => {
    // 这个列表本身就是契约：新增战斗节点却忘了给结算参数，下面的断言会红
    expect(settleTargets.length).toBeGreaterThan(0);
    for (const { node, why } of settleTargets) {
      expect(wantsSettle(node), `${node.id}（${why}）没有任何结算参数`).toBe(true);
    }
  });

  it('结算的大字 / 副行 / 落款与血条卡文案都写全了', () => {
    for (const { node } of settleTargets) {
      const p = node.params;
      // 大字三件套：结算专用 `drop_cinema_*`，没有就回落这一场自己的 `breach_*`
      //（天京殉国那一场只有 breach_*，它的结算与战败链共用一套文案）
      const title = p.drop_cinema_title ?? p.breach_title;
      const line = p.drop_cinema_line ?? p.breach_line;
      const note = p.drop_cinema_note ?? p.breach_note;
      expect(typeof title, `${node.id} 缺 drop_cinema_title / breach_title`).toBe('string');
      expect(typeof line, `${node.id} 缺 drop_cinema_line / breach_line`).toBe('string');
      expect(typeof note, `${node.id} 缺 drop_cinema_note / breach_note`).toBe('string');
      expect(typeof p.drop_note_title, `${node.id} 缺 drop_note_title`).toBe('string');
      const lines = p.drop_note_lines as string[] | undefined;
      expect(Array.isArray(lines) && lines.length > 0, `${node.id} 缺 drop_note_lines`).toBe(true);
      // 文案不许留空串：结算卡上出现空行比少一行更难看
      expect((title as string).length, `${node.id} 大字是空的`).toBeGreaterThan(0);
      for (const l of lines ?? []) expect(l.length, `${node.id} 有空行`).toBeGreaterThan(0);
    }
  });

  it('洋务运动之后的三幕：每一场都真的动了国运（不是只放一段动画）', () => {
    for (const act of acts.slice(2)) {
      for (const node of nodesOf(act)) {
        if (node.params.mode !== 'combat' && node.id !== act.nodes[act.nodes.length - 1]) continue;
        expect(typeof node.params.dynasty_delta, `${act.name} · ${node.id} 该掉国运`).toBe('number');
        expect(typeof node.params.dynasty_after, `${act.name} · ${node.id} 缺 dynasty_after`).toBe('number');
      }
    }
  });
});

describe('结算底图：每一场都有「相应的图」', () => {
  it('按地图推出来的底图位图真的在盘上', () => {
    for (const { node } of settleTargets) {
      const kind = settleKindOf(node);
      const file = BACKDROP_FILE[kind];
      expect(file, `${node.id} 的底图 kind=${kind} 没有登记位图`).toBeTruthy();
      expect(existsSync(join(ROOT, file)), `${node.id} 的结算底图缺文件：${file}`).toBe(true);
    }
  });

  it('底图跟着地方走：海战是海面、天京事变是城池、戊戌是北京胡同、武昌是衙门', () => {
    const kindOf = (id: string): IntroKind => settleKindOf(allNodes.find((n) => n.id === id)!);
    expect(kindOf('nd_1894_jiawu_battle')).toBe('sea');
    expect(kindOf('nd_1895_maguan_choice')).toBe('sea');
    expect(kindOf('nd_1898_coup_battle')).toBe('alley');
    expect(kindOf('nd_1911_wuchang_battle')).toBe('yamen');
    expect(kindOf('nd_1851_jintian_uprising')).toBe('village');
    expect(kindOf('nd_1856_coup_hong_vs_yang')).toBe('city');
    expect(kindOf('nd_1864_tianjing_fall')).toBe('fall');
    // 清帝退位发生在北京：节点布景还是武昌的衙门，数据里显式改用北京胡同
    expect(kindOf('nd_1912_tuwei_choice')).toBe('alley');
  });
});

describe('节点级国运预设：一幕之内只降不升，幕末必须落在幕级刻度', () => {
  it('每一幕的国运序列单调不升，且最后一关等于 ActDef.dynasty_after', () => {
    for (const act of acts) {
      const nodes = nodesOf(act);
      const seq = nodes.map((_, i) => dynastyPresetAt(acts, act, nodes, i)!);
      const start = dynastyPresetAt(acts, act, nodes, -1)!;
      expect(seq[0], `${act.name} 第一关不该低于开局`).toBeLessThanOrEqual(start);
      for (let i = 1; i < seq.length; i++) {
        expect(seq[i], `${act.name} 第 ${i + 1} 关国运倒涨了`).toBeLessThanOrEqual(seq[i - 1]);
      }
      expect(seq[seq.length - 1], `${act.name} 最后一关没落到幕末刻度`).toBe(act.dynasty_after);
      // 节点数之外收口到幕末（和 taipingPresetAt 一个口径）
      expect(dynastyPresetAt(acts, act, nodes, nodes.length + 3)).toBe(act.dynasty_after);
    }
  });

  it('五幕的国运刻度仍是 100 → 70 → 55 → 35 → 25 → 0', () => {
    for (const act of acts) {
      const nodes = nodesOf(act);
      expect(dynastyPresetAt(acts, act, nodes, -1)).toBe(
        acts.indexOf(act) === 0 ? 100 : acts[acts.indexOf(act) - 1].dynasty_after,
      );
    }
    expect(acts.map((a) => a.dynasty_after)).toEqual([70, 55, 35, 25, 0]);
  });

  it('太平军在内讧三场里逐场掉血：100 → 85 → 70 → 55 → 0', () => {
    const act = acts[1];
    const nodes = nodesOf(act);
    expect(nodes.map((_, i) => taipingPresetAt(act, nodes, i))).toEqual([100, 85, 70, 55, 0]);
  });

  it('纯函数：不看存档，同输入同输出；脏值夹到 0..100', () => {
    const act = acts[2];
    const nodes = nodesOf(act);
    const a = nodes.map((_, i) => dynastyPresetAt(acts, act, nodes, i));
    const b = nodes.map((_, i) => dynastyPresetAt(acts, act, nodes, i));
    expect(a).toEqual(b);
    const dirty: FactionNodeDef[] = [{ params: { dynasty_after: 999 } }, { params: { dynasty_after: -20 } }];
    expect(dynastyPresetAt(acts, act, dirty, 0)).toBe(100);
    expect(dynastyPresetAt(acts, act, dirty, 1)).toBe(0);
    expect(dynastyPresetAt(acts, null, dirty, 0)).toBeUndefined();
  });
});

describe('结算接线的源码锁（运行时靠 tools/_cdp/act3-end.mjs 实拍）', () => {
  const scene = readSrc('src/scenes/LevelScene.ts');
  const boot = readSrc('src/boot.ts');

  it('闸门不再只认 taiping_after：国运与显式 settle 也要演', () => {
    const start = scene.indexOf('  private playNodeFactionDrop(next: () => void): void {');
    const end = scene.indexOf('  private finishAct(): void {', start);
    expect(start).toBeGreaterThan(-1);
    const body = scene.slice(start, end);
    expect(body).toContain("typeof p.dynasty_delta === 'number'");
    expect(body).toContain('p.settle === true');
    // 血条行的起点 / 终点都走节点级预设
    expect(body).toContain('dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex - 1)');
    expect(body).toContain('dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex)');
  });

  it('结算底图认 backdrop_map 与 drop_cinema_kind（无地图节点不能退回缺省海面）', () => {
    expect(scene).toContain('drop_cinema_kind');
    expect(scene).toContain('this.node?.map_ref ?? this.node?.backdrop_map ?? this.map?.def.id');
  });

  it('HUD 显示的是「这一场开打之前」的血条，结算时才掉', () => {
    expect(scene).toContain('const settledIndex = this.nodeIndex - 1;');
  });

  it('抉择面板钉在屏幕上，且选完不会静默卡死', () => {
    const start = scene.indexOf('  private setupChoice(): void {');
    const end = scene.indexOf('  private applyChoiceEffects(', start);
    const body = scene.slice(start, end);
    // 容器与子对象都要 setScrollFactor(0)：相机还停在上一关的滚动位置上时，
    // 缺这一句面板会被画到屏幕外（目标条写着「抉择」，屏幕上什么都没有）
    expect(body).toContain('.setDepth(DEPTH.overlay).setScrollFactor(0)');
    expect(body.match(/\.setScrollFactor\(0\)/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    // 选完走 force：nodeBusy 被别的路径立着时，普通 completeNode() 会静默 return
    expect(body).toContain('this.completeNode(true);');
    // 没有选项时不能停在一页空面板上
    expect(body).toContain('if (options.length === 0) {');
  });

  it('无地图节点要先收掉上一关的世界，否则布景铺不上', () => {
    expect(scene).toContain('private teardownWorld(): void {');
    expect(scene).toContain('this.teardownWorld();');
  });

  it('游戏循环不许被单帧异常打死（否则暂停能开、返回主菜单永远没反应）', () => {
    expect(boot).toContain('const rawStep = game.step.bind(game);');
    expect(boot).toContain('__dshStepErrors');
  });

  it('清帝退位的结算演完之后，终局不再把 0 掉到 0 演第二遍', () => {
    const start = scene.indexOf('  private playFinaleBloodDrop(next: () => void): void {');
    const end = scene.indexOf('  private renderEndingCard(): void {', start);
    const body = scene.slice(start, end);
    // 已经在节点结算里归零：跳过收卷牌，只留 320ms 交棒给结局卡（结局卡自己会白闪 + 震屏）
    expect(body).toContain('if (before <= 0 && after <= 0) {');
    expect(body).toContain('this.time.delayedCall(320, next);');
    // 判断必须在创建收卷牌容器之前，否则空血条仍会闪一下
    expect(body.indexOf('if (before <= 0 && after <= 0) {')).toBeLessThan(
      body.indexOf('const drop = this.add.container'),
    );
  });

  it('结算卡片足够不透明，战场不能从字背后透出来', () => {
    const start = scene.indexOf('  private showFactionDrop(');
    const end = scene.indexOf('  /* ==================== 节点调度', start);
    const body = scene.slice(start, end);
    expect(body).toContain('PALETTE.ink, 0.98');
    expect(body).toContain('VIEW_W / 2, VIEW_H / 2');
  });

  it('结算演出期间收掉 toast 与浮字（「升级！Lv4」不许压在大字上）', () => {
    const cinematic = readSrc('src/systems/DefeatCinematic.ts');
    const play = cinematic.slice(cinematic.indexOf('  play(opts: DefeatCinematicOptions): void {'));
    expect(play).toContain('hideToast();');
    expect(play).toContain('hideFloat();');
  });
});
