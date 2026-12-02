/**
 * 【太平军血条】纯逻辑层（不 import Phaser，跑在 node 环境的 vitest 里）。
 *
 * 甲方要求（v3.0）把《太平天国运动》改成三幕，并且要**两条血条分开算**：
 *   - 天京事变：自己人杀自己人 → 太平军血条掉，清王朝血条不掉；
 *   - 天京殉国：太平军血条清零，清王朝血条才跟着掉。
 * 所以这条数字必须和 `dynasty`（清王朝国运）完全分开，不能共用一格。
 *
 * 这里只放「数值怎么夹、文案怎么写」这类纯函数；演出时间轴在
 * `scenes/LevelScene.ts → showFactionDrop()`，两条血条的 HUD 在 `UIScene`。
 */

/** 太平军血条上限（与清王朝的 DYNASTY_MAX 同刻度，都是 0–100） */
export const TAIPING_MAX = 100;

/** 这一幕的「我方」叫什么——结算面板、HUD 小字共用一份文案 */
export const TAIPING_NAME = '太平军';

/** 夹在 0..TAIPING_MAX 之间。NaN / undefined 一律当「没变化」处理 */
export function clampTaiping(v: number | null | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return TAIPING_MAX;
  return Math.max(0, Math.min(TAIPING_MAX, Math.round(v)));
}

/**
 * 太平军血条增减。
 *
 * 和 `applyDynastyDelta()` 一样是「夹住」而不是「不许掉到 0 以下」那么简单：
 * 天京事变那一下是 −45，若玩家从半血重打，结果仍要落在 55（数据里写的是绝对值
 * `taiping_after`），所以场景层调的是 `clampTaiping(after)`，这个函数只服务增量写法。
 */
export function applyTaipingDelta(current: number | null | undefined, delta: number): number {
  if (!Number.isFinite(delta)) return clampTaiping(current);
  return clampTaiping(clampTaiping(current) + delta);
}

/** 血条已经见底？（终局判定、HUD 变暗都用它，别在各处写 `<= 0`） */
export function taipingExhausted(v: number | null | undefined): boolean {
  return clampTaiping(v) <= 0;
}

/** 面板上那行「太平军 −45 / 55」的文案；没有变化时给空串，调用方据此不画 */
export function taipingDeltaText(before: number, after: number): string {
  const a = clampTaiping(before);
  const b = clampTaiping(after);
  if (a === b) return '';
  return b === 0 ? `${TAIPING_NAME} 血条清零` : `${TAIPING_NAME} −${a - b}　${b} / ${TAIPING_MAX}`;
}
