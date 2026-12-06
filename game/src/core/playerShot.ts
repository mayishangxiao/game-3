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
 * v3.32 起基础档改成**圆形小点**（甲方「洋务运动前改成圆形的小点的」），
 * 升级档仍是甲方截图里那种大弹体；伤害另给升级档固定 +5（`damageBonus`）。
 * 这里给倍率 / 固定加成 / 形态，尺寸与倍率乘在既有 `PLAYER_SHOT_FX` 与武器公式上。
 *
 * v3.33 **判据从「存档」改成「幕的位置」**：甲方在重打第一幕时看到仍是洋枪大弹，
 * 报「你根本没换」。原因是旧判据只看 `nodes_done`，通关过洋务的玩家回长廊重打
 * 1840 / 1851 那一幕，存档里当然还留着江南制造总局——于是「过去」也用上了洋枪。
 * 现在按 `act.seq` 判：第三幕（洋务运动）之前一律圆点，只有走到第三幕且造完
 * 江南制造总局才升级；第四、五幕史实已过洋务，恒为升级档。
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
  /** 伤害固定加成（v3.32）：升级档 +5，基础档 0；在倍率之后加 */
  damageBonus: number;
  /** 弹体形态（v3.32）：`dot` = 圆形小点（洋务前），`bullet` = 甲方截图的大弹体（洋务后） */
  shape: 'dot' | 'bullet';
}

/**
 * 基础档（洋务运动前）：**圆形小点**——甲方明确要求「改成圆形的小点的」。
 * 形态由 `shape: 'dot'` 决定（不是把矩形缩小），尺寸倍率只作为点的大小系数。
 * 伤害 0.65 倍、无加成，与体积小同向，玩家不会出现「弹变小了却一枪秒杀」。
 * 升级档：**保持甲方截图的那种大弹体**（sizeScale 1 / 伤害 1 倍）+ 固定 +5，
 * 提示文案见 `YANGWU_SHOT_TOAST`。
 */
export const SHOT_TIERS: Record<ShotTier, ShotTuning> = {
  base: { tier: 'base', sizeScale: 0.6, damageScale: 0.65, damageBonus: 0, shape: 'dot' },
  strong: { tier: 'strong', sizeScale: 1, damageScale: 1, damageBonus: 5, shape: 'bullet' },
};

/** 洋务升级时提示文案（甲方指定，一字不改） */
export const YANGWU_SHOT_TOAST = '由于洋务运动的影响，子弹升级：体型变大，伤害+5';

/** 存档里是否已完成洋务升级（缺字段 / 空数组一律算没升级） */
export function hasShotUpgrade(nodesDone: readonly string[] | undefined | null): boolean {
  return Array.isArray(nodesDone) ? nodesDone.includes(SHOT_UNLOCK_NODE) : false;
}

/**
 * 洋务运动在第几幕（`ch00_act3`，`seq: 3`，`year_label: '1861'`）。
 *
 * 这是「洋务前 / 洋务后」的时间轴真值：比它早的幕一律小圆点，晚于它的幕一律大弹。
 * 改幕序时这个常量要跟着改，`tests/playerShot.test.ts` 会核对真实幕数据里
 * `seq === SHOT_UPGRADE_ACT_SEQ` 的那一幕名字确实叫「洋务运动」。
 */
export const SHOT_UPGRADE_ACT_SEQ = 3;

/**
 * 档位判定（v3.33）：**先看幕，再看存档**。
 *
 * - `actSeq` 为空（副本没有幕序）：退回存档判据，副本按「装备已列装」算，不倒退；
 * - 早于洋务那一幕（第一、二幕）：无论存档多豪华都是基础档 —— 那时候还没有洋枪；
 * - 正是洋务那一幕：造完江南制造总局才升级（节点没完成就还是旧炮）；
 * - 晚于洋务那一幕（第四、五幕）：史实已过洋务，恒为升级档。
 */
export function shotTierOf(
  actSeq: number | null | undefined,
  nodesDone: readonly string[] | undefined | null,
): ShotTier {
  if (actSeq == null || !Number.isFinite(actSeq)) {
    return hasShotUpgrade(nodesDone) ? 'strong' : 'base';
  }
  if (actSeq < SHOT_UPGRADE_ACT_SEQ) return 'base';
  if (actSeq > SHOT_UPGRADE_ACT_SEQ) return 'strong';
  return hasShotUpgrade(nodesDone) ? 'strong' : 'base';
}

export function shotTuningFor(
  actSeq: number | null | undefined,
  nodesDone: readonly string[] | undefined | null,
): ShotTuning {
  return SHOT_TIERS[shotTierOf(actSeq, nodesDone)];
}
