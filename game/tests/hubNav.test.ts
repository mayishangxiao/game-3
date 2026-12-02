/**
 * 长廊选幕的几何（v2.9.7 手机端）。
 *
 * 手机上没有方向键：滑动换画面、松手吸附、点门选中，全走 `core/hubNav.ts`。
 * 这几个函数错了，表现是「滑到头了还继续滑」「松手跳错幕」「点门没反应」，
 * 在真机上很难复现，所以锁在这里。
 */

import { describe, expect, it } from 'vitest';
import {
  HUB_LAYOUT,
  camForX,
  doorAtPoint,
  dragCam,
  hubDoorXs,
  isSwipe,
  maxCamX,
  nearestDoorIndex,
} from '../src/core/hubNav';

const VIEW_W = 480;
/** 与 HubScene 共用同一个真值：左侧留白 240 + 门间距 140 */
const XS = hubDoorXs(5);

describe('HUB_LAYOUT', () => {
  it('最左侧留白正好半屏：第一幕在相机 0 位就居中', () => {
    expect(HUB_LAYOUT.leftPad).toBe(VIEW_W / 2);
    expect(XS[0]).toBe(VIEW_W / 2);
  });

  it('相邻门间距比 108px 标签宽出一截，不再挤在一起', () => {
    expect(HUB_LAYOUT.doorGap).toBeGreaterThanOrEqual(140);
    expect(XS[1] - XS[0]).toBe(HUB_LAYOUT.doorGap);
  });

  it('向左滑到底停在相机 0 位，吸附回第一幕且居中', () => {
    const maxCam = maxCamX(XS, VIEW_W);
    expect(dragCam(300, 400, maxCam)).toBe(0);
    expect(nearestDoorIndex(XS, 0, VIEW_W)).toBe(0);
    expect(camForX(XS[0], VIEW_W, maxCam)).toBe(0);
  });
});

describe('maxCamX', () => {
  it('没有门时不能滚动', () => {
    expect(maxCamX([], VIEW_W)).toBe(0);
  });

  it('把最后一幕推到正中就到底，不会露出右侧空白', () => {
    expect(maxCamX(XS, VIEW_W)).toBe(800 - 240);
  });

  it('门少到一屏放得下时不滚动', () => {
    expect(maxCamX([100, 200], VIEW_W)).toBe(0);
  });
});

describe('camForX', () => {
  it('第一幕正好落在相机起点（居中）', () => {
    expect(camForX(240, VIEW_W, 560)).toBe(0);
  });

  it('居中最后一幕时正好等于上限', () => {
    expect(camForX(800, VIEW_W, 560)).toBe(560);
  });

  it('中间幕按像素居中', () => {
    expect(camForX(520, VIEW_W, 560)).toBe(280);
  });
});

describe('dragCam', () => {
  it('手指往左滑（dx<0）= 看右边 = 相机右移', () => {
    expect(dragCam(0, -60, 560)).toBe(60);
  });

  it('手指往右滑相机左移，并在 0 处夹住', () => {
    expect(dragCam(100, 60, 560)).toBe(40);
    expect(dragCam(20, 200, 560)).toBe(0);
  });

  it('滑过头停在最大位移，不会越界', () => {
    expect(dragCam(300, -500, 560)).toBe(560);
  });

  it('不可滚动时怎么拖都回到 0', () => {
    expect(dragCam(0, -120, 0)).toBe(0);
  });
});

describe('nearestDoorIndex', () => {
  it('取画面正中最近的一幕', () => {
    expect(nearestDoorIndex(XS, 0, VIEW_W)).toBe(0); // 中心 240，第一幕
    expect(nearestDoorIndex(XS, 140, VIEW_W)).toBe(1); // 中心 380
  });

  it('滚到最右端时吸附最后一幕', () => {
    expect(nearestDoorIndex(XS, 560, VIEW_W)).toBe(4);
  });

  it('没有门时回 0，不抛异常', () => {
    expect(nearestDoorIndex([], 0, VIEW_W)).toBe(0);
  });
});

describe('doorAtPoint', () => {
  it('点在门上选中它', () => {
    expect(doorAtPoint(XS, 520)).toBe(2);
    expect(doorAtPoint(XS, 524)).toBe(2);
  });

  it('取容差内最近的那一幕', () => {
    expect(doorAtPoint(XS, 410)).toBe(1);
    expect(doorAtPoint(XS, 504)).toBe(2);
  });

  it('点空白处不选（避免整屏乱点都跳幕）', () => {
    expect(doorAtPoint(XS, 10)).toBe(-1);
    expect(doorAtPoint(XS, 900)).toBe(-1);
  });

  it('容差可以收紧', () => {
    expect(doorAtPoint(XS, 450, 30)).toBe(-1);
  });
});

describe('isSwipe', () => {
  it('手指轻点的抖动（2~4px）不算滑动', () => {
    expect(isSwipe(3, 1)).toBe(false);
    expect(isSwipe(-4, 2)).toBe(false);
  });

  it('横向 6px 以上算滑动', () => {
    expect(isSwipe(7, 1)).toBe(true);
    expect(isSwipe(-30, 4)).toBe(true);
  });

  it('纵向手势不算横滑（那是别的操作，不抢）', () => {
    expect(isSwipe(8, 40)).toBe(false);
  });
});
