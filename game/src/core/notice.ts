/**
 * 一次性系统说明的唯一真值（纯逻辑，不 import Phaser）。
 *
 * 背景（2026-12-12 用户反馈）：「炮」升级后每按一次炮，屏幕上就飘一次
 * 「由于洋务运动的影响，“炮”技能不再炸膛」——这是一句**系统说明**，不是开炮反馈，
 * 玩家按十次炮就看十遍。同类问题还有「被炸到了！看到闪烁就该拉开」这类教学句。
 *
 * 规矩：**凡是「教玩家一次就够」的文案，都必须在这里登记键并只发一次**；
 * 事件反馈（「破盾！」「冷却中 3 秒」）是另一类，照旧每次都发。
 *
 * 存档落点 `progress.notices`（字符串数组）。老存档缺字段一律当「没看过」，
 * migrate 会补空数组；**不靠 `nodes_done` 推断**——说明看过没看过和节点通没通过是两回事。
 */

/** 洋务升级（江南制造总局完工）：子弹升级 + 炮不再炸膛，两句一起作为一次系统说明 */
export const NOTICE_YANGWU = 'yangwu_upgrade';
/** 第一次真正拿到操作权（探索关）：摇杆 / 查 / 搬箱目标 */
export const NOTICE_CONTROLS = 'controls_explore';
/** 第一次真正拿到操作权（战斗关）：攻 / 闪 / 炮 / 红圈 */
export const NOTICE_COMBAT = 'controls_combat';
/** 第一次被爆破手 / 落弹炸到时的教学句 */
export const NOTICE_BLAST = 'blast_hint';
/** 第一次进搬箱关时的「盯着金色标记」教学句 */
export const NOTICE_CRATE = 'crate_hint';
/** 副本开场简介：每个副本各自只念一次（重复刷本不再念） */
export const dungeonNoticeKey = (dungeonId: string): string => `dungeon_intro:${dungeonId}`;

/** 存档里这条说明是否已经发过 */
export function noticeSeen(
  data: { progress?: { notices?: string[] } } | null | undefined,
  key: string,
): boolean {
  const list = data?.progress?.notices;
  return Array.isArray(list) && list.includes(key);
}

/**
 * 记一条说明已发。
 *
 * @returns true = 这是第一次（调用方据此发说明）；false = 之前发过，什么都别做。
 */
export function markNoticeSeen(
  data: { progress?: { notices?: string[] } } | null | undefined,
  key: string,
): boolean {
  const progress = data?.progress;
  if (!progress) return false;
  if (!Array.isArray(progress.notices)) progress.notices = [];
  if (progress.notices.includes(key)) return false;
  progress.notices.push(key);
  return true;
}
