/**
 * 视口变化后把新的 RENDER_SCALE 同步到「所有已经启动过的场景」。
 *
 * 为什么单独抽一个纯模块：
 *   boot.ts 原来用 `game.scene.getScenes(true)` 找场景补相机 zoom / Text 栅格。
 *   `getScenes(true)` 只返回 `sys.isActive()` 的场景，**暂停中的场景不在里面**。
 *   玩家点了「暂停」之后如果浏览器地址栏伸缩 / 分屏 / 旋转让视口变了，
 *   RENDER_SCALE 会重算、后缓冲和瓦片都按新倍率画，唯独暂停中的 LevelScene
 *   相机还停在上一次 zoom。恢复后 1 个逻辑瓦片被旧 zoom 放大成新倍率尺寸，
 *   整张地图缩成 3/4 宽、右边露黑边（甲方 v3.34 实拍就是这一幕）。
 *
 * 所以这里只认「场景有没有相机或 DisplayList」，不看 active / paused：
 * 暂停场景照样要同步，没启动过的场景没有相机自然跳过。
 */

export interface SyncCamera {
  originX: number;
  originY: number;
  zoom: number;
  setOrigin(x: number, y: number): unknown;
  setZoom(value: number): unknown;
}

export interface SyncScene {
  cameras?: { main?: SyncCamera };
  children?: { list: readonly unknown[] };
}

/** 已经建好相机或有显示对象的场景（含暂停中的场景）。 */
export function renderScenes<T extends SyncScene>(scenes: readonly T[]): T[] {
  return scenes.filter((s) => !!s.cameras?.main || (s.children?.list?.length ?? 0) > 0);
}

/**
 * 把所有已启动场景的主相机对齐到新的超采样倍率。
 * 返回真正改过 zoom 的相机数（重复调用不再改动，便于幂等断言）。
 */
export function syncSceneCameraZoom<T extends SyncScene>(scenes: readonly T[], scale: number): number {
  let changed = 0;
  for (const scene of renderScenes(scenes)) {
    const cam = scene.cameras?.main;
    if (!cam) continue;
    // origin 与 zoom 是一体的：原点不归零时矩阵变成 screen = R*world - 480，画面被推出左上。
    if (cam.originX !== 0 || cam.originY !== 0) cam.setOrigin(0, 0);
    if (cam.zoom !== scale) {
      cam.setZoom(scale);
      changed++;
    }
  }
  return changed;
}
