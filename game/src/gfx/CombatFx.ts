/**
 * 战斗「看得见的重量」：命中火花、死亡碎片、强者气场。
 *
 * 为什么不用 Phaser 的粒子系统：这套游戏是 24 色像素风，粒子发射器的随机尺寸/旋转/
 * alpha 会把画面糊成一片半透明噪点（甲方上一轮刚报过「海面全是黑点」）。这里全部是
 * **整数像素的小方块 + 位移 tween**，数量按档位封顶（最多 10 个），一眼是「像素火花」
 * 而不是「烟雾」。真正的重量感交给 `core/combatPresence.ts` 的顿帧与击退，火花只是
 * 让「打到了」这件事在画面上有个落点。
 */

import Phaser from 'phaser';
import { DEPTH, PALETTE, PLAYER_SHOT_FX } from '../core/constants';
import type { PresenceDef } from '../core/combatPresence';

/** 所有火花/碎片的深度：在实体之上、前景暗角之下 */
const FX_DEPTH = DEPTH.fx;

/**
 * 我方弹体：一条亮芯 + 亮边弹身 + 柔光外框 + 一小截尾迹，四层都放在同一个
 * Container 里，场景每帧只挪容器（不额外开 tween），所以放大的只是绘制成本，
 * 不是逻辑成本。对齐飞行方向后，11×5 的弹身在 480×270 的画布上是一眼可辨的
 * 「一发弹」，而不是原来 6×3 的细小色点。
 *
 * 不用 Phaser 粒子系统：所有层都是整数像素矩形，仍守像素画风。
 *
 * v3.32 两档形态（`core/playerShot.ts → ShotTuning.shape` 是唯一真值）：
 * - `bullet`：洋务升级后，甲方截图那种大弹体（亮芯 + 亮边 + 柔光 + 尾迹）；
 * - `dot`：洋务运动前，**圆形小点**——不用矩形缩放冒充，走独立的画圆分支。
 * 两档都放在同一个 Container 里，场景每帧只挪容器，绘制成本不影响逻辑成本。
 */
export function makePlayerShot(
  scene: Phaser.Scene,
  x: number,
  y: number,
  angle: number,
  color: number,
  wave = false,
  /**
   * 弹体尺寸倍率（v3.25）：`core/playerShot.ts` 的基础档传 0.6，洋务升级档传 1。
   * 只缩四层矩形的尺寸，不改颜色 / 层数 / 深度——「小一号的同一颗弹」，
   * 不是另一套特效。缺省 1，老的调用点与探针行为不变。
   */
  sizeScale = 1,
  /** 弹体形态（v3.32）：`dot` = 圆形小点（洋务前），`bullet` = 大弹体（洋务后）。缺省 bullet 兼容老调用 */
  shape: 'dot' | 'bullet' = 'bullet',
): Phaser.GameObjects.Container {
  const fx = PLAYER_SHOT_FX;
  const s = Math.max(0.4, Math.min(1.5, Number.isFinite(sizeScale) ? sizeScale : 1));
  const px = (v: number, min = 1) => Math.max(min, Math.round(v * s));
  const c = scene.add.container(x, y).setDepth(DEPTH.projectile).setRotation(angle);
  if (shape === 'dot') {
    // 洋务前：圆形小点。用整数像素画圆，1px 亮芯 + 2px 圆边，飞行方向对齐后仍是圆点。
    const r = 3;
    const glowDot = scene.add.circle(0, 0, r + 1, color, 0.32);
    const bodyDot = scene.add.circle(0, 0, r, color, 1).setStrokeStyle(1, PALETTE.paper, 0.95);
    const coreDot = scene.add.circle(0, 0, 1, PALETTE.paper, 1);
    c.add([glowDot, bodyDot, coreDot]);
    return c;
  }
  const w = px(wave ? fx.waveW : fx.bodyW, 4);
  const h = px(wave ? fx.waveH : fx.bodyH, 2);
  const trail = scene.add.rectangle(-w * 0.72, 0, px(fx.trailW), px(fx.trailH), PALETTE.paper, 0.34);
  const glow = scene.add.rectangle(0, 0, px(fx.glowW), px(fx.glowH), color, 0.28);
  const body = scene.add.rectangle(0, 0, w, h, color, 1).setStrokeStyle(2, PALETTE.paper, 0.95);
  const core = scene.add.rectangle(0, 0, Math.max(2, w - px(6, 2)), Math.max(1, h - px(3, 1)), PALETTE.paper, 0.95);
  c.add([trail, glow, body, core]);
  return c;
}

/**
 * 出手闪光：一枚朝飞行方向的三角焰，0.15 秒放大淡出。
 * 只在真正出手时放一次（齐射三行也只闪一次），避免连射糊成白屏。
 */
export function spawnMuzzleFlash(
  scene: Phaser.Scene,
  x: number,
  y: number,
  angle: number,
  color: number,
): void {
  const fx = PLAYER_SHOT_FX;
  const g = scene.add.graphics().setDepth(DEPTH.projectile + 1);
  g.setPosition(x, y).setRotation(angle);
  g.fillStyle(color, 0.8);
  g.fillTriangle(0, -5, fx.muzzleReach, 0, 0, 5);
  g.fillStyle(PALETTE.paper, 1);
  g.fillTriangle(0, -2, fx.muzzleReach * 0.62, 0, 0, 2);
  g.fillRect(-2, -2, 4, 4);
  g.setScale(0.65);
  scene.tweens.add({
    targets: g,
    scaleX: 1.25,
    scaleY: 1.25,
    alpha: 0,
    duration: fx.muzzleMs,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
}

/**
 * 命中扩散：白亮中心 + 一圈从内往外张开的细环。
 * 与火花叠加使用：火花给「碎」，扩散环给「撞上了」，两者都自动销毁。
 */
export function spawnImpactBurst(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
): void {
  const fx = PLAYER_SHOT_FX;
  const g = scene.add.graphics().setDepth(FX_DEPTH);
  g.setPosition(x, y);
  g.fillStyle(PALETTE.paper, 0.95);
  g.fillRect(-3, -3, 6, 6);
  g.lineStyle(2, color, 0.9);
  g.strokeCircle(0, 0, 5);
  g.lineStyle(1, PALETTE.paper, 0.8);
  g.strokeCircle(0, 0, 3);
  g.setScale(0.45);
  scene.tweens.add({
    targets: g,
    scaleX: fx.ringRadius / 5,
    scaleY: fx.ringRadius / 5,
    alpha: 0,
    duration: fx.ringMs,
    ease: 'Quad.easeOut',
    onComplete: () => g.destroy(),
  });
}

/**
 * 命中火花：从命中点朝四周甩出 n 个整数像素小方块，边飞边淡出。
 * v3.17 甲方反馈「粒子像细小颗粒」：基数由 2px 提到 3px，杂鱼档也至少 3px，
 * 硬目标按 scale 放大；仍是整数像素方块、数量封顶，不引入粒子噪点。
 *
 * @param scale 尺寸倍率（0.6 = 杂鱼的一小闪，1.5 = 砍在军舰装甲上）
 * @param ms    存续时间，与 `PresenceDef.sparkMs` 同源
 */
export function spawnHitSpark(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  n: number,
  scale: number,
  ms: number,
): void {
  const count = Math.max(0, Math.min(12, Math.round(n)));
  if (count === 0) return;
  const size = Math.max(2, Math.round(3 * scale));
  const reach = 8 + 10 * scale;
  for (let i = 0; i < count; i++) {
    // 均匀分布在圆周上，再叠一点固定抖动：不用随机数，避免同一帧连击时火花完全重合
    const ang = (Math.PI * 2 * i) / count + (i % 3) * 0.21;
    const dist = reach * (0.65 + ((i * 7) % 5) * 0.09);
    const px = x + Math.cos(ang) * 3;
    const py = y + Math.sin(ang) * 3;
    const dot = scene.add
      .rectangle(px, py, size, size, i % 4 === 0 ? PALETTE.paper : color)
      .setDepth(FX_DEPTH);
    scene.tweens.add({
      targets: dot,
      x: px + Math.cos(ang) * dist,
      y: py + Math.sin(ang) * dist,
      alpha: 0,
      duration: ms,
      ease: 'Quad.easeOut',
      onComplete: () => dot.destroy(),
    });
  }
}

/**
 * 死亡碎片：强者倒下时炸出几块甲片/木屑，弱者没有（`debris = 0`）。
 * 与火花同一套实现，但带一点「往下掉」的位移，读起来像被打碎而不是被打退。
 */
export function spawnDebris(
  scene: Phaser.Scene,
  x: number,
  y: number,
  n: number,
  color: number,
): void {
  const count = Math.max(0, Math.min(10, Math.round(n)));
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + 0.4;
    const w = 2 + (i % 2);
    const h = 2 + ((i + 1) % 2);
    const px = x + Math.cos(ang) * 4;
    const py = y + Math.sin(ang) * 3;
    const bit = scene.add.rectangle(px, py, w, h, color).setDepth(FX_DEPTH);
    scene.tweens.add({
      targets: bit,
      x: px + Math.cos(ang) * (10 + (i % 3) * 4),
      // 轻微下坠：末位移比初位移低 6～10px，视觉上「掉在地上」
      y: py + Math.sin(ang) * 8 + 6 + (i % 3) * 2,
      alpha: 0,
      angle: (i % 2 === 0 ? 1 : -1) * 90,
      duration: 380 + (i % 3) * 60,
      ease: 'Quad.easeOut',
      onComplete: () => bit.destroy(),
    });
  }
}

/**
 * 强者的气场：脚下一圈细描边光环 + 一层极淡内芯，缓慢呼吸。
 *
 * 只给 `auraR > 0` 的档位（精英 16px / Boss 30px）。**不用大块实心圆**——
 * 实心圆被船体/身体挡住上半边后，剩下的大半圆读起来是「一块色块」甚至「水下阴影」
 * （v2.7 实拍确认过两次）。改成 1px 描边环后，露出来的那半圈像一道光，且不糊轮廓。
 *
 * 返回 Container 由调用方持有并每帧跟随。
 */
export function makePresenceAura(
  scene: Phaser.Scene,
  x: number,
  y: number,
  def: PresenceDef,
): Phaser.GameObjects.Container | null {
  if (def.auraR <= 0) return null;
  const c = scene.add.container(x, y + 8).setDepth(DEPTH.shadow - 1);
  const add = (r: number, alpha: number, stroke: boolean): void => {
    const arc = scene.add.circle(0, 0, r, def.auraColor, stroke ? 0 : alpha);
    // 2px 描边：1px 在木甲板/砖地上几乎读不出来（实拍确认过）。
    if (stroke) arc.setStrokeStyle(2, def.auraColor, alpha);
    // 加色混合：低透明度叠在深蓝海面/暗色地砖上才像「透出来的光」，
    // 普通混合会混成脏紫灰。
    arc.setBlendMode(Phaser.BlendModes.ADD);
    if (!stroke) arc.setAlpha(alpha);
    c.add(arc);
  };
  // 外圈描边最亮，内芯只留一点点，避免整块发亮
  add(def.auraR, Math.min(0.7, def.auraAlpha * 3.2), true);
  add(def.auraR * 0.62, def.auraAlpha * 1.1, false);
  scene.tweens.add({
    targets: c,
    alpha: { from: 0.72, to: 1 },
    scaleX: { from: 1, to: 1.06 },
    scaleY: { from: 1, to: 1.06 },
    duration: 1100,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });
  return c;
}
