/**
 * TitleScene —— 标题画面。
 * 按设计书 6.9.4 第 2 条：「开始」按钮同时承担 iOS 音频解锁手势。
 */

import Phaser from 'phaser';
import { DEPTH, PALETTE, VIEW_H, VIEW_W } from '../core/constants';
import { dataLoader } from '../core/DataLoader';
import { getSave, persist, reloadSave, saveManager } from './BootScene';
import { emitToast } from '../core/EventBus';
import type { SaveData } from '../core/types';
import { FONT_UI } from '../gfx/TextStyle';
import { bgm } from '../systems/Bgm';
import { hideTitle, setTitleHint, showTitle } from '../systems/DomUi';

/**
 * 存档里有没有「真实的进度」。
 *
 * 不能用 `saveManager.hasSave()`：它只问 localStorage 里有没有那条 key，而
 * `reset()` 会立刻写一份全新的默认存档进去，于是 hasSave() 永远为 true。
 * 也不能看 `scrap`：默认存档初始就带 30 个零件，同样恒为真。
 * 真正能区分「新开局」和「打过」的，只有推进过的章／幕、做过的事件、拿过的成就。
 */
function hasProgress(s: SaveData): boolean {
  return (
    s.progress.chapter !== 'ch00' ||
    s.progress.act !== 'ch00_act1' ||
    s.progress.events.length > 0 ||
    s.progress.nodes_done.length > 0 ||
    s.progress.completion && Object.keys(s.progress.completion).length > 0 ||
    s.achievements.length > 0 ||
    s.knowledge.length > 0
  );
}

const SAVE_DIALOG_ID = 'dsh-save-dialog';
/**
 * 存档面板打开时把标题场景的 Phaser 输入关掉。
 *
 * 面板是 DOM 层，但 Phaser 的指针命中是独立于 DOM 的：实拍里点面板上的
 * 「复制」（屏幕坐标 y≈406）会同时被 Phaser 换算成逻辑坐标 y≈203，正好落在
 * 底下的「导入存档」按钮上，于是复制一下直接弹出导入面板。面板关闭时恢复。
 */
let saveDialogScene: Phaser.Scene | null = null;

/** 关掉存档文本框。存档导出/导入都不再依赖 prompt / 安全上下文剪贴板。 */
function closeSaveDialog(): void {
  if (saveDialogScene) {
    try {
      saveDialogScene.input.enabled = true;
    } catch {
      /* 场景已经销毁，输入插件跟着没了 */
    }
    saveDialogScene = null;
  }
  document.getElementById(SAVE_DIALOG_ID)?.remove();
  document.body.style.overflow = '';
}

export class TitleScene extends Phaser.Scene {
  /** 标题按钮的所有可点对象（E2E 用 titleMenu 拿坐标真点） */
  private titleButtons: Phaser.GameObjects.GameObject[] = [];

  constructor() {
    super('Title');
  }

  create(): void {
    const cx = VIEW_W / 2;
    this.titleButtons = [];
    this.cameras.main.setBackgroundColor(PALETTE.ink);
    // 标题曲：这里已经在 `#tap-gate` 的点击手势之后，AudioContext 能正常起。
    // 同曲目重复进入（重新开始、从长廊返回主菜单）是空操作，不会重头再响一遍。
    bgm.play('title');

    // 远景：破碎山河（占位色块分层）
    const sky = this.add.rectangle(cx, VIEW_H * 0.34, VIEW_W, VIEW_H * 0.68, PALETTE.plumDark).setDepth(0);
    const far = this.add.rectangle(cx, VIEW_H * 0.55, VIEW_W, 40, PALETTE.plumMid).setDepth(1);
    const near = this.add.rectangle(cx, VIEW_H * 0.68, VIEW_W, 26, PALETTE.brownDeep).setDepth(2);
    void sky;
    void far;
    void near;

    // 太阳/星黄的点
    this.add.circle(VIEW_W - 74, 58, 12, PALETTE.star, 0.85).setDepth(2);

    // 标题文字已搬到 DOM（DomUi），canvas 上的版本隐藏
    this.add
      .text(cx, 66, '党史像素 RPG', {
        fontFamily: FONT_UI,
        fontSize: '26px',
        color: '#F2EDE4',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(10)
      .setVisible(false);

    this.add
      .text(cx, 94, '序 章 · 觉 醒 年 代  1840 — 1912', {
        fontFamily: FONT_UI,
        fontSize: '11px',
        color: '#C2BCD1',
      })
      .setOrigin(0.5)
      .setDepth(10)
      .setVisible(false);

    this.add
      .text(cx, 116, '你扮演历史中的人，亲手把每一件大事「做」一遍', {
        fontFamily: FONT_UI,
        fontSize: '9px',
        color: '#948DAB',
      })
      .setOrigin(0.5)
      .setDepth(10)
      .setVisible(false);
    showTitle();

    // 按钮表由 buildMenu() 画，点「重新开始」之后也走同一条路重画一遍
    // （而不是重启场景：Phaser 的 restart 只会把操作塞进队列等下一帧，
    //  在点击回调里根本等不到那一帧，标题页就会原地不动）。
    this.buildMenu();

    // 「手机请横屏」只在画面确实还是竖着的时候才说。CSS 旋转兜底生效时（__dshGate.rotated）
    // window.innerHeight 仍是竖的，但玩家看到的已经是横过来的画面；而自检不过、兜底被撤销时
    // rotated 又会变回 false——那时该重新提示。所以这行字跟着 gate 状态每帧对一次表
    // （POST_UPDATE），最多晚一帧，不会抖）。
    const gate = (window as unknown as { __dshGate?: { rotated?: boolean } }).__dshGate;
    // 按键提示必须跟 `InputSystem.readKeyboard()` 的真实绑定对齐：
    // 攻 J、闪 L、炮 P、交互 E——没有任何防守键（v4.1 起弹反已按用户要求整体移除）。
    // 改按键时这行要一起改，别让玩家照着按出一个不存在的动作。
    const baseHint = 'WASD/方向键移动　J 攻击　L 闪避　P 炮　E 交互';
    const controlHint = this.add
      .text(cx, VIEW_H - 12, baseHint, { fontFamily: FONT_UI, fontSize: '8px', color: '#6B6489' })
      .setOrigin(0.5)
      .setDepth(10)
      .setVisible(false);
    const syncHint = (): void => {
      const nag = window.innerHeight > window.innerWidth && !gate?.rotated;
      const want = nag ? `${baseHint}　手机请横屏` : baseHint;
      if (controlHint.text !== want) {
        controlHint.setText(want);
        setTitleHint(want);
      }
    };
    syncHint();
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, syncHint);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, syncHint);
      // 只有「开始游戏」按钮会调 hideTitle()。任何别的离开路径（探针切场景、以后加的
      // 直接续档）都会把标题大字留在屏幕上，压住关卡里的事件条——DOM 层得自己收。
      hideTitle();
      // 存档文本框挂在 body 上，不随场景销毁；离场必须自己收，否则会盖住关卡。
      closeSaveDialog();
    });

    this.input.keyboard?.on('keydown-ENTER', () => this.startGame(hasProgress(getSave())));

    // E2E / 探针用：把标题按钮的屏幕中心交出去，截图里点到哪儿能对得上。
    this.exposeDebugApi();
  }

  /**
   * 画标题页的按钮表。
   *
   * 单独抽出来的原因：点「重新开始」之后**不能重启场景**（Phaser 的
   * restart/start 只是往 SceneManager 队列里压操作，要等下一次 update 才生效——
   * 而点击回调返回后标题页就不再更新了，玩家看到的就是「点了没反应」）。
   * 改为就地重画：把旧按钮都销毁，按当前存档状态再建一遍。
   */
  private buildMenu(): void {
    this.titleButtons.forEach((o) => o.destroy());
    this.titleButtons = [];

    const cx = VIEW_W / 2;
    // 注意不能用 saveManager.hasSave() 判断「有没有存档」：reset() 会立刻写一份全新的
    // 默认存档进 localStorage，所以 hasSave() 永远是 true——「重新开始」按下去之后
    // 按钮表也不会变，看起来就像点了没反应。真正要问的是「存档里有没有真实进度」。
    const played = hasProgress(getSave());
    const buttons: { label: string; action: () => void }[] = [];

    buttons.push({ label: played ? '继 续' : '开 始', action: () => this.startGame(played) });
    if (played) {
      buttons.push({
        label: '重 新 开 始',
        action: () => {
          saveManager.reset(dataLoader.getBalance());
          reloadSave();
          emitToast('已重新开始：存档已清空', 2000);
          // 就地重画按钮表：重置之后标题页应该只剩「开 始」。
          this.buildMenu();
        },
      });
    }
    buttons.push({
      label: '导 出 存 档',
      action: () => this.openSaveDialog('export'),
    });
    buttons.push({
      label: '导 入 存 档',
      action: () => this.openSaveDialog('import'),
    });

    buttons.forEach((b, i) => {
      const y = 152 + i * 26;
      const rect = this.add
        .rectangle(cx, y, 132, 20, PALETTE.redDark, 0.9)
        .setStrokeStyle(1, PALETTE.ink)
        .setDepth(10)
        .setInteractive({ useHandCursor: true });
      const label = this.add
        .text(cx, y, b.label, {
          fontFamily: FONT_UI,
          fontSize: '12px',
          color: '#F2EDE4',
        })
        .setOrigin(0.5)
        .setDepth(11);

      // 底板 rect 和文字 label 是两个可交互对象，各自会派发一次 pointerdown。
      // 以前两处共用一个 `this.pressed` 开关：第一个回调把开关置真，第二个直接 return，
      // 而真正执行动作的那一下常常落在已经被压扁的 rect 上——于是「点到了字、但没反应」。
      // 现在不做去重：动作本身幂等（重画按钮表），重复触发也只是重画一次。
      const press = (): void => {
        rect.setScale(0.94);
        b.action();
      };
      rect.on('pointerdown', press);
      label.setInteractive({ useHandCursor: true }).on('pointerdown', press);
      this.titleButtons.push(rect, label);
    });
  }

  /**
   * 存档导出 / 导入文本框（v4.5）。
   *
   * 为什么不再用 `navigator.clipboard` + `window.prompt`：
   * 线上是 `http://39.103.58.244`，**非安全上下文里 `navigator.clipboard` 是 undefined**，
   * 旧代码的 `?.` 会把它静默吞掉，toast 却仍说「已复制」——玩家以为备份成功，其实没有。
   * `window.prompt` 在微信内置浏览器里也常被拦成 null。这里改为页内 textarea：
   * 导出时先试 `execCommand('copy')`，失败就把文本留在框里让玩家长按复制；
   * 导入时直接粘贴，不依赖 prompt，也不依赖 HTTPS。
   */
  private openSaveDialog(mode: 'export' | 'import'): void {
    closeSaveDialog();
    saveDialogScene = this;
    this.input.enabled = false;

    const wrap = document.createElement('div');
    wrap.id = SAVE_DIALOG_ID;
    wrap.dataset.mode = mode;
    Object.assign(wrap.style, {
      position: 'fixed',
      top: '0',
      right: '0',
      bottom: '0',
      left: '0',
      zIndex: '10000',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '16px',
      background: 'rgba(8, 6, 14, 0.86)',
      fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
      touchAction: 'manipulation',
    });

    const box = document.createElement('div');
    Object.assign(box.style, {
      width: 'min(92vw, 520px)',
      maxHeight: '88vh',
      overflow: 'auto',
      boxSizing: 'border-box',
      padding: '16px',
      background: '#1b1726',
      border: '1px solid #6b6489',
      borderRadius: '6px',
      boxShadow: '0 12px 40px rgba(0,0,0,0.55)',
    });

    const title = document.createElement('div');
    title.textContent = mode === 'export' ? '导出存档' : '导入存档';
    Object.assign(title.style, {
      color: '#F0C419',
      fontSize: '16px',
      fontWeight: 'bold',
      marginBottom: '8px',
    });

    const desc = document.createElement('div');
    desc.textContent =
      mode === 'export'
        ? '这串文本就是完整存档。换手机 / 换浏览器时，在「导入存档」里粘贴。'
        : '把之前导出的存档字符串粘到下面。导入会覆盖当前进度。';
    Object.assign(desc.style, {
      color: '#C2BCD1',
      fontSize: '12px',
      lineHeight: '1.5',
      marginBottom: '10px',
    });

    const area = document.createElement('textarea');
    area.spellcheck = false;
    area.autocomplete = 'off';
    area.setAttribute('autocapitalize', 'off');
    Object.assign(area.style, {
      width: '100%',
      height: '170px',
      boxSizing: 'border-box',
      padding: '8px',
      background: '#0D0B14',
      color: '#F2EDE4',
      border: '1px solid #4A4468',
      borderRadius: '4px',
      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      fontSize: '12px',
      lineHeight: '1.45',
      resize: 'vertical',
    });

    const hint = document.createElement('div');
    Object.assign(hint.style, {
      color: '#C2BCD1',
      fontSize: '12px',
      lineHeight: '1.5',
      margin: '8px 0 12px',
      minHeight: '18px',
    });

    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      justifyContent: 'flex-end',
      gap: '8px',
    });

    const mkButton = (label: string, primary: boolean, action: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      Object.assign(b.style, {
        padding: '9px 16px',
        minWidth: '84px',
        borderRadius: '4px',
        border: '1px solid #0D0B14',
        background: primary ? '#8C2F39' : '#4A4468',
        color: '#F2EDE4',
        fontSize: '14px',
        cursor: 'pointer',
        touchAction: 'manipulation',
      });
      b.addEventListener('click', action);
      return b;
    };

    if (mode === 'export') {
      area.value = saveManager.exportString(getSave());
      area.readOnly = true;
      area.addEventListener('focus', () => area.select());
      row.append(
        mkButton('复制', true, () => this.copySaveText(area, hint)),
        mkButton('关闭', false, closeSaveDialog),
      );
      wrap.append(box);
      box.append(title, desc, area, hint, row);
      document.body.append(wrap);
      document.body.style.overflow = 'hidden';
      // 同步复制：仍处在「导出存档」这次点击的手势里，execCommand 才不会被拒。
      this.copySaveText(area, hint);
    } else {
      area.placeholder = '粘贴以 {"version" 开头的存档字符串';
      const submit = (): void => {
        const text = area.value.trim();
        if (!text) {
          hint.textContent = '先粘贴存档字符串。';
          hint.style.color = '#FF9A9A';
          return;
        }
        try {
          saveManager.save(saveManager.importString(text, dataLoader.getBalance()));
          reloadSave();
          closeSaveDialog();
          emitToast('存档已导入', 2000);
          this.buildMenu();
        } catch (e) {
          hint.textContent = e instanceof Error ? e.message : '存档字符串无法识别';
          hint.style.color = '#FF9A9A';
        }
      };
      row.append(mkButton('导入', true, submit), mkButton('取消', false, closeSaveDialog));
      wrap.append(box);
      box.append(title, desc, area, hint, row);
      document.body.append(wrap);
      document.body.style.overflow = 'hidden';
      area.focus();
    }

    // 页面里的按键不能再冒到 Phaser 的 window 监听上：标题页的 Enter 会直接开始游戏，
    // 在文本框里换行/粘贴时绝不能触发。
    wrap.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSaveDialog();
      }
    });
    wrap.addEventListener('keyup', (e) => e.stopPropagation());
    wrap.addEventListener('pointerdown', (e) => e.stopPropagation());
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) closeSaveDialog();
    });
  }

  /** 先试同步 execCommand，失败再试安全上下文剪贴板，最后让玩家手动复制。 */
  private copySaveText(area: HTMLTextAreaElement, hint: HTMLDivElement): void {
    const text = area.value;
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    if (copied) {
      hint.textContent = '已复制到剪贴板。换设备时用「导入存档」粘贴。';
      hint.style.color = '#9FD39F';
      return;
    }
    if (navigator.clipboard && window.isSecureContext) {
      void navigator.clipboard.writeText(text).then(
        () => {
          hint.textContent = '已复制到剪贴板。换设备时用「导入存档」粘贴。';
          hint.style.color = '#9FD39F';
        },
        () => {
          hint.textContent = '自动复制被浏览器拒绝：请长按上面的文本全选，手动复制。';
          hint.style.color = '#FFD27A';
        },
      );
      return;
    }
    hint.textContent = '浏览器不允许自动复制：请长按上面的文本全选，手动复制。';
    hint.style.color = '#FFD27A';
  }

  /**
   * E2E / 探针用：把标题按钮交出去。
   * 注意读数要**现查**：`press()` 之后按钮表会被重画，闭包里缓存的按钮已经销毁了。
   */
  private exposeDebugApi(): void {
    const live = (): Phaser.GameObjects.Rectangle[] =>
      this.titleButtons.filter((o) => (o as Phaser.GameObjects.Rectangle).type === 'Rectangle') as Phaser.GameObjects.Rectangle[];
    const snap = (): { index: number; label: string; x: number; y: number }[] => {
      const labels = this.titleButtons.filter((o) => (o as Phaser.GameObjects.Text).type === 'Text') as Phaser.GameObjects.Text[];
      return live().map((r, i) => ({ index: i, label: labels[i]?.text ?? '', x: r.x, y: r.y }));
    };
    (window as unknown as { __dshTitle?: unknown }).__dshTitle = {
      buttons: snap(),
      // 每次现查，不要缓存数组
      list: () => snap(),
      press: (i: number) => {
        const r = live()[i];
        if (r && r.active) r.emit('pointerdown');
        return !!r && r.active;
      },
    };
  }

  private startGame(continueGame: boolean): void {
    if (!continueGame) {
      // reset() 只写了 localStorage，模块里的 SAVE 还是旧对象——不重读的话
      // 后面的 persist() 会把刚抹掉的进度原样写回去。
      saveManager.reset(dataLoader.getBalance());
      reloadSave();
      emitToast('已开始新的旅程', 1600);
    }
    const s = getSave();
    void persist;
    hideTitle();
    // 从存档记录的幕开始；无进度则进入第一幕
    this.scene.start('Hub', { chapterId: s.progress.chapter || 'ch00' });
  }

  override update(): void {
    void DEPTH;
  }
}