/**
 * 「实力感」分层的回归锁。
 *
 * 甲方 2026-11-17：光用文字列五项对比不直观，要用角色状态、血条、命中特效、
 * 打击节奏与音效**演**出差距。分层数值收在 `src/core/combatPresence.ts`，
 * 这里锁三件最容易改坏的事：
 *
 *   1. **不许倒挂**：越强的档位，顿帧/震屏/护甲/碎片/闪白/击退抗性只能不降。
 *      调参时手一抖把精英调得比杂鱼还软，玩家立刻能感觉到「这游戏坏了」。
 *   2. **杂鱼不许顿帧**：mob 的 hitStop 必须是 0。连击杂鱼每下都停一拍 = 卡顿。
 *   3. **Boss 必须打不动**：knockResist = 1，且场景侧确实乘了 knockScale。
 *
 * 另外锁「不用粒子系统」——这套 24 色像素风经不起半透明噪点，上一轮刚清完
 * 海面黑点（甲方原话「看着很乱，全是黑点」）。火花只能是整数像素小方块。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BOSS_SHAKE_COALESCE_MS,
  PRESENCE_TIERS,
  hitStopFor,
  knockScale,
  nextBossShakeReadyAt,
  presenceOf,
  shouldBossShake,
} from '../src/core/combatPresence';
import { PLAYER_SHOT_FX } from '../src/core/constants';

const ROOT = process.cwd();
const src = (rel: string): string => readFileSync(join(ROOT, 'src', rel), 'utf8');

describe('实力感分档：五档齐全且逐档更重', () => {
  it('五个 tier 都有配置，字段在合法范围内', () => {
    for (const tier of PRESENCE_TIERS) {
      const p = presenceOf(tier);
      expect(p, `${tier} 缺少配置`).toBeTruthy();
      expect(p.barH, `${tier} 血条厚度应在 3—5px`).toBeGreaterThanOrEqual(3);
      expect(p.barH).toBeLessThanOrEqual(5);
      expect(p.armorLayers, `${tier} 护甲层数最多 2`).toBeGreaterThanOrEqual(0);
      expect(p.armorLayers).toBeLessThanOrEqual(2);
      expect(p.knockResist).toBeGreaterThanOrEqual(0);
      expect(p.knockResist).toBeLessThanOrEqual(1);
      expect(p.sparkN).toBeLessThanOrEqual(10);
    }
  });

  it('顿帧 / 震屏 / 护甲 / 碎片 / 闪白 / 火花尺寸随档位不降', () => {
    // `ranged` 与 `standard` 是同一级（远程版正规兵），不参与严格单调；
    // 真正要防倒挂的是这条主强度轴：杂鱼 → 正规兵 → 精英 → Boss。
    const axis = ['mob', 'standard', 'elite', 'boss'] as const;
    const rows = axis.map((t) => ({ t, p: presenceOf(t) }));
    const keys = [
      'hitStopMs',
      'shakeAmp',
      'armorLayers',
      'debris',
      'flashMs',
      'sparkScale',
      'deathMs',
      'knockResist',
    ] as const;
    for (let i = 1; i < rows.length; i++) {
      for (const k of keys) {
        expect(
          rows[i].p[k],
          `${rows[i].t}.${k} 比 ${rows[i - 1].t} 还小，档位倒挂了`,
        ).toBeGreaterThanOrEqual(rows[i - 1].p[k]);
      }
    }
  });

  it('远程兵不越级：比杂鱼有反馈，但既不顿得比精英久、也没有护甲', () => {
    const r = presenceOf('ranged');
    expect(r.hitStopMs).toBeGreaterThan(presenceOf('mob').hitStopMs);
    expect(r.hitStopMs).toBeLessThan(presenceOf('elite').hitStopMs);
    expect(r.armorLayers).toBe(0);
    expect(r.auraR).toBe(0);
  });

  it('杂鱼不顿帧、Boss 完全打不动', () => {
    // 杂鱼每下都顿 = 连击时卡顿；这条是手感底线，不是调参空间
    expect(presenceOf('mob').hitStopMs).toBe(0);
    expect(presenceOf('mob').auraR).toBe(0);
    expect(presenceOf('boss').knockResist).toBe(1);
    expect(knockScale('boss')).toBe(0);
    // 精英要明显「退得少」但还退得动，否则玩家会觉得没反馈
    expect(knockScale('elite')).toBeGreaterThan(0);
    expect(knockScale('elite')).toBeLessThan(knockScale('mob'));
  });

  it('音色档位：杂鱼轻、精英与 Boss 重', () => {
    expect(presenceOf('mob').weight).toBe('light');
    expect(presenceOf('elite').weight).toBe('heavy');
    expect(presenceOf('boss').weight).toBe('heavy');
  });

  it('未知 / 缺失 tier 一律回落杂鱼，绝不崩', () => {
    expect(presenceOf(undefined)).toBe(presenceOf('mob'));
    expect(presenceOf(null)).toBe(presenceOf('mob'));
    // 数据里拼错一个字母，宁可「不够帅」也不能没有反馈
    expect(presenceOf('bosss' as unknown as string)).toBe(presenceOf('mob'));
    expect(knockScale('nope' as unknown as string)).toBe(1);
    expect(hitStopFor('nope' as unknown as string)).toBe(0);
  });
});

describe('引擎接线：分档数值真的被用上', () => {
  it('Enemy 按档位画血条护甲层、抖动与气场', () => {
    const enemy = src('entities/Enemy.ts');
    expect(enemy).toContain('presenceOf(def.tier)');
    expect(enemy).toContain('hpArmor');
    expect(enemy).toContain('this.barShake = this.presence.knockResist < 1 ? 1 : 0');
    expect(enemy).toContain('makePresenceAura');
    // 死亡时长按档位走，别再写死 300
    expect(enemy).toContain('this.rig.playDeath(undefined, this.presence.deathMs)');
    expect(enemy).toContain('spawnDebris');
  });

  it('LevelScene 有顿帧闸门、按档位震屏、击退抗性', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('private hitStopMs = 0');
    expect(scene).toContain('if (this.hitStopMs > 0) {');
    expect(scene).toContain('this.hitStopMs = Math.max(this.hitStopMs, p.hitStopMs)');
    expect(scene).toContain('knockScale(e.def.tier)');
    expect(scene).toContain('spawnHitSpark');
    // 玩家被强敌击中要推退（复用敌人脚盒判据，别把人推进海里）
    expect(scene).toContain('foe.shove');
    expect(scene).toContain('this.player.rig.knockback');
  });

  it('音效按重量分档，敌人出手也有声音', () => {
    const audio = src('systems/AudioKit.ts');
    expect(audio).toContain("swing(weight: HitWeight = 'light')");
    expect(audio).toContain("hit(weight: HitWeight = 'light')");
    expect(audio).toContain("weight === 'heavy'");
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('audio.swing(presenceOf(from.def.tier).weight)');
    expect(scene).toContain('audio.hit(p.weight)');
  });

  it('特效层不使用粒子系统（像素风会被半透明噪点糊掉）', () => {
    const fx = src('gfx/CombatFx.ts');
    expect(fx).not.toMatch(/add\.particles|ParticleEmitter/);
    // 火花数量必须封顶
    expect(fx).toContain('Math.min(12');
  });
});

describe('尸体延时清理与相机基准（v2.8 巡检挖出的两个回归）', () => {
  it('死亡后的显示对象按档位延时销毁，不许写死 320ms 抢在倒地动画前面', () => {
    const scene = src('scenes/LevelScene.ts');
    // 唯一入口
    expect(scene).toContain('private scheduleCorpseCleanup(e: Enemy): void');
    expect(scene).toContain('presenceOf(e.def.tier).deathMs + 80');
    // 旧的写死时长必须彻底消失（它把精英 420 / Boss 900 全吃掉）
    expect(scene).not.toContain('delayedCall(320, () => {\n      e.destroy();');
    // 判空的同一帧也不能直接销毁尸体
    expect(scene).toMatch(/clearDeadEnemies\(\): void \{[\s\S]{0,260}scheduleCorpseCleanup/);
    // 换图/重开时必须连尸体一起清，否则上一张图的敌人挂在新地图上
    expect(scene).toMatch(/clearEnemies\(\): void \{[\s\S]{0,220}this\.dyingEnemies\.forEach/);
  });

  it('军舰沉没不许套人形 90° 倒地（船体会在 900ms 里竖起来）', () => {
    const rig = src('gfx/CharacterRig.ts');
    expect(rig).toMatch(/if \(this\.isShip\) \{[\s\S]{0,420}angle: this\.facing === 'left' \? -7 : 7/);
    expect(rig).toContain('y: this.y + 10');
  });

  it('相机推镜的基准是 RENDER_SCALE，不是 1（回 1 会缩成左上角 1/R²）', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('this.cameras.main.setZoom(RENDER_SCALE)');
    expect(scene).toContain('const baseZoom = RENDER_SCALE');
    expect(scene).toContain('cam.zoomTo(baseZoom * 1.06');
    expect(scene).toContain('cam.zoomTo(baseZoom, 520');
    // 硬编码 1 的两处都是线上事故现场，别再写回来
    expect(scene).not.toContain('cameras.main.setZoom(1)');
    expect(scene).not.toContain('cam.zoomTo(1, 520');
  });
});

describe('Boss 命中震屏：收一档 + 合并窗口（v3.3）', () => {
  it('Boss 震动幅度 / 时长收一档，但仍明显强于精英（不倒挂）', () => {
    const boss = presenceOf('boss');
    const elite = presenceOf('elite');
    // 修复前 150ms / 0.0065：Boss 战 2—3 刀每秒，105→150ms 的震动几乎没停过。
    expect(boss.shakeMs).toBeLessThanOrEqual(120);
    expect(boss.shakeMs).toBeGreaterThanOrEqual(80);
    expect(boss.shakeAmp).toBeLessThanOrEqual(0.005);
    // 保留基本打击反馈：砍 Boss 仍必须比砍精英重，只是不再晃得难受
    expect(boss.shakeAmp).toBeGreaterThan(elite.shakeAmp);
    expect(boss.shakeMs).toBeGreaterThan(elite.shakeMs);
  });

  it('窗口内不重复震（多段命中不会把镜头续着摇），窗口外照震', () => {
    expect(BOSS_SHAKE_COALESCE_MS).toBeGreaterThan(0);
    // 必须短于腰刀的一刀间隔（450ms）：正常单砍一刀不许被吞掉
    expect(BOSS_SHAKE_COALESCE_MS).toBeLessThan(450);
    let ready = 0;
    expect(shouldBossShake(1000, ready)).toBe(true);
    ready = nextBossShakeReadyAt(1000);
    expect(ready).toBe(1000 + BOSS_SHAKE_COALESCE_MS);
    // 同一刀里的多段命中 / 极快武器：一律合并
    expect(shouldBossShake(1000, ready)).toBe(false);
    expect(shouldBossShake(1050, ready)).toBe(false);
    expect(shouldBossShake(ready - 1, ready)).toBe(false);
    // 窗口一过立刻恢复
    expect(shouldBossShake(ready, ready)).toBe(true);
  });

  it('精英档同比例收：仍有震动、仍强于远程兵，又弱于 Boss', () => {
    const elite = presenceOf('elite');
    const ranged = presenceOf('ranged');
    // 修复前 90ms / 0.004；跟着 Boss 一档 −30% 到 63ms / 0.0028。
    expect(elite.shakeMs).toBeLessThanOrEqual(70);
    expect(elite.shakeMs).toBeGreaterThanOrEqual(50);
    expect(elite.shakeAmp).toBeLessThanOrEqual(0.003);
    // 不许调到「没反馈」：必须仍比远程兵重（远程是 60ms / 0.002）
    expect(elite.shakeMs).toBeGreaterThan(ranged.shakeMs);
    expect(elite.shakeAmp).toBeGreaterThan(ranged.shakeAmp);
    // 也不许追平 Boss，否则「精英 / Boss」的手感差距就没了
    expect(elite.shakeAmp).toBeLessThan(presenceOf('boss').shakeAmp);
  });

  it('引擎接线：命中震屏只有一个入口，Boss 档必须过窗口', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('private playHitShake(tier: EnemyTier, ms: number, amp: number)');
    expect(scene).toContain("if (tier === 'boss') {");
    expect(scene).toContain('shouldBossShake(now, this.bossShakeReadyAt)');
    // 打敌人 / 被敌人打都必须走统一入口，不许各调一次 camera.shake
    expect(scene).not.toContain('this.cameras.main.shake(p.shakeMs, p.shakeAmp)');
    expect(scene).toContain('this.bossShakeReadyAt = 0');
  });
});

describe('我方投射物的可见度与冲击反馈（v3.17）', () => {
  it('弹体尺寸、闪光和扩散都够大，但时长与震动仍被性能上限夹住', () => {
    const fx = PLAYER_SHOT_FX;
    // 甲方点名「像细小颗粒」：6×3 裸色块不许回来，弹身至少 10×5，
    // 剑气要更长一截；但对照 16px 格宽，弹身也不许膨胀到一格以上。
    expect(fx.bodyW).toBeGreaterThanOrEqual(10);
    expect(fx.bodyH).toBeGreaterThanOrEqual(5);
    expect(fx.bodyW).toBeLessThanOrEqual(16);
    expect(fx.waveW).toBeGreaterThan(fx.bodyW);
    // 闪光 / 扩散必须是"看得见的一拍"，不能长到连射时糊成白屏。
    expect(fx.muzzleMs).toBeGreaterThanOrEqual(100);
    expect(fx.muzzleMs).toBeLessThanOrEqual(220);
    expect(fx.ringMs).toBeGreaterThanOrEqual(150);
    expect(fx.ringMs).toBeLessThanOrEqual(300);
    expect(fx.ringRadius).toBeGreaterThanOrEqual(12);
    // 命中火花在档位之上放大，但 spawnHitSpark 仍有 Math.min(12) 的硬上限。
    expect(fx.sparkScale).toBeGreaterThan(1);
    expect(fx.sparkBonus).toBeGreaterThan(0);
    // 微震必须小于精英档 63ms/0.0028，且有合并窗口防连射持续抖屏。
    expect(fx.shakeMs).toBeLessThan(presenceOf('elite').shakeMs);
    expect(fx.shakeAmp).toBeLessThan(presenceOf('elite').shakeAmp);
    expect(fx.shakeAmp).toBeGreaterThan(0);
    expect(fx.shakeCoalesceMs).toBeGreaterThanOrEqual(80);
    expect(fx.shakeCoalesceMs).toBeLessThanOrEqual(150);
  });

  it('场景接线：从身体中心发射、出手闪光、命中扩散，震动仍只走统一入口', () => {
    const fx = src('gfx/CombatFx.ts');
    expect(fx).toContain('export function makePlayerShot(');
    expect(fx).toContain('export function spawnMuzzleFlash(');
    expect(fx).toContain('export function spawnImpactBurst(');
    // 弹体四层都是整数像素矩形，不许换成粒子系统
    expect(fx).not.toMatch(/add\.particles|ParticleEmitter/);
    expect(fx).toContain('Math.min(12');

    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('spawnMuzzleFlash(this, originX, originY, shotAngle, PALETTE.star)');
    // 身体中心是 y−8（与 slashFx 同一基准），不许退回 y−2 那种偏下起点
    expect(scene).toContain('const originY = this.player.y - 8 + dirY * 10;');
    expect(scene).not.toContain('this.player.y - 2 + dirY * 6');
    expect(scene).toContain('spawnImpactBurst(this, e.x, hitY, PALETTE.star)');
    expect(scene).toContain('this.playHitShake(e.def.tier, fx.shakeMs, fx.shakeAmp)');
    expect(scene).toContain('this.shotImpactShakeAt = now + fx.shakeCoalesceMs');
    // 弹体销毁必须连 Container 的子层一起清，换关不能留孤儿
    expect(scene).toContain('this.projectiles.forEach((p) => p.obj.destroy())');
  });
});
