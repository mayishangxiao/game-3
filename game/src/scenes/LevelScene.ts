/**
 * LevelScene —— 关卡场景，由 nodes JSON 驱动，一个场景承载全部玩法类型。
 *
 * 本版实现两种模式（对应设计书第三章序章第一幕）：
 *   explore —— 虎门海滩：和 NPC 对话、搬鸦片箱、投入销烟池、前往炮台
 *   combat  —— 威远炮台：三波敌军 + Boss 蒸汽炮舰
 * 另外实现两种轻量节点：cutscene（过场对话）与 choice（抉择，必选回正）。
 */

import Phaser from 'phaser';
import { ART, BG_TEX, CHAR_H, CROWD_SCALE, CROWD_TEX, DEPTH, entityDepth, FIELD_H, FX_SETS, HUMEN_POOL, LQ_SHEET_TEX, MELEE_RANGE_MAX, NPC_ART, NPC_FOOT_OFFSET_Y, PALETTE, PLAYER_SHOT_FX, qualityStyleOf, PART_ART, PART_ART_ROOT, partKey, RENDER_SCALE, SCAR_TEX, SEA_SHEET_TEX, SEA_TILESET_ID, SHIP_TEX, SUNNY_GROUND_PROPS, SUNNY_PROPS, sunnyPropKey, TEX_CRATE, TILE, TP_SHEET_TEX, TP_TILESET_ID, UNIT_ART, VIEW_H, VIEW_W, YOSHINO_TEX, ZHIYUAN_TEX, type FxFramesSpec, type SunnyProp } from '../core/constants';
import { dataLoader, type ChapterBundle } from '../core/DataLoader';
import { HUMEN_DECOR_ID } from '../core/humenDecor';
import { startOpiumSmoke } from '../gfx/opiumSmoke';
import {
  rollQuality,
  rollSlot,
  computeDamage,
  effectiveStats,
  enemyStats,
  applyPressure,
  pressureCount,
  pressureDef,
  pressureOf,
  expToNext,
  applyExp,
  makeItemInstance,
  compareWithEquipped,
  formatStatDelta,
  statDeltaParts,
  waveScaleOf,
  type Rng,
} from '../core/balance';
import { bus, EV, emitBark, emitHud, emitObjective, emitSceneLabel, emitToast, getControlsVisible, getHudVisible, getWeaponBagVisible, setCannonVisible, setControlsVisible, setHudVisible, setInputEnabled, setWeaponBagVisible } from '../core/EventBus';
import {
  SWAP_REJECT_TEXT,
  canOpenWeaponBag,
  commitWeaponSwap,
  isCombatPlayable,
  listWeaponOptions,
  planWeaponSwap,
  rollbackWeaponSwap,
  type WeaponBagGate,
  type WeaponOption,
} from '../core/weaponSwap';
import { DEFEAT_TEXT } from '../core/defeat';
import { SHOT_UNLOCK_NODE, YANGWU_SHOT_TOAST, shotTuningFor } from '../core/playerShot';
import { TAIPING_MAX, TAIPING_NAME } from '../core/taiping';
import { dynastyAfterCleared, dynastyAtActEnd, dynastyAtActStart, dynastyPresetAt, finalDynastyDrop, taipingPresetAt, type FactionActDef } from '../core/factionHealth';
import {
  knockScale,
  nextBossShakeReadyAt,
  presenceOf,
  shouldBossShake,
} from '../core/combatPresence';
import { makePlayerShot, spawnHitSpark, spawnImpactBurst, spawnMuzzleFlash } from '../gfx/CombatFx';
import {
  CRIT_SHAKE_DURATION_MS,
  critShakeIntensity,
  nextCritShakeReadyAt,
  shouldCritShake,
} from '../core/critShake';
import { DefeatCinematic } from '../systems/DefeatCinematic';
import { controls } from '../systems/InputSystem';
import { DialogueBox } from '../systems/DialogueBox';
import { hideBark, hideDialogue, hideFloat, hideNotice, hideOverlay, hideTitle, hideToast, moveFloat, prefetchPortraits, showFloat, showNotice, showOverlay } from '../systems/DomUi';
import { MapRenderer } from '../gfx/MapRenderer';
import { backdropImage, horizonImage, HORIZON_H } from '../gfx/Backdrop';
import { INTRO_LAYOUT, introKindOf, type IntroKind } from '../core/introCard';
import {
  CARD_HINT_ARMED,
  CARD_HINT_IDLE,
  CARD_HINT_IDLE_CONT,
  CARD_SKIP_IDLE,
  CARD_SKIP_WINDOW_MS,
  tapCardSkip,
  type CardSkipState,
} from '../core/cardSkip';
import { introBackdropImage, introScrimImage } from '../gfx/IntroBackdrop';
import { applyBattleAtmosphere, atmosphereEnabled } from '../gfx/BattleAtmosphere';
import { isFootBlocked, nearestOpenPoint } from '../core/space';
import { canCompleteEscort } from '../core/escort';
import { resolveSelectedWeapon } from '../core/weaponSelection';
import {
  DEFAULT_WAVE_UPGRADE_TUNING,
  UpgradeBook,
  applyUpgrade,
  bonusPierce,
  cleaveDmgMult,
  describeNext,
  hasRearSlash,
  hasSpin,
  hasSwordWave,
  hasteMult,
  isOmniSlash,
  meleeEvolutionTuning,
  meleeHitArcs,
  meleeKnockbackBonus,
  meleeLeech,
  meleeReachMult,
  meleeStunMs,
  pickUpgradeChoices,
  shouldSpin,
  sweepArcMult,
  swordWaveOffsets,
  upgradeClass,
  upgradeDefs,
  upgradeSummary,
  upgradesExhausted,
  volleyOffsets,
  volleyRows,
  type UpgradeClass,
  type UpgradeId,
  type UpgradeState,
} from '../core/waveUpgrade';
import {
  canConfirm,
  cancelUpgrade,
  confirmUpgrade,
  emptySelection,
  selectUpgrade,
} from '../core/upgradeSelection';
import { CharacterRig } from '../gfx/CharacterRig';
import { Player } from '../entities/Player';
import { Enemy } from '../entities/Enemy';
import {
  MANAGE_LAYOUT,
  MANAGE_MONTHS,
  MONTHLY_POINTS,
  TRACK_MAX,
  allocTotal,
  createManageState,
  finalVerdict,
  managementTextLayout,
  settleMonth,
  validateAlloc,
  type ManageState,
  type ManageTrack,
  type TextBox,
} from '../core/management';
import { eraSkinOf, localizeEraText } from '../core/eraText';
import { addKnowledge, addToBag, markNodeDone, unlockWeapon } from '../core/SaveManager';
import {
  NOTICE_BLAST,
  NOTICE_COMBAT,
  NOTICE_CONTROLS,
  NOTICE_CRATE,
  NOTICE_YANGWU,
  dungeonNoticeKey,
  markNoticeSeen,
  noticeSeen,
} from '../core/notice';
import {
  DYNASTY_MAX,
  YANGWU_CANNON_TOAST,
  cannonDisplayName,
  cannonMisfireEnabled,
  cooldownSeconds,
  planCannonShot,
  within,
  type CannonTarget,
} from '../core/cannon';
import {
  getDungeonState,
  isPityReady,
  pityHint,
  pityWeights as dungeonPityWeights,
  recordDungeonClear,
  shouldGrantUnique,
} from '../core/dungeon';
import { isNpcInteractable, shouldPlayOutro } from '../core/sceneDialogue';
import { songIdOfAct } from '../core/bgm';
import { enemyVolleyOf, enemyVolleyOffsets } from '../core/enemyVolley';
import { audio } from '../systems/AudioKit';
import { bgm } from '../systems/Bgm';
import { getSave, persist, schedulePersist } from './BootScene';
import type {
  ActDef,
  BalanceConfig,
  BannerDef,
  BattleModifier,
  DialogueAction,
  DungeonDef,
  EnemyDef,
  EnemyTier,
  ItemInstance,
  MapObject,
  NodeDef,
  Quality,
  SaveData,
  ShipDuelDef,
  WaveUpgradeTuning,
  WeaponDef,
} from '../core/types';
import { FONT_UI } from '../gfx/TextStyle';
import { markPixel } from '../gfx/PixelArt';

/** 地图物件挂的附加显示对象：光晕/箱盖是矩形，NPC 脚下的影子是椭圆，箱子头顶的指引标是三角 */
type WorldExtra =
  | Phaser.GameObjects.Rectangle
  | Phaser.GameObjects.Image
  | Phaser.GameObjects.Ellipse
  | Phaser.GameObjects.Triangle;

interface LevelInit {
  actId: string;
  chapterId: string;
  startNode?: number;
  /** 进副本时不走幕节点，直接跑一段可重复的战斗 */
  dungeonId?: string;
}

/**
 * 演示版收到的伤害折扣。
 *
 * 甲方原话：「目前难度太大了，玩家撑不到军舰就结束了，没有体验感」。
 * 数值上只动「我方承受」这一侧，敌人血量/数量不动——这样胜负仍然由走位和开炮决定，
 * 但给了足够时间看清炮的分档伤害与军舰推进，演示时不会三分钟就结束。
 */
const DEMO_INCOMING_DAMAGE_MULT = 0.55;

/**
 * 玩家出手的整体倍率（甲方要求「我方角色攻击减半」）。
 *
 * 从 `config.json → player_damage_mult` 读，读不到按 1：数据文件是内容层，
 * 改这一头不用碰代码，也不会让老配置突然变弱。配置在 `create()` 的世界构建阶段同步进来，
 * 而所有出手判定都在 `update()` 之后，所以这里用模块级变量是安全的（见 `applyPlayerDamageMult`）。
 */
let PLAYER_DMG = 1;

/** 战斗内换武器面板一屏能放几行；超出的用 ↑↓ 滚动，不分页（少一层状态） */
const WEAPON_BAG_ROWS = 4;

/** 对白推进键（触屏点击另有 pointerdown 路径）：DialogueBox 的注释承诺 E/Enter，J/SPACE 与攻击键同义 */
const DIALOGUE_KEYS = ['keydown-E', 'keydown-ENTER', 'keydown-J', 'keydown-SPACE'] as const;

/** 把敌方伤害按演示倍率折一下，最少 1 点（不能因为折扣出现「打了不掉血」） */
function incoming(damage: number): number {
  return Math.max(1, Math.round(damage * DEMO_INCOMING_DAMAGE_MULT));
}

/**
 * 舰炮落点预警的参数（甲方 m12276：「系统提示落点让角色可以躲开」）。
 *
 * 为什么 `warnMs` 要 1000 而不是 400：玩家看到圈 → 判断方向 → 迈步，手机上还要按摇杆，
 * 800ms 以下实测「看懂了但走不出去」。1000ms 配合 46px 半径，横着走 2 格半就出圈。
 * `damageMult` 压在 1.15：一发躲不掉也不至于半血，连吃两发才会真的危险。
 */
const SALVO = {
  /** 预警圈半径（像素）：圈的边缘就是伤害边界，不看动画只看这一圈 */
  radiusPx: 46,
  /** 红圈收缩时长：这段时间里玩家都来得及走出去 */
  warnMs: 1000,
  /** 炮弹从上方落下的时长（视觉上必须有「掉下来」这一下，否则像凭空爆炸） */
  fallMs: 260,
  /** 炮弹起点在落点上方多少像素 */
  fallFromPx: 120,
  /** 一次齐射结束后多久才允许下一轮，避免两条预警叠在一起看不清 */
  recoverMs: 600,
  /** 预判弹打在玩家前方多少像素（冲着玩家移动方向偏，逼玩家改方向躲） */
  leadPx: 34,
  /** 落点伤害 = 敌攻 × 这个倍率 */
  damageMult: 1.15,
} as const;

/**
 * 读节点的战斗模板；没写 / 写错都回落 `waves`，老数据零影响。
 * 判据只看 `params.template`，不看节点 id —— 换关卡名不用改代码。
 */
function readTemplate(raw: unknown): 'waves' | 'defend' | 'breakout' | 'assassinate' {
  return raw === 'defend' || raw === 'breakout' || raw === 'assassinate' ? raw : 'waves';
}

interface Projectile {
  /** 我方弹体是三层矩形合成的 Container，敌弹是单个 Rectangle / 圆形 Arc；都只需 x/y/destroy */
  obj: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Container | Phaser.GameObjects.Arc;
  vx: number;
  vy: number;
  damage: number;
  fromPlayer: boolean;
  pierce: number;
  life: number;
  crit: boolean;
  /** v1.8 剑气：伤害不走「当前武器倍率」重算，直接按挥砍时算好的固定值结算 */
  dmgOverride?: number;
  /** 守点模式：这一发敌弹瞄的是阵地而不是玩家 */
  toPoint?: boolean;
}

interface FloorItem {
  /** 掉落物容器：底座方块 + 槽位形状标记（+ 紫装呼吸光）。x/y/destroy 与 Rectangle 一致 */
  obj: Phaser.GameObjects.Container;
  item: ItemInstance;
  /** 紫装专属呼吸光，销毁前要 killTweensOf，避免 tween 挂在已销毁对象上 */
  glow?: Phaser.GameObjects.Arc;
}

type Mode = 'explore' | 'combat' | 'cutscene' | 'choice' | 'escort' | 'management';

/** 护送目标：跟随玩家的太平军战士 */
interface Ally {
  rig: CharacterRig;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** 环形跟随的相对角度（弧度） */
  angle: number;
}

const rng: Rng = () => Math.random();

export class LevelScene extends Phaser.Scene {
  private bundle!: ChapterBundle;
  private act!: ActDef;
  /** 本章全部幕配置（预设血条的唯一数据源）；boot() 里加载，create() 里清空 */
  private chapterActs: FactionActDef[] = [];
  private cfg!: BalanceConfig;
  private save!: SaveData;
  private nodeIndex = 0;
  private node!: NodeDef;

  private map: MapRenderer | null = null;
  /** 虎门销烟池的常驻轻烟；每次重建世界先停旧的，SHUTDOWN 也停 */
  private stopOpiumSmoke: (() => void) | null = null;
  /**
   * 无地图节点（过场/抉择）身后的布景地图。`map_ref=null` 时没有 player/world，
   * 旧版只剩一片黑底；这里只铺瓦片，不建玩家、不刷敌人、不生成可交互物。
   * 与 `map` 互斥：任一节点开始都会先清掉它，且它的地面纹理自己负责回收
   * （MapRenderer.destroy 会 removeTexture），不会像孤儿地面那样盖住新关卡。
   */
  private cutsceneBackdrop: MapRenderer | null = null;
  private backdropBuildSeq = 0;
  /** 第三幕氛围层的对象。它们不进 worldObjects（否则会被当成可交互物），
   *  所以 buildWorld 重入时必须自己先销毁，不然每换一张图就多蒙一层黑。 */
  private atmosphereObjects: Phaser.GameObjects.GameObject[] = [];
  /** 地图顶带的远景条 + 它脚下的渐变暗影。同样不进 worldObjects，换图 / 收世界时自己清。 */
  private horizonParts: Phaser.GameObjects.GameObject[] = [];
  /** 关卡载入提示（「载入中……」）。只在数据拉取期间存在；用 this 持有引用，
   *  防止场景复用同一实例时并发 boot 留下孤儿文字，也便于 SHUTDOWN 兜底销毁。 */
  private loadingLabel: Phaser.GameObjects.Text | null = null;
  private player!: Player;
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private floorItems: FloorItem[] = [];
  private worldObjects: {
    def: MapObject;
    /** 主体：占位时是 Rectangle，正式美术到位后是 Image。两者都有 visible/x/y */
    rect: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image;
    label: Phaser.GameObjects.Text;
    /** 附加装饰（如箱盖高光、呼吸光晕），随主体一起显示/隐藏/销毁 */
    extra: WorldExtra[];
  }[] = [];

  private dialogue!: DialogueBox;
  private mode: Mode = 'explore';
  private nearObject: MapObject | null = null;
  private carrying = false;
  private cratesDelivered = 0;
  private crateTarget = 8;
  /**
   * 销烟这一幕的「先听林大人吩咐」闸门。
   *
   * 甲方要求：旁白先说完，林则徐不自动开口；玩家自己走过去点他，他才一次说完，
   * 说完才能搬箱子。所以箱子的交互被这道闸门挡住，而不是靠改对白数据糊过去。
   */
  /** 上一帧的玩家血量，只用来判断「这一帧挨打了」并放一声受伤音 */
  private lastHp = 0;
  private npcTalked = false;
  private npcTalkObjId: string | null = null;
  private npcDialogueRef: string | null = null;
  private npcMark: Phaser.GameObjects.Text | null = null;

  private waveIndex = -1;
  private wavePending = false;
  private bossSpawned = false;

  /* ---------- 关卡模板（v4.0） ---------- */

  /**
   * 本关的战斗模板。
   *
   * 整改前 11 场战斗全是「右侧刷 3~4 波 → 打 Boss」，打到第三幕就等于见完了全部关卡。
   * 现在按节点 `params.template` 分成四种：
   *   - `waves`      刷波次 + Boss（保留给大场面收尾战）
   *   - `defend`     守点：有一个要保护的目标，敌人会绕过你去打它
   *   - `breakout`   突围：限时从起点冲到终点，敌人从两侧不断合围，不必清场
   *   - `assassinate` 斩首：没有波次，开场就是 Boss，援军按节奏无限补
   * 没写就是 `waves`（老数据零影响）。
   */
  private template: 'waves' | 'defend' | 'breakout' | 'assassinate' = 'waves';
  /** 守点目标：血量、位置与显示对象 */
  private defendPoint: {
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    name: string;
    body: Phaser.GameObjects.Rectangle;
    barBg: Phaser.GameObjects.Rectangle;
    barFill: Phaser.GameObjects.Rectangle;
    label: Phaser.GameObjects.Text;
    /** 下一次允许播「阵地挨打」提示的时刻（节流，免得被围殴时刷屏） */
    toastAt: number;
  } | null = null;
  /** 突围：终点 x、剩余时间、下一次补兵的时钟 */
  private breakoutGoalX = 0;
  private breakoutLeftMs = 0;
  private breakoutTrickleAt = 0;
  /** 突围已补了多少批（两侧轮换用） */
  private breakoutSpawned = 0;
  /** 目标条上一次显示的秒数（只在变秒时重写 DOM，别每帧刷） */
  private breakoutShownSec = -1;
  /** `beginCombat()` 是否已经跑过：模板自己的节奏（倒计时 / 补兵）必须等开打才开始 */
  private combatStarted = false;
  private breakoutMarker: Phaser.GameObjects.Rectangle | null = null;
  /** 斩首：下一次补援军的时钟 */
  private reinforceAt = 0;
  /** 光环重算的节流时钟（旗手光环按位置生效，兵会走动，不能只在出怪 / 死亡时刷） */
  private auraTimer = 0;
  /** 上一次抉择留给这一场战斗的修正（打完即失效） */
  private battleMod: BattleModifier | null = null;
  /**
   * 本关的波次强化状态，按**武器实例**隔离（`core/waveUpgrade.ts` 的 `UpgradeBook`）。
   * **只在本关内有效**：`create()` 里 clear()，不写存档 —— 一旦落盘就要处理
   * SAVE_VERSION 迁移，收益不值得这个风险。
   *
   * 为什么不是全关一份：强化卡是「给手上这把武器」的。中途换刀 / 换弓时，
   * 不能把弓的齐射等级带到刀上，也不能因为某把武器满了级，就让换过来的另一把
   * 武器这一整关再也弹不出卡。
   */
  private readonly upgradeBook = new UpgradeBook();
  /** 本关近战挥砍计数（老游戏「回旋斩每 3 刀一次」）；换关清零，与强化状态同期。 */
  private meleeSwingCount = 0;
  /**
   * 暴击震屏的下一次可触发时刻（场景时钟 ms）。敌群里一次横扫/剑气能连出多个暴击，
   * 靠这个窗口把一串 shake 合并成一次轻震。重进关卡必须复位，否则新关第一次暴击会哑火。
   */
  private critShakeReadyAt = 0;
  /**
   * Boss 命中震屏的下一次可触发时刻（场景时钟 ms）。
   *
   * 只给 Boss 档用：Boss 战里武器一刀 400—500ms，横扫 / 剑气还会在几十毫秒里连出
   * 多次命中，每次都 `camera.shake()` 就会把 105ms 的震屏一遍遍续上，变成持续晃动。
   * 窗口（`BOSS_SHAKE_COALESCE_MS`）内的后续命中不再震镜头，顿帧 / 火花 / 音效照旧。
   * 重进关卡必须复位，否则新关第一次砍 Boss 会哑火。
   */
  private bossShakeReadyAt = 0;
  /**
   * 我方投射物命中的微震合并窗口：连射 / 三行齐射同一时刻打中多个目标只震一次。
   * 仍走 `playHitShake()` 唯一入口；重进关卡复位，免得新关第一发哑火。
   */
  private shotImpactShakeAt = 0;
  /** 强化数值来自 config.json；配置还没加载时用默认值兜底（与旧版弓数值逐字一致） */
  private upgradeTuning(): WaveUpgradeTuning {
    return this.cfg?.wave_upgrade ?? DEFAULT_WAVE_UPGRADE_TUNING;
  }
  /**
   * 旧探针 / 调试用的兼容视图：读写都落到「当前武器实例」，真值只在 upgradeBook 里。
   * 故意不加 `private`：这是给浏览器探针（`L.upgrades`）用的公开调试接口。
   */
  get upgrades(): UpgradeState {
    return this.currentUpgrades();
  }
  set upgrades(s: UpgradeState) {
    this.upgradeBook.set(this.upgradeKey(), s);
  }
  /** 强化选卡正在显示（期间世界冻结，复用 `pendingCardTap` 作为「有卡可点」信号） */
  private upgradeOpen = false;
  /**
   * 当前强化卡的交互句柄（v1.8.6「选中 → 确认」两步流程）。
   * `showUpgradeCard()` 里赋值、`finish()` 里清空；调试探针用它按索引选中 / 确认 / 取消，
   * 玩家路径走卡片 pointerdown 与确认按钮，不经过这里。
   * **`create()` 必须复位**：场景实例复用时，上一张卡的闭包会残留并指向已销毁的显示对象。
   */
  private upgradeCard: {
    choices: UpgradeId[];
    select: (id: UpgradeId) => void;
    confirm: () => boolean;
    cancel: () => void;
    selection: () => UpgradeId | null;
  } | null = null;
  /**
   * 清完这一波之后该不该弹强化卡。
   * 用标志位而不是每帧重算，是为了让「玩家点了跳过」只发生一次判定；
   * **注意**：某把武器满级不再把它永久置 false —— 换武器后另一把还没满级，
   * 下一波仍应能弹卡（满级判定在波次推进处按当前实例实时算）。
   */
  private pendingUpgrade = true;
  private nodeBusy = false;
  /** 城破演出（m06955）。演出结束自己销毁；重进关卡必须复位，否则镜头与 HUD 会卡在演出状态。 */
  private breachCinema: DefeatCinematic | null = null;
  /**
   * 节点切换期间为 true：startNode 里有 await（加载地图），Phaser 的 update 在这期间
   * 照常运行。不屏蔽的话，update 会拿着「上一幕的模式 + 上一幕的玩家坐标」再跑一遍
   * 完成判定，导致节点被连续跳过（天京经营幕曾因此整幕被跳掉）。
   * 由 startNode 的 try/finally 全程托管；nodeStartSeq 防止重入时旧的 finally 提前解锁。
   */
  private transitioning = false;
  private nodeStartSeq = 0;
  private enemyLevel = 1;
  private worldBuilt = false;
  /** 手动跟随的参数；null = 本幕不需要跟随（过场/经营） */
  private camFollow: { lerp: number } | null = null;
  private hudTimer = 0;
  /** 下一次允许弹「水太深」的时间戳：同一条提示不许每帧刷屏 */
  private waterHintAt = 0;
  /** 被弹回岸上时那句「水太深了」的节流（v4.2）：连续被弹回不该每帧念一遍 */
  private seaEjectHintAt = 0;

  /* 护送模式 */
  private allies: Ally[] = [];
  private escortGoalX = 0;
  private escortGoalMarker: Phaser.GameObjects.Rectangle | null = null;
  private escortStage = 0;
  private escortSurvivors = 0;
  /** 本幕初始护送人数：结算时战士可能已被 clearAllies 收走，不能拿 allies.length 当分母 */
  private escortTotal = 0;

  /* 经营模式 */
  private manage: ManageState | null = null;
  private manageAlloc: ManageTrack = { food: 2, troops: 2, morale: 2 };
  private manageUI: Phaser.GameObjects.Container | null = null;
  private manageFocus: keyof ManageTrack = 'food';

  /* 副本模式 */
  private dungeon: DungeonDef | null = null;
  private runDrops: ItemInstance[] = [];
  private dungeonResultOpen = false;
  /** 本趟副本是否已经播过收尾对白（「再刷一次」会重开一趟，须复位） */
  private dungeonOutroPlayed = false;
  /** 已播过收尾对白的节点 id：同一节点重试 / 二次结算不重复念一遍台词 */
  private outroPlayedFor: string | null = null;
  /** 已真正结算过的节点 id：多条完成路径撞在一起时只发一次奖励 */
  private settledNodeFor: string | null = null;
  /**
   * 已经播过「城破演出 + 血条卡」的节点 id（v4.2）。
   *
   * 天京殉国这类 `defeat_continues` 的节点有两条路都会走到血条演出：
   * 战败链（`playDefeatSequence` → `runDefeatCards`）已经完整演过一遍，
   * 结算时 `settleNode()` → `playNodeFactionDrop()` 又按 `taiping_after` 再演一遍。
   * 实拍确认玩家会连看两遍城破动画，第二遍还是错的文案（「天京事变」）、
   * 太平军血条再清零一次。这个标记让同一个节点只演一次。
   */
  private factionDropFor: string | null = null;
  /** 剧情关卡战败面板是否开着：开着时冻结世界更新，等玩家点「再试一次」 */
  private storyFailOpen = false;

  /* 战斗内换武器面板（设计书 4.3.8）：真值源仍是 save.equipment.weapon */
  private weaponBagOpen = false;
  private weaponBagPanel: Phaser.GameObjects.Container | null = null;
  private weaponBagOptions: WeaponOption[] = [];
  private weaponBagCursor = 0;
  private weaponBagScroll = 0;
  private weaponBagMessage = '';
  /** 开面板前的 HUD 显隐，关闭时按原值还原，不去猜别的流程设成了什么 */
  private weaponBagHudBefore = true;
  /** 面板专用键盘监听，关面板时逐个 off，避免 once 泄漏到下一场战斗 */
  private weaponBagKeys: Array<{ event: string; fn: () => void }> = [];
  /** 常驻的 B 键：开着面板时再按一次就是取消 */
  private readonly handleBagKey = (): void => {
    if (this.weaponBagOpen) this.closeWeaponBag('cancel');
    else this.openWeaponBag();
  };
  /**
   * 对白专用键盘推进。DialogueBox.show() 会 setInputEnabled(false)，
   * UIScene 的 InputSystem 于是连键盘都不再读（这是为了不让玩家边看台词边走动），
   * 所以「按 E/Enter 推进」不能寄希望于 controls.interactPressed——任何无地图过场
   * 都会把那条路径一起冻住。这里直接挂在场景键盘上，只在对话框真的开着时生效。
   * event.repeat 挡住长按自动连发，避免一口气把整段台词翻完。
   */
  private readonly handleDialogueKey = (event: KeyboardEvent): void => {
    if (event.repeat || !this.dialogue?.isActive) return;
    this.dialogue.advance();
  };

  /* 演示版：虎门重炮与清王朝血条 */
  private cannonCd = 0;
  /** 本次关卡是否已经输过（战败演出后继续推进，HUD 上标出来） */
  private defeated = false;
  /** 半血必杀是否正在演出（防止演出期间又被别的伤害源触发一次） */
  private finalStrikeRunning = false;
  /** 半血剧情杀的当前阶段（'none' | 'warn' | 'hit' | 'defeat'），只给探针与截图脚本读 */
  finalStrikeStage: 'none' | 'warn' | 'hit' | 'defeat' = 'none';
  /** 全屏卡片（战败/条约/牺牲）的「点击继续」回调；E2E 可直接调 tapCard() */
  private pendingCardTap: (() => void) | null = null;
  /** Boss 军舰：停在岸边原地开炮（m12276 之后它不再前压，见 `bossCharge`） */
  private bossShip: Enemy | null = null;
  /** 战斗开场情境卡开着时冻结世界（敌人在卡片后面动起来会看不到、白挨打） */
  private introOpen = false;
  /** 运行时可碰撞的「禁区」格子（"col,row"）。军舰不前压后恒为空，入口收敛在 `isSeaAt` */
  private seaTiles = new Set<string>();
  /** 站着围观百姓的格子（"col,row"）：挡人用的是这一集合，不是海面 */
  private crowdSolids = new Set<string>();
  /**
   * 围观百姓的 Image 句柄。
   *
   * 必须自己收：它们不进 `worldObjects`（进了就会变成可交互目标，能被「搬起」），
   * 也不归 `MapRenderer` 管（那是地形图层），所以换图时没有任何人替它们清场。
   * 第一版没记句柄，销烟池那 10 个百姓就跟着进了虎门炮台那张图，见 `buildWorld`。
   */
  private crowdSprites: Phaser.GameObjects.Image[] = [];
  /**
   * Sunny Land 静态布景的句柄（只画不登记，换图时同样要自己收）。
   *
   * 和 `crowdSprites` 是同一个坑：不走 `worldObjects` 的东西没人替它清场。
   * 销烟池的木箱 / 枯骨如果留在虎门炮台那张图的沙滩上，就是「上一关的道具跑过来」。
   */
  private propSprites: Array<{ name: SunnyProp; img: Phaser.GameObjects.Image }> = [];
  /**
   * `buildWorld` 的重入票号：只有票号最新的一次才有权往下建。
   * 见 `buildWorld` 里的注释——两次重叠的构建会让旧地图的纹理与贴图变成孤儿。
   */
  private worldBuildSeq = 0;
  /** 军舰前压的节拍（毫秒）与是否正在移动 */
  private shipTimer = 0;
  private shipMoving = false;
  /** 舰炮预警齐射正在播（一轮播完前不再起新的一轮，否则圈会叠成一片红） */
  private salvoActive = false;

  /**
   * 打击顿帧剩余（ms）。命中精英/Boss 时把世界冻结一拍再放开，
   * 是「这一下很重」最便宜也最有效的信号（见 `core/combatPresence.ts`）。
   * 只冻世界逻辑，tween 与相机震动照常走——否则震屏也会一起停住。
   */
  private hitStopMs = 0;

  /**
   * 已经死掉、还在播倒地/沉船动画的尸体。
   *
   * 这些实体**不在** `enemies` 里（`alive === false` 就不参与任何战斗判定），
   * 但显示对象要留到动画播完才 `destroy()`。v2.7 把倒地时长按档位拉开
   * （杂兵 220ms / 精英 420ms / Boss 900ms），如果死亡当帧就销毁，
   * 玩家只会看到「精英和杂兵一样瞬间消失」，这条分层等于没做。
   */
  private dyingEnemies: Enemy[] = [];

  /* v2.6 海战「双舰交锋」：只在带 `NodeDef.ship_duel` 的节点生效，其它关卡零影响 */
  /** 已播报过的交锋阶段下标，重进关卡清空 */
  private duelPhasesShown = new Set<number>();
  /** 撞舰收束只放一次（Boss 清空判定每帧都会命中） */
  private finalePlayed = false;
  /**
   * 撞舰演出阶段，只给探针与截图脚本读。
   * v3.36 起先播出发前的全屏齐射剧情杀：'barrage'（预警）→ 'strike'（落弹）→
   * 'charge'（致远冲刺）→ 'impact' → 'done'。旧探针只等 'impact'，不会受影响。
   */
  finaleStage: 'none' | 'barrage' | 'strike' | 'charge' | 'impact' | 'done' = 'none';
  /** 本次撞舰实际采用的冲刺时长（ms），给探针验证「不是 900ms 一闪而过」 */
  finaleChargeMs = 0;

  constructor() {
    super('Level');
  }

  /**
   * 正式美术在这里预加载：Boss 舰 6 帧、鸦片箱、两幅立绘、六个兵种四朝向、
   * 甲方给的全景海战图与远景条、12 张地面残破贴花。
   *
   * 为什么用 preload 而不是按需加载：舰船要在 create 里就决定「用贴图还是用矩形占位」，
   * 按需加载会让 Boss 出场那一帧先闪一下占位形体。所有图加起来不到 1 MB，
   * 且只在本场景首次进入时下载一次（纹理管理器全局缓存）。
   */
  preload(): void {
    // 太平天国篇章的 36 张 16×16 瓦片拼版（128×80，8 列）。
    // 必须放 preload：buildWorld 里 new MapRenderer() 是同步烘地面纹理的，
    // 等构造时再发起异步加载就已经画完了。缺图时 MapRenderer 自动回退程序化材质。
    if (!this.textures.exists(TP_SHEET_TEX)) this.load.image(TP_SHEET_TEX, ART.tpSheet);
    // 海战图集（8 列 × 4 行 = 128×64，24 块）：同样必须抢在 buildWorld 之前。
    // 两个 if 分开写——`textures.exists` 是纹理表查询，不是文件缓存查询，
    // 合并成一个条件会让「只有海图」的关卡误以为 tp 拼版也在。
    if (!this.textures.exists(SEA_SHEET_TEX)) this.load.image(SEA_SHEET_TEX, ART.seaSheet);
    // 晚清近代图集（8 列 × 5 行 = 128×80，36 块）：第三～五幕三张陆地地图共用。
    if (!this.textures.exists(LQ_SHEET_TEX)) this.load.image(LQ_SHEET_TEX, ART.lateQingSheet);
    ART.shipBossFrames.forEach((path, i) => {
      const key = SHIP_TEX[i] as string;
      if (!this.textures.exists(key)) this.load.image(key, path);
    });
    // 第三幕吉野号的 6 帧与英舰完全独立（日章旗 / 双烟囱 / 152mm 炮塔 / 11 门速射炮）。
    // 两套都要抢在 buildWorld 之前进纹理表，缺一套会静默回落成第一幕的英舰。
    ART.yoshinoFrames.forEach((path, i) => {
      const key = YOSHINO_TEX[i] as string;
      if (!this.textures.exists(key)) this.load.image(key, path);
    });
    // 我方致远舰 3 帧（完整 / 带伤 / 冲刺）：不是敌人，不走 Enemy 的帧状态机，
    // 只给双舰对照卡、战场远景与撞舰结算演出用。
    ART.zhiyuanFrames.forEach((path, i) => {
      const key = ZHIYUAN_TEX[i] as string;
      if (!this.textures.exists(key)) this.load.image(key, path);
    });
    if (!this.textures.exists(TEX_CRATE)) this.load.image(TEX_CRATE, ART.crate);
    // 立绘：config.json → ui.portraits 是**唯一登记处**。v1.9.0 起立绘由 DOM 层的
    // `#dom-dlg-portrait` 画（canvas 上的图会被半透明底板压暗），所以这里不进 Phaser 纹理表，
    // 只提前把图片塞进浏览器 HTTP 缓存，轮到谁说话都不会出现一帧空白。
    // 注意 preload 阶段 `this.cfg` 还没赋值（它在 create 里才拿），必须直接问 dataLoader。
    prefetchPortraits(dataLoader.getBalance().ui.portraits ?? {});
    // 围观百姓（6×12 像素小人，游戏里放大 3 倍）。缺图时 `spawnCrowd` 会退回暗色方块。
    Object.values(CROWD_TEX).forEach((key, i) => {
      if (!this.textures.exists(key)) this.load.image(key, `${ART.crowd}door_${i}.png`);
    });
    // 兵种小人贴图（24×32，四朝向）。名字约定 `${unit}_${facing}`，与 CharacterRig 的贴图模式一致；
    // 缺哪张就退回矩形小人，不会白屏。
    for (const [unit, base] of Object.entries(UNIT_ART)) {
      for (const facing of ['down', 'up', 'left', 'right']) {
        const key = `${unit}_${facing}`;
        if (!this.textures.exists(key)) this.load.image(key, `${base}_${facing}.png`);
      }
    }
    // 分件小人的五件套（头/身/臂/腿/兵器）。整张四朝向贴图仍然加载：
    // 分件缺哪张就整只退回整张 —— 甲方再出图时只补一件也不会白屏。
    for (const [unit, parts] of Object.entries(PART_ART)) {
      for (const facing of ['front', 'side'] as const) {
        for (const part of parts) {
          const key = partKey(unit, facing, part);
          if (!this.textures.exists(key)) {
            this.load.image(key, `${PART_ART_ROOT}/${unit}_${facing}_${part}.png`);
          }
        }
      }
    }
    // 甲方给的全景海战图（960×540 减半成 480×270）与从里面裁出来的远景条（480×64）。
    // 贴图没到位时 Backdrop 会退回程序化绘制，所以这里失败也不至于白屏。
    if (!this.textures.exists(BG_TEX.intro)) this.load.image(BG_TEX.intro, ART.bgSeaRed);
    if (!this.textures.exists(BG_TEX.horizon)) this.load.image(BG_TEX.horizon, ART.bgStripNight);
    if (!this.textures.exists(BG_TEX.horizonAlt)) this.load.image(BG_TEX.horizonAlt, ART.bgStripRed);
    // 甲方 m12276 的黄昏全景：远景条（战场顶带）+ 天空段（开场情境卡底图）
    if (!this.textures.exists(BG_TEX.horizonDusk)) {
      this.load.image(BG_TEX.horizonDusk, ART.bgStripDusk);
    }
    if (!this.textures.exists(BG_TEX.skyDusk)) this.load.image(BG_TEX.skyDusk, ART.bgSkyDusk);
    // 开场卡的五张几何风格底图（480×270，v3.11）：山村 / 城池 / 城破 / 胡同 / 衙门。
    // 任何一张缺图都会让 `introBackdropTexture()` 回落到程序剪影，所以加载失败不会白屏。
    for (const [key, path] of [
      [BG_TEX.introVillage, ART.bgIntroVillage],
      [BG_TEX.introCity, ART.bgIntroCity],
      [BG_TEX.introFall, ART.bgIntroFall],
      [BG_TEX.introAlley, ART.bgIntroAlley],
      [BG_TEX.introYamen, ART.bgIntroYamen],
    ] as const) {
      if (!this.textures.exists(key)) this.load.image(key, path);
    }
    // 1864 天京城破之战专用远景条（火光 / 浓烟 / 城墙）。只在 buildWorld 判定为
    // tp_act2 + sky_rows 的关卡使用；其它战斗关卡继续加载并使用 horizonDusk。
    if (!this.textures.exists(BG_TEX.horizonCityFall)) {
      this.load.image(BG_TEX.horizonCityFall, ART.bgStripTianjingFall);
    }
    // 第三幕洋务 / 甲午战时阴云远景条（铁甲舰 + 煤烟 + 火光）。
    // 只在 buildWorld 判定为第三幕 tp_sea 海战图时选用；缺图自动回退 dusk。
    if (!this.textures.exists(BG_TEX.horizonJiawu)) {
      this.load.image(BG_TEX.horizonJiawu, ART.bgStripJiawu);
    }
    // 地面残破贴花（弹坑 / 血泊 / 尸骸 / 碎砖），MapRenderer 把它们印进地面纹理
    SCAR_TEX.forEach((key, i) => {
      if (!this.textures.exists(key)) {
        this.load.image(key, `${ART.scars}scar_${String(i).padStart(2, '0')}.png`);
      }
    });
    // Sunny Land 场景道具（CC0）：给 `kind:'prop'` 的静态布景用。
    // 缺图时 `spawnSunnyProp` 不画任何东西（不画兜底方块——那个更误导），
    // 文件在不在由 `tests/art.test.ts` 兜。
    for (const name of Object.keys(SUNNY_PROPS) as SunnyProp[]) {
      const key = sunnyPropKey(name);
      if (!this.textures.exists(key)) this.load.image(key, `${ART.sunnyProps}${SUNNY_PROPS[name].file}`);
    }
    // 甲方给的炮火帧 + 从它派生的命中闪光 / 倒下烟散 / Boss 爆裂。
    // 全部走 FX_SETS：加一组特效只改 constants，不在场景里散落帧数和路径。
    // 缺图时 playFxFrames 直接返回，原有程序化火花 / 冲击波兜底，不会白屏。
    for (const set of Object.values(FX_SETS)) {
      for (let i = 0; i < set.frames; i++) {
        const key = `${set.key}_${i}`;
        if (!this.textures.exists(key)) {
          this.load.image(key, `${set.path}fx_${String(i).padStart(2, '0')}.png`);
        }
      }
    }
  }

  init(data: LevelInit): void {
    this.registry.set('levelInit', data);
  }

  create(): void {
    // 每通关一幕都会 scene.start('Level')，Phaser 重启场景时复用同一个实例、
    // 不重跑字段初始化，而上一轮的显示对象已被销毁。这里显式丢弃旧引用，
    // 避免后续访问已销毁的精灵（同类 bug 已在 HubScene 上出现过）。
    this.map = null;
    this.clearBackdrop();
    this.player = null as unknown as Player;
    this.camFollow = null;
    this.dialogue = null as unknown as DialogueBox;
    this.enemies = [];
    this.dyingEnemies = [];
    this.projectiles = [];
    this.floorItems = [];
    this.worldObjects = [];
    this.nodeIndex = 0;
    // 预设血条需要本章全部幕配置，重进关卡先清，等 boot() 重新加载
    this.chapterActs = [];
    // 强敌登场会短暂推镜（zoomTo），重进关卡必须归位——
    // 否则上一局停在推镜中途切场景，新一关整个世界会是放大的。
    // 归位目标是 RENDER_SCALE 而不是 1：后缓冲是超采样尺寸（480×270 × R），
    // 相机缩放 1 会让画面只占左上角 1/R²。v2.7 曾写成 1，实拍巡检当场看到画面缩成四分之一。
    this.cameras.main.setZoom(RENDER_SCALE);
    // 副本引用必须在这里清掉：create() 复用同一个实例，若上一轮刷过副本，
    // 这一轮的 boot() 会看到残留的 this.dungeon 而重开副本，正片节点根本不会进。
    this.dungeon = null;
    this.dungeonResultOpen = false;
    // 开场情境卡也是「闸门」：上一轮若停在卡片上被重开，世界会永远冻结
    this.introOpen = false;
    this.cannonCd = 0;
    this.defeated = false;
    this.factionDropFor = null;
    this.storyFailOpen = false;
    this.finalStrikeStage = 'none';
    this.finalStrikeRunning = false;
    this.bossShip = null;
    this.duelPhasesShown.clear();
    this.finalePlayed = false;
    this.finaleStage = 'none';
    this.finaleChargeMs = 0;
    this.seaTiles.clear();
    this.shipTimer = 0;
    this.shipMoving = false;
    this.salvoActive = false;
    // 顿帧不跨局：上一局若停在重击的一拍上被重开，世界会一直冻着
    this.hitStopMs = 0;
    // 百姓句柄也要在重进关卡时清空：旧场景的 Image 已经随场景销毁，
    // 留着引用只会让 `buildWorld` 去 destroy 一堆已死的对象。
    this.crowdSprites = [];
    this.crowdSolids.clear();
    this.nearObject = null;
    this.carrying = false;
    this.cratesDelivered = 0;
    this.waveIndex = -1;
    this.wavePending = false;
    this.bossSpawned = false;
    // 波次强化只在本关内有效：重进关卡必须把**所有武器实例**一起清零，
    // 否则上一关刷满的三行齐射 / ×1.50 横扫会带过来
    this.upgradeBook.clear();
    this.meleeSwingCount = 0;
    this.critShakeReadyAt = 0;
    this.bossShakeReadyAt = 0;
    this.shotImpactShakeAt = 0;
    this.upgradeOpen = false;
    this.upgradeCard = null;
    this.pendingUpgrade = true;
    this.nodeBusy = false;
    // 同理：上一轮若在切节点的 await 里被打断，transitioning 会一直是 true，
    // 而 updateWorld() 开头正是 `if (this.transitioning) return;` —— 后果是波次不再推进、
    // 玩家也动不了（探针里表现为「清完第一波就永远等不到 Boss」）。
    this.transitioning = false;
    this.pendingCardTap = null;
    this.spawnedTotal = 0;
    this.hudTimer = 0;
    // 换武器面板不能跨关卡残留：显示对象随场景销毁，状态与全局开关必须自己复位
    this.weaponBagOpen = false;
    this.weaponBagPanel = null;
    this.weaponBagOptions = [];
    this.weaponBagCursor = 0;
    this.weaponBagScroll = 0;
    this.weaponBagMessage = '';
    this.weaponBagKeys = [];
    setWeaponBagVisible(false);

    void this.boot();

    // E2E / 探针用：把「敌人和地形」交出去，用来验证「小兵不会被打出地图」。
    // 甲方三次截图报这个 bug，光靠 cdp-e2e 的截图看不住，得能主动把敌人推到界外再观察。
    (window as unknown as { __dshLevel?: unknown }).__dshLevel = {
      /** 存活敌人的世界坐标（脚底） */
      enemies: () => this.enemies.filter((e) => e.alive).map((e, i) => ({ i, x: e.x, y: e.y, hp: e.hp })),
      /**
       * 场景布景的落位（E2E / 探针用）。
       *
       * 为什么要这个入口：`prop` 布景**只画不登记**，从 `worldObjects` 里查不到，
       * 截图之外没有任何办法断言「这格真的铺了块路牌而不是又回到 12×12 色块」。
       * `drawn:false` 就是贴图缺了（只在 `console.warn` 之外留痕）。
       *
       * 坐标是**世界坐标（脚底中心）**；纹理按 (0.5, 1) 锚点贴上去，所以屏幕位置不能直接当 x/y 用。
       */
      props: () =>
        this.propSprites
          .filter((p) => p.img.active)
          .map((p) => ({
            name: p.name,
            x: p.img.x,
            y: p.img.y,
            texture: p.img.texture.key,
            drawn: p.img.visible && p.img.alpha > 0,
          })),
      /** 全部敌人（含已死的），排查用 */
      allEnemies: () => this.enemies.map((e, i) => ({ i, x: e.x, y: e.y, alive: e.alive, hp: e.hp })),
      /** 地图尺寸与「这个坐标能不能站」 */
      map: () =>
        this.map
          ? {
              w: this.map.pixelWidth,
              h: this.map.pixelHeight,
              cols: this.map.def.width,
              rows: this.map.def.height,
            }
          : null,
      unsafe: (x: number, y: number) => this.enemySpotUnsafe(x, y),
      /**
       * 玩家当前位置（脚底中心）+ 格坐标（v3.22，走路审计探针用）。
       *
       * 「按着方向键不动」这类问题只能靠位置差判断，截图上分不出是卡住还是在原地抖。
       */
      playerAt: () =>
        this.player ? { x: this.player.rig.x, y: this.player.rig.y } : null,
      /** 这一格为什么挡人（null = 能走）：border / sky / water / data */
      blockReason: (gx: number, gy: number) => this.map?.blockReasonAtTile(gx, gy) ?? null,
      /** 开/关 F2 阻挡叠层，返回开关后的状态（探针验开关真的接到渲染上） */
      toggleBlockDebug: () => this.map?.toggleBlockDebug() ?? false,
      /** 这张图封掉了几个「四周被水围死的孤格」（v3.22 封口，正常是 0~2） */
      pocketsSealed: () => this.map?.pocketsSealed ?? 0,
      /** 排查用：中心 + 12×8 脚盒四角的完整判据（贴墙卡死就靠它区分） */
      footUnsafe: (x: number, y: number) => this.enemyFootUnsafe(x, y),
      /** 排查用：每个敌人的实时追击状态与卡住时长 */
      enemyStates: () =>
        this.enemies.map((e, i) => ({
          i,
          x: e.x,
          y: e.y,
          alive: e.alive,
          state: e.state,
          stuckMs: e.stuckTime,
        })),
      /** 排查用：碰撞格矩阵（'#' = 撞墙/海，'.' = 可站），一行一行的字符串 */
      grid: () => {
        const m = this.map;
        if (!m) return null;
        const cols = m.def.width;
        const rows = m.def.height;
        const solidRows: string[] = [];
        for (let gy = 0; gy < rows; gy++) {
          let s = '';
          for (let gx = 0; gx < cols; gx++) s += m.isSolidAtTile(gx, gy) ? '#' : '.';
          solidRows.push(s);
        }
        return { cols, rows, solidRows };
      },
      /** 排查用：从某点找最近空地的全过程（敌人被捞出界时用来定位「为什么找不到落点」） */
      traceLanding: (wx: number, wy: number) => {
        const m = this.map;
        if (!m) return null;
        const gx = Math.floor(wx / TILE);
        const gy = Math.floor(wy / TILE);
        const blocked = (cx: number, cy: number) => {
          if (this.isSeaAt(cx, cy)) return true;
          if (m.isSeaAtWorld(cx, cy)) return true;
          return m.isSolidAtTile(Math.floor(cx / TILE), Math.floor(cy / TILE));
        };
        const trail: unknown[] = [];
        for (let ring = 0; ring <= 16; ring++) {
          const cands: Array<[number, number]> = [];
          for (let d = -ring; d <= ring; d++) {
            cands.push([gx - ring, gy + d]);
            cands.push([gx + ring, gy + d]);
          }
          const hits = cands.map(([cx, cy]) => {
            const inMap = cx >= 0 && cy >= 0 && cx < m.def.width && cy < m.def.height;
            return { cx, cy, inMap, b: inMap ? blocked((cx + 0.5) * TILE, (cy + 0.5) * TILE) : null };
          });
          trail.push({ ring, open: hits.filter((h) => h.inMap && h.b === false) });
        }
        return { start: { wx, wy, gx, gy }, trail };
      },
      /** 强行把第 i 个敌人挪到 (x,y)，用来复现「被打出地图」 */
      teleport: (i: number, x: number, y: number) => {
        const e = this.enemies.filter((v) => v.alive)[i];
        if (!e) return false;
        e.teleportTo(x, y);
        return true;
      },
      /** 跑一次每帧兜底（探针等不到 update 时手动触发） */
      rescue: () => {
        this.rescueStrayEnemies();
        return this.enemies.filter((e) => e.alive).length;
      },
      // —— 波次强化（弓 + 近战，按武器实例隔离）的探查入口 ——
      /** 当前**武器实例**的强化状态 + 派生数值，探针据此断言「选完真的变了」 */
      upgrades: () => {
        const up = this.currentUpgrades();
        const cls = this.currentUpgradeClass();
        const tune = this.upgradeTuning();
        const info = this.debugWeaponInfo();
        return {
          ...up,
          rows: volleyRows(up),
          haste: hasteMult(up, tune),
          pierceBonus: bonusPierce(up),
          summary: upgradeSummary(up, cls, tune),
          cardOpen: this.upgradeOpen,
          weaponClass: cls,
          key: info.key,
          arcMult: info.arcMult,
          cleaveMult: info.cleaveMult,
        };
      },
      /** 直接塞一个强化状态（探针用；可用 key 指定别的武器实例） */
      setUpgrades: (patch: Partial<UpgradeState>, key?: string) => {
        const k = key ?? this.upgradeKey();
        return this.upgradeBook.set(k, { ...this.upgradeBook.get(k), ...patch });
      },
      /** 所有武器实例的状态快照：验「互不带走」与「换关全清」 */
      upgradeStates: () => this.upgradeBook.snapshot(),
      /** 手动整本清零（探针验重置，不必真 scene.restart） */
      resetUpgrades: () => {
        this.upgradeBook.clear();
        return true;
      },
      /**
       * E2E 快捷入口：一次 tap = 「选中第一项 + 确认」，等价于玩家完成一次决策。
       * 30+ 历史探针靠它推进波次；玩家路径（卡片 pointerdown / 确认按钮）不经过这里。
       */
      pickUpgrade: (i = 0) => {
        void i;
        this.pendingCardTap?.();
        return this.upgradeOpen;
      },
      /** v1.8.6 两步流程探针接口：按索引**只选中**，不生效、不结算、不关闭界面 */
      selectUpgrade: (i = 0) => {
        const id = this.upgradeCard?.choices[i];
        if (id) this.upgradeCard?.select(id);
        return this.upgradeCard?.selection() ?? null;
      },
      /** 确认当前明确选中的项；未选中时返回 false 且不生效 */
      confirmUpgrade: () => this.upgradeCard?.confirm() ?? false,
      /** 取消选择，界面保持打开 */
      cancelUpgrade: () => {
        this.upgradeCard?.cancel();
        return this.upgradeCard?.selection() ?? null;
      },
      /** 选中态 / 界面 / 已生效次数快照，供断言「点选不生效、确认才生效」 */
      upgradeSelection: () => ({
        selected: this.upgradeCard?.selection() ?? null,
        cardOpen: this.upgradeOpen,
        picked: this.currentUpgrades().picked,
        choices: this.upgradeCard?.choices ?? [],
      }),
      /** 当前武器实时参数（字段与 v1.6 `bowInfo` 兼容，旧探针不用改） */
      bowInfo: () => this.debugWeaponInfo(),
      weaponInfo: () => this.debugWeaponInfo(),
      /** v1.8 排查「开局选刀进局变弓」：解析器 / 手上武器 / 存档真值 / 解锁列表 一次给全 */
      selectedWeapon: () => ({
        resolved: this.selectedWeaponId(),
        inHand: this.player?.weapon?.id ?? null,
        saved: this.save?.selected_weapon ?? null,
        unlocked: [...(this.save?.weapons ?? [])],
        equippedRef: this.save?.equipment?.weapon?.weapon_ref ?? null,
      }),
      /** 清空当前存活敌人，直接推进到下一次波次判定（省得探针真打） */
      clearWave: () => {
        // 只翻 alive，**不要**自己 destroy rig：`clearDeadEnemies()` 会调 `e.destroy()`
        // 把 rig 一并销毁，先手动 destroy 再走一遍会抛「已销毁对象」的错
        for (const e of this.enemies) if (e.alive) e.alive = false;
        this.clearDeadEnemies();
        return this.waveIndex;
      },
      /** v3.25 弹幕档位：`base` = 未完成洋务升级（弹体小、伤害低），`strong` = 已完成 */
      shotTier: () => this.shotLook(),

      // —— 战斗内换武器（设计书 4.3.8）：E2E 不必模拟按键坐标，直接读状态 ——
      weaponBag: () => ({
        open: this.weaponBagOpen,
        message: this.weaponBagMessage,
        cursor: this.weaponBagCursor,
        options: this.weaponBagOptions.map((o) => ({
          id: o.id,
          name: o.name,
          weaponRef: o.weaponRef,
          available: o.available,
          current: o.current,
          reason: o.reason,
          deltaText: o.deltaText,
        })),
        weaponId: this.player?.weapon.id ?? null,
        weaponRange: this.player?.weapon.range ?? null,
        attacksPerSec: this.player?.weapon.attacks_per_sec ?? null,
        atk: this.player?.atk ?? null,
        hp: this.player?.hp ?? null,
        maxHp: this.player?.maxHp ?? null,
        alive: this.player?.alive ?? null,
        equippedUid: this.save?.equipment.weapon?.uid ?? null,
        bagUids: (this.save?.bag.items ?? []).filter((i) => i.slot === 'weapon').map((i) => i.uid),
        controlsVisible: getControlsVisible(),
        hudVisible: getHudVisible(),
        panelVisible: getWeaponBagVisible(),
        mode: this.mode,
        nodeBusy: this.nodeBusy,
      }),
      openWeaponBag: (): boolean => {
        this.openWeaponBag();
        return this.weaponBagOpen;
      },
      closeWeaponBag: (): boolean => {
        this.closeWeaponBag('cancel');
        return this.weaponBagOpen;
      },
      chooseWeapon: (id: string): boolean => {
        this.selectWeaponOption(id);
        return this.weaponBagOpen;
      },
      /** 模拟节点完成 / 副本结算置起的 nodeBusy，验证面板每帧兜底自动收起 */
      setNodeBusy: (v: boolean): boolean => {
        this.nodeBusy = v;
        return this.nodeBusy;
      },
    };
  }

  private async boot(): Promise<void> {
    const data = this.registry.get('levelInit') as LevelInit;
    this.cfg = dataLoader.getBalance();
    this.save = getSave();

    // DOM 层不吃 Phaser 的场景生命周期，进关卡第一件事是把上一屏没收干净的东西收掉：
    // 长廊的副本面板 + 底部四入口（#dom-overlay）、标题页大字、没关掉的对白框。
    // **必须放在第一个 await 之前**——手机上章节数据要下几百毫秒，这期间战役条已经画出来了，
    // 长廊的面板还叠在上面，甲方手机截图里的「文字重叠」就是这么来的。
    hideOverlay();
    hideDialogue();
    hideFloat();
    // 标题页的三行大字（含底部 WASD 提示）也是 DOM：不是从「开始游戏」进来的路径
    // （探针直跳、以后加选关菜单）不会经过 TitleScene 的 hideTitle()，会整块压在关卡上。
    hideTitle();
    // 甲方「我方攻击减半」：倍率来自内容层，缺省 1（旧配置不会突然变弱）
    PLAYER_DMG = this.cfg.player_damage_mult ?? 1;

    this.cameras.main.setBackgroundColor(PALETTE.ink);
    // 加载提示只在该次数据拉取期间存在：拉到数据就立刻销毁，绝不滞留到建图 / 开场对白 / 战斗里。
    // 否则若 startNode 构建期抛错、或场景在加载完成后（复用同一实例）被重启，原代码放在 startNode
    // 之后的 destroy 不会执行，画面中央就会一直挂着「载入中……」。
    // 用 this 持有引用：并发 boot 时先清掉上一轮的残留文字，SHUTDOWN 再兜底销毁一次。
    this.loadingLabel?.destroy();
    this.loadingLabel = this.add
      .text(VIEW_W / 2, VIEW_H / 2, '载入中……', {
        fontFamily: FONT_UI,
        fontSize: '11px',
        color: '#948DAB',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    try {
      this.bundle = await dataLoader.loadChapter(data.chapterId);
      // 预设血条要读「本章各幕的 dynasty_after」，不是读存档里的旧残值。
      // fetchJson 自带缓存，这里只会真正请求一次；副本也加载，HUD 才能和长廊同刻度。
      this.chapterActs = await Promise.all(
        this.bundle.meta.acts.map((id) => dataLoader.loadAct(id).catch(() => null)),
      ).then((list) => list.filter((a): a is ActDef => a !== null));
      if (data.dungeonId) {
        this.dungeon = await dataLoader.loadDungeon(data.dungeonId);
      } else {
        this.act = await dataLoader.loadAct(data.actId);
      }
    } catch (err) {
      this.loadingLabel.setText(`关卡数据加载失败\n${String(err)}`);
      this.loadingLabel = null;
      return;
    }

    // 数据已就绪，立即撤掉「载入中」——后面是建图 / 对白 / 波次，都不该再显示加载提示
    this.loadingLabel.destroy();
    this.loadingLabel = null;

    this.dialogue = new DialogueBox(this.cfg.ui.dialog_speed, this.cfg.ui.portraits ?? {});
    this.scene.launch('UI');

    // 离开关卡时同样得自己收 DOM：暂停菜单「回主菜单」经常是在对白没播完时走的，
    // 不收就会把整个对白框（含立绘）留在长廊/标题上，和场景里的字叠成一片。
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      // 兜底：任何异常路径下只要场景关闭，残留的「载入中」文字都必须清掉
      this.loadingLabel?.destroy();
      this.loadingLabel = null;
      // 地图纹理是按实例烘的，过场布景不跟着 Phaser 的显示列表自动回收
      this.clearBackdrop();
      this.stopOpiumSmoke?.();
      this.stopOpiumSmoke = null;
      // 面板可能在节点结算 / 暂停返回主菜单时还开着，先把全局界面状态还回去
      this.closeWeaponBag('auto');
      setWeaponBagVisible(false);
      bus.off(EV.OPEN_WEAPON_BAG, this.openWeaponBag, this);
      this.input.keyboard?.off('keydown-B', this.handleBagKey);
      for (const key of DIALOGUE_KEYS) this.input.keyboard?.off(key, this.handleDialogueKey);
      hideDialogue();
      hideFloat();
      hideOverlay();
    });

    // UIScene 的「背包」按钮与键盘 B 走同一条门禁；这里订阅而不是在 UIScene
    // 里直接操作 Level，保持两个场景之间只有 EventBus 这一条耦合线。
    bus.on(EV.OPEN_WEAPON_BAG, this.openWeaponBag, this);
    this.input.keyboard?.on('keydown-B', this.handleBagKey);
    for (const key of DIALOGUE_KEYS) this.input.keyboard?.on(key, this.handleDialogueKey);
    // F2：按「挡人原因」给格子上色（紫=边框 / 灰=远景带 / 蓝=水面 / 红=数据实心）。
    // 甲方连着两轮报「看得见的路走不过去」，光看画面分不出是哪条判定在生效，
    // 开一层色块就能指着格子说「这里是水 / 这里是边框」。
    this.input.keyboard?.on('keydown-F2', () => {
      this.map?.toggleBlockDebug();
    });
    this.input.on('pointerdown', () => this.onAdvanceInput());

    if (this.dungeon) {
      await this.startDungeon();
    } else {
      this.nodeIndex = data.startNode ?? 0;
      await this.startNode(this.nodeIndex);
    }
  }

  /* ==================== 副本模式（可重复刷） ==================== */

  private async startDungeon(): Promise<void> {
    this.closeWeaponBag('auto');
    const d = this.dungeon;
    if (!d) return;
    this.transitioning = true;
    try {
      this.nodeBusy = true;
      this.mode = 'combat';
      this.syncBgm();
      this.enemyLevel = d.recommended_level;
      this.spawnedTotal = 0;
      this.runDrops = [];
      this.dungeonResultOpen = false;
      this.dungeonOutroPlayed = false;
      this.waveIndex = -1;
      this.wavePending = false;
      this.bossSpawned = false;

      this.clearEnemies();
      this.clearProjectiles();
      this.clearFloorItems();
      this.clearAllies();
      this.clearWorldObjects();
      this.manageUI?.destroy();
      this.manageUI = null;
      this.manage = null;
      hideOverlay();

      await this.buildWorld(d.map_ref);

      const stats = effectiveStats(
        this.save.player.level,
        this.save.knowledge.length,
        this.save.equipment,
        this.cfg,
      );
      // create() 里 player 先置空再等 boot()：若上一轮 stop/start 撞在 await 上，
      // 这里会拿到 null（探针连跳节点时踩到过）。没有 player 就没得复位，直接跳过。
      if (this.player) {
        this.player.resetForNode(stats);
        this.applyEquippedWeapon();
      }

      const st = getDungeonState(this.save, d.id);
      // 副本没有「幕」：左上角直接显示副本名与推荐等级年份位
      emitSceneLabel({ act: this.act.name, title: d.name, year: undefined });
      emitObjective(`${d.name}　第 ${st.clears + 1} 次`);
      // 副本简介只念一次（v4.2）：重复刷本每次进场都飘一遍长说明，比没有说明更烦。
      // 保底提示是状态反馈，不受影响，照旧每次都发。
      const firstVisit = markNoticeSeen(this.save, dungeonNoticeKey(d.id));
      if (firstVisit) schedulePersist();
      if (isPityReady(st)) emitToast('保底生效：本次紫装概率提升', 2400);
      else if (firstVisit) emitToast(d.desc, 2400);

      this.waveIndex = 0;
      this.wavePending = true;
      // 副本也要有开场人物与说话人：读完对白才放第一波，敌人不会在对话条后面推进来。
      // 短（2~3 句），重复刷也播，保证「每一场都有人在交代这一趟是去干什么」。
      const introRef = d.intro_dialogue_ref ?? null;
      if (introRef) {
        this.playDialogue(introRef, () => {
          this.time.delayedCall(500, () => this.spawnWave(0));
        });
      } else {
        this.time.delayedCall(900, () => this.spawnWave(0));
      }
      this.nodeBusy = false;
      setControlsVisible(true);
      this.pushHud();
    } finally {
      this.transitioning = false;
    }
  }

  /** 副本结算：先播本场人物的收尾对白，再做掉落与面板结算 */
  private finishDungeon(): void {
    this.closeWeaponBag('auto');
    const d = this.dungeon;
    if (!d || this.dungeonResultOpen) return;
    this.nodeBusy = true;
    this.dungeonResultOpen = true;
    setControlsVisible(false);

    // 战斗刚结束先有一段角色对话，然后才轮到手工结算面板（v1.8.7）。
    // 一趟副本可能被「无 Boss 结算」与「Boss 阶段清空」两条路径点名，闸门保证只念一次。
    if (shouldPlayOutro(d.outro_dialogue_ref, d.id, this.dungeonOutroPlayed ? d.id : null)) {
      this.dungeonOutroPlayed = true;
      this.playDialogue(d.outro_dialogue_ref as string, () => this.settleDungeon());
      return;
    }
    this.settleDungeon();
  }

  /** 结算主体：收拢掉落、更新保底计数、弹出面板 */
  private settleDungeon(): void {
    const d = this.dungeon;
    if (!d) return;

    const gained: ItemInstance[] = [...this.runDrops];
    for (const f of [...this.floorItems]) {
      if (addToBag(this.save, f.item) === 'ok') gained.push(f.item);
      this.destroyFloorItem(f);
    }
    this.floorItems = [];
    this.clearEnemies();
    this.clearProjectiles();

    const st = getDungeonState(this.save, d.id);
    // 首通必掉独特装备
    if (shouldGrantUnique(st) && d.unique_drop) {
      const base = dataLoader.findItemBase(d.unique_drop);
      // 本趟随机掉落可能已经掉了同一件模板：再塞一件会让结算面板出现两行一模一样的名字
      const already = gained.some((i) => i.base_id === d.unique_drop);
      if (base && !already) {
        const item = makeItemInstance(base, this.cfg, rng);
        if (addToBag(this.save, item) === 'ok') gained.push(item);
      }
    }
    const gotPurple = gained.some((i) => i.quality === 'purple');
    const next = recordDungeonClear(this.save, d.id, gotPurple);

    // 副本也给经验
    const expGain = Math.round(d.recommended_level * 40);
    this.addExp(expGain);
    persist();

    this.showDungeonResult(gained, next.missPurple, expGain);
  }

  private showDungeonResult(gained: ItemInstance[], missPurple: number, expGain: number): void {
    const d = this.dungeon;
    if (!d) return;
    const overlay = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    overlay.add(
      this.add
        .rectangle(240, 135, 400, 236, PALETTE.ink, 0.96)
        .setStrokeStyle(1, PALETTE.greyPlum)
        .setScrollFactor(0),
    );
    overlay.add(
      this.add
        .text(240, 30, `${d.name}　通关`, {
          fontFamily: FONT_UI,
          fontSize: '14px',
          color: '#F0C419',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );

    if (gained.length === 0) {
      overlay.add(
        this.add
          .text(240, 60, '这次什么都没掉。', {
            fontFamily: FONT_UI,
            fontSize: '10px',
            color: '#948DAB',
          })
          .setOrigin(0.5)
          .setScrollFactor(0),
      );
    } else {
      gained.slice(0, 6).forEach((it, i) => {
        const color =
          qualityStyleOf(it.quality).text;
        const affix = it.affixes.length > 0 ? `　[${it.affixes.length} 词条]` : '';
        overlay.add(
          this.add
            .text(48, 56 + i * 15, `${qualityLabel(it.quality)}　${it.name}${affix}`, {
              fontFamily: FONT_UI,
              fontSize: '10px',
              color,
            })
            .setScrollFactor(0),
        );
        // 结算清单同样给出对比差值：这一趟刷到的是不是「比我身上的好」，一眼可见。
        // 基准是本趟开始时的已装备（结算期间 save.equipment 不变）。
        const delta = compareWithEquipped(it, this.save.equipment);
        const parts = statDeltaParts(delta);
        const tone =
          parts.length === 0
            ? '#6B6489'
            : parts.every((p) => p.positive)
              ? '#8FD19E'
              : parts.every((p) => !p.positive)
                ? '#F2A08C'
                : '#C2BCD1';
        overlay.add(
          this.add
            .text(432, 56 + i * 15, formatStatDelta(delta), {
              fontFamily: FONT_UI,
              fontSize: '9px',
              color: tone,
            })
            .setOrigin(1, 0)
            .setScrollFactor(0),
        );
      });
      if (gained.length > 6) {
        overlay.add(
          this.add
            .text(48, 56 + 6 * 15, `…另有 ${gained.length - 6} 件已入背包`, {
              fontFamily: FONT_UI,
              fontSize: '9px',
              color: '#6B6489',
            })
            .setScrollFactor(0),
        );
      }
    }

    const st = { clears: getDungeonState(this.save, d.id).clears, missPurple };
    overlay.add(
      this.add
        .text(240, 162, pityHint(st), {
          fontFamily: FONT_UI,
          fontSize: '9.5px',
          color: isPityReady(st) ? '#F0C419' : '#C2BCD1',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );
    overlay.add(
      this.add
        .text(240, 178, `累计通关 ${st.clears} 次　经验 +${expGain}`, {
          fontFamily: FONT_UI,
          fontSize: '9px',
          color: '#6B6489',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );

    this.dungeonButton(overlay, 240 - 62, 210, 104, 20, '再刷一次', () => {
      overlay.destroy();
      this.dungeonResultOpen = false;
      void this.startDungeon();
    });
    this.dungeonButton(overlay, 240 + 62, 210, 104, 20, '返回长廊', () => {
      overlay.destroy();
      this.leaveDungeon();
    });
  }

  /** 副本失败：不扣任何东西，可以直接重来 */
  private showDungeonFail(): void {
    this.closeWeaponBag('auto');
    const d = this.dungeon;
    if (!d || this.dungeonResultOpen) return;
    this.dungeonResultOpen = true;
    this.nodeBusy = true;
    setControlsVisible(false);

    const overlay = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    overlay.add(
      this.add
        .rectangle(240, 135, 340, 150, PALETTE.ink, 0.96)
        .setStrokeStyle(1, PALETTE.greyPlum)
        .setScrollFactor(0),
    );
    overlay.add(
      this.add
        .text(240, 90, '倒在半路上了', {
          fontFamily: FONT_UI,
          fontSize: '13px',
          color: '#F2A08C',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );
    overlay.add(
      this.add
        .text(240, 112, '副本不扣任何东西，重来就行。', {
          fontFamily: FONT_UI,
          fontSize: '9.5px',
          color: '#C2BCD1',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );
    this.dungeonButton(overlay, 240 - 62, 150, 104, 20, '再来一次', () => {
      overlay.destroy();
      this.dungeonResultOpen = false;
      void this.startDungeon();
    });
    this.dungeonButton(overlay, 240 + 62, 150, 104, 20, '返回长廊', () => {
      overlay.destroy();
      this.leaveDungeon();
    });
  }

  /**
   * 剧情关卡战败：给玩家一个明确的「再试一次」入口。
   * 副本失败走 `showDungeonFail()`，虎门炮台史实必败走 `playDefeatSequence()`，其余到这里。
   * 面板期间 `updateWorld` 整体冻结，敌人不会在弹窗后面继续围殴尸体。
   */
  private showStoryFail(): void {
    this.closeWeaponBag('auto');
    hideBark();
    if (this.storyFailOpen || !this.scene.isActive()) return;
    this.storyFailOpen = true;
    this.nodeBusy = true;
    setInputEnabled(false);
    setControlsVisible(false);
    // 面板一开就冻结 updateWorld，HUD 不会自己再刷一次；手动把血条推到 0
    this.pushHud();

    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    const overlay = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    overlay.add([
      this.add.rectangle(cx, cy, VIEW_W, VIEW_H, PALETTE.ink, 0.72).setScrollFactor(0),
      this.add
        .rectangle(cx, cy, 300, 132, PALETTE.ink, 0.98)
        .setStrokeStyle(1, PALETTE.greyPlum)
        .setScrollFactor(0),
      this.add
        .text(cx, cy - 42, '战败', {
          fontFamily: FONT_UI,
          fontSize: '15px',
          color: '#F2A08C',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
      this.add
        .text(cx, cy - 18, '这一场没能守住 —— 可以从头再来。', {
          fontFamily: FONT_UI,
          fontSize: '9.5px',
          color: '#C2BCD1',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    ]);
    this.dungeonButton(overlay, cx - 62, cy + 26, 104, 22, '再试一次', () => {
      overlay.destroy();
      this.storyFailOpen = false;
      setInputEnabled(true);
      setControlsVisible(true);
      void this.startNode(this.nodeIndex);
    });
    this.dungeonButton(overlay, cx + 62, cy + 26, 104, 22, '返回长廊', () => {
      overlay.destroy();
      this.storyFailOpen = false;
      setInputEnabled(true);
      setControlsVisible(true);
      this.scene.stop('UI');
      this.scene.start('Hub', { chapterId: this.act.chapter_id });
    });
  }

  private dungeonButton(
    c: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    text: string,
    onClick: () => void,
  ): void {
    const r = this.add
      .rectangle(x, y, w, h, PALETTE.redDark, 0.95)
      .setStrokeStyle(1, PALETTE.ink)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    const t = this.add
      .text(x, y, text, { fontFamily: FONT_UI, fontSize: '10px', color: '#F2EDE4' })
      .setOrigin(0.5)
      .setScrollFactor(0);
    c.add(r);
    c.add(t);
    r.on('pointerdown', onClick);
    t.setInteractive({ useHandCursor: true }).on('pointerdown', onClick);
  }

  private leaveDungeon(): void {
    this.closeWeaponBag('auto');
    const chapterId = this.dungeon?.chapter_id ?? 'ch00';
    setInputEnabled(true);
    setControlsVisible(true);
    this.scene.stop('UI');
    this.scene.start('Hub', { chapterId });
  }

  /* ==================== 演示版：战败也继续（老师要求的闭环） ==================== */

  /**
   * 虎门炮台这一战史实上就是输的。玩家血条空了以后不走「重打一次」，
   * 而是：战败弹窗 → 《南京条约》签订演出 → 清王朝血条下跌 → 关天培牺牲 → 继续推进。
   * 整条链每一步都只往前走，不会把玩家卡在任何一个画面上。
   */
  private playDefeatSequence(): void {
    const p = this.node?.params ?? {};
    const title = String(p.defeat_title ?? '战败');
    const lines = (p.defeat_lines as string[] | undefined) ?? [];
    const treaty = (p.treaty_lines as string[] | undefined) ?? [];
    this.defeated = true;
    this.mode = 'cutscene';
    // 城破演出自带炮火余响与丧钟，BGM 必须先让位——两段低频叠在一起会糊成一团
    bgm.stop();
    setControlsVisible(false);
    this.nodeBusy = true;
    this.player.hp = 0;

    // 甲方要求（m06955）：先放「城破」演出，再弹战败卡。演出自己负责定格、藏 HUD、
    // 镜头拉远、音效与大字；结束时把镜头与 HUD 复原，这里接着走原来的三段剧情。
    this.startBreachCinematic(p, () => this.runDefeatCards(p, title, lines, treaty));
  }

  /** 城破演出：文案优先取节点数据，缺省用 `core/defeat.ts` 的兜底 */
  private startBreachCinematic(p: Record<string, unknown>, onDone: () => void): void {
    const opts = {
      title: String(p.breach_title ?? DEFEAT_TEXT.title),
      line: String(p.breach_line ?? DEFEAT_TEXT.line),
      note: String(p.breach_note ?? DEFEAT_TEXT.note),
      // 底图跟着「这一关在哪儿」走（v3.23）：虎门 / 黄海是海面，仍用舰队全景；
      // 天京事变（tp_city）与天京陷落（tp_battlefield）换成开场卡那张城池 / 城破图，
      // 否则陆上的事变背后停着一排炮舰（甲方截图）。
      //
      // v4.4：无地图节点（抉择 / 过场）的 `map_ref` 是 null，得再退到 `backdrop_map`
      //（马关条约背后是黄海、六君子的选择背后是北京胡同）；数据里写死 `drop_cinema_kind`
      // 的优先（清帝退位发生在北京，节点布景却还是武昌的衙门）。
      kind: (typeof p.drop_cinema_kind === 'string'
        ? p.drop_cinema_kind
        : introKindOf(this.node?.map_ref ?? this.node?.backdrop_map ?? this.map?.def.id)) as IntroKind,
      onDone: () => {
        this.breachCinema = null;
        onDone();
      },
    };
    this.breachCinema?.destroyAll();
    // v4.4：无地图节点（《南京条约》/ 马关 / 六君子 / 清帝退位）只有一层
    // `cutsceneBackdrop` 地图布景；演出自带整屏底图，这层布景留着会从演出底图
    // 的缝里透出来（实拍里「南京条约」四个字背后浮着一张城防格子图）。
    // 有地图的战斗关卡 `cutsceneBackdrop` 是 null，这里不会误删战场。
    this.clearBackdrop();
    this.breachCinema = new DefeatCinematic(this);
    this.breachCinema.play(opts);
    // 演出期间 `updateWorld` 靠 `mode === 'cutscene'` 停住，不需要额外闸门
    void this.breachCinema;
  }

  /**
   * 城破之后的几段卡：战败经过 → 条约 / 结算 → 血条下跌 → 殉国。
   *
   * v3.0 起文案与血条全部读节点数据，因为同一个流程要服务两场史实上必败的仗：
   *   鸦片战争 · 虎门炮台（清王朝 −38，《南京条约》，关天培殉国）
   *   太平天国 · 天京殉国（太平军清零、清王朝 −15，李秀成被俘）
   * 以前这里把「《南京条约》」「关天培　虎门」写死在代码里，天京陷落会冒出南京条约。
   */
  private runDefeatCards(
    p: Record<string, unknown>,
    title: string,
    lines: string[],
    treaty: string[],
  ): void {
    const treatyTitle = String(p.treaty_title ?? '《南京条约》');
    const sacrificeTitle = String(p.sacrifice_title ?? '关天培　虎门');
    const sacrificeLines =
      (p.sacrifice_lines as string[] | undefined) ?? [
        '「吾今有死而已，尔等可去。」',
        '1841 年 2 月 26 日，关天培中弹殉国，虎门炮台失守。',
        '他守的不是一座炮台，是一个已经关不上的国门。',
      ];
    // 血条卡只展示配置里的既定起点 → 既定终点，不碰存档：
    // 重打同一幕时 before 仍是同一个预设值，不会出现「第二遍从残血再扣一次」。
    const nodeDefs = this.act.nodes.map((id) => this.bundle.nodes.find((n) => n.id === id) ?? { params: {} });
    const taipingBefore = taipingPresetAt(this.act, nodeDefs, this.nodeIndex - 1);
    const taipingAfter = taipingPresetAt(this.act, nodeDefs, this.nodeIndex);
    // v4.4：国运与结算演出统一走节点级预设（`dynastyPresetAt`），战败链与结算不再各算各的
    const dynastyBefore = dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex - 1) ?? 0;
    const dynastyAfter = dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex) ?? 0;

    this.showCard(title, lines, () => {
      this.showCard(treatyTitle, treaty, () => {
        this.pushHud();
        const rows = [] as { label: string; before: number; after: number; color: number; max: number }[];
        if (taipingBefore !== undefined && taipingAfter !== undefined) {
          rows.push({ label: TAIPING_NAME, before: taipingBefore, after: taipingAfter, color: PALETTE.red, max: TAIPING_MAX });
        }
        rows.push({ label: '清王朝', before: dynastyBefore, after: dynastyAfter, color: PALETTE.redBright, max: DYNASTY_MAX });
        // 这一场的血条演出已经被战败链演完了：结算时的 `playNodeFactionDrop()` 不许再演第二遍
        // （v4.2，用户反馈「天京陷落结束动画显示了两边」，实拍确认是整段播了两遍）
        this.factionDropFor = this.node?.id ?? null;
        this.showFactionDrop(
          rows,
          { title: String(p.drop_note_title ?? '国运'), lines: (p.drop_note_lines as string[] | undefined) ?? ['每一次战败，都要在账本上记一笔。'] },
          () => {
            this.showCard(sacrificeTitle, sacrificeLines, () => {
              emitToast(String(p.after_toast ?? '历史继续向前'), 1600);
              this.completeNode(true);
            });
          },
        );
      });
    });
  }

  private showCard(title: string, lines: string[], onDone: () => void): void {
    const overlay = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    const bg = this.add
      .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.94)
      .setScrollFactor(0)
      .setInteractive();
    overlay.add(bg);
    // 标题带一条金色横线，读起来像「史料卡片」
    overlay.add(
      this.add
        .text(VIEW_W / 2, 56, title, {
          fontFamily: FONT_UI,
          fontSize: '18px',
          color: '#F0C419',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );
    overlay.add(
      this.add
        .rectangle(VIEW_W / 2, 70, 60, 1, PALETTE.star, 0.8)
        .setScrollFactor(0),
    );
    lines.slice(0, 4).forEach((ln, i) => {
      overlay.add(
        this.add
          .text(VIEW_W / 2, 96 + i * 24, ln, {
            fontFamily: FONT_UI,
            fontSize: '10.5px',
            color: '#F2EDE4',
            align: 'center',
            wordWrap: { width: VIEW_W - 60 },
          })
          .setOrigin(0.5)
          .setScrollFactor(0),
      );
    });
    const hint = this.add
      .text(VIEW_W / 2, VIEW_H - 34, CARD_HINT_IDLE_CONT, {
        fontFamily: FONT_UI,
        fontSize: '10px',
        color: '#C2BCD1',
      })
      .setOrigin(0.5)
      .setScrollFactor(0);
    overlay.add(hint);
    this.tweens.add({ targets: hint, alpha: { from: 0.35, to: 1 }, duration: 700, yoyo: true, repeat: -1 });

    let done = false;
    let gate: { tap: () => void; dispose: () => void } | null = null;
    const fire = () => {
      if (done) return;
      done = true;
      gate?.dispose();
      this.pendingCardTap = null;
      overlay.destroy();
      onDone();
    };
    // 史实卡同样两段式（v3.21）：一个误触不该把「南京条约」或者殉国那段话跳过去。
    // 这张卡的提示是 canvas 文字，确认态改成红色并停掉呼吸闪烁。
    const setHint = (armed: boolean) => {
      if (done || !hint.active) return;
      hint.setText(armed ? CARD_HINT_ARMED : CARD_HINT_IDLE_CONT);
      hint.setColor(armed ? '#E85C4A' : '#C2BCD1');
      if (armed) {
        this.tweens.killTweensOf(hint);
        hint.setAlpha(1);
      }
    };
    this.pendingCardTap = fire;
    gate = this.cardSkipGate(fire, setHint);
    bg.on('pointerdown', gate.tap);
    this.input.keyboard?.on('keydown-ENTER', gate.tap);
    this.input.keyboard?.on('keydown-SPACE', gate.tap);
  }

  /** E2E / 键盘共用的「继续」入口 */
  tapCard(): void {
    this.pendingCardTap?.();
  }

  /**
   * 整屏过场卡的**两段式跳过**（v3.21）：第一下只亮提示，第二下才真的关。
   *
   * 甲方原话「这种过场动画太容易被直接点一下而跳过了」——卡片整屏都可点，
   * 玩家从上一段对白连点、或者手指没抬干净，开场卡就没了。现在把「跳过」拆两段：
   * 第一下只把提示换成「再点一次跳过」，`CARD_SKIP_WINDOW_MS` 内再按一次才真跳；
   * 超时自动退回第一段（判定全在 `core/cardSkip.ts`，纯函数，node 里可测）。
   *
   * 指针与 Enter / Space 共用同一个闸门，`dispose()` **必须**在卡片关闭时调用，
   * 否则键盘监听会留到下一张卡甚至关卡里（Enter 一按就误触）。
   */
  private cardSkipGate(
    onSkip: () => void,
    setHint: (armed: boolean) => void,
  ): { tap: () => void; dispose: () => void } {
    let state: CardSkipState = CARD_SKIP_IDLE;
    let closed = false;
    const tap = () => {
      if (closed) return;
      const r = tapCardSkip(state, Date.now());
      state = r.state;
      if (r.skip) {
        onSkip();
        return;
      }
      setHint(true);
      // 窗口过了还没按第二下：提示得自己退回「点击继续」，不能一直挂着确认态
      this.time.delayedCall(CARD_SKIP_WINDOW_MS + 20, () => {
        if (closed || !state.armed) return;
        if (Date.now() - state.armedAt < CARD_SKIP_WINDOW_MS) return;
        state = CARD_SKIP_IDLE;
        setHint(false);
      });
    };
    const dispose = () => {
      closed = true;
      this.input.keyboard?.off('keydown-ENTER', tap);
      this.input.keyboard?.off('keydown-SPACE', tap);
    };
    return { tap, dispose };
  }

  /**
   * 战斗开场「情境卡」：一张海战背景 + 时间、地点、双方兵力。
   *
   * 甲方（老师）的要求原话是「背景上写上时间，地点，对方出兵数量，背景是海面斗争」。
   * 卡片期间世界冻结（`introOpen`），否则敌人会在卡片后面把玩家打死。
   */
  private showBattleIntro(b: BannerDef, onDone: () => void = () => {}): void {
    this.introOpen = true;
    // 卡片是整屏的：HUD 与对白都要收起来，否则年份大字会压在战役条上
    // （第一版截图里就撞在一起了），上一节点的台词也会从卡片边上露出来。
    setHudVisible(false);
    this.dialogue?.hide();
    const c = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    // 底图按「这一关打的是哪儿」挑（v3.7）：
    //  · 海战（虎门 / 大东沟）仍用甲方那张黄昏双舰全景的天空段 —— 舰影冒烟、天色压暗，
    //    和开打后的战场远景是同一张图的上下两截，读起来是同一个地方；
    //  · 陆战按地图 id 现画一张（山村 / 城池 / 城破 / 胡同 / 衙门）。老版陆战也套那张
    //    海面图，于是「广西桂平 · 金田村」的开场卡后面停着一排炮舰，甲方截图里一眼就看见。
    const introKind = introKindOf(this.node?.map_ref ?? this.map?.def.id);
    const seaSrc = b.scene === 'sea' && this.textures.exists(BG_TEX.skyDusk) ? BG_TEX.skyDusk : null;
    const backdrop =
      introKind === 'sea'
        ? seaSrc
          ? this.add
              .image(VIEW_W / 2, VIEW_H / 2, seaSrc)
              .setOrigin(0.5, 0.5)
              // 天空段是 480×128，铺满 480×270 要拉高，等比放大到宽度即可
              .setScale(Math.max(VIEW_W / 480, VIEW_H / 128))
              .setScrollFactor(0)
          : backdropImage(this, 0).setScrollFactor(0)
        : introBackdropImage(this, introKind).setScrollFactor(0);
    c.add(backdrop);
    // 一层逐行渐变的暗色遮罩顶掉原来那两块硬边压暗条：文字有底、画面又不被切成三段。
    // 中段（文字区）只压到 0.22，海面波光就够淡了；陆战底图本来就在这一带留了暗场。
    c.add(introScrimImage(this).setScrollFactor(0));

    // ── 文字全部走 DOM overlay（canvas 上中文在高 dpr 屏发糊）
    const powerRows = b.power
      ? [
          { tag: '我', val: b.power.ours, color: '#7FD1AE' },
          { tag: '敌', val: b.power.enemy, color: '#E85C4A' },
        ]
      : [];
    const troopRows: Array<[string, string]> = [];
    if (b.ours) troopRows.push(['我方', b.ours]);
    if (b.enemy) troopRows.push(['敌军', b.enemy]);

    // 战力对比 + 双方兵力**必须放在同一个顺序流里**。
    // 旧版把两块分别绝对定位在 top:150 / top:210，中间只留 60px；而「岸炮要打穿铁壳
    // 才能伤到船，装填一次要一分多钟」这类说明换行后单块就有 70–90px 高，直接把兵力块
    // 压在下面（甲方截图里的「文字重叠」）。这里改成从上往下自然堆叠，高度由内容决定。
    //
    // 行距压到 1.3（原来是 1.45）、行间 margin 归零，是为了给 `impact` 那行腾地方：
    // 五行文字（标题 / 我 / 敌 / 差距 / 分量）加兵力块必须整块落在 `textTop..textBottom`
    // 之间，多一行就会顶到「点击开始战斗」上。`tests/introCard.test.ts` 会数字数防换行。
    const powerHtml = b.power
      ? `<div style="color:#F0C419;font-weight:bold;font-size:13px;line-height:1.25;margin-bottom:2px;">${b.power.title ?? '战力对比'}</div>
         ${powerRows
           .map(
             (r) => `<div style="font-size:13px;line-height:1.3;"><span style="color:${r.color};font-weight:bold;margin-right:6px;">${r.tag}</span>${r.val}</div>`,
           )
           .join('')}
         ${b.power.gap ? `<div style="color:#F0C419;font-size:13px;line-height:1.3;margin-top:4px;">${b.power.gap}</div>` : ''}
         ${
           b.power.impact
             ? `<div style="color:#C2BCD1;font-size:12px;line-height:1.3;margin-top:3px;">${b.power.impact}</div>`
             : ''
         }`
      : '';

    const troopHtml =
      troopRows.length > 0
        ? `<div style="margin-top:4px;background:rgba(13,11,20,.42);padding:2px 7px;">
          ${troopRows
            .map(
              ([label, value]) =>
                `<div style="font-size:13px;line-height:1.3;"><span style="color:${label === '敌军' ? '#E85C4A' : '#C2BCD1'};font-size:12px;margin-right:10px;">${label}</span>${value}</div>`,
            )
            .join('')}
        </div>`
        : '';

    // 文字块**从下往上**排：容器锚在 `textBottom`（距底 24px），内容长了往上长。
    // 早期是 `top:110` 往下排，一旦某张卡多一行（1851 那张多一句「此后十四年……」）
    // 就会一路压到「点击开始战斗」上；反过来锚在底边，兵力块这条深色页脚在所有卡上
    // 都落在同一条基线，高的卡只是往上一行行顶，`textTop` 就是它的上限（实测最高 113）。
    // 这几个位置统一读 `INTRO_LAYOUT`：底图按同一份分区避开文字，改一处两边都动。
    const infoHtml =
      powerHtml || troopHtml
        ? `<div style="position:absolute;left:96px;right:38px;bottom:${VIEW_H - INTRO_LAYOUT.textBottom}px;">${powerHtml}${troopHtml}</div>`
        : '';

    // v3.21 三段式版头：时间（金色大字）→ **事件名**（亮白，写清这一仗是什么事）→ 地点（灰紫小字）。
    // 甲方「这一走廊的所有这种开场都不要[只]说地点，给我写上事件名称，有信息量」——
    // 只写「天京 · 天王府」玩家不知道打的是天京事变哪一段，事件名才交代冲突双方。
    // 三行都在 `INTRO_LAYOUT` 的分区里，底图按同一份分区避让。
    const eventHtml = b.event
      ? `<div style="position:absolute;left:0;top:${INTRO_LAYOUT.eventTop}px;width:100%;text-align:center;color:#F2EDE4;font-weight:bold;font-size:16px;line-height:1.3;">${b.event}</div>`
      : '';

    showOverlay(
      `<div style="position:absolute;left:0;top:${INTRO_LAYOUT.titleTop}px;width:100%;text-align:center;color:#F0C419;font-weight:bold;font-size:22px;line-height:1.25;">${b.time}</div>
       ${eventHtml}
       <div style="position:absolute;left:0;top:${INTRO_LAYOUT.placeTop}px;width:100%;text-align:center;color:#C2BCD1;font-size:12px;line-height:1.3;">${b.place}</div>
       ${infoHtml}
       <div id="dom-hint" style="position:absolute;left:0;top:${INTRO_LAYOUT.hintTop}px;width:100%;text-align:center;color:#F0C419;font-size:13px;animation:blink 1.4s ease-in-out infinite;">${CARD_HINT_IDLE}</div>
       <style>@keyframes blink{0%,100%{opacity:.4}50%{opacity:1}}</style>`,
    );

    let closed = false;
    let gate: { tap: () => void; dispose: () => void } | null = null;
    const close = () => {
      if (closed || !this.introOpen) return;
      closed = true;
      gate?.dispose();
      this.introOpen = false;
      this.pendingCardTap = null;
      c.destroy();
      hideOverlay();
      setHudVisible(true);
      // 卡片期间摇杆也收着，关掉要按当前模式重新放出来
      setControlsVisible(this.mode === 'explore' || this.mode === 'combat' || this.mode === 'escort');
      this.pushHud();
      onDone();
    };
    // 提示行只有两种状态：金色「点击开始战斗」= 一下就走；红色「再点一次跳过」= 已进入确认态。
    // 确认态连闪烁一起停掉，让「这一下真的会跳」比第一下更显眼。
    const setHint = (armed: boolean) => {
      if (closed) return;
      const el = document.getElementById('dom-hint');
      if (!el) return;
      el.textContent = armed ? CARD_HINT_ARMED : CARD_HINT_IDLE;
      el.style.color = armed ? '#E85C4A' : '#F0C419';
      el.style.animation = armed ? 'none' : '';
      el.style.opacity = armed ? '1' : '';
    };
    const bg = this.add
      .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.001)
      .setScrollFactor(0)
      .setInteractive();
    c.add(bg);
    gate = this.cardSkipGate(close, setHint);
    bg.on('pointerdown', gate.tap);
    this.input.keyboard?.on('keydown-ENTER', gate.tap);
    this.input.keyboard?.on('keydown-SPACE', gate.tap);
    // 卡片本身也注册成「点击继续」，E2E 的 tapCard() 才能推进。
    // 探针走的是程序化入口：一次调用等价于玩家点两下（不经过防误触闸门）。
    this.pendingCardTap = close;
  }

  /**
   * 双舰交锋对照卡（v2.6）——开场「时间地点兵力」卡之后紧跟的第二张卡。
   *
   * 致远在左、吉野在右，两舰底边对齐同一条 y，体量差**全靠 scale**（我方 0.9 /
   * 敌方 1.3）直接画出来，不用写「敌舰更大」这种玩家没感觉的字。五项实力对比读
   * `ship_duel.rows`，一张卡说清「处处下风、只剩撞上去」这一条路。
   *
   * 与 showBattleIntro 同样的冻结/恢复套路：introOpen 挡世界更新，HUD 与对白收起，
   * 关闭时清 pendingCardTap、放回摇杆，否则 E2E 的 tapCard() 推不动。
   */
  private showShipCompare(d: ShipDuelDef, onDone: () => void): void {
    this.introOpen = true;
    setHudVisible(false);
    this.dialogue?.hide();
    const c = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    c.add(this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.9).setScrollFactor(0));
    // 两舰底边对齐（origin 0.5,1 落在同一 y）：短一截的致远和长近一倍的吉野一眼可分
    const shipY = 110;
    const zhi = this.add.image(112, shipY, ZHIYUAN_TEX[0] as string).setOrigin(0.5, 1).setScale(d.ours.scale).setScrollFactor(0);
    const yoshi = this.add.image(362, shipY, YOSHINO_TEX[0] as string).setOrigin(0.5, 1).setScale(d.enemy.scale).setScrollFactor(0);
    c.add([zhi, yoshi]);

    const rowHtml = d.rows
      .map(
        (r) => `<div style="display:flex;margin:2px 0;font-size:11px;line-height:1.35;">
          <span style="display:inline-block;width:60px;color:#F0C419;font-weight:bold;">${r.label}</span>
          <span style="display:inline-block;width:174px;color:#7FD1AE;">${r.ours}</span>
          <span style="display:inline-block;width:174px;color:#E85C4A;">${r.enemy}</span>
        </div>`,
      )
      .join('');

    showOverlay(
      `<div style="position:absolute;left:0;top:8px;width:100%;text-align:center;color:#F0C419;font-weight:bold;font-size:20px;line-height:1.2;">${d.title}</div>
       <div style="position:absolute;left:0;top:32px;width:100%;text-align:center;color:#C2BCD1;font-size:11px;">${d.subtitle}</div>
       <div style="position:absolute;left:0;top:74px;width:100%;text-align:center;color:#F0C419;font-size:14px;font-weight:bold;">VS</div>
       <div style="position:absolute;left:42px;top:114px;width:140px;text-align:center;color:#7FD1AE;font-weight:bold;font-size:13px;">${d.ours.name}</div>
       <div style="position:absolute;left:298px;top:114px;width:140px;text-align:center;color:#E85C4A;font-weight:bold;font-size:13px;">${d.enemy.name}</div>
       <div style="position:absolute;left:32px;top:134px;">${rowHtml}</div>
       <div style="position:absolute;left:32px;right:32px;top:232px;text-align:center;color:#F0C419;font-size:12px;font-weight:bold;line-height:1.35;">${d.gap}</div>
       <div id="dom-hint" style="position:absolute;left:0;top:252px;width:100%;text-align:center;color:#F0C419;font-size:13px;animation:blink 1.4s ease-in-out infinite;">${CARD_HINT_IDLE_CONT}</div>
       <style>@keyframes blink{0%,100%{opacity:.4}50%{opacity:1}}</style>`,
    );

    let closed = false;
    let gate: { tap: () => void; dispose: () => void } | null = null;
    const close = () => {
      if (closed || !this.introOpen) return;
      closed = true;
      gate?.dispose();
      this.introOpen = false;
      this.pendingCardTap = null;
      c.destroy();
      hideOverlay();
      setHudVisible(true);
      setControlsVisible(this.mode === 'explore' || this.mode === 'combat' || this.mode === 'escort');
      this.pushHud();
      onDone();
    };
    // 与开场卡同一套两段式跳过（v3.21）：第一下亮「再点一次跳过」，第二下才真跳
    const setHint = (armed: boolean) => {
      if (closed) return;
      const el = document.getElementById('dom-hint');
      if (!el) return;
      el.textContent = armed ? CARD_HINT_ARMED : CARD_HINT_IDLE_CONT;
      el.style.color = armed ? '#E85C4A' : '#F0C419';
      el.style.animation = armed ? 'none' : '';
      el.style.opacity = armed ? '1' : '';
    };
    const bg = this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.001).setScrollFactor(0).setInteractive();
    c.add(bg);
    gate = this.cardSkipGate(close, setHint);
    bg.on('pointerdown', gate.tap);
    this.input.keyboard?.on('keydown-ENTER', gate.tap);
    this.input.keyboard?.on('keydown-SPACE', gate.tap);
    this.pendingCardTap = close;
  }

  /**
   * 波次强化三选一：清完一波后屏幕中间的选卡。
   *
   * 甲方原话「每波次强化系统，只对弓强化，比如弹幕变两行之类的，以确保玩家能看到英军军舰，
   * 不然死太快了」。所以这里给的是**看得见的质变**（箭矢从 1 行变 2 行、3 行），
   * 而不是 +5% 伤害那种玩家感觉不到的数字。
   *
   * v1.7：近战武器补齐同一套卡片，标题/条目名/效果按 `upgradeClass` 分派
   * （横扫=扇形加宽、火线=攻速、破甲=挥砍伤害），状态按武器实例隔离。
   * 触发时机、三选一、上限 6 次、本关内重置与弓完全一致。
   *
   * 实现要点（都踩过）：
   *   1. 世界必须冻结 —— 复用 `introOpen`，`updateWorld` 开头 `if (this.introOpen) return;`；
   *   2. 卡开着时要让 `tapCard()` 能点，所以写 `pendingCardTap`，关的时候**必须清回 null**，
   *      否则 `setControlsVisible` 会一直以为有卡、把摇杆收着；
   *   3. 三个按钮各自 `setInteractive` 并 `on('pointerdown')`，**不要**在卡片底板上也挂点击，
   *      底板吃掉点击会让选中的那一下变成「跳过」（早期情境卡就是这么坏的）；
   *   4. 键盘 1/2/3 也能选，手柄/无触摸的环境下不至于卡死。
   */
  /**
   * 武器实例 key：优先用装备 uid（同一 `weapon_ref` 的不同装备实例各自独立），
   * 装备槽与手上武器对不上时（剧情掉落弓、老存档没 `weapon_ref`）回落到武器 ref。
   * 这样换装、捡弓、重进关卡都不会把两把武器的强化串在一起。
   */
  private upgradeKey(): string {
    const w = this.player?.weapon;
    if (!w) return 'weapon:none';
    const eq = this.save?.equipment?.weapon;
    const ref = eq?.weapon_ref ?? (eq ? dataLoader.findItemBase(eq.base_id)?.weapon_ref : undefined);
    return eq && ref === w.id ? `uid:${eq.uid}` : `ref:${w.id}`;
  }

  /** 当前手持武器实例在本关累积的强化（没有就返回全 0，不写入 book） */
  private currentUpgrades(): UpgradeState {
    return this.upgradeBook.get(this.upgradeKey());
  }

  private currentUpgradeClass(): UpgradeClass {
    return this.player ? upgradeClass(this.player.weapon) : 'other';
  }

  /** 探针用的武器实时参数快照（`bowInfo` / `weaponInfo` 共用一份，字段名向后兼容） */
  private debugWeaponInfo() {
    const w = this.player.weapon;
    const cls = this.currentUpgradeClass();
    const up = this.currentUpgrades();
    const tune = this.upgradeTuning();
    const base = 1000 / (w.attacks_per_sec || 1);
    const h = cls === 'other' ? 1 : hasteMult(up, tune);
    return {
      id: w.id,
      weaponClass: cls,
      key: this.upgradeKey(),
      baseMs: base,
      actualMs: base / h,
      arrows: cls === 'bow' ? volleyRows(up) : 1,
      arcMult: sweepArcMult(up, tune),
      cleaveMult: cleaveDmgMult(up, tune),
      reachMult: meleeReachMult(up, tune),
      rear: hasRearSlash(up),
      spin: hasSpin(up),
      wave: hasSwordWave(up),
      knock: meleeKnockbackBonus(up, tune),
      stunMs: meleeStunMs(up, tune),
      leech: meleeLeech(up, tune),
      swingCount: this.meleeSwingCount,
      summary: upgradeSummary(up, cls, tune),
    };
  }

  private showUpgradeCard(onDone: () => void): void {
    // 绑定弹卡那一刻的实例与类别：卡片期间世界冻结，但键盘连点 / 延迟回调
    // 仍可能落到「武器已经换过」的状态，用局部快照避免把强化记到别的武器上。
    const key = this.upgradeKey();
    const cls = this.currentUpgradeClass();
    const state = this.upgradeBook.get(key);
    const tune = this.upgradeTuning();
    const choices = upgradesExhausted(state, cls, tune) ? [] : pickUpgradeChoices(state, rng, cls, tune);
    if (choices.length === 0) {
      // 兜底：波次推进处已经按当前实例过滤过了。这里**不能**再永久关掉 pendingUpgrade，
      // 否则玩家换一把没满级的武器后，这一关就再也弹不出卡了。
      onDone();
      return;
    }
    const isMelee = cls === 'melee';
    this.introOpen = true;
    this.upgradeOpen = true;
    setHudVisible(false);
    this.dialogue?.hide();
    // 清波常会带出「敌兵丢下一把猎弓」之类的 toast，DOM 层浮在 canvas 之上，
    // 会正好压住中间那张卡。开卡先收掉；选完的「强化：…」toast 在 finish 里另发。
    hideToast();
    hideNotice();

    const c = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    c.add(
      this.add
        .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.82)
        .setScrollFactor(0),
    );
    c.add(
      this.add
        .text(VIEW_W / 2, 34, isMelee ? '近 战 精 进' : '弓 术 精 进', {
          fontFamily: FONT_UI,
          fontSize: '18px',
          color: '#F0C419',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );
    c.add(
      this.add
        .text(VIEW_W / 2, 54, `第 ${this.waveIndex} 波已清 · 选一项强化（${isMelee ? '只作用于当前近战武器' : '只作用于弓'}）`, {
          fontFamily: FONT_UI,
          fontSize: '10px',
          color: '#C2BCD1',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );
    // 当前已生效的强化，让玩家知道自己叠到哪一步了
    const cur = upgradeSummary(state, cls, tune);
    c.add(
      this.add
        .text(VIEW_W / 2, 70, cur ? `当前：${cur}` : isMelee ? '当前：基础挥砍' : '当前：单发弓箭', {
          fontFamily: FONT_UI,
          fontSize: '9px',
          color: '#8E88A0',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );

    const cardW = 132;
    const cardH = 96;
    const gap = 12;
    const totalW = cardW * choices.length + gap * (choices.length - 1);
    const startX = VIEW_W / 2 - totalW / 2 + cardW / 2;
    // 卡片整体上移 4px，给下方「当前选中 / 确认」区留出空间
    const cardY = VIEW_H / 2 + 2;

    /**
     * v1.8.6 两步流程（甲方「快速点击时误选、不清楚已选内容」）：
     *   点卡 / 数字键 → 只记录 selected，给出明显选中态与效果说明，**不生效、不结算、不关闭**；
     *   ENTER / 确认按钮 → 唯一的生效入口，把当前明确选中的那项提交并给出生效反馈。
     * 状态迁移全部走 `core/upgradeSelection.ts` 的纯函数，单测钉死「连点永不生效」。
     */
    let sel = emptySelection();
    let closed = false;
    // 确认键防连点：一次确认后 260ms 内不再接受第二次触发
    let confirmReadyAt = 0;
    const kbHandlers: Array<[string, () => void]> = [];

    // 每张卡的可变部件留引用，refreshSelection() 统一改，避免 hover 把选中态擦掉
    const boxes: Phaser.GameObjects.Rectangle[] = [];
    const badges: Phaser.GameObjects.Text[] = [];
    const keyHints: Phaser.GameObjects.Text[] = [];
    // 下方说明与按钮先声明，refreshSelection() 只在它们建好之后才被调用
    let selTitle!: Phaser.GameObjects.Text;
    let selDesc!: Phaser.GameObjects.Text;
    let confirmBox!: Phaser.GameObjects.Rectangle;
    let confirmLabel!: Phaser.GameObjects.Text;
    let cancelBtn!: Phaser.GameObjects.Text;

    const finish = (id: UpgradeId | null) => {
      if (closed) return;
      closed = true;
      // 键盘监听必须逐个 off：旧版用 once，选了 1 之后 2/3/SPACE 的监听会残留，
      // 下一张卡弹出来时会被上一次的按键一次性触发（等于绕过确认直接完成）。
      for (const [ev, fn] of kbHandlers) this.input.keyboard?.off(ev, fn);
      kbHandlers.length = 0;
      this.upgradeCard = null;
      if (id) {
        // 写回**弹卡时绑定的那个实例**，不是此刻的 this.currentUpgrades()：
        // 键盘连点或延迟回调里武器可能已被换掉，记错 key 就等于给别人加强化。
        const next = this.upgradeBook.set(key, applyUpgrade(state, id, tune));
        const sum = upgradeSummary(next, cls, tune);
        const def = upgradeDefs(cls).find((u) => u.id === id);
        // 生效结果反馈：明确写出「哪一项已生效」，而不只是叠完的总数值
        emitToast(`已生效：${def?.name ?? '强化'}${sum ? ` · ${sum}` : ''}`, 1800);
        // 老游戏的「进化：刃锋延展」头顶飘字：卡片一关掉，玩家还能看到招式变了
        if (def) this.spawnEvolveText(def.name);
      }
      this.introOpen = false;
      this.upgradeOpen = false;
      this.pendingCardTap = null;
      c.destroy();
      setHudVisible(true);
      setControlsVisible(this.mode === 'explore' || this.mode === 'combat' || this.mode === 'escort');
      this.pushHud();
      onDone();
    };

    /** 把纯状态机的 selected 渲染成「一眼看得见」的选中态与说明 */
    const refreshSelection = (): void => {
      // finish() 之后若还有排队的 pointerout，别再去改已销毁的卡片对象
      if (closed) return;
      const picked = sel.selected;
      boxes.forEach((box, i) => {
        const on = choices[i].id === picked;
        box.setStrokeStyle(on ? 3 : 1, on ? 0xf0c419 : 0x6b2330);
        box.setFillStyle(on ? PALETTE.plumMid : PALETTE.ink, on ? 0.98 : 0.92);
        badges[i].setVisible(on);
        keyHints[i].setText(on ? `[${i + 1}] 已 选 ✓` : `[${i + 1}] 选择`);
        keyHints[i].setColor(on ? '#F0C419' : '#C2BCD1');
      });
      const def = choices.find((u) => u.id === picked);
      selTitle.setText(def ? `当前选中：${def.name}` : '尚未选择 · 点卡片查看效果');
      selTitle.setColor(def ? '#F0C419' : '#8E88A0');
      selDesc.setText(
        def ? describeNext(state, def.id, cls, tune) : '确认前可切换或取消，按「确认强化」才会生效',
      );
      selDesc.setColor(def ? '#F2EDE4' : '#8E88A0');
      confirmBox.setFillStyle(def ? PALETTE.plumMid : PALETTE.night, def ? 0.98 : 0.9);
      confirmBox.setStrokeStyle(def ? 2 : 1, def ? PALETTE.star : PALETTE.plumLight);
      confirmLabel.setColor(def ? '#F0C419' : '#8E88A0');
      cancelBtn.setVisible(!!def);
    };

    const select = (id: UpgradeId): void => {
      if (closed) return;
      sel = selectUpgrade(sel, id);
      refreshSelection();
    };
    const cancel = (): void => {
      if (closed) return;
      sel = cancelUpgrade(sel);
      refreshSelection();
    };
    /** 唯一的生效入口：未选中只给提示，绝不替玩家随便定一项 */
    const confirm = (): boolean => {
      if (closed) return false;
      const now = this.time.now;
      if (now < confirmReadyAt) return false;
      if (!canConfirm(sel)) {
        emitToast('请先选择一项强化', 1000);
        return false;
      }
      confirmReadyAt = now + 260;
      sel = confirmUpgrade(sel);
      finish(sel.committed);
      return true;
    };

    choices.forEach((u, i) => {
      const x = startX + i * (cardW + gap);
      const box = this.add
        .rectangle(x, cardY, cardW, cardH, PALETTE.ink, 0.92)
        .setStrokeStyle(1, 0x6b2330)
        .setScrollFactor(0)
        .setInteractive({ useHandCursor: true });
      c.add(box);
      boxes.push(box);
      // 老游戏每张进化卡都有自己的主色条，玩家一眼能分出「这次抽到哪几类」
      c.add(
        this.add.rectangle(x, cardY - 42, 48, 3, u.color ?? PALETTE.star, 0.95).setScrollFactor(0),
      );
      c.add(
        this.add
          .text(x, cardY - 30, u.name, {
            fontFamily: FONT_UI,
            fontSize: '14px',
            color: '#F0C419',
            fontStyle: 'bold',
          })
          .setOrigin(0.5)
          .setScrollFactor(0),
      );
      c.add(this.add.rectangle(x, cardY - 14, 60, 1, PALETTE.star, 0.7).setScrollFactor(0));
      c.add(
        this.add
          .text(x, cardY + 8, describeNext(state, u.id, cls, tune), {
            fontFamily: FONT_UI,
            fontSize: '9px',
            color: '#F2EDE4',
            align: 'center',
            // 中文没有空格，Phaser 默认按「词」换行会把长说明整行顶出卡片；
            // useAdvancedWrap 才会按字符断行（实拍发现「剑气纵横」说明溢出过）
            wordWrap: { width: cardW - 16, useAdvancedWrap: true },
          })
          .setOrigin(0.5)
          .setScrollFactor(0),
      );
      // 老游戏卡面上的「唯一 · 不可再选」/「可强化 ×N」
      const remain = Math.max(0, u.maxLevel - (state[u.id] ?? 0));
      c.add(
        this.add
          .text(x, cardY + 26, u.unique ? '唯一 · 不可再选' : `可强化 ×${remain}`, {
            fontFamily: FONT_UI,
            fontSize: '8px',
            color: '#8E88A0',
          })
          .setOrigin(0.5)
          .setScrollFactor(0),
      );
      const hint = this.add
        .text(x, cardY + 39, `[${i + 1}] 选择`, {
          fontFamily: FONT_UI,
          fontSize: '9px',
          color: '#C2BCD1',
        })
        .setOrigin(0.5)
        .setScrollFactor(0);
      c.add(hint);
      keyHints.push(hint);
      // 「✓ 已选」角标：初始隐藏，选中时才亮，避免只靠描边颜色分辨
      const badge = this.add
        .text(x + cardW / 2 - 22, cardY - cardH / 2 + 9, '✓ 已选', {
          fontFamily: FONT_UI,
          fontSize: '8px',
          color: '#F0C419',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setVisible(false);
      c.add(badge);
      badges.push(badge);
      box.on('pointerover', () => {
        if (sel.selected !== u.id) box.setStrokeStyle(2, 0xf0c419);
      });
      // 划出去必须回到状态机的选中态，不能直接写死 1px 边框（会把选中描边擦掉）
      box.on('pointerout', () => refreshSelection());
      // 关键：点卡只记录选中，绝不 finish()
      box.on('pointerdown', () => select(u.id));
    });

    // —— 当前选中项 + 效果说明：确认前一直展示，玩家随时看得到自己选了什么 ——
    selTitle = this.add
      .text(VIEW_W / 2, 199, '尚未选择 · 点卡片查看效果', {
        fontFamily: FONT_UI,
        fontSize: '12px',
        color: '#8E88A0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setScrollFactor(0);
    c.add(selTitle);
    selDesc = this.add
      .text(VIEW_W / 2, 214, '确认前可切换或取消，按「确认强化」才会生效', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#8E88A0',
        align: 'center',
        wordWrap: { width: VIEW_W - 40, useAdvancedWrap: true },
      })
      .setOrigin(0.5)
      .setScrollFactor(0);
    c.add(selDesc);

    // —— 确认键：唯一的生效入口。放在卡片下方、物理隔开，避免误触直接完成强化 ——
    confirmBox = this.add
      .rectangle(VIEW_W / 2, 236, 132, 20, PALETTE.night, 0.9)
      .setStrokeStyle(1, PALETTE.plumLight)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    c.add(confirmBox);
    confirmLabel = this.add
      .text(VIEW_W / 2, 236, '确 认 强 化（回车）', {
        fontFamily: FONT_UI,
        fontSize: '10px',
        color: '#8E88A0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setScrollFactor(0);
    c.add(confirmLabel);
    confirmBox.on('pointerdown', () => { void confirm(); });

    cancelBtn = this.add
      .text(VIEW_W / 2 - 108, 236, '取消选择（Esc）', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#8E88A0',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    cancelBtn.on('pointerdown', cancel);
    c.add(cancelBtn);

    // 跳过：不想强化也要能继续打（不能强制玩家选）
    const skip = this.add
      .text(VIEW_W / 2, VIEW_H - 10, '放弃强化，继续战斗（空格）', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#8E88A0',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    skip.on('pointerdown', () => finish(null));
    c.add(skip);

    // —— 键盘：1/2/3 只选中，ENTER 才确认，ESC 取消，SPACE 放弃 ——
    // 统一登记引用，finish() 里逐个 off，避免 once 残留串到下一张卡
    const onKey = (ev: string, fn: () => void): void => {
      if (!this.input.keyboard) return;
      this.input.keyboard.on(ev, fn);
      kbHandlers.push([ev, fn]);
    };
    choices.forEach((u, i) => {
      const ev = `keydown-${['ONE', 'TWO', 'THREE'][i]}`;
      if (ev) onKey(ev, () => select(u.id));
    });
    onKey('keydown-ENTER', () => { void confirm(); });
    onKey('keydown-ESC', cancel);
    onKey('keydown-SPACE', () => finish(null));

    refreshSelection();

    // 调试 / E2E 探针按索引操作选中态；玩家路径不经过这里
    this.upgradeCard = {
      choices: choices.map((u) => u.id),
      select,
      confirm,
      cancel,
      selection: () => sel.selected,
    };
    // E2E 的 tapCard() 是「一次完成决策」的快捷入口（30+ 历史探针靠它推进波次）：
    // 选中第一项 + 立即确认，等价于玩家「选好并按下确认」，不属于玩家点击路径。
    this.pendingCardTap = () => {
      if (closed) return;
      if (this.upgradeCard?.selection() !== choices[0].id) select(choices[0].id);
      confirm();
    };
  }

  /**
   * 血条下跌卡（v3.0 起支持多行）。
   *
   * 甲方要求「太平军血条减少要有鸦片战争失败的那个结尾特效」，所以这里不另造一套：
   * 沿用同一个深色底板 + 横条动画，只是把「清王朝」一行扩成「太平军 / 清王朝」两行。
   * 一行时标题直接用这一行的名字（鸦片战争那条链的观感保持原样）。
   */
  private showFactionDrop(
    rows: { label: string; before: number; after: number; color: number; max: number }[],
    note: { title: string; lines: string[] },
    next: () => void,
  ): void {
    if (rows.length === 0) {
      next();
      return;
    }
    // 结算时整块 HUD 收起来：左上角还挂着「Boss: 东王杨秀清」和战役条，
    // 一条横幅压着血条卡的标题，读起来像两件事叠在一起（实拍里确实撞了）。
    setHudVisible(false);
    const overlay = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    overlay.add(
      this.add
        .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.98)
        .setScrollFactor(0)
        .setInteractive(),
    );
    overlay.add(
      this.add
        .text(VIEW_W / 2, rows.length > 1 ? 74 : 92, rows.length > 1 ? '战 报' : rows[0].label, {
          fontFamily: FONT_UI,
          fontSize: '14px',
          color: '#F2EDE4',
        })
        .setOrigin(0.5)
        .setScrollFactor(0),
    );

    const barW = 236;
    const barX = VIEW_W / 2 - barW / 2 + 18;
    const baseY = rows.length > 1 ? 112 : 122;

    rows.forEach((r, i) => {
      const y = baseY + i * 58;
      const max = Math.max(1, r.max);
      // 只有一行时标题已经写了这一行的名字，行首不再重复一遍「太平军 太平军」
      if (rows.length > 1) {
        overlay.add(
          this.add
            .text(barX - 10, y, r.label, {
              fontFamily: FONT_UI,
              fontSize: '11px',
              color: i === 0 ? '#F0C419' : '#C2BCD1',
            })
            .setOrigin(1, 0.5)
            .setScrollFactor(0),
        );
      }
      overlay.add(
        this.add
          .rectangle(barX, y, barW + 2, 12, PALETTE.ink, 0.9)
          .setOrigin(0, 0.5)
          .setStrokeStyle(1, PALETTE.greyPlum)
          .setScrollFactor(0),
      );
      const fill = this.add
        .rectangle(barX + 1, y, Math.max(1, (barW * r.before) / max), 10, r.color)
        .setOrigin(0, 0.5)
        .setScrollFactor(0);
      overlay.add(fill);
      const lost = Math.max(0, r.before - r.after);
      // 单行时标题已经写了这一行的名字（「太平军」），行内再写一遍就成了
      // 「太平军 / 太平军 −45」（实拍里读着像打错字）。单行只留数字。
      const tag = rows.length > 1 ? `${r.label} ` : '';
      const endText = r.after <= 0 ? `${tag}血条清零` : `${tag}−${lost}`;
      overlay.add(
        this.add
          .text(barX, y + 16, lost > 0 ? endText : `${tag}未变`, {
            fontFamily: FONT_UI,
            fontSize: '10px',
            color: lost > 0 ? '#E85C4A' : '#948DAB',
          })
          .setOrigin(0, 0.5)
          .setScrollFactor(0),
      );
      overlay.add(
        this.add
          .text(barX + barW, y + 16, `${r.after} / ${max}`, {
            fontFamily: FONT_UI,
            fontSize: '9px',
            color: '#948DAB',
          })
          .setOrigin(1, 0.5)
          .setScrollFactor(0),
      );
      this.tweens.add({
        targets: fill,
        width: (barW * r.after) / max,
        // 清零那一条慢一点：最后一段血要看得见它是怎么没的
        duration: r.after <= 0 ? 1400 : 900,
        delay: 260 + i * 160,
        ease: 'Quad.easeInOut',
        onComplete: () => {
          if (r.after <= 0) fill.setFillStyle(PALETTE.greyPlum).setVisible(false);
        },
      });
    });

    this.time.delayedCall(1500 + rows.length * 260, () => {
      overlay.destroy();
      // 让玩家手动继续，避免一眨眼就错过
      this.showCard(note.title, note.lines, () => {
        setHudVisible(true);
        next();
      });
    });
  }

  /* ==================== 节点调度 ==================== */

  /**
   * 切节点门禁：整段 async 流程（含 `await buildWorld`）都要把世界逻辑冻住。
   *
   * 旧版 startNode 在换图让出的那一帧里，mode 还是上一幕、玩家还在上一幕坐标，
   * 而 nodeBusy 已被提前置回 false —— 护送幕的「抵达终点」判定于是二次命中
   * completeNode()，把刚要进场的天京经营节点标记完成并排队跳到内讧幕。
   * 玩家看到的就是经营面板闪一下就没了（甲方截图，面板只活了约 500ms）。
   */
  private async startNode(index: number): Promise<void> {
    const ticket = ++this.nodeStartSeq;
    this.transitioning = true;
    this.nodeBusy = true;
    this.closeWeaponBag('auto');
    try {
      await this.startNodeInner(index);
    } finally {
      // 只有最后一次调用有权解锁：并发/重试时旧流程的 finally 不能提前放开门禁
      if (ticket === this.nodeStartSeq) {
        this.transitioning = false;
        // 中途抛错也不能把节点永久锁死（历史上 transitioning 卡住会让波次停摆）
        if (this.nodeBusy) this.nodeBusy = false;
      }
    }
  }

  /**
   * 场景音乐：战斗（含全部副本）→ battle；第二幕 → taiping；其余鸦片战争场景 → humen。
   * 同一个曲目重复调用是空操作，所以节点之间切来切去不会重头再响。
   */
  private syncBgm(): void {
    if (this.dungeon || this.mode === 'combat') {
      bgm.play('battle');
      return;
    }
    // 走幕数据里的 `bgm` 字段（core/bgm.ts 的 ACT_SONG 是唯一映射），不在场景里硬编码幕 id
    bgm.play(songIdOfAct(this.act?.bgm));
  }

  private async startNodeInner(index: number): Promise<void> {
    const nodeId = this.act.nodes[index];
    const node = this.bundle.nodes.find((n) => n.id === nodeId);
    if (!node) {
      this.finishAct();
      return;
    }
    this.node = node;
    this.nodeIndex = index;
    // 太平军血条只由幕 / 节点配置推导（core/factionHealth.ts），这里不写存档：
    // 重进这一幕、重打这一节点都拿到同一个预设值，不会带进上一轮的残血。
    // 新场景（含同一节点重试）都从「还没念收尾台词」开始，收尾闸门只在本节点内生效。
    this.outroPlayedFor = null;
    this.settledNodeFor = null;
    // 血条演出同理：重试 / 换节点都要从「还没演过」开始，否则第二次打就再也看不到那段演出
    this.factionDropFor = null;
    // 换图是 await：模式必须在这个异步窗口之前切过去，否则让出的一帧里
    // updateWorld 仍会按上一幕的模式跑完成判定（护送 → 经营串幕的根因）。
    this.mode = ((node.params.mode as Mode) ?? 'explore') as Mode;
    this.syncBgm();
    // 左上角战役条：幕名 · 这一场 + 年份（老师评审时要一眼看出打的是哪一段史实）
    emitSceneLabel({
      act: this.act.name,
      title: node.title ?? this.act.name,
      year: node.year,
      // 甲方要求：背景上要写清时间、地点、对方出兵数量
      ...(node.banner
        ? { time: node.banner.time, place: node.banner.place, enemy: node.banner.enemy }
        : {}),
    });
    // nodeBusy 保持 true 直到本节点完全就绪（函数末尾统一放开）。
    // 旧版在这里提前置 false，正好把 async 换图窗口暴露给上一幕的完成判定。
    this.wavePending = false;
    this.waveIndex = -1;
    this.bossSpawned = false;
    // 双舰剧本按「这一场」重置：重打海战 / 切到下一节点都要从头播报
    this.duelPhasesShown.clear();
    this.finalePlayed = false;
    this.finaleStage = 'none';
    this.finaleChargeMs = 0;
    this.enemyLevel = Number(node.params.recommended_level ?? this.save.player.level);

    // 先清理上一节点的实体，再构建/保留地图。
    // 注意顺序：buildWorld 会创建本幕的可交互物，必须在 clearWorldObjects 之后调用，
    // 否则新生成的对象会被立刻销毁（曾出现过的 bug）。
    this.clearEnemies();
    this.clearProjectiles();
    this.clearFloorItems();
    this.clearAllies();
    this.clearTemplateState();
    this.manageUI?.destroy();
    this.manageUI = null;
    this.manage = null;
    hideOverlay();

    const mapRef = (node.map_ref as string | null) ?? null;
    // 布景地图和真实关卡地图互斥：先清旧的（含它烘出来的地面纹理），
    // 否则上一场的整片地面会压在新地图/新布景上（孤儿地面老问题）。
    this.clearBackdrop();
    if (mapRef && (!this.map || this.map.def.id !== mapRef)) {
      this.clearWorldObjects();
      await this.buildWorld(mapRef);
    } else if (!mapRef) {
      // 无地图节点（过场 / 抉择）：上一关的世界必须整个收掉，否则布景铺不上
      //（`showBackdrop()` 见到 `this.map` 还在就直接 return），屏幕上会停着上一场的战场。
      this.teardownWorld();
      if (node.backdrop_map) void this.showBackdrop(node.backdrop_map);
    }

    this.carrying = false;
    this.cratesDelivered = 0;
    this.crateTarget = Number(node.params.crate_target ?? 8);
    // 上一幕的「!」标记与闸门不能带进这一幕
    this.npcTalked = false;
    this.npcTalkObjId = null;
    this.npcDialogueRef = null;
    this.npcMark?.destroy();
    this.npcMark = null;

    const stats = effectiveStats(
      this.save.player.level,
      this.save.knowledge.length,
      this.save.equipment,
      this.cfg,
    );
    // 没有地图的节点（过场 / 抉择）不会建 world，也就没有 player。
    // 正常流程里玩家是从上一关走进来的，player 还在；但直接起在无图节点时
    // （探针跳节点、以后做「从章节菜单选关」）会拿到 null，旧版在这里直接崩。
    if (this.player) {
      // 抉择留下的我方修正只在这一场战斗里生效
      const mod = this.mode === 'combat' ? this.save.choice_effects?.pending : undefined;
      if (mod) {
        if (mod.player_atk_pct) stats.atk = Math.max(1, Math.round(stats.atk * (1 + mod.player_atk_pct / 100)));
        if (mod.player_def_pct) stats.def = Math.max(0, Math.round(stats.def * (1 + mod.player_def_pct / 100)));
      }
      this.player.resetForNode(stats);
      this.applyEquippedWeapon();
      // 重试必须回到关卡出生点：以前只把 alive 翻回 true，玩家还站在倒下的位置，
      // 看起来就是「原地诈尸」。地图没换时 buildWorld 不会重跑，这一步得在这里做。
      const spawn = this.map?.def.spawn;
      if (spawn) this.player.rig.setPosition((spawn.x + 0.5) * TILE, (spawn.y + 0.5) * TILE);
    }

    // 第一幕「搬鸦片箱投销烟池」的 pickup 是专属可交互物，只在探索关有意义。
    // 战斗 / 经营 / 护送关里出现就会串幕（天京战场残留两箱、头顶还带金色标记）。
    // 数据层已把太平天国三张图的 pickup 换成静态布景，这里是兜底防线：
    // 任何地图误带 pickup 进非探索关，都不会被画出来、也不会出现在交互候选里
    // （findNearObject 会跳过 rect.visible === false 的物件）。
    if (this.mode !== 'explore' || this.crateTarget <= 0) {
      for (const o of this.worldObjects) {
        if (o.def.kind === 'pickup') this.hideWorldObject(o);
      }
    }

    switch (this.mode) {
      case 'explore':
        this.setupExplore();
        break;
      case 'combat':
        this.setupCombat();
        break;
      case 'escort':
        this.setupEscort();
        break;
      // 过场自己负责「开场对白 → 结算」；经营 / 抉择的面板会盖住对白框，
      // 两者都等开场对白读完再登场（见下面的 showPanel），不在这里立刻建。
      case 'cutscene':
      case 'management':
      case 'choice':
        break;
    }

    // 虚拟摇杆与三个战斗键只在「要走动」的模式下出现。
    // 经营/抉择/过场都是纯面板操作，摇杆压上去会盖住面板文字（截图里已经发生过）。
    setControlsVisible(this.mode === 'explore' || this.mode === 'combat' || this.mode === 'escort');
    // 「炮」只在战斗幕出现（甲方要求：别的场景不该留一个按不动的技能键）
    setCannonVisible(this.mode === 'combat' && !!this.cfg.skills?.humen_cannon);

    // 每个场景都要有开场对白，并且明确「这一场有谁、这句是谁说的」（v1.8.7）。
    // 面板类场景原先直接把对白框盖住（经营是 DOM 面板、抉择是全屏遮罩），
    // 所以把它们延后到对白读完；有情境卡时则等卡片关掉再读，避免三层叠在一起。
    const dref = node.dialogue_ref as string | undefined;
    const hasBanner = !!node.banner;
    const showPanel = () => {
      if (this.mode === 'management') this.setupManagement();
      else if (this.mode === 'choice') this.setupChoice();
    };
    if (this.mode === 'cutscene') {
      // 过场：开场对白读完 → 结算（结算里还会播本场的收尾对白）
      this.setupCutscene();
    } else if (!hasBanner) {
      if (dref) this.playDialogue(dref, showPanel);
      else showPanel();
    }

    // 战斗开场情境卡：时间 / 地点 / 双方兵力（甲方要求「背景上写清这三样」）。
    // 必须放在节点就绪之后、对白之前不需要——它是全屏卡片，对白会被它盖住，
    // 所以对白在卡片之后才开始读（playDialogue 只是创建实例，未 active 时不显示）。
    if (node.banner) {
      emitSceneLabel({
        act: this.act.name,
        title: node.title ?? this.act.name,
        year: node.year,
        time: node.banner.time,
        place: node.banner.place,
        enemy: node.banner.enemy,
      });
      this.showBattleIntro(node.banner, () => {
        // 卡片关掉后才真正开打（见 setupCombat 里的说明）。
        // 有开场对白的，要等对白读完再上第一波——否则敌人会在对话条后面推进来。
        const startWaves = () => {
          // 模板分派统一在 `beginCombat()`：斩首不开波次、突围走限时合围
          this.beginCombat();
        };
        const afterCards = () => {
          if (dref && this.mode !== 'cutscene') {
            this.playDialogue(dref, startWaves);
          } else {
            startWaves();
          }
        };
        // v2.6：有双舰剧本的海战，在「时间地点兵力」卡之后再看一张「致远 vs 吉野」
        // 实力对照卡，然后才进对白与第一波。其它关卡仍是原来的一张卡。
        if (node.ship_duel) this.showShipCompare(node.ship_duel, afterCards);
        else afterCards();
      });
    }

    // 世界与模式都已就绪，此时才允许本节点被完成
    this.nodeBusy = false;
    this.pushHud();
  }

  /**
   * 清掉无地图节点的布景：`MapRenderer.destroy()` 会连自己烘的地面纹理一起 remove，
   * 只 destroy 显示对象会留下不透明全屏贴图盖住下一张地图（见 MapRenderer 的注释）。
   */
  private clearBackdrop(): void {
    this.backdropBuildSeq++;
    this.cutsceneBackdrop?.destroy();
    this.cutsceneBackdrop = null;
  }

  /**
   * 无地图节点的纯布景：只铺一层瓦片，让对白不要再浮在黑色空场上。
   *
   * 刻意不复用 `buildWorld()`：那条路径会创建玩家、相机跟随、可交互物和敌人波次，
   * 过场里一多出个小人站在场地中央，看着就像「剧情没结束就开始玩了」。
   * 这里只做 loadMap + new MapRenderer，镜头固定 0,0（地图正好一屏）。
   */
  private async showBackdrop(mapId: string): Promise<void> {
    const ticket = ++this.backdropBuildSeq;
    const def = await dataLoader.loadMap(mapId);
    // loadMap 是异步的：这期间可能已经切到下个节点（包括有地图的关卡），
    // 或者玩家退出了场景。两种情况下都要把这张迟到的布景丢掉。
    if (ticket !== this.backdropBuildSeq || !this.scene.isActive() || !this.cameras?.main) return;
    if (this.map || this.node?.map_ref) return;
    this.cameras.main.stopFollow();
    this.cameras.main.setScroll(0, 0);
    this.cutsceneBackdrop = new MapRenderer(this, def);
  }

  /** 收掉地图顶带的远景条与渐变暗影（它们直接挂在显示列表上，没人替我们清）。 */
  private clearHorizonParts(): void {
    for (const o of this.horizonParts) o.destroy();
    this.horizonParts = [];
  }

  /**
   * 收掉上一关的整个世界（地图 / 小人 / 布景 / 远景），给「无地图节点」腾地方。
   *
   * 为什么要收：过场 / 抉择节点的 `map_ref` 是 null，`showBackdrop()` 里有一句
   * `if (this.map || this.node?.map_ref) return;` —— 只要上一关的地图还在，
   * 布景就永远不会铺上，屏幕上停着上一场的战场。甲方截图里「马关条约」的抉择页
   * 背后是黄海海战的甲板、还站着小人，就是这条。
   *
   * 收干净之后 `updateWorld()` 会走「没有世界」那条早退分支（对白照常推进），
   * 下一个有地图的节点由 `buildWorld()` 重新建小人并套上装备。
   */
  private teardownWorld(): void {
    this.clearWorldObjects();
    this.atmosphereObjects.forEach((o) => o.destroy());
    this.atmosphereObjects = [];
    this.crowdSprites.forEach((s) => {
      this.tweens.killTweensOf(s);
      s.destroy();
    });
    this.crowdSprites = [];
    this.crowdSolids.clear();
    this.propSprites.forEach((p) => p.img.destroy());
    this.propSprites = [];
    this.floorItems.forEach((f) => this.destroyFloorItem(f));
    this.floorItems = [];
    this.clearHorizonParts();
    this.seaTiles.clear();
    this.stopOpiumSmoke?.();
    this.stopOpiumSmoke = null;
    this.map?.destroy();
    this.map = null;
    if (this.player) {
      this.tweens.killTweensOf(this.player.rig);
      this.player.rig.destroy();
      this.player = null as unknown as Player;
    }
    this.camFollow = null;
    this.cameras.main.stopFollow();
    this.cameras.main.setScroll(0, 0);
  }

  private async buildWorld(mapId: string): Promise<void> {
    // 重入保护：`buildWorld` 是 async，第一行就在等 `loadMap`。
    // 如果这期间又有人调了一次（切节点 / 重进关卡撞在一起），两个执行流会各自往下跑，
    // 后者的 `this.map?.destroy()` 看到的是**前者刚建好的实例**，把前者的地图销毁掉；
    // 而前者自己那张 map / ground 纹理、人群贴图、远景条就此失去引用，永远留在显示列表上。
    // 表现就是：虎门炮台那张图里凭空多出销烟池的 10 个围观百姓 + 3 张地面纹理。
    // 用一个序号做「最后一次调用说了算」：后来的直接让前面那个作废。
    const ticket = ++this.worldBuildSeq;
    const def = await dataLoader.loadMap(mapId);
    if (ticket !== this.worldBuildSeq) return;
    // 载入地图是异步的：这期间玩家可能已经切场景/退出关卡（场景 shutdown 会把
    // camera 管理器一起销毁），此时再往下走会抛
    // "Cannot read properties of undefined (reading 'setBounds')"。
    if (!this.scene.isActive() || !this.cameras?.main) return;
    this.map?.destroy();
    this.clearWorldObjects();
    // 氛围层不进 worldObjects，换图时先销毁旧的（否则每换一张图多蒙一层黑）。
    // 只对第三幕生效；其它幕返回空数组，画面一个像素都不变。
    this.atmosphereObjects.forEach((o) => o.destroy());
    this.atmosphereObjects = applyBattleAtmosphere(this, this.act?.id);
    // 围观百姓是直接 add 到显示列表的（不进 worldObjects，否则会变成可交互目标），
    // 所以换图时必须自己收：`MapRenderer.destroy()` 只清它自己的图层。
    // 漏了这一步的后果不是「多画几个人」那么轻——上一张图（销烟池）的 10 个百姓
    // 会原地留在下一张图（虎门炮台）的战场上，玩家看到一排水灵灵的大脑袋，
    // 既不能打也不能互动，还挡路。这个 bug 是截图评审抓出来的，断言全绿时它照样在。
    this.crowdSprites.forEach((s) => {
      this.tweens.killTweensOf(s);
      s.destroy();
    });
    this.crowdSprites = [];
    this.crowdSolids.clear();
    this.propSprites.forEach((p) => p.img.destroy());
    this.propSprites = [];
    this.floorItems.forEach((f) => this.destroyFloorItem(f));
    this.floorItems = [];
    // 远景条与它脚下的渐变暗影是直接 add 到显示列表的（不进 worldObjects / atmosphereObjects），
    // 换图 / 收掉世界时要自己收：留着的话，下一张图那条透明的天空带里会透出上一关的远景。
    this.clearHorizonParts();

    this.map = new MapRenderer(this, def);
    // 海水当碰撞格：船把海面推过来之后，玩家与敌人都不能站进去
    // （否则敌人被打退到海里就再也打不到，闪现进水坑也出不来）。
    // 围观百姓也走这里：人物站在场上是「体积」，不是地形，所以不进 JSON 的碰撞层。
    this.map.extraSolid = (wx, wy) => this.isSeaAt(wx, wy) || this.isCrowdAt(wx, wy);
    // 地图顶上留了 `sky_rows` 行不画地砖：在那条带上叠远景（天空 + 海 + 敌舰剪影），
    // 战斗时才有「炮台外就是海面」的情境（玩家要求「战斗的时候也要有背景」）。
    // 远景放在地面层之下，靠地砖的透明区露出来；实体仍在它上面，走过那条带不会被挡。
    if ((def.sky_rows ?? 0) > 0) {
      // 1.6 倍：见 `horizonImage` 的注释——原尺寸的船太小，放太大又跟场上的小人抢视觉。
      // 放大后宽度 768 > 480，所以左右居中裁掉两头。
      //
      // 纵向**必须是「顶边贴 0、往下溢出」**，不能底边对齐：
      // 这条带的上半截会被顶部战役条（标题 + 时间地点 + 敌方兵力，约 70px）盖住，
      // 底边对齐的话敌舰正好长在那块被盖掉的位置上——截图里只剩几根桅杆露出来，
      // 看着像背景没画好。顶边贴 0 让船身落在可见的下半段，桅杆被 UI 压住也不碍事，
      // 读起来反而像「远处的船被台沿挡住」，比整艘船悬在空地中间更合理。
      const ZOOM = 1.6;
      // 两张专用远景条，各自只认自己的关卡，其它关卡继续走 dusk：
      //   · tp_act2 + 城破之战 → 火光 / 浓烟 / 城墙（1864 天京）
      //   · 第三幕 + tp_sea 海战 → 铅灰浓云 / 蒸汽铁甲舰 / 煤烟硝烟（1894 大东沟）
      // 判据都走 constants 里的唯一真值，别在场景里写死 act id 或图集名。
      // 缺图时 horizonImage 自动逐级回退 dusk，不会黑屏。
      const horizonPrefer: 'cityfall' | 'jiawu' | 'dusk' =
        def.tileset === TP_TILESET_ID ? 'cityfall'
          : (atmosphereEnabled(this.act?.id) && def.tileset === SEA_TILESET_ID) ? 'jiawu'
            : 'dusk';
      const horizon = horizonImage(this, DEPTH.ground - 1, horizonPrefer, ZOOM)
        .setScrollFactor(0)
        .setPosition(-(VIEW_W * (ZOOM - 1)) / 2, 0);
      this.horizonParts.push(horizon);
      // 海面与石台的交界：铺一层很淡的暗影，让「海在远处、台子在前」有纵深。
      // 没有这层的话，海平线与第一行地砖是一条刀刃般的硬线，看着像两张图上下拼接。
      // 注意**只压在海这一侧**（bandBottom 之上），不能越过 bandBottom：
      // 越过去就会把战场第一行地砖也压暗，读成「地砖上有一道黑边」——第一版就是这么错的。
      const bandBottom = Math.min(VIEW_H, HORIZON_H * ZOOM);
      const fade = this.add.graphics().setDepth(DEPTH.ground).setScrollFactor(0);
      this.horizonParts.push(fade);
      for (let i = 0; i < 8; i++) {
        fade.fillStyle(PALETTE.ink, 0.06 + i * 0.03);
        fade.fillRect(0, bandBottom - 8 + i, VIEW_W, 1);
      }
    }
    // 渲染顺序：地图 graphics 在 depth 0/10，实体在 20+
    for (const layer of def.layers) void layer;

    // 孤儿地面层兜底清理。放在这里而不是 `new MapRenderer` 之后紧接着：
    // 构造函数回来时 `groundKey` 还是 null（要点进 `drawGround` 才有），
    // 那时候比较 key 会把「刚建好的这一张」也当成孤儿删掉——地面直接黑成一片。
    // 所以等地图确实烘完（这里之后不会再画地面）再清。
    this.sweepOrphanGrounds();

    const spawn = { x: (def.spawn.x + 0.5) * TILE, y: (def.spawn.y + 0.5) * TILE };

    if (!this.player) {
      const weaponId = this.selectedWeaponId();
      const weapon = this.cfg.weapons[weaponId];
      this.player = new Player(
        this,
        spawn.x,
        spawn.y,
        {
          bodyColor: PALETTE.greenDark,
          weaponColor: PALETTE.greyLight,
          // 五幕玩家各穿各的：幕数据里写 `player_unit`，别在场景里按 act id 写死
          unit: this.act?.player_unit,
        },
        weapon,
      );
    } else {
      this.player.rig.setPosition(spawn.x, spawn.y);
    }
    // 军舰碾出来的海面只有玩家进不去（敌人是小艇，可以从水上逼近）
    this.player.setBlocker((x, y) => this.isSeaAt(x, y));
    // 波次强化的「火线」同时加快弓与全部近战武器，倍率取**当前武器实例**自己的状态；
    // 其它远程（火枪 / 机枪）不参与强化，保持 config.json 里的原始射速。
    // 钩子在每次 tryAttack 时调用，所以战斗内换武器会自动切到新武器的倍率，无需重设。
    this.player.setHasteHook(() => {
      const cls = this.currentUpgradeClass();
      return cls === 'other' ? 1 : hasteMult(this.currentUpgrades(), this.upgradeTuning());
    });

    // 故意**不用** `setBounds`：Phaser 的 `clampX` 是
    //   bx = bounds.x + (displayWidth - width) / 2
    // 其中 displayWidth 是逻辑单位（480）、width 是后缓冲像素（960），zoom≠1 时两者混算，
    // 结果 scrollX 会被永久钉在 -240/-135，整张地图偏右下半个屏幕（实测截图就是这样）。
    // `useBounds` 默认 false，不调 setBounds 就不会触发那套钳制；
    // 本项目的战场正好一屏，边界钳制由 cameraScrollTarget 用纯逻辑坐标做。
    this.cameras.main.setScroll(0, 0);
    // 摄像机自己算跟随，不用 `startFollow`。
    // 原因：开了 RENDER_SCALE 之后 `Camera.follow` 的公式是
    //   scrollX = 目标.x - followOffset.x - originX
    // 其中 originX 是**后缓冲像素**（origin 0.5 → 480），而 scroll/目标坐标都是逻辑单位，
    // 两套单位在 zoom 之后混在一起，实测 scroll 会变成 -240/-135 这种「差半屏」的值，
    // 画面整体被推到右下四分之一。手动写就没有这层歧义：一律用逻辑坐标。
    this.cameras.main.stopFollow();
    this.camFollow = { lerp: 0.14 };
    this.snapCameraToPlayer();
    this.worldBuilt = true;
    void this.worldBuilt;

    // 地图上的可交互物
    for (const obj of def.objects) {
      this.spawnWorldObject(obj);
    }

    // 虎门销烟：池子常驻淡烟。只在 data 声明了 scene_decor 的图上起，别的图零影响；
    // 重建世界时先停上一轮，避免两个 timer 同时往池子上冒烟。
    this.stopOpiumSmoke?.();
    this.stopOpiumSmoke = null;
    if (def.scene_decor === HUMEN_DECOR_ID) {
      const pool = def.objects.find((o) => o.kind === 'deposit');
      if (pool) {
        this.stopOpiumSmoke = startOpiumSmoke(this, (pool.x + 0.5) * TILE, (pool.y + 0.5) * TILE);
      }
    }
  }

  /**
   * 把镜头对准玩家（逻辑坐标）。
   * 可视范围恒为 480×270 —— 后缓冲是它的 R 倍，zoom 也是 R，两者抵消，
   * 所以这里完全不出现 RENDER_SCALE。
   */
  private cameraScrollTarget(): { x: number; y: number } {
    const cam = this.cameras.main;
    const z = cam.zoom > 0 ? cam.zoom : 1;
    const w = cam.width / z; // 逻辑可视宽
    const h = cam.height / z;
    const maxX = Math.max(0, (this.map?.pixelWidth ?? VIEW_W) - w);
    const maxY = Math.max(0, (this.map?.pixelHeight ?? VIEW_H) - h);
    return {
      x: Phaser.Math.Clamp(this.player.x - w / 2, 0, maxX),
      y: Phaser.Math.Clamp(this.player.y - h / 2, 0, maxY),
    };
  }

  private snapCameraToPlayer(): void {
    if (!this.player) return;
    const t = this.cameraScrollTarget();
    this.cameras.main.setScroll(t.x, t.y);
  }

  /** 每帧的平滑跟随，手感沿用原来 startFollow(lerp=0.14) 的松紧度 */
  private updateCameraFollow(): void {
    if (!this.camFollow || !this.player || !this.player.alive) return;
    const cam = this.cameras.main;
    const t = this.cameraScrollTarget();
    const k = this.camFollow.lerp;
    cam.scrollX += (t.x - cam.scrollX) * k;
    cam.scrollY += (t.y - cam.scrollY) * k;
  }

  /**
   * 玩家当前选定的武器 id。唯一真值在 `save.selected_weapon`（纯函数解析，见
   * `core/weaponSelection.ts`）。**解锁过弓不等于玩家想用弓** —— 旧版这里写着
   * `if (save.weapons.includes('wp_bow')) return 'wp_bow'`，是「开局选刀、进局变弓」的根因之一。
   */
  private selectedWeaponId(): string {
    return resolveSelectedWeapon(this.save, this.cfg);
  }

  /**
   * 装备「存在感」P1 + v1.8 武器选择一致性：把**选定武器**真正装到手上。
   *
   * 射程 / 攻速 / 倍率 / 近远程形态 / 手中条状物颜色全部跟着 config.json 走。
   * 所有进关 / 换图 / 重试 / 换装路径都走这里，保证「开局选了什么，整局就是什么」；
   * 剧情掉落与节点奖励不再碰 `player.weapon`，只往解锁列表里加一项。
   */
  private applyEquippedWeapon(keepCooldown = false): void {
    const ref = this.selectedWeaponId();
    const w = this.cfg.weapons[ref];
    if (!w) return;
    const tint: Record<string, number> = {
      wp_dao: PALETTE.greyLight,
      wp_bow: PALETTE.brown,
      wp_crowbar: PALETTE.sand,
      wp_matchlock: PALETTE.redSoft,
      wp_mg: PALETTE.blueLight,
    };
    const color = tint[ref] ?? PALETTE.greyLight;
    // 战斗内换装保留攻击冷却；进关卡 / 节点奖励解锁武器仍是原来的归零语义
    if (keepCooldown) this.player.swapWeapon(w, color);
    else this.player.setWeapon(w, color);
  }

  /* ==================== 战斗内背包：切换武器（设计书 4.3.8） ====================
   *
   * 规则沿用现有的全屏面板做法（`showUpgradeCard` / 战败面板）：
   *   - 世界冻结：updateWorld 开头早退，敌人、投射物、波次判定都不再推进；
   *   - 输入关闸：setInputEnabled(false) + setControlsVisible(false) + controls.reset()；
   *   - 界面状态：setHudVisible(false) 收起 UIScene 整块 HUD 与顶部按钮，
   *     setWeaponBagVisible(true) 让 UIScene 不再响应「暂停」，两层面板不叠加；
   *   - 出口兜底：节点完成 / 副本结算 / 战败 / 切节点 / 阵亡都会置 nodeBusy 等
   *     门禁标志，updateWorld 每帧复检，失效即自动收起（各出口另有显式调用）。
   *
   * 切换的真值只有一处：`save.equipment.weapon`。提交成功后重算 effectiveStats →
   * Player.applyEquipmentStats（保血量 / 存活 / 冷却）→ applyEquippedWeapon(true)
   * 换掉 player.weapon（playerAttack 每帧读它）→ pushHud 刷新武器名。
   */

  private weaponBagGate(): WeaponBagGate {
    return {
      mode: this.mode,
      nodeBusy: this.nodeBusy,
      transitioning: this.transitioning,
      storyFailOpen: this.storyFailOpen,
      dungeonResultOpen: this.dungeonResultOpen,
      introOpen: this.introOpen,
      upgradeOpen: this.upgradeOpen,
      cardOpen: this.pendingCardTap !== null,
      dialogueActive: this.dialogue?.isActive ?? false,
      playerAlive: this.player?.alive ?? false,
      sceneActive: this.scene.isActive(),
      scenePaused: this.scene.isPaused(),
      cfgLoaded: !!this.cfg && !!this.save,
      bagOpen: this.weaponBagOpen,
    };
  }

  /** 打开（UIScene 按钮 / B 键 / 探针都走这里）。不可切换状态只给一条 toast，不改任何状态。 */
  private openWeaponBag(): void {
    const gate = canOpenWeaponBag(this.weaponBagGate());
    if (!gate.ok) {
      if (gate.reason !== 'panel_conflict') emitToast(gate.message, 1200);
      return;
    }
    // 上一次「不可切换」的 toast 还挂在 DOM 层时，会横压在面板列表上
    hideToast();
    hideNotice();
    const options = listWeaponOptions(this.save, this.cfg, dataLoader.getItems());
    this.weaponBagOpen = true;
    this.weaponBagOptions = options;
    this.weaponBagCursor = Math.max(0, options.findIndex((o) => o.available));
    this.weaponBagScroll = 0;
    this.weaponBagMessage = options.some((o) => o.available)
      ? '战斗已暂停 · 选中后立即生效'
      : '背包里没有可切换的武器';
    this.weaponBagHudBefore = getHudVisible();
    setInputEnabled(false);
    setControlsVisible(false);
    setHudVisible(false);
    setWeaponBagVisible(true);
    controls.reset();
    this.bindWeaponBagKeys();
    this.renderWeaponBag();
  }

  /**
   * 关闭。`cancel` 给一句回执；`switched` 由调用方另发换装 toast；
   * `auto` 是战斗结束 / 状态失效时的静默收起，不打扰玩家。
   */
  private closeWeaponBag(reason: 'cancel' | 'switched' | 'auto' = 'cancel'): void {
    if (!this.weaponBagOpen) return;
    this.weaponBagOpen = false;
    this.unbindWeaponBagKeys();
    // 场景 SHUTDOWN 也会走到这里，那时 Phaser 可能已经把 container 收掉了
    if (this.weaponBagPanel?.active) this.weaponBagPanel.destroy();
    this.weaponBagPanel = null;
    this.weaponBagOptions = [];
    this.weaponBagMessage = '';
    setWeaponBagVisible(false);
    setHudVisible(this.weaponBagHudBefore);
    setInputEnabled(true);
    setControlsVisible(
      isCombatPlayable(this.mode) && !this.nodeBusy && !this.storyFailOpen && !this.transitioning,
    );
    controls.reset();
    if (reason === 'cancel') emitToast('已取消切换，继续战斗', 1000);
  }

  private bindWeaponBagKeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const on = (event: string, fn: () => void): void => {
      kb.on(event, fn);
      this.weaponBagKeys.push({ event, fn });
    };
    on('keydown-ESC', () => this.closeWeaponBag('cancel'));
    on('keydown-UP', () => this.moveWeaponBagCursor(-1));
    on('keydown-DOWN', () => this.moveWeaponBagCursor(1));
    on('keydown-ENTER', () => this.confirmWeaponBag());
    // 空格**不做确认键**：它就是战斗里的攻击键，玩家开着面板顺手按空格想砍一刀，
    // 会当场把高亮那件装备上（面板提示也只写了 Enter / 1-4）。v3.2 去掉。
    const numberKeys = ['ONE', 'TWO', 'THREE', 'FOUR'];
    numberKeys.forEach((key, i) => on(`keydown-${key}`, () => this.selectWeaponAt(this.weaponBagScroll + i)));
  }

  private unbindWeaponBagKeys(): void {
    const kb = this.input.keyboard;
    for (const { event, fn } of this.weaponBagKeys) kb?.off(event, fn);
    this.weaponBagKeys = [];
  }

  private moveWeaponBagCursor(delta: number): void {
    const n = this.weaponBagOptions.length;
    if (n === 0) return;
    this.weaponBagCursor = (this.weaponBagCursor + delta + n) % n;
    if (this.weaponBagCursor < this.weaponBagScroll) this.weaponBagScroll = this.weaponBagCursor;
    if (this.weaponBagCursor >= this.weaponBagScroll + WEAPON_BAG_ROWS) {
      this.weaponBagScroll = this.weaponBagCursor - WEAPON_BAG_ROWS + 1;
    }
    this.renderWeaponBag();
  }

  private confirmWeaponBag(): void {
    const o = this.weaponBagOptions[this.weaponBagCursor];
    if (o) this.selectWeaponOption(o.id);
  }

  private selectWeaponAt(index: number): void {
    const o = this.weaponBagOptions[index];
    if (o) this.selectWeaponOption(o.id);
  }

  /**
   * 一次选择 = 校验 → 原子提交 → 落盘 → 同步角色。任一环失败都停在面板里，
   * 用一行消息说明原因，且（commit 已有快照）绝不留下装备换了背包没换的半状态。
   */
  private selectWeaponOption(optionId: string): void {
    if (!this.weaponBagOpen) return;
    const planned = planWeaponSwap(this.save, this.cfg, optionId, dataLoader.getItems());
    if (!planned.ok) {
      this.weaponBagMessage = planned.message;
      this.renderWeaponBag();
      return;
    }
    const committed = commitWeaponSwap(this.save, planned.plan);
    if (!committed.ok) {
      this.weaponBagMessage = committed.message;
      this.renderWeaponBag();
      return;
    }
    try {
      persist();
    } catch {
      // localStorage 写失败（配额 / 隐私模式）：内存态也要还原，否则 HUD 与存档不一致
      rollbackWeaponSwap(this.save, committed.snapshot);
      this.weaponBagMessage = SWAP_REJECT_TEXT.switch_failed;
      this.renderWeaponBag();
      return;
    }
    this.syncPlayerAfterWeaponSwap();
    this.closeWeaponBag('switched');
    emitToast(`换上 ${committed.item.name}　${planned.plan.deltaText}`, 1600);
  }

  /** 属性 / 攻击逻辑 / HUD 三处同步，但不动血量、存活、冷却、位置 */
  private syncPlayerAfterWeaponSwap(): void {
    const stats = effectiveStats(
      this.save.player.level,
      this.save.knowledge.length,
      this.save.equipment,
      this.cfg,
    );
    this.player.applyEquipmentStats(stats);
    this.applyEquippedWeapon(true);
    this.pushHud();
  }

  private renderWeaponBag(): void {
    if (this.weaponBagPanel?.active) this.weaponBagPanel.destroy();
    const c = this.add.container(0, 0).setDepth(DEPTH.overlay + 5).setScrollFactor(0);
    this.weaponBagPanel = c;
    const cx = VIEW_W / 2;
    const addText = (
      x: number,
      y: number,
      text: string,
      size: string,
      color: string,
      originX = 0.5,
    ): Phaser.GameObjects.Text =>
      this.add.text(x, y, text, { fontFamily: FONT_UI, fontSize: size, color }).setOrigin(originX, 0).setScrollFactor(0);

    // 全屏暗底故意不挂 interactive：强化卡踩过一次，底板吃点击会把「选中」变成「取消」
    c.add(this.add.rectangle(cx, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.86).setScrollFactor(0));
    c.add(
      this.add
        .rectangle(cx, 135, 340, 214, PALETTE.plumDark, 0.98)
        .setStrokeStyle(1, PALETTE.star)
        .setScrollFactor(0),
    );
    c.add(addText(cx, 36, '战斗背包 · 切换武器', '14px', '#F0C419'));
    c.add(addText(cx, 55, `当前：${this.player.weapon.name}　战斗已暂停`, '9px', '#C2BCD1'));
    c.add(addText(cx, 68, '↑↓ 选择　Enter / 1-4 装备　Esc 取消　B 收起', '8.5px', '#8E88A0'));

    const rows = this.weaponBagOptions.slice(this.weaponBagScroll, this.weaponBagScroll + WEAPON_BAG_ROWS);
    if (rows.length === 0) c.add(addText(cx, 108, '背包里没有武器装备。\n去副本里刷一把再来。', '10px', '#6B6489'));
    rows.forEach((o, i) => {
      const idx = this.weaponBagScroll + i;
      const y = 84 + i * 24;
      const picked = idx === this.weaponBagCursor;
      const box = this.add
        .rectangle(cx, y + 11, 324, 22, picked ? PALETTE.plumMid : PALETTE.ink, 0.92)
        .setStrokeStyle(1, picked ? PALETTE.star : PALETTE.greyPlum)
        .setScrollFactor(0)
        .setInteractive({ useHandCursor: true });
      box.on('pointerdown', () => this.selectWeaponOption(o.id));
      c.add(box);
      const qColor = qualityStyleOf(o.quality).text;
      c.add(addText(84, y + 1, `${idx + 1}. ${o.name}`, '9.5px', o.available || o.current ? qColor : '#6B6489', 0));
      c.add(
        addText(396, y + 1, `${o.weaponName} · ${o.kindText}`, '9px', o.available ? '#F0C419' : '#6B6489', 1),
      );
      const status = o.current
        ? '当前武器 · 重复选择无效'
        : !o.available
          ? SWAP_REJECT_TEXT[o.reason ?? 'weapon_unavailable']
          : o.deltaText;
      c.add(addText(84, y + 12, `${o.statText}　${status}`, '8.5px', o.available ? '#C2BCD1' : '#8E88A0', 0));
    });
    if (this.weaponBagOptions.length > WEAPON_BAG_ROWS) {
      c.add(addText(396, 186, `第 ${this.weaponBagScroll + 1}–${this.weaponBagScroll + rows.length} / ${this.weaponBagOptions.length} 件`, '8px', '#6B6489', 1));
    }
    c.add(addText(84, 188, this.weaponBagMessage, '9px', '#F0C419', 0));

    const btn = (x: number, label: string, fn: () => void, accent = false): void => {
      const r = this.add
        .rectangle(x, 214, 116, 18, accent ? PALETTE.redDark : PALETTE.plumMid, 0.95)
        .setStrokeStyle(1, PALETTE.ink)
        .setScrollFactor(0)
        .setInteractive({ useHandCursor: true });
      r.on('pointerdown', fn);
      c.add(r);
      c.add(addText(x, 210, label, '9px', '#F2EDE4'));
    };
    btn(cx - 64, '装备选中 Enter', () => this.confirmWeaponBag(), true);
    btn(cx + 64, '取消 Esc', () => this.closeWeaponBag('cancel'));
  }

  private spawnWorldObject(obj: MapObject): void {
    const x = (obj.x + 0.5) * TILE;
    const y = (obj.y + 0.5) * TILE;
    const color = obj.color ? Phaser.Display.Color.HexStringToColor(obj.color).color : PALETTE.plumMid;

    // 围观百姓：纯背景，不参与交互。
    // 必须排在最前——`prop` 不能往下走到销烟池那套渲染里，否则会被画成一块方块。
    //
    // 判定必须同时看 `payload`：`kind:'prop'` 是「静态布景」这一个**大类**，
    // 炮位（`obj_cannon`，payload 为空）之类的装饰也用它。第一版只判 kind，
    // 于是炮位被当成百姓、`door_N` 解析出 NaN → 兜底画成一块青紫大方块，
    // 镇守炮台那张图上凭空多出一排大脑袋。人群的判别式只有一个：编号在 `door_0..4` 之内。
    // 围观百姓分支已按甲方 m01249「把第一幕的观众也全去掉」删掉：`door_N` 不再有人画。
    // `spawnCrowd` 函数本身留着（机制还在，见它的 JSDoc），但这里不再调用。

    // 静态布景：`kind:'prop'` 且 payload 是 `SUNNY_PROPS` 里的道具名（路牌、木箱、枯骨…）。
    // 以前这一类和「销烟池」共用最后的兜底分支，被画成 12×12 的青紫色方块——
    // README D-2 说的「长廊与图鉴界面的装饰件仍是占位」就是它。
    if (obj.kind === 'prop' && obj.payload && obj.payload in SUNNY_PROPS) {
      this.spawnSunnyProp(obj.payload as SunnyProp, x, y);
      return;
    }

    if (obj.kind === 'exit') {
      // 出口：先隐藏，条件满足后显示
      const rect = this.add.rectangle(x, y, 14, 20, color).setStrokeStyle(1, PALETTE.star).setDepth(DEPTH.deco + 1);
      const label = this.add
        .text(x, y - 16, obj.label, { fontFamily: FONT_UI, fontSize: '8px', color: '#F0C419' })
        .setOrigin(0.5)
        .setDepth(DEPTH.deco + 2);
      rect.setVisible(false);
      label.setVisible(false);
      this.worldObjects.push({ def: obj, rect, label, extra: [] });
      return;
    }

    if (obj.kind === 'npc' && NPC_ART[obj.id]) {
      // NPC 也要有小人：以前林则徐是 12×12 深蓝方块，玩家以为那是块石头。
      // 有贴图就用兵种贴图那一套（`art/units/<unit>_down.png`），没有才退回方块。
      //
      // v1.8.9 层级修复：小人必须与玩家 / 敌人同属「按脚底 y 排序的实体层」。
      // 之前用 `DEPTH.deco + 1`(11)，而销烟池的池水 / 白沫 / 池沿是 12/13，
      // 林则徐站在池边时整个头被深色池水盖住，只剩身体和腿（实拍已见）。
      // 静态布景不该压在人物身上，所以统一走 `entityDepth(脚底y)`。
      const tex = `${NPC_ART[obj.id]}_down`;
      const footY = y + NPC_FOOT_OFFSET_Y;
      const depth = entityDepth(footY);
      const shade = this.add.ellipse(x, y + 6, 18, 6, PALETTE.ink, 0.28).setDepth(depth - 0.02);
      const rect = this.textures.exists(tex)
        ? markPixel(this.add.image(x, footY, tex).setOrigin(0.5, 1).setDepth(depth))
        : this.add.rectangle(x, y, 14, 18, color).setStrokeStyle(1, PALETTE.star).setDepth(depth);
      const label = this.add
        .text(x, y - 34, obj.label, {
          fontFamily: FONT_UI,
          fontSize: '8px',
          color: '#FFE08A',
          backgroundColor: '#241F35',
          padding: { x: 2, y: 1 },
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.fx)
        .setVisible(false);
      this.worldObjects.push({ def: obj, rect, label, extra: [shade] });
      return;
    }

    if (obj.kind === 'pickup') {
      // 可捡物：原来是 12×12 深棕方块摊在同色沙地上，手机上几乎看不见
      // （玩家反馈「第八个鸦片找不到」）。现在改为「亮色描边 + 箱盖高光 + 金色呼吸光晕」。
      const glow = this.add
        .rectangle(x, y, 22, 20, PALETTE.star, 0.18)
        .setDepth(DEPTH.deco);
      // 有正式贴图就用贴图（20×20 的鸦片箱），没有则退回「矩形 + 金边 + 箱盖」
      const hasArt = this.textures.exists(TEX_CRATE);
      const rect: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image = hasArt
        ? markPixel(this.add.image(x, y, TEX_CRATE).setOrigin(0.5).setDepth(DEPTH.deco + 1))
        : this.add.rectangle(x, y, 16, 14, color).setStrokeStyle(1, PALETTE.star).setDepth(DEPTH.deco + 1);
      const lid = hasArt ? null : this.add.rectangle(x, y - 4, 16, 4, PALETTE.brown).setDepth(DEPTH.deco + 2);
      this.tweens.add({
        targets: lid ? [glow, rect, lid] : [glow, rect],
        scaleX: 1.14,
        scaleY: 1.14,
        alpha: { from: 1, to: 0.72 },
        duration: 760,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      // 「找不到第 N 箱」的正面解法：每箱头顶一颗常驻金色标记，上下浮动 + 呼吸。
      // 以前只有走近了才显字（label setVisible(false)），480×256 的地图摊在手机上，
      // 远处那 20×20 的箱子跟沙地同色，玩家根本不会往角落走。
      const beacon = this.add
        .triangle(x, y - 17, 0, 7, 4.5, 0, 9, 7, PALETTE.star)
        .setOrigin(0.5)
        .setDepth(DEPTH.deco + 4);
      this.tweens.add({
        targets: beacon,
        y: y - 21,
        alpha: 0.45,
        duration: 620,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      const label = this.add
        .text(x, y - 28, obj.label, { fontFamily: FONT_UI, fontSize: '7px', color: '#F0C419' })
        .setOrigin(0.5)
        .setDepth(DEPTH.deco + 5)
        .setVisible(false);
      this.worldObjects.push({ def: obj, rect, label, extra: lid ? [glow, lid, beacon] : [glow, beacon] });
      return;
    }

    // 唯一的销烟池：一整块 7×4 格的大长方体（石砌池沿 + 深色池水 + 石灰白沫）。
    // v1.8.8 之前这里画的是 40×26 的小池，而地面层 6/7 瓦片还另有一块木框石灰池，
    // 玩家看到的是上下两个长方体。现在地面装饰已删，只剩这一个：obj_pool 的格坐标
    // 就是池中心，尺寸严格对齐碰撞层那 28 个实心格（x=15..21, y=8..11）。
    // 池子放大后玩家只能站在池沿外，交互判定改看「到矩形边缘的距离」，见 findNearObject。
    const isPool = obj.kind === 'deposit';
    const w = isPool ? HUMEN_POOL.w : 12;
    const h = isPool ? HUMEN_POOL.h : 12;
    const rect = this.add
      .rectangle(x, y, w, h, isPool ? PALETTE.greyPlum : color)
      .setStrokeStyle(1, PALETTE.ink)
      .setDepth(DEPTH.deco + 1);
    const extras: WorldExtra[] = [];
    if (isPool) {
      // 池水内缩一圈露出池沿；池子大了内缩也按比例加宽，不能还是 3px
      const water = this.add
        .rectangle(x, y + 1, w - 8, h - 10, PALETTE.plumDark)
        .setStrokeStyle(1, PALETTE.ink)
        .setDepth(DEPTH.deco + 2);
      extras.push(water);
      // 石灰白沫：按池宽高比例散布的一条歪碎沫带，别摆成三点（三点会被看成一张脸）
      const foam: Array<[number, number, number, number]> = [
        [-0.30, -0.24, 0.14, 0.05],
        [-0.04, -0.10, 0.11, 0.05],
        [0.24, -0.26, 0.13, 0.05],
        [-0.18, 0.20, 0.16, 0.05],
        [0.10, 0.24, 0.12, 0.05],
      ];
      for (const [fx, fy, fw, fh] of foam) {
        extras.push(
          this.add
            .rectangle(x + fx * w, y + fy * h, fw * w, fh * h, PALETTE.paper)
            .setDepth(DEPTH.deco + 3)
            .setAlpha(0.72),
        );
      }
      // 池沿：上沿亮、下沿暗，让池子看起来是凹的
      extras.push(this.add.rectangle(x, y - h / 2, w, 2, PALETTE.greyLight).setDepth(DEPTH.deco + 3));
      extras.push(this.add.rectangle(x, y + h / 2, w, 2, PALETTE.ink).setDepth(DEPTH.deco + 3));
    }
    const label = this.add
      .text(x, y - (isPool ? h / 2 + 10 : 16), obj.label, {
        fontFamily: FONT_UI,
        fontSize: '8px',
        color: '#FFE08A',
        backgroundColor: '#241F35',
        padding: { x: 2, y: 1 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.fx)
      .setVisible(false);
    this.worldObjects.push({ def: obj, rect, label, extra: extras });
  }

  /**
   * 围观百姓：一个站着看热闹的人（甲方 m11885 给的 5 个小人）。
   *
   * **现在不画了**：甲方 m01249 要求「把第一幕的观众也全去掉」，所以 `spawnWorldObject`
   * 里那条 `door_N` 分支已经删掉，地图数据里的 `door_0..4` 布景也一并清了。
   *
   * 这个函数先留着不删：它连同 `crowdSprites` / `crowdSolids` / `MapRenderer.extraSolid`
   * 是一整套能用的机制（只画不登记 + 能挡人 + 头部轻晃），老百姓要是哪天回来，
   * 把 `spawnWorldObject` 里那两行分支加回去、再往 JSON 里补 `door_N` 即可。
   * 贴图 `public/art/crowd/door_0..4.png` 也保留（`tests/art.test.ts` 仍在校验它们）。
   *
   * 三个约束（原本的设计意图，回来时要保住）：
   *  1. **不能被交互**——挂在 `worldObjects` 里的物件，玩家走近会自动弹「搬起 / 投入」
   *     提示。百姓是背景，挂了就会变成「搬起鸦片箱」一样的可点目标，所以只画不登记。
   *  2. **要能挡住玩家**——销烟是当众的事，人群该有体积。这里用 `MapRenderer.extraSolid`
   *     （和海水同一套），不是往 JSON 碰撞层里写，因为人群是「站在场上的人」，不是地形。
   *  3. **要是个活人**——头顶按种子相位轻轻晃，每个人晃的节奏不一样，整排才不会像贴图。
   *
   * `@internal` 只是为了让 `tsc --noUnusedLocals` 放行：当前没有任何调用点。
   */
  // @ts-expect-error 甲方 m01249 要求去掉观众，暂时没有调用点；机制保留，回来时把调用加回来这行就报错、提示删掉它
  private spawnCrowd(obj: MapObject, x: number, y: number): void {
    const idx = Number.parseInt((obj.payload ?? '').replace('door_', ''), 10) || 0;
    const key = Object.values(CROWD_TEX)[idx % Object.values(CROWD_TEX).length];

    // 脚下阴影（和 NPC 同一套，让人「踩在地上」而不是浮着）
    this.add.ellipse(x, y + 7, 14, 5, PALETTE.ink, 0.26).setDepth(DEPTH.shadow);

    if (!this.textures.exists(key)) {
      // 贴图没加载出来（构建漏了 / 改了名字）：留空。**不要画兜底方块**——
      // 兜底方块在战场上跟小兵一样高、一样不透明，玩家会以为那是个人或障碍物，
      // 反而比「什么都没有」更误导；缺图属于构建问题，应该由 `tests/art.test.ts` 抓，
      // 而不是在运行时用一块色块糊过去。
      console.warn(`[crowd] 缺少贴图 ${key}，该处百姓不绘制`);
      return;
    }

    const sprite = this.add
      .image(x, y + 8, key)
      .setOrigin(0.5, 1)
      .setScale(CROWD_SCALE)
      .setDepth(DEPTH.deco + 33);
    // 像素画放大必须用最近邻，否则 3 倍放大会糊成一团
    if (sprite.texture) sprite.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.crowdSprites.push(sprite);

    // 相位移：用格子坐标当种子，同一张图每次进来晃的节奏都一样（不会读档后变样）
    const phase = ((obj.x * 7 + obj.y * 13) % 20) / 20;
    this.tweens.add({
      targets: sprite,
      y: y + 7,
      duration: 900 + phase * 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      delay: phase * 900,
    });

    this.crowdSolids.add(`${obj.x},${obj.y}`);
  }

  /** 只有走过去的那个物体显示名字，避免整屏都是小字 */
  private refreshObjectLabels(): void {
    const nearId = this.nearObject?.id ?? null;
    for (const o of this.worldObjects) {
      const show = o.rect.visible && o.def.id === nearId;
      o.label.setVisible(false); // canvas 版隐藏，走 DOM
      if (show) {
        this.floatObj = o;
        this.updateFloatPos(true);
      } else {
        this.floatObj = null;
        hideFloat();
      }
    }
  }

  private floatObj: { label: Phaser.GameObjects.Text } | null = null;

  /** 每帧把浮动标签世界坐标投影到 #dom-ui 像素位置 */
  private updateFloatPos(initial = false): void {
    if (!this.floatObj) return;
    const cam = this.cameras.main;
    // #dom-ui 尺寸 = canvas CSS 尺寸（~711px 宽），不是逻辑 480；要按画布实际缩放比换算
    const scale = this.game.canvas.clientWidth / VIEW_W;
    const sx = (this.floatObj.label.x - cam.worldView.x) * scale;
    const sy = (this.floatObj.label.y - cam.worldView.y) * scale;
    if (initial) showFloat(this.floatObj.label.text, sx, sy);
    else moveFloat(sx, sy);
  }

  private hideWorldObject(entry: {
    rect: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image;
    label: Phaser.GameObjects.Text;
    extra: WorldExtra[];
  }): void {
    entry.rect.setVisible(false);
    entry.label.setVisible(false);
    entry.extra.forEach((e) => e.setVisible(false));
  }

  /**
   * 清掉场上的孤儿地面层（不是当前 `MapRenderer` 正持有的那些）。
   *
   * 地面层是**不透明、铺满全屏、depth 0** 的一整张图。只要历史上有过一次
   * 重叠构建（`buildWorld` 是 async，早先没有重入保护）或多建了一个实例，
   * 那张旧地面就会压在新地图上面，玩家看到的是「地图变回上一张了」。
   * 判据按 key 放行而不是按地图 id：同一张图重建两次也是两个实例
   * （`MapRenderer.seq` 让 key 唯一），旧的那个同样是孤儿。
   */
  private sweepOrphanGrounds(): void {
    const liveKey = this.map?.groundTextureKey ?? null;
    if (!liveKey) return; // 没烘成（缺 canvas 支持之类）就别乱删
    this.children.list.slice().forEach((child) => {
      const img = child as Phaser.GameObjects.Image;
      if (!img || !img.texture || typeof img.texture.key !== 'string') return;
      const key = img.texture.key;
      if (!key.startsWith('map_ground_') || key === liveKey) return;
      img.destroy();
      if (this.textures.exists(key)) this.textures.remove(key);
    });
  }

  private setExitVisible(visible: boolean): void {
    for (const o of this.worldObjects) {
      if (o.def.kind !== 'exit') continue;
      o.rect.setVisible(visible);
      o.label.setVisible(visible);
    }
  }

  private clearWorldObjects(): void {
    this.worldObjects.forEach((o) => {
      this.tweens.killTweensOf([o.rect, o.label, ...o.extra]);
      o.rect.destroy();
      o.label.destroy();
      o.extra.forEach((e) => e.destroy());
    });
    this.worldObjects = [];
  }

  /* ==================== 模式：探索 ==================== */

  private setupExplore(): void {
    // crate_target: 0 表示这一幕不搬箱（例如「销烟」这一幕只是走进去看烟土化尽）：
    // 箱子全部收起，出口一开始就开着，目标改成 params.objective。
    if (this.crateTarget <= 0) {
      for (const o of this.worldObjects) {
        if (o.def.kind !== 'pickup') continue;
        this.hideWorldObject(o);
      }
      this.setExitVisible(true);
      const objText = String(
        (this.node?.params as { objective?: string } | undefined)?.objective ?? '走向出口',
      );
      emitObjective(objText);
      this.setupNpcTalk();
      return;
    }
    this.setExitVisible(false);
    emitObjective(
      `搬运鸦片箱并投入销烟池　${this.cratesDelivered}/${this.crateTarget}`,
    );
    // 教一下这个符号：甲方反馈「第八个鸦片找不到」，根因是箱子在手机上和沙地同色、
    // 又只有走近才显字。现在每箱头顶有常驻金色标记，但符号得先告诉玩家一次。
    // v4.2：真的只告诉一次 —— 重打虎门关不必再念一遍（`core/notice.ts` 记已发）。
    if (markNoticeSeen(this.save, NOTICE_CRATE)) {
      schedulePersist();
      emitToast('箱子都搬完了才算完 —— 盯着场上的金色标记', 2400);
    }
    this.setupNpcTalk();
  }

  /**
   * 幕内 NPC 的「等你来搭话」状态。
   *
   * 数据里写 `params.npc_talk = { npc, dialogue }`，就走这套：
   * 头顶顶一个跳动的感叹号，箱子交互被挡；玩家点 NPC 才播他的台词，播完才放开箱子。
   */
  private setupNpcTalk(): void {
    const cfg = (this.node?.params as { npc_talk?: { npc?: string; dialogue?: string } } | undefined)
      ?.npc_talk;
    if (!cfg?.npc || !cfg.dialogue) return;
    const entry = this.worldObjects.find((o) => o.def.id === cfg.npc);
    if (!entry) return;
    this.npcTalkObjId = cfg.npc;
    this.npcDialogueRef = cfg.dialogue;
    this.npcTalked = false;
    this.npcMark?.destroy();
    // v1.8.9：原来固定悬在 `rect.y - 50`（头顶 50px 外）。林则徐挪到池子正下方后，
    // 那个位置正好落进深色池水里，看起来像池中央漂了个孤立标记。现在贴到人物
    // 右肩上方：y = 脚底 - 贴图高 + 12，文字连同上下浮动都严格在池下沿之外。
    const mark = this.add
      .text(entry.rect.x + 18, entry.rect.y - CHAR_H + 12, '!', {
        fontFamily: FONT_UI,
        fontSize: '16px',
        color: '#F0C419',
        fontStyle: 'bold',
        stroke: '#2A2438',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.fx);
    this.tweens.add({
      targets: mark,
      y: mark.y - 4,
      duration: 520,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.npcMark = mark;
    entry.label.setVisible(false); // canvas 版隐藏，走 DOM float
    this.floatObj = entry;
    this.updateFloatPos(true);
  }

  /** NPC 说完话：撤掉感叹号，放开箱子 */
  private finishNpcTalk(): void {
    this.npcTalked = true;
    if (this.npcMark) {
      this.tweens.killTweensOf(this.npcMark);
      this.npcMark.destroy();
      this.npcMark = null;
    }
    // 谈完当场把这个 NPC 从「当前可交互」里摘掉：玩家是站着不动听完的，
    // 不主动清就会一直显示「与林则徐交谈」，按交互键却已经什么都不发生。
    if (this.nearObject?.id === this.npcTalkObjId) this.nearObject = null;
    // nearObject 已清空，这一趟会把浮动名字全部收掉（内部同时 hideFloat）
    this.refreshObjectLabels();
    emitToast('可以搬鸦片箱了', 1200);
  }

  /* ==================== 模式：护送（设计书 3.3.2 场景 A） ==================== */

  private setupEscort(): void {
    if (!this.map) return;
    const count = Number(this.node.params.allies ?? 3);
    this.allies = [];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.PI / 2;
      const rig = new CharacterRig(this, this.player.x - 20 + i * 12, this.player.y + 10, {
        bodyColor: PALETTE.greenDark,
        skinColor: PALETTE.cream,
        legColor: PALETTE.brownDeep,
        weaponColor: PALETTE.greyPlum,
      });
      this.allies.push({ rig, hp: 80, maxHp: 80, alive: true, angle });
    }
    this.escortGoalX = this.map.pixelWidth - 48;
    this.escortStage = 0;
    this.escortSurvivors = count;
    this.escortTotal = count;

    // 终点标记
    this.escortGoalMarker = this.add
      .rectangle(this.escortGoalX, this.player.y, 12, 40, PALETTE.star, 0.35)
      .setDepth(DEPTH.deco)
      .setStrokeStyle(1, PALETTE.star);
    this.add
      .text(this.escortGoalX, 24, '突围方向 →', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#F0C419',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.deco + 2);

    // 沿途拦截：按推进度触发，而不是等清空当前波次
    this.escortSpawnStage(0);
    emitObjective(`护送太平军战士　${count}/${count}`);
  }

  /** 按推进度依次放出拦截波次 */
  private escortSpawnStage(stage: number): void {
    const waves = (this.node.params.waves ?? []) as { spawns: { enemy: string; count: number; spawn: string }[] }[];
    const wave = waves[stage];
    if (!wave) return;
    this.escortStage = stage;
    let delay = 0;
    for (const group of wave.spawns ?? []) {
      const def = this.findEnemy(group.enemy);
      if (!def) continue;
      for (let i = 0; i < group.count; i++) {
        const at = delay;
        this.time.delayedCall(at, () => this.spawnEnemy(def, group.spawn, stage));
        delay += 240;
      }
    }
    const names = (wave.spawns ?? []).map((g) => this.findEnemy(g.enemy)?.name ?? g.enemy).join('、');
    if (names) emitToast(`遭遇：${names}`, 1500);
  }

  private updateAllies(dtMs: number): void {
    const alive = this.allies.filter((a) => a.alive);
    for (const a of alive) {
      const targetX = this.player.x + Math.cos(a.angle) * 26;
      const targetY = this.player.y + Math.sin(a.angle) * 20 + 8;
      const dx = targetX - a.rig.x;
      const dy = targetY - a.rig.y;
      const len = Math.hypot(dx, dy);
      if (len > 4) {
        // 略慢于玩家，形成自然的跟随滞后
        const step = Math.min(len, (66 * dtMs) / 1000);
        a.rig.x += (dx / len) * step;
        a.rig.y += (dy / len) * step;
      }
      a.rig.tick(dtMs, len > 6);
      a.rig.setDepth(entityDepth(a.rig.y));
    }
    const aliveCount = this.allies.filter((a) => a.alive).length;
    if (aliveCount !== this.escortSurvivors) {
      this.escortSurvivors = aliveCount;
      const total = this.escortTotal || this.allies.length;
      emitObjective(`护送太平军战士　${aliveCount}/${total}`);
    }
  }

  /** 按推进度放出后续拦截波次（不是等清空当前波次） */
  private updateEscortProgress(): void {
    const waves = (this.node.params.waves ?? []) as unknown[];
    if (this.escortGoalX <= 0) return;
    const progress = this.player.x / this.escortGoalX;
    const thresholds = [0.3, 0.62];
    let guard = 0;
    while (
      guard < 4 &&
      this.escortStage < thresholds.length &&
      this.escortStage + 1 < waves.length &&
      progress >= thresholds[this.escortStage]
    ) {
      this.escortSpawnStage(this.escortStage + 1);
      guard += 1;
    }
  }

  private damageAlly(ally: Ally, raw: number): void {
    if (!ally.alive) return;
    ally.hp = Math.max(0, ally.hp - Math.max(1, Math.round(raw)));
    ally.rig.hitFlash(80);
    if (ally.hp <= 0) {
      ally.alive = false;
      ally.rig.playDeath();
      emitToast('一名战士倒下了', 1200);
    }
  }

  private escortNearestTarget(
    ex: number,
    ey: number,
  ): { x: number; y: number; alive: boolean; isInvincible: boolean; ally?: Ally } {
    let best: { x: number; y: number; alive: boolean; isInvincible: boolean; ally?: Ally } = {
      x: this.player.x,
      y: this.player.y,
      alive: this.player.alive,
      isInvincible: this.player.isInvincible,
    };
    let bestD = this.player.alive
      ? Phaser.Math.Distance.Between(ex, ey, this.player.x, this.player.y)
      : Number.POSITIVE_INFINITY;
    for (const a of this.allies) {
      if (!a.alive) continue;
      const d = Phaser.Math.Distance.Between(ex, ey, a.rig.x, a.rig.y);
      if (d < bestD) {
        bestD = d;
        best = { x: a.rig.x, y: a.rig.y, alive: true, isInvincible: false, ally: a };
      }
    }
    return best;
  }

  private clearAllies(): void {
    this.allies.forEach((a) => a.rig.destroy());
    this.allies = [];
    // 终点与人数一起作废：切节点后的残留值不能再让旧护送判定命中
    this.escortGoalX = 0;
    this.escortTotal = 0;
    this.escortSurvivors = 0;
    this.escortGoalMarker?.destroy();
    this.escortGoalMarker = null;
  }

  /* ==================== 模式：经营（设计书 3.3.2 场景 B / 6.6 G 类） ==================== */

  private setupManagement(): void {
    // v2.2：节点数据 `params.months` 才是本关月数（第二幕 8、第三幕 6）。
    // 以前 createManageState() 写死 8，机器局的面板会显示「第 1 / 8 月」，
    // 与设计书 3.3.3 的「六个月、三条线」对不上；结算与 simulate 也读同一个值。
    const raw = Number(this.node?.params?.months ?? MANAGE_MONTHS);
    const months = Number.isFinite(raw) ? Math.min(12, Math.max(1, Math.floor(raw))) : MANAGE_MONTHS;
    this.manage = createManageState(months);
    this.manageAlloc = { food: 2, troops: 2, morale: 2 };
    this.manageFocus = 'food';
    // HUD 目标条固定在 top:42%（逻辑 y≈113），正好横压在第三行卡片上；
    // 面板自己已有「<本幕标题>　第 N / M 月」标题，这里收掉目标条即可，不再重复写一行。
    emitObjective('');
    this.renderManagement();
    this.bindManageKeys();
  }

  private bindManageKeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const tracks: (keyof ManageTrack)[] = ['food', 'troops', 'morale'];
    kb.removeAllListeners('keydown-UP');
    kb.removeAllListeners('keydown-DOWN');
    kb.removeAllListeners('keydown-LEFT');
    kb.removeAllListeners('keydown-RIGHT');
    kb.removeAllListeners('keydown-ENTER');
    kb.on('keydown-UP', () => {
      const i = tracks.indexOf(this.manageFocus);
      this.manageFocus = tracks[(i + tracks.length - 1) % tracks.length];
      this.renderManagement();
    });
    kb.on('keydown-DOWN', () => {
      const i = tracks.indexOf(this.manageFocus);
      this.manageFocus = tracks[(i + 1) % tracks.length];
      this.renderManagement();
    });
    kb.on('keydown-LEFT', () => this.adjust(-1));
    kb.on('keydown-RIGHT', () => this.adjust(1));
    kb.on('keydown-ENTER', () => this.commitAllocation());
  }

  private adjust(delta: number): void {
    if (!this.manage || this.manage.done) return;
    const next = { ...this.manageAlloc };
    const v = next[this.manageFocus] + delta;
    if (v < 0 || v > TRACK_MAX) return;
    next[this.manageFocus] = v;
    // 超出总点数时，从其他项里扣（自动腾挪，避免玩家反复点减号）
    while (allocTotal(next) > MONTHLY_POINTS) {
      const others = (['food', 'troops', 'morale'] as (keyof ManageTrack)[]).filter(
        (k) => k !== this.manageFocus && next[k] > 0,
      );
      if (others.length === 0) return;
      const richest = others.reduce((a, b) => (next[a] >= next[b] ? a : b));
      next[richest] -= 1;
    }
    if (validateAlloc(next).ok) {
      this.manageAlloc = next;
      this.renderManagement();
    }
  }

  private commitAllocation(): void {
    if (!this.manage || this.manage.done) return;
    const check = validateAlloc(this.manageAlloc);
    if (!check.ok) {
      emitToast(`还差 ${MONTHLY_POINTS - allocTotal(this.manageAlloc)} 点没分配`, 1200);
      return;
    }
    settleMonth(this.manage, this.manageAlloc);
    this.manageAlloc = { food: 2, troops: 2, morale: 2 };
    this.renderManagement();
  }

  private renderManagement(): void {
    this.manageUI?.destroy();
    if (!this.manage) return;
    const c = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    this.manageUI = c;

    const st = this.manage;
    const last = st.history[st.history.length - 1];
    // 第二幕是天京围城（粮草/兵员/民心），第三幕是江南制造总局（银子/工匠/洋员）。
    // 数值逻辑共用一个 ManageTrack，只有显示名与事件文案按幕换皮（core/eraText.ts）。
    const skin = eraSkinOf(this.act?.id);
    const months = st.totalMonths ?? MANAGE_MONTHS;
    // canvas 图元与 DOM 文字层共用同一套坐标，避免竖屏旋转后「字配歪了」。
    const L = MANAGE_LAYOUT;
    const T = managementTextLayout();

    c.add(
      this.add
        .rectangle(L.panel.cx, L.panel.cy, L.panel.w, L.panel.h, PALETTE.ink, 0.95)
        .setStrokeStyle(1, PALETTE.greyPlum)
        .setScrollFactor(0),
    );

    const rows: { key: keyof ManageTrack; name: string; colorCss: string }[] = [
      { key: 'food', name: skin.tracks[0], colorCss: '#F0C419' },
      { key: 'troops', name: skin.tracks[1], colorCss: '#7FD1AE' },
      { key: 'morale', name: skin.tracks[2], colorCss: '#9CCC65' },
    ];

    rows.forEach((row, i) => {
      const y = L.row.y0 + i * L.row.step;
      const focused = this.manageFocus === row.key;
      c.add(
        this.add
          .rectangle(L.panel.cx, y, L.row.w, L.row.h, focused ? PALETTE.plumMid : PALETTE.plumDark, focused ? 1 : 0.85)
          .setStrokeStyle(1, focused ? PALETTE.star : PALETTE.ink)
          .setScrollFactor(0),
      );

      // 分配点数的格子（canvas 矩形保留）
      for (let k = 0; k < TRACK_MAX; k++) {
        const filled = k < this.manageAlloc[row.key];
        c.add(
          this.add
            .rectangle(L.pips.x0 + k * L.pips.step, y, L.pips.size, L.pips.size, filled ? PALETTE.star : PALETTE.plumDark)
            .setStrokeStyle(1, PALETTE.ink)
            .setScrollFactor(0),
        );
      }

      const mkBtn = (cx: number, delta: number) => {
        const r = this.add
          .rectangle(cx, y, L.btnW, L.btnH, PALETTE.redDark, 0.95)
          .setStrokeStyle(1, PALETTE.ink)
          .setScrollFactor(0)
          .setInteractive({ useHandCursor: true });
        const act = () => {
          this.manageFocus = row.key;
          this.adjust(delta);
        };
        r.on('pointerdown', act);
        c.add(r);
      };
      mkBtn(L.minusX, -1);
      mkBtn(L.plusX, 1);
    });

    // ── 文字走 DOM overlay：盒子坐标全部来自 managementTextLayout()，与 canvas 图元同心
    const remaining = MONTHLY_POINTS - allocTotal(this.manageAlloc);
    const monthCost =
      st.history.length + 1 <= months ? 2 + Math.floor((Math.min(st.month, months) - 1) / 3) : 0;
    const box = (b: TextBox, css: string, content: string) =>
      `<div style="position:absolute;left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;${css}">${content}</div>`;
    const flex = 'display:flex;align-items:center;';
    const flexCenter = `${flex}justify-content:center;`;

    const rowHtml = rows
      .map((row, i) => {
        const b = T.rows[i];
        const low = st.stock[row.key] < 2;
        return (
          box(b.name, `${flex}font-size:14px;`, row.name) +
          box(b.stock, `${flex}font-size:13px;color:${low ? '#E85C4A' : '#C2BCD1'};`, `库存 ${st.stock[row.key]}`) +
          box(b.minus, `${flexCenter}font-size:16px;color:#F2EDE4;`, '−') +
          box(b.plus, `${flexCenter}font-size:16px;color:#F2EDE4;`, '＋')
        );
      })
      .join('');

    let bottomHtml = '';
    if (last && !st.done) {
      const text = last.events.length > 0 ? last.events.join('；') : '本月无事。';
      bottomHtml = box(
        T.report,
        `font-size:12px;line-height:1.35;color:${last.golden ? '#7EC08A' : '#F2A08C'};`,
        `上月结算：${localizeEraText(text, skin)}`,
      );
    }
    if (st.done) {
      // 第二幕的判词写「城墙」，放在机器局里会串幕；只有它有专用判词。
      const v = skin.verdictTitle
        ? { title: skin.verdictTitle, body: skin.verdictBody }
        : finalVerdict(st);
      bottomHtml = box(T.verdict, 'font-size:12px;line-height:1.35;color:#F2EDE4;', `${v.title}。${v.body}`);
    }

    const ok = validateAlloc(this.manageAlloc).ok;
    const btnLabel = st.done ? '记下这段历史' : ok ? '确认本月分配' : '点数没分完';

    showOverlay(
      box(T.title, `${flex}font-size:13px;color:#C2BCD1;`, `${skin.manageTitle}　第 ${Math.min(st.month, months)} / ${months} 月`) +
        box(
          T.budget,
          `${flex}justify-content:flex-end;white-space:nowrap;font-size:12px;color:#F0C419;`,
          `可分配 ${remaining} 点 · 消耗 ${monthCost}`,
        ) +
        box(
          T.hint,
          `${flex}white-space:nowrap;overflow:hidden;font-size:10px;letter-spacing:-0.2px;color:#6B6489;`,
          skin.manageHint,
        ) +
        rowHtml +
        bottomHtml +
        box(T.confirmLabel, `${flexCenter}font-size:13px;color:${st.done || ok ? '#F2EDE4' : '#6B6489'};`, btnLabel),
    );

    if (st.done) {
      this.makeManageButton(c, L.confirm.cx, L.confirm.cy, L.confirm.w, L.confirm.h, '', () => {
        this.manageUI?.destroy();
        this.manageUI = null;
        hideOverlay();
        this.completeNode();
      });
    } else {
      this.makeManageButton(
        c,
        L.confirm.cx,
        L.confirm.cy,
        L.confirm.w,
        L.confirm.h,
        '',
        () => this.commitAllocation(),
        ok,
      );
    }
  }

  private makeManageButton(
    c: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    text: string,
    onClick: () => void,
    enabled = true,
  ): void {
    const r = this.add
      .rectangle(x, y, w, h, enabled ? PALETTE.redDark : PALETTE.plumDark, 0.95)
      .setStrokeStyle(1, PALETTE.ink)
      .setScrollFactor(0);
    const t = this.add
      .text(x, y, text, {
        fontFamily: FONT_UI,
        fontSize: '10px',
        color: enabled ? '#F2EDE4' : '#6B6489',
      })
      .setOrigin(0.5)
      .setScrollFactor(0);
    c.add(r);
    c.add(t);
    if (enabled) {
      r.setInteractive({ useHandCursor: true }).on('pointerdown', onClick);
      t.setInteractive({ useHandCursor: true }).on('pointerdown', onClick);
    }
  }

  /* ==================== 模式：战斗 ==================== */

  private setupCombat(): void {
    // v2.2 之前这里只分了第一、二幕，第三～五幕与副本全落到「守住威远炮台」：
    // 武昌起义的实拍截图左上角就顶着虎门炮台的文案。目标条一律按幕读登记表的
    // （core/eraText.ts），副本没有 act 时用中性文案，不许再写死具体战役地名。
    // v3.0 起节点可以用 `params.objective` 覆盖：太平天国一幕里三场仗的目标完全不同
    // （站住金田村 / 逼东王退兵 / 守住城墙），按幕给一句话必然有两场是错的。
    emitObjective(String(this.node?.params.objective ?? eraSkinOf(this.act?.id).objective));
    this.battleMod = this.consumeBattleModifier();
    const note = this.battleMod?.note;
    if (note) this.time.delayedCall(600, () => emitToast(note, 2600));
    this.waveIndex = 0;
    this.wavePending = true;
    this.clearTemplateState();
    this.template = readTemplate(this.node?.params.template);
    if (this.template === 'defend') this.setupDefendPoint();
    if (this.template === 'breakout') this.setupBreakout();
    // 有开场情境卡时，第一波要等玩家点掉卡片再上——否则「第 1 波敌军来袭」
    // 会在卡片后面招摇地飘过去（第一版截图就是这样）。
    if (this.node?.banner) return;
    this.time.delayedCall(1200, () => this.beginCombat());
  }

  /** 换节点 / 重开时把上一场的模板状态清干净（显示对象要跟着销毁） */
  private clearTemplateState(): void {
    // 换节点 / 重开时把上一场的字幕也收掉，别让它飘到新关卡的画面上
    hideBark();
    this.defendPoint?.body.destroy();
    this.defendPoint?.barBg.destroy();
    this.defendPoint?.barFill.destroy();
    this.defendPoint?.label.destroy();
    this.defendPoint = null;
    this.breakoutMarker?.destroy();
    this.breakoutMarker = null;
    this.breakoutLeftMs = 0;
    this.breakoutTrickleAt = 0;
    this.breakoutSpawned = 0;
    this.breakoutShownSec = -1;
    this.reinforceAt = 0;
    this.combatStarted = false;
  }

  /**
   * 真正开打：按模板分派。
   *
   * 开场卡关掉之后、对白读完之后的两个入口都走这里（见 `startNodeInner` 的 `startWaves`），
   * 避免「模板逻辑只在其中一条路径上生效」。
   */
  private beginCombat(): void {
    if (this.mode !== 'combat' || this.dungeon) return;
    this.combatStarted = true;
    if (this.template === 'assassinate') {
      emitToast('目标就在眼前 —— 斩首', 1800);
      this.time.delayedCall(700, () => this.spawnBoss());
      return;
    }
    if (this.template === 'breakout') {
      emitToast('限时突围！冲到右侧出口', 2200);
      this.breakoutTrickleAt = this.time.now + 600;
      return;
    }
    this.time.delayedCall(500, () => this.spawnWave(0));
  }

  /** 守点：立一个要保护的目标（缺省摆在玩家出生点 = 炮台 / 城门） */
  private setupDefendPoint(): void {
    const p = (this.node?.params.defend ?? {}) as { name?: string; hp?: number; x?: number; y?: number };
    const spawn = this.map?.def.spawn;
    const x = p.x !== undefined ? (p.x + 0.5) * TILE : ((spawn?.x ?? 4) + 0.5) * TILE;
    const y = p.y !== undefined ? (p.y + 0.5) * TILE : ((spawn?.y ?? 8) + 0.5) * TILE;
    const maxHp = p.hp ?? 320;
    const name = p.name ?? '阵地';
    const body = this.add
      .rectangle(x, y, 26, 18, PALETTE.star, 0.35)
      .setStrokeStyle(2, PALETTE.star, 0.95)
      .setDepth(12);
    const barBg = this.add.rectangle(x, y - 20, 44, 5, PALETTE.ink, 0.85).setDepth(97);
    const barFill = this.add
      .rectangle(x - 22, y - 20, 44, 5, PALETTE.star)
      .setOrigin(0, 0.5)
      .setDepth(98);
    // 名字 + 剩余血量直接标在阵地上方：`add.text` 自 v1.9.1 起被 `gfx/TextResolution.ts`
    // 统一按 RENDER_SCALE 超采样栅格（包装的是原型，调用点不用改），中文是清晰的，
    // 不必为了「怕糊」把这种跟着世界坐标走的小标签搬去 DOM。
    const label = this.add
      .text(x, y - 30, `${name} ${maxHp}`, {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#F0C419',
      })
      .setOrigin(0.5)
      .setDepth(99);
    this.defendPoint = { x, y, hp: maxHp, maxHp, name, body, barBg, barFill, label, toastAt: 0 };
    emitObjective(`守住${name}（${maxHp}）`);
  }

  /** 守点目标挨打 */
  private damageDefendPoint(raw: number): void {
    const d = this.defendPoint;
    if (!d || d.hp <= 0 || this.nodeBusy) return;
    d.hp = Math.max(0, d.hp - Math.round(raw));
    d.barFill.width = Math.max(0, Math.round(44 * (d.hp / d.maxHp)));
    d.label.setText(`${d.name} ${d.hp}`);
    d.body.setFillStyle(PALETTE.redBright, 0.6);
    this.time.delayedCall(120, () => d.body.setFillStyle(PALETTE.star, 0.35));
    // 阵地挨打要有 DOM 提示（顶上那句目标条不会变），但要节流：
    // 被五六个兵围着砍时每一下都弹，玩家什么都读不到。
    if (this.time.now >= d.toastAt) {
      d.toastAt = this.time.now + 2500;
      emitToast(`${d.name}挨打！剩 ${d.hp}`, 1500);
    }
    if (d.hp <= 0) {
      this.nodeBusy = true;
      emitToast(`${d.name}失守！`, 2000);
      this.time.delayedCall(900, () => this.showStoryFail());
    }
  }

  /** 突围：终点线 + 倒计时 */
  private setupBreakout(): void {
    const p = (this.node?.params.breakout ?? {}) as { goal_x?: number; time_ms?: number };
    const w = this.map?.pixelWidth ?? VIEW_W;
    this.breakoutGoalX = p.goal_x !== undefined ? (p.goal_x + 0.5) * TILE : w - TILE * 3;
    this.breakoutLeftMs = p.time_ms ?? 75000;
    this.breakoutMarker = this.add
      .rectangle(this.breakoutGoalX, (this.map?.pixelHeight ?? VIEW_H) / 2, 4, VIEW_H, PALETTE.star, 0.35)
      .setDepth(11);
    emitObjective('冲到右侧出口');
  }

  private waveList(): { enemy: string; count: number; spawn: string }[][] {
    if (this.dungeon) {
      return this.dungeon.waves.map((w) => w.spawns);
    }
    const waves = (this.node.params.waves ?? []) as { spawns: { enemy: string; count: number; spawn: string }[] }[];
    return waves.map((w) => w.spawns);
  }

  private spawnWave(index: number): void {
    const waves = this.waveList();
    const wave = waves[index];
    if (!wave) {
      this.wavePending = false;
      this.spawnBoss();
      return;
    }
    // 「第 N 波敌军来袭」发在这里，**不发在清波那一刻**：清完一波紧接着弹三选一强化卡，
    // 卡片一打开就 `hideToast()`，提前发的提示玩家一帧都看不见（v3.24 实拍确认）。
    // 强度百分比跟着这一波走，提示和更硬的敌人同屏出现。
    const stepPct = Math.round((waveScaleOf(this.cfg, this.waveStrengthStep(index)).hp - 1) * 100);
    emitToast(`第 ${index + 1} 波敌军来袭${stepPct > 0 ? ` · 强度 +${stepPct}%` : ''}`, 1500);
    // wavePending 必须保持 true 直到本波敌人真正生成完毕，
    // 否则 update() 会在敌人还没出现时就判定「本波已清空」而错误地推进到下一波。
    this.wavePending = true;
    // 生成数量也走加压（v3.25）：数据里的 count 是「基准」，实际按 count_mult 向上取整。
    const pressure = this.pressureOn() ? pressureOf(this.cfg) : null;
    let delay = 0;
    let lastDelay = 0;
    for (const group of wave) {
      const def = this.findEnemy(group.enemy);
      if (!def) continue;
      let total = pressure ? pressureCount(group.count, pressure) : group.count;
      if (this.battleMod?.enemy_count_mult) {
        total = Math.max(1, Math.round(total * this.battleMod.enemy_count_mult));
      }
      for (let i = 0; i < total; i++) {
        const at = delay;
        // 把本波序号显式传下去，不靠 `this.waveIndex` 的时序：spawnWave 是延迟回调，
        // 中途换节点 / 重开关卡时字段可能已经被重置。
        this.time.delayedCall(at, () => this.spawnEnemy(def, group.spawn, index));
        lastDelay = at;
        delay += 260;
      }
    }
    this.time.delayedCall(lastDelay + 80, () => {
      this.wavePending = false;
      // 敌人到齐后再刷一次光环，否则先出场的友军拿不到指挥官的加成
      this.applyAuras();
    });
  }

  /**
   * 收集一侧边缘所有可通行的生成点。
   * 炮台地图里右侧是海水、临海一线是垛口，只有少数行是射口——所以不能只取一个点，
   * 否则成组敌人会全部叠在同一格上。这里把可通行格都收进来，按序轮转使用。
   */
  private spawnPoints(side: string): { x: number; y: number }[] {
    if (!this.map) return [];
    const g = this.map.grid;
    const fromRight = side === 'right';
    const pts: { x: number; y: number }[] = [];
    const minCol = Math.floor(g.cols * 0.55);
    // 顶上 sky_rows 行是远景（海平线），那几行虽然也是墙，但让敌人站在海平线上
    // 会读成「站在水里」——出怪一律从远景带下面开始。
    const topRow = Math.max(2, (this.map.def.sky_rows ?? 0) + 1);
    for (let step = 0; step < g.cols - 2 - minCol && pts.length < 8; step++) {
      const col = fromRight ? g.cols - 2 - step : 1 + step;
      if (col < 1 || col >= g.cols - 1) break;
      for (let ty = topRow; ty < g.rows - 3; ty++) {
        if (!g.solid[ty][col] && !g.solid[ty + 1][col]) {
          pts.push({ x: (col + 0.5) * TILE, y: (ty + 0.5) * TILE });
        }
      }
    }
    // 兜底：这一侧的整条边都是不可走的（海战图右半边全是海，敌人是从敌舰跳帮过来的）。
    // 从最右往左扫第一条可走列，让「从右侧来」的敌人落在甲板最靠海的那一列，
    // 否则 spawnEnemy 会退到地图正中，敌兵凭空出现在玩家背后。
    if (pts.length === 0) {
      for (let col = g.cols - 2; col >= 1 && pts.length < 8; col--) {
        for (let ty = topRow; ty < g.rows - 3; ty++) {
          if (!g.solid[ty][col] && !g.solid[ty + 1][col]) {
            pts.push({ x: (col + 0.5) * TILE, y: (ty + 0.5) * TILE });
          }
        }
      }
    }
    return pts;
  }

  /**
   * 波次强度档位（0 起）。**只有「清一波就强化一次」的战役战斗才涨**：
   * 副本与护送没有波次强化，玩家在这两种模式里不会变强，敌人也就不跟着涨
   * ——否则就是单方面加难度。Boss 不吃这一档（见 spawnBossEntities）。
   */
  private waveStrengthStep(waveIdx: number): number {
    return this.mode === 'combat' && !this.dungeon ? Math.max(0, waveIdx) : 0;
  }

  /**
   * 敌人整体加压的适用范围（v3.25）：**只放战役战斗**。
   * 副本与护送没有波次强化，玩家在那两种模式里不会变强，加压就是单方面加难度；
   * Boss 走 `spawnBoss()`，不经过 `spawnEnemy()`，因此天然不吃这一档。
   */
  private pressureOn(): boolean {
    return this.mode === 'combat' && !this.dungeon;
  }

  private spawnEnemy(def: EnemyDef, side: string, waveIdx = this.waveIndex): void {
    if (!this.map) return;
    // 敌人整体加压（v3.25）：只在战役战斗里生效，见 `pressureOn()`。
    // 属性与攻击间隔都必须走 `balance.ts` 的纯函数，调用点不许自己乘 ——
    // 同一个 def 会被多只兵共用，就地改 ai_params 会把倍率叠成 N 倍。
    const pressure = this.pressureOn() ? pressureOf(this.cfg) : null;
    const base = enemyStats(def, this.enemyLevel, this.cfg, this.waveStrengthStep(waveIdx));
    const stats = pressure ? applyPressure(base, pressure) : base;
    // 抉择留下的「这一仗更难」：只改这一场的敌人血量
    if (this.battleMod?.enemy_hp_mult) {
      stats.hp = Math.round(stats.hp * this.battleMod.enemy_hp_mult);
    }
    const spawnDef = pressure ? pressureDef(def, pressure) : def;
    const pts = this.spawnPoints(side);
    const p =
      pts.length > 0
        ? pts[this.spawnedTotal % pts.length]
        : { x: this.map.pixelWidth / 2, y: this.map.pixelHeight / 2 };
    // 同一波里出怪点会重复（右侧只有那么多能站的格子），加一点抖动，
    // 否则两个兵会精确重叠成一个 —— 手机上看着像只有一个人。
    const jx = ((this.spawnedTotal * 7) % 11) - 5;
    const jy = ((this.spawnedTotal * 5) % 9) - 4;
    // 出怪点可能压在海面上，也可能被上面那点抖动推到边界墙里。
    // 判据必须用「中心 + 脚盒四角」：只查中心会放过 (461, 90) 这种
    // 「半个身子嵌在右墙」的位置，敌人从出生第一帧起四个角全被挡，永远走不动
    // （甲方截图「这两个小兵卡住了」）。落脚点也从**抖动后的点**往外找，
    // 别再退化成所有兵都挤回同一个未抖动的格心。
    let land = { x: p.x + jx, y: p.y + jy };
    if (this.enemyFootUnsafe(land.x, land.y)) {
      land = this.landingNearForEnemy(land.x, land.y);
      // 极端情况（整片都堵死）再退回 spawnPoints 的原始格心：它至少保证了
      // 本格与下一格都可站，脚盒四角不会压墙。
      if (this.enemyFootUnsafe(land.x, land.y)) land = this.landingNearForEnemy(p.x, p.y);
      if (this.enemyFootUnsafe(land.x, land.y)) land = { x: p.x, y: p.y };
    }
    const e = new Enemy(this, land.x, land.y, spawnDef, stats);
    this.enemies.push(e);
    this.spawnedTotal += 1;
  }

  /** 诊断用：本节点累计生成的敌人数量 */
  spawnedTotal = 0;

  private spawnBoss(): void {
    // 副本走自己的定义；没有 Boss 的副本在最后一波清完后直接结算
    const bossId = this.dungeon
      ? (this.dungeon.boss ?? undefined)
      : (this.node.params.boss as string | undefined);
    const extraIds = this.dungeon
      ? (this.dungeon.boss_extra ?? [])
      : ((this.node.params.boss_extra ?? []) as string[]);

    if (!bossId) {
      this.bossSpawned = true;
      if (this.dungeon) this.finishDungeon();
      else this.completeNode();
      return;
    }
    const def = this.findEnemy(bossId);
    if (!def) {
      this.bossSpawned = true;
      if (this.dungeon) this.finishDungeon();
      else this.completeNode();
      return;
    }
    this.bossSpawned = true;
    this.spawnBossEntities(def, extraIds);
  }

  /** 真正把 Boss（以及同场的额外首领）放进场，并挂上半血必杀 */
  private spawnBossEntities(def: EnemyDef, extraIds: string[]): void {
    // v2.6 海战双舰剧本：只有这一关挂阶段播报与撞舰收束，其它 Boss 一个字都不多说。
    // 从 NodeDef.ship_duel 读，不在场景里写死 act / enemy id。
    const duel = this.dungeon ? undefined : (this.node?.ship_duel ?? undefined);
    // 设计书 3.3.2：湘军统领与洋枪队队长「两人同场，需分而治之」
    const names = [def.name, ...extraIds.map((id) => this.findEnemy(id)?.name).filter(Boolean) as string[]];
    emitObjective(`Boss：${names.join(' ＆ ')}`);
    emitToast(`${names.join(' 与 ')} 出现`, 2000);
    this.cameras.main.shake(300, 0.007);
    // 强敌登场：镜头缓慢推近 6% 再拉回，和「普通波次刷怪」在开场半秒内就分开。
    // 只动 LevelScene 主相机（世界层）；HUD 在 UIScene、文字在 DOM，都不受影响。
    //
    // 基准必须是 RENDER_SCALE（后缓冲超采样倍数），不是 1：
    // 拉回 1 会让整个画面缩到左上角 1/R²（实拍看到的就是「地图只有四分之一屏」）。
    const cam = this.cameras.main;
    const baseZoom = RENDER_SCALE;
    cam.zoomTo(baseZoom * 1.06, 420, 'Sine.easeOut', true);
    this.time.delayedCall(480, () => cam.zoomTo(baseZoom, 520, 'Sine.easeInOut', true));

    const place = (enemyDef: EnemyDef, slot: number) => {
      // Boss **不吃**波次强度递增：它的基准已经是「精英 ×6.7」（设计书 6.4.3），
      // 再乘 1.5 会把收尾战拖成磨血。想让它也涨，改这一处传 waveStrengthStep 即可。
      const stats = enemyStats(enemyDef, this.enemyLevel, this.cfg);
      const pts = this.spawnPoints('right');
      const base = pts.length > 0 ? pts[pts.length - 1] : { x: (this.map?.pixelWidth ?? VIEW_W) - 90, y: TILE * 8 };
      // 地图指定了 Boss 落点就照它放（海战：敌舰必须贴在右舷，见 MapDef.boss_anchor）；
      // 没指定仍走旧算法（右端 −100px 起，多 Boss 依次错开 40px / 34px）。
      const anchor = this.map?.def.boss_anchor;
      const x = anchor
        ? (anchor.x + 0.5) * TILE + slot * 40
        : (this.map?.pixelWidth ?? VIEW_W) - 100 - slot * 40;
      const y = anchor
        ? Phaser.Math.Clamp((anchor.y + 0.5) * TILE + slot * 34, TILE * 2, (this.map?.pixelHeight ?? FIELD_H) - TILE * 2)
        : Phaser.Math.Clamp(base.y + slot * 34 - 17, TILE * 2, (this.map?.pixelHeight ?? FIELD_H) - TILE * 2);
      const e = new Enemy(this, x, y, enemyDef, stats);
      // 半血必杀：由实体在跌破一半时回调一次（见 Enemy.checkFinalStrike）
      e.onFinalStrike = (b) => this.startFinalStrike(b);
      // v2.6 双舰交锋：只给主舰挂阶段播报。index 是 0-based 阶段号，phaseIndex 初始
      // 就是 0（第一帧不触发），所以「交锋①」在出场时主动播一次，跌到 70/35% 时
      // 实体切阶段再回调播 ②/③——逐步推进紧张局势，不去改 Enemy 的阶段逻辑。
      // v4.0：所有 Boss 的转阶段台词都走这条回调（`barks.phase`），海战只是多播一条交锋播报。
      e.onPhaseChange = (en, index) => {
        if (duel && slot === 0) this.announceDuelPhase(duel, index);
        const line = en.bark('phase');
        if (line) emitBark(en.def.name, line, 3000);
      };
      this.enemies.push(e);
      // 登场台词：延后 900ms，别和「Boss 出现」的 toast 抢同一帧
      const enter = e.bark('enter');
      if (enter) this.time.delayedCall(900, () => emitBark(enemyDef.name, enter, 3200));
    };

    place(def, 0);
    if (duel) this.announceDuelPhase(duel, 0);
    extraIds.forEach((id, i) => {
      const extra = this.findEnemy(id);
      if (extra) place(extra, i + 1);
    });
    // 认一下「哪个是军舰」：舰炮的落点预警、停船不前进、40×24 的舰体绘制都靠这个引用。
    // 按 `body === 'ship'` 判而不是按 id 写死，换一艘 Boss 船不用改代码。
    const placed = this.enemies.filter((e) => e.alive && e.def.id === def.id);
    this.bossShip = placed.find((e) => e.def.body === 'ship') ?? null;
    this.applyAuras();
  }

  /**
   * 半血剧情杀（甲方：「军舰在半血时进行全屏打击，伤害是角色血量的三倍，直接剧情杀」）。
   *
   * 三段，每一段都只为了让玩家**看清楚自己是怎么输的**：
   *  1. 冻结世界、藏摇杆、压暗全场，舰炮炮口撞一下 → 对准屏幕（`warnMs`）；
   *  2. 一击落下：全屏白光 + 长震屏，屏幕中央打出伤害数字（= 角色最大生命 × 3）；
   *  3. 交给既有的战败链：城破演出 → 战败卡 → 《南京条约》→ 关天培牺牲 → 继续推进。
   *
   * 为什么不走 `player.takeDamage()`：3 倍血量意味着任何护盾、闪避、无敌帧都不该生效——
   * 这是剧情，不是数值。而且战败链会把 `defeated` 置真、把模式切到过场；
   * 只让血条归零的话世界会继续跑，玩家会看到一个血条空了的活人。
   */
  private startFinalStrike(e: Enemy): void {
    if (this.defeated || this.finalStrikeRunning) return;
    // 这里**不能**拦 `mode === 'cutscene'`：Boss 登场本身就在过场里播（mode 早就是 cutscene 了），
    // 一拦就变成「血掉到一半，预警一声不吭」。防重入靠 finalStrikeRunning。
    const fs = e.def.final_strike;
    if (!fs) return;
    this.finalStrikeRunning = true;
    // 演出阶段对探针公开（'warn' → 'hit'）：截图要拍在正确的一拍上，墙钟 sleep 在无头浏览器里不可靠
    this.finalStrikeStage = 'warn';
    this.mode = 'cutscene';
    setControlsVisible(false);
    setCannonVisible(false);
    this.dialogue?.hide();
    const mult = fs.hp_mult ?? 3;
    const dmg = Math.ceil(this.player.maxHp * mult);

    // 舰炮停手：否则演出会和还在飞的炮弹叠在一起，看起来像两件事同时发生
    for (const en of this.enemies) if (en.isBoss) en.haltActions();
    e.rig.hitFlash(400);
    this.cameras.main.shake(900, 0.006);

    // 压暗层**不能**挂进带 scrollFactor 的容器里：Phaser 的 Container 只有 0.5 的原点语义，
    // 容器里的子对象坐标一律按世界坐标算，镜头一滚，整块遮罩就歪出屏幕（第一次跑就歪到了左下角）。
    // 所以遮罩、文字、白光全部单独 setScrollFactor(0) 并各自 destroy，不用容器兜。
    const created: Phaser.GameObjects.GameObject[] = [];
    const veil = this.add
      .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.55)
      .setScrollFactor(0)
      .setDepth(DEPTH.overlay + 2)
      .setAlpha(0);
    created.push(veil);
    const warn = this.add
      .text(VIEW_W / 2, VIEW_H / 2 - 44, fs.warn, {
        fontFamily: FONT_UI,
        fontSize: '13px',
        color: '#E85C4A',
        fontStyle: 'bold',
        align: 'center',
        wordWrap: { width: VIEW_W - 48 },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.overlay + 3)
      .setAlpha(0);
    created.push(warn);
    const sub = this.add
      .text(VIEW_W / 2, VIEW_H / 2 - 26, '这一炮，炮台挡不住', {
        fontFamily: FONT_UI,
        fontSize: '10px',
        color: '#C2BCD1',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.overlay + 3)
      .setAlpha(0);
    created.push(sub);

    this.tweens.add({ targets: veil, alpha: 1, duration: 420 });
    this.tweens.add({ targets: [warn, sub], alpha: 1, duration: 320, delay: 200 });
    this.tweens.add({ targets: warn, alpha: { from: 0.45, to: 1 }, duration: 380, yoyo: true, repeat: -1, delay: 520 });

    const fall = () => {
      this.finalStrikeStage = 'hit';
      // 白光：整屏一下子亮起来再压回黑——比慢慢淡出更像「一炮打中」
      const flash = this.add
        .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, 0xffffff, 0.92)
        .setScrollFactor(0)
        .setDepth(DEPTH.overlay + 3);
      this.tweens.add({
        targets: flash,
        alpha: 0,
        duration: 620,
        ease: 'Quad.easeOut',
        onComplete: () => flash.destroy(),
      });
      this.cameras.main.shake(700, 0.02);
      const dmgText = this.add
        .text(VIEW_W / 2, VIEW_H / 2 + 10, `-${dmg}`, {
          fontFamily: FONT_UI,
          fontSize: '26px',
          color: '#F0C419',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH.overlay + 4)
        .setAlpha(0);
      created.push(dmgText);
      // 不能靠 setScale 做弹出：相机 shake 会连文字一起放大（缩放途中撞上震屏，26px 会被拉成糊成一团的巨字）。
      this.tweens.add({ targets: dmgText, alpha: 1, duration: 200 });
      // 伤害数字下面再补一句「这是血量的三倍」——数字本身很大，但玩家需要知道它不是某条路子能抗住的
      const note = this.add
        .text(VIEW_W / 2, VIEW_H / 2 + 34, `超过你生命上限（${this.player.maxHp}）的 ${mult} 倍`, {
          fontFamily: FONT_UI,
          fontSize: '10px',
          color: '#C2BCD1',
        })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH.overlay + 4)
        .setAlpha(0);
      created.push(note);
      this.tweens.add({ targets: note, alpha: 1, duration: 300, delay: 260 });
      this.tweens.add({ targets: sub, alpha: 0, duration: 300 });

      // 预警留到这一刻才淡：落弹后玩家还会盯着伤害数字看一会儿，
      // 提前撤掉的话「-300 生命上限的3倍」会孤零零挂着，看不出是谁打的
      this.time.delayedCall(760, () => {
        this.tweens.add({ targets: warn, alpha: 0, duration: 320 });
      });
      this.time.delayedCall(1100, () => {
        for (const o of created) o.destroy();
        // 血条归零只为了画面一致；真正的「死」由 playDefeatSequence 负责
        this.player.hp = 0;
        this.finalStrikeStage = 'defeat';
        this.playDefeatSequence();
      });
    };
    this.time.delayedCall(fs.warn_ms ?? 2600, fall);
  }

  /* ========== v2.6 双舰交锋：阶段播报 + 撞舰收束 ========== */

  /**
   * Boss 血量跌破阶段时播一次「交锋 ①/②/③」。
   * 用 `duelPhasesShown` 去重：三个阶段的 at 值必须递减，index 就是数组下标。
   * 只写目标条 + 中央 toast，不改血量/招式——紧张感靠文案节奏，不靠数值。
   */
  private announceDuelPhase(duel: ShipDuelDef, index: number): void {
    if (this.duelPhasesShown.has(index)) return;
    const phase = duel.phases[index];
    if (!phase) return;
    this.duelPhasesShown.add(index);
    emitObjective(phase.title);
    emitToast(phase.line, 2600);
  }

  /**
   * Boss 清空后的撞舰收束（v2.6 海战的「最终结尾」）：致远舰带伤从左侧冲入，
   * 撞进右舷的吉野号，白光 + 长震屏，最后一句留在屏幕上等玩家点掉再结算。
   *
   * 演出阶段对探针公开（'charge' → 'impact' → 'done'）：无头浏览器里墙钟 sleep 不可靠，
   * 截图脚本读 `finaleStage` 才能拍在正确的一拍上（同 finalStrikeStage 的约定）。
   *
   * 只在这一关、且只播一次（finalePlayed 闸门，Boss 清空判定每帧都会命中）。
   *
   * 演出期间必须立 `nodeBusy`：Boss 清空判定在 update 里每帧命中，第二帧若
   * 没有这道闸，`onBossPhaseCleared` 会因为 `finalePlayed` 为真直接落到 else
   * 分支 `completeNode()`——撞舰动画还没放完，outro 对白和结算就抢先弹出来，
   * 截图里两套文字叠在一起（探针实拍撞见过）。finish 时先放开 nodeBusy 再
   * 走正常结算，outro 对白才会接在撞舰之后播。
   */
  private playShipFinale(duel: ShipDuelDef, onDone: () => void): void {
    if (this.finalePlayed) return;
    this.finalePlayed = true;
    this.finaleStage = 'barrage';
    this.nodeBusy = true;
    // 摇杆的隐藏由 updateWorld 里的 `!this.pendingCardTap` 决定，而那行 setControlsVisible
    // 又在 introOpen 的 return **之前**执行——所以光立 introOpen 挡不住，必须先把
    // pendingCardTap 占住，否则摇杆「攻/闪」会在演出中途冒出来压在台词上（实拍撞见过）。
    // tween 驱动演出，不依赖 updateWorld 往前走。
    this.introOpen = true;
    this.pendingCardTap = () => {};
    setHudVisible(false);
    setControlsVisible(false);
    setCannonVisible(false);
    this.dialogue?.hide();

    const f = duel.finale;
    const barrage = f.barrage;
    // 甲方反馈「撞击速度太快，玩家看不见」：时长走数据，旧 900ms 只做兜底下限。
    this.finaleChargeMs = Math.max(1800, Math.round(f.charge_ms ?? 2600));
    const c = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    // v3.36：压暗层先不铺满，出发前的全屏齐射得让玩家看见战场；进入撞击再压到 0.82。
    const veil = this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0).setScrollFactor(0);
    // 海平线：两舰都坐在同一条线上，撞击才读得出来
    const horizon = this.add.rectangle(VIEW_W / 2, 168, VIEW_W, 2, PALETTE.greyPlum, 0.5).setScrollFactor(0).setAlpha(0);
    // 吉野在右舷挨撞：用带伤帧；致远用冲刺帧从左边冲进来
    const foe = this.add
      .image(342, 162, YOSHINO_TEX[4] as string)
      .setOrigin(0.5, 1)
      .setScale(duel.enemy.scale)
      .setScrollFactor(0)
      .setAlpha(0);
    const ally = this.add
      .image(20, 162, ZHIYUAN_TEX[2] as string)
      .setOrigin(0.5, 1)
      .setScale(duel.ours.scale)
      .setScrollFactor(0)
      .setAlpha(0);
    c.add([veil, horizon, foe, ally]);

    const textLines = f.lines
      .map((l) => `<div style="margin:3px 0;line-height:1.4;">${l}</div>`)
      .join('');
    showOverlay(
      `<div id="dom-finale-title" style="position:absolute;left:0;top:22px;width:100%;text-align:center;color:#F0C419;font-weight:bold;font-size:20px;">${barrage?.title ?? f.title}</div>
       <div id="dom-finale-lines" style="position:absolute;left:70px;right:70px;top:166px;color:#F4EEDC;font-size:13px;text-align:center;">${
         barrage
           ? `<div id="dom-finale-warn" style="margin:3px 0;line-height:1.4;color:#E85C4A;">${barrage.warn}</div>`
           : textLines
       }</div>
       <div id="dom-hint" style="position:absolute;left:0;top:254px;width:100%;text-align:center;color:#F0C419;font-size:13px;">${
         barrage ? '吉野号正在齐射……' : (f.hint ?? '点击继续')
       }</div>`,
    );
    const showFinaleLines = (): void => {
      // 标题也要切回撞击标题：全屏齐射的标题留在撞击画面上，实拍里像两套演出叠着。
      const title = document.getElementById('dom-finale-title');
      if (title) title.textContent = f.title;
      const lines = document.getElementById('dom-finale-lines');
      if (lines) lines.innerHTML = textLines;
      const hint = document.getElementById('dom-hint');
      if (hint) hint.textContent = f.hint ?? '点击继续';
    };

    const finish = () => {
      if (this.finaleStage === 'done') return;
      this.finaleStage = 'done';
      this.pendingCardTap = null;
      // 先放开结算闸门：onDone → completeNode 开头会因 nodeBusy 提前 return。
      this.nodeBusy = false;
      this.introOpen = false;
      c.destroy();
      hideOverlay();
      setHudVisible(true);
      onDone();
    };

    const startCharge = (): void => {
      this.finaleStage = 'charge';
      showFinaleLines();
      this.tweens.add({ targets: veil, fillAlpha: 0.82, duration: 520 });
      this.tweens.add({ targets: [horizon, foe, ally], alpha: 1, duration: 420 });
      // 致远冲向吉野：时长由 ship_duel.finale.charge_ms 给出，缓入缓出让整段位移看得清。
      this.tweens.add({
        targets: ally,
        x: 296,
        duration: this.finaleChargeMs,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          this.finaleStage = 'impact';
          this.cameras.main.shake(420, 0.012);
          audio.cannonAftermath();
          // 白光别拉满到 alpha 1：那会把两舰与台词一起冲成一片白（实拍撞见过），
          // 0.82 起淡出既能读出「撞上了」，又看得见致远顶在吉野舷侧。
          const flash = this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, 0xffffff, 0.82)
            .setScrollFactor(0)
            .setDepth(DEPTH.overlay + 1);
          c.add(flash);
          this.tweens.add({
            targets: flash,
            alpha: 0,
            duration: 550,
            ease: 'Quad.easeOut',
            onComplete: () => flash.destroy(),
          });
          foe.setTint(0xff8a6a);
          // 撞击后给玩家一拍看最后一句话，再允许点掉
          this.time.delayedCall(650, () => {
            this.pendingCardTap = finish;
          });
        },
      });
    };

    if (barrage) {
      // 出发前的全屏伤害剧情杀：预警 → 齐射落下 → 伤害数字停留 → 才让致远起航。
      // 血条只归零、不切 alive：finish() 放开 nodeBusy 后 update 会以「玩家已死」
      // 再走一次战败链，撞舰演完又死一遍（实拍会撞出两张全屏卡）。
      const dmg = Math.ceil(this.player.maxHp * barrage.hp_mult);
      this.tweens.add({ targets: veil, fillAlpha: 0.55, duration: 420 });
      this.time.delayedCall(Math.max(600, barrage.warn_ms), () => {
        if (this.finaleStage !== 'barrage') return;
        this.finaleStage = 'strike';
        audio.cannonAftermath();
        this.cameras.main.shake(760, 0.018);
        const flash = this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, 0xffffff, 0.92)
          .setScrollFactor(0)
          .setDepth(DEPTH.overlay + 1);
        c.add(flash);
        this.tweens.add({
          targets: flash,
          alpha: 0,
          duration: 720,
          ease: 'Quad.easeOut',
          onComplete: () => flash.destroy(),
        });
        const lines = document.getElementById('dom-finale-lines');
        if (lines) {
          lines.innerHTML =
            `<div style="margin:3px 0;line-height:1.4;color:#F0C419;font-size:26px;font-weight:bold;">-${dmg}</div>` +
            `<div style="margin:3px 0;line-height:1.4;color:#F4EEDC;">${barrage.hit}</div>` +
            `<div style="margin:3px 0;line-height:1.4;color:#C2BCD1;font-size:11px;">${
              barrage.note ?? `超过生命上限（${this.player.maxHp}）的 ${barrage.hp_mult} 倍`
            }</div>`;
        }
        this.player.hp = 0;
        this.time.delayedCall(Math.max(300, barrage.hold_ms), startCharge);
      });
    } else {
      startCharge();
    }

    const bg = this.add
      .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.001)
      .setScrollFactor(0)
      .setInteractive();
    c.add(bg);
    bg.on('pointerdown', () => {
      if (this.finaleStage === 'impact') finish();
    });
  }

  /** Boss 阶段清空后的收束：海战先撞舰，副本去结算，剧情节点推进到下一节点 */
  private onBossPhaseCleared(): void {
    const duel = this.dungeon ? undefined : (this.node?.ship_duel ?? undefined);
    if (duel && !this.finalePlayed) {
      this.playShipFinale(duel, () => this.completeNode());
      return;
    }
    if (this.dungeon) this.finishDungeon();
    else this.completeNode();
  }

  /** 移出已死亡的敌人，避免 update 里反复对空气判定 */
  private clearDeadEnemies(): void {
    // 只从数组里移走；显示对象交给 scheduleCorpseCleanup 按档位延时销毁。
    // 这里若直接 destroy，Boss 的 900ms 倒地会被「判空的同一帧」截断。
    for (const e of this.enemies) {
      if (!e.alive) this.scheduleCorpseCleanup(e);
    }
    this.enemies = this.enemies.filter((e) => e.alive);
  }

  private findEnemy(id: string): EnemyDef | undefined {
    return this.bundle.enemies.find((e) => e.id === id);
  }

  /* ==================== 模式：过场 / 抉择 ==================== */

  private setupCutscene(): void {
    emitObjective('过场');
    const dref = this.node.dialogue_ref as string | undefined;
    if (dref) this.playDialogue(dref, () => this.completeNode());
    else this.completeNode();
  }

  private setupChoice(): void {
    emitObjective('抉择');
    const params = this.node.params as {
      prompt?: string;
      options?: {
        label: string;
        outcome: string;
        effects?: {
          knowledge?: string;
          toast?: string;
          next_battle?: BattleModifier;
        };
      }[];
      must_pick?: number;
    };
    const options = params.options ?? [];
    const mustPick = params.must_pick ?? 0;
    // 数据缺了选项（少写一个字段 / 节点被改成无选项）时绝不能停在这一页：
    // 面板是空的，玩家点不到任何东西，暂停菜单之外整局就卡死了。
    // 直接按「没有抉择」结算，让这一场照常走完。
    if (options.length === 0) {
      console.error(`[choice] 节点 ${this.node?.id} 没有 options，跳过抉择直接结算`);
      setInputEnabled(true);
      this.completeNode(true);
      return;
    }

    // 整屏面板必须钉在屏幕上：容器与每个子对象都要 `setScrollFactor(0)`
    //（`showCard` / `showFactionDrop` 都是这么写的）。抉择节点没有自己的地图，
    // 相机可能还停在上一关的滚动位置上，缺了这一句面板会被画到屏幕外——
    // 表现就是「目标条写着抉择，屏幕上却什么都没有」。
    const overlay = this.add.container(0, 0).setDepth(DEPTH.overlay).setScrollFactor(0);
    overlay.add(
      this.add
        .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0.94)
        .setOrigin(0.5)
        .setScrollFactor(0),
    );

    // 抉择是整屏面板：左上角的战役条 / 清王朝条属于 UIScene（画在 LevelScene 之上的
    // 另一个场景），不藏起来就会盖住题干（甲方反馈的「答题画面文字被遮挡」）。
    // 上一节点的对白框同理，它是 DOM 层，比 canvas 更高。
    setHudVisible(false);
    this.dialogue?.hide();
    hideToast();
    hideNotice();

    // ── 题干：按实际文本高度排版，不再假定只有一行
    const promptText = this.add
      .text(VIEW_W / 2, 30, params.prompt ?? '', {
        fontFamily: FONT_UI,
        fontSize: '12px',
        color: '#F2EDE4',
        align: 'center',
        wordWrap: { width: VIEW_W - 56 },
        lineSpacing: 4,
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0);
    overlay.add(promptText);

    // ── 选项：逐个量高度（长选项换行后底板跟着变高），从上往下顺序堆叠。
    // 旧版固定 220×20 + y=104+i*26，长标签既不换行也没有底板兜住，
    // 换行后文字会压到相邻选项上。
    const panelW = VIEW_W - 40;
    let y = 30 + promptText.height + 14;
    const buttons: { rect: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text }[] = [];

    options.forEach((opt) => {
      const label = this.add.text(VIEW_W / 2 - panelW / 2 + 12, 0, opt.label, {
        fontFamily: FONT_UI,
        fontSize: '11px',
        color: '#F2EDE4',
        wordWrap: { width: panelW - 24 },
        lineSpacing: 3,
      });
      const h = Math.ceil(label.height) + 10;
      label.setY(y + (h - label.height) / 2).setScrollFactor(0);
      const rect = this.add
        .rectangle(VIEW_W / 2, y + h / 2, panelW, h, PALETTE.plumMid, 0.95)
        .setStrokeStyle(1, PALETTE.greyPlum)
        .setScrollFactor(0)
        .setInteractive({ useHandCursor: true });
      overlay.add(rect);
      overlay.add(label);
      buttons.push({ rect, label });
      y += h + 6;
    });

    // ── 结果行接在选项下方
    const resultText = this.add
      .text(VIEW_W / 2, Math.min(y + 8, VIEW_H - 40), '', {
        fontFamily: FONT_UI,
        fontSize: '10px',
        color: '#C2BCD1',
        align: 'center',
        wordWrap: { width: VIEW_W - 56 },
        lineSpacing: 3,
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0);
    overlay.add(resultText);

    setInputEnabled(false);

    const tryFinish = (index: number) => {
      const opt = options[index];
      // 后果先兑现再显示：玩家看到的那行字就是已经发生的事
      const effectLine = this.applyChoiceEffects(index, opt.effects);
      resultText.setText(effectLine ? `${opt.outcome}\n${effectLine}` : opt.outcome);
      if (index === mustPick) {
        this.time.delayedCall(1500, () => {
          overlay.destroy();
          setInputEnabled(true);
          setHudVisible(true);
          // 走 force：抉择节点上 `nodeBusy` 理论上早就是 false，但只要有别的路径把它
          // 立着（上一关的收尾、终局演出、探针跳节点），普通 completeNode() 会**静默
          // 直接 return** —— 面板已经销毁、HUD 已经放回去，画面上什么都不剩，游戏就停在这一页。
          this.completeNode(true);
        });
      } else {
        // 选错不锁死：显示后果，再给一次机会
        this.time.delayedCall(1500, () => {
          resultText.setText('历史没有给出这个选项。再选一次。');
          setInputEnabled(true);
        });
      }
    };

    buttons.forEach((b, i) => {
      const onClick = () => {
        setInputEnabled(false);
        tryFinish(i);
      };
      b.rect.on('pointerdown', onClick);
      b.label.setInteractive({ useHandCursor: true }).on('pointerdown', onClick);
    });
  }

  /**
   * 兑现一个选项的后果（v4.0）。返回一句给玩家看的「代价」文案。
   *
   * 历史结局是注定的，但**代价可以不同**：选了「拒签再战」，下一场战斗的敌人就更多；
   * 选了「签字」，下一场战斗我方士气更低。结局不变，账记在不同的人头上。
   */
  private applyChoiceEffects(
    index: number,
    effects?: { knowledge?: string; toast?: string; next_battle?: BattleModifier },
  ): string {
    const nodeId = this.node?.id ?? '';
    const made = (this.save.choice_effects ??= {}).made ??= {};
    const already = made[nodeId] === index;
    made[nodeId] = index;
    const parts: string[] = [];
    if (effects?.knowledge && !already) {
      this.grantKnowledge(effects.knowledge);
      parts.push('获得知识点');
    }
    if (effects?.next_battle) {
      // 同一节点的重复选择以最后一次为准，不叠加
      this.save.choice_effects!.pending = { ...effects.next_battle };
      const m = effects.next_battle;
      if (m.enemy_count_mult && m.enemy_count_mult > 1) {
        parts.push(`下一战：敌军多 ${Math.round((m.enemy_count_mult - 1) * 100)}%`);
      }
      if (m.enemy_hp_mult && m.enemy_hp_mult > 1) {
        parts.push(`下一战：敌军更耐打 +${Math.round((m.enemy_hp_mult - 1) * 100)}%`);
      }
      if (m.player_atk_pct && m.player_atk_pct < 0) {
        parts.push(`下一战：我方攻击 ${m.player_atk_pct}%`);
      }
      if (m.player_atk_pct && m.player_atk_pct > 0) {
        parts.push(`下一战：我方攻击 +${m.player_atk_pct}%`);
      }
      if (m.player_def_pct && m.player_def_pct < 0) {
        parts.push(`下一战：我方防御 ${m.player_def_pct}%`);
      }
    }
    if (effects?.toast) emitToast(effects.toast, 2400);
    persist();
    return parts.join('　');
  }

  /**
   * 开战时兑现上一次抉择留下的战斗修正，兑现完立刻清空（只影响一场）。
   *
   * 数值只在这一场里生效，不写存档里的角色属性 —— 抉择的代价是「这一仗更难」，
   * 不是永久削弱角色。
   */
  private consumeBattleModifier(): BattleModifier | null {
    const m = this.save.choice_effects?.pending;
    if (!m) return null;
    this.save.choice_effects!.pending = undefined;
    persist();
    return m;
  }

  /* ==================== 对话 ==================== */

  private playDialogue(blockId: string, onDone?: () => void): void {
    // 战斗字幕是独立的一层 DOM，不收的话 Boss 倒下那句会压在对白 / 结算卡上（最长 3.2 秒）。
    hideBark();
    const block = this.bundle.dialogues.find((d) => d.id === blockId);
    if (!block) {
      onDone?.();
      return;
    }
    const npcs = this.bundle.npcs ?? {};
    this.dialogue.show(
      block,
      npcs,
      (a) => this.onDialogueAction(a),
      () => {
        onDone?.();
      },
    );
  }

  private onDialogueAction(a: DialogueAction): void {
    switch (a.type) {
      case 'knowledge': {
        const id = String(a.value ?? a.item ?? '');
        if (id) this.grantKnowledge(id);
        break;
      }
      case 'flag':
        break;
      case 'bgm':
        break;
      case 'end':
        break;
      default:
        break;
    }
  }

  private grantKnowledge(id: string): void {
    const card = dataLoader.findKnowledge(id);
    if (!card) return;
    if (!addKnowledge(this.save, id)) return;
    persist();
    emitToast(`获得知识卡：${card.title}`, 2200);
    this.pushHud();
  }

  /* ==================== 交互 ==================== */

  private findNearObject(): MapObject | null {
    if (!this.map || !this.player) return null;
    let best: MapObject | null = null;
    let bestDist = 26;
    for (const o of this.worldObjects) {
      if (!o.rect.visible) continue;
      // 谈完的林则徐不再是可交互对象：既不会亮「与林则徐交谈」，
      // 也不会因为「离得最近」把交互键抢走（旁边就是箱子时尤其明显）。
      if (!isNpcInteractable(o.def.id, this.npcTalkObjId, this.npcTalked)) continue;
      let d = Phaser.Math.Distance.Between(this.player.x, this.player.y, o.rect.x, o.rect.y);
      // 销烟池是 7×4 格的大长方体且池区实心，玩家只能站在池沿外：
      // 还按「到中心 26px」判，离池心最近也有 40px，抱着箱子会投不进去。
      // 这里改看「到矩形边缘的距离」——池子四周任意一边都能投，也不会因为池子变大
      // 就在远处误触发。其它可交互物一律保持原来的中心距离判定。
      if (o.def.kind === 'deposit') {
        const dx = Math.max(Math.abs(this.player.x - o.rect.x) - o.rect.width / 2, 0);
        const dy = Math.max(Math.abs(this.player.y - o.rect.y) - o.rect.height / 2, 0);
        d = Math.hypot(dx, dy);
      }
      if (d < bestDist) {
        bestDist = d;
        best = o.def;
      }
    }
    return best;
  }

  private handleInteract(): void {
    const obj = this.nearObject;
    if (!obj) return;

    switch (obj.kind) {
      case 'pickup': {
        // 还没听林大人吩咐就先别搬（甲方要求的顺序：旁白 → 搭话 → 搬箱）
        if (this.npcTalkObjId && !this.npcTalked) {
          emitToast('先去和林大人说句话', 1300);
          return;
        }
        if (this.carrying) {
          emitToast('已经抱着一箱了，先送去销烟池', 1300);
          return;
        }
        this.carrying = true;
        const entry = this.worldObjects.find((o) => o.def.id === obj.id);
        if (entry) this.hideWorldObject(entry);
        audio.pickup();
        emitObjective(`搬运鸦片箱并投入销烟池　${this.cratesDelivered}/${this.crateTarget}`);
        emitToast('抱起一箱鸦片', 900);
        break;
      }
      case 'deposit': {
        if (!this.carrying) {
          emitToast('先搬一箱鸦片过来', 1100);
          return;
        }
        this.carrying = false;
        this.cratesDelivered += 1;
        this.poolPuff(obj);
        audio.splash();
        emitObjective(`搬运鸦片箱并投入销烟池　${this.cratesDelivered}/${this.crateTarget}`);
        if (this.cratesDelivered >= this.crateTarget) {
          this.setExitVisible(true);
          this.completeNode();
        }
        break;
      }
      case 'npc': {
        // 谈完就是终止态：这里必须整体早退，不能落到下面的 `obj.dialogue_ref` 兜底。
        // 林则徐的 dialogue_ref 是这一幕的开场旁白，兜底会让玩家每按一次听一遍旁白。
        if (!isNpcInteractable(obj.id, this.npcTalkObjId, this.npcTalked)) break;
        // 幕内指定了 npc_talk 的这位：播完他的台词才算「说过话」
        if (this.npcTalkObjId === obj.id && this.npcDialogueRef && !this.npcTalked) {
          this.playDialogue(this.npcDialogueRef, () => this.finishNpcTalk());
          break;
        }
        if (obj.dialogue_ref) this.playDialogue(obj.dialogue_ref);
        break;
      }
      case 'exit': {
        this.completeNode();
        break;
      }
      case 'prop': {
        if (obj.dialogue_ref) this.playDialogue(obj.dialogue_ref);
        break;
      }
    }
  }

  private poolPuff(obj: MapObject): void {
    const x = (obj.x + 0.5) * TILE;
    const y = (obj.y + 0.5) * TILE;
    // 池子放大成 7×4 格的长方体后，白沫只从中心 ±15px 冒会像一小簇烟；
    // 按池宽高铺开，才像整池石灰在化烟土。
    for (let i = 0; i < 8; i++) {
      const p = this.add
        .rectangle(
          x + (rng() - 0.5) * HUMEN_POOL.w * 0.8,
          y + (rng() - 0.5) * HUMEN_POOL.h * 0.5,
          3, 3, PALETTE.greyLight, 0.9,
        )
        .setDepth(DEPTH.fx);
      this.tweens.add({
        targets: p,
        y: y - 24 - rng() * 18,
        alpha: 0,
        duration: 620 + rng() * 320,
        onComplete: () => p.destroy(),
      });
    }
  }

  /* ==================== 战斗 ==================== */

  private clearEnemies(): void {
    this.enemies.forEach((e) => e.destroy());
    // 尸体也要一起清：死亡是延时销毁的，换图时它们的定时器还在跑，
    // 不清就会让上一张图的敌人挂在新地图上（第二幕换图踩过同类残留）。
    this.dyingEnemies.forEach((e) => e.destroy());
    this.enemies = [];
    this.dyingEnemies = [];
  }

  private clearProjectiles(): void {
    this.projectiles.forEach((p) => p.obj.destroy());
    this.projectiles = [];
  }

  private clearFloorItems(): void {
    this.floorItems.forEach((f) => this.destroyFloorItem(f));
    this.floorItems = [];
  }

  /**
   * 自动瞄准：返回范围内最近的可打敌人。
   * 玩家反馈「攻击不朝着移动方向」——所以远处只要有敌人，攻击就该转向它，
   * 而不是傻乎乎顺着走路方向挥空。
   */
  private nearestEnemy(maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bestDist = maxDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
      if (d <= bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  /** 攻击/重击前先把朝向掰向最近的敌人（没有敌人就保持原朝向） */
  private aimRange(ranged: boolean, weaponRange: number): number {
    return ranged ? Math.max(160, weaponRange) : weaponRange + 34;
  }

  /**
   * 弹幕档位（v3.25，v3.33 改判据）。
   *
   * 判据是**幕的位置优先**（`core/playerShot.ts → shotTierOf`）：
   * - 第一、二幕：无论存档多豪华都是圆点小弹 —— 那时候还没有洋枪；
   * - 第三幕（洋务运动）：造完江南制造总局经营节点才升级；
   * - 第四、五幕：史实已过洋务，恒为升级档。
   * 副本没有幕序（`this.dungeon` 不为空，`this.act` 可能是上一次的残留值），
   * 传 `null` 退回存档判据，避免拿错幕序。
   * 每次出手现算，不缓存：第三幕刚造完枪炮，紧接着的甲午海战立刻是升级档。
   */
  private shotLook() {
    return shotTuningFor(
      this.dungeon ? null : this.act?.seq,
      this.save?.progress?.nodes_done,
    );
  }

  private playerAttack(power = 1): void {
    const w = this.player.weapon;
    const ranged = w.range > MELEE_RANGE_MAX;
    // 弹幕档位（v3.25/v3.33）：幕的位置优先 —— 洋务之前的幕一律圆点小弹，
    // 第三幕造完江南制造总局、或走到第四/五幕，才是「现有参数」的升级大弹。
    // 每次出手都现算，这样玩家在第三幕刚造完枪炮、紧接着的甲午海战就已经是升级档。
    const shot = this.shotLook();

    // 先瞄准再出手：命中方向用「到敌人的精确角度」，四方向朝向只负责画面
    const target = this.nearestEnemy(this.aimRange(ranged, w.range));
    const facing = this.player.facingVector();
    const aimX = target ? target.x - this.player.x : facing.x;
    const aimY = target ? target.y - this.player.y : facing.y;
    const aimLen = Math.hypot(aimX, aimY) || 1;
    const dirX = aimX / aimLen;
    const dirY = aimY / aimLen;
    if (target) this.player.faceTowards(dirX, dirY);

    if (power <= 1 && !this.player.tryAttack()) return;
    // 真正出手才响（冷却中被吃掉的按键不该有刀风）
    audio.swing();

    if (ranged) {
      // 远程：投射物朝敌人飞，而不是朝玩家原来的朝向
      const speed = w.projectile_speed || 260;
      // 远程里只有弓吃波次强化（近战在下面的扇形分支吃同一套状态）。
      // 火枪 260 / 机枪 220 仍按基础手感：否则齐射会变成「火枪一次放三发」，不是设计意图。
      const bow = upgradeClass(w) === 'bow';
      const up = this.currentUpgrades();
      const tune = this.upgradeTuning();
      const rows = bow ? volleyRows(up) : 1;
      const rowsP = bow ? 1 + (rows - 1) * tune.volley.damage_per_row : 1;
      const pierce = w.pierce + (bow ? bonusPierce(up) : 0);
      const dmg =
        this.player.atk * w.mult * power * rowsP * PLAYER_DMG * shot.damageScale + shot.damageBonus;
      // 垂直于飞行方向的横向单位向量：斜射时这样才能上下错开而不是左右重叠
      const perpX = -dirY;
      const perpY = dirX;
      // 角色贴图锚点在脚底，身体中心是 y−8（与 slashFx 同一基准）。
      // 旧版从 y−2+dirY*6 出手，偏下且前冲量随方向变，斜射时像贴着地面漏出来的一粒沙。
      const originX = this.player.x + dirX * 10;
      const originY = this.player.y - 8 + dirY * 10;
      const shotAngle = Math.atan2(dirY, dirX);
      // 齐射三行也只闪一次：连发时每发都放会糊成一片白。
      spawnMuzzleFlash(this, originX, originY, shotAngle, PALETTE.star);
      for (const off of rows === 1 ? [0] : volleyOffsets(rows, tune)) {
        const shotObj = makePlayerShot(
          this,
          originX + perpX * off,
          originY + perpY * off,
          shotAngle,
          PALETTE.star,
          false,
          shot.sizeScale,
          shot.shape,
        );
        this.projectiles.push({
          obj: shotObj,
          vx: dirX * speed,
          vy: dirY * speed,
          damage: dmg,
          fromPlayer: true,
          pierce,
          life: 1.4,
          crit: rng() * 100 < this.player.crit,
        });
      }
      return;
    }

    // 近战：扇形判定（重击时判定范围略放大，手感上「扫一圈」）。
    // 波次强化取**当前近战武器实例**自己的状态：横扫放大扇形、破甲放大伤害、
    // 火线在 Player 的攻速钩子里生效；v1.8 再叠加老游戏迁来的攻击向进化。
    // 0 级时所有倍率都是 1、所有附加效果都是空，基础手感一字不变。
    const up = this.currentUpgrades();
    const tune = this.upgradeTuning();
    const sweep = sweepArcMult(up, tune);
    const cleave = cleaveDmgMult(up, tune);
    const reachMult = meleeReachMult(up, tune);
    const reach = (w.range + 8 + (power > 1 ? 6 : 0)) * reachMult;
    const heavyMult = power > 1 ? 1.15 : 1;
    const arc = Phaser.Math.DegToRad(w.arc_deg) * sweep * heavyMult;
    const baseAngle = Math.atan2(dirY, dirX);
    const heavy = power > 1;
    const evo = meleeEvolutionTuning(tune);

    this.meleeSwingCount += 1;
    const spin = shouldSpin(up, this.meleeSwingCount, tune);
    // 回旋刀优先：那一刀走全周 + 八方剑气；其余刀再看「背袭+横扫」的近似全向组合
    const omni = !spin && isOmniSlash(up, sweep, tune);
    const spreadDeg = (heavy ? 110 : 82) * sweep;

    // 刀光与真实判定同步：前方弧、背袭反向弧、回旋/全向再加一整圈
    this.slashFx(baseAngle, reach, heavy, spreadDeg);
    if (hasRearSlash(up) && !spin && !omni) {
      this.slashFx(baseAngle + Math.PI, reach, heavy, spreadDeg * evo.rear_arc_scale);
    }
    if (spin || omni) this.spinFx(reach);

    const arcs = meleeHitArcs(up, baseAngle, arc, { spin, sweepMult: sweep }, tune);
    const extraKnock = meleeKnockbackBonus(up, tune);
    const stunMs = meleeStunMs(up, tune);
    const leech = meleeLeech(up, tune);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - this.player.x;
      const dy = e.y - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > reach) continue;
      const ang = Math.atan2(dy, dx);
      const hit =
        dist <= 20 ||
        arcs.some(
          (a) =>
            a.half >= Math.PI || Math.abs(Phaser.Math.Angle.Wrap(ang - a.center)) <= a.half,
        );
      if (!hit) continue;
      this.damageEnemy(e, w.mult * power * cleave, DIST_MELEE, {
        knockback: extraKnock,
        stunMs,
      });
      if (leech > 0) this.healPlayer(leech);
    }

    // 剑气纵横：老游戏的穿透斩击波，与回旋 / 背袭组合成八方环、四向扇、前后双向
    const waveOffsets = swordWaveOffsets(up, { spin, sweepMult: sweep }, tune);
    if (waveOffsets.length > 0) {
      // 剑气伤害是「攻击力 × 倍率 × 加成」的浮点乘积，**必须在这里就取整**：
      // 它作为 `dmgOverride` 直接减血，浮点会一路带进怪物血量与头顶飘字
      // （v3.2 修：屏幕上出现过 `21.849999999999998`）。
      const waveDmg = Math.round(
        this.player.atk * w.mult * power * cleave * PLAYER_DMG * evo.wave_damage * shot.damageScale +
          shot.damageBonus,
      );
      for (const off of waveOffsets) {
        const a = baseAngle + off;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        // 剑气同样从身体中心出发；同一套三层弹体，只是长一截。
        const waveShot = makePlayerShot(
          this,
          this.player.x + ux * 16,
          this.player.y - 8 + uy * 16,
          a,
          0x80f2f2,
          true,
          shot.sizeScale,
          shot.shape,
        );
        this.projectiles.push({
          obj: waveShot,
          vx: ux * evo.wave_speed,
          vy: uy * evo.wave_speed,
          damage: waveDmg,
          fromPlayer: true,
          pierce: evo.wave_pierce,
          life: evo.wave_life,
          crit: false,
          dmgOverride: waveDmg,
        });
      }
    }
  }

  /** 老游戏「回旋斩 / 背袭+横扫」的全周弧光：三层青白圆环，0.22 秒淡出 */
  private spinFx(reach: number): void {
    const g = this.add.graphics().setDepth(DEPTH.projectile);
    g.setPosition(this.player.x, this.player.y - 8);
    g.lineStyle(4, 0x80f2f2, 0.42);
    g.strokeCircle(0, 0, reach);
    g.lineStyle(2, PALETTE.paper, 0.85);
    g.strokeCircle(0, 0, reach * 0.86);
    g.lineStyle(1, 0xffffff, 0.9);
    g.strokeCircle(0, 0, reach * 0.78);
    g.setScale(0.86);
    this.tweens.add({
      targets: g,
      alpha: 0,
      scale: 1,
      duration: 220,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
  }

  /**
   * 近战刀光：一段扇形的白色弧扫出去。
   *
   * 甲方反馈「攻击没有动作、没有刀光」——贴图模式下角色只有 1px 浮动和 5px 抖动，
   * 手机上根本看不出打没打到。所以命中判定之外必须有一层可见的挥砍反馈：
   * 弧线从起手角度扫过判定扇形，0.16 秒淡出，比一闪而过的白块更能读出「砍了一下」。
   */
  private slashFx(baseAngle: number, reach: number, heavy: boolean, spreadDeg?: number): void {
    this.slashAt(
      this.player.x,
      this.player.y - 8,
      baseAngle,
      reach,
      heavy ? PALETTE.star : PALETTE.paper,
      spreadDeg ?? (heavy ? 110 : 82),
    );
  }

  /**
   * 通用刀光：在 (x, y) 处画一段 `spreadDeg` 度、半径 `reach` 的扇形。
   *
   * 我方用白/金色，敌方用暗红——同一套函数，颜色区分敌我。
   * 半径就是这一击的真实攻击距离，所以玩家能照着弧线判断「要不要后退」。
   */
  private slashAt(
    x: number,
    y: number,
    baseAngle: number,
    reach: number,
    color: number,
    spreadDeg: number,
  ): void {
    const g = this.add.graphics().setDepth(DEPTH.projectile);
    // 图形对象的坐标 = 刀光原点；扇形画在 (0,0) 局部坐标里，
    // 否则再 setPosition 会变成「画在 (x,y) 又整体偏移一次」，弧线跑到别处（踩过）。
    g.setPosition(x, y);
    const spread = Phaser.Math.DegToRad(spreadDeg);
    const start = baseAngle - spread / 2;
    // 扇形本体：淡色填充让人看出「打多远」，亮白刃口让人看出「刀从哪儿过」
    g.fillStyle(color, 0.38);
    g.slice(0, 0, reach, start, start + spread, false);
    g.fillPath();
    g.lineStyle(3, PALETTE.paper, 0.95);
    g.beginPath();
    g.arc(0, 0, reach * 0.92, start + 0.06, start + spread - 0.06, false);
    g.strokePath();
    g.lineStyle(1, color, 0.7);
    g.beginPath();
    g.arc(0, 0, reach, start, start + spread, false);
    g.strokePath();
    // 刀尖亮弧：一小段更亮的弧，读起来像刀锋扫过
    const mid = baseAngle;
    g.lineStyle(4, PALETTE.paper, 1);
    g.beginPath();
    g.arc(0, 0, reach * 0.94, mid - spread * 0.16, mid + spread * 0.16, false);
    g.strokePath();
    g.setScale(0.86);
    this.tweens.add({
      targets: g,
      alpha: 0,
      scale: 1,
      duration: 220,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
  }

  /**
   * 暴击命中的一次轻微震屏。数值与合并规则都在 `core/critShake.ts`（可单测），
   * 场景这边只负责取配置值、判冷却、调一次 shake。
   *
   * 不要把这里的强度改大去「找手感」：太平天国战场一串暴击会连着触发，单看一帧不明显，
   * 连起来就是甲方反馈的「震动力度过大」。要调只改 core 里的常量或 config.json 的
   * screenshake_amp，且换算后必须落在 CRIT_SHAKE_MIN/MAX_INTENSITY 之间。
   */
  private critShake(): void {
    const now = this.time.now;
    if (!shouldCritShake(now, this.critShakeReadyAt)) return;
    this.critShakeReadyAt = nextCritShakeReadyAt(now);
    this.cameras.main.shake(
      CRIT_SHAKE_DURATION_MS,
      critShakeIntensity(this.cfg.combat_feedback.screenshake_amp),
    );
  }

  /**
   * 命中震屏的唯一入口（玩家打敌人、敌人打玩家都走这里）。
   *
   * 只有 Boss 档过合并窗口：Boss 的每一刀都会震，正常攻速 400—500ms 一刀，
   * 横扫 / 剑气还可能在几十毫秒里连出多次命中 —— 每次都调 `camera.shake()`
   * 等于把 105ms 的震动一直续着，镜头就没停过。窗口外的这一次照震，
   * 窗口内的直接忽略；顿帧、火花、闪白、音效**一个都不受这里影响**。
   *
   * 杂鱼 / 正规兵 / 精英（含远程兵、军舰以外的所有档）行为与修复前逐字一致：
   * 该不该震由上层的 `shakeMs > 0` 与兜底值决定，这里不做任何额外过滤。
   */
  private playHitShake(tier: EnemyTier, ms: number, amp: number): void {
    if (ms <= 0 || amp <= 0) return;
    if (tier === 'boss') {
      const now = this.time.now;
      if (!shouldBossShake(now, this.bossShakeReadyAt)) return;
      this.bossShakeReadyAt = nextBossShakeReadyAt(now);
    }
    this.cameras.main.shake(ms, amp);
  }

  private damageEnemy(
    e: Enemy,
    mult: number,
    kind: 'melee' | 'ranged',
    extra?: { knockback?: number; stunMs?: number },
  ): void {
    const res = computeDamage(
      {
        atk: this.player.atk,
        weaponMult: mult * PLAYER_DMG,
        targetDef: e.def_,
        attackerLevel: this.save.player.level,
        targetLevel: this.enemyLevel,
        critRate: this.player.crit / 100,
        critDmg: this.player.critDmg / 100,
        weakpoint: e.isWeakpoint,
      },
      this.cfg,
      rng,
    );
    const died = e.takeDamage(res.damage, res.crit, this.cfg, this.player);
    // 命中反馈全部按对手档位走（core/combatPresence.ts）：打杂鱼是「一小闪」，
    // 砍精英/Boss 是顿帧 + 震屏 + 大片火花 + 低频命中音。玩家不用读任何文字，
    // 手上就能分出「这个砍得动」和「这个砍不动」。
    const p = presenceOf(e.def.tier);
    audio.hit(p.weight);
    const hitY = e.y - (e.def.body === 'ship' ? 20 : 10);
    spawnHitSpark(
      this,
      e.x,
      hitY,
      p.weight === 'heavy' ? PALETTE.star : PALETTE.redBright,
      p.sparkN,
      p.sparkScale,
      p.sparkMs,
    );
    // 命中反馈只走程序化火花 + 角色白闪（rig.hitFlash），不再叠逐帧闪光特效。
    // 顿帧取最大值而不是累加：连击时不会越砍越卡
    if (p.hitStopMs > 0) this.hitStopMs = Math.max(this.hitStopMs, p.hitStopMs);
    if (p.shakeMs > 0) this.playHitShake(e.def.tier, p.shakeMs, p.shakeAmp);

    const fb = this.cfg.combat_feedback;
    // v1.8「震荡强击」：只给近战加额外击退，远程投射物不受影响
    const kb =
      (kind === 'melee' ? fb.knockback_melee : fb.knockback_ranged) +
      (kind === 'melee' ? (extra?.knockback ?? 0) : 0);
    const dx = e.x - this.player.x;
    const dy = e.y - this.player.y;
    const len = Math.hypot(dx, dy) || 1;
    // 击退是 tween 直接平移，不查地形；落点必须在陆地上，否则小兵会被打出地图。
    // 这里把「落点是否可站」交给调用方判断，不可站就缩到贴着边界。
    // 距离再乘击退抗性：精英只退半步、Boss 一步不退（knockScale = 0）。
    const kbs = knockScale(e.def.tier);
    if (kbs > 0) {
      e.rig.knockback(
        (dx / len) * kb * kbs,
        (dy / len) * kb * kbs,
        // 击退落点同样要过脚盒判据：把人推到贴墙处，下一帧他就走不动了
        (tx, ty) => this.enemyFootUnsafe(tx, ty),
      );
    }
    // 老游戏「震荡强击」的短暂硬直：对首领无效（Boss 不吃控制是既有规则）
    if (extra?.stunMs && e.alive && e.def.tier !== 'boss') e.stun(extra.stunMs);
    if (res.crit) this.critShake();

    if (died) this.onEnemyDeath(e);
  }

  private onEnemyDeath(e: Enemy): void {
    this.grantKillExp(e);
    this.rollDrop(e);
    // Boss 倒下前留一句话：战斗的收尾也是叙事
    const last = e.bark('death');
    if (last) emitBark(e.def.name, last, 3200);
    // 死亡只保留倒地动画与碎片（scheduleCorpseCleanup），不再叠逐帧烟散 / 爆裂。
    // 指挥官被打死 → 周围友军的加成立刻消失（先打指挥官有回报）
    this.applyAuras();
    this.scheduleCorpseCleanup(e);
  }

  /**
   * 尸体延时清理：按档位等倒地动画播完再销毁显示对象。
   *
   * 以前这里写死 320ms，比 v2.7 给精英（420）和 Boss（900）的倒地时长还短，
   * 于是「强者倒下得更久」在实际游戏里根本看不到——实拍巡检才挖出来。
   * 只把显示对象延后，`alive` 当帧就是 false，结算判定不受影响。
   */
  private scheduleCorpseCleanup(e: Enemy): void {
    if (e.alive) return;
    if (this.dyingEnemies.includes(e)) return;
    this.dyingEnemies.push(e);
    const wait = presenceOf(e.def.tier).deathMs + 80;
    this.time.delayedCall(wait, () => {
      this.dyingEnemies = this.dyingEnemies.filter((x) => x !== e);
      this.enemies = this.enemies.filter((x) => x !== e);
      e.destroy();
    });
  }

  /**
   * 刷新「指挥官光环」：郭富准将这类带 ai_params.aura 的单位存活时，
   * 半径内的友军攻击力按 atk_pct 加成（多个光环叠乘）。
   */
  private applyAuras(): void {
    const providers = this.enemies.filter((e) => e.alive && e.def.ai_params?.aura);
    for (const e of this.enemies) {
      let mult = 1;
      let guard = 1;
      for (const p of providers) {
        if (p === e) continue;
        const aura = p.def.ai_params?.aura;
        if (!aura) continue;
        if (Phaser.Math.Distance.Between(p.x, p.y, e.x, e.y) <= aura.radius) {
          mult *= 1 + aura.atk_pct / 100;
          // 旗手额外给周围友军减伤：让它活着的时候更难打，先杀它的回报更高
          if (aura.def_pct) guard *= 1 - aura.def_pct / 100;
        }
      }
      e.auraMult = mult;
      e.guardMult = guard;
    }
  }

  /**
   * 开炮：老师要求的核心技能。
   * 距离最近的目标开火，以它为中心溅射；伤害分档全在 core/cannon.ts 里（有单测）。
   * 冷却中按按钮只给提示，不消耗。
   *
   * 提示上的名字按战场区分（core/cannon.ts → cannonDisplayName）：虎门炮台守卫战
   * 沿用配置里的「虎门重炮」，其它 combat 战场（天京陷落、副本）统一显示「重炮」。
   * 这里只换字符串，触发条件、位置、样式、时长与所有战斗结算都不动。
   *
   * v3.30：完成江南制造总局（洋务升级）后按同一存档判据关掉炸膛；
   * 开炮提示改成甲方指定的那一句说明，不再冒出自伤 toast。
   */
  private fireCannon(): void {
    const p = this.cfg.skills?.humen_cannon;
    if (!p) return;
    const displayName = cannonDisplayName(
      {
        actId: this.act?.id,
        nodeId: this.node?.id,
        dungeon: !!this.dungeon,
      },
      p.name,
    );
    if (!this.player.alive) return;
    if (this.cannonCd > 0) {
      emitToast(`${displayName}冷却中 ${cooldownSeconds(this.cannonCd)} 秒`, 900);
      return;
    }
    const alive = this.enemies.filter((e) => e.alive);
    if (alive.length === 0) {
      emitToast('炮口前面没有目标', 900);
      return;
    }
    const inRange = alive
      .filter((e) => Phaser.Math.Distance.Between(this.player.x, this.player.y, e.x, e.y) <= p.range_px)
      .sort(
        (a, b) =>
          Phaser.Math.Distance.Between(this.player.x, this.player.y, a.x, a.y) -
          Phaser.Math.Distance.Between(this.player.x, this.player.y, b.x, b.y),
      );
    if (inRange.length === 0) {
      emitToast('敌人在射程外，等它们靠近', 1100);
      return;
    }
    const target = inRange[0];
    // 朝向目标（关天培亲燃大炮，炮口要对准）
    this.player.faceTowards(target.x - this.player.x, target.y - this.player.y);
    // 炮声放在「确认真有目标」之后：空按技能不该有炮响
    audio.cannonShot();

    // 溅射范围内的所有敌人（含主目标）
    const splash = alive.filter((e) =>
      within(target.x, target.y, e.x, e.y, p.splash_px + (e.def.tier === 'boss' ? 22 : 0)),
    );
    const targets: CannonTarget[] = splash.map((e, i) => ({
      id: String(i),
      tier: e.def.tier,
      hp: e.hp,
      maxHp: e.maxHp,
    }));

    // 洋务升级（江南制造总局）后列装的是改良炮：不再炸膛，提示语按甲方原文照抄。
    const misfireEnabled = cannonMisfireEnabled(this.save?.progress?.nodes_done);
    const result = planCannonShot(targets, p, this.player.maxHp, Math.random(), misfireEnabled);
    this.cannonCd = p.cooldown_ms;

    if (result.kind === 'misfire') {
      // 炸膛：自己挨一下（绕过受击无敌，否则这一下会被吞掉）
      const dmg = this.player.takeRaw(result.selfDamage);
      emitToast(`炸膛！自己掉了 ${dmg} 点血`, 1800);
      this.cannonBlast(this.player.x, this.player.y, 22, true);
      this.pushHud();
      return;
    }

    const sx = this.player.x;
    const sy = this.player.y - 8;
    const shell = this.add.circle(sx, sy, 3, PALETTE.star, 1).setDepth(DEPTH.fx);
    const trail = this.add.rectangle(sx, sy, 10, 2, PALETTE.cream, 0.5).setDepth(DEPTH.fx - 1);
    this.tweens.add({
      targets: [shell, trail],
      x: target.x,
      y: target.y,
      duration: 220,
      ease: 'Quad.easeIn',
      onComplete: () => {
        shell.destroy();
        trail.destroy();
        this.cannonBlast(target.x, target.y, p.splash_px, false);
        result.hits.forEach((hit, i) => {
          const e = splash[i];
          if (!e || !e.alive) return;
          const died = e.takeDamage(hit.damage, false, this.cfg);
          e.rig.hitFlash(140);
          if (died) this.onEnemyDeath(e);
        });
      },
    });
    // v4.2：洋务升级后的那句说明**不再跟着开炮走**（用户反馈「每次按炮都弹一长句」）。
    // 它是一次性的系统说明，只在江南制造总局完工（分配资源）那一刻发一次，
    // 判据与文案都在 `settleNode()` + `core/notice.ts`。开炮永远只回一句短反馈。
    emitToast(`${displayName}！`, 1200);
    this.pushHud();
  }

  /**
   * 炮弹落点：己方（玩家）的虎门重炮。
   *
   * 甲方 m12276 明确要求「把开炮特效给军舰，我方开炮没有特效，这样可以形成装备对比」——
   * 所以这里**不播**那套 48 帧大火球（`playCannonBlastFx` 现在只归军舰的舰炮用），
   * 换成一个很短的炮口火光 + 一圈细冲击波：我方打出去的是「一声闷响」，军舰砸下来的是「一片火海」，
   * 两种火力放在同一屏里，装备差距不用台词解释。
   */
  private cannonBlast(x: number, y: number, radius: number, self: boolean): void {
    const tint = self ? PALETTE.redBright : PALETTE.star;
    // 炮口火光：两帧，12→22 像素就灭，绝不能盖住战场
    const flash = this.add.circle(x, y, self ? 18 : 15, tint, 0.5).setDepth(DEPTH.fx).setScale(0.5);
    this.tweens.add({
      targets: flash,
      scale: 1,
      alpha: 0,
      duration: 150,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
    // 一道细冲击环：宽度 1px，表示这是「打中了」，不是「炸开了」
    const ring = this.add
      .circle(x, y, radius, tint, 0)
      .setStrokeStyle(1, tint, 0.8)
      .setDepth(DEPTH.fx)
      .setScale(5 / Math.max(1, radius));
    this.tweens.add({
      targets: ring,
      scale: 1,
      alpha: 0,
      duration: 240,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
    // 力气小，烟也只有两缕
    for (let i = 0; i < 2; i++) {
      const a = Math.PI * i + Math.random();
      const puff = this.add.rectangle(x, y, 3, 3, PALETTE.greyPlum, 0.5).setDepth(DEPTH.fx - 1);
      this.tweens.add({
        targets: puff,
        x: x + Math.cos(a) * radius * 0.5,
        y: y + Math.sin(a) * radius * 0.4,
        alpha: 0,
        duration: 300,
        onComplete: () => puff.destroy(),
      });
    }
    this.cameras.main.shake(90, self ? 0.005 : 0.002);
  }

  /**
   * 播放甲方给的炮火特效（48 帧 × 96×96，见 `FX_TEX`）。
   *
   * **只有军舰的舰炮用它**（甲方 m12276：我方开炮不给特效，好和军舰做装备对比）。
   * 调用点只有 `salvoImpact()`；玩家的虎门重炮走 `cannonBlast()` 那套两帧小火光。
   *
   * 用一张 Image 每帧 `setTexture` 推进，而不是建 48 个对象或做 sprite sheet：
   * 一个精灵就够，帧图已经是拆好的 PNG，省掉打包步骤（改图只要重跑 `tools/import_fx.py`）。
   * 计时用 `scene.time.addEvent`，帧率与 `FX_SETS.cannon.frameMs` 对齐；场景关闭时事件随场景一起销毁。
   * 缺图（首帧不存在）时直接返回，让 `salvoImpact` 的程序化冲击波兜底。
   */
  private playCannonBlastFx(x: number, y: number, self: boolean): void {
    // 炸膛是"自己脚下炸"，画小一圈，免得盖住整块战场；其余战斗参数不变。
    this.playFxFrames(x, y, FX_SETS.cannon, self ? 0.62 : 1);
  }

  /**
   * 通用逐帧特效播放器：一组 PNG 用一张 Image 顺序 setTexture 播完。
   *
   * 帧数 / 帧间隔 / 纹理 key 全部来自 `FX_SETS`，场景只传位置与缩放；
   * 缺首帧就静默返回，让调用方的程序化火花 / 冲击波兜底。计时事件随场景销毁。
   */
  private playFxFrames(x: number, y: number, set: FxFramesSpec, scale = 1): void {
    const first = `${set.key}_0`;
    if (!this.textures.exists(first)) return;
    const fx = markPixel(
      this.add.image(x, y, first).setOrigin(0.5, 0.5).setDepth(DEPTH.fx).setScale(scale),
    );
    let frame = 0;
    const timer = this.time.addEvent({
      delay: set.frameMs,
      repeat: set.frames - 1,
      callback: () => {
        frame += 1;
        if (frame >= set.frames) {
          timer.remove();
          fx.destroy();
          return;
        }
        fx.setTexture(`${set.key}_${frame}`);
      },
    });
  }

  private grantKillExp(e: Enemy): void {
    const table: Record<string, number> = { mob: 6, standard: 10, ranged: 12, elite: 45, boss: 200 };
    const gain = table[e.def.tier] ?? 10;
    this.addExp(gain);
  }

  private addExp(gain: number): void {
    const res = applyExp(this.save.player.level, this.save.player.exp, gain, this.cfg);
    if (res.levelsGained > 0) {
      emitToast(`升级！Lv${res.level}`, 1600);
      const stats = effectiveStats(res.level, this.save.knowledge.length, this.save.equipment, this.cfg);
      this.player.setStats(stats);
      this.player.hp = this.player.maxHp;
    }
    this.save.player.level = res.level;
    this.save.player.exp = res.exp;
    this.save.player.hp = res.stats.hp;
    this.save.player.atk = res.stats.atk;
    this.save.player.def = res.stats.def;
    // 击杀经验会在结算前不断累积；打标走 900ms debounce，避免每杀一个敌人写一次盘。
    // 节点结算里的 persist() 会撤掉这个待写队列，所以不会重复写。
    schedulePersist();
    this.pushHud();
  }

  /**
   * 掉落物的两个正交维度：**形状承载槽位、颜色承载品质**，紫色再加一层呼吸光。
   * 原来所有掉落都是同一个 8×8 纯色方块，玩家在场上根本判断不了值不值得绕路去捡。
   * 返回容器 + 可选光效；光效 tween 必须在 destroyFloorItem 里先 kill 掉。
   */
  private makeDropVisual(
    x: number,
    y: number,
    item: ItemInstance,
  ): { obj: Phaser.GameObjects.Container; glow?: Phaser.GameObjects.Arc } {
    const color =
      item.quality === 'purple'
        ? PALETTE.greyPlum
        : item.quality === 'blue'
          ? PALETTE.blueLight
          : PALETTE.greyLight;
    const children: Phaser.GameObjects.GameObject[] = [];
    let glow: Phaser.GameObjects.Arc | undefined;
    if (item.quality === 'purple') {
      glow = this.add.circle(0, 0, 9, PALETTE.star, 0.32).setName('drop-glow');
      children.push(glow);
    }
    children.push(
      this.add.rectangle(0, 0, 8, 8, color).setStrokeStyle(1, PALETTE.ink).setName('drop-base'),
    );
    let mark: Phaser.GameObjects.GameObject;
    switch (item.slot) {
      case 'weapon': // 竖条：刀 / 弓 / 撬棍
        mark = this.add.rectangle(0, -9, 2, 7, color);
        break;
      case 'head': // 三角：帽 / 巾
        mark = this.add.triangle(0, -9, 0, 0, 4, 7, -4, 7, color);
        break;
      case 'body': // 空心方块：衣甲
        mark = this.add.rectangle(0, -9, 7, 7, color, 0).setStrokeStyle(1, color);
        break;
      case 'legs': // 短横：绑腿
        mark = this.add.rectangle(0, -9, 9, 2, color);
        break;
      default: // 菱形：饰品
        mark = this.add.rectangle(0, -9, 5, 5, color).setAngle(45);
        break;
    }
    mark.setName(`drop-shape-${item.slot}`);
    children.push(mark);

    const obj = this.add.container(x, y, children).setDepth(DEPTH.deco + 3);
    obj.setData('slot', item.slot);
    obj.setData('quality', item.quality);
    if (glow) {
      this.tweens.add({
        targets: glow,
        alpha: 0.08,
        duration: 720,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }
    return glow ? { obj, glow } : { obj };
  }

  /** 统一销毁：先停紫装呼吸光的 tween，再销毁容器（容器会连带销毁子对象） */
  private destroyFloorItem(f: FloorItem): void {
    if (f.glow) this.tweens.killTweensOf(f.glow);
    f.obj.destroy();
  }

  private rollDrop(e: Enemy): void {
    const drops = dataLoader.getDrops();
    const rule = drops.rules.find((r) => r.source_type === e.def.tier);
    if (!rule) return;
    if (rng() > rule.drop_chance) return;

    // 副本：按副本自己的品质权重 + 逐副本保底计数；
    // 剧情关卡：一次性掉落，用通用权重即可（不参与保底）
    let weights: Record<Quality, number>;
    if (this.dungeon) {
      const st = getDungeonState(this.save, this.dungeon.id);
      weights = dungeonPityWeights(this.dungeon.quality_weights, st.missPurple);
    } else {
      weights = { ...rule.quality_weights };
    }

    const quality = rollQuality(weights, rng);
    const slot = rollSlot(rule.slot_weights, rng);

    const candidates = dataLoader.getItems().filter((i) => i.quality === quality && i.slot === slot && i.source !== 'first_clear');
    const basePool = candidates.length > 0 ? candidates : dataLoader.getItems().filter((i) => i.quality === quality && i.slot === slot);
    if (basePool.length === 0) return;
    // 同一次副本里不掉两件一模一样的东西：先剔掉本趟已经出过的基础模板
    const already = new Set<string>([
      ...this.runDrops.map((i) => i.base_id),
      ...this.floorItems.map((f) => f.item.base_id),
    ]);
    const fresh = basePool.filter((b) => !already.has(b.id));
    const pool = fresh.length > 0 ? fresh : basePool;
    const base = pool[Math.floor(rng() * pool.length)];
    const item = makeItemInstance(base, this.cfg, rng);

    // 掉落不能落在海里：敌人死在岸边时装备会沉进水里，玩家永远捡不到
    // （甲方报的「掉的装备也会掉到海里」）。用 space.ts 的最近空地搜一次，落点保证能走上去。
    const spot = this.landingNear(e.x, e.y);
    const v = this.makeDropVisual(spot.x, spot.y, item);
    this.floorItems.push({ obj: v.obj, item, ...(v.glow ? { glow: v.glow } : {}) });
  }

  /**
   * 找最近的可站点（避开海水与碰撞格）。
   * 敌人被击退到岸边、或船把海面推到脚下时，所有掉落物与敌人都要用它落位。
   */
  private landingNear(wx: number, wy: number): { x: number; y: number } {
    if (!this.map) return { x: wx, y: wy };
    const map = this.map;
    const q = {
      cols: map.def.width,
      rows: map.def.height,
      tile: TILE,
      // 注意：`blocked` 收到的是**像素坐标**（nearestOpenPoint 传的是 tile 中心
      // `p.x / p.y`），不是瓦片索引。这里原来把形参命名成 gx/gy、又拿去当索引用，
      // 于是像素值 376 被当成列号 → 越界 → 一律返回 true → 永远找不到空地，
      // 直接退化成「原坐标返回」。后果：敌人被击退到界外后没有任何落点可回去。
      blocked: (px: number, py: number) => {
        if (this.isSeaAt(px, py)) return true;
        if (map.isSeaAtWorld(px, py)) return true;
        return map.isSolidAtTile(Math.floor(px / TILE), Math.floor(py / TILE));
      },
    };
    return nearestOpenPoint(wx, wy, q) ?? { x: wx, y: wy };
  }

  /**
   * 敌人专用的最近落脚点：判据换成「中心 + 脚盒四角」。
   *
   * `landingNear()` 是给 8×8 掉落物和玩家用的，只看一个点；直接拿它给敌人用，
   * 找出来的「空地」仍可能把 12×8 的脚盒塞进墙里。两者不能混用。
   */
  private landingNearForEnemy(wx: number, wy: number): { x: number; y: number } {
    if (!this.map) return { x: wx, y: wy };
    const q = {
      cols: this.map.def.width,
      rows: this.map.def.height,
      tile: TILE,
      blocked: (px: number, py: number) => this.enemyFootUnsafe(px, py),
    };
    return nearestOpenPoint(wx, wy, q) ?? { x: wx, y: wy };
  }

  private collectNearbyItems(): void {
    const R = 20;
    for (const f of [...this.floorItems]) {
      if (Phaser.Math.Distance.Between(this.player.x, this.player.y, f.obj.x, f.obj.y) > R) continue;
      const r = addToBag(this.save, f.item);
      this.destroyFloorItem(f);
      this.floorItems = this.floorItems.filter((x) => x !== f);
      if (r === 'ok') {
        this.runDrops.push(f.item);
        // 装备「存在感」P0：把「比我身上这件好多少」当场算给玩家看，
        // 不再让他自己心算。只显示主属性差值，不动任何数值。
        const delta = compareWithEquipped(f.item, this.save.equipment);
        emitToast(
          `拾取 ${f.item.name}（${qualityLabel(f.item.quality)}）　${formatStatDelta(delta)}`,
          1400,
        );
      } else {
        emitToast('背包已满，已自动拆分', 1400);
      }
      persist();
    }
  }

  /* ==================== Boss 三段招式（设计书 3.3.1 / 6.5.2） ==================== */

  /** 一招前的预警：以 Boss 为中心扩散的红环 */
  private telegraphRing(e: Enemy, radius: number): void {
    const r = Math.max(30, radius);
    const ring = this.add
      .circle(e.x, e.y, r, PALETTE.redBright, 0)
      .setStrokeStyle(2, PALETTE.redBright, 0.9)
      .setDepth(DEPTH.fx)
      // Arc 没有可 tween 的 `radius`（见 `spawnSalvoShell` 注释），所以先按最终半径画好再从小放大
      .setScale(8 / r);
    this.tweens.add({
      targets: ring,
      scale: 1,
      alpha: 0,
      duration: 600,
      onComplete: () => ring.destroy(),
    });
  }

  /** 扇形弹幕：朝向玩家的 count 发，扇面 spreadDeg 度 */
  private bossVolley(e: Enemy, count: number, spreadDeg: number, dmgMult = 1): void {
    const base = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    const spread = Phaser.Math.DegToRad(spreadDeg);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ang = base + t * spread * (count - 1);
      const speed = 165;
      const shell = this.add.rectangle(e.x, e.y, 6, 6, PALETTE.redBright).setDepth(DEPTH.projectile);
      this.projectiles.push({
        obj: shell,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        damage: e.atk * e.auraMult * dmgMult,
        fromPlayer: false,
        pierce: 0,
        life: 2.4,
        crit: false,
      });
    }
    this.cameras.main.shake(120, 0.004);
  }

  /**
   * 排枪：一条直线上的快速连发（v4.0）。
   *
   * 与扇形弹幕的区别在**节奏**：排枪是「瞄准你 → 连着三下」，躲的走位是横向，
   * 而扇形是「一次铺开一片」，躲的走位是找缝。两种招读起来完全不一样。
   * 每一发都在出手那一刻重新瞄准，所以站着不动必中、横向移动必空。
   */
  private bossLine(e: Enemy, count: number, dmgMult = 1): void {
    for (let i = 0; i < count; i++) {
      this.time.delayedCall(i * 150, () => {
        if (!e.alive || !this.player?.alive) return;
        const base = Math.atan2(this.player.y - e.y, this.player.x - e.x);
        const speed = 260;
        const shell = this.add
          .rectangle(e.x, e.y, 7, 3, PALETTE.star)
          .setRotation(base)
          .setDepth(DEPTH.projectile);
        this.projectiles.push({
          obj: shell,
          vx: Math.cos(base) * speed,
          vy: Math.sin(base) * speed,
          damage: e.atk * e.auraMult * dmgMult,
          fromPlayer: false,
          pierce: 0,
          life: 1.8,
          crit: false,
        });
        audio.swing('light');
      });
    }
  }

  /**
   * 开花弹：全向环形弹幕（v4.0）。
   *
   * 没有安全角度，唯一的解法是**钻缝**或**贴脸**（离得越近，环上的空隙越大）。
   * 发数由数据给；发数越多缝越小。
   */
  private bossRing(e: Enemy, count: number, dmgMult = 1): void {
    const n = Math.max(4, count);
    const speed = 140;
    // 起点随机转一点：每次的缝不在同一个位置，不能靠背板躲
    const off = (this.spawnedTotal + this.time.now) % 360;
    for (let i = 0; i < n; i++) {
      const ang = Phaser.Math.DegToRad(off + (360 / n) * i);
      const shell = this.add.circle(e.x, e.y, 4, PALETTE.redBright).setDepth(DEPTH.projectile);
      this.projectiles.push({
        obj: shell,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        damage: e.atk * e.auraMult * dmgMult,
        fromPlayer: false,
        pierce: 0,
        life: 2.6,
        crit: false,
      });
    }
    this.cameras.main.shake(140, 0.005);
  }

  /**
   * 炮火覆盖：地面红圈预警 → 延时落弹（v4.0）。
   *
   * 与军舰的 `bossSalvo` 共用同一套落弹实现（`spawnSalvoShell` / `salvoImpact`），
   * 只是不锁「军舰专属」的全局节流，也不带预判弹 —— 人物 Boss 用这一招时，
   * 圈就是纯粹的「别站在这」。
   */
  private bossRain(e: Enemy, count: number, spreadDeg: number, dmgMult = 1): void {
    if (!this.player?.alive) return;
    const maxR = (this.map?.pixelWidth ?? VIEW_W) - 16;
    const maxB = (this.map?.pixelHeight ?? VIEW_H) - 16;
    const px = this.player.x;
    const py = this.player.y;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const off = (t - 0.5) * Phaser.Math.DegToRad(spreadDeg) * 2;
      const dist = i === 0 ? 0 : SALVO.radiusPx * 1.3;
      const ang = Math.atan2(py - e.y, px - e.x) + off;
      const tx = Phaser.Math.Clamp(px + Math.cos(ang) * dist, 16, maxR);
      const ty = Phaser.Math.Clamp(py + Math.sin(ang) * dist, 16, maxB);
      this.spawnSalvoShell(e, tx, ty, dmgMult);
    }
  }

  /** 狂暴：自身提速提伤（数值在 Enemy 里），这里只做表现 */
  private bossEnrage(e: Enemy): void {
    emitToast(`${e.def.name} 狂暴！招式更快更狠`, 1600);
    e.rig.hitFlash(260);
    this.cameras.main.shake(260, 0.008);
    const ring = this.add
      .circle(e.x, e.y, 20, PALETTE.redBright, 0.35)
      .setStrokeStyle(2, PALETTE.redBright)
      .setDepth(DEPTH.fx);
    this.tweens.add({
      targets: ring,
      scale: 3.2,
      alpha: 0,
      duration: 520,
      onComplete: () => ring.destroy(),
    });
  }

  /**
   * 冷枪：前摇开始时画一条红线（v4.0）。
   *
   * 红线从枪口指向**起手那一刻锁定的点**，子弹沿这条线飞。玩家看到线再横向走一步就躲掉；
   * 没有这条线的话，超长前摇在画面上就是「敌人闪了几下然后我掉血」。
   */
  private snipeAimLine(e: Enemy, tx: number, ty: number, windupMs = 900): void {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const len = Math.hypot(dx, dy) || 1;
    const far = 360;
    const line = this.add
      .rectangle(e.x + (dx / len) * (far / 2), e.y + (dy / len) * (far / 2), far, 1, PALETTE.redBright, 0.85)
      .setRotation(Math.atan2(dy, dx))
      .setDepth(DEPTH.fx - 1);
    // 红线必须**烧到开枪那一刻**：早期版本写死 180ms×5 段 = 900ms，而狙击手前摇是
    // 1100ms —— 线先灭了 200ms 才开枪，玩家会以为「线没了 = 安全」，正好在最该躲的时候松手。
    // 前摇由实体传进来（Boss 走招式表、小兵走 ai_params），这里不猜：
    // 猜错的话 Boss 冷枪的红线会按它那 500ms 的近战前摇去烧，比真前摇短一半。
    const segs = Math.max(1, Math.round(windupMs / 360));
    this.tweens.add({
      targets: line,
      alpha: { from: 0.35, to: 0.95 },
      duration: 180,
      yoyo: true,
      repeat: segs * 2 - 1,
      onComplete: () => line.destroy(),
    });
  }

  /** 冷枪：子弹沿锁定的方向高速飞出 */
  private bossSnipe(e: Enemy, tx: number, ty: number, dmgMult = 1): void {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const len = Math.hypot(dx, dy) || 1;
    const speed = 520;
    const shell = this.add
      .rectangle(e.x, e.y, 10, 3, PALETTE.paper)
      .setRotation(Math.atan2(dy, dx))
      .setDepth(DEPTH.projectile);
    // 守点模式下狙击手瞄的可能是阵地：瞄准点在起手就锁死，所以「锁在哪」就决定了
    // 这发子弹打谁。不带 toPoint 的话它会穿过阵地、只判玩家 —— 阵地永远不掉血。
    const dp = this.defendPoint;
    const toPoint = !!dp && dp.hp > 0 && Math.hypot(tx - dp.x, ty - dp.y) < 12;
    this.projectiles.push({
      obj: shell,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      damage: e.atk * e.auraMult * dmgMult,
      fromPlayer: false,
      pierce: 0,
      life: 1.2,
      crit: false,
      toPoint,
    });
    audio.swing('heavy');
    this.cameras.main.shake(90, 0.004);
  }

  /** 爆破手自爆：范围伤害 + 火光，炸不到就白炸 */
  private enemyExplode(e: Enemy, radius: number, damage: number): void {
    this.playCannonBlastFx(e.x, e.y, false);
    const ring = this.add
      .circle(e.x, e.y, radius, PALETTE.star, 0.5)
      .setStrokeStyle(2, PALETTE.star)
      .setDepth(DEPTH.fx)
      .setScale(0.2);
    this.tweens.add({
      targets: ring,
      scale: 1,
      alpha: 0,
      duration: 320,
      onComplete: () => ring.destroy(),
    });
    this.cameras.main.shake(200, 0.009);
    // 守点目标也吃爆炸：虎门第三波那两名英军工兵本来就是冲着炮台来的，
    // 早期版本这里只结算玩家，爆破手会在炮台边上白炸（守点关的招牌威胁等于不存在）。
    const dp = this.defendPoint;
    if (dp && dp.hp > 0 && Phaser.Math.Distance.Between(e.x, e.y, dp.x, dp.y) <= radius) {
      this.damageDefendPoint(damage);
    }
    if (!this.player?.alive) return;
    if (Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y) > radius) return;
    const d = this.player.takeDamage(incoming(damage));
    if (d > 0) {
      // 教学句只教一次（v4.2）：之后只回一句短反馈，不再每炸一次就念一遍「看到闪烁就该拉开」。
      const first = markNoticeSeen(this.save, NOTICE_BLAST);
      if (first) schedulePersist();
      emitToast(first ? '被炸到了！看到闪烁就该拉开' : '被炸到了！', 1400);
    }
  }

  /** 盾兵碎盾：一圈碎屑 + 硬直提示 */
  private enemyShieldBreak(e: Enemy): void {
    spawnHitSpark(this, e.x, e.y - 10, PALETTE.paper, 10, 1.6, 420);
    emitToast('破盾！趁它硬直', 1200);
  }

  /**
   * 舰炮落点预警齐射（甲方 m12276：「新增军舰可以发射炮弹，系统提示落点让角色可以躲开」）。
   *
   * 一条炮弹走三段，**落点在开炮那一刻就定死**，玩家看得到圈、走两步就能躲：
   *   1. `SALVO_WARN_MS` 秒里，落点上画一个由大缩到小的红圈（收拢到圈边以内 = 快落弹了）；
   *   2. 圈闪白一下 → 炮弹从天而降（`SALVO_FALL_MS` 的竖直落体），落点不跟随玩家；
   *   3. 落地炸开：范围伤害 + 火光 + 震屏，然后连圈带弹一起销毁。
   * 伤害判定用「落点半径 vs 玩家碰撞体」，不用矩形重叠——玩家只要走出圈就完全不吃伤害。
   *
   * `count` 发炮弹会留 1~2 发「预判」打在玩家前方（朝它跑的方向偏一点），
   * 一路直着跑会被预判弹咬到，得侧向绕——这是这招唯一的技术含量。
   */
  private bossSalvo(e: Enemy, count: number, spreadDeg: number, dmgMult = 1): void {
    if (!this.player.alive || this.salvoActive) return;
    this.salvoActive = true;
    const p = SALVO;
    const base = p.radiusPx;
    const maxR = (this.map?.pixelWidth ?? VIEW_W) - 16;
    const maxB = (this.map?.pixelHeight ?? VIEW_H) - 16;
    const px = this.player.x;
    const py = this.player.y;
    // 玩家正在往哪边跑：预判弹就打在它前面，逼玩家改方向
    const lead = p.leadPx;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      // 以玩家为圆心，沿一条垂直于瞄准线的弧散开（不会都砸在同一点）
      const off = (t - 0.5) * Phaser.Math.DegToRad(spreadDeg) * 2;
      const dist = i === 0 ? 0 : base + lead;
      const ang = Math.atan2(py - e.y, px - e.x) + off;
      const tx = Phaser.Math.Clamp(px + Math.cos(ang) * dist, 16, maxR);
      const ty = Phaser.Math.Clamp(py + Math.sin(ang) * dist, 16, maxB);
      this.spawnSalvoShell(e, tx, ty, dmgMult);
    }
    e.rig.hitFlash(90);
    this.cameras.main.shake(120, 0.003);
    this.time.delayedCall(SALVO.warnMs + SALVO.fallMs + SALVO.recoverMs, () => {
      this.salvoActive = false;
    });
  }

  /** 单发预警炮：落地一个圈 → 闪白 → 炮弹落下 → 炸开 */
  private spawnSalvoShell(e: Enemy, tx: number, ty: number, dmgMult = 1): void {
    const p = SALVO;
    const ring = this.add
      .circle(tx, ty, p.radiusPx, PALETTE.redDark, 0.18)
      .setStrokeStyle(2, PALETTE.redBright, 0.95)
      .setDepth(DEPTH.fx - 2);
    // 内圈从半径的一半开始收：收到贴住外圈时分秒就到。
    // **注意**：Phaser 的 Arc 没有可 tween 的 `radius` 属性（`TweenData` 会去 set
    // `radius`，Arc 上没有这个 setter，直接抛 `Cannot set properties of null`），
    // 所以这里用 `scale` 缩小——Arc 的 scale 会把整个圆连同半径一起缩。
    const inner = this.add
      .circle(tx, ty, p.radiusPx, PALETTE.star, 0.22)
      .setDepth(DEPTH.fx - 3)
      .setScale(0.4);
    this.tweens.add({
      targets: inner,
      scale: 1,
      duration: p.warnMs,
      ease: 'Quad.easeIn',
    });
    this.tweens.add({ targets: ring, alpha: { from: 0.95, to: 0.55 }, duration: 260, yoyo: true, repeat: -1 });

    this.time.delayedCall(p.warnMs, () => {
      if (!ring.active) return;
      ring.setStrokeStyle(3, PALETTE.paper, 1);
      inner.destroy();
      // 炮弹：从上方竖直落下，落点就是圈心（不追人）
      const shell = this.add
        .rectangle(tx, ty - p.fallFromPx, 5, 8, PALETTE.ink, 1)
        .setStrokeStyle(1, PALETTE.star, 1)
        .setDepth(DEPTH.fx);
      this.tweens.add({
        targets: shell,
        y: ty,
        duration: p.fallMs,
        ease: 'Quad.easeIn',
        onComplete: () => {
          shell.destroy();
          ring.destroy();
          this.salvoImpact(e, tx, ty, dmgMult);
        },
      });
    });
  }

  /** 炮弹落地：范围伤害 + 火光（这才是「只给军舰」的那套大特效） */
  private salvoImpact(e: Enemy, tx: number, ty: number, dmgMult = 1): void {
    const p = SALVO;
    this.playCannonBlastFx(tx, ty, false);
    // 冲击环用 scale 放大（Arc 不能 tween radius，见 `spawnSalvoShell` 的注释）
    const ring = this.add
      .circle(tx, ty, p.radiusPx, PALETTE.star, 0.55)
      .setStrokeStyle(2, PALETTE.star)
      .setDepth(DEPTH.fx)
      .setScale(0.15);
    this.tweens.add({
      targets: ring,
      scale: 1,
      alpha: 0,
      duration: 340,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6 + Math.random();
      const puff = this.add.rectangle(tx, ty, 4, 4, PALETTE.greyPlum, 0.75).setDepth(DEPTH.fx - 1);
      this.tweens.add({
        targets: puff,
        x: tx + Math.cos(a) * p.radiusPx * 0.8,
        y: ty + Math.sin(a) * p.radiusPx * 0.5,
        alpha: 0,
        duration: 420,
        onComplete: () => puff.destroy(),
      });
    }
    this.cameras.main.shake(220, 0.008);
    if (!this.player.alive) return;
    const d = Phaser.Math.Distance.Between(tx, ty, this.player.x, this.player.y);
    if (d <= p.radiusPx) {
      const dmg = this.player.takeDamage(incoming(e.atk * p.damageMult * dmgMult));
      if (dmg > 0) {
        this.cameras.main.shake(240, 0.012);
        emitToast(
          this.bossIsShip(e) ? '被舰炮命中！看到红圈就该躲开' : '被炮火覆盖！看到红圈就该躲开',
          1500,
        );
      }
    } else {
      emitToast(this.bossIsShip(e) ? '躲开了舰炮' : '躲开了炮火', 800);
    }
  }
  private bossSummon(e: Enemy, enemyId: string, count: number): void {
    const def = this.findEnemy(enemyId);
    if (!def) return;
    for (let i = 0; i < count; i++) {
      this.time.delayedCall(i * 300, () => this.spawnEnemy(def, 'right'));
    }
    emitToast(this.bossIsShip(e) ? '敌军放下登陆艇' : '敌兵从两翼压上', 1300);
    void e;
  }

  /** 撞角冲刺：冲完搁浅，露出弱点（设计书：此时武器倍率 ×2.5） */
  private bossCharge(e: Enemy, dx: number, dy: number): void {
    // 军舰原地不动（甲方 m12276）：它连撞角都不冲，只原地放舰炮。
    // 数据里 `ram` 这一招还留着（技能表是内容层），到这里直接转成一次齐射，
    // 这样「玩家看得到它每招都在打」但「它一步也没逼近」。
    if (e === this.bossShip) {
      if (this.shipMoving) return;
      this.shipMoving = true;
      this.shipTimer = 6500;
      emitToast('炮舰原地舷炮齐射', 1200);
      this.bossSalvo(e, 3, 44);
      this.time.delayedCall(900, () => {
        this.shipMoving = false;
      });
      return;
    }
    const step = 120;
    const maxX = (this.map?.pixelWidth ?? VIEW_W) - 24;
    const maxY = (this.map?.pixelHeight ?? VIEW_H) - 24;
    const wantX = e.x + dx * step;
    const wantY = e.y + dy * step;
    const tx = Phaser.Math.Clamp(wantX, 24, maxX);
    const ty = Phaser.Math.Clamp(wantY, 24, maxY);
    let hit = false;
    this.cameras.main.shake(180, 0.005);
    this.tweens.add({
      targets: e.rig,
      x: tx,
      y: ty,
      duration: 620,
      ease: 'Quad.easeIn',
      onUpdate: () => {
        if (
          !hit &&
          this.player.alive &&
          Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y) < 30
        ) {
          hit = true;
          const d = this.player.takeDamage(incoming(e.atk));
          if (d > 0) this.cameras.main.shake(180, 0.009);
        }
      },
      onComplete: () => {
        e.finishCharge();
        // 台词按 Boss 是船还是人分派：湘军统领不会「搁浅」。
        emitToast(this.bossIsShip(e) ? '炮舰搁浅，露出弱点！' : '主帅阵脚大乱，露出破绽！', 1800);
      },
    });
  }

  /**
   * Boss 是舰船还是人 —— **只用于分派台词与预警文案**，不参与伤害、招式表或碰撞。
   *
   * 判据沿用 `spawnBossEntities` 的 `body === 'ship'`：换一艘 Boss 船不用改代码。
   * 背景：太平天国终局（天京陷落）的 Boss 是湘军统领，却沿用军舰的
   * 「舷炮齐射 / 搁浅」台词，玩家反馈「这场战斗明显没有炮舰」
   * （原话记作「炮舰击沉」，实际看到的是「炮舰搁浅，露出弱点」）。
   */
  private bossIsShip(e: Enemy): boolean {
    return e.def.body === 'ship';
  }

  /**
   * 该世界坐标是否落在军舰碾出来的海面上（只有玩家会被挡住）。
   *
   * 军舰已经不前压了（m12276），`paintSea` 随之删掉，`seaTiles` 恒为空。
   * 这个方法保留：它是海关判定的唯一入口，`isSeaAt` 恒 false 也就等于「没有运行时海面」，
   * 而地图数据里画的原始海面仍由 `MapRenderer.isSeaAtWorld` 管——两套不能混。
   */
  private isSeaAt(wx: number, wy: number): boolean {
    if (this.seaTiles.size === 0) return false;
    return this.seaTiles.has(`${Math.floor(wx / TILE)},${Math.floor(wy / TILE)}`);
  }

  /**
   * 摆一件 Sunny Land 静态布景（`kind:'prop'`）。
   *
   * 三条规矩，都是从人群那边抄过来的教训：
   *  1. **只画不登记**——不推进 `worldObjects`，玩家走近不会弹「搬起 / 投入」，
   *     它就是个 scenery，不是可交互物。
   *  2. **不挡路**——也**不**走 `extraSolid`。人群挡路是因为「站在场上的人」有体积；
   *     而布景是按格子摆的，一旦挡路就得回头核对每张图的可达性、甚至补碰撞层，
   *     而这批物件里常常有贴着拾取物摆的（木箱挨着鸦片箱）。宁可穿过去也不改通关性。
   *  3. **不画兜底方块**——贴图缺失时留空并 warn（构建问题交给 `tests/art.test.ts`），
   *     一块和人物等高的深色方块比什么都不画更误导。
   *
   * 深度取 `DEPTH.deco + 2`：压在地面与贴花之上、人物（≥ entityBase）之下——
   * 玩家走过的路牌会被人物盖住一圈，看起来像「站在牌子后面」。
   */
  private spawnSunnyProp(name: SunnyProp, x: number, y: number): void {
    const key = sunnyPropKey(name);
    if (!this.textures.exists(key)) {
      console.warn(`[prop] 缺少贴图 ${key}，该处布景不绘制`);
      return;
    }
    const sunk = SUNNY_GROUND_PROPS.has(name);
    // 沉进地面的小物件反而**要多下压**：它们的底边本来是「贴地的那条线」，
    // 原尺寸直接贴格子下沿会浮在格子里；压 4px 后底边正好落在地砖中缝上。
    const img = markPixel(this.add.image(x, y + (sunk ? 4 : 8), key).setOrigin(0.5, 1).setDepth(DEPTH.deco + 2));
    // 这里**不要**再 `texture.setFilter(NEAREST)`：贴图的 filter 是纹理级属性，
    // 一张图被哪几处在用是共享的，对布景调一次等于对同 key 的所有 Image 生效。
    this.propSprites.push({ name, img });
  }

  /**
   * 这个格子是不是站着围观百姓（挡路用）。
   *
   * 只在 `spawnCrowd` 里登记，值是格坐标；玩家和敌人的路径都用
   * `MapRenderer.isSolidAtWorld` → `extraSolid` 判定，所以人群天然挡人。
   */
  private isCrowdAt(wx: number, wy: number): boolean {
    if (this.crowdSolids.size === 0) return false;
    return this.crowdSolids.has(`${Math.floor(wx / TILE)},${Math.floor(wy / TILE)}`);
  }

  /**
   * 海面可能盖住玩家脚下：把人挪到最近的可站点。
   *
   * 为什么不能只往左退：海面是运行时额外禁区（不走地图碰撞格），
   * 而且军舰会一次压出 3 行；只朝一个方向退、且只判断 `isSolidAtWorld`（对海面恒为 false）
   * 会让玩家永远卡在水里——玩家实测就是这样走不出去的。这里改成环形搜最近空地。
   */
  private ejectPlayerFromSea(): void {
    const map = this.map;
    if (!map || !this.player) return;
    const px = this.player.x;
    const py = this.player.y;
    if (!this.isSeaAt(px, py)) return;
    const spot = nearestOpenPoint(px, py, {
      cols: map.grid.cols,
      rows: map.grid.rows,
      tile: TILE,
      blocked: (x, y) => this.isSeaAt(x, y) || map.isSolidAtWorld(x, y),
    });
    if (!spot) return;
    this.player.rig.setPosition(spot.x, spot.y);
    // v4.2：和「水太深，过不去」一样做 8 秒节流——贴着水边反复被弹回时，
    // 没有节流这句会连着刷，比不提示还吵。
    if (this.time.now >= this.seaEjectHintAt) {
      this.seaEjectHintAt = this.time.now + 8000;
      emitToast('水太深了，退回岸上');
    }
  }

  /**
   * 把「掉出地图」的敌人捞回来。
   *
   * 甲方第三次报「小兵又被打出地图」——截图中英军站在地图右侧那片原始海面上，
   * 玩家够不到。三种越界来源都绕过碰撞：
   *   1. `CharacterRig.knockback()` 用 tween 直接平移，完全不查地形（击退是主因）；
   *   2. 刷怪点 `spawn` 落在海面上时，敌人当场就站在水里；
   *   3. 军舰压出的 `seaTiles` 盖住了敌人脚下。
   *
   * 判定必须同时查三样：地图外/墙里（`isSolidAtWorld`）、军舰压出的海面（`isSeaAt`）、
   * **地图数据里的原始海面**（`map.isSeaAtWorld`）。只查前两者是之前那份补丁漏掉
   * 原始海面的原因——那片蓝不在碰撞格里，`isSolidAtWorld` 对它恒为 false。
   *
   * v1.6 补第四种「越界」：**脚盒嵌墙**。甲方截图「这两个小兵卡住了」里，两个英军
   * 贴着右边界墙一动不动——出怪点抖动 +5px 后身体中心仍在空地，但 12×8 脚盒的
   * 右角已进 col 29 的墙，之后每一帧两轴移动都被 `footBlocked` 拒绝；而本函数
   * 原先只看中心那一个像素，判定「站得好好的」，永远不救援。现在统一走
   * `enemyFootUnsafe`（中心 + 四角）与 `landingNearForEnemy`。
   */
  private rescueStrayEnemies(): void {
    const map = this.map;
    if (!map) return;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      // 军舰是**浮在水上**的：96×48 的脚盒四角必然压着不可走的海面，
      // 按「脚盒嵌墙」判它会被每帧拽到最近的甲板格上——海战里表现为
      // 敌舰一点一点爬到我方甲板中间（第一版实拍就是这样，boss.x 从 344 掉到 312）。
      // 船不参与地形救援：它的位置由 `MapDef.boss_anchor` 钉死。
      if (e.def.body === 'ship') continue;
      // 只看中心会漏掉「半个脚盒嵌在墙里」的小兵：他哪儿也去不了，
      // 但旧判据一直认为他站得好好的（贴右墙一动不动那两个就是这么来的）。
      if (!this.enemyFootUnsafe(e.x, e.y)) continue;
      const spot = this.landingNearForEnemy(e.x, e.y);
      // 找不到真正合法的落脚点就别把人乱挪，否则会在墙边来回瞬移
      if (this.enemyFootUnsafe(spot.x, spot.y)) continue;
      e.teleportTo(spot.x, spot.y);
    }
  }

  /**
   * 敌人站在 (wx, wy) 会不会掉出去：地图外 / 墙里 / 原始海面。
   * 击退落点与每帧兜底共用这一条判据，避免两处判定漂移。
   *
   * （`isSeaAt` 现在恒为 false —— 军舰不再前压就不会有运行时海面，见 `bossCharge`。
   * 判定里仍然留着它，是因为「运行时禁区」这个口子以后要是有别的机制来填，收敛成一处更安全。）
   */
  private enemySpotUnsafe(wx: number, wy: number): boolean {
    const map = this.map;
    if (!map) return false;
    if (this.isSeaAt(wx, wy) || map.isSeaAtWorld(wx, wy)) return true;
    return map.isSolidAtWorld(wx, wy);
  }

  /**
   * 敌人站在 (wx, wy) 时，**身体中心与 12×8 脚盒四角**有没有踩进禁区。
   *
   * 与 `enemySpotUnsafe` 的差别就是那四个角。出生点校正、每帧救援、击退落点、
   * 最近落脚点全部走这一条，避免「中心合法但脚卡墙里」的半嵌状态漏网。
   * `map.isSolidAtWorld` 内含 `extraSolid`（军舰海面 / 销烟人群），无需再单独判一次。
   */
  private enemyFootUnsafe(wx: number, wy: number): boolean {
    const map = this.map;
    if (!map) return false;
    return isFootBlocked(wx, wy, (px, py) =>
      this.isSeaAt(px, py) || map.isSeaAtWorld(px, py) || map.isSolidAtWorld(px, py),
    );
  }

  /* ==================== 弹道 ==================== */

  private spawnEnemyProjectile(e: Enemy, tx: number, ty: number, toPoint = false): void {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const len = Math.hypot(dx, dy) || 1;
    const dirX = dx / len;
    const dirY = dy / len;
    // v3.38：密度与伤害折算走 core/enemyVolley.ts 唯一真值。
    // 以前这里写死单发 170px/s，甲方反馈「小兵弹幕比较少」；两发平行齐射、
    // 每发 0.72 倍伤害（合计 1.44 倍），看得见但不至于秒人。
    const volley = enemyVolleyOf(this.cfg);
    const offsets = enemyVolleyOffsets(volley);
    for (const off of offsets) {
      const rect = this.add
        .rectangle(e.x - dirY * off, e.y + dirX * off, 5, 5, PALETTE.redBright)
        .setDepth(DEPTH.projectile);
      this.projectiles.push({
        obj: rect,
        vx: dirX * volley.speed,
        vy: dirY * volley.speed,
        damage: e.atk * e.auraMult * volley.damage_scale,
        fromPlayer: false,
        pierce: 0,
        life: 2.2,
        crit: false,
        toPoint,
      });
    }
  }

  private updateProjectiles(dt: number): void {
    const toRemove: Projectile[] = [];
    for (const p of this.projectiles) {
      p.life -= dt / 1000;
      p.obj.x += (p.vx * dt) / 1000;
      p.obj.y += (p.vy * dt) / 1000;

      // v3.34：投射物撞墙只认实体墙（border/data/pocket），水面 / 舷墙不挡子弹——
      // 否则甲午海战从甲板射向敌舰的子弹出膛即撞船帮消失，只剩炮弹打得中。
      if (p.life <= 0 || (this.map && this.map.projectileBlockedAtWorld(p.obj.x, p.obj.y))) {
        toRemove.push(p);
        continue;
      }

      if (p.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (Phaser.Math.Distance.Between(p.obj.x, p.obj.y, e.x, e.y) < 16) {
            const res = computeDamage(
              {
                atk: this.player.atk,
                weaponMult: this.player.weapon.mult * PLAYER_DMG,
                targetDef: e.def_,
                attackerLevel: this.save.player.level,
                targetLevel: this.enemyLevel,
                critRate: this.player.crit / 100,
                critDmg: this.player.critDmg / 100,
                weakpoint: e.isWeakpoint,
              },
              this.cfg,
              rng,
            );
            // 剑气自带固定伤害（老游戏是武器伤害的 0.85 倍），其余投射物仍按当前武器倍率算
            const died = e.takeDamage(p.dmgOverride ?? res.damage, res.crit, this.cfg, this.player);
            // 远程命中原来只有几粒 2px 火花、而且不走 damageEnemy()，所以没有声音也没有
            // 任何镜头反馈 —— 这就是甲方说的「打中了但像没打中」。现在补：分档命中音、
            // 更亮更大的火花、一圈扩散白环，以及一次合并过的微震。仍**不加顿帧**：
            // 连射每发都顿会直接卡住，顿帧只留给近战砍硬目标。
            const rp = presenceOf(e.def.tier);
            const fx = PLAYER_SHOT_FX;
            const hitY = e.y - (e.def.body === 'ship' ? 20 : 10);
            audio.hit(rp.weight);
            spawnHitSpark(
              this,
              e.x,
              hitY,
              PALETTE.star,
              rp.sparkN + fx.sparkBonus,
              rp.sparkScale * fx.sparkScale,
              rp.sparkMs,
            );
            spawnImpactBurst(this, e.x, hitY, PALETTE.star);
            const now = this.time.now;
            if (now >= this.shotImpactShakeAt) {
              this.shotImpactShakeAt = now + fx.shakeCoalesceMs;
              this.playHitShake(e.def.tier, fx.shakeMs, fx.shakeAmp);
            }
            if (died) this.onEnemyDeath(e);
            if (p.pierce > 0) p.pierce -= 1;
            else {
              toRemove.push(p);
              break;
            }
          }
        }
      } else if (p.toPoint && this.defendPoint && this.defendPoint.hp > 0) {
        // 守点模式：远程兵打的是阵地，不是玩家
        const dp = this.defendPoint;
        if (Phaser.Math.Distance.Between(p.obj.x, p.obj.y, dp.x, dp.y) < 16) {
          this.damageDefendPoint(p.damage);
          toRemove.push(p);
        }
      } else if (this.player.alive) {
        if (Phaser.Math.Distance.Between(p.obj.x, p.obj.y, this.player.x, this.player.y) < 14) {
          const dmg = this.player.takeDamage(incoming(p.damage));
          if (dmg > 0) this.cameras.main.shake(70, 0.003);
          toRemove.push(p);
        }
      }
    }
    for (const p of toRemove) {
      p.obj.destroy();
      this.projectiles = this.projectiles.filter((x) => x !== p);
    }
  }

  /* ==================== 节点完成 ==================== */

  /**
   * @param force 战败链要走到这里时必须为 true：`playDefeatSequence` 全程把 `nodeBusy`
   *   立着（防止波次刷新与死亡判定插进来），而正常结算开头就 `if (this.nodeBusy) return;`。
   *   不放开这一条，「关天培牺牲」之后会停在原地——正是老师说的「直接卡死」。
   */
  private completeNode(force = false): void {
    this.closeWeaponBag('auto');
    if (this.nodeBusy && !force) return;
    // 副本没有节点概念，误入此路径时交给副本结算，避免读不到 this.node 而崩
    if (this.dungeon || !this.node) {
      this.finishDungeon();
      return;
    }

    // 战斗 / 玩法一结束，先让本场人物把话收完，再记完成、发奖励、切下一节点（v1.8.7）。
    // 闸门统一放在结算入口：护送抵达、搬箱投池、经营 8 月、抉择、Boss 清空、
    // 过场结束、战败链……所有这些路径都不会再「打完就跳手工处理 / 没一句角色台词」。
    // 同一节点只播一次；重试会由 startNodeInner 清空标记，重新走完整套开场 + 收尾。
    const outroRef = this.node.outro_dialogue_ref ?? null;
    if (shouldPlayOutro(outroRef, this.node.id, this.outroPlayedFor)) {
      this.outroPlayedFor = this.node.id;
      this.nodeBusy = true;
      setControlsVisible(false);
      this.playDialogue(outroRef as string, () => this.settleNode());
      return;
    }
    this.settleNode();
  }

  /** 节点结算主体：标记完成、发奖励、推进到下一节点 / 回长廊 */
  private settleNode(): void {
    if (!this.node) return;
    // 多条完成路径（例如战败链 force=true 与波次判定）撞在一起时只结算一次。
    if (this.settledNodeFor === this.node.id) return;
    this.settledNodeFor = this.node.id;
    this.nodeBusy = true;

    markNodeDone(this.save, this.node.id);
    // v4.2：洋务升级（江南制造总局完工 = 分配完资源）在这里发**一次性系统说明**，
    // 把「子弹升级」和「炮不再炸膛」两句一起交代清楚；同一个存档只发一次，
    // 之后开炮再也不会冒出那句长文（判据在 `core/notice.ts`）。
    if (this.node.id === SHOT_UNLOCK_NODE && markNoticeSeen(this.save, NOTICE_YANGWU)) {
      showNotice('系统说明 · 洋务运动', [YANGWU_SHOT_TOAST, YANGWU_CANNON_TOAST]);
    }
    const evId = this.node.event_id;
    if (evId && !this.save.progress.events.includes(evId)) {
      this.save.progress.events.push(evId);
    }

    // 节点奖励：知识卡 / 武器
    const rewardK = this.node.params.reward_knowledge as string | undefined;
    if (rewardK) this.grantKnowledge(rewardK);
    const rewardW = this.node.params.reward_weapon as string | undefined;
    if (rewardW && unlockWeapon(this.save, rewardW)) {
      const w = this.cfg.weapons[rewardW];
      // v1.8：解锁只进可选池，不再 `setWeapon()` 覆盖开局所选武器。
      emitToast(`解锁武器：${w?.name ?? rewardW}（可在背包切换）`, 2000);
    }

    // 节点经验
    if (this.mode === 'combat') this.addExp(this.act.exp_base);

    persist();

    const advance = (): void => {
      const next = this.nodeIndex + 1;
      if (next < this.act.nodes.length) {
        this.time.delayedCall(500, () => {
          void this.startNode(next);
        });
      } else {
        this.time.delayedCall(600, () => this.finishAct());
      }
    };
    // 节点级的太平军血条变化（天京事变）：先放「城破同款」演出，再结算血条，最后才进下一幕
    this.playNodeFactionDrop(advance);
  }

  /**
   * 结算演出：这一场打完之后「定格 → 拉远 → 炮响 → 大字 → 阵营血条」。
   *
   * 甲方要求「血条减少要有鸦片战争失败的那个结尾特效」，所以演出直接复用
   * `DefeatCinematic`（城破同款），只是文案与血条换成这一场自己的。
   * 数据在节点 `params` 里：
   *   `taiping_after`     —— 太平军掉到几（绝对值）
   *   `dynasty_delta`     —— 这一场动了国运（只当标记用，数值走 `dynasty_after` 预设）
   *   `dynasty_after`     —— 国运掉到几（绝对值，节点级预设）
   *   `settle`            —— 两条血条都没变，但这一场仍要一段结算演出
   *   `drop_cinema_*`     —— 大字、副行、落款（缺省回落 `breach_*`）
   *   `drop_cinema_kind`  —— 底图用哪张（缺省按地图 id 推）
   *   `drop_note_*`       —— 血条卡之后那段结论文案
   *
   * v4.4：洋务运动之后每一幕都有两场要收口（战场上的败仗 + 幕末的条约 / 政变 / 退位），
   * 以前只有带 `taiping_after` 的节点会演，第三、四、五幕整幕没有结算动画。
   */
  private playNodeFactionDrop(next: () => void): void {
    const p = this.node?.params ?? {};
    // 闸门：动了太平军 / 动了国运 / 数据显式要求一段演出，三者之一才演。
    const wantsSettle =
      typeof p.taiping_after === 'number' || typeof p.dynasty_delta === 'number' || p.settle === true;
    if (!wantsSettle) {
      next();
      return;
    }
    // 战败链（runDefeatCards）已经把这一场的城破演出 + 血条卡演完了，结算时不再演第二遍。
    // 实拍确认：天京殉国打输时整段结束动画会连播两遍，第二遍还是错的文案。
    if (this.node && this.factionDropFor === this.node.id) {
      next();
      return;
    }
    const nodeDefs = this.act.nodes.map((id) => this.bundle.nodes.find((n) => n.id === id) ?? { params: {} });
    const before = taipingPresetAt(this.act, nodeDefs, this.nodeIndex - 1);
    const after = taipingPresetAt(this.act, nodeDefs, this.nodeIndex);
    // 国运走节点级预设（v4.4）：一场里掉多少由 `dynasty_after` 说了算，
    // 幕末那一关必须掉到 `ActDef.dynasty_after`，否则进下一幕血条会倒涨。
    const dynastyBefore = dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex - 1);
    const dynastyAfter = dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex);
    const taipingMoves = before !== undefined && after !== undefined && before !== after;
    const dynastyMoves =
      typeof p.dynasty_delta === 'number' &&
      dynastyBefore !== undefined &&
      dynastyAfter !== undefined &&
      dynastyBefore !== dynastyAfter;
    // 两条血条都没动、也没显式要演出：直接过，别为了一个「未变」卡住玩家
    if (!taipingMoves && !dynastyMoves && p.settle !== true) {
      next();
      return;
    }
    // 只演出，不落盘：预设值由配置推导，演出中途退出 / 重打这一节点都得到同一组数字
    this.pushHud();
    // 演出期间世界必须停住（否则敌人在黑屏底下继续打玩家）
    this.mode = 'cutscene';
    this.nodeBusy = true;
    setControlsVisible(false);
    // 文案优先 `drop_cinema_*`（天京事变那几场自带），没有就回落到这一场自己的
    // `breach_*` —— 写死「天京事变」的话，打赢天京殉国时演出的会是事变而不是陷落。
    this.startBreachCinematic(
      {
        breach_title: p.drop_cinema_title ?? p.breach_title ?? '天京事变',
        breach_line: p.drop_cinema_line ?? p.breach_line ?? '自相残杀',
        breach_note: p.drop_cinema_note ?? p.breach_note ?? '1856 年 9 月 · 天京',
      },
      () => {
        this.factionDropFor = this.node?.id ?? null;
        const rows = [] as { label: string; before: number; after: number; color: number; max: number }[];
        if (before !== undefined && after !== undefined) {
          rows.push({ label: TAIPING_NAME, before, after, color: PALETTE.red, max: TAIPING_MAX });
        }
        // 这一场真的动了国运（`dynasty_delta`）就把清王朝那一行也画出来，
        // 否则 `drop_note_lines` 里「清王朝也掉了一格」这句话没有对应的画面。
        // 天京事变那几场没有 `dynasty_delta`，内讧只掉太平军 —— 不画。
        if (typeof p.dynasty_delta === 'number') {
          rows.push({
            label: '清王朝',
            before: dynastyBefore ?? dynastyAtActStart(this.chapterActs, this.act.id),
            after: dynastyAfter ?? dynastyAtActEnd(this.chapterActs, this.act.id),
            color: PALETTE.redBright,
            max: DYNASTY_MAX,
          });
        }
        const note = {
          title: String(p.drop_note_title ?? '这一夜之后'),
          lines: (p.drop_note_lines as string[] | undefined) ?? ['自己人杀自己人，杀掉的是一支军队的元气。'],
        };
        // 一行血条都没有（例如只写了 `settle` 的过场收尾）：直接给结论文案，
        // 不走 `showFactionDrop()` —— 它没有行可画会直接跳过，卡片也就没了。
        if (rows.length === 0) {
          this.showCard(note.title, note.lines, () => {
            setHudVisible(true);
            next();
          });
          return;
        }
        this.showFactionDrop(rows, note, next);
      },
    );
  }

  private finishAct(): void {
    this.closeWeaponBag('auto');
    // 首通奖励
    const rewardId = this.act.first_clear_reward;
    const key = `act_cleared_${this.act.id}`;
    if (!this.save.achievements.includes(key)) {
      this.save.achievements.push(key);
      const base = dataLoader.findItemBase(rewardId);
      if (base) {
        const item = makeItemInstance(base, this.cfg, rng);
        addToBag(this.save, item);
        emitToast(`首通奖励：${item.name}`, 2400);
      }
    }
    // 阵营血条不再在通关时写存档：长廊与下一次重进都从配置推导预设值。
    // 成就（act_cleared_*）照旧记录，它决定长廊显示到哪一档史实刻度；
    // 但玩家多打 / 重打几次不会让血条重复扣减，也不会因为跳结尾而卡在旧残值。
    persist();
    setInputEnabled(true);

    // 最后一幕打完 = 清王朝覆灭 = 全篇结束，不再回长廊
    if (this.isLastAct()) {
      this.showEnding();
      return;
    }
    this.scene.stop('UI');
    this.scene.start('Hub', { chapterId: this.act.chapter_id });
  }

  /** 这一章里最后一幕？（清帝退位之后不再有内容） */
  private isLastAct(): boolean {
    const meta = dataLoader.getChapterMeta(this.act.chapter_id);
    if (!meta) return false;
    return meta.acts[meta.acts.length - 1] === this.act.id;
  }

  /**
   * 终局：清王朝覆灭。
   *
   * 甲方原话「只有到最后清王朝覆灭了才能说觉醒年代游戏结束」，所以这里不再出现
   * 「觉醒年代，到此收卷」这种像交作业的收尾，而是把 1840—1912 这条线收到「帝制终结」上，
   * 并明确写出「全篇终」。
   */
  private showEnding(): void {
    // 终局国运归零由第五幕的 dynasty_after = 0 配置表达，不再把 0 写回存档：
    // 否则玩家回头重打任意一幕都会从 0 这个残值开始（重入不幂等）。
    if (!this.save.achievements.includes('finale_seen')) this.save.achievements.push('finale_seen');
    persist();

    this.scene.stop('UI');
    setHudVisible(false);
    setControlsVisible(false);
    setInputEnabled(false);
    hideOverlay();
    hideToast();
    hideNotice();
    this.dialogue?.hide();

    // v3.39：先把清王朝血条从幕末残值演到 0，再放震撼结局。
    // 血条 0 只在下面的局部容器里出现（见 finalDynastyDrop），不碰存档。
    this.playFinaleBloodDrop(() => this.renderEndingCard());
  }

  /**
   * 终局第一拍：清王朝血条清零（v3.39，甲方「这里应该清空血条」）。
   *
   * 复用 `showFactionDrop()` 的战报横条口径：底纹槽 + 填充条 + 数值 + 「血条清零」，
   * 但终点恒 0、时间拉长、归零瞬间给一次白闪 + 震屏，让「国运耗尽」看得见。
   * 演出对象全部挂在局部 container，结束即 destroy；存档一个字不动。
   */
  private playFinaleBloodDrop(next: () => void): void {
    const fallback = finalDynastyDrop(this.chapterActs, this.act.id);
    // v4.4：清帝退位那一场的结算已经把国运演到 0 了，终局这一拍就不能再从幕首刻度
    // 重新掉一次（同一段「清零」演两遍）。起点改读节点级预设：已经归零就只是把
    // 「清王朝 0 / 100 · 宣统帝退位」这块收卷牌立起来，白闪与震屏照旧。
    const nodeDefs = this.act.nodes.map((id) => this.bundle.nodes.find((n) => n.id === id) ?? { params: {} });
    const preset = dynastyPresetAt(this.chapterActs, this.act, nodeDefs, this.nodeIndex);
    const before = preset ?? fallback.before;
    const after = fallback.after;

    // v4.4：清帝退位那一场的结算（12 → 0）已经把「国运清零」演完了，结局卡开头
    // 自己还有一次金色白闪 + 震屏。这里若再立一块 0 / 100 的收卷牌，就是同一件事
    // 在四秒里说三遍（战报 → 收卷牌 → 结局卡），读起来像两段动画抢同一拍。
    // 兼容的做法：已经归零就直接交给结局卡，只留 320ms 让上一张史料卡淡干净。
    if (before <= 0 && after <= 0) {
      this.time.delayedCall(320, next);
      return;
    }

    const drop = this.add.container(0, 0).setDepth(DEPTH.overlay + 6).setScrollFactor(0);
    // 全不透明收卷底板：与结局卡同口径，别漏出下层关卡的红色按钮框。
    drop.add(this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 1));
    drop.add(
      this.add
        .text(VIEW_W / 2, 56, '末 代 国 运', {
          fontFamily: FONT_UI,
          fontSize: '16px',
          color: '#C2BCD1',
        })
        .setOrigin(0.5),
    );

    const barW = 280;
    const barX = VIEW_W / 2 - barW / 2;
    const barY = 124;
    drop.add(
      this.add
        .rectangle(barX, barY, barW, 14, PALETTE.ink, 1)
        .setOrigin(0, 0.5)
        .setStrokeStyle(1, PALETTE.greyPlum),
    );
    const fill = this.add
      .rectangle(barX + 1, barY, Math.max(1, (barW * before) / DYNASTY_MAX), 12, PALETTE.redBright)
      .setOrigin(0, 0.5);
    drop.add(fill);
    const number = this.add
      .text(barX + barW, barY + 20, `清王朝 ${before} / ${DYNASTY_MAX}`, {
        fontFamily: FONT_UI,
        fontSize: '11px',
        color: '#F0C419',
      })
      .setOrigin(1, 0.5);
    drop.add(number);
    const caption = this.add
      .text(VIEW_W / 2, barY + 48, '宣统三年 · 国运将尽', {
        fontFamily: FONT_UI,
        fontSize: '11px',
        color: '#948DAB',
      })
      .setOrigin(0.5);
    drop.add(caption);

    // 血条从残值掉到 0：慢一点，最后一段要看得见是怎么没的。
    const dropMs = 1700;
    this.tweens.add({
      targets: fill,
      width: (barW * after) / DYNASTY_MAX,
      duration: dropMs,
      ease: 'Quad.easeInOut',
      onUpdate: () => {
        const now = Math.round((fill.width / barW) * DYNASTY_MAX);
        number.setText(`清王朝 ${now} / ${DYNASTY_MAX}`);
      },
      onComplete: () => {
        fill.setFillStyle(PALETTE.greyPlum).setVisible(false);
        number.setText('清王朝 0 / 100').setColor('#E85C4A');
        caption.setText('1912 年 2 月 12 日 · 宣统帝退位').setColor('#F2EDE4');
        // 归零那一下：白闪 + 震屏，落点在血条上而不是切场景（不切 alive、不触发战败链）。
        this.cameras.main.flash(260, 242, 237, 228);
        this.cameras.main.shake(420, 0.012);
      },
    });

    this.time.delayedCall(dropMs + 1100, () => {
      drop.destroy();
      next();
    });
  }

  /**
   * 终局第二拍：震撼结局卡。标题先以大号淡入收回，正文逐行浮现，
   * 落款与按钮最后出现——不再是一整块静态文字。
   */
  private renderEndingCard(): void {
    const c = this.add.container(0, 0).setDepth(DEPTH.overlay + 6).setScrollFactor(0);
    // 全不透明：0.97 会漏出下层关卡 / 长廊的红色按钮框，在终局黑底上变成一枚
    // 孤零零的淡红空框（甲方反复报过「空框 / 孤字」）。这里要的是一块干净的收卷底板。
    c.add(this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 1));

    const title = this.add
      .text(VIEW_W / 2, 34, '清 王 朝 覆 灭', {
        fontFamily: FONT_UI,
        fontSize: '20px',
        color: '#F0C419',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setScale(1.7)
      .setAlpha(0);
    c.add(title);
    this.tweens.add({
      targets: title,
      scale: 1,
      alpha: 1,
      duration: 620,
      ease: 'Back.easeOut',
    });
    this.cameras.main.flash(180, 240, 196, 25);
    this.cameras.main.shake(360, 0.009);

    const date = this.add
      .text(VIEW_W / 2, 58, '国运归零 · 1912 年 2 月 12 日 · 宣统帝退位', {
        fontFamily: FONT_UI,
        fontSize: '11px',
        color: '#C2BCD1',
      })
      .setOrigin(0.5)
      .setAlpha(0);
    c.add(date);
    this.tweens.add({ targets: date, alpha: 1, duration: 400, delay: 500 });

    const lines = [
      '两千一百三十二年的君主专制，',
      '在这一纸诏书上结束。',
      '',
      '从虎门的硝烟，到天京的火；',
      '从江南的机器，到菜市口的血；',
      '再到武昌城头那一声枪响——',
      '七十二年，中国人一直在找出路。',
    ];
    lines.forEach((line, i) => {
      if (!line) return;
      const row = this.add
        .text(VIEW_W / 2, 76 + i * 18, line, {
          fontFamily: FONT_UI,
          fontSize: '12px',
          color: '#F2EDE4',
          align: 'center',
        })
        .setOrigin(0.5, 0)
        .setAlpha(0);
      c.add(row);
      this.tweens.add({ targets: row, alpha: 1, duration: 360, delay: 680 + i * 220 });
    });

    const footer = this.add
      .text(VIEW_W / 2, 222, '帝制终结了，可路还长。《觉醒年代》全篇终 · 1840—1912', {
        fontFamily: FONT_UI,
        fontSize: '10px',
        color: '#948DAB',
      })
      .setOrigin(0.5)
      .setAlpha(0);
    c.add(footer);
    this.tweens.add({ targets: footer, alpha: 1, duration: 400, delay: 2200 });

    const left = this.endingButton(c, VIEW_W / 2 - 58, VIEW_H - 20, 96, 20, '返回主菜单', () => {
      this.scene.start('Title');
    });
    const right = this.endingButton(c, VIEW_W / 2 + 58, VIEW_H - 20, 96, 20, '留在长廊', () => {
      this.scene.start('Hub', { chapterId: this.act.chapter_id });
    });
    for (const btn of [left, right]) {
      btn.setAlpha(0);
      this.tweens.add({ targets: btn, alpha: 1, duration: 360, delay: 2400 });
    }
  }

  private endingButton(
    parent: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    onClick: () => void,
  ): Phaser.GameObjects.Container {
    // 整枚按钮收进一个小容器：结局卡要逐枚淡入，tween 容器即可，
    // 不必分别记 rect 与 text 两个引用（漏一个就会出现「字先冒出来」）。
    const btn = this.add.container(x, y).setScrollFactor(0);
    const rect = this.add
      .rectangle(0, 0, w, h, PALETTE.redDark, 0.95)
      .setStrokeStyle(1, PALETTE.ink)
      .setInteractive({ useHandCursor: true });
    const text = this.add
      .text(0, 0, label, { fontFamily: FONT_UI, fontSize: '10px', color: '#F2EDE4' })
      .setOrigin(0.5);
    btn.add([rect, text]);
    parent.add(btn);
    rect.on('pointerdown', onClick);
    text.setInteractive({ useHandCursor: true }).on('pointerdown', onClick);
    return btn;
  }

  /* ==================== 主循环 ==================== */

  private onAdvanceInput(): void {
    if (this.dialogue?.isActive) {
      this.dialogue.advance();
      return;
    }
    if (this.mode === 'explore' && controls.interactPressed) {
      this.handleInteract();
    }
  }

  override update(time: number, delta: number): void {
    this.updateWorld(time, delta);
    // 镜头跟随（逻辑坐标，见 cameraScrollTarget 的注释）。放在 updateWorld 之后：
    // 它返回早（过场/经营/切换中）时这里自己会因 camFollow 为 null 而跳过。
    this.updateCameraFollow();
    // 「本帧按下」标志必须等本场景消费完再清。以前这一步在 UIScene.update 里做，
    // 而触摸事件是在两个场景的 update 之间送达的，于是单次点击会在被读到之前就被清掉
    // —— 表现就是「按住摇杆再按攻能打出伤害，单点攻毫无反应」。
    controls.endFrame();
  }

  /**
   * 突围：敌人从两侧不断合围，玩家冲到终点线即完成（不必清场）。
   *
   * 与「刷波次」的区别在**目标**：波次战是「杀光」，突围是「跑掉」。
   * 追兵永远杀不完，所以玩家要做的决定是「绕过去还是清掉挡路的」——
   * 这才是突围该有的压力。
   */
  private updateBreakout(delta: number): void {
    // 没开打之前不计时、不补兵：没有开场卡的节点会在 `setupCombat()` 之后先空跑 1.2 秒，
    // 早期版本这段时间里 `breakoutTrickleAt` 还是 0，追兵会抢在「限时突围！」之前刷出来。
    if (this.nodeBusy || !this.player?.alive || !this.combatStarted) return;
    this.breakoutLeftMs = Math.max(0, this.breakoutLeftMs - delta);
    const left = Math.ceil(this.breakoutLeftMs / 1000);
    // 目标条只在变秒时重写：每帧 emit 一次就是每帧改一次 DOM，75 秒下来几千次无谓写入。
    if (left !== this.breakoutShownSec) {
      this.breakoutShownSec = left;
      emitObjective(`冲到右侧出口　剩余 ${left} 秒`);
    }
    // 补兵：场上不超过 6 个，每 2.6 秒从两侧各补一个
    const alive = this.enemies.filter((e) => e.alive).length;
    if (alive < 6 && this.time.now >= this.breakoutTrickleAt) {
      this.breakoutTrickleAt = this.time.now + 2600;
      const ids = this.breakoutEnemyIds();
      const def = this.findEnemy(ids[this.breakoutSpawned % ids.length]);
      if (def) {
        this.spawnEnemy(def, 'right');
        const other = this.findEnemy(ids[(this.breakoutSpawned + 1) % ids.length]);
        if (other) this.spawnEnemy(other, 'left');
        this.breakoutSpawned += 1;
      }
    }
    if (this.player.x >= this.breakoutGoalX) {
      emitToast('突围成功！', 1800);
      this.clearEnemies();
      this.completeNode();
      return;
    }
    if (this.breakoutLeftMs <= 0) {
      this.nodeBusy = true;
      emitToast('追兵合围，没能冲出去', 2000);
      this.time.delayedCall(900, () => this.showStoryFail());
    }
  }

  /**
   * 突围关的追兵种类：优先读 `params.breakout_enemy`（可写数组，两侧轮换），
   * 没写就取该节点波次里出现过的敌人（保留老数据的行为），再没有就用绿营兵。
   */
  private breakoutEnemyIds(): string[] {
    const raw = this.node?.params.breakout_enemy;
    if (typeof raw === 'string') return [raw];
    if (Array.isArray(raw) && raw.length > 0) return raw.map(String);
    const waves = (this.node?.params.waves ?? []) as { spawns: { enemy: string }[] }[];
    const fromWaves = waves.flatMap((w) => w.spawns?.map((sp) => sp.enemy) ?? []);
    const uniq = [...new Set(fromWaves)];
    return uniq.length > 0 ? uniq : ['en_qing_green'];
  }

  /**
   * 斩首：Boss 开场就在，援军按节奏补。
   *
   * 援军不设上限地刷会变成「清小兵比赛」，所以这里卡一个上限：
   * 场上非 Boss 敌人少于 4 个才补，而且间隔 9 秒 —— 干扰一直在，但不是主菜。
   */
  private updateAssassinate(delta: number): void {
    void delta;
    if (this.nodeBusy || !this.bossSpawned || !this.combatStarted) return;
    const bossAlive = this.enemies.some((e) => e.alive && e.def.tier === 'boss');
    if (!bossAlive) return;
    const mobs = this.enemies.filter((e) => e.alive && e.def.tier !== 'boss').length;
    if (mobs >= 4 || this.time.now < this.reinforceAt) return;
    this.reinforceAt = this.time.now + 9000;
    const raw = this.node?.params.reinforce_enemy;
    const ids = typeof raw === 'string' ? [raw] : this.breakoutEnemyIds();
    const def = this.findEnemy(ids[0]);
    if (!def) return;
    this.spawnEnemy(def, 'right');
    this.spawnEnemy(def, 'left');
    emitToast('援军赶到', 1200);
  }

  /**
   * 第一次真正拿到操作权时，教一次摇杆与按键（v4.5）。
   *
   * 为什么不在 `startNodeInner` 里发：那里对白/情境卡还没读完，说明会被对话框压住；
   * 放在 `updateWorld` 里、对白与卡片都关掉之后再发，玩家看到说明的同一刻就能动手。
   * 探索与战斗各一条：探索教「查」和金色标记，战斗教「攻/闪/炮」和红圈。
   * 与其它系统说明共用 `core/notice.ts` 的一次性判据，重打不念第二遍。
   */
  private maybeShowControlsNotice(): void {
    if (this.mode !== 'explore' && this.mode !== 'combat' && this.mode !== 'escort') return;
    if (!this.player || !this.player.alive) return;
    const combat = this.mode !== 'explore';
    const key = combat ? NOTICE_COMBAT : NOTICE_CONTROLS;
    if (noticeSeen(this.save, key)) return;
    const shown = combat
      ? showNotice(
          '操作 · 战斗',
          ['左侧摇杆移动，右下「攻」出手、「闪」翻滚。', '「炮」有冷却；地上红圈亮起就往外走。'],
          7000,
        )
      : showNotice(
          '操作 · 探索',
          ['左侧摇杆移动，右下「查」搬箱、和人说话。', '箱子头顶有金色标记；搬完 8 箱才算过。'],
          7000,
        );
    // DOM 还没挂好时 showNotice 返回 false：这次不算「看过」，下一帧继续试。
    if (!shown) return;
    if (!markNoticeSeen(this.save, key)) return;
    schedulePersist();
  }

  private updateWorld(_time: number, delta: number): void {
    // 换武器面板放在最前面：即便切节点把 player / map 清掉了，也要先把面板收干净。
    // 每帧复检门禁，节点完成、副本结算、战败、切节点、阵亡都会让它失效 → 自动收起。
    // 放在这里而不是只靠各出口显式调用，是为了不漏掉任何一条新增的结束路径。
    if (this.weaponBagOpen) {
      if (!canOpenWeaponBag({ ...this.weaponBagGate(), bagOpen: false }).ok) {
        this.closeWeaponBag('auto');
        return;
      }
      setControlsVisible(false);
      return;
    }
    // 战败面板：冻结世界，也别让下面每帧的 setControlsVisible 把摇杆又放回来
    if (this.storyFailOpen) return;
    // 节点切换期间（startNode 内有 await）不做任何世界逻辑
    if (this.transitioning) return;

    // 打击顿帧：命中精英/Boss 时把世界冻住一拍再放开。相机震动与 tween 各自有
    // 独立的管理器，不受这里的 return 影响——所以读起来是「画面定住、屏幕还在震」。
    if (this.hitStopMs > 0) {
      this.hitStopMs = Math.max(0, this.hitStopMs - delta);
      return;
    }

    // 打字机必须先于「有没有世界」的判定：太平天国收尾之后接的是洋务运动的
    // 无地图过场（nd_1861_zongli_dialog，map_ref=null），此时 player/map 都是 null。
    // 旧版在下面这句之前就 return，对白框能弹出、名字和立绘也在，但正文永远是空的，
    // 玩家每点一次才靠 advance() 硬填一行——截图里「倭仁」下面整块黑就是这个。
    this.dialogue?.update(delta);

    if (!this.player || !this.map) {
      // 没有世界的过场/抉择节点：不跑任何世界逻辑，但对白仍要能点得动、能读完结算。
      setControlsVisible(false);
      if (this.dialogue?.isActive && (controls.interactPressed || controls.attackPressed)) {
        this.dialogue.advance();
      }
      return;
    }

    // 水边提示（v3.22）：玩家正顶着水面推时给一次「过不去」，8 秒冷却。
    // 判定来自 Player.moveWithCollision（只有那里知道往哪推），这里只负责节流与文案：
    // 不做节流的话贴着河岸走会每秒弹十几次，比没有提示更烦。
    if (this.player.waterBump && !this.dialogue?.isActive && this.time.now >= this.waterHintAt) {
      this.waterHintAt = this.time.now + 8000;
      emitToast('水太深，过不去', 1200);
    }

    // 受伤音统一在这里判：4 条 takeDamage 路径（近战 / 投射物 / 炮火 / 环境）不必各插一行，
    // 也不会因为某条新路径忘了加而变成「这次怎么没声音」。
    if (this.lastHp > 0 && this.player.hp < this.lastHp) audio.hurt();
    this.lastHp = this.player.hp;
    this.updateFloatPos(false);

    // 对话与全屏卡片进行时藏起摇杆与按键：它们会压在对话框/史料卡的文字上
    setControlsVisible(
      !this.dialogue?.isActive &&
        !this.pendingCardTap &&
        (this.mode === 'explore' || this.mode === 'combat' || this.mode === 'escort'),
    );

    if (this.dialogue?.isActive) {
      if (controls.interactPressed || controls.attackPressed) this.dialogue.advance();
      return;
    }

    // 开场情境卡 / 波次强化选卡开着时冻结世界：敌人不许在卡片后面动手。
    // `upgradeOpen` 已经包含在 `introOpen` 里，这里显式并上是为了让「强化卡也冻结」
    // 在代码里一眼可见——两个标志分别表示「卡片开着」和「卡片是强化卡」。
    if (this.introOpen || this.upgradeOpen) return;

    // 对白、开场卡都关掉、玩家真正能动的一帧，才发一次操作说明（v4.5）。
    this.maybeShowControlsNotice();

    // 经营模式是纯界面，不需要世界逻辑
    if (this.mode === 'management') {
      this.player.update(delta, 0, 0, this.map);
      this.hudTimer += delta;
      if (this.hudTimer > 250) {
        this.hudTimer = 0;
        this.pushHud();
      }
      return;
    }

    // 移动
    this.player.update(delta, controls.moveX, controls.moveY, this.map);
    // 每帧兜底：军舰刚压出来的海面可能正好盖在脚下（喷漆和玩家位置是同帧竞争的），
    // 这里把人挪回最近的可站点，避免「站水里动不了」。
    if (this.seaTiles.size > 0) this.ejectPlayerFromSea();
    // 敌人也会被击退/被船推着掉进海里：落到水里就打不到了（甲方报的 bug）。
    // 这里把越界、落海、泡在水里的敌人都拉回最近的岸地，等于让他们「爬上岸继续打」。
    this.rescueStrayEnemies();

    // 攻击 / 闪避
    if (controls.attackPressed || controls.attackHeld) {
      this.onAdvanceInput();
      if (!this.dialogue?.isActive) this.playerAttack();
    }
    // 「技」键按用户要求去掉了（多一个常驻技能键只会让人以为坏了）；
    // 想保留重击就写在这一段里，别再往 InputSystem 加按钮。
    if (controls.dodgePressed) {
      const f = this.player.facingVector();
      const mv = Math.hypot(controls.moveX, controls.moveY) > 0.1;
      this.player.tryDodge(
        mv ? controls.moveX : f.x,
        mv ? controls.moveY : f.y,
        this.cfg.dodge.distance_px,
        this.cfg.dodge.cooldown_ms,
        this.cfg.dodge.invincible_ms,
        this.map,
      );
    }

    // 「炮」= 虎门重炮（老师要求的核心技能）：长冷却 + 洋务升级前小概率炸膛，伤害分档见 core/cannon.ts
    // 只有战斗幕才有这门炮（甲方要求），别的场景键盘 P 也不该凭空开炮
    if (this.cannonCd > 0) this.cannonCd = Math.max(0, this.cannonCd - delta);
    if (controls.cannonPressed && this.mode === 'combat' && !this.dialogue?.isActive) {
      this.onAdvanceInput();
      this.fireCannon();
    }

    // 交互提示
    const prevNear = this.nearObject;
    this.nearObject = this.findNearObject();
    if (prevNear !== this.nearObject) this.refreshObjectLabels();
    bus.emit(EV.INTERACT_AVAILABLE, this.nearObject !== null && !this.dialogue?.isActive);
    if (controls.interactPressed && this.mode === 'explore') {
      if (this.dialogue?.isActive) this.dialogue.advance();
      else this.handleInteract();
    }

    // 敌人
    for (const e of [...this.enemies]) {
      // 护送模式：敌人打最近的目标（玩家或护送的战士）
      type EnemyTarget = {
        x: number;
        y: number;
        alive: boolean;
        isInvincible: boolean;
        ally?: Ally;
        point?: boolean;
      };
      let target: EnemyTarget =
        this.mode === 'escort'
          ? this.escortNearestTarget(e.x, e.y)
          : {
              x: this.player.x,
              y: this.player.y,
              alive: this.player.alive,
              isInvincible: this.player.isInvincible,
              ally: undefined as Ally | undefined,
              point: false,
            };
      // 守点模式：敌人打「更近的那个」—— 你站得远，它们就绕过你去拆阵地。
      // Boss 不参与（它的招式循环只认玩家），否则军舰会对着炮台开炮。
      if (this.defendPoint && this.defendPoint.hp > 0 && e.def.tier !== 'boss') {
        const dPlayer = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
        const dPoint = Phaser.Math.Distance.Between(e.x, e.y, this.defendPoint.x, this.defendPoint.y);
        if (dPoint < dPlayer) {
          target = {
            x: this.defendPoint.x,
            y: this.defendPoint.y,
            alive: true,
            isInvincible: false,
            ally: undefined,
            point: true,
          };
        }
      }
      e.update(
        delta,
        { x: target.x, y: target.y, alive: target.alive, isInvincible: target.isInvincible },
        this.map,
        this.cfg,
        {
          onPlayerHit: (damage, from) => {
            if (target.ally) {
              this.damageAlly(target.ally, damage);
              return;
            }
            if (target.point) {
              this.damageDefendPoint(damage);
              return;
            }
            const d = this.player.takeDamage(incoming(damage));
            if (d <= 0) return;
            // 打人者的档位决定「这一下有多重」：杂鱼砍你几乎不震，精英/军舰砸下来
            // 整屏晃、还把你推出去一段。玩家不用看血条，身体先感觉到差距。
            const foe = presenceOf(from.def.tier);
            this.playHitShake(
              from.def.tier,
              foe.shakeMs > 0 ? foe.shakeMs : 70,
              foe.shakeAmp > 0 ? foe.shakeAmp : 0.003,
            );
            if (foe.shove > 0) {
              const ddx = this.player.x - from.x;
              const ddy = this.player.y - from.y;
              const dlen = Math.hypot(ddx, ddy) || 1;
              // 复用敌人那套脚盒判据：落点不可站会自动缩到边界，绝不把人推进海里
              this.player.rig.knockback(
                (ddx / dlen) * foe.shove,
                (ddy / dlen) * foe.shove,
                (tx, ty) => this.enemyFootUnsafe(tx, ty),
              );
              spawnHitSpark(
                this,
                this.player.x,
                this.player.y - 8,
                PALETTE.redSoft,
                foe.sparkN,
                foe.sparkScale * 0.8,
                foe.sparkMs,
              );
            }
          },
          onRangedAttack: (from, tx, ty) => this.spawnEnemyProjectile(from, tx, ty, target.point),
          // 敌人近战也要有刀光（甲方：「敌人没有攻击动作，没有刀光显示范围」）
          // 出手声按档位分：杂鱼尖促、精英更沉、军舰带风压——听声就知道谁在砍你。
          // 扇形的半径与角度直接取这一击的判定框，刀光画多大就真能打到多大。
          onMeleeSwing: (from, ang, reach, arcDeg) => {
            audio.swing(presenceOf(from.def.tier).weight);
            // 还手那一下用更亮的红：玩家能看出「这一刀是被我打急了反手砍的」
            this.slashAt(
              from.x,
              from.y - 10,
              ang,
              reach,
              from.isCountering ? PALETTE.redBright : PALETTE.redDark,
              arcDeg,
            );
          },
          onDeath: (en) => this.onEnemyDeath(en),
          onTelegraph: (en, r) => this.telegraphRing(en, r),
          // 军舰的「舷炮齐射」改成有落点预警的重炮（甲方 m12276）：
          // 直接飞过来的弹幕躲不掉，红圈预警才叫「提示落点让角色可以躲开」。
          // 其他 Boss 没有船体，仍用原来的扇形弹幕。
          onVolley: (en, count, spread, mult) =>
            en === this.bossShip
              ? this.bossSalvo(en, Math.min(3, count), spread)
              : this.bossVolley(en, count, spread, mult),
          onLine: (en, count, mult) => this.bossLine(en, count, mult),
          onRing: (en, count, mult) => this.bossRing(en, count, mult),
          onRain: (en, count, spread, mult) => this.bossRain(en, count, spread, mult),
          onSalvo: (en, count, spread, mult) => this.bossSalvo(en, Math.min(3, count), spread, mult),
          onSummon: (en, id, count) => this.bossSummon(en, id, count),
          onCharge: (en, dx, dy) => this.bossCharge(en, dx, dy),
          onEnrage: (en) => this.bossEnrage(en),
          onSnipeAim: (en, tx, ty, ms) => this.snipeAimLine(en, tx, ty, ms),
          onSnipe: (en, tx, ty, mult) => this.bossSnipe(en, tx, ty, mult),
          onExplode: (en, radius, damage) => this.enemyExplode(en, radius, damage),
          onShieldBreak: (en) => this.enemyShieldBreak(en),
          onMove: (en, move) => {
            // 招式名播报：让玩家知道「它刚才那一下叫什么」，下一次好认
            emitToast(`${en.def.name} · ${move.label}`, 1100);
          },
        },
        rng,
      );
    }

    this.updateProjectiles(delta);
    this.collectNearbyItems();

    // 旗手光环按**位置**重算。早期版本只在「本波出齐」和「有人倒下」时刷一次，
    // 结果是：走出光环范围的兵一直带着加成，走进范围的兵永远吃不到 —— 「先杀旗手」
    // 这个回报就不成立了。300ms 一次足够（n 只兵 O(n²)，最多十几只）。
    if (this.mode === 'combat') {
      this.auraTimer += delta;
      if (this.auraTimer >= 300) {
        this.auraTimer = 0;
        this.applyAuras();
      }
    }

    // 突围与斩首不走「清波 → 下一波」的循环，各自有自己的节奏
    if (this.mode === 'combat' && this.template === 'breakout') this.updateBreakout(delta);
    if (this.mode === 'combat' && this.template === 'assassinate') this.updateAssassinate(delta);

    // 战斗波次推进
    if (this.mode === 'combat' && !this.bossSpawned && this.template !== 'breakout' && this.template !== 'assassinate') {
      const alive = this.enemies.filter((e) => e.alive).length;
      if (!this.wavePending && alive === 0) {
        const waves = this.waveList();
        const next = this.waveIndex + 1;
        if (next < waves.length) {
          this.waveIndex = next;
          this.wavePending = true;
          // 每清一波喘口气：甲方反馈「撑不到军舰就没体验」，
          // 给一个可见的正反馈（回 18 血）比单纯砍敌人数更好懂。
          this.healPlayer(18);
          emitObjective(`第 ${next + 1} / ${waves.length} 波`);
          // 设计书 3.3.1：击退第一批登陆英兵后掉落一把白色的弓（仅剧情关卡，副本不给）
          if (next === 1 && !this.dungeon) this.dropBow();
          // 甲方要求「每波次强化系统」：清完一波先弹三选一（世界冻结），选完/跳过再放下一波。
          // v1.7 起弓与全部近战武器共用规则、各自独立累积，按**当前手持实例**判断：
          // 该实例已满级、或武器不参与强化（其它远程）时直接进原节奏，避免多一层延迟。
          // 满级每波实时算，换一把没满级的武器后下一波照样能弹卡。
          const cls = this.currentUpgradeClass();
          const canUpgrade =
      cls !== 'other' && !upgradesExhausted(this.currentUpgrades(), cls, this.upgradeTuning());
          const openUpgrade = !this.dungeon && next > 0 && this.pendingUpgrade && canUpgrade;
          if (openUpgrade) {
            this.showUpgradeCard(() => this.time.delayedCall(1200, () => this.spawnWave(next)));
          } else {
            this.time.delayedCall(1200, () => this.spawnWave(next));
          }
        } else {
          this.spawnBoss();
        }
      }
    }

    // Boss 阶段：全部敌人（含 Boss）清空即完成本节点。
    // 早期版本只在 !bossSpawned 时判定，导致 Boss 被打死后节点永远不结束（真 bug）。
    if (this.mode === 'combat' && this.bossSpawned && !this.nodeBusy) {
      const alive = this.enemies.filter((e) => e.alive).length;
      if (alive === 0) {
        this.clearDeadEnemies();
        this.onBossPhaseCleared();
      }
    }

    // 护送模式：战士跟随、按推进度放拦截、抵达终点即完成
    if (this.mode === 'escort') {
      this.updateAllies(delta);
      this.updateEscortProgress();
      // 门禁把「切换中 / 节点已换 / 战士已清空」挡在外面：旧版只判 x 与 nodeBusy，
      // 切到天京经营的 async 窗口里会二次结算，把经营幕整幕跳过（见 core/escort.ts）。
      if (
        canCompleteEscort({
          mode: this.mode,
          nodeMode: this.node?.params.mode as string | undefined,
          transitioning: this.transitioning,
          nodeBusy: this.nodeBusy,
          goalX: this.escortGoalX,
          playerX: this.player.x,
          allyCount: this.allies.length,
        })
      ) {
        const total = this.escortTotal || this.allies.length;
        const alive = this.allies.filter((a) => a.alive).length;
        emitToast(`突围成功：护送出 ${alive}/${total} 名战士`, 2400);
        emitObjective(`突围成功　${alive}/${total}`);
        this.completeNode();
      }
    }

    // 军舰不再往前压（甲方 m12276：「军舰前进不了就不搞前进了，一直停在岸边攻击」）。
    // 原来这里每 6.5 秒让它往左挪 76px 并把碾过的地变成海，压到最左就剧情杀；
    // 现在它原地不动，攻击全交给舰炮（`bossSalvo` 的落点预警）。
    void this.shipTimer;

    // 玩家死亡
    if (!this.player.alive && !this.nodeBusy) {
      this.nodeBusy = true;
      const defeatContinues = !this.dungeon && this.node?.params.defeat_continues === true;
      if (this.dungeon) {
        // 副本失败不扣东西，弹面板让玩家自己选重来还是回去
        this.time.delayedCall(700, () => this.showDungeonFail());
      } else if (defeatContinues) {
        // 演示版的「战败也继续」：虎门炮台这一战史实上就是输的，
        // 打光血之后走震撼弹窗 + 后续条约剧情，而不是把玩家弹回重打（老师的要求）。
        this.time.delayedCall(600, () => this.playDefeatSequence());
      } else {
        // 剧情关卡战败：弹面板让玩家自己点「再试一次」。
        // 原来是 900ms 后直接 startNode 自动重开，玩家既看不到失败提示，
        // 也来不及反应，只看到一个白影在原地站了起来。
        this.time.delayedCall(600, () => this.showStoryFail());
      }
    }

    // HUD 节流刷新
    this.hudTimer += delta;
    if (this.hudTimer > 120) {
      this.hudTimer = 0;
      this.pushHud();
    }
  }

  /** 玩家头顶飘字：回血、老游戏「进化：X」共用同一套淡出，仅颜色/字号不同 */
  private floatPlayerText(text: string, color: string, fontSize = '10px'): void {
    if (!this.player) return;
    const txt = this.add
      .text(this.player.x, this.player.y - 26, text, {
        fontFamily: FONT_UI,
        fontSize,
        color,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.fx);
    this.tweens.add({
      targets: txt,
      y: txt.y - 14,
      alpha: 0,
      duration: 900,
      ease: 'Quad.easeOut',
      onComplete: () => txt.destroy(),
    });
  }

  /** 回血并飘 +N：波次喘息与 v1.8「嗜血战意」命中回血都走这里 */
  private healPlayer(amount: number): void {
    if (!this.player || !this.player.alive) return;
    const before = this.player.hp;
    const max = this.player.maxHp;
    if (before >= max) return;
    this.player.hp = Math.min(max, before + amount);
    const gain = this.player.hp - before;
    if (gain > 0) this.floatPlayerText(`+${gain}`, '#8FD08A');
  }

  /** 老游戏选完进化卡后玩家头顶的「进化：刃锋延展」 */
  private spawnEvolveText(name: string): void {
    this.floatPlayerText(`进化：${name.replace(/\s/g, '')}`, '#8FD8F0', '11px');
  }

  private dropBow(): void {
    const base = dataLoader.findItemBase('eq_wp_bow_white_01');
    if (!base) return;
    const item = makeItemInstance(base, this.cfg, rng);
    const x = this.player.x + 40;
    const y = this.player.y;
    // 剧情里掉的那把猎弓也走同一套标记（武器竖条 + 白色），不再是一个孤零零的方块
    const v = this.makeDropVisual(x, y, item);
    this.floorItems.push({ obj: v.obj, item, ...(v.glow ? { glow: v.glow } : {}) });
    // v1.8：以前这里挂了个 200ms 轮询，玩家走到 22px 内就 `setWeapon(wp_bow)` 静默换掉手上的刀，
    // 还把 wp_bow 写进存档，导致下一局一进关就是弓。现在只解锁 + 提示，捡起来走标准的
    // `collectNearbyItems` 进背包；要不要用弓，由玩家在背包里主动切换。
    unlockWeapon(this.save, 'wp_bow');
    emitToast('敌兵丢下一把猎弓（捡起后可在背包切换）', 1800);
    persist();
  }

  private pushHud(): void {
    if (!this.player) return;
    const w = this.player.weapon as WeaponDef;
    const nodeDefs = this.act?.nodes.map((id) => this.bundle.nodes.find((n) => n.id === id) ?? { params: {} }) ?? [];
    // 预设血条：只读幕 / 节点配置与成就，不读也不写 progress.dynasty / taiping。
    // 同一幕第一次进和第 N 次重进拿到同一个数；副本没有 ActDef，用长廊那档刻度。
    //
    // v4.4：两条血条都取「这一场开打之前」的预设（`nodeIndex - 1`），结算演出里才掉。
    // 以前取的是「这一场打完之后」的值，于是血条在开战前就已经掉完了，
    // 结算动画再演一遍只是把同一个数字再画一次，玩家看不出这一仗赔了多少。
    const settledIndex = this.nodeIndex - 1;
    const dynasty = this.act
      ? dynastyPresetAt(this.chapterActs, this.act, nodeDefs, settledIndex) ??
        dynastyAtActStart(this.chapterActs, this.act.id)
      : dynastyAfterCleared(this.chapterActs, this.save.achievements);
    const taiping = taipingPresetAt(this.act, nodeDefs, settledIndex);
    emitHud({
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      level: this.save.player.level,
      exp: this.save.player.exp,
      expNext: expToNext(this.save.player.level, this.cfg),
      weaponName: w?.name ?? '—',
      knowledgeCount: this.save.knowledge.length,
      cannonLeftMs: Math.max(0, this.cannonCd),
      dynasty,
      defeated: this.defeated,
      // 太平军血条只在用到它的幕里推给 HUD（其它幕不传 = 那一行整块不出现）
      ...(taiping !== undefined ? { taiping } : {}),
    });
  }

}

/* ==================== 小工具 ==================== */

const DIST_MELEE = 'melee' as const;

function qualityLabel(q: Quality): string {
  return qualityStyleOf(q).label;
}