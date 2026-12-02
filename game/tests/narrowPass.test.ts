import { describe, it, expect } from 'vitest';
import { fitNarrowPass, NUDGE_MAX, NUDGE_STEP } from '../src/core/narrowPass';

const TILE = 16;
/** 与 Player.ts 的脚盒一致：12×10，脚在身体下方 11px（v3.5 由 14 收窄到 12） */
const FOOT_W = 12;
const FOOT_H = 10;
const FOOT_Y = 11;

/** 脚盒四角采样（完全复刻 Player.footBlocked 的几何） */
function corners(cx: number, cy: number): [number, number][] {
  const left = cx - FOOT_W / 2;
  const right = cx + FOOT_W / 2;
  const top = cy + FOOT_Y - FOOT_H / 2;
  const bottom = cy + FOOT_Y + FOOT_H / 2;
  return [
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
  ];
}

/** 上方（y < 16）是横墙，只在 x ∈ [openX, openX+openW) 开一道门 */
function doorway(openX: number, openW: number) {
  return (cx: number, cy: number): boolean => {
    const inWall = (px: number, py: number) => py < TILE && (px < openX || px >= openX + openW);
    return corners(cx, cy).some(([px, py]) => inWall(px, py));
  };
}

/** 左侧（x < 16）是竖墙，只在 y ∈ [openY, openY+openH) 开一道门 */
function sideDoor(openY: number, openH: number) {
  return (cx: number, cy: number): boolean => {
    const inWall = (px: number, py: number) => px < TILE && (py < openY || py >= openY + openH);
    return corners(cx, cy).some(([px, py]) => inWall(px, py));
  };
}

describe('窄口对位 fitNarrowPass', () => {
  it('1 格宽门洞（16px 口 / 12px 脚盒）：偏 2px 时往门里吸', () => {
    const blocked = doorway(16, 16); // 中心容差 cx ∈ [22, 26]
    // 站在门下方能走，往上一步就撞门框
    expect(blocked(20, 12)).toBe(false);
    expect(blocked(20, 11 - 1.4)).toBe(true);

    const n = fitNarrowPass(blocked, 20, 11, 0, -1.4);
    expect(n).toBeGreaterThan(0); // 往右（门里）吸
    expect(n).toBeLessThanOrEqual(NUDGE_MAX);
    expect(blocked(20 + n, 11 - 1.4)).toBe(false); // 吸完这一步真的进得去
  });

  it('偏 3px（超过 NUDGE_MAX）不硬吸，交回玩家自己调整', () => {
    const blocked = doorway(16, 16);
    expect(fitNarrowPass(blocked, 19, 11, 0, -1.4)).toBe(0);
  });

  it('无解（四周全挡）时返回 0——不会出现「沿墙走被莫名拉走」的漂移', () => {
    const allSolid = () => true;
    expect(fitNarrowPass(allSolid, 22, 11, 0, -1.4)).toBe(0);
    expect(fitNarrowPass(allSolid, 22, 11, 1.4, 0)).toBe(0);
  });

  it('斜向移动不吸（两轴都可能被挡，微调没有明确目标）', () => {
    const blocked = doorway(16, 16);
    expect(fitNarrowPass(blocked, 20, 11, 1, -1)).toBe(0);
    expect(fitNarrowPass(blocked, 20, 11, -1, -1)).toBe(0);
  });

  it('原地不动（两轴都是 0）不吸', () => {
    expect(fitNarrowPass(() => false, 20, 11, 0, 0)).toBe(0);
  });

  it('横向门洞同理：往左走进门时上下吸附', () => {
    const blocked = sideDoor(16, 16); // 纵向容差：脚盒底 cy+16 要 <= 32 → cy <= 16
    expect(blocked(24, 17)).toBe(false); // 完全在墙外（脚盒左缘 18 >= 16）
    expect(blocked(21, 17)).toBe(true); // 往里探就顶住（脚盒底 33 越过开口下沿）
    const n = fitNarrowPass(blocked, 24, 17, -3, 0);
    expect(n).toBeLessThan(0); // 往上吸
    expect(blocked(24 - 3, 17 + n)).toBe(false);
  });

  it('吸附量是 step 的整数倍，且不超过 max', () => {
    const blocked = doorway(16, 16);
    const n = fitNarrowPass(blocked, 20, 11, 0, -1.4);
    const ratio = n / NUDGE_STEP;
    expect(Math.abs(ratio - Math.round(ratio))).toBeLessThan(1e-9);
    expect(Math.abs(n)).toBeLessThanOrEqual(NUDGE_MAX + 1e-9);
  });

  it('步长非法（0 / 负数 / max < step）直接返回 0，不当机', () => {
    const blocked = doorway(16, 16);
    expect(fitNarrowPass(blocked, 20, 11, 0, -1.4, 0, 2.4)).toBe(0);
    expect(fitNarrowPass(blocked, 20, 11, 0, -1.4, -1, 2.4)).toBe(0);
    expect(fitNarrowPass(blocked, 20, 11, 0, -1.4, 1, 0.5)).toBe(0);
  });
});
