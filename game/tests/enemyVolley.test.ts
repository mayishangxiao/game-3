/**
 * 敌方弹幕密度（v3.38）的回归锁。
 *
 * 甲方反馈「目前的小兵弹幕比较少」。以前 `spawnEnemyProjectile()` 写死单发 170px/s，
 * 而且只有虎门 / 天京刷了远程兵；现在密度走 `core/enemyVolley.ts` 唯一真值，
 * 并让金田 / 戊戌 / 武昌也有清军鸟枪兵。
 *
 * 这组测试挡三类复发：
 *   1. 有人把双发改回单发，却只在场景里改数字、不改配置；
 *   2. 弹幕变多但伤害没折算，玩家被两发满伤秒掉；
 *   3. 新兵种只在数据里加、没接进任何波次，玩家还是看不见弹幕。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENEMY_VOLLEY,
  enemyVolleyOf,
  enemyVolleyOffsets,
} from '../src/core/enemyVolley';
import type { BalanceConfig, EnemyDef } from '../src/core/types';
import config from '../public/data/config.json';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, 'src', p), 'utf8');
const cfg = config as unknown as BalanceConfig;
const nodes = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8'),
) as {
  nodes: {
    id: string;
    params: {
      waves?: { spawns: { enemy: string; count: number }[] }[];
      /** v4.0 突围模板的追兵种类（可写数组） */
      breakout_enemy?: string | string[];
    };
  }[];
};
const enemies = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'enemies', 'enemies_ch00.json'), 'utf8'),
) as { enemies: EnemyDef[] };

describe('敌弹幕配置真值与兜底', () => {
  it('config.json 与默认值逐字段一致（只改一边立刻红）', () => {
    expect(cfg.enemy_volley).toEqual(DEFAULT_ENEMY_VOLLEY);
  });

  it('确实是双发 + 伤害收敛，不是把单发伤害翻倍', () => {
    const v = enemyVolleyOf(cfg);
    expect(v.shots).toBe(2);
    expect(v.damage_scale).toBeLessThan(1);
    expect(v.shots * v.damage_scale).toBeGreaterThan(1);
    expect(v.shots * v.damage_scale).toBeLessThan(1.6);
    expect(v.spread_px).toBeGreaterThan(0);
  });

  it('缺配置 / 写坏字段一律兜底，不会变成 0 发或 0 伤', () => {
    expect(enemyVolleyOf(undefined)).toEqual(DEFAULT_ENEMY_VOLLEY);
    const broken = enemyVolleyOf({
      ...cfg,
      enemy_volley: {
        shots: Number.NaN,
        spread_px: -20,
        damage_scale: 0,
        speed: 0,
      },
    } as BalanceConfig);
    expect(broken.shots).toBeGreaterThanOrEqual(1);
    expect(broken.spread_px).toBeGreaterThanOrEqual(0);
    expect(broken.damage_scale).toBeGreaterThan(0);
    expect(broken.speed).toBeGreaterThan(0);
  });

  it('偏移以飞行方向为轴左右对称；单发恒 0', () => {
    expect(enemyVolleyOffsets(enemyVolleyOf(cfg))).toEqual([-3.5, 3.5]);
    expect(enemyVolleyOffsets(enemyVolleyOf({ ...cfg, enemy_volley: { shots: 1 } } as unknown as BalanceConfig))).toEqual([0]);
    const five = enemyVolleyOffsets(enemyVolleyOf({ ...cfg, enemy_volley: { shots: 5, spread_px: 8 } } as unknown as BalanceConfig));
    expect(five).toEqual([-16, -8, 0, 8, 16]);
    expect(five[0] + five[five.length - 1]).toBe(0);
  });
});

describe('波次里真的有远程兵', () => {
  it('清军鸟枪兵是远程档，射程与前摇不会变成「站桩空挥」', () => {
    const e = enemies.enemies.find((x) => x.id === 'en_qing_rifleman');
    expect(e).toBeTruthy();
    expect(e!.tier).toBe('ranged');
    expect(e!.ai_params.attack_range).toBeGreaterThanOrEqual(120);
    expect(e!.ai_params.attack_windup_ms).toBeGreaterThanOrEqual(550);
  });

  it('金田 / 戊戌 / 武昌都能刷出鸟枪兵（不是只改了数据没接线）', () => {
    for (const id of ['nd_1851_jintian_uprising', 'nd_1898_coup_battle', 'nd_1911_wuchang_battle']) {
      const node = nodes.nodes.find((n) => n.id === id)!;
      // v4.0：戊戌改成了突围模板，没有 waves，追兵写在 breakout_enemy 里
      const fromWaves = (node.params.waves ?? []).flatMap((w) => w.spawns.map((s) => s.enemy));
      const raw = node.params.breakout_enemy;
      const fromBreakout = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw.map(String) : [];
      expect([...fromWaves, ...fromBreakout], `${id} 看不到清军鸟枪兵`).toContain('en_qing_rifleman');
    }
  });

  it('戊戌的追兵里有弹幕来源（用户反馈的那一幕）', () => {
    const node = nodes.nodes.find((n) => n.id === 'nd_1898_coup_battle')!;
    const raw = node.params.breakout_enemy;
    const ids = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw.map(String) : [];
    expect(ids).toContain('en_qing_rifleman');
  });
});

describe('场景接线', () => {
  it('LevelScene 只从真值读弹数 / 间隔 / 伤害 / 速度，旧 170 写死已删', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('enemyVolleyOf(this.cfg)');
    expect(scene).toContain('enemyVolleyOffsets(volley)');
    expect(scene).toContain('volley.damage_scale');
    expect(scene).toContain('vx: dirX * volley.speed');
    expect(scene).not.toContain('const speed = 170;');
  });

  it('敌人贴图登记了新兵种，不能在浏览器里静默退回纯色方块', () => {
    const constants = src('core/constants.ts');
    expect(constants).toContain("case 'en_qing_rifleman':");
    expect(constants).toContain("return 'xiang_rifle';");
  });
});
