/**
 * 暂停期间改视口的回归：相机 zoom 必须连暂停场景一起同步。
 *
 * v3.34 实拍：点暂停后手机地址栏伸缩 → RENDER_SCALE 从 4 变 3；boot.ts 只给
 * `getScenes(true)`（active）补 zoom，暂停的 LevelScene 被漏掉。恢复后瓦片按 3 倍画、
 * 相机按 4 倍看，地图缩到 3/4 宽、右侧露黑条。这个测试锁住那一步遍历。
 */
import { describe, expect, it } from 'vitest';
import { renderScenes, syncSceneCameraZoom, type SyncCamera, type SyncScene } from '../src/core/renderScaleSync';

function fakeCam(zoom: number, originX = 0, originY = 0): SyncCamera & { zoomCalls: number[] } {
  return {
    zoom,
    originX,
    originY,
    zoomCalls: [],
    setOrigin(x: number, y: number) {
      this.originX = x;
      this.originY = y;
    },
    setZoom(v: number) {
      this.zoomCalls.push(v);
      this.zoom = v;
    },
  };
}

describe('renderScenes', () => {
  it('暂停中的场景不能被 active 过滤掉', () => {
    const paused = { cameras: { main: fakeCam(4) } };
    const active = { cameras: { main: fakeCam(4) } };
    const notStarted: SyncScene = {};
    const scenes = renderScenes([paused, active, notStarted]);
    expect(scenes).toContain(paused);
    expect(scenes).toContain(active);
    expect(scenes).not.toContain(notStarted);
  });
});

describe('syncSceneCameraZoom', () => {
  it('给暂停场景也补上新倍率，且原点归零', () => {
    const pausedCam = fakeCam(4, 1, 1);
    const activeCam = fakeCam(4);
    const paused = { cameras: { main: pausedCam } };
    const active = { cameras: { main: activeCam } };

    expect(syncSceneCameraZoom([paused, active, {}], 3)).toBe(2);
    expect(pausedCam.zoom).toBe(3);
    expect(activeCam.zoom).toBe(3);
    expect(pausedCam.originX).toBe(0);
    expect(pausedCam.originY).toBe(0);
  });

  it('已经同步过的相机不再重复 setZoom', () => {
    const cam = fakeCam(3);
    const scene = { cameras: { main: cam } };
    expect(syncSceneCameraZoom([scene], 3)).toBe(0);
    expect(cam.zoomCalls).toEqual([]);
  });
});
