/**
 * 过场卡「两段式跳过」（v3.21）。
 *
 * 甲方原话：「这种过场动画太容易被直接点一下而跳过了」「单击不再立即跳过，
 * 需通过二次确认后才会跳过，以避免误触，同时保留正常跳过入口」。
 *
 * 锁两件事：
 *   1. `core/cardSkip.ts` 的判定——第一下只武装、窗口内第二下才跳、超时/时钟倒退不跳；
 *   2. 接线——三张整屏卡（战斗开场 / 双舰对比 / 史实卡）都必须走同一个闸门，
 *      而「跳过后再点一下」不能白送一次跳过（否则连点两下等于没防）。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CARD_HINT_ARMED,
  CARD_HINT_IDLE,
  CARD_HINT_IDLE_CONT,
  CARD_SKIP_IDLE,
  CARD_SKIP_WINDOW_MS,
  tapCardSkip,
} from '../src/core/cardSkip';

const ROOT = process.cwd();
const sceneSrc = readFileSync(join(ROOT, 'src', 'scenes', 'LevelScene.ts'), 'utf8');

describe('cardSkip：第一下只武装，第二下才跳', () => {
  it('第一下不跳，进入确认态并记下时刻', () => {
    const r = tapCardSkip(CARD_SKIP_IDLE, 1000);
    expect(r.skip).toBe(false);
    expect(r.state).toEqual({ armed: true, armedAt: 1000 });
  });

  it('窗口内的第二下才真的跳', () => {
    const first = tapCardSkip(CARD_SKIP_IDLE, 1000);
    const second = tapCardSkip(first.state, 1000 + CARD_SKIP_WINDOW_MS - 1);
    expect(second.skip).toBe(true);
    // 跳完状态必须归零，下一张卡又要重新点两下
    expect(second.state).toEqual(CARD_SKIP_IDLE);
  });

  it('刚好卡在窗口边界上仍算确认（<= 而不是 <）', () => {
    const first = tapCardSkip(CARD_SKIP_IDLE, 1000);
    expect(tapCardSkip(first.state, 1000 + CARD_SKIP_WINDOW_MS).skip).toBe(true);
  });

  it('超出窗口再点 = 重新武装，不跳（放久了随手一碰不会跳）', () => {
    const first = tapCardSkip(CARD_SKIP_IDLE, 1000);
    const late = tapCardSkip(first.state, 1000 + CARD_SKIP_WINDOW_MS + 1);
    expect(late.skip).toBe(false);
    expect(late.state).toEqual({ armed: true, armedAt: 1000 + CARD_SKIP_WINDOW_MS + 1 });
  });

  it('时钟倒退（切场景/重置计时器）不会误判成确认', () => {
    const first = tapCardSkip(CARD_SKIP_IDLE, 5000);
    const back = tapCardSkip(first.state, 1000);
    expect(back.skip).toBe(false);
    expect(back.state).toEqual({ armed: true, armedAt: 1000 });
  });

  it('同一时刻连喂两次同一个状态：第二下会跳，但跳完再点又要两下', () => {
    const first = tapCardSkip(CARD_SKIP_IDLE, 2000);
    const second = tapCardSkip(first.state, 2000);
    expect(second.skip).toBe(true);
    const third = tapCardSkip(second.state, 2000);
    expect(third.skip, '跳过之后立刻再点又跳了一次 —— 防误触等于没有').toBe(false);
  });

  it('确认窗口是「人能读完提示再点」的量级', () => {
    expect(CARD_SKIP_WINDOW_MS).toBeGreaterThanOrEqual(2000);
    expect(CARD_SKIP_WINDOW_MS).toBeLessThanOrEqual(8000);
  });

  it('确认态文案与常态文案不一样，且一眼看出「会跳」', () => {
    expect(CARD_HINT_ARMED).not.toBe(CARD_HINT_IDLE);
    expect(CARD_HINT_ARMED).not.toBe(CARD_HINT_IDLE_CONT);
    expect(CARD_HINT_ARMED).toContain('跳');
  });
});

describe('接线：三张整屏卡都走同一个闸门', () => {
  it('开场 / 双舰对比 / 史实卡各接一次 cardSkipGate', () => {
    const hits = sceneSrc.match(/this\.cardSkipGate\(/g) ?? [];
    expect(hits.length, '有整屏卡没接两段式跳过').toBe(3);
  });

  it('整屏卡不再把 pointerdown / Enter 直连 close（那正是一点就跳的老路）', () => {
    expect(sceneSrc).not.toContain("bg.on('pointerdown', close)");
    expect(sceneSrc).not.toContain("keydown-ENTER', close");
    expect(sceneSrc).not.toContain("keydown-SPACE', close");
    expect(sceneSrc).not.toContain("bg.on('pointerdown', fire)");
    expect(sceneSrc).not.toContain("keydown-ENTER', fire");
  });

  it('闸门自己是 on/off 成对：on 了就必须 dispose（否则监听留到关卡里）', () => {
    expect(sceneSrc).toContain('gate?.dispose()');
    // 指针与键盘都挂在 gate.tap 上
    expect(sceneSrc).toContain("bg.on('pointerdown', gate.tap)");
    expect(sceneSrc).toContain("this.input.keyboard?.on('keydown-ENTER', gate.tap)");
    expect(sceneSrc).toContain("this.input.keyboard?.on('keydown-SPACE', gate.tap)");
  });

  it('探针入口 tapCard() 仍然一次就通（E2E 不经过防误触闸门）', () => {
    expect(sceneSrc).toMatch(/tapCard\(\): void \{\s*this\.pendingCardTap\?\.\(\);/);
    // pendingCardTap 指向的是直接关闭，不是 gate.tap
    expect(sceneSrc).not.toContain('this.pendingCardTap = gate.tap');
  });
});
