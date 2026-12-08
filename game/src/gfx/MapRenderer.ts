/**
 * 瓦片地图渲染与碰撞 —— 对应设计书 7.2.6 maps 数据结构。
 *
 * 两个阶段：
 *   1. **图集阶段（以前）**：每个格子画一块纯色像素砖。
 *   2. **程序化瓦片（现在）**：地面层整张画进一张 canvas 纹理，按瓦片色推「材质」
 *      （海面 / 沙地 / 石墙 / 木栈道），各自加浪脊、砂点、砖缝、木纹。
 *      为什么用 canvas 而不是几百个 Image：一张 480×256 的纹理只有 1 个游戏对象，
 *      手机上 30×16=480 个精灵的绘制开销反而更贵。
 *
 * 瓦片「材质」不写进数据：地图 JSON 只给 `tile_colors`（色号 → 颜色），
 * 这里按颜色推断材质。原因是有 8 张地图在用同一套色号，加字段要改 8 处、
 * 而且一旦推断错（蓝=海、棕=木/沙）也只是细节不好看，不影响可玩性。
 * 真要精细控制时：加 `tile_styles: {"9": "sea"}` 覆盖推断结果即可。
 */

import Phaser from 'phaser';
import {
  COLLISION_BORDER_ONLY,
  DEPTH,
  LQ_SHEET_COLS,
  LQ_SHEET_TEX,
  LQ_TILESET_ID,
  PALETTE,
  SCAR_TEX,
  SEA_SHEET_COLS,
  SEA_SHEET_TEX,
  SEA_TILESET_ID,
  TILE,
  TP_SHEET_COLS,
  TP_SHEET_TEX,
  TP_TILESET_ID,
  darkerOf,
  lighterOf,
} from '../core/constants';
import { blocksProjectile, buildBlocking, type BlockReason } from '../core/collisionMode';
import { HUMEN_DECOR_ID } from '../core/humenDecor';
import { borderEdgeHints } from '../core/mapEdge';
import { blockingReasonOfCell, styleOfCell, tileStyleOfHex, type TileStyle } from '../core/tileStyle';
import type { MapDef, MapLayer, MapTrigger } from '../core/types';
import { paintHumenDecor } from './HumenDecor';
import { markPixel } from './PixelArt';

export interface SolidGrid {
  cols: number;
  rows: number;
  solid: boolean[][];
}

/** 一套图集：拼版纹理 key + 列数（取帧规则 `col = id % cols`） */
interface SheetInfo {
  tex: string;
  cols: number;
}

/**
 * 已知图集登记表 —— `MapDef.tileset` → 拼版。
 *
 * 以前这里是三处写死的 `=== TP_TILESET_ID`；第二套图集（海战）进来后，
 * 每加一套图就要在三处同步改，漏一处的表现是「地图全是乱码地砖」。
 * 现在只在这张表里加一行，取帧/边界提示/回退策略都跟着走。
 */
const SHEETS: Record<string, SheetInfo> = {
  [TP_TILESET_ID]: { tex: TP_SHEET_TEX, cols: TP_SHEET_COLS },
  [SEA_TILESET_ID]: { tex: SEA_SHEET_TEX, cols: SEA_SHEET_COLS },
  [LQ_TILESET_ID]: { tex: LQ_SHEET_TEX, cols: LQ_SHEET_COLS },
};

/**
 * 有图集但**不需要**补外轮廓线的 tileset。
 *
 * 海战图的舷墙瓦片自带 4px 墨边、海面本身就是「不可走的蓝」，再描一圈反而像
 * 给整条船包了层胶带，远看是一张网格。所以这类型直接跳过（见 `paintBorder`）。
 */
const NO_SOLID_HINT: ReadonlySet<string> = new Set<string>([SEA_TILESET_ID]);

/**
 * 按颜色推材质：蓝→海、浅黄→沙、灰→石、棕→木。
 *
 * 阈值取的是「偏蓝多少」而不是「蓝分量大」：第一版写成 `b > r + 20`，
 * 结果 `#6B6489`（紫灰的炮台地面）也被判成海，整片场地被画上浪花，
 * 截图里看着像站在水上。改成必须蓝得明显（b-r ≥ 60 且 b ≥ g+20）才认海。
 *
 * v3.22 起真正的入口是 `styleOfCell()`（先查地图的 `tile_styles` 覆盖）：
 * 这里保留成 `core/tileStyle.ts → tileStyleOfHex` 的薄封装，给只拿到色号的调用方用。
 */
export function tileStyleOf(hex: string): TileStyle {
  return tileStyleOfHex(hex);
}

/** 稳定的伪随机（同一格永远同一组点，避免滚动时砂点「跳」） */
function hash2(x: number, y: number): number {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function cssOf(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

export class MapRenderer {
  readonly def: MapDef;
  readonly grid: SolidGrid;
  private groundImg: Phaser.GameObjects.Image | null = null;
  private groundKey: string | null = null;
  private decoGfx: Phaser.GameObjects.Graphics;
  /** 地面层数据（残破化时用来跳过水面，见 isSeaPixel） */
  private groundData: number[][] | null = null;
  /** 碰撞层数据（销烟池池沿的 6/7 实心格要跳过墙皮，见 paintWalls） */
  private collisionData: number[][] | null = null;
  /**
   * 运行时**有效阻挡**（`COLLISION_BORDER_ONLY` 时只剩最外圈边框）。
   *
   * 和 `grid.solid` 分开是 v3.19 的关键：`paintWalls()` / `paintBorder()` 必须继续
   * 读**数据**网格（老地图的墙皮就是碰撞层画的），而玩家 / 敌人只该问这张表。
   * 混成一张表的后果是「清掉空气墙，墙也从画面上消失」，村子直接变成一块空地。
   */
  private blockSolid: boolean[][] = [];
  /**
   * 「为什么挡人」的逐格原因（`sky` / `border` / `water` / `data`），F2 叠层上色与
   * 排查共用。由 `core/collisionMode.ts → reasonGrid()` 生成，和 `blockSolid` 同源，
   * 绝不允许在别处另判一遍。
   */
  private reasons: (BlockReason | null)[][] = [];
  /** 封口封掉的孤格数（海面里那种「数据实心、四周全是水」的单格），排查时看一眼就够 */
  private sealedPockets = 0;
  /** F2 调试叠层（懒创建，关掉就销毁） */
  private blockDebug: Phaser.GameObjects.Graphics | null = null;
  /** 每个实例一张纹理：见 drawGround 的注释（共用 key 会在场景切换那一帧炸渲染） */
  private static seq = 0;

  /**
   * 本实例烘出来的那张地面纹理 key（还没烘则是 null）。
   *
   * 暴露出去是给 `LevelScene.buildWorld` 做孤儿的兜底清理用的：
   * 那张图是**不透明、铺满全屏、depth 0** 的，一旦有实例漏掉 `destroy()`，
   * 上一张图的整片地面就会压在新地图上面，玩家会以为地图变回上一张了。
   */
  get groundTextureKey(): string | null {
    return this.groundKey;
  }

  constructor(private scene: Phaser.Scene, def: MapDef) {
    this.def = def;
    this.grid = {
      cols: def.width,
      rows: def.height,
      solid: Array.from({ length: def.height }, () => Array<boolean>(def.width).fill(false)),
    };

    this.decoGfx = scene.add.graphics().setDepth(DEPTH.deco);

    for (const layer of def.layers) {
      if (layer.name === 'foreground') this.drawForeground(layer);
      // 只有**地面层**烘成那张大 canvas：`drawGround` 每调一次就 `createCanvas` 一张
      // 新纹理并覆盖 `groundKey` / `groundImg`。碰撞层的数据是「挡住/不挡」（大量 0），
      // 拿它画地面会让最后一张 canvas 只剩墙，整片场地变成透明——
      // 玩家看到的就是「地图全黑，只有石头和血迹飘着」。
      // 碰撞层只负责登记 `grid.solid`，不参与绘制。
      else if (layer.name !== 'collision') this.drawGround(layer);
      if (layer.collidable) {
        this.collisionData = layer.data;
        this.markCollision(layer);
      }
    }
    // 有效阻挡：v3.19 起「边框内随便走」（甲方「把这些墙全去掉，所有地图的」）。
    // v3.20 补一条：**水面照旧不可走**——水是画得明明白白的「不能走」，放开之后
    // 玩家能踩着浪走出海战图的船、走到天京护城河里去。
    // v3.29 再补一条：**船舷 / 舷墙也照旧不可走**——甲板图那圈船帮在贴图上是实体
    // 边界，放开后玩家踩着船帮就走进了海面，看着就是「空气墙和贴图边界不合」。
    // 两条合成 `isBlockingTileAt`（sea + hull），是「贴图边界」的唯一判定；
    // 水边提示 / 落水打捞仍走 `isSeaAtWorld`（只认 sea），两者不能混。
    // 这一步必须夹在「登记碰撞」之后、「刷墙皮」之前：两张画布（paintWalls /
    // paintBorder）继续读数据网格，只有走位判定改读 blockSolid。
    const isBlocking = (x: number, y: number) => this.blockingReasonAt(x, y);
    // 唯一装配点：原因 → 封孤格 → 布尔网格。三者的口径永远一致
    // （`blockSolid` 就是 `reasons` 的非空投影，F2 叠层上看到什么就是撞到什么）。
    const block = buildBlocking(
      this.grid.solid,
      COLLISION_BORDER_ONLY,
      this.def.sky_rows ?? 0,
      isBlocking,
      this.def.spawn,
    );
    this.blockSolid = block.block;
    this.reasons = block.reasons;
    this.sealedPockets = block.sealed;
    // 两道工序分开，别合并：
    // 1. `paintWalls()` 只给 `placeholder` 老地图用——把「撞得住但看不见」的实心格
    //    刷成紫灰石墙。图集地图不能刷，会把已经画好的建筑 / 山林 / 掩体整块盖掉。
    // 2. `paintBorder()` 给所有地图画一圈**可通行区域的外轮廓**（v3.6）。只留边框、
    //    不勾每一栋房子（见方法注释里 v3.4 → v3.6 的口径变化）。
    // 海战图（tp_sea）两步都跳过：舷墙瓦片自带墨边，再描一圈像给整条船裹了层胶带。
    if (!this.sheetFor(this.def.tileset)) this.paintWalls();
    if (!NO_SOLID_HINT.has(this.def.tileset)) this.paintBorder();
  }

  /**
   * 这套地图该用哪张拼版：tileset 在登记表里、且纹理确实加载到位才返回。
   *
   * 纹理没到位（美术缺失 / 本场景没预加载）时返回 null，调用方回退到
   * `tile_colors` 的程序化材质——宁可画一片色块，也不要留一地空洞。
   */
  private sheetFor(tileset: string): SheetInfo | null {
    const info = SHEETS[tileset];
    if (!info) return null;
    return this.scene.textures.exists(info.tex) ? info : null;
  }

  /**
   * 从图集里取一帧画到地面 canvas 上，成功返回 true。
   *
   * 帧号就是地图 JSON 的瓦片 id（id 0 恒透明，不会进循环），布局与
   * `public/art/tiles/<图集名>/tileset.json → columns / sheet_cell` 一致：
   * `col = id % cols`、`row = ⌊id / cols⌋`。越界（换了图集没同步数据）返回 false，
   * 让调用方回退 `tile_colors` 的程序化材质，而不是留一个空白洞。
   */
  private blitSheetTile(
    ctx: CanvasRenderingContext2D,
    sheet: CanvasImageSource,
    id: number,
    x: number,
    y: number,
    cols: number,
  ): boolean {
    if (!Number.isInteger(id) || id <= 0) return false;
    const col = id % cols;
    const row = Math.floor(id / cols);
    // 图集加载失败 / 尺寸对不上时宁可回退：drawImage 超界在部分浏览器会静默不画。
    const sw = Number((sheet as HTMLImageElement).width) || 0;
    const sh = Number((sheet as HTMLImageElement).height) || 0;
    if (sw && sh && (col * TILE + TILE > sw || row * TILE + TILE > sh)) return false;
    ctx.drawImage(sheet, col * TILE, row * TILE, TILE, TILE, x * TILE, y * TILE, TILE, TILE);
    return true;
  }

  /**
   * 把「撞不进去但看不见」的格子画成石墙。
   *
   * 甲方原话：「战斗地图的中间空气墙不规范，只是地面也加了空气墙」——
   * 碰撞层里在场地中间那几格（柱子、炮台基座、右半边的船坞区）以前只有碰撞、
   * 没有任何视觉提示，玩家一头撞上去只会以为游戏卡了。
   * 这里在烘好的地面纹理上补画石墙：亮顶面 + 深墙面 + 1px 墨线，
   * 让「看得见的墙」和「撞得住的墙」一一对应。外圈边界不画（那是屏幕边，不是墙）。
   */
  private paintWalls(): void {
    if (!this.groundKey) return;
    const tex = this.scene.textures.get(this.groundKey) as Phaser.Textures.CanvasTexture;
    if (!tex || typeof tex.getContext !== 'function') return;
    const ctx = tex.getContext();
    const { cols, rows } = this.grid;
    const skyRows = this.def.sky_rows ?? 0;
    const face = cssOf(PALETTE.plumDark);
    const topFace = cssOf(PALETTE.greyPlum);
    const ink = cssOf(PALETTE.ink);
    let painted = 0;
    for (let y = Math.max(1, skyRows); y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (!this.grid.solid[y][x]) continue;
        // 海面（v3.6 起进碰撞层）：水本身就是「不能走」的视觉语言，
        // 再刷一层紫灰墙皮会变成一块突兀的方砖，把海岸线整个糊掉。
        if (this.isSeaPixel(x * TILE + TILE / 2, y * TILE + TILE / 2)) continue;
        // 销烟池池沿是碰撞层里 6(木框)/7(石灰) 标出的实心格，不能刷紫灰墙皮。
        // v1.8.8 起地面层那块「装饰池」已删除，只剩 obj_pool 画的唯一大长方体，
        // 所以判定必须同时看碰撞层：只看 groundData 会让这 28 格被刷成石墙、
        // 从池子边缘透出一圈墙皮，看起来又变成第二个长方体。
        // 保留 groundData 的 6/7 分支，兼容仍把池子画在地面层的旧地图。
        const poolTile = this.groundData?.[y]?.[x];
        const solidTile = this.collisionData?.[y]?.[x];
        if (poolTile === 6 || poolTile === 7 || solidTile === 6 || solidTile === 7) continue;
        // 只有「下面还有可走地面」的格子才需要提示玩家：贴边的实心块本来就是画面边界
        const openBelow = y + 1 < rows - 1 && !this.grid.solid[y + 1][x];
        const openAbove = y - 1 >= 0 && !this.grid.solid[y - 1][x];
        if (!openBelow && !openAbove) continue;
        const px = x * TILE;
        const py = y * TILE;
        ctx.fillStyle = face;
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = topFace;
        ctx.fillRect(px, py, TILE, 4);
        ctx.fillStyle = ink;
        ctx.fillRect(px, py, TILE, 1);
        ctx.fillRect(px, py + TILE - 1, TILE, 1);
        ctx.fillRect(px, py, 1, TILE);
        ctx.fillRect(px + TILE - 1, py, 1, TILE);
        painted += 1;
      }
    }
    if (painted > 0) tex.refresh();
  }

  /**
   * 在烘好的地面纹理上画**可通行区域的外轮廓**，一格美术都不盖。
   *
   * 2026-11-14「空气墙视觉辨识度不足」：`paintWalls()` 会把整格刷成紫灰石墙，
   * 对图集地图（`tp_act2` / `tp_late_qing`）会毁掉已经画好的建筑 / 山林 / 掩体瓦片，
   * 所以地图那侧一直跳过它；结果这些实心格只剩和地面装饰同色系的瓦片，边界完全
   * 看不出来，玩家反复误判能不能走过去。
   *
   * 画法：可走格贴着轮廓的那一侧，内侧 2px 浅紫灰亮沿 + 外侧 1px 墨线，全部取现有
   * 24 色调色板、不用半透明（设计书 8.1.2）。瓦片中间一个像素都不动。
   *
   * **v3.4 → v3.6 的口径变化（容易改回去，写清楚）：**
   * - v3.4 是「凡是邻居是实心就画一条」，好处是外圈 / 远景带交界 / 城墙缺口全都自动
   *   出现；坏处是**每栋房子、每段围墙、每块石头都被勾了一圈**，整张图像被荧光笔描过，
   *   甲方反馈「移除多余内容，只保留边框」。
   * - v3.6 收敛成**外轮廓**（`core/mapEdge.ts → borderEdgeHints` 的极值法）：
   *   每列取最上/最下一格可走、每行取最左/最右一格可走。地图四边、海岸线、
   *   城墙缺口仍然有线，内部障碍一块都不勾。
   * - 别把基准改回「沿实心格」或「邻居是实心就画」——前者外圈整圈漏画（v3.4 修的
   *   就是这个 bug），后者会把美术盖成一张网格。
   *
   * 两张图集都在这里画；`placeholder` 老地图先 `paintWalls()` 再叠这层轮廓。
   * 海战图（`tp_sea`）两者都不画：舷墙瓦片自带墨边，整条船再描一圈像裹了层胶带。
   */
  private paintBorder(): void {
    if (!this.groundKey) return;
    const tex = this.scene.textures.get(this.groundKey) as Phaser.Textures.CanvasTexture;
    if (!tex || typeof tex.getContext !== 'function') return;
    const ctx = tex.getContext();
    const edge = cssOf(PALETTE.greyLight);
    const shade = cssOf(PALETTE.ink);
    const maxX = ctx.canvas.width;
    const maxY = ctx.canvas.height;
    const hints = borderEdgeHints(this.grid.solid, this.def.sky_rows ?? 0);

    for (const hint of hints) {
      const px = hint.x * TILE;
      const py = hint.y * TILE;
      if (hint.side === 'up') {
        if (py - 1 >= 0) {
          ctx.fillStyle = shade;
          ctx.fillRect(px, py - 1, TILE, 1);
        }
        ctx.fillStyle = edge;
        ctx.fillRect(px, py, TILE, 2);
      } else if (hint.side === 'down') {
        if (py + TILE < maxY) {
          ctx.fillStyle = shade;
          ctx.fillRect(px, py + TILE, TILE, 1);
        }
        ctx.fillStyle = edge;
        ctx.fillRect(px, py + TILE - 2, TILE, 2);
      } else if (hint.side === 'left') {
        if (px - 1 >= 0) {
          ctx.fillStyle = shade;
          ctx.fillRect(px - 1, py, 1, TILE);
        }
        ctx.fillStyle = edge;
        ctx.fillRect(px, py, 2, TILE);
      } else {
        if (px + TILE < maxX) {
          ctx.fillStyle = shade;
          ctx.fillRect(px + TILE, py, 1, TILE);
        }
        ctx.fillStyle = edge;
        ctx.fillRect(px + TILE - 2, py, 2, TILE);
      }
    }
    if (hints.length > 0) tex.refresh();
  }

  /**
   * 地面层：整层烘成一张 canvas 纹理。
   *
   * key 必须**每个实例不同**：纹理是全局的（TextureManager），同一张地图被重建时
   * 如果复用 key 并先 remove 再 create，上一帧还在显示旧 Image 的场景会拿一个
   * 已经被删掉的纹理去画，Phaser 在 batchSprite 里读 `glTexture` 直接抛
   * `Cannot read properties of null`（探针里抓到的就是这个）。
   */
  private drawGround(layer: MapLayer): void {
    const { cols, rows } = this.grid;
    const w = cols * TILE;
    const h = rows * TILE;
    const key = `map_ground_${this.def.id}_${MapRenderer.seq++}`;
    this.groundKey = key;
    const tex = this.scene.textures.createCanvas(key, w, h);
    if (!tex) return;
    const ctx = tex.getContext();
    // 1:1 像素拷贝，别让画布默认的双线性插值把 16×16 瓦片糊掉。
    ctx.imageSmoothingEnabled = false;

    // 图集（tp_act2 太平天国 / tp_sea 海战）走真图块：LevelScene.preload() 已把拼版
    // 挂到纹理管理器。旧地图 tileset === 'placeholder'（或图集没加载成功）时 info 为 null，
    // 原逻辑一行不改，仍按 tile_colors 推材质。
    const info = this.sheetFor(this.def.tileset);
    const sheet = info
      ? (this.scene.textures.get(info.tex).getSourceImage() as CanvasImageSource)
      : null;

    // 顶上 `sky_rows` 行留空（透明），由 LevelScene 在那条带上叠远景条，
    // 战斗地图因此有「炮台外的海面」而不是光秃秃的格子地。
    const skyRows = this.def.sky_rows ?? 0;
    this.groundData = layer.data;
    for (let y = Math.min(skyRows, rows); y < Math.min(rows, layer.data.length); y++) {
      for (let x = 0; x < Math.min(cols, layer.data[y].length); x++) {
        const tile = layer.data[y][x];
        if (!tile) continue;
        // 图集优先：拿到帧就不再画程序化材质，避免两套美术叠在一起。
        if (sheet && info && this.blitSheetTile(ctx, sheet, Number(tile), x, y, info.cols)) continue;
        const hex = this.def.tile_colors[String(tile)];
        if (!hex) continue;
        // 材质同样先查 `tile_styles` 再回落色阶（v3.22）：数据说它是水就是水，
        // 不必为了「这块蓝是浅滩」去调全局阈值（调了会牵动其它 8 张图）。
        const style = styleOfCell(this.def, layer.data, x, y) ?? tileStyleOfHex(hex);
        this.paintTile(ctx, x * TILE, y * TILE, hex, style);
      }
    }
    // 场景装饰画在地砖之上、人物之下。它只落进这张 canvas，**不碰 grid.solid**：
    // 篱笆/工棚看着像障碍，但登记碰撞就会让第一幕的空气墙问题回归。
    if (this.def.scene_decor === HUMEN_DECOR_ID) paintHumenDecor(ctx);
    // 残破化痕迹画在地砖之上、远景之下（远景条所在的那几行不沾血，免得船身上糊一片）
    if (this.def.battle_scars) this.paintScars(ctx, w, h, skyRows * TILE);
    tex.refresh();
    this.groundImg = markPixel(this.scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(DEPTH.ground));
  }

  /**
   * 战场残破化：在烘好的地面纹理上再叠一层「打烂了」的痕迹。
   *
   * 用户原话是「地板增加血迹尸骸，炮坑等，让地图很残破」——不开这个开关的地图
   * （村里、长廊、副本暗巷）一格都不加，所以它是按地图数据开关的，不是全局。
   * 全部用 24 色盘；用 `hash2` 造稳定伪随机，滚动时痕迹不会跳。
   */
  private paintScars(ctx: CanvasRenderingContext2D, w: number, h: number, topY: number): void {
    const rnd = (i: number): number => hash2(i * 131 + 7, i * 977 + 13);
    const spanY = Math.max(1, h - topY);
    const ink = cssOf(PALETTE.ink);
    const soil = cssOf(PALETTE.brownDeep);
    const soilLight = cssOf(PALETTE.brown);
    const blood = cssOf(PALETTE.redDark);
    /** 水面上不沾血、不摆尸——海是后压上来的，痕迹只应该出现在陆地上 */
    const dry = (x: number, y: number): boolean => !this.isSeaPixel(x, y);

    // ① 有正式贴花就用贴花（甲方给的 12 张：弹坑 / 血泊 / 尸骸 / 碎砖），否则退回程序化痕迹
    if (this.paintScarStickers(ctx, w, topY, spanY, ink, dry)) {
      this.paintRuin(ctx, w, topY);
      ctx.globalAlpha = 1;
      return;
    }

    // ① 弹坑：黑心 + 焦土圈 + 几粒飞溅
    for (let i = 0; i < 9; i++) {
      const x = 16 + rnd(i) * (w - 32);
      const y = topY + 28 + rnd(i + 40) * (spanY - 44);
      if (!dry(x, y)) continue;
      const r = 4 + rnd(i + 80) * 4;
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = soil;
      ctx.beginPath();
      ctx.ellipse(x, y, r + 1.5, r * 0.75 + 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.6, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = soilLight;
      for (let k = 0; k < 4; k++) {
        const a = rnd(i + k * 7) * Math.PI * 2;
        const d = r + 2 + rnd(i + k * 11) * 5;
        ctx.fillRect(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d * 0.7), 2, 1);
      }
    }

    // ② 血迹：不规则的暗红块 + 两点溅射（只用暗红，鲜红会像糖果）
    for (let i = 0; i < 10; i++) {
      const x = 16 + rnd(i + 300) * (w - 32);
      const y = topY + 24 + rnd(i + 340) * (spanY - 36);
      if (!dry(x, y)) continue;
      const r = 2 + rnd(i + 380) * 3;
      ctx.globalAlpha = 0.32;
      ctx.fillStyle = blood;
      ctx.beginPath();
      ctx.ellipse(x, y, r + 1, r * 0.55, rnd(i + 400) * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x + 1.5, y + 1, r * 0.7, r * 0.4, rnd(i + 420) * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.fillRect(Math.round(x + r + 2), Math.round(y - 1), 2, 1);
      ctx.fillRect(Math.round(x - r - 3), Math.round(y + 2), 1, 1);
    }

    // ③ 尸骸：躺倒的人形（血泊 + 躯干 + 头 + 一条伸出的腿），深色军服
    const body = cssOf(PALETTE.blue);
    const face = cssOf(PALETTE.cream);
    for (let i = 0; i < 3; i++) {
      const x = 34 + rnd(i + 500) * (w - 68);
      const y = topY + 44 + rnd(i + 540) * (spanY - 66);
      if (!dry(x, y)) continue;
      const flip = rnd(i + 580) > 0.5 ? 1 : -1;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = blood;
      ctx.beginPath();
      ctx.ellipse(x + flip * 2, y + 3, 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      // 先铺一圈深描边，躺着的号衣才读得出轮廓（深色躯干会和石台糊成一片）
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = ink;
      ctx.fillRect(Math.round(x - 8), Math.round(y - 4), 16, 7);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = body;
      ctx.fillRect(Math.round(x - 7), Math.round(y - 3), 14, 5);
      ctx.fillRect(Math.round(x + flip * 7), Math.round(y - 1), flip > 0 ? 6 : -6, 2);
      ctx.fillStyle = face;
      ctx.fillRect(Math.round(x - flip * 10) - 1, Math.round(y - 3), 4, 3);
      // 压在身上的一点暗影，读作「躺在地上」而不是浮着
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = ink;
      ctx.fillRect(Math.round(x - 7), Math.round(y + 2), 14, 1);
    }

    // ④ 碎木与碎石：短横条，压在痕迹上打散
    for (let i = 0; i < 24; i++) {
      const x = 10 + rnd(i + 700) * (w - 20);
      const y = topY + 20 + rnd(i + 740) * (spanY - 28);
      if (!dry(x, y)) continue;
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = i % 2 ? soilLight : cssOf(PALETTE.greyPlum);
      ctx.fillRect(Math.round(x), Math.round(y), 2 + Math.round(rnd(i + 780) * 3), 1);
    }
    ctx.globalAlpha = 1;

    this.paintRuin(ctx, w, topY);
  }

  /**
   * 用甲方给的 12 张贴花铺地面痕迹：0-2 弹坑、3-5 血泊、6-8 尸骸/残片、9-11 碎砖炮弹。
   *
   * 贴花是 2 倍像素（960×540 的画布规格），所以按 0.5 缩放进 480×256 的地面纹理。
   * 位置用 `hash2` 定死，滚动/重进关卡都在同一处，不会「血迹到处跑」。
   * 返回 false 表示贴图没加载（美术未到位），调用方退回程序化痕迹。
   */
  private paintScarStickers(
    ctx: CanvasRenderingContext2D,
    w: number,
    topY: number,
    spanY: number,
    ink: string,
    dry: (x: number, y: number) => boolean,
  ): boolean {
    const first = SCAR_TEX[0] as string;
    if (!this.scene.textures.exists(first)) return false;
    const rnd = (i: number): number => hash2(i * 197 + 23, i * 613 + 41);
    // 铺痕用**抖动网格**而不是纯随机：纯随机会在左半边堆成一坨，
    // 看着像「有人把贴纸撒在墙角」。6×3 个格子，每格最多放一件。
    const cellsX = 6;
    const cellsY = 3;
    const cellW = w / cellsX;
    const cellH = Math.max(1, spanY) / cellsY;
    const cells: Array<{ cx: number; cy: number }> = [];
    for (let gy = 0; gy < cellsY; gy++) {
      for (let gx = 0; gx < cellsX; gx++) {
        cells.push({ cx: gx, cy: gy });
      }
    }
    // 稳定洗牌（同一个 hash 决定顺序），保证每次进关卡痕迹位置一致
    cells.sort((a, b) => rnd(a.cx * 31 + a.cy * 7) - rnd(b.cx * 31 + b.cy * 7));
    // 每张的数量与尺寸：弹坑多但画小（原尺寸铺到 57px 宽，在 16px 地砖上像一口井），血泊中、尸骸少
    const plan: Array<{ range: [number, number]; count: number; scale: number }> = [
      { range: [0, 3], count: 5, scale: 0.44 },
      { range: [3, 6], count: 4, scale: 0.52 },
      { range: [6, 9], count: 3, scale: 0.6 },
      { range: [9, 12], count: 4, scale: 0.52 },
    ];
    let seed = 0;
    let cellAt = 0;
    for (const p of plan) {
      for (let k = 0; k < p.count; k++) {
        const key = SCAR_TEX[p.range[0] + (k % (p.range[1] - p.range[0]))] as string;
        if (!this.scene.textures.exists(key)) continue;
        const src = this.scene.textures.get(key).getSourceImage() as HTMLImageElement;
        const dw = Math.max(2, Math.round(src.width * p.scale));
        const dh = Math.max(2, Math.round(src.height * p.scale));
        const cell = cells[cellAt % cells.length];
        cellAt += 1;
        if (!cell) continue;
        // 在格子内抖一点，别排成整齐的方阵
        const x = cell.cx * cellW + 4 + rnd(seed) * Math.max(1, cellW - dw - 8);
        const y = topY + cell.cy * cellH + 6 + rnd(seed + 900) * Math.max(1, cellH - dh - 12);
        seed += 1;
        if (!dry(x + dw / 2, y + dh / 2)) continue;
        // 先在地上压一圈焦黑：贴花是贴在砖面上的，没有这层底会读成「摆在地上的物件」
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.ellipse(
          Math.round(x + dw / 2),
          Math.round(y + dh / 2 + 1),
          Math.max(3, Math.round(dw * 0.62)),
          Math.max(2, Math.round(dh * 0.5)),
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.globalAlpha = 0.92;
        ctx.drawImage(src, Math.round(x), Math.round(y), dw, dh);
        // 贴花下沿压一道极淡的影，避免像贴纸浮在地砖上
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = ink;
        ctx.fillRect(Math.round(x + 2), Math.round(y + dh - 1), Math.max(2, dw - 4), 1);
      }
    }
    ctx.globalAlpha = 1;
    return true;
  }

  /**
   * 这一格（格坐标）是不是水 —— 水面的唯一判定。
   *
   * 走 `core/tileStyle.ts → styleOfCell()`：先认地图的 `tile_styles` 覆盖，再回落到
   * 色阶。以前这里直接读 `tile_colors` 比色阶，于是「这块蓝其实是浅滩」在数据上
   * 说不出口（`tile_styles` 写了也没人读）。
   */
  isWaterAt(gx: number, gy: number): boolean {
    return styleOfCell(this.def, this.groundData, gx, gy) === 'sea';
  }

  /**
   * 这一格是不是「贴图上是实体边界、不能放开」——海或船舷（v3.29）。
   *
   * 走 `core/tileStyle.ts → isBlockingCell()`，和水面判定同源但多认 `hull`：
   * `keepSolid` 用它把甲板图那圈舷墙挡回来（贴图上是船帮，放开就能踩着走进海）。
   * 只用于「挡不挡人」；水边提示 / 落水打捞走 `isSeaAtWorld`，不要换成这个。
   */
  isBlockingTileAt(gx: number, gy: number): boolean {
    return this.blockingReasonAt(gx, gy) !== null;
  }

  /** 同 `isBlockingTileAt`，但带原因档，给 `keepSolid` / F2 叠层区分海与船帮 */
  blockingReasonAt(gx: number, gy: number): 'water' | 'hull' | null {
    return blockingReasonOfCell(this.def, this.groundData, gx, gy);
  }

  /** 这个像素点在地砖数据里是不是海（残破化痕迹只在陆地上画） */
  private isSeaPixel(x: number, y: number): boolean {
    return this.isWaterAt(Math.floor(x / TILE), Math.floor(y / TILE));
  }

  /**
   * 世界坐标是否落在**地图数据里那片原始海面**上。
   *
   * 和 `extraSolid` 的区别：原始海面只影响绘制，没进碰撞格，`isSolidAtWorld` 对它
   * 返回 false。所以敌人被击退到海里/地图外时得单独查这一条，否则没人发现他掉下去了
   * （甲方截图报的「小兵又被打出地图」）。
   */
  isSeaAtWorld(wx: number, wy: number): boolean {
    return this.isSeaPixel(wx, wy);
  }

  /**
   * 破烂的炮台：贴着地面第一行画一道塌了的胸墙，再摆两门炸坏的岸炮。
   *
   * 用户原话「也没有破烂的炮台」——之前战场只是一片石台，没有「这里是炮台」的证据。
   * 胸墙画在**碰撞墙所在的第一行**（那行玩家本来就上不去），所以不会挡住走位。
   */
  private paintRuin(ctx: CanvasRenderingContext2D, w: number, topY: number): void {
    const ink = cssOf(PALETTE.ink);
    const stone = cssOf(PALETTE.plumLight);
    const stoneD = cssOf(PALETTE.plumMid);
    const soil = cssOf(PALETTE.brownDeep);
    const rnd = (i: number): number => hash2(i * 37 + 11, i * 173 + 5);

    // 胸墙：8px 一块，随机塌口与高低差
    for (let x = 0; x < w; x += 8) {
      const i = x / 8;
      const fallen = rnd(i) < 0.34;
      const h = fallen ? 2 : 7 + Math.round(rnd(i + 90) * 5);
      // 墙顶压在 topY 上沿，塌口只留一小截残基
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = fallen ? stoneD : stone;
      ctx.fillRect(x, topY, 7, h);
      ctx.fillStyle = ink;
      ctx.fillRect(x, topY, 7, 1);
      ctx.globalAlpha = 0.35;
      ctx.fillRect(x + 1, topY + h - 1, 5, 1);
      // 砖缝
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = ink;
      ctx.fillRect(x + 3, topY + 1, 1, Math.max(1, h - 3));
      ctx.globalAlpha = 1;
      // 塌口下面堆碎砖
      if (fallen) {
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = soil;
        ctx.fillRect(x, topY + 2, 8, 2);
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = stoneD;
        ctx.fillRect(x + 1, topY + 2, 3, 1);
        ctx.fillRect(x + 5, topY + 3, 2, 1);
        ctx.globalAlpha = 1;
      }
    }

    // 两门炸坏的岸炮：歪倒的炮管 + 缺了半边的炮架
    for (const [cx, tilt] of [
      [112, 1],
      [312, -1],
    ] as const) {
      ctx.save();
      ctx.translate(cx, topY + 22);
      ctx.rotate(tilt * 0.22);
      // 炮管（深灰，前端开口）
      ctx.fillStyle = cssOf(PALETTE.plumDark);
      ctx.fillRect(-13, -3, 26, 5);
      ctx.fillStyle = ink;
      ctx.fillRect(-14, -4, 28, 1);
      ctx.fillRect(-14, 2, 28, 1);
      ctx.fillStyle = cssOf(PALETTE.ink);
      ctx.fillRect(11, -2, 3, 3);
      // 炮架残骸 + 一只轮子
      ctx.fillStyle = cssOf(PALETTE.brownDeep);
      ctx.fillRect(-6, 2, 10, 4);
      ctx.fillStyle = cssOf(PALETTE.brown);
      ctx.beginPath();
      ctx.arc(-9, 5, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(-9, 5, 4, 0, Math.PI * 2);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      // 炮位周围一圈焦黑
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(cx, topY + 16, 16, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /** 一格的材质绘制（16×16，全部 1~2px 硬边细节，不用渐变） */
  private paintTile(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    hex: string,
    style: TileStyle,
  ): void {
    const color = Phaser.Display.Color.HexStringToColor(hex).color;
    const base = cssOf(color);
    const dark = cssOf(darkerOf(color));
    const light = cssOf(lighterOf(color));

    ctx.fillStyle = base;
    ctx.fillRect(px, py, TILE, TILE);

    if (style === 'sea') {
      // 浪脊：两条错开的短线 + 顶上一点浪花
      ctx.fillStyle = light;
      ctx.fillRect(px + 2, py + 4, 6, 1);
      ctx.fillRect(px + 9, py + 9, 5, 1);
      ctx.fillStyle = cssOf(lighterOf(lighterOf(color)));
      ctx.fillRect(px + 1, py + 2, 2, 1);
      ctx.fillRect(px + 12, py + 6, 2, 1);
      ctx.fillStyle = dark;
      ctx.fillRect(px, py + TILE - 3, TILE, 1);
      return;
    }

    if (style === 'sand') {
      // 砂点：3 个小点，位置由格坐标决定
      ctx.fillStyle = dark;
      for (let i = 0; i < 3; i++) {
        const rx = Math.floor(hash2(px + i, py) * (TILE - 3)) + 1;
        const ry = Math.floor(hash2(px, py + i * 7) * (TILE - 3)) + 1;
        ctx.fillRect(px + rx, py + ry, 1, 1);
      }
      // 顶部高光只给一部分格子：每格都加会连成一张亮网格，像铺了瓷砖
      if (hash2(px, py) > 0.62) {
        ctx.fillStyle = light;
        ctx.fillRect(px, py, TILE, 1);
      }
      return;
    }

    if (style === 'stone') {
      // 砖缝：横缝 + 每层错开的竖缝
      ctx.fillStyle = dark;
      ctx.fillRect(px, py + 7, TILE, 1);
      ctx.fillRect(px, py + TILE - 1, TILE, 1);
      const off = (Math.floor(py / TILE) % 2) * 8;
      ctx.fillRect(px + ((4 + off) % TILE), py, 1, 7);
      ctx.fillRect(px + ((12 + off) % TILE), py + 8, 1, 7);
      // 顶部高光只给一部分砖面：每格都加会连成一张亮网格，整块地像贴了瓷砖
      if (hash2(px + 3, py + 1) > 0.55) {
        ctx.fillStyle = light;
        ctx.fillRect(px + 1, py + 1, TILE - 2, 1);
      }
      // 风化麻点：两三处暗斑，把大面积的砖面打散
      ctx.fillStyle = dark;
      for (let i = 0; i < 2; i++) {
        const rx = Math.floor(hash2(px + i * 5, py + 9) * (TILE - 4)) + 2;
        const ry = Math.floor(hash2(px + 9, py + i * 5) * 6) + 1;
        ctx.fillRect(px + rx, py + ry, 2, 1);
      }
      return;
    }

    if (style === 'wood') {
      // 木纹：三条板缝 + 一点节疤
      ctx.fillStyle = dark;
      ctx.fillRect(px, py + 4, TILE, 1);
      ctx.fillRect(px, py + 11, TILE, 1);
      ctx.fillStyle = light;
      ctx.fillRect(px + 3, py + 2, 5, 1);
      ctx.fillRect(px + 8, py + 7, 4, 1);
      return;
    }

    // 兜底：硬阴影（底/右压暗、左上提亮），与以前一致
    ctx.fillStyle = dark;
    ctx.fillRect(px, py + TILE - 2, TILE, 2);
    ctx.fillRect(px + TILE - 2, py, 2, TILE);
    ctx.fillStyle = light;
    ctx.fillRect(px, py, TILE, 1);
    ctx.fillRect(px, py, 1, TILE);
  }

  /** 前景层：数量少（墙头、屋檐），照旧用 Graphics 画 */
  private drawForeground(layer: MapLayer): void {
    for (let y = 0; y < layer.data.length; y++) {
      const row = layer.data[y];
      for (let x = 0; x < row.length; x++) {
        const tile = row[x];
        if (!tile) continue;
        const hex = this.def.tile_colors[String(tile)];
        if (!hex) continue;
        const color = Phaser.Display.Color.HexStringToColor(hex).color;
        const px = x * TILE;
        const py = y * TILE;
        this.decoGfx.fillStyle(color, 1);
        this.decoGfx.fillRect(px, py, TILE, TILE);
        this.decoGfx.fillStyle(darkerOf(color), 1);
        this.decoGfx.fillRect(px, py + TILE - 2, TILE, 2);
        this.decoGfx.fillRect(px + TILE - 2, py, 2, TILE);
        this.decoGfx.fillStyle(lighterOf(color), 1);
        this.decoGfx.fillRect(px, py, TILE, 1);
      }
    }
  }

  private markCollision(layer: MapLayer): void {
    for (let y = 0; y < layer.data.length && y < this.grid.rows; y++) {
      for (let x = 0; x < layer.data[y].length && x < this.grid.cols; x++) {
        if (layer.data[y][x]) this.grid.solid[y][x] = true;
      }
    }
  }

  /**
   * 额外禁区：海水这类「地形上可画、但不该站人」的格子。
   *
   * 之前海面只影响绘制与美术，碰撞只看 `grid.solid`，于是敌人被打退、
   * 玩家闪现都会进水，而且水里没有落脚点（甲方报的「敌人被打到海里就攻击不到」）。
   * 由 LevelScene 指向自己的 `isSeaAt`，这样船推进到哪、哪片就不通了。
   */
  extraSolid: ((wx: number, wy: number) => boolean) | null = null;

  /** 世界坐标是否撞墙 */
  isSolidAtWorld(wx: number, wy: number): boolean {
    if (this.extraSolid && this.extraSolid(wx, wy)) return true;
    const gx = Math.floor(wx / TILE);
    const gy = Math.floor(wy / TILE);
    return this.isSolidAtTile(gx, gy);
  }

  isSolidAtTile(gx: number, gy: number): boolean {
    if (gx < 0 || gy < 0 || gx >= this.grid.cols || gy >= this.grid.rows) return true;
    // 读**有效阻挡**而不是数据：见 `blockSolid` 的注释（v3.19 边框内随便走）。
    return this.blockSolid[gy][gx];
  }

  /** 这一格为什么挡人（`null` = 能走）。排查「看不见的墙」先问这个。 */
  blockReasonAtTile(gx: number, gy: number): BlockReason | null {
    if (gx < 0 || gy < 0 || gx >= this.grid.cols || gy >= this.grid.rows) return 'border';
    return this.reasons[gy]?.[gx] ?? null;
  }

  /**
   * 世界坐标上这一格挡不挡**飞行中的投射物**（v3.34）。
   *
   * 和 `isSolidAtWorld` 的区别只有一处、但很关键：`water` / `hull` / `sky` 挡人走位，
   * 却不挡子弹飞。甲午海战敌舰钉在右舷外的海面上，子弹必须从甲板飞过舷墙与水面
   * 才打得到它；旧判定把船帮当墙，子弹出膛即消失，只剩炮弹（范围结算）能命中。
   *
   * 这里不查 `extraSolid`（那是给「敌人落点」用的运行时禁区），只查挡人的实体墙。
   */
  projectileBlockedAtWorld(wx: number, wy: number): boolean {
    const gx = Math.floor(wx / TILE);
    const gy = Math.floor(wy / TILE);
    return blocksProjectile(this.blockReasonAtTile(gx, gy));
  }

  /**
   * F2 调试叠层：按**挡人原因**给格子上色，压在地面之上、角色之下。
   *
   * 为什么要有：甲方连着两轮报「看得见的路走不过去」，而判定分叉在
   * 「远景带 / 边框 / 水面 / 数据实心」四条规则里，光看画面分不出是哪条在生效。
   * 开一层色块：紫=边框、灰=远景带、蓝=水面、红=数据实心（开关关掉时）、
   * 棕=封口的孤格（内部本来实心但四周被水围死）。
   * 只在排查时开，别常显——它是纯覆盖层，会把美术全盖掉。
   */
  toggleBlockDebug(): boolean {
    if (this.blockDebug) {
      this.blockDebug.destroy();
      this.blockDebug = null;
      return false;
    }
    const g = this.scene.add.graphics().setDepth(DEPTH.ground + 1);
    const colorOf: Record<BlockReason, number> = {
      border: PALETTE.plumMid,
      sky: PALETTE.greyLight,
      water: PALETTE.indigo,
      hull: PALETTE.brownDark, // v3.29：船帮画成深棕，和贴图一致，别混进靛蓝水面
      data: PALETTE.redDark,
      pocket: PALETTE.brownDeep,
    };
    for (let y = 0; y < this.grid.rows; y++) {
      for (let x = 0; x < this.grid.cols; x++) {
        const reason = this.blockReasonAtTile(x, y);
        if (!reason) continue;
        g.fillStyle(colorOf[reason], 0.5);
        g.fillRect(x * TILE, y * TILE, TILE, TILE);
        // v3.22 补 1px 亮沿：靛蓝压深蓝海面（0.5 的 `indigo` 在 `act3_sea` 上几乎看不出
        // 色差），实拍图上「哪几格挡人」要靠轮廓才读得出来。只描边不改填充色相。
        g.lineStyle(1, PALETTE.paper, 0.5);
        g.strokeRect(x * TILE + 0.5, y * TILE + 0.5, TILE - 1, TILE - 1);
      }
    }
    this.blockDebug = g;
    return true;
  }

  /** F2 叠层是否开着（探针据此断言开关真的生效） */
  get blockDebugOn(): boolean {
    return !!this.blockDebug;
  }

  /** 这张图封掉了几个「走不到的孤格」（探针/日志用） */
  get pocketsSealed(): number {
    return this.sealedPockets;
  }

  get pixelWidth(): number {
    return this.def.width * TILE;
  }

  get pixelHeight(): number {
    return this.def.height * TILE;
  }

  triggersInWorld(): { trigger: MapTrigger; rect: Phaser.Geom.Rectangle }[] {
    return this.def.triggers.map((t) => ({
      trigger: t,
      rect: new Phaser.Geom.Rectangle(t.x * TILE, t.y * TILE, t.w * TILE, t.h * TILE),
    }));
  }

  destroy(): void {
    this.groundImg?.destroy();
    this.groundImg = null;
    if (this.groundKey) {
      this.scene.textures.remove(this.groundKey);
      this.groundKey = null;
    }
    this.decoGfx.destroy();
    // F2 叠层是 Graphics（不是纹理），场景切换时必须自己销毁，否则会留在新地图上
    this.blockDebug?.destroy();
    this.blockDebug = null;
  }
}