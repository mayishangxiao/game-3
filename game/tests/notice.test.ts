/**
 * 一次性系统说明的回归锁（v4.2）。
 *
 * 背景（2026-12-12 用户反馈）：「每次按『炮』总是会显示一长句话」。根因是
 * `fireCannon()` 把洋务升级的说明当成开炮反馈在发，按十次炮就看十遍。
 * 同类问题还有：每次被炸都念一遍教学句、每次进副本都念一遍简介、每次重打虎门都教一遍金色标记。
 *
 * 这一层锁三件事：
 *   1. **存档判据**：`markNoticeSeen()` 首次返回 true、第二次起返回 false，且真的写进存档；
 *   2. **老存档不炸**：缺字段 / 脏数据一律当「没看过」，`migrate()` 补空数组；
 *   3. **场景接线**：洋务说明只在江南制造总局结算时发、开炮路径里一句都没有；
 *      其余几条教学句都接了同一个判据。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NOTICE_BLAST,
  NOTICE_COMBAT,
  NOTICE_CONTROLS,
  NOTICE_CRATE,
  NOTICE_YANGWU,
  dungeonNoticeKey,
  markNoticeSeen,
  noticeSeen,
} from '../src/core/notice';
import { createDefaultSave, migrate } from '../src/core/SaveManager';
import config from '../public/data/config.json';
import { YANGWU_CANNON_TOAST } from '../src/core/cannon';
import { YANGWU_SHOT_TOAST } from '../src/core/playerShot';
import type { BalanceConfig } from '../src/core/types';

const cfg = config as unknown as BalanceConfig;

const ROOT = join(__dirname, '..');
const src = (p: string): string => readFileSync(join(ROOT, 'src', p), 'utf8');

/** 一个只有 progress 的最小存档壳，够 notice 模块用 */
const shell = (notices?: unknown): { progress: { notices?: string[] } } => ({
  progress: notices === undefined ? {} : { notices: notices as string[] },
});

describe('存档判据：同一条说明只发一次', () => {
  it('第一次 true，第二次起 false', () => {
    const save = shell();
    expect(markNoticeSeen(save, NOTICE_YANGWU)).toBe(true);
    expect(markNoticeSeen(save, NOTICE_YANGWU)).toBe(false);
    expect(markNoticeSeen(save, NOTICE_YANGWU)).toBe(false);
  });

  it('不同的键互不影响（炮的说明发过，不影响搬箱教学）', () => {
    const save = shell();
    expect(markNoticeSeen(save, NOTICE_YANGWU)).toBe(true);
    expect(markNoticeSeen(save, NOTICE_CRATE)).toBe(true);
    expect(markNoticeSeen(save, NOTICE_BLAST)).toBe(true);
    expect(markNoticeSeen(save, NOTICE_CONTROLS)).toBe(true);
    expect(markNoticeSeen(save, NOTICE_COMBAT)).toBe(true);
    expect(markNoticeSeen(save, NOTICE_YANGWU)).toBe(false);
    expect(markNoticeSeen(save, NOTICE_CONTROLS)).toBe(false);
    expect(markNoticeSeen(save, NOTICE_COMBAT)).toBe(false);
  });

  it('副本简介按副本各自记，互不覆盖', () => {
    const save = shell();
    expect(dungeonNoticeKey('d_a')).not.toBe(dungeonNoticeKey('d_b'));
    expect(markNoticeSeen(save, dungeonNoticeKey('d_a'))).toBe(true);
    expect(markNoticeSeen(save, dungeonNoticeKey('d_b'))).toBe(true);
    expect(markNoticeSeen(save, dungeonNoticeKey('d_a'))).toBe(false);
  });

  it('真的写进存档，noticeSeen 读得到', () => {
    const save = shell();
    expect(noticeSeen(save, NOTICE_YANGWU)).toBe(false);
    markNoticeSeen(save, NOTICE_YANGWU);
    expect(noticeSeen(save, NOTICE_YANGWU)).toBe(true);
    expect(save.progress.notices).toEqual([NOTICE_YANGWU]);
  });

  it('缺字段 / 脏数据 / 空存档都不崩，且一律当「没看过」', () => {
    expect(noticeSeen(null, NOTICE_YANGWU)).toBe(false);
    expect(noticeSeen(undefined, NOTICE_YANGWU)).toBe(false);
    expect(noticeSeen(shell(), NOTICE_YANGWU)).toBe(false);
    expect(noticeSeen(shell('oops'), NOTICE_YANGWU)).toBe(false);
    expect(noticeSeen(shell(42), NOTICE_YANGWU)).toBe(false);
    // 脏数据被就地修成数组，不会因为「不是数组」而永远重复发
    const dirty = shell('oops');
    expect(markNoticeSeen(dirty, NOTICE_YANGWU)).toBe(true);
    expect(dirty.progress.notices).toEqual([NOTICE_YANGWU]);
    // 没有 progress 的对象：什么都不做，也返回 false（调用方就不会发说明）
    expect(markNoticeSeen({}, NOTICE_YANGWU)).toBe(false);
  });
});

describe('存档迁移：新字段不炸老档', () => {
  it('新档 notices 是空数组', () => {
    expect(createDefaultSave(cfg).progress.notices).toEqual([]);
  });

  it('老存档缺字段 → 补空数组（等于一条都没看过）', () => {
    const old = { progress: { chapter: 'ch00', act: 'ch00_act1', nodes_done: ['nd_x'] } };
    const s = migrate(old, cfg);
    expect(s.progress.notices).toEqual([]);
    expect(s.progress.nodes_done).toEqual(['nd_x']);
  });

  it('脏数据（不是数组）→ 回落空数组，不崩', () => {
    const s = migrate({ progress: { notices: 'oops' } }, cfg);
    expect(s.progress.notices).toEqual([]);
  });

  it('已看过的记录原样保留', () => {
    const s = migrate({ progress: { notices: [NOTICE_YANGWU] } }, cfg);
    expect(s.progress.notices).toEqual([NOTICE_YANGWU]);
    expect(markNoticeSeen(s, NOTICE_YANGWU)).toBe(false);
  });
});

describe('场景接线：说明只在结算那一刻发一次', () => {
  const scene = src('scenes/LevelScene.ts');

  it('开炮路径里没有那句长说明，只有短反馈', () => {
    const start = scene.indexOf('  private fireCannon(): void {');
    const end = scene.indexOf('  private cannonBlast(', start);
    const body = scene.slice(start, end);
    expect(body).toContain('emitToast(`${displayName}！`, 1200);');
    expect(body).not.toContain('YANGWU_CANNON_TOAST');
    expect(body).not.toContain('洋务运动的影响');
  });

  it('洋务说明只在江南制造总局结算时发，且受存档判据保护', () => {
    expect(scene).toContain(
      'this.node.id === SHOT_UNLOCK_NODE && markNoticeSeen(this.save, NOTICE_YANGWU)',
    );
    // 两句文案都只出现在这一处系统说明里（按常量名查，场景里不写死中文）
    expect(scene).toContain('showNotice(');
    expect(scene).toContain('YANGWU_SHOT_TOAST');
    expect(scene).toContain('YANGWU_CANNON_TOAST');
    expect(scene).not.toContain(YANGWU_SHOT_TOAST);
    expect(scene).not.toContain(YANGWU_CANNON_TOAST);
    expect(scene.match(/YANGWU_CANNON_TOAST/g)?.length).toBe(2); // import + 说明
    expect(scene.match(/YANGWU_SHOT_TOAST/g)?.length).toBe(2); // import + 说明
  });

  it('被炸教学句 / 搬箱教学句 / 副本简介都接了一次性判据', () => {
    expect(scene).toContain('markNoticeSeen(this.save, NOTICE_BLAST)');
    expect(scene).toContain('markNoticeSeen(this.save, NOTICE_CRATE)');
    expect(scene).toContain('markNoticeSeen(this.save, dungeonNoticeKey(d.id))');
    // 教学句原句还在（只是不再每次都发）
    expect(scene).toContain('被炸到了！看到闪烁就该拉开');
    expect(scene).toContain('箱子都搬完了才算完 —— 盯着场上的金色标记');
    expect(scene).toContain('const firstVisit = markNoticeSeen(');
    // 重复时只回短反馈
    expect(scene).toContain("emitToast(first ? '被炸到了！看到闪烁就该拉开' : '被炸到了！'");
  });

  it('第一次拿到操作权时教摇杆与按键，且探索 / 战斗各只发一次（v4.5）', () => {
    expect(scene).toContain('private maybeShowControlsNotice');
    expect(scene).toContain('this.maybeShowControlsNotice();');
    expect(scene).toContain('noticeSeen(this.save, key)');
    expect(scene).toContain('const key = combat ? NOTICE_COMBAT : NOTICE_CONTROLS;');
    expect(scene).toContain('左侧摇杆移动，右下「查」搬箱、和人说话。');
    expect(scene).toContain('左侧摇杆移动，右下「攻」出手、「闪」翻滚。');
    // 必须在「对白 / 开场卡都关掉」之后才发，不能压住第一句台词
    const gate = scene.indexOf('if (this.introOpen || this.upgradeOpen) return;');
    const call = scene.indexOf('this.maybeShowControlsNotice();');
    expect(gate).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(gate);
  });

  it('被弹回岸上的那句也有节流，不会每帧刷', () => {
    expect(scene).toContain('if (this.time.now >= this.seaEjectHintAt)');
    expect(scene).toContain('this.seaEjectHintAt = this.time.now + 8000');
  });

  it('全屏面板 / 离场时会把说明收掉，不会飘到别的卡面上', () => {
    const dom = src('systems/DomUi.ts');
    expect(dom).toContain('export function showNotice(');
    expect(dom).toContain('export function hideNotice(');
    expect(scene.match(/hideNotice\(\);/g)?.length).toBeGreaterThanOrEqual(4);
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('id="dom-notice"');
    // v4.5：hideOverlay() 的反向白名单必须保留 #dom-notice，
    // 否则节点被 remove 后模块缓存变成游离引用，后面所有说明都写进文档外。
    expect(dom).toContain(':not(#dom-notice)');
  });
});
