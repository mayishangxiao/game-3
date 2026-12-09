/**
 * 敌方远程弹幕密度（v3.38）。
 *
 * 甲方反馈「目前的小兵弹幕比较少」：旧版 `spawnEnemyProjectile()` 每次只发一颗
 * 5×5 的红点，而且只有虎门 / 天京两关刷了远程兵，后段关卡连弹幕都看不见。
 *
 * 这里把「一次发几发、横向间隔多少、每发伤害怎么折算、弹速多少」收成**唯一真值**，
 * 场景不许自己写死 2 或 170。双发是为了看得见，伤害按 `damage_scale` 收敛
 * （两发合计约 1.44 倍而不是 2 倍），避免「弹幕变多 = 瞬间暴毙」。
 *
 * 纯函数、不 import Phaser，单测在 tests/enemyVolley.test.ts。
 */

import type { BalanceConfig } from './types';

export interface EnemyVolleyTuning {
  /** 每次出手发射的弹数（1 = 旧版单发） */
  shots: number;
  /** 相邻两发在垂直于飞行方向上的偏移（px） */
  spread_px: number;
  /** 每发伤害相对敌人原始攻击的倍率（总伤害 = shots × damage_scale） */
  damage_scale: number;
  /** 弹速（px/s） */
  speed: number;
}

export const DEFAULT_ENEMY_VOLLEY: EnemyVolleyTuning = {
  shots: 2,
  spread_px: 7,
  damage_scale: 0.72,
  speed: 170,
};

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 配置缺失 / 写坏时逐字段兜底，绝不把弹幕乘成 0 发或 0 伤。 */
export function enemyVolleyOf(cfg?: BalanceConfig | undefined): EnemyVolleyTuning {
  const raw = { ...DEFAULT_ENEMY_VOLLEY, ...(cfg?.enemy_volley ?? {}) };
  const shots = Math.round(finiteOr(raw.shots, DEFAULT_ENEMY_VOLLEY.shots));
  const spread = finiteOr(raw.spread_px, DEFAULT_ENEMY_VOLLEY.spread_px);
  const dmg = finiteOr(raw.damage_scale, DEFAULT_ENEMY_VOLLEY.damage_scale);
  const speed = finiteOr(raw.speed, DEFAULT_ENEMY_VOLLEY.speed);
  return {
    shots: Math.max(1, Math.min(5, shots)),
    spread_px: Math.max(0, Math.min(20, spread)),
    damage_scale: Math.max(0.1, Math.min(1, dmg)),
    speed: Math.max(60, Math.min(400, speed)),
  };
}

/** 以飞行方向为基准的横向偏移；单发恒 [0]，双发 [-3.5, +3.5]。 */
export function enemyVolleyOffsets(tuning: EnemyVolleyTuning): number[] {
  const mid = (tuning.shots - 1) / 2;
  return Array.from({ length: tuning.shots }, (_, i) => (i - mid) * tuning.spread_px);
}
