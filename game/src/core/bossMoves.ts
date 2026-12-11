/**
 * Boss 招式表（v4.0）—— **纯逻辑**，node 环境可直接回归。
 *
 * 背景：v4.0 之前 10 个 Boss 共用同一套三招（`broadside` 舷炮齐射 / `landing_boat` 登陆艇 /
 * `ram` 撞角），连阶段血量模板都是同一份。后果是「东王杨秀清」这个人在开舷炮、放登陆艇，
 * 玩家打到第三幕就等于见完了全部 Boss。
 *
 * 这里把招式种类扩到 8 种，并允许每个 Boss 用 `boss_moves` 覆盖参数、给招式起自己的名字：
 *
 * | kind     | 形态                                   | 默认参数              |
 * |----------|----------------------------------------|-----------------------|
 * | volley   | 朝玩家的扇形弹幕                       | 5 发 / 26° / 1.0 倍   |
 * | line     | 排枪：直线快速连发，间隔极短           | 3 发 / 0.8 倍         |
 * | ring     | 开花弹：全向环形弹幕，没有安全角       | 10 发 / 0.85 倍       |
 * | rain     | 炮火覆盖：地面红圈预警，延时落弹       | 3 发 / 1.0 倍         |
 * | salvo    | 预判落弹：红圈落弹 + 打在玩家前方的预判弹 | 3 发 / 44° / 1.15 倍 |
 * | summon   | 援兵：召唤小兵入场                     | 2 名                  |
 * | charge   | 冲锋：冲完露出破绽（弱点期）           | 1.0 倍                |
 * | enrage   | 狂暴：自身招式间隔缩短、伤害提高       | —                     |
 * | snipe    | 冷枪：超长前摇 + 红线预警，高伤单发    | 2.2 倍                |
 *
 * `salvo` 与 `rain` 的区别是实打实的：`salvo` 会留一发打在玩家**跑动方向的前方**，
 * 直着跑必被咬到，必须侧向绕；`rain` 的圈就摆在脚下，走出去就完事。
 * 前者只给舰船 Boss（它有舷炮与观通），后者给人物 Boss —— 语义对得上，打法也分得开。
 *
 * **向后兼容**：旧数据里的 `broadside / landing_boat / ram` 仍然能用，
 * 由 `resolveBossMove()` 映射到新种类，老关卡一个字节都不用改。
 */

import type { BossMoveDef, BossMoveKind, EnemyDef } from './types';

/** 全部合法招式种类（数据测试按这个表校验 `boss_phases[].attacks`） */
export const BOSS_MOVE_KINDS: readonly BossMoveKind[] = [
  'volley',
  'line',
  'ring',
  'rain',
  'salvo',
  'summon',
  'charge',
  'enrage',
  'snipe',
];

/** 旧招式名 → 新种类。留着这一层是为了老数据与老存档不必迁移。 */
const LEGACY_MOVES: Record<string, BossMoveKind> = {
  broadside: 'volley',
  landing_boat: 'summon',
  ram: 'charge',
};

/**
 * 把数据里的招式名解析成合法种类。
 * 未知写法一律回落 `volley`（最温和的一招）——数据写错不该让 Boss 变成哑巴。
 */
export function resolveBossMove(raw: string): BossMoveKind {
  if ((BOSS_MOVE_KINDS as readonly string[]).includes(raw)) return raw as BossMoveKind;
  return LEGACY_MOVES[raw] ?? 'volley';
}

/** 招式没起名时用的通用名（播报在战斗字幕上） */
export const BOSS_MOVE_LABEL: Record<BossMoveKind, string> = {
  volley: '齐射',
  line: '排枪',
  ring: '开花弹',
  rain: '炮火覆盖',
  salvo: '预判落弹',
  summon: '援兵',
  charge: '冲锋',
  enrage: '狂暴',
  snipe: '冷枪',
};

/**
 * 前摇时长（ms）：玩家看预警、决定往哪躲的时间。
 * **不许为了「节奏快」压缩这一段** —— 压缩前摇等于变相无视提示（见 Enemy.BOSS_RECOVER_SCALE）。
 */
export const BOSS_MOVE_TELEGRAPH: Record<BossMoveKind, number> = {
  volley: 700,
  line: 520,
  ring: 820,
  rain: 900,
  salvo: 900,
  summon: 480,
  charge: 640,
  enrage: 600,
  snipe: 1000,
};

/** 收招时长（ms）：玩家反打的窗口 */
export const BOSS_MOVE_RECOVER: Record<BossMoveKind, number> = {
  volley: 1900,
  line: 1700,
  ring: 2100,
  rain: 2200,
  salvo: 2200,
  summon: 2100,
  charge: 1500,
  enrage: 1600,
  snipe: 1800,
};

/** 每种招式的默认参数 */
const MOVE_DEFAULTS: Record<BossMoveKind, { count: number; spreadDeg: number; dmgMult: number }> = {
  volley: { count: 5, spreadDeg: 26, dmgMult: 1 },
  line: { count: 3, spreadDeg: 0, dmgMult: 0.8 },
  ring: { count: 10, spreadDeg: 360, dmgMult: 0.85 },
  rain: { count: 3, spreadDeg: 44, dmgMult: 1 },
  salvo: { count: 3, spreadDeg: 44, dmgMult: 1.15 },
  summon: { count: 2, spreadDeg: 0, dmgMult: 0 },
  charge: { count: 1, spreadDeg: 0, dmgMult: 1 },
  enrage: { count: 1, spreadDeg: 0, dmgMult: 0 },
  snipe: { count: 1, spreadDeg: 0, dmgMult: 2.2 },
};

/** 一招解析完之后的完整形态：种类 + 显示名 + 数值 */
export interface ResolvedBossMove {
  kind: BossMoveKind;
  /** 播报用的名字：数据里写了 `name` 用数据的，否则用通用名 */
  label: string;
  count: number;
  spreadDeg: number;
  dmgMult: number;
}

/**
 * 解析「这个 Boss 的这一招」。
 *
 * 参数覆盖优先级：数据 `boss_moves[原始招式名]` > 种类默认值。
 * 用**原始写法**当键（而不是解析后的种类），这样一个 Boss 想给旧写法 `broadside`
 * 单独配参数也照样生效。
 */
export function resolveMoveParams(def: EnemyDef, raw: string): ResolvedBossMove {
  const kind = resolveBossMove(raw);
  const base = MOVE_DEFAULTS[kind];
  const over: BossMoveDef | undefined = def.boss_moves?.[raw];
  return {
    kind,
    label: over?.name ?? BOSS_MOVE_LABEL[kind],
    count: over?.count ?? base.count,
    spreadDeg: over?.spread_deg ?? base.spreadDeg,
    dmgMult: over?.dmg_mult ?? base.dmgMult,
  };
}
