/**
 * Boss 招式差异化的回归锁（v4.0）。
 *
 * 背景：整改前 10 个 Boss 共用同一套三招（舷炮齐射 / 登陆艇 / 撞角）和同一套三阶段模板，
 * 连「东王杨秀清」这个人物都在开舷炮、放登陆艇 —— 玩家打到第三幕就见完了全部 Boss。
 *
 * 这一层锁四件事：
 *   1. **旧写法仍能用**：`broadside / landing_boat / ram` 映射到新种类，老数据不必迁移；
 *   2. **参数覆盖生效**：数据里写 `boss_moves` 能改名字、改发数、改伤害倍率；
 *   3. **不许再退回同质化**：每个 Boss 至少有一招是「别人没有的」，且全部有战场台词；
 *   4. **行为原型齐全**：盾兵 / 爆破手 / 狙击手 / 旗手四种原型在数据里都存在。
 *
 * 第 3 条是这一层测试存在的理由 —— 它挡的不是崩溃，是「过两个月又改回一个样」。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BOSS_MOVE_KINDS,
  resolveBossMove,
  resolveMoveParams,
} from '../src/core/bossMoves';
import type { EnemyDef } from '../src/core/types';

const ROOT = process.cwd();
const enemies: EnemyDef[] = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'enemies', 'enemies_ch00.json'), 'utf8'),
).enemies as EnemyDef[];
const bosses = enemies.filter((e) => e.tier === 'boss');

/** 某个 Boss 用到的全部招式种类 */
const kindsOf = (e: EnemyDef): string[] => {
  const out = new Set<string>();
  for (const p of e.boss_phases ?? []) for (const a of p.attacks) out.add(resolveBossMove(a));
  return [...out];
};

describe('招式解析', () => {
  it('旧写法映射到新种类，未知写法回落齐射', () => {
    expect(resolveBossMove('broadside')).toBe('volley');
    expect(resolveBossMove('landing_boat')).toBe('summon');
    expect(resolveBossMove('ram')).toBe('charge');
    expect(resolveBossMove('volley')).toBe('volley');
    expect(resolveBossMove('完全瞎写的')).toBe('volley');
  });

  it('没配参数时走默认值', () => {
    const bare = { id: 'x', name: 'x' } as EnemyDef;
    const m = resolveMoveParams(bare, 'line');
    expect(m.kind).toBe('line');
    expect(m.count).toBe(3);
    expect(m.dmgMult).toBe(0.8);
    expect(m.label).toBe('排枪');
  });

  it('数据里的 boss_moves 覆盖名字与数值', () => {
    const boss = bosses.find((b) => b.id === 'en_boss_dongwang');
    expect(boss).toBeTruthy();
    const ring = resolveMoveParams(boss as EnemyDef, 'ring');
    expect(ring.label).toBe('天父下凡');
    expect(ring.count).toBe(12);
  });

  it('所有 Boss 的每一招都能解析成合法种类', () => {
    for (const b of bosses) {
      for (const p of b.boss_phases ?? []) {
        for (const a of p.attacks) {
          expect(BOSS_MOVE_KINDS).toContain(resolveBossMove(a));
        }
      }
    }
  });
});

describe('不许再退回同质化', () => {
  it('没有两个 Boss 用同一套招式组合', () => {
    const seen = new Map<string, string>();
    for (const b of bosses) {
      const key = kindsOf(b).sort().join('+');
      const other = seen.get(key);
      expect(other, `${b.id} 和 ${other} 的招式组合一模一样`).toBeUndefined();
      seen.set(key, b.id);
    }
  });

  it('每个 Boss 至少两招，且至少有一招起了自己的名字', () => {
    for (const b of bosses) {
      expect(kindsOf(b).length, `${b.id} 只有一招`).toBeGreaterThanOrEqual(2);
      const named = Object.values(b.boss_moves ?? {}).filter((m) => m.name);
      expect(named.length, `${b.id} 的招式全是通用名，玩家认不出这是谁`).toBeGreaterThan(0);
    }
  });

  it('没有哪一招是「人人都有的」', () => {
    // 整改前是「人人都有 broadside / landing_boat / ram」——这一条就是防它回来。
    // `charge`（冲撞→破绽）与 `summon`（援兵）是结构性机制，几乎每场收尾都要用，
    // 不计入「招牌招」；其余招式任何一个都不许出现在半数以上的 Boss 身上。
    const usage = new Map<string, number>();
    for (const b of bosses) for (const k of kindsOf(b)) usage.set(k, (usage.get(k) ?? 0) + 1);
    const half = Math.ceil(bosses.length / 2);
    for (const [kind, n] of usage) {
      if (kind === 'charge' || kind === 'summon') continue;
      expect(n, `${kind} 被 ${n} 个 Boss 同时用，等于没有招牌招`).toBeLessThanOrEqual(half);
    }
    // 招牌招至少 4 种（不算结构性机制），否则 Boss 之间还是分不开
    const signature = [...usage.keys()].filter((k) => k !== 'charge' && k !== 'summon');
    expect(signature.length, '招牌招太少，Boss 之间还是分不开').toBeGreaterThanOrEqual(4);
  });

  it('每个 Boss 都有登场与倒下台词', () => {
    for (const b of bosses) {
      expect(b.barks?.enter, `${b.id} 缺登场台词`).toBeTruthy();
      // 舰船 Boss 的战败走剧情杀，death 允许留空
      if (b.body !== 'ship') expect(b.barks?.death, `${b.id} 缺倒下台词`).toBeTruthy();
    }
  });

  it('招式种类用得够散：至少 6 种招式在数据里出现过', () => {
    const used = new Set<string>();
    for (const b of bosses) for (const k of kindsOf(b)) used.add(k);
    expect(used.size).toBeGreaterThanOrEqual(6);
  });
});

describe('行为原型', () => {
  const byBehavior = (b: string): EnemyDef[] =>
    enemies.filter((e) => e.ai_params?.behavior === b);

  it('盾兵 / 爆破手 / 狙击手 / 旗手都在数据里', () => {
    for (const b of ['shield', 'bomber', 'sniper', 'banner']) {
      expect(byBehavior(b).length, `没有 behavior=${b} 的敌人`).toBeGreaterThan(0);
    }
  });

  it('旗手带攻防双光环', () => {
    for (const e of byBehavior('banner')) {
      expect(e.ai_params?.aura?.atk_pct).toBeGreaterThan(0);
      expect(e.ai_params?.aura?.def_pct).toBeGreaterThan(0);
    }
  });

  it('盾兵有盾格数，爆破手有引信与爆炸半径', () => {
    for (const e of byBehavior('shield')) {
      expect(e.ai_params?.shield_charges).toBeGreaterThan(0);
    }
    for (const e of byBehavior('bomber')) {
      expect(e.ai_params?.fuse_ms).toBeGreaterThan(0);
      expect(e.ai_params?.explode_radius).toBeGreaterThan(0);
    }
  });

  it('近战敌人的 attack_range 不超过判定框（沿用 v3.37 的规矩）', () => {
    // 盾兵与爆破手仍走近战判定框；狙击手 / 旗手 / 远程 / Boss 不参与
    for (const e of enemies) {
      const behavior = e.ai_params?.behavior;
      if (e.tier === 'ranged' || e.tier === 'boss' || behavior === 'sniper' || behavior === 'banner') {
        continue;
      }
      const reach = { mob: 30, standard: 34, elite: 44 }[e.tier as 'mob' | 'standard' | 'elite'];
      if (!reach) continue;
      expect(
        e.ai_params.attack_range,
        `${e.id} 的 attack_range=${e.ai_params.attack_range} 超过 ${e.tier} 的判定框 ${reach}+8，会站桩空挥`,
      ).toBeLessThanOrEqual(reach + 8);
    }
  });
});

describe('接线：实体里真的有这些行为', () => {
  const src = readFileSync(join(ROOT, 'src', 'entities', 'Enemy.ts'), 'utf8');

  it('盾兵正面减伤、碎盾硬直', () => {
    expect(src).toContain('shieldCharges');
    expect(src).toContain('破盾');
  });

  it('爆破手自爆、被打断哑火', () => {
    expect(src).toContain('onExplode');
    expect(src).toContain('fuseLit = false');
  });

  it('狙击手起手锁定瞄准点并发红线预警', () => {
    expect(src).toContain('onSnipeAim');
  });

  it('旗手原地不动只给光环', () => {
    expect(src).toContain("this.behavior === 'banner'");
  });

  it('狂暴只叠一次', () => {
    expect(src).toContain('if (!this.enraged)');
  });
});
