/**
 * 敌人整体加压（v3.25）的单元测试。
 *
 * 加压 = 更多兵（`count_mult`）、打得更勤（`attack_speed_mult`）、更疼（`atk_mult`）、
 * 更硬（`hp_mult`）。三条纯函数是唯一口径，场景里不许自己乘。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENEMY_PRESSURE,
  applyPressure,
  enemyStats,
  pressureCount,
  pressureDef,
  pressureOf,
} from '../src/core/balance';
import type { BalanceConfig, EnemyDef } from '../src/core/types';
import config from '../public/data/config.json';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, 'src', p), 'utf8');
const cfg = config as unknown as BalanceConfig;
const enemies = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'enemies', 'enemies_ch00.json'), 'utf8'),
) as { enemies: EnemyDef[] };
const mob = enemies.enemies.find((e) => e.id === 'en_qing_green')!;

describe('配置真值与兜底', () => {
  it('config.json 与默认值逐字段一致（只改一边立刻红）', () => {
    expect(cfg.enemy_pressure).toEqual(DEFAULT_ENEMY_PRESSURE);
  });

  it('缺配置 / 非法倍率一律退回 1，不会把敌人乘成 0 血', () => {
    expect(pressureOf(undefined)).toEqual(DEFAULT_ENEMY_PRESSURE);
    const broken = pressureOf({
      ...cfg,
      enemy_pressure: { hp_mult: 0, atk_mult: Number.NaN, attack_speed_mult: -2, count_mult: 0 },
    } as BalanceConfig);
    expect(broken).toEqual({ hp_mult: 1, atk_mult: 1, attack_speed_mult: 1, count_mult: 1 });
  });

  it('加压是「整体抬一档」：四项都 > 1，否则玩家只会觉得只有一处变难', () => {
    const p = pressureOf(cfg);
    expect(p.hp_mult).toBeGreaterThan(1);
    expect(p.atk_mult).toBeGreaterThan(1);
    expect(p.attack_speed_mult).toBeGreaterThan(1);
    expect(p.count_mult).toBeGreaterThan(1);
  });
});

describe('属性加压', () => {
  it('生命与攻击按倍率放大，防御只吃一半增量（不变成「打不动」）', () => {
    const base = enemyStats(mob, 2, cfg);
    const p = pressureOf(cfg);
    const after = applyPressure(base, p);
    expect(after.hp).toBe(Math.round(base.hp * p.hp_mult));
    expect(after.atk).toBe(Math.round(base.atk * p.atk_mult));
    const defMult = 1 + (p.hp_mult - 1) / 2;
    expect(after.def).toBe(Math.round(base.def * defMult));
    expect(after.hp).toBeGreaterThan(base.hp);
    expect(after.atk).toBeGreaterThan(base.atk);
  });

  it('至少留 1 点生命与攻击，不会出现 0 血敌人或 0 伤攻击', () => {
    const after = applyPressure({ hp: 1, atk: 1, def: 1 }, pressureOf({ ...cfg, enemy_pressure: { hp_mult: 0.1, atk_mult: 1, attack_speed_mult: 1, count_mult: 1 } } as BalanceConfig));
    expect(after.hp).toBe(1);
    expect(after.atk).toBe(1);
  });

  it('加压后第一波杂鱼确实更硬（这是玩家一进场就能感觉到的）', () => {
    const base = enemyStats(mob, 2, cfg);
    const after = applyPressure(base, pressureOf(cfg));
    expect(after.hp - base.hp).toBeGreaterThanOrEqual(10);
  });
});

describe('生成数量加压', () => {
  it('向上取整、每档至少 1 个（6 个变 8 个，不是 7.8 个）', () => {
    const p = pressureOf(cfg);
    expect(pressureCount(5, p)).toBe(7); // 6.5 → 7
    expect(pressureCount(6, p)).toBe(8); // 7.8 → 8
    expect(pressureCount(3, p)).toBe(4); // 3.9 → 4
    expect(pressureCount(1, p)).toBe(2); // 1.3 → 2，单兵波也会多一个
  });

  it('0 / 负数 / NaN 不会凭空造兵', () => {
    const p = pressureOf(cfg);
    expect(pressureCount(0, p)).toBe(0);
    expect(pressureCount(-3, p)).toBe(0);
    expect(pressureCount(Number.NaN, p)).toBe(0);
  });
});

describe('攻击间隔加压', () => {
  it('前摇与冷却按频率倍率缩短（打得更勤）', () => {
    const p = pressureOf(cfg);
    const after = pressureDef(mob, p);
    expect(after.ai_params.attack_windup_ms).toBe(
      Math.round(mob.ai_params.attack_windup_ms / p.attack_speed_mult),
    );
    expect(after.ai_params.attack_cooldown_ms).toBe(
      Math.round(mob.ai_params.attack_cooldown_ms / p.attack_speed_mult),
    );
    // 整个出手周期必须真的变短
    const cycle = (d: EnemyDef) => d.ai_params.attack_windup_ms + d.ai_params.attack_cooldown_ms;
    expect(cycle(after)).toBeLessThan(cycle(mob));
  });

  it('不改配置里的原始 def（同一 def 被多只兵共用，就地改会叠成 N 倍）', () => {
    const before = JSON.stringify(mob);
    const after = pressureDef(mob, pressureOf(cfg));
    expect(JSON.stringify(mob)).toBe(before);
    expect(after).not.toBe(mob);
    expect(after.ai_params).not.toBe(mob.ai_params);
    expect(after.id).toBe(mob.id);
  });

  it('有 60ms 下限：再快也留出反应窗口', () => {
    const tiny = { ...mob, ai_params: { ...mob.ai_params, attack_windup_ms: 20, attack_cooldown_ms: 20 } };
    const after = pressureDef(tiny, { hp_mult: 1, atk_mult: 1, attack_speed_mult: 10, count_mult: 1 });
    expect(after.ai_params.attack_windup_ms).toBe(60);
    expect(after.ai_params.attack_cooldown_ms).toBe(60);
  });

  it('频率倍率是 1 时原样返回同一个对象（零开销、零漂移）', () => {
    expect(pressureDef(mob, { hp_mult: 2, atk_mult: 2, attack_speed_mult: 1, count_mult: 2 })).toBe(mob);
  });
});

describe('场景接线锁（写在配置里但没人读 = 玩家感觉不到）', () => {
  it('加压只放战役战斗：副本与护送不涨', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('private pressureOn(): boolean {');
    expect(scene).toContain("return this.mode === 'combat' && !this.dungeon;");
  });

  it('出怪属性与间隔走纯函数，数量走 pressureCount', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('const pressure = this.pressureOn() ? pressureOf(this.cfg) : null;');
    expect(scene).toContain('applyPressure(base, pressure)');
    expect(scene).toContain('pressureDef(def, pressure)');
    expect(scene).toContain('pressureCount(group.count, pressure)');
    // 生成用的 def 必须是加压后的那份，否则间隔白算
    expect(scene).toContain('new Enemy(this, land.x, land.y, spawnDef, stats)');
  });

  it('Boss 走自己的生成路径，不吃这一档', () => {
    const scene = src('scenes/LevelScene.ts');
    // 两个加压函数各只出现一次（都在 spawnEnemy 里），Boss 那段没有第二处
    expect(scene.match(/applyPressure\(/g)?.length).toBe(1);
    expect(scene.match(/pressureDef\(/g)?.length).toBe(1);
    // Boss 仍是「原样的 def + 未加压的 stats」
    expect(scene).toContain('const stats = enemyStats(enemyDef, this.enemyLevel, this.cfg);');
    expect(scene).toContain('const e = new Enemy(this, x, y, enemyDef, stats);');
  });
});
