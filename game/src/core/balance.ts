/**
 * 数值与公式 —— 《完整设计书 v2.0》第六章 6.1.3 / 6.3 / 6.4 的纯函数实现。
 * 本模块不依赖 Phaser，可直接单元测试（tests/balance.test.ts）。
 */

import type { BalanceConfig, EnemyDef, EnemyPressureTuning, EnemyTier, ItemBase, ItemInstance, Quality, Slot, WaveScaleTuning } from './types';

/** 随机源：[0,1) 均匀分布。测试时注入可控实现 */
export type Rng = () => number;

export const defaultRng: Rng = () => Math.random();

/** 在 [min,max) 内取随机浮点 */
export function randRange(min: number, max: number, rng: Rng = defaultRng): number {
  return min + (max - min) * rng();
}

/** 在 [min,max] 内取随机整数（含端点） */
export function randInt(min: number, max: number, rng: Rng = defaultRng): number {
  return Math.floor(min + (max - min + 1) * rng());
}

/** 按权重抽取一项，返回索引 */
export function weightedPick(weights: number[], rng: Rng = defaultRng): number {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  let roll = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i];
    if (roll < 0) return i;
  }
  return weights.length - 1;
}

/* ============================ 6.4.1 等级与属性 ============================ */

export interface LevelStats {
  hp: number;
  atk: number;
  def: number;
}

/** HP(L) = base + per_level × (L−1) 等三式 */
export function levelStats(level: number, cfg: BalanceConfig): LevelStats {
  const l = Math.max(1, Math.floor(level));
  return {
    hp: Math.round(cfg.hp_formula.base + cfg.hp_formula.per_level * (l - 1)),
    atk: Math.round(cfg.atk_formula.base + cfg.atk_formula.per_level * (l - 1)),
    def: Math.round(cfg.def_formula.base + cfg.def_formula.per_level * (l - 1)),
  };
}

/** EXP(L → L+1) = base + slope × (L−1) */
export function expToNext(level: number, cfg: BalanceConfig): number {
  const l = Math.max(1, Math.floor(level));
  return Math.round(cfg.exp_curve.base + cfg.exp_curve.slope * (l - 1));
}

/** 累计升到 level 所需总经验（含中间各级） */
export function cumulativeExp(level: number, cfg: BalanceConfig): number {
  let sum = 0;
  for (let l = 1; l < level; l++) sum += expToNext(l, cfg);
  return sum;
}

export interface ExpResult {
  level: number;
  exp: number;
  levelsGained: number;
  stats: LevelStats;
}

/** 结算经验，支持一次升多级；多余经验保留在 exp 字段 */
export function applyExp(level: number, exp: number, gain: number, cfg: BalanceConfig): ExpResult {
  let lv = Math.max(1, Math.floor(level));
  let cur = exp + Math.max(0, gain);
  let gained = 0;
  // 防御性上限，避免配置错误导致死循环
  while (gained < 200 && cur >= expToNext(lv, cfg)) {
    cur -= expToNext(lv, cfg);
    lv += 1;
    gained += 1;
  }
  return { level: lv, exp: Math.round(cur), levelsGained: gained, stats: levelStats(lv, cfg) };
}

/* ============================ 6.4.3 关卡等级系数与敌人属性 ============================ */

/** 系数 = 1.00 + per_level × (L − 1) */
export function levelCoeff(level: number, cfg: BalanceConfig): number {
  const l = Math.max(1, Math.floor(level));
  return cfg.level_coeff.base + cfg.level_coeff.per_level * (l - 1);
}

/* ============================ 6.4.4 波次强度递增 ============================ */

/**
 * 波次系数（`config.json → wave_scale`）。默认值只是「配置没加载时」的兜底，
 * 真值在数据文件里，改数值不用动代码。
 *
 * 定这个曲线时对着玩家一侧的成长算过：一关最多 4 波，玩家一关里最多拿 3 次强化
 * （齐射/横扫、火线、破甲/穿透各一次），单目标 DPS 大约 ×1.6—2.2。所以敌人每波
 * HP +24% 是最贴的：第 4 波 ×1.72，把增幅连本带利吃回去（v3.24.1 从 0.18 提到 0.24，
 * 0.18 的第 4 波只有 ×1.54，强化拿满后仍然偏软）。
 * 攻击力只 +10%/波（第 4 波 ×1.30）——玩家一关里只回 18 点血、没有变硬的手段，
 * 攻击涨太快会变成「被围一下就死」，那是另一种没有体验。
 */
export const DEFAULT_WAVE_SCALE: WaveScaleTuning = {
  hp_per_wave: 0.24,
  atk_per_wave: 0.1,
  def_per_wave: 0.05,
  max_waves: 4,
};

export interface WaveScaleFactors {
  hp: number;
  atk: number;
  def: number;
}

/**
 * 第 `waveIndex` 波（0 起）的属性倍率。线性叠加、封顶 `max_waves`。
 *
 * 第 1 波恒为 1.00：老配置不写 `wave_scale`、老代码不传序号时，敌人属性与 v3.23 逐字节相同。
 * 索引是 0 起的**波次序号**，不是「第几波」——调用方别把显示用的 1 起序号传进来。
 */
export function waveScaleOf(cfg: BalanceConfig | undefined, waveIndex: number): WaveScaleFactors {
  const t = { ...DEFAULT_WAVE_SCALE, ...(cfg?.wave_scale ?? {}) };
  const raw = Number.isFinite(waveIndex) ? Math.floor(waveIndex) : 0;
  const step = Math.min(Math.max(0, raw), Math.max(0, t.max_waves));
  return {
    hp: 1 + t.hp_per_wave * step,
    atk: 1 + t.atk_per_wave * step,
    def: 1 + t.def_per_wave * step,
  };
}

/**
 * 敌人实际属性 = 基准 × 关卡系数 × 波次系数。
 *
 * `waveIndex` 可选且默认 0：所有老调用方（含测试）不传就是「第一波」，
 * 结果与 v3.23 完全一致。
 */
export function enemyStats(
  def: EnemyDef,
  recommendedLevel: number,
  cfg: BalanceConfig,
  waveIndex = 0,
): LevelStats {
  const k = levelCoeff(recommendedLevel, cfg);
  const w = waveScaleOf(cfg, waveIndex);
  return {
    hp: Math.round(def.hp_base * k * w.hp),
    atk: Math.round(def.atk_base * k * w.atk),
    def: Math.round(def.def_base * k * w.def),
  };
}

/** Boss 基准 HP = 精英基准 × 6.7（设计书 6.4.3）：180 × 6.7 = 1206 */
export function bossBaseHp(eliteHp: number): number {
  return Math.round(eliteHp * 6.7);
}

/* ============================ 敌人整体加压（v3.25） ============================ */

/**
 * 玩家弹幕分两档之后，敌人统一抬一档：更多兵、打得更快、更疼、更硬。
 *
 * 数值只写在这里与 `config.json → enemy_pressure`；`applyPressure` /
 * `pressureDef` / `pressureCount` 三个纯函数是唯一口径，调用点不许自己乘。
 * 缺字段按 1 处理（老配置 = 一点没变），非法值（0 / 负数 / NaN）也退回 1。
 */
export const DEFAULT_ENEMY_PRESSURE: EnemyPressureTuning = {
  hp_mult: 1.25,
  atk_mult: 1.25,
  attack_speed_mult: 1.2,
  count_mult: 1.3,
};

/** 攻击间隔的下限：再快就变成「一贴脸就被连砍」，玩家没有反应窗口 */
const PRESSURE_MIN_INTERVAL_MS = 60;

function saneMult(v: number | undefined): number {
  return Number.isFinite(v) && (v as number) > 0 ? (v as number) : 1;
}

/** 合并配置与默认值，并把非法倍率退回 1 */
export function pressureOf(cfg: BalanceConfig | undefined): EnemyPressureTuning {
  const t = { ...DEFAULT_ENEMY_PRESSURE, ...(cfg?.enemy_pressure ?? {}) };
  return {
    hp_mult: saneMult(t.hp_mult),
    atk_mult: saneMult(t.atk_mult),
    attack_speed_mult: saneMult(t.attack_speed_mult),
    count_mult: saneMult(t.count_mult),
  };
}

/** 生命 / 攻击 / 防御按倍率放大（防御只跟着 hp 走一半，避免「打不动」） */
export function applyPressure(stats: LevelStats, p: EnemyPressureTuning): LevelStats {
  // 防御单独用 (1 + (hp_mult − 1) / 2)：生命 +25% 时防御只 +12.5%，
  // 否则低攻武器会被减伤吃掉一半输出，玩家读成「武器坏了」。
  const defMult = 1 + (saneMult(p.hp_mult) - 1) / 2;
  return {
    hp: Math.max(1, Math.round(stats.hp * saneMult(p.hp_mult))),
    atk: Math.max(1, Math.round(stats.atk * saneMult(p.atk_mult))),
    def: Math.max(0, Math.round(stats.def * defMult)),
  };
}

/** 每波每组的生成数量：向上取整、至少 1 个（count 0 仍是 0，别凭空造兵） */
export function pressureCount(count: number, p: EnemyPressureTuning): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.max(1, Math.ceil(count * saneMult(p.count_mult)));
}

/**
 * 攻击间隔（前摇 + 冷却）按频率倍率压缩，各有 60ms 下限。
 * 返回新的 def（浅拷贝 + 新 `ai_params`），不改配置里的原始对象——
 * 同一个 def 会被多只敌人共用，就地改会把倍率叠加到 N 倍。
 */
export function pressureDef(def: EnemyDef, p: EnemyPressureTuning): EnemyDef {
  const speed = saneMult(p.attack_speed_mult);
  if (speed === 1) return def;
  const ai = def.ai_params;
  return {
    ...def,
    ai_params: {
      ...ai,
      attack_windup_ms: Math.max(PRESSURE_MIN_INTERVAL_MS, Math.round(ai.attack_windup_ms / speed)),
      attack_cooldown_ms: Math.max(PRESSURE_MIN_INTERVAL_MS, Math.round(ai.attack_cooldown_ms / speed)),
    },
  };
}

/* ============================ 6.1.3 伤害公式 ============================ */

export interface DamageInput {
  atk: number;
  weaponMult: number;
  skillMult?: number;
  targetDef: number;
  attackerLevel: number;
  targetLevel: number;
  critRate: number;
  critDmg: number;
  /** 是否处于 Boss 弱点期 */
  weakpoint?: boolean;
}

export interface DamageResult {
  damage: number;
  crit: boolean;
}

/**
 * 伤害取整的**唯一**入口（v3.2）。
 *
 * 为什么要有这一层：战斗里只有一部分伤害走 `computeDamage()`（它自己会 round），
 * 另一些是调用方算好的浮点乘积直接减血——最典型的是近战剑气
 * （`atk × 武器倍率 × 重击 × 劈砍加成 × PLAYER_DMG × 剑气倍率`，`core/` 里没有一处取整）。
 * 那些小数一路流进 `Enemy.hp`，血条算得出比例所以看不出来，但**挨打时头顶弹出的
 * 伤害数字是 `String(damage)`**，于是屏幕上出现 `21.849999999999998` 这种数字；
 * 血量也变成 43.15，之后炮击的「留 1 点血」判定会带出更多小数。
 *
 * 规则和 `computeDamage()` 对齐：至少 1 点、四舍五入、非有限值按 1 处理
 * （NaN/Infinity 绝大多数来自数据配错，让这一下变成 1 点比让血量变 NaN 安全）。
 */
export function normalizeDamage(raw: number): number {
  if (!Number.isFinite(raw)) return 1;
  return Math.max(1, Math.round(raw));
}

/**
 * 最终伤害 = max(1, round((ATK × 武器倍率 × 技能倍率 − DEF目标 × 0.5) × 随机(0.95,1.05) × 暴击倍率))
 * 防御做减法；等级压制时 DEF 按 70% 计；Boss 弱点期武器倍率 ×2.5
 */
export function computeDamage(input: DamageInput, cfg: BalanceConfig, rng: Rng = defaultRng): DamageResult {
  const {
    atk,
    weaponMult,
    skillMult = 1,
    targetDef,
    attackerLevel,
    targetLevel,
    critRate,
    critDmg,
    weakpoint = false,
  } = input;

  const suppress =
    attackerLevel - targetLevel >= cfg.damage.level_suppress_threshold
      ? cfg.damage.level_suppress_def_factor
      : 1;

  const wp = weakpoint ? cfg.damage.boss_weakpoint_mult : 1;
  const raw = atk * weaponMult * skillMult * wp - targetDef * suppress * cfg.damage.def_factor;
  const jitter = randRange(cfg.damage.random_min, cfg.damage.random_max, rng);

  const crit = rng() < critRate;
  const critMult = crit ? critDmg : 1;

  const damage = normalizeDamage(raw * jitter * critMult);
  return { damage, crit };
}

/* ============================ 6.2 武器 ============================ */

/** 武器理论 DPS（用于平衡校验，不含防御与暴击） */
export function weaponDps(atk: number, weaponMult: number, attacksPerSec: number): number {
  return atk * weaponMult * attacksPerSec;
}

/** 武器攻击间隔（ms） */
export function weaponIntervalMs(attacksPerSec: number): number {
  return Math.round(1000 / attacksPerSec);
}

/* ============================ 6.3.3 词条 ============================ */

const AFFIX_ROLL = [
  { count: 1, weight: 50 },
  { count: 2, weight: 35 },
  { count: 3, weight: 15 },
];

/** 掷出词条条数：1 条 50% / 2 条 35% / 3 条 15% */
export function rollAffixCount(rng: Rng = defaultRng): number {
  return AFFIX_ROLL[weightedPick(AFFIX_ROLL.map((a) => a.weight), rng)].count;
}

/** 按权重无放回抽词条，同一装备不重复 */
export function rollAffixes(cfg: BalanceConfig, rng: Rng = defaultRng): { id: string; value: number }[] {
  const count = rollAffixCount(rng);
  const pool = cfg.affixes.map((a) => ({ ...a }));
  const picked: { id: string; value: number }[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = weightedPick(pool.map((p) => p.weight), rng);
    const a = pool.splice(idx, 1)[0];
    picked.push({ id: a.id, value: randInt(a.min, a.max, rng) });
  }
  return picked;
}

/* ============================ 6.3.4 掉落 ============================ */

/** 按来源掷品质 */
export function rollQuality(weights: Record<Quality, number>, rng: Rng = defaultRng): Quality {
  const order: Quality[] = ['white', 'blue', 'purple'];
  const idx = weightedPick(order.map((q) => weights[q]), rng);
  return order[idx];
}

/** 按槽位权重掷槽位 */
export function rollSlot(weights: Record<Slot, number>, rng: Rng = defaultRng): Slot {
  const order: Slot[] = ['weapon', 'head', 'body', 'legs', 'accessory'];
  const idx = weightedPick(order.map((s) => weights[s]), rng);
  return order[idx];
}

/** 紫装保底加成：同一副本连续 5 次未出紫，第 6 次紫概率 +25 */
export function applyPity(
  weights: Record<Quality, number>,
  missCount: number,
  pity: { threshold: number; boost: number },
): Record<Quality, number> {
  if (missCount < pity.threshold) return weights;
  const boosted = { ...weights };
  const take = Math.min(boosted.white, pity.boost);
  boosted.white -= take;
  boosted.purple += take;
  return boosted;
}

/** 由模板生成一件实体装备；紫装附带随机词条 */
export function makeItemInstance(
  base: ItemBase,
  cfg: BalanceConfig,
  rng: Rng = defaultRng,
  uid?: string,
): ItemInstance {
  const value = Math.round(base.base_value * base.quality_multiplier);
  return {
    uid: uid ?? `${base.id}_${Math.floor(rng() * 1e9).toString(36)}`,
    base_id: base.id,
    slot: base.slot,
    quality: base.quality,
    name: base.name,
    stat: base.stat,
    value,
    enhance: 0,
    affixes: base.quality === 'purple' ? rollAffixes(cfg, rng) : [],
    // 只有标注了 weapon_ref 的武器模板才带这个键，老存档 / 其它槽位不受影响
    ...(base.weapon_ref ? { weapon_ref: base.weapon_ref } : {}),
  };
}

/** 强化后主属性：每级 +6%（设计书 6.3.5），上限 +5 */
export function enhancedValue(item: ItemInstance): number {
  const lv = Math.min(5, Math.max(0, item.enhance));
  return Math.round(item.value * (1 + 0.06 * lv));
}

/** 强化消耗零件：20 × 当前强化等级 */
export function enhanceCost(currentEnhance: number): number {
  return 20 * Math.max(1, currentEnhance);
}

/**
 * 下一次强化的**实际**主属性收益。
 *
 * 公式是 `round(value × (1 + 0.06×lv))`，小数值装备（布巾 DEF 4、绑腿 SPD 5）
 * 前几档取整后收益是 0：花 20 零件数字一动不动，玩家会觉得系统在骗人。
 * 这里不改公式，只把「这一次到底涨几点」算出来给 UI 决定是否禁用按钮。
 */
export function enhanceGain(item: ItemInstance): number {
  if (item.enhance >= 5) return 0;
  return enhancedValue({ ...item, enhance: item.enhance + 1 }) - enhancedValue(item);
}

/**
 * 从当前等级往后找，第一个相对**当前数值**真正有提升的强化等级；到 +5 都没有就返回 null。
 * UI 用它把「这次没收益」变成「强化到 +3 才有提升」这种明确的下一步。
 */
export function firstGainfulEnhance(item: ItemInstance): number | null {
  const base = enhancedValue(item);
  for (let lv = Math.min(5, item.enhance + 1); lv <= 5; lv += 1) {
    if (enhancedValue({ ...item, enhance: lv }) > base) return lv;
  }
  return null;
}

/** 拆解返还零件：白 1 / 蓝 2 / 紫 3，×10 */
export function salvageValue(quality: Quality): number {
  const k = quality === 'purple' ? 3 : quality === 'blue' ? 2 : 1;
  return k * 10;
}

/* ============================ 6.7.2 知识图鉴加成 ============================ */

/** 每收集 10 张知识卡全属性 +2%，上限 +20% → 返回倍率 1.0—1.2 */
export function knowledgeBonus(count: number, cfg: BalanceConfig): number {
  const steps = Math.floor(Math.max(0, count) / 10);
  const pct = Math.min(cfg.knowledge.bonus_cap, steps * cfg.knowledge.bonus_per_10);
  return 1 + pct / 100;
}

/* ============================ 6.3.1 装备聚合成总属性 ============================ */

const STAT_KEYS = ['atk', 'def', 'hp', 'spd'] as const;

/** 把五槽位装备的主属性与词条折算为总加成 */
export function aggregateEquipment(
  equipped: Partial<Record<Slot, ItemInstance | null>>,
): { atk: number; def: number; hp: number; spd: number; crit: number; critDmg: number; lifesteal: number } {
  const out = { atk: 0, def: 0, hp: 0, spd: 0, crit: 0, critDmg: 0, lifesteal: 0 };
  for (const item of Object.values(equipped)) {
    if (!item) continue;
    const v = enhancedValue(item);
    if ((STAT_KEYS as readonly string[]).includes(item.stat)) {
      out[item.stat as (typeof STAT_KEYS)[number]] += v;
    }
    for (const af of item.affixes) {
      switch (af.id) {
        case 'af_crit':
          out.crit += af.value;
          break;
        case 'af_critdmg':
          out.critDmg += af.value;
          break;
        case 'af_lifesteal':
          out.lifesteal += af.value;
          break;
        case 'af_speed':
          // 移速词条按百分比折算为绝对值（基准 72 px/s）
          out.spd += Math.round(72 * (af.value / 100));
          break;
        default:
          break;
      }
    }
  }
  return out;
}

/** 计算玩家最终属性：等级基础 × 知识加成 + 装备加成 */
export function effectiveStats(
  level: number,
  knowledgeCount: number,
  equipped: Partial<Record<Slot, ItemInstance | null>>,
  cfg: BalanceConfig,
): LevelStats & { crit: number; critDmg: number; spd: number } {
  const base = levelStats(level, cfg);
  const kb = knowledgeBonus(knowledgeCount, cfg);
  const eq = aggregateEquipment(equipped);
  return {
    hp: Math.round(base.hp * kb) + eq.hp,
    atk: Math.round(base.atk * kb) + eq.atk,
    def: Math.round(base.def * kb) + eq.def,
    crit: 5 + eq.crit,
    critDmg: 150 + eq.critDmg,
    spd: 72 + eq.spd,
  };
}

/* ==================== 6.3.x 装备「看得见」的对比差值 ==================== */

export type StatKey = (typeof STAT_KEYS)[number];
export type StatDelta = Record<StatKey, number>;

export interface StatDeltaPart {
  key: StatKey;
  value: number;
  /** 例：'ATK +5 ▲' / 'HP −2 ▼' */
  text: string;
  positive: boolean;
}

/**
 * 候选装备相对「同槽位当前已装备」的主属性差值。
 *
 * 刻意只算主属性（enhancedValue），不带紫装随机词条：词条在换装前后是另一条
 * 独立的计算链，混进这一格的「好多少」会让玩家无法核对。强化等级参与计算。
 * 四个属性各自独立增减，不做求和 / 不互相抵消。
 * 空槽时旧值按 0 算，结果就等于整件装备的净加成。
 */
export function compareWithEquipped(
  item: ItemInstance,
  equipped: Partial<Record<Slot, ItemInstance | null>>,
): StatDelta {
  const out: StatDelta = { atk: 0, def: 0, hp: 0, spd: 0 };
  const add = (stat: string, v: number): void => {
    if ((STAT_KEYS as readonly string[]).includes(stat)) out[stat as StatKey] += v;
  };
  const cur = equipped[item.slot] ?? null;
  if (cur) add(cur.stat, -enhancedValue(cur));
  add(item.stat, enhancedValue(item));
  return out;
}

/** 把差值拆成可直接逐项着色的片段（绿▲ / 红▼ 由 UI 决定颜色） */
export function statDeltaParts(delta: StatDelta): StatDeltaPart[] {
  const parts: StatDeltaPart[] = [];
  for (const key of STAT_KEYS) {
    const v = delta[key];
    if (v === 0) continue;
    const positive = v > 0;
    parts.push({
      key,
      value: v,
      positive,
      text: `${key.toUpperCase()} ${positive ? '+' : '−'}${Math.abs(v)} ${positive ? '▲' : '▼'}`,
    });
  }
  return parts;
}

/** 单行文本版，给 toast 与换装消息用 */
export function formatStatDelta(delta: StatDelta, sep = ' '): string {
  const parts = statDeltaParts(delta);
  return parts.length > 0 ? parts.map((p) => p.text).join(sep) : '属性持平';
}

/** 候选装备相对当前装备的直观结论，供背包列表与详情框共用一个真值 */
export type GearVerdict = 'recommended' | 'mixed' | 'even' | 'worse';

export interface GearAdvice {
  verdict: GearVerdict;
  /** 列表里的短标：推荐 / 权衡 / 持平 / 不如 */
  label: string;
  /** 更短的方向符，窄屏只放得下一个字 */
  icon: string;
  parts: StatDeltaPart[];
}

/**
 * 把 compareWithEquipped 的值变成「一眼能判断换不换」的结论。
 *
 * 四项属性各自独立，绝不相加抵消：全涨=推荐，全跌=不如，有涨有跌=权衡，
 * 完全没变=持平。空槽换装算全涨，因此新装备会标「推荐」，符合直觉。
 */
export function gearAdvice(item: ItemInstance, equipped: Partial<Record<Slot, ItemInstance | null>>): GearAdvice {
  const parts = statDeltaParts(compareWithEquipped(item, equipped));
  if (parts.length === 0) return { verdict: 'even', label: '持平', icon: '=', parts };
  const up = parts.some((p) => p.positive);
  const down = parts.some((p) => !p.positive);
  if (up && !down) return { verdict: 'recommended', label: '推荐', icon: '▲', parts };
  if (!up && down) return { verdict: 'worse', label: '不如', icon: '▼', parts };
  return { verdict: 'mixed', label: '权衡', icon: '±', parts };
}

/** 按 tier 取出敌人基准表 */
export function tierBase(tier: EnemyTier, cfg: BalanceConfig): { hp: number; atk: number; def: number } {
  return cfg.enemy_tiers[tier];
}