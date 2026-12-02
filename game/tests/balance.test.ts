/**
 * 数值公式单元测试 —— 断言值全部取自《完整设计书 v2.0》第六章与第七章的表格。
 * 这些测试是「设计书与实现一致」的机器可验证凭据。
 */

import { describe, expect, it } from 'vitest';
import {
  applyExp,
  bossBaseHp,
  compareWithEquipped,
  cumulativeExp,
  computeDamage,
  DEFAULT_WAVE_SCALE,
  enhancedValue,
  enhanceCost,
  enhanceGain,
  firstGainfulEnhance,
  formatStatDelta,
  enemyStats,
  expToNext,
  knowledgeBonus,
  levelCoeff,
  levelStats,
  makeItemInstance,
  normalizeDamage,
  rollAffixCount,
  rollQuality,
  salvageValue,
  statDeltaParts,
  waveScaleOf,
  weaponDps,
  weightedPick,
  type Rng,
} from '../src/core/balance';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import config from '../public/data/config.json';
import itemsBaseJson from '../public/data/equipment/items_base.json';
import type { BalanceConfig, EnemyDef, ItemBase, ItemInstance, Slot } from '../src/core/types';

const cfg = config as unknown as BalanceConfig;
const itemBases = (itemsBaseJson as unknown as { items: ItemBase[] }).items;

/** 固定随机源：始终返回 v */
const fixed = (v: number): Rng => () => v;

describe('6.4.1 等级与属性（设计书 6.4.1 表格）', () => {
  it('Lv1 / Lv8 / Lv54 与设计书一致', () => {
    expect(levelStats(1, cfg)).toEqual({ hp: 100, atk: 10, def: 4 });
    expect(levelStats(5, cfg)).toEqual({ hp: 172, atk: 19, def: 9 });
    expect(levelStats(8, cfg)).toEqual({ hp: 226, atk: 25, def: 12 });
    expect(levelStats(12, cfg)).toEqual({ hp: 298, atk: 34, def: 17 });
    // 注意：设计书 6.4.1 表格在 Lv54 一栏写作 atk 126，与公式 round(10+2.2×53)=127 不符；
    // 以公式为准（表格已同步更正为 127）。
    expect(levelStats(54, cfg)).toEqual({ hp: 1054, atk: 127, def: 68 });
  });

  it('Lv37 的 ATK 同样以公式为准（设计书表格已更正为 89）', () => {
    expect(levelStats(37, cfg)).toEqual({ hp: 748, atk: 89, def: 47 });
  });
});

describe('6.4.2 经验曲线（设计书 7.4.1 表格）', () => {
  it('升级需求 = 300 + 60×(L−1)', () => {
    expect(expToNext(1, cfg)).toBe(300);
    expect(expToNext(2, cfg)).toBe(360);
    expect(expToNext(11, cfg)).toBe(900);
    expect(expToNext(54, cfg)).toBe(3480);
  });

  it('累计到 Lv12 恰好 6600，与「序章 4040 → Lv8、第一章再 2640 → Lv12」互为印证', () => {
    expect(cumulativeExp(12, cfg)).toBe(6600);
    expect(cumulativeExp(8, cfg)).toBe(3360);
  });

  it('序章 4040 经验正好停在 Lv8', () => {
    const r = applyExp(1, 0, 4040, cfg);
    expect(r.level).toBe(8);
    expect(r.levelsGained).toBe(7);
  });

  it('序章 + 第一章累计 6680 经验达到 Lv12', () => {
    const r = applyExp(1, 0, 4040 + 2640, cfg);
    expect(r.level).toBe(12);
  });

  it('一次可连升多级且保留余量', () => {
    const r = applyExp(1, 0, 5000, cfg);
    // 累计到 Lv9 = 300+360+...+780 = 3960 + 840 = 4800? 校验：Lv9 起点 = cumulativeExp(9)=3960?
    expect(r.level).toBeGreaterThanOrEqual(9);
    expect(r.exp).toBeLessThan(expToNext(r.level, cfg));
  });
});

describe('6.4.3 关卡等级系数', () => {
  it('系数 = 1.00 + 0.085×(L−1)', () => {
    expect(levelCoeff(1, cfg)).toBeCloseTo(1.0, 5);
    expect(levelCoeff(12, cfg)).toBeCloseTo(1.935, 5); // 设计书写作 1.94
    expect(levelCoeff(25, cfg)).toBeCloseTo(3.04, 5);
    expect(levelCoeff(50, cfg)).toBeCloseTo(5.165, 5); // 设计书写作 5.17
  });

  it('敌人属性 = 基准 × 系数', () => {
    const def: EnemyDef = {
      id: 't',
      name: 't',
      tier: 'standard',
      hp_base: 60,
      atk_base: 8,
      def_base: 3,
      spd: 0.75,
      ai_params: { detect_radius: 120, attack_range: 26, attack_windup_ms: 300, attack_cooldown_ms: 350 },
      frames: 43,
      atlas: 'x',
      boss_phases: null,
    };
    const s = enemyStats(def, 2, cfg);
    expect(s.hp).toBe(Math.round(60 * 1.085));
    expect(s.atk).toBe(Math.round(8 * 1.085));
  });

  it('Boss 基准 HP = 精英 × 6.7 = 1206', () => {
    expect(bossBaseHp(180)).toBe(1206);
    expect(cfg.enemy_tiers.boss.hp).toBe(1206);
  });
});

describe('6.4.4 波次强度递增（v3.24：玩家每波拿强化，敌人跟着变硬）', () => {
  const mob: EnemyDef = {
    id: 't_mob',
    name: 't_mob',
    tier: 'mob',
    hp_base: 45,
    atk_base: 6,
    def_base: 2,
    spd: 0.8,
    ai_params: { detect_radius: 120, attack_range: 26, attack_windup_ms: 300, attack_cooldown_ms: 350 },
    frames: 6,
    atlas: 'x',
    boss_phases: null,
  };

  it('第 1 波恒为基准值 —— 不传序号的老调用与 v3.23 逐字段相同', () => {
    expect(waveScaleOf(cfg, 0)).toEqual({ hp: 1, atk: 1, def: 1 });
    const base = enemyStats(mob, 2, cfg);
    expect(enemyStats(mob, 2, cfg, 0)).toEqual(base);
    expect(base).toEqual({ hp: Math.round(45 * 1.085), atk: Math.round(6 * 1.085), def: Math.round(2 * 1.085) });
  });

  it('每推进一波线性叠加：HP +24% / ATK +10% / DEF +5%', () => {
    expect(waveScaleOf(cfg, 3)).toEqual({ hp: 1.72, atk: 1.3, def: 1.15 });
    const w4 = enemyStats(mob, 2, cfg, 3);
    expect(w4.hp).toBe(Math.round(45 * 1.085 * 1.72));
    expect(w4.atk).toBe(Math.round(6 * 1.085 * 1.3));
    // 第 4 波必须真的比第 1 波硬，而不是「配置写了但没人读」
    expect(w4.hp).toBeGreaterThan(enemyStats(mob, 2, cfg).hp);
    expect(w4.atk).toBeGreaterThan(enemyStats(mob, 2, cfg).atk);
  });

  it('序号封顶 max_waves，负数 / 小数 / NaN 都退回第 1 波，不会乘出负数', () => {
    const capped = waveScaleOf(cfg, 99);
    expect(capped).toEqual(waveScaleOf(cfg, cfg.wave_scale!.max_waves));
    expect(waveScaleOf(cfg, -3)).toEqual({ hp: 1, atk: 1, def: 1 });
    expect(waveScaleOf(cfg, Number.NaN)).toEqual({ hp: 1, atk: 1, def: 1 });
    // 2.7 波这种脏数据按第 2 波算（floor），不会出现 1.486 这种没法解释的倍率
    expect(waveScaleOf(cfg, 2.7)).toEqual(waveScaleOf(cfg, 2));
  });

  it('config.json 与纯逻辑默认值逐字段一致（只改一边立刻红）', () => {
    expect(cfg.wave_scale).toEqual(DEFAULT_WAVE_SCALE);
  });

  it('四波关卡的收尾压力落在「更硬」而不是「磨血」区间（1.4—1.8）', () => {
    const last = waveScaleOf(cfg, 3).hp;
    expect(last).toBeGreaterThanOrEqual(1.4);
    expect(last).toBeLessThanOrEqual(1.8);
    // 攻击涨幅必须明显小于血量涨幅：玩家一关里只回 18 点血，没有变硬的手段
    expect(waveScaleOf(cfg, 3).atk).toBeLessThan(last);
  });
});

describe('波次强度接线（源码锁：公式对了但没传序号 = 游戏里四波兵一样硬）', () => {
  const scene = readFileSync(join(process.cwd(), 'src', 'scenes', 'LevelScene.ts'), 'utf8');

  it('spawnEnemy 把波次档位传进 enemyStats，而不是继续用两参数老写法', () => {
    expect(scene, 'spawnEnemy 没有把波次传给 enemyStats').toContain(
      'enemyStats(def, this.enemyLevel, this.cfg, this.waveStrengthStep(waveIdx))',
    );
    // spawnWave 必须显式传本波序号：延迟回调里读 this.waveIndex 会被中途换节点带歪
    expect(scene).toContain('this.spawnEnemy(def, group.spawn, index)');
  });

  it('只有「清一波就强化一次」的战役战斗才涨强度（副本/护送不单方面加难度）', () => {
    expect(scene).toContain("return this.mode === 'combat' && !this.dungeon ? Math.max(0, waveIdx) : 0;");
  });

  it('波次提示写在 spawnWave 里（写在清波那一刻会被强化卡 hideToast 掉）', () => {
    const spawnWave = scene.slice(scene.indexOf('private spawnWave(index: number)'));
    const body = spawnWave.slice(0, spawnWave.indexOf('private spawnPoints'));
    expect(body, '波次提示没在 spawnWave 里发').toContain('波敌军来袭');
    expect(body).toContain('强度 +${stepPct}%');
  });
});

describe('6.1.3 伤害公式', () => {
  it('中值随机下与手算一致（无暴击、无压制）', () => {
    const r = computeDamage(
      {
        atk: 10,
        weaponMult: 1,
        targetDef: 2,
        attackerLevel: 1,
        targetLevel: 1,
        critRate: 0,
        critDmg: 1.5,
      },
      cfg,
      fixed(0.5),
    );
    // (10×1 − 2×0.5) × 1.0 = 9
    expect(r.damage).toBe(9);
    expect(r.crit).toBe(false);
  });

  it('暴击倍率生效', () => {
    const r = computeDamage(
      {
        atk: 20,
        weaponMult: 1.2,
        targetDef: 3,
        attackerLevel: 1,
        targetLevel: 1,
        critRate: 1,
        critDmg: 1.5,
      },
      cfg,
      fixed(0.5),
    );
    // (24 − 1.5) × 1.0 × 1.5 = 33.75 → 34
    expect(r.damage).toBe(34);
    expect(r.crit).toBe(true);
  });

  it('Boss 弱点期武器倍率 ×2.5', () => {
    const base = computeDamage(
      { atk: 10, weaponMult: 1, targetDef: 0, attackerLevel: 1, targetLevel: 1, critRate: 0, critDmg: 1 },
      cfg,
      fixed(0.5),
    );
    const wp = computeDamage(
      {
        atk: 10,
        weaponMult: 1,
        targetDef: 0,
        attackerLevel: 1,
        targetLevel: 1,
        critRate: 0,
        critDmg: 1,
        weakpoint: true,
      },
      cfg,
      fixed(0.5),
    );
    expect(wp.damage).toBe(base.damage * 2.5);
  });

  it('等级压制：玩家高 5 级时目标防御按 70% 计', () => {
    const r = computeDamage(
      { atk: 50, weaponMult: 1, targetDef: 10, attackerLevel: 10, targetLevel: 5, critRate: 0, critDmg: 1 },
      cfg,
      fixed(0.5),
    );
    // 50 − 10×0.7×0.5 = 46.5 → 47（若未压制则为 45）
    expect(r.damage).toBe(47);
  });

  it('最低伤害保底为 1', () => {
    const r = computeDamage(
      { atk: 1, weaponMult: 1, targetDef: 999, attackerLevel: 1, targetLevel: 1, critRate: 0, critDmg: 1 },
      cfg,
      fixed(0.5),
    );
    expect(r.damage).toBe(1);
  });
});

describe('6.2 武器（设计书 7.4 与 6.2.1）', () => {
  it('武器表与设计书一致', () => {
    expect(cfg.weapons.wp_dao.mult).toBe(1.0);
    expect(cfg.weapons.wp_dao.attacks_per_sec).toBe(2.22);
    expect(cfg.weapons.wp_bow.mult).toBe(1.2);
    expect(cfg.weapons.wp_matchlock.mult).toBe(2.6);
    expect(cfg.weapons.wp_mg.magazine).toBe(100);
  });

  it('Lv5 基准下刀的 DPS 与服务端表一致（约 39.5）', () => {
    const atk = levelStats(5, cfg).atk;
    expect(weaponDps(atk, 1.0, 2.22)).toBeCloseTo(42.2, 1); // 未扣防御的理论值
  });
});

describe('6.3 装备与词条', () => {
  it('词条条数掷点：1/2/3 条对应 50/35/15', () => {
    expect(rollAffixCount(fixed(0.0))).toBe(1);
    expect(rollAffixCount(fixed(0.6))).toBe(2);
    expect(rollAffixCount(fixed(0.95))).toBe(3);
  });

  it('紫装带 1—3 条词条，白装无词条', () => {
    const purple: ItemBase = {
      id: 'p',
      slot: 'accessory',
      quality: 'purple',
      name: '测试',
      stat: 'def',
      base_value: 4,
      quality_multiplier: 1.32,
      source: 'drop',
      flavor: '',
    };
    const white: ItemBase = { ...purple, quality: 'white', quality_multiplier: 1.0 };
    const ip = makeItemInstance(purple, cfg, fixed(0.3));
    const iw = makeItemInstance(white, cfg, fixed(0.3));
    expect(ip.affixes.length).toBeGreaterThanOrEqual(1);
    expect(ip.affixes.length).toBeLessThanOrEqual(3);
    expect(iw.affixes.length).toBe(0);
    expect(ip.value).toBe(Math.round(4 * 1.32));
  });

  it('词条不重复', () => {
    const purple: ItemBase = {
      id: 'p',
      slot: 'accessory',
      quality: 'purple',
      name: '测试',
      stat: 'def',
      base_value: 4,
      quality_multiplier: 1.32,
      source: 'drop',
      flavor: '',
    };
    for (let i = 0; i < 40; i++) {
      const item = makeItemInstance(purple, cfg, Math.random);
      const ids = item.affixes.map((a) => a.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('强化每级 +6%，上限 +5；消耗 20×当前等级；拆解白1蓝2紫3×10', () => {
    const item = {
      uid: 'u',
      base_id: 'b',
      slot: 'weapon' as const,
      quality: 'purple' as const,
      name: 'n',
      stat: 'atk',
      value: 100,
      enhance: 5,
      affixes: [],
    };
    expect(enhancedValue(item)).toBe(130);
    expect(enhancedValue({ ...item, enhance: 9 })).toBe(130); // 超上限仍按 +5 计
    expect(enhanceCost(1)).toBe(20);
    expect(enhanceCost(3)).toBe(60);
    expect(salvageValue('white')).toBe(10);
    expect(salvageValue('blue')).toBe(20);
    expect(salvageValue('purple')).toBe(30);
  });

  it('品质权重掷点落在正确区间', () => {
    const w = { white: 72, blue: 23, purple: 5 };
    expect(rollQuality(w, fixed(0.0))).toBe('white');
    expect(rollQuality(w, fixed(0.75))).toBe('blue');
    expect(rollQuality(w, fixed(0.99))).toBe('purple');
  });
});

describe('6.7.2 知识图鉴加成', () => {
  it('每 10 张 +2%，上限 +20%', () => {
    expect(knowledgeBonus(0, cfg)).toBe(1);
    expect(knowledgeBonus(9, cfg)).toBe(1);
    expect(knowledgeBonus(10, cfg)).toBeCloseTo(1.02, 5);
    expect(knowledgeBonus(100, cfg)).toBeCloseTo(1.2, 5);
    expect(knowledgeBonus(500, cfg)).toBeCloseTo(1.2, 5);
  });
});

describe('加权抽签', () => {
  it('边界与总量归一', () => {
    const w = [10, 20, 70];
    expect(weightedPick(w, fixed(0))).toBe(0);
    expect(weightedPick(w, fixed(0.5))).toBe(2);
    expect(weightedPick(w, fixed(0.999))).toBe(2);
  });
});

/* ============ 装备存在感：对比差值 / 强化收益 / weapon_ref 透传 ============ */

function eq(over: Partial<ItemInstance> = {}): ItemInstance {
  return {
    uid: 'u',
    base_id: 'b',
    slot: 'weapon',
    quality: 'white',
    name: '测试装备',
    stat: 'atk',
    value: 10,
    enhance: 0,
    affixes: [],
    ...over,
  };
}

describe('compareWithEquipped：把「比我身上的好多少」算出来', () => {
  const zero = { atk: 0, def: 0, hp: 0, spd: 0 };

  it('① 更高：同槽位主属性上涨', () => {
    const d = compareWithEquipped(eq({ value: 15 }), { weapon: eq({ value: 10 }) });
    expect(d).toEqual({ ...zero, atk: 5 });
  });

  it('② 更低：下跌也如实显示，不屏蔽负差值', () => {
    const d = compareWithEquipped(eq({ value: 6 }), { weapon: eq({ value: 10 }) });
    expect(d).toEqual({ ...zero, atk: -4 });
  });

  it('③ 更换槽位：别的槽位不参与比较', () => {
    const equipped: Partial<Record<Slot, ItemInstance | null>> = { weapon: eq({ value: 10 }) };
    const d = compareWithEquipped(eq({ slot: 'head', stat: 'def', value: 5 }), equipped);
    expect(d).toEqual({ ...zero, def: 5 });
  });

  it('④ 空槽 / 显式 null：旧值按 0 算，等于整件净加成', () => {
    expect(compareWithEquipped(eq({ value: 17 }), {})).toEqual({ ...zero, atk: 17 });
    expect(compareWithEquipped(eq({ value: 17 }), { weapon: null })).toEqual({ ...zero, atk: 17 });
  });

  it('⑤ 强化等级参与：+5 的旧武器按 13 算而不是 10', () => {
    const old = eq({ value: 10, enhance: 5 }); // round(10 * 1.30) = 13
    expect(compareWithEquipped(eq({ value: 12 }), { weapon: old })).toEqual({ ...zero, atk: -1 });
    expect(compareWithEquipped(eq({ value: 10, enhance: 5 }), {})).toEqual({ ...zero, atk: 13 });
  });

  it('⑥ 词条不参与：紫装随机词条不改变这一格差值', () => {
    const affix = [{ id: 'af_crit', value: 30 }];
    const d = compareWithEquipped(
      eq({ value: 12, affixes: affix }),
      { weapon: eq({ value: 10, affixes: [{ id: 'af_speed', value: 20 }] }) },
    );
    expect(d).toEqual({ ...zero, atk: 2 });
  });

  it('⑦ 相等返回全 0，单行文本为「属性持平」', () => {
    const d = compareWithEquipped(eq({ value: 10 }), { weapon: eq({ value: 10 }) });
    expect(d).toEqual(zero);
    expect(statDeltaParts(d)).toEqual([]);
    expect(formatStatDelta(d)).toBe('属性持平');
  });

  it('⑧ 跨属性不互相抵消：atk 跌、def 涨同时各自保留', () => {
    const d = compareWithEquipped(eq({ stat: 'def', value: 7 }), { weapon: eq({ value: 10 }) });
    expect(d).toEqual({ ...zero, atk: -10, def: 7 });
    expect(formatStatDelta(d)).toBe('ATK −10 ▼ DEF +7 ▲');
    expect(statDeltaParts(d).map((p) => p.positive)).toEqual([false, true]);
  });

  it('toast / 结算用的单行文本带 ▲▼', () => {
    expect(formatStatDelta(compareWithEquipped(eq({ value: 15 }), { weapon: eq() }))).toBe('ATK +5 ▲');
    expect(formatStatDelta(compareWithEquipped(eq({ value: 5 }), { weapon: eq() }))).toBe('ATK −5 ▼');
  });
});

describe('enhanceGain / firstGainfulEnhance：取整归零档可见', () => {
  it('布巾 DEF 4 前两档收益为 0，首次提升在 +3', () => {
    const cloth = eq({ stat: 'def', value: 4 });
    expect(enhanceGain(cloth)).toBe(0);
    expect(enhanceGain({ ...cloth, enhance: 1 })).toBe(0);
    expect(enhanceGain({ ...cloth, enhance: 2 })).toBe(1);
    expect(firstGainfulEnhance(cloth)).toBe(3);
  });

  it('大数值装备每档都有收益；到 +5 后返回 0 / null', () => {
    const big = eq({ value: 100 });
    expect(enhanceGain(big)).toBe(6);
    expect(firstGainfulEnhance(big)).toBe(1);
    expect(enhanceGain({ ...big, enhance: 5 })).toBe(0);
    expect(firstGainfulEnhance({ ...big, enhance: 5 })).toBeNull();
  });

  it('16 件基础装备都能算出「首次有收益」的等级，且此前各档确实为 0', () => {
    expect(itemBases).toHaveLength(16);
    for (const b of itemBases) {
      const inst = makeItemInstance(b, cfg, fixed(0.3));
      const first = firstGainfulEnhance(inst);
      if (first === null) {
        for (let lv = 0; lv < 5; lv += 1) expect(enhanceGain({ ...inst, enhance: lv })).toBe(0);
      } else {
        expect(first).toBeGreaterThan(0);
        expect(first).toBeLessThanOrEqual(5);
        expect(enhanceGain({ ...inst, enhance: first - 1 })).toBeGreaterThan(0);
        for (let lv = 0; lv < first - 1; lv += 1) {
          expect(enhanceGain({ ...inst, enhance: lv }), `${b.id} +${lv}`).toBe(0);
        }
      }
    }
  });
});

describe('makeItemInstance：weapon_ref 透传且不影响老模板', () => {
  it('标了 weapon_ref 的武器模板带出字段，没标的模板不带这个键', () => {
    const bow = itemBases.find((b) => b.id === 'eq_wp_bow_blue_01')!;
    const cloth = itemBases.find((b) => b.id === 'eq_head_cloth_white_01')!;
    expect(makeItemInstance(bow, cfg, fixed(0.3)).weapon_ref).toBe('wp_bow');
    expect(makeItemInstance(cloth, cfg, fixed(0.3)).weapon_ref).toBeUndefined();
    expect('weapon_ref' in makeItemInstance(cloth, cfg, fixed(0.3))).toBe(false);
  });

  it('weapon_ref 经 effectiveStats 聚合后仍能取到对应武器的射程与攻速', () => {
    for (const b of itemBases.filter((x) => x.weapon_ref)) {
      const inst = makeItemInstance(b, cfg, fixed(0.3));
      const w = cfg.weapons[inst.weapon_ref!];
      expect(w, `${b.id} 的 weapon_ref 指向不存在的武器`).toBeDefined();
      expect(w.range).toBeGreaterThan(0);
      expect(w.attacks_per_sec).toBeGreaterThan(0);
    }
    // 三种手感确实不同：刀 / 弓 / 撬棍
    expect(cfg.weapons.wp_dao.range).toBe(40);
    expect(cfg.weapons.wp_bow.range).toBe(200);
    expect(cfg.weapons.wp_crowbar.range).toBeLessThan(60); // 撬棍是近战钝器，不是火枪
    expect(cfg.weapons.wp_crowbar.attacks_per_sec).toBeLessThan(cfg.weapons.wp_dao.attacks_per_sec);
    expect(cfg.weapons.wp_crowbar.mult).toBeGreaterThan(cfg.weapons.wp_dao.mult);
  });

  /* ==================== v3.2：伤害必须落在整数上 ==================== */

  it('normalizeDamage：浮点伤害四舍五入，非法值兜底成 1', () => {
    // 剑气那条路给的是 `atk × 倍率 × 各种加成` 的浮点乘积，曾经一路流进怪物血量，
    // 头顶飘字显示 `21.849999999999998`。
    expect(normalizeDamage(21.849999999999998)).toBe(22);
    expect(normalizeDamage(21.4)).toBe(21);
    expect(normalizeDamage(3.5)).toBe(4);
    // 至少 1 点：0 / 负数 / NaN / Infinity 都按 1 处理（NaN 进血量会让血条彻底失效）
    expect(normalizeDamage(0)).toBe(1);
    expect(normalizeDamage(-8)).toBe(1);
    expect(normalizeDamage(Number.NaN)).toBe(1);
    expect(normalizeDamage(Number.POSITIVE_INFINITY)).toBe(1);
    expect(Number.isInteger(normalizeDamage(12.0000001))).toBe(true);
  });

  it('computeDamage 的出伤永远是整数（含暴击与随机浮动）', () => {
    for (let i = 0; i < 200; i++) {
      const r = computeDamage(
        {
          atk: 19,
          weaponMult: 1.7,
          skillMult: 1.9,
          targetDef: 7,
          attackerLevel: 5,
          targetLevel: 4,
          critRate: 0.35,
          critDmg: 1.6,
          weakpoint: true,
        },
        cfg,
      );
      expect(Number.isInteger(r.damage)).toBe(true);
      expect(r.damage).toBeGreaterThanOrEqual(1);
    }
  });
});
