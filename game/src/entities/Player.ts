/**
 * 玩家实体 —— 移动、闪避、武器冷却、生命与受击。
 * 数值全部来自 core/balance.ts（设计书 6.1.3 / 6.2 / 6.4），此处只做状态与位移。
 */

import Phaser from 'phaser';
import { CharacterRig } from '../gfx/CharacterRig';
import type { MapRenderer } from '../gfx/MapRenderer';
import { PALETTE, TILE } from '../core/constants';
import { weaponIntervalMs } from '../core/balance';
import { fitNarrowPass } from '../core/narrowPass';
import { cooldownAfterSwap } from '../core/weaponSwap';
import type { WeaponDef } from '../core/types';

export interface PlayerConfig {
  bodyColor: number;
  weaponColor: number | null;
  scale?: number;
  /**
   * 兵种贴图（`UNIT_ART` 的键）。缺省 `qing_officer`。
   * 太平天国三幕传 `taiping_soldier`，玩家才是一身红巾号衣的太平军。
   */
  unit?: string;
}

/**
 * 碰撞盒：脚下的 12×10 区域（设计书上以"脚"判定，头顶可穿过门框）。
 *
 * v3.5 由 14 收窄到 12：图集里没有"宽门"瓦片（`id 15 = 村舍门洞` 每格只画一扇独立小门），
 * 1 格门洞加宽成 2 格会变成"两个 13px 窄门夹一根门柱"，视觉上更像走不通。所以门洞保持 1 格，
 * 把脚盒收到 12px（格宽 16）——容差从 2px 变成 4px，玩家"对着门推"就能进。
 * 再配合 `fitNarrowPass()` 的 2.4px 吸附，实际可覆盖 ±4.4px 的偏差。
 */
const FOOT_W = 12;
const FOOT_H = 10;
const FOOT_Y = 11;

/** 「技」按钮的重击冷却与倍率：比普攻慢一倍，单次伤害接近两倍 */
export const SKILL_COOLDOWN_MS = 1500;
export const SKILL_DAMAGE_MULT = 1.9;

export class Player {
  readonly rig: CharacterRig;
  readonly scene: Phaser.Scene;

  maxHp: number;
  hp: number;
  atk: number;
  def: number;
  crit: number;
  critDmg: number;
  speed: number;

  weapon: WeaponDef;
  private attackCd = 0;
  private skillCd = 0;
  private dodgeCd = 0;
  private invincibleMs = 0;
  private attackAnimMs = 0;
  /** 弹反窗口剩余（ms）与冷却（ms）—— v4.0 */
  private parryMs = 0;
  private parryCd = 0;
  moving = false;
  /**
   * 这一帧是不是「正顶着水推」（v3.22）。
   *
   * 由 `moveWithCollision()` 每帧写，只有关卡的水边提示读它——用来把
   * 「一头撞进护城河」和「沿着岸边走」区分开，后者不该弹提示。
   */
  waterBump = false;
  alive = true;
  /** 由关卡注入的额外阻挡判定（海面等），返回 true 表示该点不可站立 */
  private blocker: ((x: number, y: number) => boolean) | null = null;

  setBlocker(fn: ((x: number, y: number) => boolean) | null): void {
    this.blocker = fn;
  }

  /**
   * 攻速倍率钩子（波次强化的「火线」用）。
   * 关卡在 `create()` 里注入，返回 1 表示不加成。
   * 做成钩子而不是给 `WeaponDef` 加字段：武器定义来自 `config.json`，
   * 往里塞运行时状态会让「数据驱动」这条线变脏。
   */
  private hasteHook: (() => number) | null = null;

  setHasteHook(fn: (() => number) | null): void {
    this.hasteHook = fn;
  }

  /** 实际冷却间隔：基础间隔 ÷ 攻速倍率 */
  private attackIntervalMs(): number {
    const h = this.hasteHook ? this.hasteHook() : 1;
    return weaponIntervalMs(this.weapon.attacks_per_sec) / (h > 0 ? h : 1);
  }

  constructor(scene: Phaser.Scene, x: number, y: number, cfg: PlayerConfig, weapon: WeaponDef) {
    this.scene = scene;
    this.weapon = weapon;
    this.rig = new CharacterRig(scene, x, y, {
      bodyColor: cfg.bodyColor,
      skinColor: PALETTE.cream,
      legColor: PALETTE.plumDark,
      weaponColor: cfg.weaponColor,
      scale: cfg.scale ?? 1,
      // 主角的兵种贴图由幕数据指定（缺省清军绿营兵，贴图 24×32 四朝向）；
      // 贴图缺失时自动退回矩形小人
      unit: cfg.unit ?? 'qing_officer',
    });
    this.maxHp = 100;
    this.hp = 100;
    this.atk = 10;
    this.def = 4;
    this.crit = 5;
    this.critDmg = 150;
    this.speed = 72;
  }

  get x(): number {
    return this.rig.x;
  }
  get y(): number {
    return this.rig.y;
  }

  setStats(s: { hp: number; atk: number; def: number; crit: number; critDmg: number; spd: number }): void {
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.maxHp = s.hp;
    this.hp = Math.max(1, Math.round(s.hp * ratio));
    this.atk = s.atk;
    this.def = s.def;
    this.crit = s.crit;
    this.critDmg = s.critDmg;
    this.speed = s.spd;
  }

  /**
   * 战斗内换装专用：只换武器定义与手中颜色，**保留攻击冷却 / 血量 / 位置 / 存活**。
   * `setWeapon()` 是进关卡与解锁武器用的，那两处把冷却归零是对的；换装若也归零，
   * 来回切两件装备就能把攻击间隔刷没，战斗流程就不一致了。
   */
  swapWeapon(w: WeaponDef, weaponColor: number | null): void {
    this.weapon = w;
    // 冷却不清零（否则来回切两件就能连砍），但要夹到**新武器自己的间隔**：
    // 从 2 秒一发的火枪切成 0.45 秒一发的腰刀，原来会把剩下的 1.7 秒原样带过去，
    // 玩家连按攻击毫无反应，读起来就是「换武器把按键弄坏了」（见 `cooldownAfterSwap`）。
    this.attackCd = cooldownAfterSwap(this.attackCd, this.attackIntervalMs());
    // 占位美术阶段：换武器只改变手中条状物的颜色
    const rig = this.rig as unknown as { weapon?: Phaser.GameObjects.Rectangle };
    if (rig.weapon && weaponColor !== null) rig.weapon.setFillStyle(weaponColor);
  }

  setWeapon(w: WeaponDef, weaponColor: number | null): void {
    this.swapWeapon(w, weaponColor);
    this.attackCd = 0;
  }

  /**
   * 战斗内换装后的属性同步：只吃装备带来的数值变化。
   *
   * 不能用 `resetForNode()` —— 它会满血、复活、清冷却并给 600ms 无敌，那属于
   * 节点开始 / 战败重试；用在这里会让「换把弓」变成白回一口血并短暂无敌。
   * 也刻意不按血量百分比缩放（`setStats` 的做法）：切换不该凭空扣血或回血，
   * 只在新上限更小的情况下把当前血量夹住。
   */
  applyEquipmentStats(s: { hp: number; atk: number; def: number; crit: number; critDmg: number; spd: number }): void {
    this.maxHp = Math.max(1, s.hp);
    this.hp = Math.min(this.hp, this.maxHp);
    this.atk = s.atk;
    this.def = s.def;
    this.crit = s.crit;
    this.critDmg = s.critDmg;
    this.speed = s.spd;
  }

  get isInvincible(): boolean {
    return this.invincibleMs > 0;
  }

  /** 是否正处在弹反窗口内 */
  get isParrying(): boolean {
    return this.parryMs > 0;
  }

  /** 弹反冷却剩余（ms），HUD / 探针用 */
  get parryCooldownLeft(): number {
    return this.parryCd;
  }

  /**
   * 起手一次弹反（v4.0）。
   *
   * 窗口很短（默认 280ms）：够挡「看到刀光再按」，但按早了会空。
   * 冷却 900ms —— 比闪避的 1200ms 短，鼓励用它接招而不是无脑滚。
   */
  tryParry(windowMs = 280, cooldownMs = 900): boolean {
    if (!this.alive || this.parryCd > 0) return false;
    this.parryMs = windowMs;
    this.parryCd = cooldownMs;
    // 身前一道白弧：玩家看得见自己「举了盾」
    const f = this.facingVector();
    const arc = this.scene.add
      .arc(this.rig.x + f.x * 12, this.rig.y - 10 + f.y * 12, 13, -70, 70, false)
      .setStrokeStyle(3, PALETTE.paper, 0.95)
      .setDepth(this.rig.depth + 1)
      .setAngle((Math.atan2(f.y, f.x) * 180) / Math.PI);
    this.scene.tweens.add({
      targets: arc,
      alpha: 0,
      scale: 1.35,
      duration: windowMs,
      onComplete: () => arc.destroy(),
    });
    return true;
  }

  /** 弹反成功：给一次短暂无敌，免得同一帧被第二发补刀 */
  rewardParry(): void {
    this.parryMs = 0;
    this.invincibleMs = Math.max(this.invincibleMs, 260);
    // 反打窗口：重置闪避冷却，让「挡住 → 立刻反打」连得起来
    this.dodgeCd = 0;
  }

  canAttack(): boolean {
    return this.alive && this.attackCd <= 0;
  }

  /** 触发一次攻击（返回 true 表示本次生效，交由场景做命中判定） */
  tryAttack(): boolean {
    if (!this.canAttack()) return false;
    this.attackCd = this.attackIntervalMs();
    this.attackAnimMs = 160;
    this.rig.playAttack();
    return true;
  }

  /** 重击（「技」按钮）：独立冷却，命中倍率由场景传入 SKILL_DAMAGE_MULT */
  trySkill(): boolean {
    if (!this.alive || this.skillCd > 0) return false;
    this.skillCd = SKILL_COOLDOWN_MS;
    this.attackCd = this.attackIntervalMs();
    this.attackAnimMs = 260;
    this.rig.playAttack();
    return true;
  }

  /** 重击是否可用（UI 用它给按钮上/下灰） */
  get skillReady(): boolean {
    return this.alive && this.skillCd <= 0;
  }

  /**
   * 闪避（「闪」按钮）。
   *
   * 老师反馈「闪现距离太大、会卡进空气墙」的根因是：原实现用补间把 rig 直接推到
   * `x + distance`，**完全不做碰撞检查**，于是能穿过碰撞格，落地时被 `footBlocked`
   * 判定成「脚在墙里」，之后任何方向都动不了。
   *
   * 现在改成：沿方向按 4px 一小步推进，撞到实体格就停在墙前（贴墙也能闪），
   * 并把距离参数从数据里调小（config.json → dodge.distance_px = 64）。
   * 一格都走不动时直接返回 false 且不进冷却 —— 对着墙按闪不应该被罚。
   */
  tryDodge(dirX: number, dirY: number, distance: number, cooldownMs: number, invincibleMs: number, map?: MapRenderer): boolean {
    if (!this.alive || this.dodgeCd > 0) return false;
    const len = Math.hypot(dirX, dirY) || 1;
    const nx = dirX / len;
    const ny = dirY / len;
    const STEP = 4;
    let travelled = 0;
    const startX = this.rig.x;
    const startY = this.rig.y;
    while (travelled < distance) {
      const step = Math.min(STEP, distance - travelled);
      const tx = this.rig.x + nx * step;
      const ty = this.rig.y + ny * step;
      if (map && this.footBlocked(tx, ty, map)) break;
      this.rig.x = tx;
      this.rig.y = ty;
      travelled += step;
    }
    if (map) {
      const halfW = TILE / 2;
      this.rig.x = Phaser.Math.Clamp(this.rig.x, halfW, map.pixelWidth - halfW);
      this.rig.y = Phaser.Math.Clamp(this.rig.y, TILE, map.pixelHeight - TILE / 2);
    }
    if (travelled < STEP) {
      // 贴墙：位置回退（避免半格抖动），不消耗冷却
      this.rig.x = startX;
      this.rig.y = startY;
      return false;
    }
    this.dodgeCd = cooldownMs;
    this.invincibleMs = invincibleMs;
    // 残影：沿路径撒 3 个，比原来的单点更读得出「闪了一下」
    for (let i = 1; i <= 3; i++) {
      const t = (travelled * i) / 4;
      const ghost = this.scene.add
        .rectangle(startX + nx * t, startY + ny * t, 14, 26, PALETTE.greyPlum, 0.3)
        .setDepth(this.rig.depth - 1);
      this.scene.tweens.add({
        targets: ghost,
        alpha: 0,
        duration: 200 + i * 40,
        onComplete: () => ghost.destroy(),
      });
    }
    return true;
  }

  takeDamage(raw: number): number {
    if (!this.alive) return 0;
    if (this.invincibleMs > 0) return 0;
    const dmg = Math.max(1, Math.round(raw - this.def * 0.5));
    this.hp = Math.max(0, this.hp - dmg);
    this.rig.hitFlash(80);
    this.invincibleMs = 420; // 受击后短暂无敌，避免连击秒杀
    if (this.hp <= 0) {
      this.alive = false;
      this.rig.playDeath();
    }
    return dmg;
  }

  heal(v: number): void {
    this.hp = Math.min(this.maxHp, this.hp + v);
  }

  /**
   * 节点开始 / 战败重试时把玩家完整复位。
   *
   * 场景里原来只写 `alive=true; hp=stats.hp; rig.setAlpha(1)...`，
   * 死亡时 `CharacterRig.playDeath()` 置的 `dead` 一直留着，重开后角色仍是
   * 白色且不动（见 `CharacterRig.revive` 的注释）。血量、冷却、无敌帧也一并归位。
   */
  resetForNode(stats: { hp: number; atk: number; def: number; crit: number; critDmg: number; spd: number }): void {
    this.setStats(stats);
    this.hp = this.maxHp;
    this.alive = true;
    this.attackCd = 0;
    this.skillCd = 0;
    this.dodgeCd = 0;
    this.attackAnimMs = 0;
    this.moving = false;
    // 重开后半秒无敌：同一波敌人还围在身边，站起来立刻被秒的话「再试一次」形同虚设
    this.invincibleMs = 600;
    this.rig.revive();
  }

  /**
   * 无视受击无敌的直接扣血（虎门重炮炸膛用）。
   * 走 takeDamage 会被 420 ms 的无敌帧吞掉，表现就是「炸膛没扣血」。
   */
  takeRaw(raw: number): number {
    if (!this.alive) return 0;
    const dmg = Math.max(1, Math.round(raw));
    this.hp = Math.max(0, this.hp - dmg);
    this.rig.hitFlash(90);
    this.invincibleMs = Math.max(this.invincibleMs, 300);
    if (this.hp <= 0) {
      this.alive = false;
      this.rig.playDeath();
    }
    return dmg;
  }

  facingVector(): { x: number; y: number } {
    switch (this.rig.currentFacing) {
      case 'left':
        return { x: -1, y: 0 };
      case 'right':
        return { x: 1, y: 0 };
      case 'up':
        return { x: 0, y: -1 };
      default:
        return { x: 0, y: 1 };
    }
  }

  private faceFromVector(vx: number, vy: number): void {
    if (Math.abs(vx) > Math.abs(vy)) {
      this.rig.setFacing(vx < 0 ? 'left' : 'right');
    } else if (vy !== 0) {
      this.rig.setFacing(vy < 0 ? 'up' : 'down');
    }
  }

  /**
   * 朝向某个方向（自动瞄准用）。
   * 玩家反馈「打怪时攻击朝着走的方向挥」——所以攻击的瞬间要能把朝向掰到敌人那边；
   * 只有四方向朝向，命中判定仍用精确角度（见 LevelScene.playerAttack）。
   */
  faceTowards(dx: number, dy: number): void {
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    this.faceFromVector(dx, dy);
  }

  update(dtMs: number, moveX: number, moveY: number, map: MapRenderer): void {
    if (this.attackCd > 0) this.attackCd -= dtMs;
    if (this.skillCd > 0) this.skillCd -= dtMs;
    if (this.dodgeCd > 0) this.dodgeCd -= dtMs;
    if (this.invincibleMs > 0) this.invincibleMs -= dtMs;
    if (this.attackAnimMs > 0) this.attackAnimMs -= dtMs;
    if (this.parryMs > 0) this.parryMs -= dtMs;
    if (this.parryCd > 0) this.parryCd -= dtMs;

    const mag = Math.hypot(moveX, moveY);
    this.moving = mag > 0.05;
    if (this.moving && this.alive) {
      this.faceFromVector(moveX, moveY);
      const step = (this.speed * dtMs) / 1000;
      const dx = (moveX / (mag || 1)) * step;
      const dy = (moveY / (mag || 1)) * step;
      this.moveWithCollision(dx, dy, map);
    } else {
      // 松手就清：水边提示只该在「正顶着水推」时出现，站着不动不该反复弹
      this.waterBump = false;
    }

    // 无敌闪烁
    this.rig.setAlpha(this.invincibleMs > 0 ? (Math.floor(this.invincibleMs / 80) % 2 === 0 ? 0.45 : 1) : 1);
    this.rig.tick(dtMs, this.moving);
    this.rig.setDepth(20 + this.rig.y * 0.01);
  }

  /** 轴分离移动，撞墙时沿墙滑动 */
  private moveWithCollision(dx: number, dy: number, map: MapRenderer): void {
    const xClear = dx !== 0 && !this.footBlocked(this.rig.x + dx, this.rig.y, map);
    if (xClear) this.rig.x += dx;
    const yClear = dy !== 0 && !this.footBlocked(this.rig.x, this.rig.y + dy, map);
    if (yClear) this.rig.y += dy;

    // 水边提示的信号：想走的这条轴顶住了，且顶住的原因是水（v3.22）。
    // 判定放这里而不是 LevelScene，是因为只有这里知道「正往哪个方向推」——
    // 场景层只知道「站着」，分不出「贴着岸走」和「一头撞进河里」。
    let bumpWater = false;
    if (dx !== 0 && !xClear) bumpWater = map.isSeaAtWorld(this.rig.x + dx, this.rig.y + FOOT_Y);
    if (dy !== 0 && !yClear) bumpWater = bumpWater || map.isSeaAtWorld(this.rig.x, this.rig.y + dy + FOOT_Y);
    this.waterBump = bumpWater;

    // 窄口对位：想走的那条轴顶住了，试着把另一条轴横移几像素，看是不是刚好能过。
    // 只处理「差一点点就对上」的情况，撞整面长墙时 fitNarrowPass 返回 0，不会把玩家拉走。
    if (dx !== 0 && !xClear) {
      const nudge = fitNarrowPass((px, py) => this.footBlocked(px, py, map), this.rig.x, this.rig.y, dx, 0);
      if (nudge !== 0) this.rig.y += nudge;
    } else if (dy !== 0 && !yClear) {
      const nudge = fitNarrowPass((px, py) => this.footBlocked(px, py, map), this.rig.x, this.rig.y, 0, dy);
      if (nudge !== 0) this.rig.x += nudge;
    }

    // 边界内收
    const halfW = TILE / 2;
    this.rig.x = Phaser.Math.Clamp(this.rig.x, halfW, map.pixelWidth - halfW);
    this.rig.y = Phaser.Math.Clamp(this.rig.y, TILE, map.pixelHeight - TILE / 2);
  }

  private footBlocked(cx: number, cy: number, map: MapRenderer): boolean {
    // 额外禁区（例：军舰碾出来的海面）——玩家不能下海，敌人不受限制
    if (this.blocker && this.blocker(cx, cy)) return true;
    const left = cx - FOOT_W / 2;
    const right = cx + FOOT_W / 2;
    const top = cy + FOOT_Y - FOOT_H / 2;
    const bottom = cy + FOOT_Y + FOOT_H / 2;
    const pts: [number, number][] = [
      [left, top],
      [right, top],
      [left, bottom],
      [right, bottom],
    ];
    return pts.some(([px, py]) => map.isSolidAtWorld(px, py));
  }
}