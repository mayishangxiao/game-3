/**
 * 我方弹幕的两档强度（v3.25）。
 *
 * 甲方反馈：「当前我方弹幕过强」，要求未升级时体积更小、伤害更低，而**现有参数
 * （`core/constants.ts → PLAYER_SHOT_FX`）保留为洋务运动升级后的效果**，只有完成
 * 洋务升级才启用。
 *
 * 为什么用「江南制造总局经营节点」当解锁点，而不是另开一套成长条：
 * - 洋务运动这一幕讲的就是「造枪造炮」，`nd_1865_jiangnan_manage`（江南制造总局，
 *   `management · months:6`）一完成，玩家手里才有仿制洋枪——史实与玩法对齐；
 * - 判据落在存档的 `progress.nodes_done`，跨会话保留、无需新增字段与迁移；
 * - 判据是「节点 id 在不在 nodes_done 里」，不是当前幕，所以重玩第一幕时
 *   已完成洋务的玩家仍然是升级档（这是「装备已经列装」，不是「回到过去」）。
 *
 * 这里只给**倍率**：尺寸与伤害都乘在既有的 `PLAYER_SHOT_FX` 与武器公式上，
 * 所以升级档逐字节等于 v3.24.1 的手感，没有另起一套数值。
 */

export type ShotTier = 'base' | 'strong';

/** 完成这个节点 = 洋务升级（江南制造总局造出仿制洋枪） */
export const SHOT_UNLOCK_NODE = 'nd_1865_jiangnan_manage';

export interface ShotTuning {
  tier: ShotTier;
  /** 弹体（含尾迹/柔光/亮芯）的尺寸倍率；1 = 现有 `PLAYER_SHOT_FX` */
  sizeScale: number;
  /** 远程弹与剑气的伤害倍率；1 = 现有公式 */
  damageScale: number;
}

/**
 * 基础档刻意压到「看得见、但不刺眼」：
 * - 体积 0.60：11×5 的弹身缩到 7×3，回到「一颗子弹」而不是「一道光柱」；
 * - 伤害 0.65：与体积差同向，玩家不会出现「弹变小了但一枪秒杀」的割裂感。
 * 升级档保持 1/1，即 v3.24.1 的现有手感。
 */
export const SHOT_TIERS: Record<ShotTier, ShotTuning> = {
  base: { tier: 'base', sizeScale: 0.6, damageScale: 0.65 },
  strong: { tier: 'strong', sizeScale: 1, damageScale: 1 },
};

/** 存档里是否已完成洋务升级（缺字段 / 空数组一律算没升级） */
export function hasShotUpgrade(nodesDone: readonly string[] | undefined | null): boolean {
  return Array.isArray(nodesDone) ? nodesDone.includes(SHOT_UNLOCK_NODE) : false;
}

export function shotTierOf(nodesDone: readonly string[] | undefined | null): ShotTier {
  return hasShotUpgrade(nodesDone) ? 'strong' : 'base';
}

export function shotTuningFor(nodesDone: readonly string[] | undefined | null): ShotTuning {
  return SHOT_TIERS[shotTierOf(nodesDone)];
}
