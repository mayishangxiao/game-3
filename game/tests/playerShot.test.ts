/**
 * 我方弹幕两档（v3.25）的单元测试。
 *
 * 规则（v3.32）：未完成洋务升级 = `base`（**圆形小点**、伤害 0.65 倍无加成）；
 * 完成江南制造总局经营节点 = `strong`（甲方截图那种大弹体、伤害 1 倍且固定 +5）。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SHOT_TIERS,
  SHOT_UNLOCK_NODE,
  YANGWU_SHOT_TOAST,
  hasShotUpgrade,
  shotTierOf,
  shotTuningFor,
} from '../src/core/playerShot';
import { PLAYER_SHOT_FX } from '../src/core/constants';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, 'src', p), 'utf8');

describe('弹幕档位判定（唯一判据 = 存档里有没有完成洋务升级）', () => {
  it('空档 / 缺字段 / 没做过那一关，一律是基础档', () => {
    expect(shotTierOf([])).toBe('base');
    expect(shotTierOf(undefined)).toBe('base');
    expect(shotTierOf(null)).toBe('base');
    expect(shotTierOf(['nd_1851_jintian_uprising', 'nd_1894_jiawu_battle'])).toBe('base');
    expect(hasShotUpgrade([])).toBe(false);
  });

  it('完成江南制造总局经营节点后切到升级档', () => {
    expect(shotTierOf([SHOT_UNLOCK_NODE])).toBe('strong');
    expect(hasShotUpgrade(['nd_1861_zongli_dialog', SHOT_UNLOCK_NODE])).toBe(true);
  });

  it('解锁点是真实存在的节点 id，且就是洋务那一幕的经营关', () => {
    const nodes = JSON.parse(
      readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8'),
    ) as { nodes: { id: string; type: string; params?: { mode?: string } }[] };
    const node = nodes.nodes.find((n) => n.id === SHOT_UNLOCK_NODE);
    expect(node, `解锁节点 ${SHOT_UNLOCK_NODE} 在数据里不存在`).toBeTruthy();
    expect(node?.type).toBe('management');
    expect(node?.params?.mode).toBe('management');
  });

  it('节点 id 只认全等，相似串不误判（拼错不算升级）', () => {
    expect(shotTierOf(['nd_1865_jiangnan_manage_x'])).toBe('base');
    expect(shotTierOf(['nd_1865_jiangnan'])).toBe('base');
    expect(shotTierOf(['ND_1865_JIANGNAN_MANAGE'])).toBe('base');
  });
});

describe('两档数值：洋务前圆形小点，升级后大弹 + 伤害 +5', () => {
  it('升级档＝甲方截图的大弹体，伤害固定 +5', () => {
    expect(SHOT_TIERS.strong.sizeScale).toBe(1);
    expect(SHOT_TIERS.strong.damageScale).toBe(1);
    expect(SHOT_TIERS.strong.damageBonus).toBe(5);
    expect(SHOT_TIERS.strong.shape).toBe('bullet');
    // 大弹体的读数一个数没改：弹身 11×5、剑气 17×7 仍是 v3.17 那一组
    expect(PLAYER_SHOT_FX.bodyW).toBe(11);
    expect(PLAYER_SHOT_FX.bodyH).toBe(5);
    expect(PLAYER_SHOT_FX.waveW).toBe(17);
  });

  it('基础档是圆形小点（不是缩小矩形），无伤害加成', () => {
    expect(SHOT_TIERS.base.shape).toBe('dot');
    expect(SHOT_TIERS.base.damageBonus).toBe(0);
    expect(SHOT_TIERS.base.damageScale).toBe(0.65);
  });

  it('洋务升级提示文案与甲方指定一字不差', () => {
    expect(YANGWU_SHOT_TOAST).toBe('由于洋务运动的影响，子弹升级：体型变大，伤害+5');
  });

  it('基础档的尺寸与伤害都明显更小，但不能小到看不见', () => {
    const base = SHOT_TIERS.base;
    expect(base.sizeScale).toBeLessThan(1);
    expect(base.damageScale).toBeLessThan(1);
    // 方向一致：体积缩了、伤害也缩，避免「弹变小了却一枪秒杀」的割裂
    expect(base.damageScale).toBeGreaterThanOrEqual(0.55);
    expect(base.damageScale).toBeLessThanOrEqual(0.8);
    expect(base.sizeScale).toBeGreaterThanOrEqual(0.5);
    // 换算成实际像素：弹身至少 6px 宽（玩家仍能看见自己在射击）
    expect(Math.round(PLAYER_SHOT_FX.bodyW * base.sizeScale)).toBeGreaterThanOrEqual(6);
    // 两档差距要一眼可辨：宽度差至少 4px
    expect(PLAYER_SHOT_FX.bodyW - Math.round(PLAYER_SHOT_FX.bodyW * base.sizeScale)).toBeGreaterThanOrEqual(4);
  });

  it('`shotTuningFor` 与 `shotTierOf` 同源（不会一个说升级了、另一个还给基础值）', () => {
    expect(shotTuningFor([])).toBe(SHOT_TIERS.base);
    expect(shotTuningFor([SHOT_UNLOCK_NODE])).toBe(SHOT_TIERS.strong);
    expect(shotTuningFor(undefined).tier).toBe('base');
  });
});

describe('接线锁（公式写对了但没人读 = 玩家感觉不到差别）', () => {
  it('场景每次出手都按存档现算档位', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('shotTuningFor(this.save?.progress?.nodes_done)');
    expect(scene).toContain('const shot = this.shotLook();');
    // 不允许把档位写死成 1
    expect(scene).not.toContain('const shot = SHOT_TIERS.strong');
  });

  it('远程弹与剑气都乘倍率并加固定 `damageBonus`', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('* PLAYER_DMG * shot.damageScale + shot.damageBonus;');
    expect(scene).toContain('* evo.wave_damage * shot.damageScale +\n          shot.damageBonus,');
  });

  it('两处 `makePlayerShot` 都传形态和尺寸（洋务前才是圆形小点）', () => {
    const scene = src('scenes/LevelScene.ts');
    const calls = scene.match(/makePlayerShot\(/g) ?? [];
    expect(calls.length).toBe(2);
    expect(scene.match(/shot\.sizeScale,/g)?.length).toBe(2);
    expect(scene.match(/shot\.shape,/g)?.length).toBe(2);
    const fx = src('gfx/CombatFx.ts');
    expect(fx).toContain("shape: 'dot' | 'bullet' = 'bullet'");
    expect(fx).toContain("if (shape === 'dot')");
    expect(fx).toContain('scene.add.circle(0, 0, r, color, 1)');
    expect(fx).toContain('Math.round(v * s)');
  });

  it('升级提示走唯一文案常量，节点结算不写第二句', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('emitToast(YANGWU_SHOT_TOAST');
    expect(scene).not.toContain('洋务升级：江南制造局仿制洋枪列装');
  });
});
