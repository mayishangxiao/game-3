/**
 * 阵营血条「固定 / 预设数值展示」（2026-12-02 甲方要求）。
 *
 * 老实现把国运 / 太平军血条写进存档，战败卡、节点演出、通关收口、终局各扣一次：
 * 同一幕重打时 `before` 取到上一轮残血，数字越打越乱（探针里得先清档才能从 100 起）。
 * 现在显示只从幕 / 节点配置推导，纯函数天然幂等，这里把「不写存档、重入同值」钉住。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clampDynasty,
  dynastyAfterCleared,
  dynastyAtActEnd,
  dynastyAtActStart,
  finalDynastyDrop,
  taipingPresetAt,
  type FactionActDef,
  type FactionNodeDef,
} from '../src/core/factionHealth';

const ROOT = process.cwd();
const readJson = <T>(rel: string): T =>
  JSON.parse(readFileSync(join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '')) as T;
const readSrc = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

interface ActLike extends FactionActDef {
  nodes: string[];
}
interface NodeLike extends FactionNodeDef {
  id: string;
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

describe('core/factionHealth：国运预设值', () => {
  it('数值夹在 0..100，脏输入按满格', () => {
    expect(clampDynasty(-5)).toBe(0);
    expect(clampDynasty(140)).toBe(100);
    expect(clampDynasty(NaN)).toBe(100);
    expect(clampDynasty(undefined)).toBe(100);
  });

  it('长廊血条按已通关的幕落在既定刻度：100 → 70 → 55 → 35 → 25 → 0', () => {
    expect(dynastyAfterCleared(acts, [])).toBe(100);
    expect(dynastyAfterCleared(acts, ['ch00_act1'])).toBe(70);
    expect(dynastyAfterCleared(acts, ['ch00_act1', 'ch00_act2'])).toBe(55);
    expect(dynastyAfterCleared(acts, actIds)).toBe(0);
  });

  it('每一幕的开局 / 收尾刻度只由幕顺序决定，不看存档', () => {
    expect(actIds.map((id) => dynastyAtActStart(acts, id))).toEqual([100, 70, 55, 35, 25]);
    expect(actIds.map((id) => dynastyAtActEnd(acts, id))).toEqual([70, 55, 35, 25, 0]);
  });

  it('重玩同一幕不扣第二次：先通关全章再回头打第一幕，刻度不变', () => {
    const first = dynastyAtActStart(acts, 'ch00_act1');
    expect(dynastyAfterCleared(acts, actIds)).toBe(0); // 终局后再回长廊也不是 0 起步
    expect(dynastyAtActStart(acts, 'ch00_act1')).toBe(first);
    expect(dynastyAtActStart(acts, 'ch00_act1')).toBe(dynastyAtActStart(acts, 'ch00_act1'));
    expect(dynastyAfterCleared(acts, actIds)).toBe(0);
  });

  it('终局血条清零：从最后一幕的开局刻度掉到幕末 0，只由配置推导', () => {
    const last = actIds[actIds.length - 1];
    expect(finalDynastyDrop(acts, last)).toEqual({ before: 25, after: 0 });
    // 起点必须是最后一幕的「开局」刻度，不是幕末 0（否则血条从 0 掉 0，没有清空可看）
    expect(finalDynastyDrop(acts, last).before).toBe(dynastyAtActStart(acts, last));
    expect(finalDynastyDrop(acts, last).after).toBe(0);
    // 换一幕：起点那一幕的开局刻度，终点是它自己的幕末刻度（不是恒 0）
    expect(finalDynastyDrop(acts, 'ch00_act4')).toEqual({ before: 35, after: 25 });
    expect(finalDynastyDrop(acts, 'ch00_act1')).toEqual({ before: 100, after: 70 });
    // 纯函数：同输入同输出
    expect(finalDynastyDrop(acts, 'ch00_act3')).toEqual(finalDynastyDrop(acts, 'ch00_act3'));
  });

  it('终局演出的 0 只在局部容器，接线不能写回存档 / progress.dynasty', () => {
    const src = readSrc('src/scenes/LevelScene.ts');
    expect(src).toContain('playFinaleBloodDrop');
    expect(src).toContain('finalDynastyDrop(this.chapterActs');
    // showEnding 只 push 成就，不许再写 progress.dynasty
    const ending = src.slice(src.indexOf('private showEnding()'), src.indexOf('private playFinaleBloodDrop'));
    expect(ending).not.toMatch(/progress\.dynasty|save\.progress\s*=/);
  });
});

describe('core/factionHealth：太平军预设值', () => {
  it('没有这条血条的幕整行不显示', () => {
    expect(taipingPresetAt(acts[0], nodesOf(acts[0]), 0)).toBeUndefined();
    expect(taipingPresetAt(null, [], 0)).toBeUndefined();
  });

  it('第二幕按节点配置走 100 → 85 → 70 → 55 → 0（内讧三场逐场掉血），重算多次结果一致', () => {
    const act = acts[1];
    const nodes = nodesOf(act);
    const seq = nodes.map((_, i) => taipingPresetAt(act, nodes, i));
    // v4.4：天京事变 ①②③ 各掉一截（85 / 70 / 55），以前只有 ③ 写 taiping_after，
    // 头两场打完没有任何结算动画，太平军血条也从 100 直接跳到 55。
    expect(seq).toEqual([100, 85, 70, 55, 0]);
    expect(taipingPresetAt(act, nodes, nodes.length + 5)).toBe(act.taiping_after);
    expect(nodes.map((_, i) => taipingPresetAt(act, nodes, i))).toEqual(seq);
  });

  it('魔法数字不散落在场景里：血条只读预设函数，不再读写存档', () => {
    const level = readSrc('src/scenes/LevelScene.ts');
    const hub = readSrc('src/scenes/HubScene.ts');
    expect(level).not.toMatch(/progress\.(dynasty|taiping)\s*=/);
    expect(level).not.toMatch(/this\.save\.progress\.(dynasty|taiping)/);
    expect(hub).not.toMatch(/progress\.(dynasty|taiping)\s*=/);
    expect(level).toContain('dynastyAtActStart');
    expect(level).toContain('taipingPresetAt');
    expect(hub).toContain('dynastyAfterCleared');
  });
});
