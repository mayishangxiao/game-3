/**
 * 战败演出（城破）——参考《植物大战僵尸》「你已被吃掉脑子」的节奏。
 *
 * 甲方要求（用户 m06955）的灵魂是**顺序**：先定格留白，再画面/声音，最后才出字。
 * 所以这里的代码刻意分成几拍，每拍只做一件事，时间点全部从 `core/defeat.ts` 取，
 * 不要在场景里再写魔法数字。
 *
 * 三条约束：
 *   1. 演出期间 `mode` 必须是 `cutscene`，世界不再前进（否则敌人在黑屏底下继续打玩家）。
 *   2. HUD 与技能键必须藏掉——这正是「演出」与「普通战败」的区别；结束后由调用方恢复。
 *   3. 任何对象都要能被 `destroyAll()` 收干净：玩家可能在中途重开关卡，残留文字会盖在新场景上。
 */
import Phaser from 'phaser';
import { DEPTH, GAME_H, GAME_W, PALETTE, RENDER_SCALE, VIEW_H, VIEW_W } from '../core/constants';
import { DEFEAT_BEATS, DEFEAT_TEXT, beatStart } from '../core/defeat';
import type { IntroKind } from '../core/introCard';
import { backdropImage } from '../gfx/Backdrop';
import { introBackdropImage } from '../gfx/IntroBackdrop';
import { setControlsVisible, setHudVisible } from '../core/EventBus';
import { hideFloat, hideToast } from './DomUi';
import { audio } from './AudioKit';
import { FONT_UI } from '../gfx/TextStyle';

export interface DefeatCinematicOptions {
  /** 大字，默认「虎门城破」 */
  title?: string;
  /** 第二行，默认「守军殉国」 */
  line?: string;
  /** 小字落款（日期/地点），默认 1841 年 2 月 26 日 */
  note?: string;
  /**
   * 底图用哪一张地方的画（v3.23）。
   *
   * 默认 `'sea'` = 海战舰队全景（虎门、黄海那两场本来就是江面/海面）。
   * 陆战必须传 `introKindOf(map_ref)`：同一段演出既服务「虎门城破」，也服务
   * 「天京事变」「天京陷落」，写死舰队全景的话，天京城里的事变背后会停着一排炮舰
   * （甲方 2026-11-29 截图）。传进来的 kind 直接复用开场卡那张底图，读起来是同一个地方。
   */
  kind?: IntroKind;
  /** 演出结束回调（此时画面已清干净，调用方去播剧情卡） */
  onDone: () => void;
}

export class DefeatCinematic {
  private scene: Phaser.Scene;
  private cam: Phaser.Cameras.Scene2D.Camera;
  private parts: Phaser.GameObjects.GameObject[] = [];
  private textParts: Phaser.GameObjects.Text[] = [];
  private timers: Phaser.Time.TimerEvent[] = [];
  private done = false;
  private prevZoom = 1;
  /** 演出专用摄像机：战场摄像机要拉远，遮挡层/大字不能跟着缩 */
  private uiCam: Phaser.Cameras.Scene2D.Camera | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.cam = scene.cameras.main;
  }

  /** 播放整段演出。返回后立刻生效的是「定格 + 藏 HUD」，其余按时间轴推进。 */
  play(opts: DefeatCinematicOptions): void {
    const { scene, cam } = this;
    this.prevZoom = cam.zoom;
    const title = opts.title ?? DEFEAT_TEXT.title;
    const line = opts.line ?? DEFEAT_TEXT.line;
    const note = opts.note ?? DEFEAT_TEXT.note;

    // ── 第 0 拍之前：冻结全场。这是甲方要求的「先短暂留白停顿」的前提。
    setHudVisible(false);
    setControlsVisible(false);
    // 结算瞬间正好升了一级 / 捡到东西时，toast 会浮在大字上（实拍里「升级！Lv4」
    // 就压在定格画面上）。演出期间一律收掉，结束后由调用方按需重发。
    hideToast();
    hideFloat();
    audio.silenceBattle();
    scene.tweens.killAll();
    scene.time.removeAllEvents();

    // 遮幅黑边（电影感）+ 压暗。黑边从画面外滑进来，比直接出现更像「切镜」。
    const barTop = scene.add.rectangle(VIEW_W / 2, -24, VIEW_W, 48, 0x000000).setDepth(DEPTH.overlay + 1);
    const barBot = scene.add.rectangle(VIEW_W / 2, VIEW_H + 24, VIEW_W, 48, 0x000000).setDepth(DEPTH.overlay + 1);
    const dark = scene.add
      .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, PALETTE.ink, 0)
      .setDepth(DEPTH.overlay);
    this.parts.push(barTop, barBot, dark);

    // 底图：海战用已经画好的舰队全景当「镜头推向的江面」；陆战复用开场卡那张
    // 「同一个地方」的画（城池 / 城破）。两张都是 480×270 整屏图，后面的推近逻辑通用。
    const kind = opts.kind ?? 'sea';
    const bg =
      kind === 'sea'
        ? backdropImage(scene, DEPTH.overlay + 2)
        : introBackdropImage(scene, kind)
            // `introBackdropImage` 的原点是左上角（铺满屏用），演出要绕中心推近，改回中心
            .setOrigin(0.5, 0.5)
            .setPosition(VIEW_W / 2, VIEW_H / 2)
            .setDepth(DEPTH.overlay + 2);
    const fleet = bg.setAlpha(0);
    this.parts.push(fleet);
    // 陆战底图本身在生成时就按文字区压过一道暗（`artDimAt` 0.45），再叠 0.66 的墨色
    // 会黑成一片、认不出地方；这里收一档，让「天王府 / 城墙缺口」还读得出来。
    const darkTo = kind === 'sea' ? 0.66 : 0.46;

    // 大字 + 副行 + 落款。origin 0.5，缩放从小到大会自然居中放大。
    const big = scene.add
      .text(VIEW_W / 2, VIEW_H / 2 - 14, title, {
        fontFamily: FONT_UI,
        fontSize: '36px',
        color: '#F2EDE4',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setStroke('#8C1C1C', 6)
      .setShadow(2, 2, '#000000', 4)
      .setDepth(DEPTH.overlay + 4)
      .setAlpha(0)
      .setScale(0.28);
    const sub = scene.add
      .text(VIEW_W / 2, VIEW_H / 2 + 20, line, {
        fontFamily: FONT_UI,
        fontSize: '20px',
        color: '#D9534F',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay + 4)
      .setAlpha(0);
    const foot = scene.add
      .text(VIEW_W / 2, VIEW_H / 2 + 46, note, { fontFamily: FONT_UI, fontSize: '10px', color: '#C2BCD1' })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay + 4)
      .setAlpha(0);
    this.textParts.push(big, sub, foot);
    this.parts.push(big, sub, foot);

    // 演出层与战场必须分属两个摄像机。
    // 战场摄像机会被拉远（zoom 0.62），同一个摄像机里的黑边/压暗/大字/海战背景也会一起缩小，
    // 结果就是黑边只盖住半屏、背景图歪在右边（截图里就是这样），构图整个散架。
    // 这里给演出层单独开一台不缩放、不滚动的摄像机。
    // 视口必须是**后缓冲尺寸**（GAME_W×GAME_H）而不是逻辑 480×270，并且 origin 归零 +
    // zoom = RENDER_SCALE：否则这台摄像机只盖住屏幕左上角一格，黑边和大字都只有一半大。
    const uiCam = scene.cameras.add(0, 0, GAME_W, GAME_H);
    uiCam.setOrigin(0, 0);
    uiCam.setZoom(RENDER_SCALE);
    uiCam.setName('defeat-ui');
    // 演出层也得跟着超采样：后缓冲是 VIEW×RENDER_SCALE，不加 zoom 的话这张黑边/大字
    // 只会画在左上角 1/R² 的方格里（R=3 时就是九分之一屏）。
    uiCam.setZoom(RENDER_SCALE);
    const worldOnly = scene.children.list.filter((o) => !this.parts.includes(o));
    uiCam.ignore(worldOnly);
    cam.ignore(this.parts);
    this.uiCam = uiCam;

    // ── 第 1 拍：留白。什么都不做，只把黑边滑进来——「静」是为了后面那声炮。
    scene.tweens.add({ targets: [barTop], y: 24, duration: DEFEAT_BEATS.freeze + 260, ease: 'Sine.easeOut' });
    scene.tweens.add({ targets: [barBot], y: VIEW_H - 24, duration: DEFEAT_BEATS.freeze + 260, ease: 'Sine.easeOut' });

    // ── 第 2 拍：镜头拉远。缩小 + 轻微上移，读作「从战场退到江面」。
    this.at(beatStart('pullback'), () => {
      cam.stopFollow();
      audio.cannonAftermath();
      // 拉得比「稍微退一点」更狠：0.7 倍能真的读成「退到江面上看这场败仗」，
      // 只退到 0.86 的话画面上还是战场占满屏，和后面整屏的海战背景打架。
      // 下限也要跟着 RENDER_SCALE 走：写死 0.62 的话，R=3 时会被夹到 0.62，
      // 等于从 3 倍一路拉到 0.62，画面直接缩成一个点。
      cam.zoomTo(Math.max(0.62 * RENDER_SCALE, this.prevZoom * 0.7), DEFEAT_BEATS.pullback + 200, 'Sine.easeInOut');
      scene.tweens.add({ targets: dark, fillAlpha: darkTo, duration: DEFEAT_BEATS.pullback, ease: 'Sine.easeInOut' });
    });

    // ── 第 3 拍：镜头真正落到江面（海战背景淡入并继续缓慢推近）。
    this.at(beatStart('fleet'), () => {
      // v4.4：**底图必须盖满**。原来海面留 0.82，是指望战场还透出来当氛围；
      // 但无地图节点（《南京条约》/ 马关）背后是上一关的城防图，18% 的透出量
      // 会把整张格子地图浮在舰队全景上（实拍里像一张贴在海面上的地图）。
      // 结算演出是独立的「收卷」时刻，不给战场留缝。
      scene.tweens.add({ targets: fleet, alpha: 1, duration: DEFEAT_BEATS.fleet + 300, ease: 'Sine.easeOut' });
      fleet.setScale(1);
      scene.tweens.add({ targets: fleet, scale: 1.06, duration: 2600, ease: 'Sine.easeOut' });
    });

    // ── 第 4 拍：城破音效 + 大字。先声后字，中间只差 60ms，听感上是「砸下来那一下字才出现」。
    this.at(beatStart('boom'), () => audio.cityFall());
    this.at(beatStart('text'), () => {
      big.setAlpha(1);
      scene.tweens.add({
        targets: big,
        scale: 1,
        duration: DEFEAT_BEATS.text * 0.55,
        ease: 'Back.easeOut',
      });
      // 轻微抖动：整块文字左右 2px 来回，配合镜头 shake，冲击感来自「不稳」
      scene.tweens.add({ targets: big, x: big.x + 2, duration: 70, yoyo: true, repeat: 5, delay: 240 });
      scene.tweens.add({ targets: sub, alpha: 1, duration: 420, delay: 300 });
      scene.tweens.add({ targets: foot, alpha: 1, duration: 420, delay: 760 });
      cam.shake(300, 0.006);
      audio.bell(2);
    });

    // ── 第 5 拍：停住，让玩家把字读完（不要刚出来就淡走）。
    this.at(beatStart('hold'), () => {
      scene.tweens.add({ targets: [sub, foot], alpha: 0, duration: 260 });
    });

    // ── 第 6 拍：收尾。全部淡出 → 恢复镜头 → 交给调用方播剧情。
    this.at(beatStart('reveal'), () => {
      scene.tweens.add({
        targets: [big, fleet, dark, barTop, barBot],
        alpha: 0,
        duration: DEFEAT_BEATS.reveal,
        onComplete: () => {
          this.finish();
          opts.onDone();
        },
      });
    });
  }

  /** 用一次性的 delayedCall 排程（不用 tween 的 onComplete，避免被 killAll 误杀） */
  private at(ms: number, fn: () => void): void {
    const t = this.scene.time.delayedCall(Math.max(0, ms), () => {
      if (this.done) return;
      fn();
    });
    this.timers.push(t);
  }

  /** 清干净所有演出对象并把镜头恢复原样 */
  finish(): void {
    if (this.done) return;
    this.done = true;
    this.destroyAll();
    this.cam.zoomTo(this.prevZoom, 200, 'Sine.easeOut');
    audio.resumeBattle();
    setHudVisible(true);
    setControlsVisible(true);
  }

  destroyAll(): void {
    for (const t of this.timers) t.remove(false);
    this.timers = [];
    if (this.uiCam) {
      this.scene.cameras.remove(this.uiCam);
      this.uiCam = null;
    }
    for (const p of this.parts) p.destroy();
    this.parts = [];
    this.textParts = [];
  }
}