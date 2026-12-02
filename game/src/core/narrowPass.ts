/**
 * 窄口对位（v3.5）—— 治「1 格宽门洞撞上去像空气墙」。
 *
 * 背景：`Player.moveWithCollision()` 是纯轴分离移动，脚盒 `FOOT_W = 14`、格宽 `TILE = 16`。
 * 想过一个 1 格宽的门洞，脚盒中心只能落在 **2px 宽的窗口**里（`[7, 9]`），推着摇杆走
 * 几乎不可能一次对上——甲方录屏里「贴着王府门口左右抖、就是不进去」就是这个。
 *
 * 这里不改脚盒、不改地图：当玩家**想走的那条轴顶住了**，试着把另一条轴横移几个像素，
 * 看是不是刚好能过。能过就返回那个横移量（每帧最多 `NUDGE_MAX`），玩家会被轻轻"吸"进门洞。
 *
 * 三条硬约束（也是测试锁的东西）：
 *  1. 只做**另一轴**的微调，绝不改动被挡的那条轴——不制造穿墙。
 *  2. 横移后的位置本身也必须是可站的（`blocked(next) === false`），否则不返回。
 *  3. 撞整面长墙时任何横移都过不去 → 返回 0，不会出现「沿墙走被莫名拉走」的漂移。
 */

/** 每帧最多横移多少像素：60fps 下约 48px/s，对 1~2px 的偏差是「一下就对上」 */
export const NUDGE_STEP = 0.8;
/** 一次最多累计横移多少像素；超过就不再吸，交回玩家自己调整 */
export const NUDGE_MAX = 2.4;

/**
 * @param blocked  探测 (cx, cy) 这个脚盒中心是否被挡（由调用方注入 Player.footBlocked）
 * @param cx,cy    玩家当前脚盒中心
 * @param forwardX,forwardY 想走的位移（**恰好一个非 0**；两个都非 0 或都为 0 直接返回 0）
 * @returns 沿「修正轴」应施加的位移量（0 表示对不上，别动）
 */
export function fitNarrowPass(
  blocked: (cx: number, cy: number) => boolean,
  cx: number,
  cy: number,
  forwardX: number,
  forwardY: number,
  step: number = NUDGE_STEP,
  max: number = NUDGE_MAX,
): number {
  // 只在「单轴前进」时生效：斜着走两轴都可能被挡，此时微调没有明确目标
  const movingX = forwardX !== 0;
  const movingY = forwardY !== 0;
  if (movingX === movingY) return 0;
  if (step <= 0 || max < step) return 0;

  const fixX = !movingX; // 前进是 Y → 修正 X
  const limit = Math.floor(max / step + 1e-9) * step;

  for (let d = step; d <= limit + 1e-9; d += step) {
    for (const sign of [1, -1]) {
      const off = sign * d;
      const nx = cx + forwardX + (fixX ? off : 0);
      const ny = cy + forwardY + (fixX ? 0 : off);
      // 前进后的位置能站，且横移这一步本身也不该把玩家塞进墙里
      if (blocked(nx, ny)) continue;
      if (blocked(cx + (fixX ? off : 0), cy + (fixX ? 0 : off))) continue;
      // 浮点累加会给出 2.4000000000000004，夹一次上限，别让调用方收到超界值
      return Math.max(-max, Math.min(max, off));
    }
  }
  return 0;
}
