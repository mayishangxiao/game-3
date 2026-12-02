/**
 * 虎门销烟池的常驻轻烟（v3.28）。
 *
 * 投箱时的 `LevelScene.poolPuff()` 是一次性白沫，玩家不搬箱子时池子就是一潭死水。
 * 这里补一层缓慢上升的淡烟，让「石灰 + 盐水化烟土」这件事在画面上一直成立。
 *
 * 全部是短命的 3—5px 矩形，深度落在 fx；返回 stop() 给场景在 SHUTDOWN 时收干净，
 * 避免退出关卡后还有定时器往已销毁的场景里塞物件。
 */

import Phaser from 'phaser';
import { DEPTH, HUMEN_POOL, PALETTE } from '../core/constants';

const MAX_PUFFS = 14;
const DELAY_MS = 520;

export function startOpiumSmoke(scene: Phaser.Scene, x: number, y: number): () => void {
  const alive = new Set<Phaser.GameObjects.Rectangle>();
  const timer = scene.time.addEvent({
    delay: DELAY_MS,
    loop: true,
    callback: () => {
      if (alive.size >= MAX_PUFFS) return;
      for (let i = 0; i < 2; i++) {
        const size = 3 + Math.floor(Math.random() * 3);
        const puff = scene.add
          .rectangle(
            x + (Math.random() - 0.5) * HUMEN_POOL.w * 0.7,
            y + (Math.random() - 0.5) * HUMEN_POOL.h * 0.3,
            size,
            size,
            Math.random() > 0.5 ? PALETTE.greyLight : PALETTE.paper,
            0.42,
          )
          .setDepth(DEPTH.fx);
        alive.add(puff);
        scene.tweens.add({
          targets: puff,
          y: puff.y - 26 - Math.random() * 16,
          x: puff.x + (Math.random() - 0.5) * 8,
          alpha: 0,
          duration: 1100 + Math.random() * 500,
          ease: 'Sine.easeOut',
          onComplete: () => {
            alive.delete(puff);
            puff.destroy();
          },
        });
      }
    },
  });

  return () => {
    timer.remove();
    for (const puff of alive) puff.destroy();
    alive.clear();
  };
}
