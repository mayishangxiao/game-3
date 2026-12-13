/**
 * 【阵营血条预设值】纯逻辑层（不 import Phaser，跑在 node 环境的 vitest 里）。
 *
 * 甲方要求（2026-12-02）：血条改成「固定 / 预设数值展示」，不再随每次游玩动态扣血。
 * 重进同一幕、重打同一节点时数字必须一模一样，不能从上一轮残血继续扣，也不能累加。
 *
 * 做法是**只认配置、不认存档**：`progress.dynasty` / `progress.taiping` 这两个历史字段
 * 保留兼容老存档，但显示与演出都不再读写它们。每幕 / 每节点显示的数值由
 * `ActDef.dynasty_after`、`ActDef.taiping_start`、`NodeDef.params.taiping_after` 直接推导，
 * 所以同一个输入永远得到同一个输出（纯函数天然幂等）。
 */

import { DYNASTY_MAX } from './cannon';
import { TAIPING_MAX, clampTaiping } from './taiping';

/** 只需要这几个字段，避免为了一个纯函数把 ActDef / NodeDef 整包拖进来 */
export interface FactionActDef {
  id: string;
  dynasty_after?: number;
  taiping_start?: number;
  taiping_after?: number;
}

export interface FactionNodeDef {
  params?: Record<string, unknown> | null;
}

/** 国运夹在 0..DYNASTY_MAX；非法值当满格（和 clampTaiping 的口径一致） */
export function clampDynasty(v: number | null | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DYNASTY_MAX;
  return Math.max(0, Math.min(DYNASTY_MAX, Math.round(v)));
}

/**
 * 长廊血条：已通关的幕越多，刻度越低；没通关任何幕就是满格 100。
 * 判据只有成就里的幕 id + 配置里的 `dynasty_after`，重打已通关的幕不会二次扣减。
 */
export function dynastyAfterCleared(acts: readonly FactionActDef[], clearedActIds: readonly string[]): number {
  let value = DYNASTY_MAX;
  for (const act of acts) {
    if (!clearedActIds.includes(act.id)) break;
    if (typeof act.dynasty_after === 'number') value = clampDynasty(act.dynasty_after);
  }
  return value;
}

/**
 * 进入某一幕时显示的固定国运：它前面所有幕里最后一个 `dynasty_after`，
 * 第一幕是满格。只看幕在章节里的顺序，不看存档、不看玩家输过几次，
 * 所以「第一次打第一幕」和「通关全章后再重打第一幕」看到的都是同一个数。
 */
export function dynastyAtActStart(acts: readonly FactionActDef[], actId: string): number {
  const idx = acts.findIndex((a) => a.id === actId);
  if (idx <= 0) return DYNASTY_MAX;
  let value = DYNASTY_MAX;
  for (let i = 0; i < idx; i++) {
    if (typeof acts[i].dynasty_after === 'number') value = clampDynasty(acts[i].dynasty_after);
  }
  return value;
}

/** 这一幕结束时展示的史实刻度；没配就沿用开局刻度（不该发生，但探针会乱塞数据） */
export function dynastyAtActEnd(acts: readonly FactionActDef[], actId: string): number {
  const start = dynastyAtActStart(acts, actId);
  const act = acts.find((a) => a.id === actId);
  return typeof act?.dynasty_after === 'number' ? clampDynasty(act.dynasty_after) : start;
}

/**
 * 终局「清王朝血条清零」演出的唯一真值（v3.39）：起点是**最后一幕的开局刻度**
 * （第五幕 25），终点是这一幕的幕末刻度 0 —— 1912 年宣统退位，国运归零。
 *
 * 为什么不是从 0 掉到 0：幕末 `dynasty_after` 本来就是 0，血条若从 0 起画就没有
 * 任何「清空」可看。玩家在最后一幕里看着国运从 25 一路耗尽，终局把这段收口演出来。
 *
 * 只由幕配置推导，不读写存档：重进终局 / 重打最后一幕看到的永远是同一组数字；
 * 0 只出现在演出的局部容器里，不污染 `progress.dynasty`。
 */
export function finalDynastyDrop(acts: readonly FactionActDef[], lastActId: string): { before: number; after: number } {
  return { before: dynastyAtActStart(acts, lastActId), after: dynastyAtActEnd(acts, lastActId) };
}

/**
 * 节点级国运预设（v4.4）：与 `taipingPresetAt` 同构 —— 从这一幕的开局刻度出发，
 * 沿途节点写了 `params.dynasty_after`（**绝对值**，不是增量）就套用。
 *
 * 为什么要节点级：结算动画现在不只出现在「必败的那一仗」上。洋务运动之后每一幕
 * 都有两场要收口（战场上的败仗 + 幕末的条约 / 政变 / 退位），只用幕级刻度的话
 * 第二场没有血条可掉，HUD 也整幕停在同一个数上，玩家看不出「这一仗又赔了多少」。
 *
 * 铁律：**每一幕最后一个节点的 `dynasty_after` 必须等于 `ActDef.dynasty_after`**，
 * 否则进下一幕时血条会倒涨（`dynastyAtActStart` 只认幕级刻度）。
 * `tests/settlement.test.ts` 锁这一条。
 *
 * `index` 落在节点数之外时用幕末刻度收口（和 `taipingPresetAt` 一个口径）。
 */
export function dynastyPresetAt(
  acts: readonly FactionActDef[],
  act: FactionActDef | null | undefined,
  nodes: readonly FactionNodeDef[],
  index: number,
): number | undefined {
  if (!act) return undefined;
  let value = dynastyAtActStart(acts, act.id);
  const upto = Math.min(Math.max(index, -1), nodes.length - 1);
  for (let i = 0; i <= upto; i++) {
    const raw = nodes[i]?.params?.dynasty_after;
    if (typeof raw === 'number') value = clampDynasty(raw);
  }
  if (index >= nodes.length) value = dynastyAtActEnd(acts, act.id);
  return value;
}

/**
 * 太平军血条：幕首是 `taiping_start`，走到第 index 个节点时依次套用沿途节点配置的
 * `taiping_after`（绝对值，不是增量）。没有这条血条的幕返回 undefined，
 * HUD 据此整行不显示。`index` 超出节点数时用幕级 `taiping_after` 收口。
 */
export function taipingPresetAt(
  act: FactionActDef | null | undefined,
  nodes: readonly FactionNodeDef[],
  index: number,
): number | undefined {
  if (!act) return undefined;
  const hasStart = typeof act.taiping_start === 'number';
  const hasAfter = typeof act.taiping_after === 'number';
  if (!hasStart && !hasAfter) return undefined;

  let value = hasStart ? clampTaiping(act.taiping_start) : TAIPING_MAX;
  const upto = Math.min(Math.max(index, -1), nodes.length - 1);
  for (let i = 0; i <= upto; i++) {
    const raw = nodes[i]?.params?.taiping_after;
    if (typeof raw === 'number') value = clampTaiping(raw);
  }
  if (index >= nodes.length && hasAfter) value = clampTaiping(act.taiping_after);
  return value;
}
