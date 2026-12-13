/**
 * DOM 游戏内文字层 —— 把对话框/HUD 的中文从 canvas 搬到 HTML。
 *
 * 背景：canvas 后缓冲固定 480×270，手机高 dpr 屏上被浏览器硬拉到 2000+ 物理像素，
 * canvas 里的中文全糊。DOM 文字由浏览器按物理像素直接渲染，清晰锐利（就是微信自己
 * 的「横屏」按钮那种效果）。
 *
 * #dom-ui 挂在 #game-root 里，CSS 旋转 90° 时它跟着转；尺寸/位置每帧对齐 canvas，
 * 这样百分比定位就和游戏坐标系对应（480×270 逻辑）。
 */

import { DOM_Z } from '../core/constants';
import type { AutoSaveReason } from '../core/autoSave';

let ui: HTMLDivElement | null = null;
let dlg: HTMLDivElement | null = null;
let dlgName: HTMLDivElement | null = null;
let dlgBody: HTMLDivElement | null = null;
let dlgHint: HTMLDivElement | null = null;
/**
 * 说话人立绘（v1.9.0 起画在 DOM 层）。
 *
 * 为什么不在 canvas 上画：对白底板 `#dom-dialogue` 是 94% 不透明的深色块，整块盖在
 * canvas 之上，canvas 里的立绘会被它一起压暗（林则徐那张看着「偏黑」就是这个原因）。
 * 立绘交给浏览器画，天然在底板之上，也顺带省掉「贴图异步到了但已经切到下一句」的竞态。
 */
let dlgPortrait: HTMLImageElement | null = null;
/** 对白框右上角的「在场：A · B」——本场参与对话的人物（v1.8.7） */
let dlgCast: HTMLDivElement | null = null;
let hudRoot: HTMLDivElement | null = null;
let hudScene: HTMLDivElement | null = null;
let hudObjective: HTMLDivElement | null = null;
let hudPanel: HTMLDivElement | null = null;
let hudDetail: HTMLDivElement | null = null;
let hudDynasty: HTMLDivElement | null = null;
/** 清王朝血条的色块（v3.0 从 canvas 搬过来，见 index.html 注释） */
let hudDynBar: HTMLDivElement | null = null;
let hudDynFill: HTMLDivElement | null = null;
/** 太平军血条（v3.0）：顶部居中的「我方」血条，只在《太平天国运动》这一幕出现 */
let hudTaiping: HTMLDivElement | null = null;
let hudTaipingLabel: HTMLDivElement | null = null;
let hudTaipingFill: HTMLDivElement | null = null;
let hudLevel: HTMLDivElement | null = null;
let hudWeapon: HTMLDivElement | null = null;
let toast: HTMLDivElement | null = null;
let toastTimer: number | null = null;
/**
 * 一次性系统说明层（v4.2）。
 *
 * 为什么单独一层：toast 是单行、覆盖式、且会被结算流程里紧跟着的
 * 「获得知识卡：…」顶掉。系统说明要同时交代两三句、还要停留够读完的时间，
 * 所以它自己计时，不参与 toast 的竞争。是否「只发一次」由 `core/notice.ts` 的存档键决定。
 */
let notice: HTMLDivElement | null = null;
let noticeTitle: HTMLDivElement | null = null;
let noticeBody: HTMLDivElement | null = null;
let noticeTimer: number | null = null;
/** 自动存档的小字提示：不抢中央 toast，只在右上角闪一下 */
let autoSaveBadge: HTMLDivElement | null = null;
let autoSaveTimer: number | null = null;
let title: HTMLDivElement | null = null;
let titleHint: HTMLDivElement | null = null;
let float: HTMLDivElement | null = null;
let overlay: HTMLDivElement | null = null;
/** 暂停专用顶层。整屏吃事件，显示与交互优先于对白/HUD/情境卡。 */
let pauseScreen: HTMLDivElement | null = null;
let pauseBox: HTMLDivElement | null = null;

function ensure(): void {
  if (ui) return;
  ui = document.getElementById('dom-ui') as HTMLDivElement | null;
  if (!ui) return;
  dlg = ui.querySelector('#dom-dialogue') as HTMLDivElement;
  dlgName = ui.querySelector('#dom-dlg-name') as HTMLDivElement;
  dlgBody = ui.querySelector('#dom-dlg-body') as HTMLDivElement;
  dlgHint = ui.querySelector('#dom-dlg-hint') as HTMLDivElement;
  dlgPortrait = ui.querySelector('#dom-dlg-portrait') as HTMLImageElement;
  dlgCast = ui.querySelector('#dom-dlg-cast') as HTMLDivElement;
  hudRoot = ui.querySelector('#dom-hud') as HTMLDivElement;
  hudScene = ui.querySelector('#dom-hud-scene') as HTMLDivElement;
  hudObjective = ui.querySelector('#dom-hud-objective') as HTMLDivElement;
  hudPanel = ui.querySelector('#dom-hud-panel') as HTMLDivElement;
  hudDetail = ui.querySelector('#dom-hud-detail') as HTMLDivElement;
  hudDynasty = ui.querySelector('#dom-hud-dynasty') as HTMLDivElement;
  hudDynBar = ui.querySelector('#dom-hud-dynbar') as HTMLDivElement | null;
  hudDynFill = ui.querySelector('#dom-hud-dynfill') as HTMLDivElement | null;
  hudTaiping = ui.querySelector('#dom-hud-taiping') as HTMLDivElement | null;
  hudTaipingLabel = ui.querySelector('#dom-hud-taiping-label') as HTMLDivElement | null;
  hudTaipingFill = ui.querySelector('#dom-hud-taiping-fill') as HTMLDivElement | null;
  hudLevel = ui.querySelector('#dom-hud-level') as HTMLDivElement;
  hudWeapon = ui.querySelector('#dom-hud-weapon') as HTMLDivElement;
  toast = ui.querySelector('#dom-toast') as HTMLDivElement;
  notice = ui.querySelector('#dom-notice') as HTMLDivElement | null;
  noticeTitle = ui.querySelector('#dom-notice-title') as HTMLDivElement | null;
  noticeBody = ui.querySelector('#dom-notice-body') as HTMLDivElement | null;
  autoSaveBadge = ui.querySelector('#dom-autosave') as HTMLDivElement | null;
  title = ui.querySelector('#dom-title') as HTMLDivElement;
  titleHint = ui.querySelector('#dom-title-hint') as HTMLDivElement;
  float = ui.querySelector('#dom-float') as HTMLDivElement;
  overlay = ui.querySelector('#dom-overlay') as HTMLDivElement;
  pauseScreen = ui.querySelector('#dom-pause-screen') as HTMLDivElement | null;
  pauseBox = ui.querySelector('#dom-pause-box') as HTMLDivElement | null;

  // 层级只在唯一真值 DOM_Z 里定义一次；这里覆盖 HTML 的初始值，防止改了常量忘改 CSS。
  if (dlg) dlg.style.zIndex = String(DOM_Z.dialogue);
  if (hudRoot) hudRoot.style.zIndex = String(DOM_Z.hud);
  if (toast) toast.style.zIndex = String(DOM_Z.toast);
  if (notice) notice.style.zIndex = String(DOM_Z.notice);
  if (overlay) overlay.style.zIndex = String(DOM_Z.overlay);
  if (pauseScreen) pauseScreen.style.zIndex = String(DOM_Z.pause);
}

/** 每帧/每次 resize 时把 #dom-ui 对齐到 canvas 的实际盒。 */
export function syncDomUiToCanvas(canvas: HTMLCanvasElement): void {
  ensure();
  if (!ui) return;
  // canvas 相对 #game-root 的偏移
  const root = canvas.parentElement as HTMLElement | null;
  if (!root) return;
  ui.style.left = `${canvas.offsetLeft}px`;
  ui.style.top = `${canvas.offsetTop}px`;
  ui.style.width = `${canvas.clientWidth}px`;
  ui.style.height = `${canvas.clientHeight}px`;
  scaleOverlay();
  scaleHudButtons();
  scalePauseScreen();
}

export function showDialogue(): void {
  ensure();
  if (dlg) dlg.style.display = 'block';
}

export function hideDialogue(): void {
  ensure();
  if (dlg) dlg.style.display = 'none';
}

/**
 * 提前把登记过的立绘塞进浏览器 HTTP 缓存。
 * 立绘现在由 `<img>` 画，不进 Phaser 纹理表；但没有预取的话，第一次轮到某人说话
 * 会先空一帧。这里只发起下载，图片对象用完即弃，不占 GPU 显存。
 */
export function prefetchPortraits(map: Record<string, string>): void {
  if (typeof Image === 'undefined') return;
  for (const url of Object.values(map)) {
    if (!url) continue;
    const img = new Image();
    img.decoding = 'async';
    img.src = new URL(url, document.baseURI).href;
  }
}

/**
 * 说话人立绘。`url` 传 null（旁白 / 没登记素材的人）时整块收起，
 * 文字靠左——与 `setDialogueSpeaker(label, hasPortrait)` 的 padding 是配套的。
 */
export function setDialoguePortrait(url: string | null): void {
  ensure();
  if (!dlgPortrait) return;
  if (!url) {
    dlgPortrait.style.display = 'none';
    dlgPortrait.removeAttribute('src');
    return;
  }
  // 同一张图不重设 src：换句不换人时重设会让浏览器闪一下白
  const abs = new URL(url, document.baseURI).href;
  if (dlgPortrait.src !== abs) dlgPortrait.src = abs;
  dlgPortrait.style.display = 'block';
}

export function setDialogueSpeaker(speaker: string, hasPortrait: boolean): void {
  ensure();
  if (!dlgName || !dlgBody) return;
  dlgName.textContent = speaker;
  // 有立绘时文字从 20% 开始（给立绘让位）；旁白从左边开始
  const pad = hasPortrait ? '18%' : '0';
  dlgName.style.paddingLeft = pad;
  dlgBody.style.paddingLeft = pad;
  dlgName.style.display = speaker ? 'block' : 'none';
}

/**
 * 本场参与对话的人物。整段对白期间固定不变，所以由 `DialogueBox.show()` 设置一次；
 * 空串时整行收起，不给只有旁白的旧对白凭空加一行小字。
 */
export function setDialogueCast(text: string): void {
  ensure();
  if (!dlgCast) return;
  dlgCast.textContent = text;
  dlgCast.style.display = text ? 'block' : 'none';
}

export function setDialogueBody(text: string): void {
  ensure();
  if (dlgBody) dlgBody.textContent = text;
}

export function setDialogueTyping(typing: boolean): void {
  ensure();
  if (dlgHint) dlgHint.style.opacity = typing ? '0.35' : '1';
}

export function setHudScene(head: string, year: string, detail: string): void {
  ensure();
  if (!hudPanel || !hudScene || !hudDetail) return;
  const has = !!(head || year);
  hudPanel.style.display = has ? 'block' : 'none';
  hudScene.textContent = year ? `${head}  ${year}` : head;
  hudScene.style.display = head ? 'block' : 'none';
  hudDetail.textContent = detail;
  hudDetail.style.display = detail ? 'block' : 'none';
}

export function setHudObjective(text: string): void {
  ensure();
  if (!hudObjective) return;
  hudObjective.style.display = text ? 'block' : 'none';
  hudObjective.textContent = text;
}

/**
 * 左上角「清王朝 xx」+ 血条。
 *
 * @param ratio 剩余比例（0~1）。血条搬到 DOM 后由这里一起画，不再让 canvas 那份
 *              按逻辑坐标去对 CSS 像素——两者缩放比不同，一定会错位。
 */
export function setHudDynasty(text: string, defeated: boolean, ratio = 1): void {
  ensure();
  if (!hudDynasty) return;
  hudDynasty.style.display = text ? 'block' : 'none';
  hudDynasty.textContent = defeated ? `${text} 战败` : text;
  hudDynasty.style.color = defeated ? '#E85C4A' : '#F0C419';
  if (!hudDynBar || !hudDynFill) return;
  hudDynBar.style.display = text ? 'block' : 'none';
  const r = Math.max(0, Math.min(1, ratio));
  hudDynFill.style.width = `${(r * 100).toFixed(1)}%`;
  // 低于 35 转暗红，和 canvas 时代（PALETTE.redDark / redBright）的分档一致
  hudDynFill.style.background = r < 0.35 ? '#8C1C1C' : '#E85C4A';
}

export function setHudLevel(text: string): void {
  ensure();
  if (!hudLevel) return;
  hudLevel.style.display = text ? 'block' : 'none';
  hudLevel.textContent = text;
}

export function setHudWeapon(text: string): void {
  ensure();
  if (!hudWeapon) return;
  hudWeapon.style.display = text ? 'block' : 'none';
  hudWeapon.textContent = text;
}

export function showToast(text: string, ms: number): void {
  ensure();
  if (!toast) return;
  toast.textContent = text;
  toast.style.display = 'block';
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (toast) toast.style.display = 'none';
  }, ms);
}

/**
 * 立刻收掉屏幕中央的 toast。
 * 打开全屏面板前必须调：toast 是 DOM 层、比 canvas 面板更高，门禁拒绝时留下的
 * 那一行「当前战斗状态不允许切换武器」会横压在面板列表上（实拍截图里出现过）。
 */
export function hideToast(): void {
  ensure();
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = null;
  if (!toast) return;
  toast.textContent = '';
  toast.style.display = 'none';
}

/* ==================== 一次性系统说明（v4.2） ==================== */

/**
 * 说明层的三个节点。
 *
 * `ensure()` 只在第一次调用时缓存一次；如果那一拍 `#dom-ui` 还没被挂进文档
 * （或节点被重建），缓存就会一直是 null，后面所有 `showNotice()` 都静默返回。
 * v4.5 实拍就撞上了：存档键写进去了，屏幕上却没有说明。这里按 id 兜底重查一次。
 */
function ensureNoticeNodes(): void {
  ensure();
  if (!notice) notice = (ui?.querySelector('#dom-notice') ?? document.getElementById('dom-notice')) as HTMLDivElement | null;
  if (!noticeTitle) noticeTitle = (ui?.querySelector('#dom-notice-title') ?? document.getElementById('dom-notice-title')) as HTMLDivElement | null;
  if (!noticeBody) noticeBody = (ui?.querySelector('#dom-notice-body') ?? document.getElementById('dom-notice-body')) as HTMLDivElement | null;
}

/**
 * 发一次系统说明（多行，停留 ms 毫秒后自动消失）。
 *
 * 只负责显示；「同一个存档只发一次」由调用方走 `core/notice.ts` 的
 * `markNoticeSeen()` 判，**不要**在这里做去重——这一层不知道存档，也不该知道。
 */
export function showNotice(title: string, lines: readonly string[], ms = 7000): boolean {
  ensureNoticeNodes();
  if (!notice || !noticeBody || !noticeTitle) return false;
  noticeTitle.textContent = title;
  noticeBody.textContent = lines.join('\n');
  notice.style.display = 'block';
  if (noticeTimer) window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    if (notice) notice.style.display = 'none';
  }, ms);
  return true;
}

/** 立刻收掉系统说明（进全屏面板 / 离场时调，别让它飘到下一关的卡面上） */
export function hideNotice(): void {
  ensureNoticeNodes();
  if (noticeTimer) window.clearTimeout(noticeTimer);
  noticeTimer = null;
  if (!notice) return;
  notice.style.display = 'none';
}

/* ==================== 战斗字幕（v4.0） ==================== */

let bark: HTMLDivElement | null = null;
let barkName: HTMLSpanElement | null = null;
let barkText: HTMLSpanElement | null = null;
let barkTimer: number | null = null;

/** 战斗字幕：说话人（金色）+ 台词（白字），默认停 2.6 秒 */
export function showBark(speaker: string, text: string, ms = 2600): void {
  ensure();
  if (!bark) {
    bark = ui?.querySelector('#dom-bark') as HTMLDivElement | null;
    barkName = ui?.querySelector('#dom-bark-name') as HTMLSpanElement | null;
    barkText = ui?.querySelector('#dom-bark-text') as HTMLSpanElement | null;
  }
  if (!bark || !barkName || !barkText) return;
  barkName.textContent = speaker ? `${speaker}：` : '';
  barkText.textContent = text;
  bark.style.display = 'block';
  if (barkTimer) window.clearTimeout(barkTimer);
  barkTimer = window.setTimeout(() => {
    if (bark) bark.style.display = 'none';
  }, ms);
}

/** 立刻收掉字幕（切节点 / 开面板前用，免得上一句台词压在新画面上） */
export function hideBark(): void {
  ensure();
  if (barkTimer) window.clearTimeout(barkTimer);
  barkTimer = null;
  if (bark) bark.style.display = 'none';
}

/**
 * 自动存档提示。用右上角小字而不是中央 toast：后者是叙事/战斗反馈，
 * 每 60 秒弹一次会把重要台词顶掉。离页时那次不显示（页面正在关，没人看）。
 */
export function showAutoSaveStatus(reason: AutoSaveReason): void {
  ensure();
  if (!autoSaveBadge || reason === 'pagehide') return;
  autoSaveBadge.textContent = reason === 'interval' ? '进度已自动存档' : '已自动存档';
  autoSaveBadge.style.display = 'block';
  if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
  autoSaveTimer = window.setTimeout(() => {
    if (autoSaveBadge) autoSaveBadge.style.display = 'none';
    autoSaveTimer = null;
  }, 1600);
}

export function setHudVisible(v: boolean): void {
  ensure();
  const nodes = [hudPanel, hudObjective, hudLevel, hudWeapon, hudDynasty, hudDynBar, hudTaiping, autoSaveBadge];
  for (const n of nodes) {
    if (!n) continue;
    n.style.visibility = v ? 'visible' : 'hidden';
  }
}

/**
 * 太平军血条（v3.0）。
 *
 * `text` 传空串 = 整块收掉（别的幕不显示「我方血条」）。
 * 血条宽度跟着 0–100 走，见底（0）时整条压暗并转灰红，读作「打光了」。
 */
export function setHudTaiping(text: string, ratio: number): void {
  ensure();
  if (!hudTaiping || !hudTaipingLabel || !hudTaipingFill) return;
  hudTaiping.style.display = text ? 'block' : 'none';
  if (!text) return;
  hudTaipingLabel.textContent = text;
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  hudTaipingFill.style.width = `${Math.max(0, r * 100)}%`;
  hudTaipingFill.style.background = r <= 0 ? '#6B6489' : r < 0.35 ? '#E85C4A' : '#C62828';
}

export function showTitle(): void {
  ensure();
  if (title) title.style.display = 'block';
}

export function hideTitle(): void {
  ensure();
  if (title) title.style.display = 'none';
}

export function setTitleHint(text: string): void {
  ensure();
  if (titleHint) titleHint.textContent = text;
}

/** 浮动标签（NPC/物件头顶的名字）：sx/sy 是 #dom-ui 内的像素坐标 */
export function showFloat(text: string, sx: number, sy: number): void {
  ensure();
  if (!float) return;
  float.style.display = 'block';
  float.style.left = `${sx}px`;
  float.style.top = `${sy}px`;
  float.textContent = text;
}

export function moveFloat(sx: number, sy: number): void {
  ensure();
  if (!float || float.style.display === 'none') return;
  float.style.left = `${sx}px`;
  float.style.top = `${sy}px`;
}

export function hideFloat(): void {
  ensure();
  if (float) float.style.display = 'none';
}

/** 全屏覆盖层：html 用 480×270 逻辑坐标绝对定位，自动按画布缩放 */
export function showOverlay(html: string): void {
  ensure();
  if (!overlay) return;
  overlay.innerHTML = html;
  overlay.style.display = 'block';
  scaleOverlay();
}

export function hideOverlay(): void {
  ensure();
  if (overlay) {
    overlay.style.display = 'none';
    overlay.innerHTML = '';
  }
  // 清掉场景级浮动标签（章节门等直接挂在 #dom-ui 下的元素）。
  // **常驻 HUD 不在此列**：UIScene 的「暂停」「背包」两行字也直接挂在 #dom-ui 下，
  // 但只有两块底板画在 canvas 上、字必须常驻。早期这个反向白名单漏掉它们，
  // 进战斗关开场卡 / 关暂停 / 换节点时调 hideOverlay() 会把两行字一起 remove，
  // 只剩右上角两个空框。带 data-dom-ui-persist 的一律保留，两个 id 再兜一层底。
  // v4.5：`#dom-notice` 也必须保留——它被 remove 之后模块里缓存的引用变成游离节点，
  // 之后所有 showNotice() 都写进一个不在文档里的 div，屏幕上永远看不到。
  document
    .querySelectorAll(
      '#dom-ui > div:not(#dom-title):not(#dom-dialogue):not(#dom-hud):not(#dom-toast):not(#dom-overlay):not(#dom-float):not(#dom-pause-screen)' +
        ':not(#dom-notice):not(#dom-pause-btn):not(#dom-bag-btn):not(#dom-hud-buttons):not([data-dom-ui-persist])',
    )
    .forEach((el) => el.remove());
}

function scaleOverlay(): void {
  if (!overlay) return;
  const canvas = document.querySelector('#game-root canvas') as HTMLCanvasElement | null;
  const cssW = canvas?.clientWidth ?? 480;
  const s = cssW / 480;
  overlay.style.width = '480px';
  overlay.style.height = '270px';
  overlay.style.transform = `scale(${s})`;
  overlay.style.transformOrigin = 'top left';
}

/**
 * 右上角两枚按钮的文字放在一个 480×270 的逻辑坐标盒里，按画布缩放比整体放大。
 *
 * 为什么要有这个盒子：canvas 底板按 480×270 逻辑坐标绘制、再随画布等比放大，
 * 而这两行 DOM 文字原本直接挂在 #dom-ui（宽度 = 画布 CSS 宽度）上用固定 px 定位。
 * 画布一放大，right:14px / right:54px 就不再对应各自那块底板，两个字会一起挤到
 * 右边框里、左边框空着。套一层等比缩放的逻辑盒，按钮自身的 CSS 声明一个字都不用改，
 * 两种尺寸下都能落回自己的框。与 scaleOverlay() 是同一套换算。
 */
export function scaleHudButtons(): void {
  const host = document.getElementById('dom-hud-buttons') as HTMLDivElement | null;
  if (!host) return;
  const canvas = document.querySelector('#game-root canvas') as HTMLCanvasElement | null;
  const s = (canvas?.clientWidth ?? 480) / 480;
  host.style.width = '480px';
  host.style.height = '270px';
  host.style.transform = `scale(${s})`;
  host.style.transformOrigin = 'top left';
}

/**
 * 暂停面板的 DOM 顶层：与 canvas 的 480×270 逻辑坐标同一套换算。
 * 里面自带整屏遮罩、面板底板和四个按钮，因此不再被对白底板压住半截，
 * 也不会让点击穿透到下面的 HUD / 摇杆 / 对白。
 */
export function showPauseScreen(html: string): void {
  ensure();
  if (!pauseScreen || !pauseBox) return;
  pauseBox.innerHTML = html;
  pauseScreen.style.display = 'block';
  scalePauseScreen();
}

export function hidePauseScreen(): void {
  ensure();
  if (!pauseScreen || !pauseBox) return;
  pauseScreen.style.display = 'none';
  pauseBox.innerHTML = '';
}

function scalePauseScreen(): void {
  if (!pauseBox) return;
  const canvas = document.querySelector('#game-root canvas') as HTMLCanvasElement | null;
  const s = (canvas?.clientWidth ?? 480) / 480;
  pauseBox.style.width = '480px';
  pauseBox.style.height = '270px';
  pauseBox.style.transform = `scale(${s})`;
  pauseBox.style.transformOrigin = 'top left';
}

// E2E / 探针入口：一次性说明层是 DOM 浮层，截图之外没有别的办法确认它真的写进了文档。
// 与 `__dshTitle` / `__dshLevel` 同性质，只在浏览器里挂，不影响逻辑。
if (typeof window !== 'undefined') {
  (window as unknown as { __dshNotice?: unknown }).__dshNotice = {
    show: showNotice,
    hide: hideNotice,
    state: () => ({
      connected: !!notice?.isConnected,
      same: notice === document.getElementById('dom-notice'),
      parent: notice?.parentElement?.id ?? null,
      display: notice?.style.display ?? null,
      title: noticeTitle?.textContent ?? null,
    }),
  };
}
