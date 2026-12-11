/**
 * UIScene —— HUD 与触屏输入，常驻于 LevelScene 之上。
 * 布局遵循设计书 6.1.1：底部状态条 14px 承载 HP/经验/武器/目标。
 */

import Phaser from 'phaser';
import { DEPTH, HUD_H, PALETTE, VIEW_H, VIEW_W } from '../core/constants';
import { InputSystem } from '../systems/InputSystem';
import { EV, bus, emitOpenWeaponBag, getCannonVisible, getControlsVisible, getHudVisible, getSceneLabel, getWeaponBagVisible, setControlsVisible, type BarkPayload, type HudPayload, type SceneLabelPayload, type ToastPayload } from '../core/EventBus';
import { DYNASTY_MAX } from '../core/cannon';
import { TAIPING_MAX, TAIPING_NAME } from '../core/taiping';
import { FONT_UI } from '../gfx/TextStyle';
import { audio } from '../systems/AudioKit';
import { bgm } from '../systems/Bgm';
import { flushPersist, getSave, persist } from './BootScene';
import { hideDialogue, hideFloat, hideOverlay, hidePauseScreen, scaleHudButtons, setHudDynasty, setHudLevel, setHudObjective, setHudScene, setHudTaiping, setHudVisible, setHudWeapon, showBark, showDialogue, showOverlay, showPauseScreen, showToast } from '../systems/DomUi';

const BAR_X = 6;
const BAR_W = 84;
const HUD_Y = VIEW_H - HUD_H;
/** HP 条分三段（设计书状态条：三段式） */
const HP_SEGMENTS = 3;
/** 清王朝血条宽度 */
const DYN_W = 96;

export class UIScene extends Phaser.Scene {
  private inputSystem!: InputSystem;
  private hpBars: Phaser.GameObjects.Rectangle[] = [];
  private hpBack!: Phaser.GameObjects.Rectangle;
  private expBar!: Phaser.GameObjects.Rectangle;
  private levelText!: Phaser.GameObjects.Text;
  private weaponText!: Phaser.GameObjects.Text;
  private objectiveText!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;
  private toastTimer = 0;
  private interactAvailable = false;
  private inputEnabled = true;
  /* 清王朝血条（老师要求的第一段历史总线） */
  private dynastyFill!: Phaser.GameObjects.Rectangle;
  private dynastyText!: Phaser.GameObjects.Text;
  private defeatTag!: Phaser.GameObjects.Text;
  /** 左上角「当前战役 · 这一场的名字　年份」 */
  private scenePlate!: Phaser.GameObjects.Rectangle;
  private sceneText!: Phaser.GameObjects.Text;
  private yearText!: Phaser.GameObjects.Text;
  private detailText!: Phaser.GameObjects.Text;
  /** 最近一次的清王朝血量，只在变化时重排文本 */
  private dynastyShown = -1;
  /** 最近一次的清王朝剩余比例，交给 DOM 血条画宽度 */
  private dynastyRatio = 1;
  /** 整块 HUD 是否可见（开场情境卡期间藏起来） */
  private hudShown = true;
  /** 本次关卡是否已经输过（决定「战败」标记显不显示，见 applyHud / setHudShown） */
  private defeatedNow = false;
  /** 只有底板、没有内容引用的部件，也要能被整块收起来 */
  private hudStrip!: Phaser.GameObjects.Rectangle;
  private expBack!: Phaser.GameObjects.Rectangle;
  private dynBack!: Phaser.GameObjects.Rectangle;
  /** 右上角「暂停」：甲方要求能随时停下来并回主菜单 */
  private pauseBtn!: Phaser.GameObjects.Rectangle;
  /** 右上角「背包」：战斗中打开换武器面板（LevelScene 负责门禁与冻结） */
  private bagBtn!: Phaser.GameObjects.Rectangle;
  // canvas 版的「暂停」文字已删除：文字统一走 DOM（#dom-pause-btn）。留着那份隐藏 Text
  // 会被 setHudShown(true) 重新点亮，和 DOM 的「暂停」叠成「暂停暂停」。
  private pauseOpen = false;
  private pauseLayer: Phaser.GameObjects.GameObject[] = [];
  /** 暂停时挂到 window 捕获阶段的键盘闸门：保证没有按键穿透到下面的场景 */
  private pauseKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private pauseFocusIndex = 0;
  /** 暂停前对白框是否露出；恢复时只把它还回去，不在没有对白的场景凭空生成空框 */
  private dialogueHiddenByPause = false;
  /** 暂停前摇杆是不是露着的，恢复时按这个还原 */
  private controlsBeforePause = true;
  /** 战斗内换武器面板开着：两个顶部按钮一起收起，杜绝「暂停盖在背包上」 */
  private bagOpenNow = false;

  constructor() {
    super('UI');
  }

  create(): void {
    this.hudStrip = this.add.rectangle(VIEW_W / 2, HUD_Y + HUD_H / 2, VIEW_W, HUD_H, PALETTE.ink, 0.9).setDepth(DEPTH.hud);

    // HP 三段
    this.hpBack = this.add
      .rectangle(BAR_X, HUD_Y + 5, BAR_W, 5, PALETTE.plumDark)
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud + 1);
    const segW = (BAR_W - (HP_SEGMENTS - 1)) / HP_SEGMENTS;
    for (let i = 0; i < HP_SEGMENTS; i++) {
      this.hpBars.push(
        this.add
          .rectangle(BAR_X + i * (segW + 1), HUD_Y + 5, segW, 5, PALETTE.red)
          .setOrigin(0, 0.5)
          .setDepth(DEPTH.hud + 2),
      );
    }
    this.expBack = this.add
      .rectangle(BAR_X, HUD_Y + 11, BAR_W, 3, PALETTE.plumDark)
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud + 1);
    this.expBar = this.add
      .rectangle(BAR_X, HUD_Y + 11, 0, 3, PALETTE.star)
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud + 2);

    this.levelText = this.add
      .text(BAR_X + BAR_W + 4, HUD_Y + 5, 'Lv1', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#C2BCD1',
      })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud + 2);

    this.weaponText = this.add
      .text(VIEW_W - 6, HUD_Y + 5, '腰刀', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#F2EDE4',
      })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH.hud + 2);

    // 目标（这一场要干什么）：甲方要求放在左上角「事件」下面，而不是屏幕正中下方。
    // 贴着战役条底部排；战役条高度随第三行变化，所以在 onSceneLabel 里重新定位。
    this.objectiveText = this.add
      .text(6, 38, '', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#F0C419',
        backgroundColor: '#0D0B14',
        padding: { x: 4, y: 2 },
      })
      .setOrigin(0, 0)
      .setDepth(DEPTH.hud + 2);

    // 清王朝血条：挂在左上角，跨场景常驻。老师要的「中间有个代表清王朝的血条」
    this.dynastyText = this.add
      .text(6, 4, '清王朝', {
        fontFamily: FONT_UI,
        fontSize: '8px',
        color: '#F0C419',
      })
      .setOrigin(0, 0)
      .setDepth(DEPTH.hud + 2);
    // 底槽（固定宽度做视觉底）
    this.dynBack = this.add
      .rectangle(6, 16, DYN_W, 5, PALETTE.plumDark, 0.95)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1, PALETTE.ink)
      .setDepth(DEPTH.hud + 1);
    this.dynastyFill = this.add
      .rectangle(6, 16, DYN_W, 3, PALETTE.redBright)
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud + 2);
    this.defeatTag = this.add
      .text(6 + DYN_W + 6, 16, '战败', {
        fontFamily: FONT_UI,
        fontSize: '8px',
        color: '#E85C4A',
      })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud + 2)
      .setVisible(false);

    // 左上角战役条：老师评审时要一眼看出「现在打的是哪一场、哪一年」。
    // 底板跟着文字宽度走（见 onSceneLabel），所以 origin 放在左上角。
    this.scenePlate = this.add
      .rectangle(2, 1, 150, 33, PALETTE.ink, 0.55)
      .setOrigin(0, 0)
      .setDepth(DEPTH.hud + 0.5)
      .setVisible(false);
    this.sceneText = this.add
      .text(6, 21, '', {
        fontFamily: FONT_UI,
        fontSize: '8px',
        color: '#F2EDE4',
      })
      .setOrigin(0, 0)
      .setDepth(DEPTH.hud + 2)
      .setVisible(false);
    this.yearText = this.add
      .text(6, 21, '', {
        fontFamily: FONT_UI,
        fontSize: '8px',
        color: '#F0C419',
      })
      .setOrigin(0, 0)
      .setDepth(DEPTH.hud + 2)
      .setVisible(false);

    // 第三行「地点 · 对方兵力」：甲方要求背景上要写清时间、地点、对方出兵数量。
    // 战斗开场卡里写全，这里留一行常驻小字，玩家随时能对照。
    this.detailText = this.add
      .text(6, 31, '', {
        fontFamily: FONT_UI,
        fontSize: '8px',
        color: '#C2BCD1',
      })
      .setOrigin(0, 0)
      .setDepth(DEPTH.hud + 2)
      .setVisible(false);

    // 屏幕中央提示
    this.toastText = this.add
      .text(VIEW_W / 2, 96, '', {
        fontFamily: FONT_UI,
        fontSize: '12px',
        color: '#F2EDE4',
        backgroundColor: '#0D0B14',
        padding: { x: 6, y: 3 },
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay)
      .setAlpha(0);

    // 右上角「暂停」：随时能停、能回主菜单。放在最上层，卡片/对白期间也能点到。
    this.pauseBtn = this.add
      .rectangle(VIEW_W - 6, 8, 40, 16, PALETTE.ink, 0.72)
      .setOrigin(1, 0.5)
      .setStrokeStyle(1, PALETTE.greyPlum)
      .setDepth(DEPTH.overlay - 1)
      .setInteractive({ useHandCursor: true });
    this.pauseBtn.on('pointerdown', () => this.openPause());

    // 「背包」贴在暂停左边，同样一块 canvas 命中区 + 一行 DOM 文字。
    // 只在战斗关卡真正能换（门禁在 LevelScene），非战斗时点击会收到一条 toast。
    this.bagBtn = this.add
      .rectangle(VIEW_W - 52, 8, 40, 16, PALETTE.ink, 0.72)
      .setOrigin(1, 0.5)
      .setStrokeStyle(1, PALETTE.greyPlum)
      .setDepth(DEPTH.overlay - 1)
      .setInteractive({ useHandCursor: true });
    this.bagBtn.on('pointerdown', () => emitOpenWeaponBag());

    // 右上角两枚按钮的文字走 DOM，底板在 canvas 上；创建规则见 ensureTopButtonLabels()
    this.ensureTopButtonLabels();

    this.inputSystem = new InputSystem(this);
    // 中文文字全部搬到 DOM（DomUi）：canvas 上这些 Text 对象隐藏，只留血条/底槽等色块
    for (const t of [this.levelText, this.weaponText, this.objectiveText, this.dynastyText, this.defeatTag, this.sceneText, this.yearText, this.detailText]) {
      t.setVisible(false);
    }
    this.toastText.setAlpha(0);
    this.scenePlate.setVisible(false);
    // 清王朝血条的底色与填充也搬到 DOM（#dom-hud-dynbar）：canvas 这份按逻辑坐标画，
    // 2 倍后缓冲下红条会横切战役条第二行（实拍「第二幕 · 事变①」被切了一刀）。
    // 和 pauseText 一样永久藏掉，别让 setHudShown(true) 再点亮。
    this.dynBack.setVisible(false);
    this.dynastyFill.setVisible(false);
    // LevelScene 会在 launch('UI') 之后立刻进节点并发出 CONTROLS_VISIBLE，
    // 而 UIScene 的 create() 要下一帧才跑 —— 那一条事件会被丢掉。这里按模块级状态补一次。
    this.inputSystem.setShown(getControlsVisible());
    this.inputSystem.setCannonShown(getCannonVisible());
    // 同一类时序问题：进节点的那一条 SCENE_LABEL 比本场景 create() 更早
    const label = getSceneLabel();
    if (label) this.onSceneLabel(label);
    // 开场情境卡期间 HUD 整块收起，同样补一次（事件比 create() 早）
    this.setHudShown(getHudVisible());
    // LevelScene 重进关卡时 UIScene 可能没重建：换武器面板的显示状态同样要补读
    this.bagOpenNow = getWeaponBagVisible();
    this.syncTopButtons();

    bus.on(EV.HUD, this.onHud, this);
    bus.on(EV.TOAST, this.onToast, this);
    bus.on(EV.BARK, this.onBark, this);
    bus.on(EV.OBJECTIVE, this.onObjective, this);
    bus.on(EV.INPUT_ENABLE, this.onInputEnable, this);
    bus.on(EV.INTERACT_AVAILABLE, this.onInteractAvailable, this);
    bus.on(EV.CONTROLS_VISIBLE, this.onControlsVisible, this);
    bus.on(EV.SCENE_LABEL, this.onSceneLabel, this);
    bus.on(EV.HUD_VISIBLE, this.onHudVisible, this);
    bus.on(EV.CANNON_VISIBLE, this.onCannonVisible, this);
    bus.on(EV.WEAPON_BAG_VISIBLE, this.onWeaponBagVisible, this);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      bus.off(EV.HUD, this.onHud, this);
      bus.off(EV.TOAST, this.onToast, this);
      bus.off(EV.BARK, this.onBark, this);
      bus.off(EV.OBJECTIVE, this.onObjective, this);
      bus.off(EV.INPUT_ENABLE, this.onInputEnable, this);
      bus.off(EV.INTERACT_AVAILABLE, this.onInteractAvailable, this);
      bus.off(EV.CONTROLS_VISIBLE, this.onControlsVisible, this);
      bus.off(EV.SCENE_LABEL, this.onSceneLabel, this);
      bus.off(EV.HUD_VISIBLE, this.onHudVisible, this);
      bus.off(EV.CANNON_VISIBLE, this.onCannonVisible, this);
      bus.off(EV.WEAPON_BAG_VISIBLE, this.onWeaponBagVisible, this);
      // 谁往 #dom-ui 塞东西谁自己收：hideOverlay() 现在会保留常驻 HUD 文字，
      // 所以退出战斗（回主菜单 / 回长廊）时必须由本场景把这两行字摘掉，
      // 否则标题页会浮着没有底板的「暂停」「背包」。下次 create() 会重建。
      // 左上角那几行字同理：它们的 DOM 不会随场景销毁自动消失，
      // 长廊 / 标题页再走 showOverlay() 时就变成「上一关战役名压在长廊标题上」
      // （手机端实拍里的两层字）。停场景就整块收掉，下次 create() 会按需点亮。
      setHudVisible(false);
      document.getElementById('dom-hud-buttons')?.remove();
      document.getElementById('dom-pause-btn')?.remove();
      document.getElementById('dom-bag-btn')?.remove();
      this.unbindPauseInput();
      this.inputSystem.destroy();
    });
  }

  private onHud(p: HudPayload): void {
    const ratio = p.maxHp > 0 ? Phaser.Math.Clamp(p.hp / p.maxHp, 0, 1) : 0;
    const segW = (BAR_W - (HP_SEGMENTS - 1)) / HP_SEGMENTS;
    for (let i = 0; i < HP_SEGMENTS; i++) {
      const segStart = i / HP_SEGMENTS;
      const local = Phaser.Math.Clamp((ratio - segStart) * HP_SEGMENTS, 0, 1);
      this.hpBars[i].width = local * segW;
      this.hpBars[i].setFillStyle(ratio < 0.3 ? PALETTE.redBright : PALETTE.red);
    }
    this.hpBack.setVisible(this.hudShown);

    const expRatio = p.expNext > 0 ? Phaser.Math.Clamp(p.exp / p.expNext, 0, 1) : 0;
    this.expBar.width = expRatio * BAR_W;

    this.levelText.setText(`Lv${p.level}　知识 ${p.knowledgeCount}`);
    this.weaponText.setText(p.weaponName);
    setHudLevel(`Lv${p.level}  知识 ${p.knowledgeCount}`);
    setHudWeapon(p.weaponName);

    // 虎门重炮冷却：整秒数上按钮，冷却中压暗
    this.inputSystem.setCannonCooldown((p.cannonLeftMs ?? 0) / 1000);

    // 清王朝血条
    if (p.dynasty !== undefined) {
      const dyn = Phaser.Math.Clamp(p.dynasty, 0, DYNASTY_MAX);
      this.dynastyRatio = DYNASTY_MAX > 0 ? dyn / DYNASTY_MAX : 0;
      this.dynastyFill.width = Math.max(0, (DYN_W * dyn) / DYNASTY_MAX);
      this.dynastyFill.setFillStyle(dyn < 35 ? PALETTE.redDark : PALETTE.redBright);
      if (dyn !== this.dynastyShown) {
        this.dynastyShown = dyn;
        this.dynastyText.setText(`清王朝 ${dyn}`);
      }
    }
    // 「战败」标记不能走 setHudShown 的统一开关：那个开关收/放 HUD 时会把
    // 所有部件一起点亮，导致没输过也显示「战败」。这里记住状态，收放时按状态给。
    this.defeatedNow = p.defeated === true;
    // v3.0：太平天国这一幕里输的是太平军，玩家并不代表清军。此时把「战败」挂在
    // 「清王朝 100」后面，会被读成「清朝战败」——和第三幕「清军赢了、国运才掉 15」
    // 正好相反。有太平军血条时这条标记交给太平军一侧（清零即战败），这里不标。
    setHudDynasty(`清王朝 ${p.dynasty ?? 0}`, this.defeatedNow && p.taiping === undefined, this.dynastyRatio);

    // 太平军血条（v3.0）：只有《太平天国运动》这一幕会传 `taiping`。
    // 不传 = 整块 DOM 收掉，别的幕不会凭空多出一条「我方血条」。
    if (p.taiping !== undefined) {
      const tp = Phaser.Math.Clamp(p.taiping, 0, TAIPING_MAX);
      setHudTaiping(`${TAIPING_NAME} ${tp}`, tp / TAIPING_MAX);
    } else {
      setHudTaiping('', 0);
    }
  }

  private onObjective(text: string): void {
    this.objectiveText.setText(text);
    setHudObjective(text);
  }

  /**
   * 左上角战役条：「幕名 · 这一场」+「年份」。
   * 底板宽度按文字实际宽度重算，中英文混排也不会溢出。
   */
  private onSceneLabel(p: SceneLabelPayload): void {
    if (!p || !p.title) {
      setHudScene('', '', '');
      return;
    }
    const head = p.act && p.act !== p.title ? `${p.act} · ${p.title}` : p.title;
    const year = p.year ? `${p.year} 年` : '';
    const bits: string[] = [];
    if (p.time) bits.push(p.time);
    if (p.place) bits.push(p.place);
    if (p.enemy) bits.push(p.enemy);
    const detail = bits.join(' · ');
    setHudScene(head, year, detail);
    if (!this.hudShown) this.setHudShown(false);
  }

  private onToast(p: ToastPayload): void {
    this.toastTimer = (p.ms ?? 1600) / 1000;
    showToast(p.text, p.ms ?? 1600);
  }

  /** 战斗字幕：角色台词走 DOM 字幕层，不占 toast 的位置 */
  private onBark(p: BarkPayload): void {
    showBark(p.speaker, p.text, p.ms ?? 2600);
  }

  private onInputEnable(v: boolean): void {
    this.inputEnabled = v;
    this.inputSystem.setEnabled(v);
  }

  private onInteractAvailable(v: boolean): void {
    this.interactAvailable = v;
  }

  private onControlsVisible(v: boolean): void {
    this.inputSystem.setShown(v);
  }

  private onHudVisible(v: boolean): void {
    this.setHudShown(v);
  }

  /** 「炮」键属于有炮的关卡：进战斗幕显示，退出战斗收走 */
  private onCannonVisible(v: boolean): void {
    this.inputSystem.setCannonShown(v);
  }

  /** 换武器面板开合：与暂停互斥，两个顶部按钮同进同出 */
  private onWeaponBagVisible(v: boolean): void {
    this.bagOpenNow = v;
    this.syncTopButtons();
  }

  /**
   * 右上角两枚按钮的 DOM 文字：「暂停」（右）/「背包」（右二）。
   *
   * 幂等 + 自愈：`#dom-ui` 不随 Phaser 场景生命周期回收，重进关卡时不能叠出
   * 第二个「暂停」；反过来，任何一次显隐同步都要保证两行字确实在文档里——
   * `hideOverlay()` 早年按反向白名单清 DOM 时误删过它们，只剩两个空框。
   * 样式与坐标逐字保持原值，这里不参与任何布局调整。
   */
  private ensureTopButtonLabels(): void {
    const ui = document.querySelector('#dom-ui') as HTMLElement | null;
    if (!ui) return;
    // 逻辑坐标盒：按钮文字仍用 480×270 下的原始 right/top/字号，由 DomUi 按画布缩放比整体放大。
    // 没有这层盒子时，宽画布下两行字会一起挤到右边那块底板上。
    let host = document.getElementById('dom-hud-buttons') as HTMLDivElement | null;
    if (!host) {
      host = document.createElement('div');
      host.id = 'dom-hud-buttons';
      host.dataset.domUiPersist = '1';
      host.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;transform-origin:top left;';
      ui.appendChild(host);
    }
    const defs: Array<{ id: string; text: string; css: string }> = [
      {
        id: 'dom-pause-btn',
        text: '暂停',
        css: 'position:absolute;right:14px;top:2px;color:#F2EDE4;font:11px sans-serif;pointer-events:none;line-height:16px;',
      },
      {
        id: 'dom-bag-btn',
        text: '背包',
        css: 'position:absolute;right:54px;top:2px;color:#F0C419;font:11px sans-serif;pointer-events:none;line-height:16px;',
      },
    ];
    for (const d of defs) {
      let el = document.getElementById(d.id) as HTMLDivElement | null;
      if (!el) {
        el = document.createElement('div');
        el.id = d.id;
        el.style.cssText = d.css;
      }
      // 老版本把按钮直接挂在 #dom-ui 下；这里一律挪进逻辑坐标盒
      if (el.parentElement !== host) host.appendChild(el);
      // hideOverlay() 靠这个标记把「常驻 HUD」和「场景级浮动标签」分开
      el.dataset.domUiPersist = '1';
      if (el.textContent !== d.text) el.textContent = d.text;
    }
    scaleHudButtons();
  }

  /**
   * 顶部两枚按钮的唯一显隐入口。
   * HUD 整块收起（开场卡 / 暂停）或换武器面板打开时都要收，
   * 否则全屏面板上会浮着一枚按得到的「暂停」，出现两层界面叠加。
   */
  private syncTopButtons(): void {
    this.ensureTopButtonLabels();
    const show = this.hudShown && !this.bagOpenNow;
    this.pauseBtn?.setVisible(show);
    this.bagBtn?.setVisible(show);
    const pauseDom = document.getElementById('dom-pause-btn');
    if (pauseDom) pauseDom.style.display = show ? 'block' : 'none';
    const bagDom = document.getElementById('dom-bag-btn');
    if (bagDom) bagDom.style.display = show ? 'block' : 'none';
  }

  /**
   * 整块 HUD 的显隐。
   * 开场情境卡是全屏的，左上角战役条与血条压上去会和卡片上的年份大字撞在一起
   * （截图里已经撞过一次），所以卡片期间整块收起来。
   */
  private setHudShown(v: boolean): void {
    this.hudShown = v;
    setHudVisible(v);
    if (!v) {
      // 收 HUD 时顺手把飘字清掉：演出结束后恢复 HUD，残留的旧 toast 会突然冒出来
      this.toastTimer = 0;
      this.toastText?.setAlpha(0);
    }
    const parts: Array<Phaser.GameObjects.GameObject | undefined> = [
      ...this.hpBars,
      this.hpBack,
      this.expBar,
      this.hudStrip,
      this.expBack,
      // **清王朝血条的 dynBack / dynastyFill 不在这里**：色块已搬到 DOM
      // （#dom-hud-dynbar），canvas 那份在 create 里永久藏掉。放进来会被
      // setHudShown(true) 重新点亮，和 DOM 那条并排成两条血条。
      // **顶部两枚按钮不在这里出现**：它们由 syncTopButtons() 统一管，
      // 要同时兼顾「HUD 整块收起」和「换武器面板打开」两个开关。
      // **pauseText 不在这里出现**：它的文字已经搬到 DOM（#dom-pause-btn），
      // canvas 那份在 create 里 setVisible(false) 永久藏掉。一旦被 setHudShown(true)
      // 点亮，就会和 DOM 的「暂停」叠成「暂停暂停」——甲方截图里的第二处重叠。
    ];
    for (const o of parts) {
      const vis = o as Phaser.GameObjects.Components.Visible | undefined;
      if (vis && typeof vis.setVisible === 'function') vis.setVisible(v);
    }
    this.syncTopButtons();
    // 战败标记只跟「本次是否输过」走，不跟 HUD 开关一起无脑点亮（见 applyHud）
    // （canvas 上的「战败」小标签已搬到 DOM，这里不再 setVisible）
  }

  /* ------------------------------------------------------------------ *
   * 暂停：甲方要求右上角随时能停，并可从暂停回到主菜单
   * ------------------------------------------------------------------ */

  private openPause(): void {
    // 换武器面板已经把 Level 冻结了，再叠一层暂停会出现两个互相抢输入的全屏层
    if (this.pauseOpen || this.bagOpenNow) return;
    this.pauseOpen = true;
    this.controlsBeforePause = getControlsVisible();

    const level = this.scene.get('Level');
    if (level && level.scene.isActive()) this.scene.pause('Level');
    setControlsVisible(false);
    this.setHudShown(false);
    // 对白底板即使被暂停遮罩压暗也还能读出字来，暂停时整块收起，恢复时原样还回去
    const dlg = document.getElementById('dom-dialogue') as HTMLDivElement | null;
    this.dialogueHiddenByPause = dlg?.style.display === 'block';
    if (this.dialogueHiddenByPause) hideDialogue();
    hideFloat(); // 暂停时藏掉 NPC 头顶浮动标签

    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    const push = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.pauseLayer.push(o);
      return o;
    };

    push(this.add.rectangle(cx, cy, VIEW_W, VIEW_H, PALETTE.ink, 0.8).setDepth(DEPTH.pause + 1));
    // v1.9.0：面板从 118 加高到 158，塞进「音乐 / 音效」两行。
    // 这两项是存档 `settings` 里早就有的字段，之前没有任何入口，等于写了不生效。
    push(
      this.add
        .rectangle(cx, cy + 6, 172, 158, PALETTE.plumDark, 0.96)
        .setStrokeStyle(1, PALETTE.star)
        .setDepth(DEPTH.pause + 2),
    );

    // 四行按钮：y 之间留 25px（框高 21），文字才不会互相贴住；
    // 「继续」比原来的 cy+6 上移了 12px，给副标题让出一行的高度。
    const buttons: Array<{ y: number; onTap: () => void }> = [
      { y: cy - 6, onTap: () => this.closePause() },
      { y: cy + 19, onTap: () => this.toggleMusic() },
      { y: cy + 44, onTap: () => this.toggleSfx() },
      { y: cy + 69, onTap: () => this.backToTitle() },
    ];
    for (const b of buttons) {
      const box = this.add
        .rectangle(cx, b.y, 132, 21, PALETTE.ink, 0.95)
        .setStrokeStyle(1, PALETTE.greyPlum)
        .setDepth(DEPTH.pause + 3)
        .setInteractive({ useHandCursor: true });
      // 点击音放在 onTap 之前：关音效的那一下也要听得见
      box.on('pointerdown', () => {
        audio.click();
        b.onTap();
      });
      push(box);
    }

    this.renderPauseText();
  }

  /** 暂停面板文字：#dom-overlay 留一份给旧探针读，显示与交互都在 #dom-pause-screen 顶层。 */
  private renderPauseText(): void {
    const cy = VIEW_H / 2;
    const s = getSave().settings;
    const on = (v: number): string => (v > 0 ? '开' : '关');
    // 文字块顶部 = 按钮中心 - 10（14px 字的行高约 19），四行与 canvas 上的框逐一对齐
    const textHtml = `<div style="position:absolute;left:0;top:${cy - 66}px;width:100%;text-align:center;font-size:22px;color:#F0C419;">暂　停</div>
       <div style="position:absolute;left:0;top:${cy - 38}px;width:100%;text-align:center;font-size:11px;color:#C2BCD1;">战斗已冻结 · 进度自动存档</div>
       <div style="position:absolute;left:0;top:${cy - 16}px;width:100%;text-align:center;font-size:14px;color:#F2EDE4;">继　续</div>
       <div style="position:absolute;left:0;top:${cy + 9}px;width:100%;text-align:center;font-size:14px;color:#F2EDE4;">音乐：${on(s.music)}</div>
       <div style="position:absolute;left:0;top:${cy + 34}px;width:100%;text-align:center;font-size:14px;color:#F2EDE4;">音效：${on(s.sound)}</div>
       <div style="position:absolute;left:0;top:${cy + 59}px;width:100%;text-align:center;font-size:14px;color:#F2EDE4;">返回主菜单</div>`;
    showOverlay(textHtml);

    // 顶层 DOM 用 canvas 的同一组逻辑坐标：scrim 整屏吃点击，面板底板盖住对白，
    // 四个按钮是真 DOM 元素——不会被对白底板抢走点击，也不需要 canvas 参与命中。
    const actions = ['resume', 'music', 'sfx', 'title'] as const;
    const labels = ['继　续', `音乐：${on(s.music)}`, `音效：${on(s.sound)}`, '返回主菜单'];
    const buttonHtml = actions
      .map((act, i) => {
        const y = cy - 6 + i * 25;
        return `<div data-pause-action="${act}" tabindex="-1" style="position:absolute;left:${VIEW_W / 2 - 66}px;top:${y - 10.5}px;width:132px;height:21px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;cursor:pointer;pointer-events:auto;background:rgba(13,11,20,.95);border:1px solid #948DAB;color:#F2EDE4;font:14px sans-serif;">${labels[i]}</div>`;
      })
      .join('');
    showPauseScreen(
      // 0.94 与对白底板同档：暂停时下面的字不该还读得出来（甲方要的是「覆盖」，不是半透明叠字）
      `<div style="position:absolute;left:0;top:0;width:${VIEW_W}px;height:${VIEW_H}px;background:rgba(13,11,20,.94);"></div>` +
        `<div style="position:absolute;left:${VIEW_W / 2 - 86}px;top:${cy + 6 - 79}px;width:172px;height:158px;box-sizing:border-box;background:rgba(47,43,69,.96);border:1px solid #D4A840;"></div>` +
        `<div style="position:absolute;left:0;top:0;width:${VIEW_W}px;height:${VIEW_H}px;pointer-events:none;">${textHtml}</div>` +
        buttonHtml,
    );
    this.bindPauseDom();
  }

  /** 暂停按钮的点击与键盘都走这里：window 捕获阶段先拦，绝不穿透到下面的场景。 */
  private bindPauseDom(): void {
    const screen = document.getElementById('dom-pause-screen') as HTMLDivElement | null;
    if (!screen) return;
    screen.onclick = (e) => {
      const el = (e.target as HTMLElement | null)?.closest('[data-pause-action]') as HTMLElement | null;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      audio.click();
      switch (el.dataset.pauseAction) {
        case 'resume': this.closePause(); break;
        case 'music': this.toggleMusic(); break;
        case 'sfx': this.toggleSfx(); break;
        case 'title': this.backToTitle(); break;
      }
    };
    this.bindPauseKeys();
  }

  private bindPauseKeys(): void {
    if (this.pauseKeyHandler) return; // 音乐/音效重绘时不重置焦点
    const handler = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'keyup') return;
      if (e.key === 'Escape') {
        this.closePause();
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        this.pauseFocusIndex = (this.pauseFocusIndex + dir + 4) % 4;
        this.focusPauseButton();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') this.focusPauseButton()?.click();
    };
    window.addEventListener('keydown', handler, true);
    window.addEventListener('keyup', handler, true);
    this.pauseKeyHandler = handler;
  }

  private focusPauseButton(): HTMLElement | null {
    const buttons = document.querySelectorAll<HTMLElement>('#dom-pause-box [data-pause-action]');
    const el = buttons[this.pauseFocusIndex] ?? null;
    el?.focus();
    return el;
  }

  private unbindPauseInput(): void {
    if (this.pauseKeyHandler) {
      window.removeEventListener('keydown', this.pauseKeyHandler, true);
      window.removeEventListener('keyup', this.pauseKeyHandler, true);
      this.pauseKeyHandler = null;
    }
    const screen = document.getElementById('dom-pause-screen') as HTMLDivElement | null;
    if (screen) screen.onclick = null;
    hidePauseScreen();
  }

  /** 音乐开关：0 与 0.6 两档（存档里的 music 字段），改完立刻写盘 */
  private toggleMusic(): void {
    const s = getSave().settings;
    s.music = s.music > 0 ? 0 : 0.6;
    bgm.setVolume(s.music);
    persist();
    this.renderPauseText();
  }

  /** 音效开关：0 与 0.8 两档 */
  private toggleSfx(): void {
    const s = getSave().settings;
    s.sound = s.sound > 0 ? 0 : 0.8;
    audio.setVolume(s.sound);
    persist();
    this.renderPauseText();
  }

  private closePause(): void {
    if (!this.pauseOpen) return;
    this.pauseOpen = false;
    this.unbindPauseInput();
    for (const o of this.pauseLayer) o.destroy();
    this.pauseLayer = [];
    hideOverlay();
    if (this.dialogueHiddenByPause) showDialogue();
    this.dialogueHiddenByPause = false;
    const level = this.scene.get('Level');
    if (level && level.scene.isPaused()) this.scene.resume('Level');
    this.setHudShown(true);
    setControlsVisible(this.controlsBeforePause);
  }

  private backToTitle(): void {
    // 关卡中途退出：把刚才拿到的经验/掉落立刻落盘，不等 60 秒周期。
    // 下一次「继续」会从幕首重开（没有节点级 checkpoint），但至少不会退回进关前。
    flushPersist('pagehide');
    this.pauseOpen = false;
    this.unbindPauseInput();
    this.bagOpenNow = false;
    for (const o of this.pauseLayer) o.destroy();
    this.pauseLayer = [];
    hideOverlay();
    const level = this.scene.get('Level');
    if (level && (level.scene.isActive() || level.scene.isPaused())) this.scene.stop('Level');
    setControlsVisible(true);
    this.setHudShown(true);
    this.scene.start('Title');
    this.scene.stop();
  }

  /** 供端到端脚本断言：暂停面板是否打开 */
  pauseShownNow(): boolean {
    return this.pauseOpen;
  }

  /** 供端到端脚本断言：HUD 是否可见 */
  hudShownNow(): boolean {
    return this.hudShown;
  }

  /** 供端到端脚本断言：面板打开时控件应为隐藏 */
  controlsShown(): boolean {
    return this.inputSystem.shown;
  }

  /** 供端到端脚本断言：换武器面板期间顶部「背包」按钮必须收起 */
  bagButtonShown(): boolean {
    return this.bagBtn?.visible ?? false;
  }

  /** 供端到端脚本断言：炮键只在战斗幕出现 */
  controlsCannonShown(): boolean {
    return this.inputSystem.cannonVisible;
  }

  override update(_time: number, delta: number): void {
    // 注意：这里**不要**清「本帧按下」标志。标志的生命周期由 LevelScene 收尾
    // （见 LevelScene.update 里的 controls.endFrame 注释）：输入事件在两个场景的
    // update 之间送达，在这里清会让单次点击读不到。
    this.inputSystem.update(this.interactAvailable && this.inputEnabled);

    if (this.toastTimer > 0) {
      this.toastTimer -= delta / 1000;
      if (this.toastTimer <= 0) {
        this.tweens.add({ targets: this.toastText, alpha: 0, duration: 260 });
      }
    }
  }
}