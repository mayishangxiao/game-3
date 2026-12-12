/**
 * 数据结构定义 —— 与《第一章设计书 v2.1》第五章 5.2 节 JSON Schema 一一对应。
 * 字段名与设计书保持一致，便于直接把 JSON 当作文档校对对象。
 */

import type { TileStyle } from './tileStyle';

/* ============ 5.2.1 index.json ============ */

export interface ChapterMeta {
  id: string;
  name: string;
  period: string;
  /** 本章的幕（本期两幕全部已实现，不再有"未开放"占位） */
  acts: string[];
  quiz_id: string;
  level_range: [number, number];
  unlock: string;
}

export interface GameIndex {
  version: number;
  chapters: ChapterMeta[];
}

/* ============ 7.2.2 chapters/chXX.json ============ */

export interface ChapterDef {
  id: string;
  name: string;
  subtitle: string;
  time_text: string;
  protagonist_chain: string[];
  hub_map: string | null;
  corridor_bgm: string;
  new_weapon: string | null;
  new_skill: string | null;
  completion_weight: { events: number; knowledge: number; quiz: number; hidden: number };
}

/* ============ 7.2.3 acts/chXX_actY.json ============ */

export interface ActDef {
  id: string;
  chapter_id: string;
  seq: number;
  name: string;
  avatar: string;
  events: string[];
  primary_archetype: string;
  secondary_archetypes: string[];
  map_refs: string[];
  bgm: string;
  first_clear_reward: string;
  exp_base: number;
  nodes: string[];
  /** 长廊年代石柱上的年份，例如「1861」；缺省时长廊按序数兜底 */
  year_label?: string;
  /**
   * 通关这一幕之后，清王朝（国运）该落在哪个刻度（0–100）。
   *
   * 为什么不写「增量」：关卡内的战败卡也会扣国运（`params.dynasty_delta`），
   * 玩家输多输少不确定，增量叠起来会让长廊里的血条和史实对不上。
   * 用绝对值 = 每幕结束都回到史实刻度，终局必然归零（清帝退位）。
   */
  dynasty_after?: number;
  /**
   * 进入这一幕时太平军血条回到几（绝对值，0–100）。只有用到太平军血条的幕才写。
   *
   * 和 `dynasty_after` 同一个理由：重打这一幕时不能从上一轮的残血开始，
   * 但也不能在别的幕里把这条数字随手抹掉。
   */
  taiping_start?: number;
  /**
   * 通关这一幕时太平军血条落在几（绝对值，0–100）：天京陷落 = 0。
   */
  taiping_after?: number;
  /**
   * 这一幕玩家用的兵种贴图（`UNIT_ART` 的键）。缺省 `taiping_soldier`（v4.3 起；
   * 原来的 `qing_officer` 是写实画风，和这套 2 头身小人不是一路）。
   *
   * 太平天国三幕里玩家是太平军，红巾蓝号衣一眼看得出来；不改这一项的话，
   * 打天京事变时玩家会顶着一身清军号衣，和对面分不清。
   */
  player_unit?: string;
}

/* ============ 7.2.4 events/events_chXX.json ============ */

export interface EventCard {
  id: string;
  chapter_id: string;
  act_id: string;
  title: string;
  date: string;
  place: string;
  figures: string[];
  document: string;
  result: string;
  archetype: string;
  knowledge_id: string;
  hidden: boolean;
  unlock_condition: string | null;
  five_element_check: string[];
}

/* ============ 7.2.5 nodes/nodes_chXX.json ============ */

export type NodeType =
  | 'dialog'
  | 'combat'
  | 'assembly'
  | 'choice'
  | 'management'
  | 'rhythm'
  | 'sort'
  | 'puzzle'
  | 'stealth'
  | 'cutscene';

export interface NodeDef {
  id: string;
  event_id: string;
  archetype: string;
  type: NodeType;
  params: Record<string, unknown>;
  /** 开场对白 */
  dialogue_ref?: string | null;
  /** 收尾对白（v1.8.7）：节点结算前必播，战斗一结束不再是「直接跳手工面板 / 无角色对话」 */
  outro_dialogue_ref?: string | null;
  /** 本场景参与对话的全部人物 id（开场 + 收尾去重），用于清单与单测 */
  participants?: string[];
  enemy_ref?: string | null;
  map_ref?: string | null;
  /**
   * 无地图节点（过场 / 抉择）的「布景地图」：`map_ref=null` 时不建世界，
   * 只把这张地图的瓦片铺在屏幕后面，让对白不再是黑色空场。
   * 与 `map_ref` 互斥——有真实关卡地图时不读这个字段。
   */
  backdrop_map?: string | null;
  /** 左上角 HUD 显示的「这一场叫什么」。缺省时退回幕名。 */
  title?: string;
  /** 史实年份（数字），显示成「1841 年」 */
  year?: number;
  /** 战斗开场「情境卡」：时间、地点、双方兵力。甲方要求背景上必须写清这三样。 */
  banner?: BannerDef;
  /**
   * 海战专属「双舰交锋」演出（v2.6）。只有带两艘军舰的节点才写：
   * 开场对照卡 + Boss 血量分阶段播报 + 撞舰收束，全部由数据驱动。
   */
  ship_duel?: ShipDuelDef;
}

/* ============ 5.2.5b 海战「双舰交锋」（v2.6） ============ */

/** 对照卡里的一艘船：名字、显示倍率、一句舰种说明。 */
export interface ShipSpecDef {
  name: string;
  /** 显示倍率：我方 0.9 / 敌方 1.3，舰体规模差距靠这个一眼可见 */
  scale: number;
  caption: string;
}

/** 实力对照的一行维度，例如「火力配置｜7 门旧炮｜11 门速射炮」。 */
export interface ShipCompareRow {
  label: string;
  ours: string;
  enemy: string;
}

/** Boss 血量跌破 `at`（百分比）时的一次战场播报，数值必须递减。 */
export interface ShipDuelPhase {
  at: number;
  /** 常驻在目标条上的阶段名（「交锋 ①/②/③」） */
  title: string;
  /** 中央短播报，写「双方交锋」而不是单方面挨打 */
  line: string;
}

/** Boss 清空后的撞舰收束：最后一句必须是「致远撞向吉野」。 */
export interface ShipFinaleDef {
  title: string;
  lines: string[];
  hint?: string;
  /**
   * 撞舰出发前的全屏伤害剧情杀（v3.36）。
   *
   * 甲方原话：「致远舰撞击出发前添加全屏伤害剧情杀」。
   * 用敌舰齐射覆盖整屏、伤害数字按玩家生命上限的倍数显示，先把「为什么只剩撞上去」
   * 演清楚，再让致远带伤冲出去。血条只归零、不切 `alive`，避免结算时误触战败链。
   */
  barrage?: ShipBarrageDef;
  /** 撞击冲刺时长（ms）。旧版写死 900ms，甲方反馈「太快，玩家看不见」。 */
  charge_ms?: number;
}

/** 撞舰出发前的全屏齐射剧情杀。时间点与文案都在节点数据里，演出代码不写死。 */
export interface ShipBarrageDef {
  title: string;
  /** 预警行：全屏压暗时出现 */
  warn: string;
  /** 命中行：白光与伤害数字落下时出现 */
  hit: string;
  /** 伤害数字下方的小字，缺省用「超过生命上限的 N 倍」 */
  note?: string;
  /** 伤害 = 玩家最大生命 × 此倍数；剧情数字，不走 Player.takeDamage() */
  hp_mult: number;
  /** 预警持续多久才落下（ms） */
  warn_ms: number;
  /** 伤害数字停留多久再进入撞击（ms） */
  hold_ms: number;
}

/**
 * 一场「两艘军舰对轰」的全部演出数据。
 *
 * 设计约束（用户 2026-11-16）：我方也要有军舰且是致远舰、敌方叫吉野号；
 * 通过舰体规模 / 火力配置 / 速度 / 装甲 / 战场态势五项明确实力差距；
 * 战斗围绕双方交锋逐步推进紧张局势；以「致远舰撞向吉野号」收尾。
 * 所以：对照卡读 `rows`，逐阶段读 `phases`，结算读 `finale`，三者缺一不可。
 */
export interface ShipDuelDef {
  title: string;
  subtitle: string;
  ours: ShipSpecDef;
  enemy: ShipSpecDef;
  rows: ShipCompareRow[];
  /** 结论行，用红色强调 */
  gap: string;
  phases: ShipDuelPhase[];
  finale: ShipFinaleDef;
}

/**
 * 战斗开场卡的文案。全部来自节点数据，改内容不动代码。
 *
 * 为什么要单列一个结构：老师评审时第一眼要看到「什么时候、在哪、对面多少人」，
 * 这是党史题材的知识点入口，不是装饰。
 */
export interface BannerDef {
  /** 精确到月，例如「1841 年 2 月」 */
  time: string;
  /**
   * **事件名**（v3.21）：写清「这一仗是什么事」，包含关键人物 / 阵营 / 冲突 / 历史节点，
   * 例如「天王洪秀全 vs 东王杨秀清」「金田起义 · 拜上帝会团营」。
   *
   * 甲方原话：「不要[只]说地点，给我写上事件名称，有信息量」——只写「天京 · 天王府」
   * 时玩家分不出天京事变的三段各是哪一段。卡片上它排在时间下面当第二行大字，
   * 地点退成第三行小字。文案要短（`tests/introCard.test.ts` 锁 ≤13em），否则折行。
   */
  event?: string;
  /** 地点，例如「虎门 · 威远炮台」 */
  place: string;
  /** 我方兵力/装备，例如「广东水师 · 岸炮 60 门」 */
  ours?: string;
  /** 对方兵力，例如「蒸汽炮舰 11 艘 · 陆军 2000 余人」 */
  enemy?: string;
  /** 背景图种类（现在只有程序化的海战背景，留位给美术图） */
  scene?: 'sea' | 'land';
  /**
   * 战力对比（甲方 m01507「开局要说明双方战力的差距」）。
   *
   * 这一段是**结论**，不是参数：谁打得到谁、谁的炮打不穿谁。
   * 所以不写成数字表，而是写成「打不穿 / 够不着」这种玩家一读就懂的句子，
   * 每个字符串一段，左端会画一条强调竖线和「敌我对比」小标题。
   */
  power?: PowerCompareDef;
}

/** 开局战力对比块。`gap` 是可选的「差距」结论，单独一行，用红色强调。 */
export interface PowerCompareDef {
  /** 小标题，默认「战力对比」 */
  title?: string;
  /** 我方，例如「我：岸炮 60 门，打的是打好几年、停着的旧式兵船」 */
  ours: string;
  /** 敌方，例如「敌：蒸汽炮舰 10 余艘，铁壳船身，舰炮射程与我的炮台相当」 */
  enemy: string;
  /** 结论行，例如「差距：它的炮够得着我，我的炮够不着它的要害。」 */
  gap?: string;
  /**
   * 「这一仗的分量」：可选的一行灰色小字，排在结论行下面。
   *
   * 用来交代**意义与影响**（这一战后来怎么了、改变了什么），不讲参数。
   * 12px 灰字、层级比结论行低，读作补白而不是第二条结论；命中不了的战役可以不写。
   * 例：「此后十四年，战火燃遍十八省，清廷再未安稳。」
   */
  impact?: string;
}

/* ============ 7.2.6 maps/map_*.json ============ */

export interface MapLayer {
  name: string;
  data: number[][];
  collidable: boolean;
}

export interface MapDef {
  id: string;
  width: number;
  height: number;
  tileset: string;
  /** 瓦片号 → 颜色的映射（占位美术阶段使用；接入图集后替换为帧索引） */
  tile_colors: Record<string, string>;
  /**
   * 瓦片号 → 材质（海/沙/石/木/素色），覆盖按颜色推断的结果（v3.22 起真的会读）。
   *
   * 用途是「同一套色号里个别瓦片要单独说清材质」——例如某块蓝是浅滩不是深海、
   * 某块灰是木栈道不是石头。写了只影响这一张图；不写就走 `tileStyleOfHex` 的色阶。
   * 注：装图集（`tileset` 能加载）的地图地面由拼版帧绘制，这里只影响
   * 「是不是水（能不能走）」与图集缺失时的回落绘制。
   */
  tile_styles?: Record<string, TileStyle>;
  layers: MapLayer[];
  /** 出生点（格坐标） */
  spawn: { x: number; y: number };
  /** 传送点：走到即触发节点 */
  triggers: MapTrigger[];
  /** 可交互物：拾取、交付、NPC、出口 */
  objects: MapObject[];
  /**
   * 顶部几行不画地面，改叠一条远景（天空 + 海 + 敌舰剪影）。
   * 战斗地图用：那几行本来就是实心墙，玩家站不上去，拿来当「炮台外的海面」。
   */
  sky_rows?: number;
  /**
   * 战场残破化：地表加弹坑、血迹、尸骸、碎木与裂痕。
   * 只在「打烂了的战场」用（虎门炮台、码头攻坚），村道/长廊别开。
   */
  battle_scars?: boolean;
  /**
   * 场景专属的地面装饰 id（v3.28）：只往烘好的地面纹理上画纯背景细节，
   * **不登记碰撞、不进交互列表**。当前只有虎门销烟图用 `humen_opium`，
   * 数据见 `core/humenDecor.ts`、绘制见 `gfx/HumenDecor.ts`。
   */
  scene_decor?: string;
  /**
   * Boss 的固定落点（格坐标，取格心）。
   *
   * 默认算法是「地图右端 −100px」，对炮台那种整片可走的图够用；
   * 海战图的可走区只有中间一条甲板，右边全是海，按默认算法敌舰会停在
   * 离甲板 90 多像素的水面上，玩家近战（60px）根本够不着。
   * 填了这个字段就按它落点，未填继续走旧算法——其它地图零影响。
   */
  boss_anchor?: { x: number; y: number };
}

/** 地图上的可交互物（拾取箱、销烟池、出口等） */
export interface MapObject {
  id: string;
  kind: 'pickup' | 'deposit' | 'npc' | 'exit' | 'prop';
  /** 格坐标 */
  x: number;
  y: number;
  /** 交互按钮旁的提示文字 */
  label: string;
  color?: string;
  /** 交互后播放的对话块 */
  dialogue_ref?: string;
  /** 交互后触发的节点 */
  node_ref?: string;
  /**
   * 任意附加标记。
   * `pickup` 用 `crate`；`prop` 的围观百姓用 `door_0` … `door_4`，指向 `public/art/crowd/`。
   */
  payload?: string;
}

export interface MapTrigger {
  id: string;
  /** 格坐标矩形区域 */
  x: number;
  y: number;
  w: number;
  h: number;
  node_ref: string;
  once?: boolean;
}

/* ============ 7.2.7 dialogues/dlg_chXX.json ============ */

export interface DialogueAction {
  type: 'spawn' | 'knowledge' | 'flag' | 'bgm' | 'end';
  item?: string;
  value?: string | number;
}

export interface DialogueLine {
  text: string;
  /** 逐句说话人（v1.8.7）：不写则继承 `DialogueBlock.speaker`。同一段里多人对话靠它标归属。 */
  speaker?: string;
  emotion?: string;
  action?: DialogueAction;
  next?: string;
  branch?: {
    prompt: string;
    options: { label: string; next: string }[];
  };
}

export interface DialogueBlock {
  id: string;
  /** 默认说话人；逐句可用 `lines[].speaker` 覆盖 */
  speaker: string;
  /** 本段参与对话的全部人物 id，顺序按首次出场；场景清单与测试据此校验「谁在场」 */
  participants?: string[];
  lines: DialogueLine[];
}

/* ============ 7.2.8 enemies/enemies_chXX.json ============ */

export interface AiParams {
  detect_radius: number;
  attack_range: number;
  attack_windup_ms: number;
  attack_cooldown_ms: number;
  /**
   * 光环增益（郭富准将这类「指挥官」单位）：身边 radius 内的友军攻击力 +atk_pct%。
   * 只有存活的光环持有者才生效，死了立刻失效 —— 先打指挥官是有回报的打法。
   */
  aura?: { radius: number; atk_pct: number; def_pct?: number };
  /**
   * 行为原型（v4.0）。缺省按 tier 走老行为：近战贴脸挥砍 / 远程站桩射击。
   *
   *   - `shield` 盾兵：正面来的伤害大幅减免，要绕到背后或用重击破盾；
   *   - `bomber` 爆破手：贴身后长前摇自爆，前摇期间被打断就哑火；
   *   - `sniper` 狙击手：超长前摇 + 红线预警，单发高伤；
   *   - `banner` 旗手：不打人，但给周围友军攻防双光环，必须先杀。
   *
   * 判据只看这个字段，不看 id —— 换一套贴图不用改代码。
   */
  behavior?: 'shield' | 'bomber' | 'sniper' | 'banner';
  /** 盾兵：盾牌能正面挡几下（缺省 5），挡完碎盾并硬直 */
  shield_charges?: number;
  /** 爆破手：引信时长（ms，缺省 900）与爆炸半径（px，缺省 44） */
  fuse_ms?: number;
  explode_radius?: number;
  /** 狙击手：单发伤害倍率（缺省 2.2） */
  snipe_mult?: number;
}

/**
 * Boss 招式种类（v4.0）。语义与默认参数见 `core/bossMoves.ts`。
 * 旧数据里的 `broadside / landing_boat / ram` 由 `resolveBossMove()` 映射，
 * 所以 `boss_phases[].attacks` 的类型仍然是 `string[]`。
 */
export type BossMoveKind =
  | 'volley'
  | 'line'
  | 'ring'
  | 'rain'
  | 'salvo'
  | 'summon'
  | 'charge'
  | 'enrage'
  | 'snipe';

/** 某个 Boss 对某一招的参数覆盖（enemies/*.json → boss_moves） */
export interface BossMoveDef {
  /** 招式显示名，播报在战斗字幕上。不写就用通用名 */
  name?: string;
  /** 发数（弹幕 / 落弹 / 援兵数量） */
  count?: number;
  /** 扇面角度（volley / rain） */
  spread_deg?: number;
  /** 伤害倍率，缺省 1 */
  dmg_mult?: number;
}

/** Boss 的战场台词（enemies/*.json → barks） */
export interface EnemyBarks {
  /** 登场 */
  enter?: string;
  /** 每次转阶段各一句，下标 = 阶段号（0 是第一阶段，一般留空） */
  phase?: string[];
  /** 倒下 */
  death?: string;
}

export interface BossPhase {
  hp_pct: [number, number];
  attacks: string[];
  adds: string | null;
  weakpoint: boolean;
}

export type EnemyTier = 'mob' | 'standard' | 'ranged' | 'elite' | 'boss';

export interface EnemyDef {
  id: string;
  name: string;
  tier: EnemyTier;
  hp_base: number;
  atk_base: number;
  def_base: number;
  spd: number;
  ai_params: AiParams;
  frames: number;
  atlas: string;
  boss_phases: BossPhase[] | null;
  /** 占位美术：主色与体型（像素） */
  color?: string;
  size?: { w: number; h: number };
  /** 占位形体：'ship' 画成铁壳蒸汽炮舰（英军 Boss），缺省人形 */
  body?: 'human' | 'ship';
  /**
   * `body:'ship'` 时用哪套 6 帧贴图。`'yoshino'` = 第三幕日舰吉野号，
   * 缺省 / `'steamfrigate'` = 第一幕英军蒸汽炮舰。两套都是 96×48、都走 SHIP_FRAME，
   * 没登记时一律回落英舰帧，保证老存档与老数据行为不变。
   * 我方致远舰不是敌人，不在这里登记（见 `NodeDef.ship_duel`）。
   */
  ship_art?: 'steamfrigate' | 'yoshino';
  /**
   * 半血剧情杀（甲方：军舰半血时全屏打击，伤害 = 角色血量的三倍，必死）。
   *
   * 只在 `tier === 'boss'` 的敌人上生效。写了 `true` 的 Boss 血量跌破一半时，
   * 场景会放一次全屏打击并强制战败——这是剧情节点，不是「数值太狠」的意外。
   * 文案也在数据里，`{hp}` 会被替换成角色当前最大生命值。
   */
  final_strike?: FinalStrikeDef;
  /**
   * 招式参数覆盖（v4.0）：键是 `boss_phases[].attacks` 里的**原始写法**，
   * 值是这一招的名字与数值。不写就全走 `core/bossMoves.ts` 的默认值。
   */
  boss_moves?: Record<string, BossMoveDef>;
  /** 战场台词（登场 / 转阶段 / 倒下）。见 `EnemyBarks` */
  barks?: EnemyBarks;
}

/** 半血必杀的参数（enemies/*.json → final_strike） */
export interface FinalStrikeDef {
  /** 演出前的那句预警（显示在屏幕中央的横幅上） */
  warn: string;
  /** 命中后的一句台词/说明，跟战败卡一起读 */
  hit_line: string;
  /** 伤害 = 角色最大生命 × 这个倍率（甲方要求 3） */
  hp_mult: number;
  /** 预警时长（ms）：这段时间世界冻结，玩家只能看着 */
  warn_ms: number;
}

/* ============ 7.2.9 equipment/items_base.json ============ */

export type Slot = 'weapon' | 'head' | 'body' | 'legs' | 'accessory';
export type Quality = 'white' | 'blue' | 'purple';

export interface ItemBase {
  id: string;
  slot: Slot;
  quality: Quality;
  name: string;
  stat: 'atk' | 'def' | 'hp' | 'spd';
  base_value: number;
  quality_multiplier: number;
  source: 'drop' | 'quest' | 'first_clear';
  flavor: string;
  /**
   * 可选：这件武器装备对应 config.json 里的 WeaponDef id。
   * 装备上它后进关卡会真的换手上的武器（射程 / 攻速 / 倍率 / 颜色）。
   * 老存档与没有该字段的模板一律不触发，行为与改动前一致。
   */
  weapon_ref?: string;
}

/** 背包中的一件实体装备 */
export interface ItemInstance {
  uid: string;
  base_id: string;
  slot: Slot;
  quality: Quality;
  name: string;
  stat: string;
  value: number;
  enhance: number;
  affixes: { id: string; value: number }[];
  /** 由 ItemBase.weapon_ref 透传；老存档里不存在该字段 */
  weapon_ref?: string;
}

/* ============ 7.2.10 equipment/drops.json ============ */

export interface DropRule {
  source_type: EnemyTier;
  drop_chance: number;
  slot_weights: Record<Slot, number>;
  quality_weights: Record<Quality, number>;
}

export interface DropTable {
  rules: DropRule[];
  level_coeff: number;
  pity: { threshold: number; boost: number };
}

/* ============ 7.2.11 knowledge ============ */

export interface KnowledgeCard {
  id: string;
  chapter_id: string;
  title: string;
  summary: string;
  detail: string;
  source: string;
  tags: string[];
  links: string[];
  hidden: boolean;
  unlock_hint: string | null;
}

/* ============ 7.2.12 quiz ============ */

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  knowledge_ref: string;
}

export interface QuizDef {
  id: string;
  chapter_id: string;
  pool: QuizQuestion[];
}

/* ============ 7.2.13 config.json ============ */

export interface BalanceConfig {
  exp_curve: { base: number; slope: number };
  hp_formula: { base: number; per_level: number };
  atk_formula: { base: number; per_level: number };
  def_formula: { base: number; per_level: number };
  damage: {
    random_min: number;
    random_max: number;
    def_factor: number;
    boss_weakpoint_mult: number;
    level_suppress_threshold: number;
    level_suppress_def_factor: number;
  };
  /**
   * 玩家出手的整体倍率（config.json → player_damage_mult，甲方要求「我方攻击减半」= 0.5）。
   *
   * 只乘玩家这一侧，敌人打玩家的伤害不动：这样「我方打不动、对方打得狠」的战力差距
   * 是数据里一句话就能调的，不用挨个改武器倍率。缺省按 1 处理（老存档/旧配置不会变弱）。
   */
  player_damage_mult?: number;
  dodge: { invincible_ms: number; cooldown_ms: number; distance_px: number };
  level_coeff: { base: number; per_level: number };
  weapons: Record<string, WeaponDef>;
  enemy_tiers: Record<EnemyTier, { hp: number; atk: number; def: number }>;
  affixes: { id: string; name: string; min: number; max: number; weight: number }[];
  quality_multiplier: Record<Quality, number>;
  knowledge: { bonus_per_10: number; bonus_cap: number };
  combat_feedback: {
    flash_ms: number;
    knockback_melee: number;
    knockback_ranged: number;
    screenshake_amp: number;
  };
  /** 主动技能配置（按钮触发，纯数值，逻辑在 core/cannon.ts） */
  skills?: { humen_cannon: CannonParams };
  /** 波次强化数值；缺省时 core/waveUpgrade.ts 用 DEFAULT_WAVE_UPGRADE_TUNING 兜底 */
  wave_upgrade?: WaveUpgradeTuning;
  /**
   * 波次强度递增（`config.json → wave_scale`）。
   * 玩家每清一波就三选一强化，敌人不跟着涨就会「越打越轻松」；
   * 缺省时 core/balance.ts 用 DEFAULT_WAVE_SCALE 兜底（老配置行为不变）。
   */
  wave_scale?: WaveScaleTuning;
  /**
   * 敌人整体压迫感（`config.json → enemy_pressure`，v3.25）。
   * 玩家弹幕分成两档之后，敌人一侧同步加压：更多兵、打得更快、更疼、更硬。
   * 缺省时 core/balance.ts 用 DEFAULT_ENEMY_PRESSURE 兜底。
   */
  enemy_pressure?: EnemyPressureTuning;
  /**
   * 敌方远程弹幕密度（`config.json → enemy_volley`，v3.38）。
   * 缺省时 core/enemyVolley.ts 用 DEFAULT_ENEMY_VOLLEY 兜底（旧版单发行为不变）。
   */
  enemy_volley?: EnemyVolleyTuning;
  ui: {
    dialog_speed: number;
    text_chars_per_line: number;
    max_lines: number;
    /** 说话人 id → 立绘相对路径（相对 data 根）。缺省则对话框显示空头像框 */
    portraits?: Record<string, string>;
  };
}

/**
 * 【虎门重炮】参数（config.json → skills.humen_cannon）。
 * 设计意图来自老师给的第一章要求：一发带走小兵、重伤精英但不秒杀、对军舰几乎无效。
 */
export interface CannonParams {
  id: string;
  name: string;
  cooldown_ms: number;
  range_px: number;
  splash_px: number;
  /** 这些 tier 的敌人被直接打死（mob / standard） */
  kill_tiers: EnemyTier[];
  /** 精英按最大生命值扣这个百分比，且永远不致死 */
  elite_hp_pct: number;
  /** Boss 按最大生命值扣这个百分比（船体太厚） */
  boss_hp_pct: number;
  misfire_chance_pct: number;
  misfire_self_pct: number;
  desc: string;
}

export interface WeaponDef {
  id: string;
  name: string;
  mult: number;
  attacks_per_sec: number;
  range: number;
  pierce: number;
  /** 近战扇形角度（远程为 0） */
  arc_deg: number;
  /** 弹匣容量（机枪），0 表示无弹药限制 */
  magazine: number;
  reload_ms: number;
  projectile_speed: number;
}

/**
 * 波次强化数值（`config.json → wave_upgrade`）。
 *
 * 一张表同时管弓与近战，是为了让两类的等级上限、攻速曲线、重置规则
 * 永远来自同一处；`max_picks` 是 `core/waveUpgrade.ts` 里 2+3+1 的镜像，
 * 单测会断言两者一致，防止只改了一边。
 */
export interface WaveUpgradeTuning {
  /** 一关内最多可选次数（两类相同） */
  max_picks: number;
  /** 火线每级的攻速加成（两类相同） */
  haste_per_level: number;
  volley: {
    /** 相邻两行箭矢的垂直偏移 */
    spread_px: number;
    /** 齐射每多一行，单发伤害的补偿倍率 */
    damage_per_row: number;
  };
  melee: {
    /** 横扫每多一档，扇形角度的放大倍率 */
    sweep_arc_per_row: number;
    /** 破甲满级时的挥砍伤害加成 */
    cleave_damage: number;
    /* v1.8 老游戏近战进化迁移：以下字段可选，缺省由 meleeEvolutionTuning() 补默认值 */
    /** 刃锋延展每级的攻击距离倍率 */
    reach_per_level?: number;
    reach_max_level?: number;
    /** 背袭之刃后方扇形的角度比例 */
    rear_arc_scale?: number;
    /** 横扫倍率到这个阈值时，背袭+横扫升级为近似全向命中 */
    omni_sweep_threshold?: number;
    /** 回旋斩每隔几刀触发一次 */
    spin_every?: number;
    wave_speed?: number;
    /** 剑气伤害相对武器伤害的倍率 */
    wave_damage?: number;
    wave_pierce?: number;
    wave_life?: number;
    knockback_bonus?: number;
    stun_ms?: number;
    leech_per_hit?: number;
  };
}

/**
 * 波次强度递增（`config.json → wave_scale`）。
 *
 * 为什么需要它：`wave_upgrade` 让玩家每清一波就变强（齐射多一行、攻速 +8% …），
 * 而敌人属性只跟**关卡等级**走，同一关里四波兵一模一样——后半程就成了砍瓜切菜。
 * 这里按 0 起的波次序号线性加一点基准属性，让「越往后越硬」和「越往后越强」同步。
 *
 * 第 1 波（序号 0）**恒等于 ×1**，所以老配置 / 老存档的手感一个字节都不变。
 */
export interface WaveScaleTuning {
  /** 每推进一波，HP 增加的比例（线性叠加，不乘方） */
  hp_per_wave: number;
  /** 每推进一波，攻击力增加的比例 */
  atk_per_wave: number;
  /** 每推进一波，防御力增加的比例（减伤项，通常远小于 HP） */
  def_per_wave: number;
  /** 最多计到第几波（序号上限）；波数再多的副本也不会无限叠 */
  max_waves: number;
}

/* ============ 敌人整体加压（v3.25） ============ */

/**
 * 敌人压迫感总开关（`config.json → enemy_pressure`）。
 *
 * 与 `wave_scale` 的区别：`wave_scale` 是「同一关里越往后越硬」，这里是
 * **整场战役统一抬一档**（数量 / 攻击间隔 / 攻击力 / 生命），用来对冲我方弹幕
 * 两档化之后前期的「太软」。所有倍率都以 1 为原值，缺字段按 1 处理。
 *
 * 只作用于**战役战斗**（`mode==='combat'` 且非副本）；护送与副本不加压，
 * Boss 也不加压（它的基准已是精英 ×6.7）。
 */
export interface EnemyPressureTuning {
  /** 生命倍率（1 = 原样） */
  hp_mult: number;
  /** 攻击力倍率（近战掉血与远程弹都读它） */
  atk_mult: number;
  /** 攻击频率倍率：>1 = 打得更勤（前摇与冷却都除以它，各有 60ms 下限） */
  attack_speed_mult: number;
  /** 每波每组的生成数量倍率（向上取整，至少 1 个） */
  count_mult: number;
}

/**
 * 敌方远程弹幕密度（`config.json → enemy_volley`，v3.38）。
 *
 * 单发红点看着「弹幕少」，改成一次平行多发；每发伤害按 `damage_scale` 收敛，
 * 所以总伤害是 `shots × damage_scale`（默认 2×0.72 = 1.44 倍），不是简单翻倍。
 */
export interface EnemyVolleyTuning {
  /** 每次出手发射的弹数（1 = 旧版单发） */
  shots: number;
  /** 相邻两发在垂直于飞行方向上的偏移（px） */
  spread_px: number;
  /** 每发伤害相对敌人原始攻击的倍率 */
  damage_scale: number;
  /** 弹速（px/s） */
  speed: number;
}

/* ============ 副本（可重复刷） ============ */

export interface DungeonSpawn {
  enemy: string;
  count: number;
  spawn: string;
}

export interface DungeonWave {
  spawns: DungeonSpawn[];
}

export interface DungeonDef {
  id: string;
  name: string;
  chapter_id: string;
  /** 副本地图 */
  map_ref: string;
  /** 解锁条件：通关哪一幕（对应 achievements 里的 act_cleared_xxx） */
  unlock_act: string;
  recommended_level: number;
  desc: string;
  waves: DungeonWave[];
  boss: string | null;
  boss_extra?: string[];
  /** 本副本的品质权重（覆盖 drops.json 的通用值） */
  quality_weights: Record<Quality, number>;
  /** 首通必掉的独特装备 */
  unique_drop: string | null;
  /** 本场景参与对话的人物（v1.8.7） */
  participants?: string[];
  /** 首通开场对白；重复刷不再强制读台词 */
  intro_dialogue_ref?: string | null;
  /** 首通收尾对白；在结算面板之前播放 */
  outro_dialogue_ref?: string | null;
}

/** 单个副本的持久化进度 */
export interface DungeonState {
  /** 通关次数 */
  clears: number;
  /** 连续多少次没出紫装（用于保底） */
  missPurple: number;
}

/* ============ 6.8.2 存档 ============ */

export interface PlayerStats {
  level: number;
  exp: number;
  hp: number;
  atk: number;
  def: number;
}

/** 抉择对下一场战斗的修正（v4.0） */
export interface BattleModifier {
  /** 敌人数量倍率（1.3 = 多三成） */
  enemy_count_mult?: number;
  /** 敌人血量倍率 */
  enemy_hp_mult?: number;
  /** 我方攻击修正（百分比，+20 = 攻击 +20%） */
  player_atk_pct?: number;
  /** 我方防御修正（百分比） */
  player_def_pct?: number;
  /** 开战时的一行提示，让玩家看见「上次那个选择」的代价 */
  note?: string;
}

export interface SaveData {
  version: number;
  created: string;
  updated: string;
  player: PlayerStats;
  progress: {
    chapter: string;
    act: string;
    events: string[];
    nodes_done: string[];
    completion: Record<string, number>;
    /** 知识图谱里已连成的边（规范化键），跨会话保留 */
    graph?: string[];
    /**
     * 已经发过的一次性系统说明（`core/notice.ts` 的键）。
     *
     * 「教一次就够」的文案记在这里，保证同一个存档只出现一次；
     * 事件反馈（「破盾！」「冷却中」）不进这里，照旧每次都发。
     */
    notices?: string[];
    /**
     * 清王朝的「血条」：老师要求的第一段历史总线——每一次战败、每一条不平等条约都扣它。
     * 0–100，缺省 100；贯穿鸦片战争→太平天国→洋务运动→戊戌变法→辛亥革命。
     */
    dynasty?: number;
    /**
     * 太平军的「血条」：只在《太平天国运动》这一幕里生效（0–100，缺省 100）。
     *
     * 为什么要单开一条而不是复用 `dynasty`：这两条是**对立的**——天京事变里
     * 太平军自己人杀自己人，清王朝一点没掉；天京殉国时太平军归零，清王朝才掉。
     * 合成一条数字就说不清「谁在流血」。
     */
    taiping?: number;
  };
  equipment: Partial<Record<Slot, ItemInstance | null>>;
  inventory: ItemInstance[];
  bag: { slots: number; items: ItemInstance[] };
  /** 强化用零件，来自拆解装备与副本结算 */
  scrap: number;
  weapons: string[];
  /**
   * 玩家当前选定的武器（`config.json → weapons` 的 id），开局为 `wp_dao`。
   * **只有装备界面 / 战斗内背包能改**；剧情掉落与节点奖励只往 `weapons` 里解锁，不改这里。
   * v1.8 新增，老存档缺字段时由 `migrate()` 从武器槽补齐（见 `core/weaponSelection.ts`）。
   */
  selected_weapon?: string;
  skills: string[];
  knowledge: string[];
  quiz: Record<string, { best: number; passed: boolean }>;
  /**
   * 抉择留下的后果（v4.0）。
   *
   * 整改前 4 个抉择节点的「后果」只是一段说明文字，选哪个都不改任何东西，
   * 南京条约那个更是只有一个选项能点。现在选项可以挂真实后果：
   * 知识点立刻发、下一场战斗的敌我修正进这里排队，下一场战斗开打时兑现并清空。
   * **不写 `progress.dynasty`**：阵营血条的唯一真值是 `core/factionHealth.ts` 的配置推导。
   */
  choice_effects?: {
    /** 待兑现的下一场战斗修正 */
    pending?: BattleModifier;
    /** 已经做过的抉择（节点 id → 选项下标），保证重进节点不会重复生效 */
    made?: Record<string, number>;
  };
  /** 各副本的刷取进度与保底计数 */
  dungeons: Record<string, DungeonState>;
  achievements: string[];
  settings: {
    sound: number;
    music: number;
    rhythmSlow: boolean;
    colorblind: boolean;
  };
}