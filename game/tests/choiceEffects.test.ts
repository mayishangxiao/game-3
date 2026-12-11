/**
 * 抉择后果与文本整改的回归锁（v4.0）。
 *
 * 背景：
 *   - 4 个抉择节点的「后果」原本只是一段说明文字，选哪个都不改任何东西，
 *     南京条约那个更是 `must_pick: 1`，实际只有一个选项能点；
 *   - 173 句台词里旁白占 36%，玩家没有名字也没有台词。
 *
 * 这一层锁三件事：
 *   1. **每个选项都挂了后果**（下一战修正或知识点），且数值在合理范围；
 *   2. **旁白占比不超过 25%**，玩家「我」必须在场；
 *   3. **场景侧真的兑现后果**（写存档 → 下一场战斗读出来 → 用完清空）。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const src = (rel: string): string => readFileSync(join(ROOT, 'src', rel), 'utf8');

interface ChoiceOption {
  label: string;
  outcome: string;
  effects?: {
    knowledge?: string;
    toast?: string;
    next_battle?: {
      enemy_count_mult?: number;
      enemy_hp_mult?: number;
      player_atk_pct?: number;
      player_def_pct?: number;
      note?: string;
    };
  };
}
interface NodeRow {
  id: string;
  type: string;
  params: { options?: ChoiceOption[]; must_pick?: number };
}
const nodes: NodeRow[] = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8'),
).nodes as NodeRow[];
const choices = nodes.filter((n) => n.type === 'choice');

const dlg = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'dialogues', 'dlg_ch00.json'), 'utf8'),
) as {
  npcs: Record<string, string>;
  dialogues: { id: string; lines: { speaker: string; text: string }[] }[];
};
const knowledge = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'knowledge', 'knowledge_all.json'), 'utf8'),
) as { cards: { id: string }[] };
/** 知识卡 id 全集（`knowledge_all.json` 是 `{ cards: [...] }`，不是顶层字典） */
const knowledgeIds = new Set(knowledge.cards.map((c) => c.id));

describe('抉择后果', () => {
  it('每个抉择的每个选项都挂了后果', () => {
    expect(choices.length).toBeGreaterThanOrEqual(4);
    for (const n of choices) {
      for (const o of n.params.options ?? []) {
        expect(o.effects, `${n.id} 的「${o.label}」没有后果，等于没选`).toBeTruthy();
        const e = o.effects!;
        expect(e.knowledge || e.next_battle, `${n.id}「${o.label}」的后果是空的`).toBeTruthy();
      }
    }
  });

  it('后果里引用的知识点真的存在', () => {
    for (const n of choices) {
      for (const o of n.params.options ?? []) {
        const k = o.effects?.knowledge;
        if (k) expect(knowledgeIds.has(k), `知识点 ${k} 不存在`).toBe(true);
      }
    }
  });

  it('下一战修正的倍率不夸张（既要有代价，也不能把下一关变成地狱）', () => {
    for (const n of choices) {
      for (const o of n.params.options ?? []) {
        const m = o.effects?.next_battle;
        if (!m) continue;
        if (m.enemy_count_mult) {
          expect(m.enemy_count_mult).toBeGreaterThan(1);
          expect(m.enemy_count_mult).toBeLessThanOrEqual(1.5);
        }
        if (m.enemy_hp_mult) {
          expect(m.enemy_hp_mult).toBeGreaterThan(1);
          expect(m.enemy_hp_mult).toBeLessThanOrEqual(1.4);
        }
        if (m.player_atk_pct) expect(Math.abs(m.player_atk_pct)).toBeLessThanOrEqual(25);
        if (m.player_def_pct) expect(Math.abs(m.player_def_pct)).toBeLessThanOrEqual(25);
        expect(m.note, `${n.id}「${o.label}」没有开战提示，玩家看不出代价`).toBeTruthy();
      }
    }
  });

  it('同一节点的不同选项代价不同（否则还是「选哪个都一样」）', () => {
    for (const n of choices) {
      const sig = (n.params.options ?? []).map((o) => JSON.stringify(o.effects));
      expect(new Set(sig).size, `${n.id} 的选项后果完全相同`).toBe(sig.length);
    }
  });

  it('场景侧真的兑现：写存档 → 下一战读出来 → 用完清空', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('private applyChoiceEffects(');
    expect(scene).toContain('private consumeBattleModifier(');
    // 兑现后立刻落盘
    expect(scene).toContain('this.save.choice_effects!.pending = { ...effects.next_battle };');
    // 开战时兑现并清空
    expect(scene).toContain('this.battleMod = this.consumeBattleModifier();');
    // 修正真的作用到敌人数量 / 血量 / 我方攻防
    expect(scene).toContain('stats.hp = Math.round(stats.hp * this.battleMod.enemy_hp_mult);');
    expect(scene).toContain('total = Math.max(1, Math.round(total * this.battleMod.enemy_count_mult));');
    expect(scene).toContain('mod.player_atk_pct');
  });

  it('后果不写阵营血条（那是 factionHealth 的配置推导，不是存档真值）', () => {
    const scene = src('scenes/LevelScene.ts');
    const fn = scene.slice(scene.indexOf('private applyChoiceEffects('), scene.indexOf('private consumeBattleModifier('));
    expect(fn).not.toContain('dynasty');
  });
});

describe('文本整改', () => {
  const lines = dlg.dialogues.flatMap((b) => b.lines);
  const total = lines.length;
  const narrator = lines.filter((l) => l.speaker === 'narrator').length;
  const mine = lines.filter((l) => l.speaker === 'wo').length;

  it('旁白占比降到 25% 以下（整改前 36%）', () => {
    expect(narrator / total).toBeLessThan(0.25);
  });

  it('玩家「我」有名字、有台词，而且不是一句两句', () => {
    expect(dlg.npcs.wo).toBeTruthy();
    expect(mine).toBeGreaterThanOrEqual(30);
  });

  it('知识点发放没有被重写弄丢', () => {
    // 对白里直接发卡的一共 5 张（其余 15+ 张由 nodes 的 knowledge 动作发放），重写不能把这 5 张弄丢
    const granted = lines
      .map((l) => (l as { action?: { type: string; item?: string } }).action)
      .filter((a): a is { type: string; item: string } => a?.type === 'knowledge' && !!a.item);
    expect(granted.map((a) => a.item).sort()).toEqual([
      'kc_1839_humen',
      'kc_1842_nanjing',
      'kc_1851_jintian',
      'kc_1856_intrigue',
      'kc_1864_tianjing_fall',
    ]);
    for (const a of granted) {
      expect(knowledgeIds.has(a.item), `对白发了一张不存在的知识卡 ${a.item}`).toBe(true);
    }
  });

  it('每句台词都不超过三行、每行不超过 18 字（对话框的硬约束）', () => {
    for (const b of dlg.dialogues) {
      for (const l of b.lines) {
        const rows = l.text.split('\n');
        expect(rows.length, `${b.id} 有一句超过 3 行：${l.text}`).toBeLessThanOrEqual(3);
        for (const r of rows) {
          expect(r.length, `${b.id} 有一行超过 18 字：${r}`).toBeLessThanOrEqual(18);
        }
      }
    }
  });
});
