/**
 * 整屏过场卡的「两段式跳过」判定（v3.21）—— 纯函数，**不 import Phaser**。
 *
 * 甲方原话：「这种过场动画太容易被直接点一下而跳过了」「单击不再立即跳过，
 * 需通过二次确认后才会跳过，以避免误触，同时保留正常跳过入口」。
 *
 * 判据只有一条：**第一下只进入确认态，窗口内的第二下才真的跳过**。
 *   · 窗口内第二下 → `skip: true`（玩家确实连点了两下，是在跳过）；
 *   · 窗口外再点 → 不算确认，重新进入确认态（放久了随手一碰不会跳）；
 *   · 时钟倒退（`now < armedAt`，切场景重置计时器）→ 同样只重新武装，不跳。
 *
 * 为什么抽成纯函数：三张整屏卡（战斗开场 / 双舰对比 / 史实卡）都要接同一套规则，
 * 而真实点击路径在 Phaser 里跑不进 node 测试。判定留在这里，`LevelScene` 只负责
 * 「把 `skip` 接到 close 上、把 `armed` 接到提示文案上」。
 */

/** 确认态的有效窗口：4.5 秒内再点一次才算「我要跳过」 */
export const CARD_SKIP_WINDOW_MS = 4500;

/** 提示文案：确认态的这句必须让玩家看出来「再点一次就真跳了」 */
export const CARD_HINT_IDLE = '点击开始战斗';
export const CARD_HINT_IDLE_CONT = '点击继续';
export const CARD_HINT_ARMED = '再点一次跳过';

export interface CardSkipState {
  /** 是否已经进入确认态（第一下已经按过） */
  armed: boolean;
  /** 进入确认态的时刻（毫秒，由调用方给时钟） */
  armedAt: number;
}

export const CARD_SKIP_IDLE: CardSkipState = { armed: false, armedAt: 0 };

/**
 * 一次「跳过」输入（指针点按 / Enter / Space）落下来之后，该不该真的跳过。
 *
 * 返回值里的 `state` 必须原样存回，下一拍继续传进来——函数本身无状态，
 * 同一份状态重复喂同一个 `now` 只会重新武装，不会连跳两次。
 */
export function tapCardSkip(
  state: CardSkipState,
  now: number,
  windowMs: number = CARD_SKIP_WINDOW_MS,
): { skip: boolean; state: CardSkipState } {
  const inWindow = state.armed && now >= state.armedAt && now - state.armedAt <= windowMs;
  if (inWindow) return { skip: true, state: CARD_SKIP_IDLE };
  return { skip: false, state: { armed: true, armedAt: now } };
}
