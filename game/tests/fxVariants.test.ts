import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FX_SETS } from '../src/core/constants';

const SCENE = readFileSync(join(process.cwd(), 'src/scenes/LevelScene.ts'), 'utf8');

function sliceScene(from: string, to: string): string {
  const a = SCENE.indexOf(from);
  const b = SCENE.indexOf(to, a);
  expect(a, `找不到 ${from}`).toBeGreaterThan(-1);
  expect(b, `找不到 ${to}`).toBeGreaterThan(a);
  return SCENE.slice(a, b);
}

describe('逐帧特效派生组：四组同风格但用途不同', () => {
  it('帧数 / 帧间隔 / 尺寸互不相同，不能只是同一组换名字', () => {
    const sets = Object.values(FX_SETS);
    expect(sets).toHaveLength(4);
    expect(new Set(sets.map((s) => s.key)).size).toBe(4);
    expect(new Set(sets.map((s) => s.path)).size).toBe(4);
    expect(new Set(sets.map((s) => `${s.frames}/${s.frameMs}`)).size).toBe(4);
    expect(FX_SETS.cannon.frames).toBe(48);
    expect(FX_SETS.hitFlash.frames).toBe(16);
    expect(FX_SETS.deathSmoke.frames).toBe(24);
    expect(FX_SETS.bossBlast.frames).toBe(32);
    expect(FX_SETS.hitFlash.frameMs).toBeLessThan(FX_SETS.cannon.frameMs);
    expect(FX_SETS.deathSmoke.frameMs).toBeLessThan(FX_SETS.cannon.frameMs);
    expect(FX_SETS.bossBlast.size).toBe(FX_SETS.cannon.size);
  });

  it('场景 preload 只遍历 FX_SETS，不再散落帧数 / 纹理 key / 路径', () => {
    const preload = sliceScene('    for (const set of Object.values(FX_SETS)) {', '  init(data: LevelInit)');
    expect(preload).toContain('for (let i = 0; i < set.frames; i++)');
    expect(preload).toContain('`${set.key}_${i}`');
    expect(preload).toContain('`${set.path}fx_${String(i).padStart(2, \'0\')}.png`');
    // 派生组的 key 只能从 constants 来，场景里不许再写一份字面量
    for (const key of ['fx_hit_flash', 'fx_death_smoke', 'fx_boss_blast']) {
      expect(SCENE, `${key} 被写死在场景里`).not.toContain(key);
    }
  });

  it('通用播放器按 set 的帧间隔推进，缺首帧直接静默兜底', () => {
    const body = sliceScene('  private playFxFrames(', '  private grantKillExp(');
    expect(body).toContain('if (!this.textures.exists(first)) return;');
    expect(body).toContain('delay: set.frameMs');
    expect(body).toContain('repeat: set.frames - 1');
    expect(body).toContain('if (frame >= set.frames)');
    expect(body).toContain('fx.setTexture(`${set.key}_${frame}`)');
    const cannon = sliceScene('  private playCannonBlastFx(', '  /**\n   * 通用逐帧特效播放器');
    expect(cannon).toContain('this.playFxFrames(x, y, FX_SETS.cannon, self ? 0.62 : 1)');
  });

  it('近战 / 远程硬目标叠闪光，普通死亡出烟，Boss 出爆裂', () => {
    const hit = sliceScene('  private damageEnemy(', '  private onEnemyDeath(');
    expect(hit).toContain('p.weight === \'heavy\' || res.crit');
    expect(hit).toContain('FX_SETS.hitFlash');
    // 远程命中在另一个方法里，也只给硬目标 / 暴击叠闪光
    expect(SCENE).toContain('if (res.crit || rp.weight === \'heavy\')');

    const death = sliceScene('  private onEnemyDeath(', '  /**\n   * 尸体延时清理');
    expect(death).toContain('isBoss ? FX_SETS.bossBlast : FX_SETS.deathSmoke');
    expect(death).toContain("isBoss ? 1.25 : e.def.tier === 'elite' ? 0.9 : 0.7");
  });
});
