/**
 * 我方弹幕两档（v3.25 / v3.32 / v3.33）的单元测试。
 *
 * 规则（v3.33 起**先看幕再看存档**）：
 * - 洋务运动（第三幕，`seq: 3`）之前的幕 = `base`：**圆形小点**、伤害 0.65 倍无加成，
 *   即使玩家存档里已经有江南制造总局（回长廊重打第一幕时也不该扛洋枪）；
 * - 第三幕造完江南制造总局经营节点 = `strong`：甲方截图那种大弹体、伤害 1 倍且固定 +5；
 * - 第四、五幕史实已过洋务，恒为 `strong`。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SHOT_TIERS,
  SHOT_UNLOCK_NODE,
  SHOT_UPGRADE_ACT_SEQ,
  YANGWU_SHOT_TOAST,
  hasShotUpgrade,
  shotTierOf,
  shotTuningFor,
} from '../src/core/playerShot';
import { PLAYER_SHOT_FX } from '../src/core/constants';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, 'src', p), 'utf8');

const DONE = [SHOT_UNLOCK_NODE];

describe('档位判定：幕的位置优先，存档只在洋务那一幕起作用', () => {
  it('第一、二幕一律基础档 —— 哪怕存档里已经造完江南制造总局', () => {
    // 这条就是甲方「你根本没换」的回归锁：旧判据只看存档，重打第一幕仍是洋枪大弹
    expect(shotTierOf(1, DONE)).toBe('base');
    expect(shotTierOf(2, DONE)).toBe('base');
    expect(shotTierOf(1, [])).toBe('base');
    expect(shotTierOf(2, [])).toBe('base');
  });

  it('第三幕（洋务运动）造完节点才升级，没造完仍是圆点', () => {
    expect(shotTierOf(SHOT_UPGRADE_ACT_SEQ, [])).toBe('base');
    expect(shotTierOf(SHOT_UPGRADE_ACT_SEQ, undefined)).toBe('base');
    expect(shotTierOf(SHOT_UPGRADE_ACT_SEQ, DONE)).toBe('strong');
  });

  it('第四、五幕史实已过洋务，恒为升级档', () => {
    expect(shotTierOf(4, DONE)).toBe('strong');
    expect(shotTierOf(5, DONE)).toBe('strong');
    expect(shotTierOf(5, [])).toBe('strong');
  });

  it('副本（没有幕序 → 传 null）退回存档判据，不倒退成旧炮', () => {
    expect(shotTierOf(null, DONE)).toBe('strong');
    expect(shotTierOf(undefined, DONE)).toBe('strong');
    expect(shotTierOf(null, [])).toBe('base');
  });

  it('缺字段 / 空数组 / 相似 id 都不算升级', () => {
    expect(hasShotUpgrade([])).toBe(false);
    expect(hasShotUpgrade(undefined)).toBe(false);
    expect(hasShotUpgrade(null)).toBe(false);
    expect(hasShotUpgrade(['nd_1851_jintian_uprising'])).toBe(false);
    expect(shotTierOf(3, ['nd_1865_jiangnan_manage_x'])).toBe('base');
    expect(shotTierOf(3, ['nd_1865_jiangnan'])).toBe('base');
    expect(shotTierOf(3, ['ND_1865_JIANGNAN_MANAGE'])).toBe('base');
  });

  it('解锁点与「洋务运动」那一幕在真实数据里对得上', () => {
    const nodes = JSON.parse(
      readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8'),
    ) as { nodes: { id: string; type: string; params?: { mode?: string } }[] };
    const node = nodes.nodes.find((n) => n.id === SHOT_UNLOCK_NODE);
    expect(node, `解锁节点 ${SHOT_UNLOCK_NODE} 在数据里不存在`).toBeTruthy();
    expect(node?.type).toBe('management');
    expect(node?.params?.mode).toBe('management');

    // 幕序常量必须指向真的「洋务运动」那一幕，否则整条判据会静默错位
    const actsDir = join(ROOT, 'public', 'data', 'acts');
    const acts = [1, 2, 3, 4, 5].map((n) =>
      JSON.parse(readFileSync(join(actsDir, `ch00_act${n}.json`), 'utf8')),
    ) as { seq: number; name: string; nodes: string[] }[];
    const yangwu = acts.find((a) => a.seq === SHOT_UPGRADE_ACT_SEQ);
    expect(yangwu?.name).toBe('洋务运动');
    expect(yangwu?.nodes).toContain(SHOT_UNLOCK_NODE);
    // 洋务之前的幕确实更早，之后的幕确实更晚
    expect(acts.filter((a) => a.seq < SHOT_UPGRADE_ACT_SEQ && a.name === '洋务运动')).toHaveLength(0);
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
    expect(shotTuningFor(1, DONE)).toBe(SHOT_TIERS.base);
    expect(shotTuningFor(3, DONE)).toBe(SHOT_TIERS.strong);
    expect(shotTuningFor(3, []).tier).toBe('base');
    expect(shotTuningFor(null, DONE)).toBe(SHOT_TIERS.strong);
  });
});

describe('接线锁（公式写对了但没人读 = 玩家感觉不到差别）', () => {
  it('场景每次出手都按当前幕现算档位，副本退回存档判据', () => {
    const scene = src('scenes/LevelScene.ts');
    expect(scene).toContain('this.dungeon ? null : this.act?.seq');
    expect(scene).toContain('this.save?.progress?.nodes_done');
    expect(scene).toContain('const shot = this.shotLook();');
    // 不允许把档位写死成某一档
    expect(scene).not.toContain('const shot = SHOT_TIERS.strong');
    expect(scene).not.toContain('const shot = SHOT_TIERS.base');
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
    // v4.2：升级提示并进「一次性系统说明」，和「炮不再炸膛」一起在结算时发一次
    expect(scene).toContain('showNotice(');
    expect(scene).toContain('YANGWU_SHOT_TOAST');
    expect(scene).not.toContain('emitToast(YANGWU_SHOT_TOAST');
    expect(scene).not.toContain('洋务升级：江南制造局仿制洋枪列装');
  });
});
