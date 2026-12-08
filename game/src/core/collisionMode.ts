/**
 * 「只留边框」的阻挡网格 —— v3.19 起，甲方口径变成「边框内随便走」。
 *
 * 两轮反馈的完整链路（别把结论搞反）：
 *   1. 第一轮只报「看得见竹子却撞得住」——那是 19 格伪装格（`tileset.json` 里
 *      `collidable=false` 的竹丛被整条植被带封死），当时只清了那 19 格。
 *   2. 第二轮甲方直接指着碰撞图说「把这些墙全去掉，所有地图的」——房子、城墙、
 *      护城河、舷墙一律不再挡人，只保留最外圈那一行/列。
 *
 * **为什么不是把 JSON 里的碰撞数据清零**：`MapRenderer.paintWalls()` 对老地图
 * （`tileset: placeholder`，第一幕的林则徐村道 / 第二幕战场 / 三个副本）是**拿碰撞层
 * 当墙皮来源**的——数据一清零，整片墙会跟着从画面上消失，村子与战场会变成一块空地。
 * 所以这里只生成一张**并行的阻挡网格**，数据一个字节都不动：画面照旧，只是不再挡人。
 * 想整体恢复原样，把 `constants.ts → COLLISION_BORDER_ONLY` 改回 `false` 就行。
 *
 * 三条**不是墙**的例外，必须照旧挡着：
 *   · 边框格按数据原样保留 —— `act2a` / `dg01` / `dg03` 左右本来留了开口（河岸、码头），
 *     硬封会凭空长出一道看不见的墙。玩家也走不出画面：越界坐标在
 *     `MapRenderer.isSolidAtTile()` 里恒返回 `true`。
 *   · 顶部 `sky_rows` 那几行（战场/海战图的远景带）**不画地砖**，清了碰撞角色会
 *     踩在天空与远海上——那不是「能走」，那是穿帮。
 *   · **水面（v3.20）**：深海 / 浪脊 / 护城河 / 村道水渠 / 码头水面照旧不可走。
 *     这批格子跟「看不见的墙」不是一回事——水是画得明明白白的「不能走」，
 *     放开之后玩家会踩着浪走到天京护城河、海战图直接走到船外海面上。
 *     判定不用在这里写死瓦片表：调用方传 `keepSolid`（`MapRenderer` 传
 *     `isSeaPixel`，即 24 色盘里 b−r≥60 且 b−g≥20 的那一档）。
 *     注意它们**本来就在数据里是实心**，这里只是不跟着「边框内随便走」一起放开。
 */
export function borderOnlySolid(
  solid: boolean[][],
  keepTopRows = 0,
  keepSolid?: KeepSolid,
): boolean[][] {
  // 判定本体只有 `blockReasonAt()` 一处，这里只负责「reason 非空即挡人」。
  // 以前这里另写了一遍三段 if，改一条规则要同步两处——F2 叠层上色和实际撞墙
  // 对不上的 bug 就是这么来的。
  return solid.map((row, y) => row.map((_, x) => blockReasonAt(solid, keepTopRows, keepSolid, x, y) !== null));
}

/**
 * 一格为什么挡人 —— 五档，用来把「判定」与「解释」拧成同一份真值。
 *
 *   sky    远景带（`sky_rows` 那几行，不画地面）
 *   border 最外圈边框（按数据原样，允许河岸/码头的天然开口）
 *   water  水面（画得明明白白的「不能走」）
 *   data   开关关掉时的「数据里就是实心」（`COLLISION_BORDER_ONLY = false`）
 *   pocket 内部本来实心、又被水围死的孤格（v3.22 封口，见 `sealPockets()`）
 *
 * 玩家撞到看不见的东西时，先问这一格是哪一档，比对着三段 if 猜快得多；
 * F2 调试叠层就是按这几档上色的（见 `MapRenderer.toggleBlockDebug()`）。
 */
export type BlockReason = 'sky' | 'border' | 'water' | 'hull' | 'data' | 'pocket';

/**
 * 这一档挡不挡飞行中的投射物（v3.34）。
 *
 * 挡人的规则（`blockReasonAt`）里 `water` / `hull` / `sky` 是「不能走」：水面是明摆着
 * 不能踩的，舷墙是船帮，远景带不画地砖。但它们**不该挡子弹**——甲午海战的吉野号
 * 钉在右舷外的海面上，中间隔着舷墙与水面，玩家子弹从甲板出手第一帧就撞墙消失，
 * 于是「只有炮弹打得中」（炮走 `planCannonShot` 范围结算，不飞弹道）。
 *
 * 只让真正的实体墙挡子弹：`border`（越界 / 最外圈）、`data`（数据实心）、`pocket`
 * （被水围死的孤格）。水面 / 船舷 / 天空放子弹飞过去，打到船上的敌人。
 */
export function blocksProjectile(reason: BlockReason | null): boolean {
  return reason === 'border' || reason === 'data' || reason === 'pocket';
}

/**
 * `keepSolid` 谓词可以返回 `true`（沿用旧的「当水记」）或直接给一个原因档。
 * v3.29 起舷墙用 `'hull'`，让 F2 叠层把船帮和水面分开上色——贴图上是深棕船体，
 * 调试层就不该画成靛蓝海水。
 */
export type KeepSolid = ((x: number, y: number) => boolean | BlockReason | null) | undefined;

/**
 * 单格判定本体 —— `borderOnlySolid()` / `reasonGrid()` / F2 叠层共用这一条。
 *
 * 顺序即优先级：远景带 → 数据不实心（直接放行）→ 边框 → 水面 → 其余放行。
 * 远景带必须先判，否则那几行会被边框规则顺手接管（结果一样，但原因会报错）；
 * 「数据不实心」必须在水面前面，否则会把本来能走的水边浅滩判成墙。
 */
export function blockReasonAt(
  solid: boolean[][],
  skyRows: number,
  keepSolid: KeepSolid,
  x: number,
  y: number,
): BlockReason | null {
  const row = solid[y];
  if (!row) return 'border';
  if (x < 0 || x >= row.length) return 'border';
  const v = row[x];
  if (y < skyRows) return v ? 'sky' : null;
  if (!v) return null;
  if (y === 0 || y === solid.length - 1 || x === 0 || x === row.length - 1) return 'border';
  if (!keepSolid) return null;
  const kept = keepSolid(x, y);
  if (!kept) return null;
  return kept === true ? 'water' : kept;
}

/**
 * 有效阻挡网格：`on` 为真时套「只留边框 + 水面」，否则原样返回（同一个引用）。
 *
 * 单独抽出来是为了 `MapRenderer` 里那一行读起来像一句人话，
 * 也方便测试直接用真实地图数据跑一遍「内部一格实心都没有」。
 */
export function blockingGrid(
  solid: boolean[][],
  on: boolean,
  keepTopRows = 0,
  keepSolid?: KeepSolid,
): boolean[][] {
  return on ? borderOnlySolid(solid, keepTopRows, keepSolid) : solid;
}

/**
 * 「每个格子为什么挡人」的整张表（`null` = 能走）。开关关掉时数据实心的格子记 `data`。
 *
 * 调试用：`blockSolid` 只回答「挡不挡」，这张表回答「凭哪条规则挡」。
 * 两者必须严格一致（同一格 `reason !== null` 当且仅当 `blockSolid` 为真），
 * `tests/mapEdge.test.ts` 逐格核这一条——不一致就说明有人偷偷在别处改了判定。
 */
export function reasonGrid(
  solid: boolean[][],
  on: boolean,
  keepTopRows = 0,
  keepSolid?: KeepSolid,
): (BlockReason | null)[][] {
  return solid.map((row, y) =>
    row.map((v, x) => {
      if (!on) return v ? 'data' : null;
      return blockReasonAt(solid, keepTopRows, keepSolid, x, y);
    }),
  );
}

/**
 * 把「放开了但走不到」的格子封回去（v3.22）。
 *
 * 现实问题：海战图 `(25,6)` 那个褐色货箱、`(27,11)` 那块灰木板，数据里本来就是
 * 实心，四周全是水。「边框内随便走」把它们也放开了，于是网格里多出两格
 * **永远走不到的可站格**——玩家看不见，敌人也不会去，只是让「所有可走格都
 * 必须能从出生点走到」这条审计永远红着。
 *
 * 判据就一句：**数据本来是实心、被我们放开、又从出生点走不到 → 继续当实心**。
 * 反过来，数据本来就是「可走」的格子**永远不封**——那是地图数据自己的孤岛，
 * 得让测试报出来去改图，不能靠运行时悄悄封掉遮住问题。
 *
 * 从出生点做一次四邻接洪泛（30×16 的图，开销可以忽略），顺带把原因记成 `pocket`，
 * F2 叠层上能直接看到「这几格是被封口封回去的」。
 */
export function sealPockets(
  dataSolid: boolean[][],
  reasons: (BlockReason | null)[][],
  spawn: { x: number; y: number },
): { reasons: (BlockReason | null)[][]; sealed: number } {
  const rows = reasons.length;
  if (rows === 0) return { reasons, sealed: 0 };
  const cols = reasons[0].length;
  const seen: boolean[][] = reasons.map((row) => row.map(() => false));
  const stack: [number, number][] = [];
  const sx = Math.floor(spawn.x);
  const sy = Math.floor(spawn.y);
  if (sy >= 0 && sy < rows && sx >= 0 && sx < cols && !reasons[sy][sx]) {
    seen[sy][sx] = true;
    stack.push([sx, sy]);
  }
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [number, number];
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (seen[ny][nx] || reasons[ny][nx]) continue;
      seen[ny][nx] = true;
      stack.push([nx, ny]);
    }
  }
  let sealed = 0;
  const out = reasons.map((row, y) =>
    row.map((reason, x) => {
      if (reason || seen[y][x]) return reason;
      if (!dataSolid[y]?.[x]) return reason;
      sealed += 1;
      return 'pocket' as BlockReason;
    }),
  );
  return { reasons: out, sealed };
}

/** 一次算好的运行时阻挡：布尔网格 + 逐格原因 + 封掉的孤格数 */
export interface BlockingResult {
  block: boolean[][];
  reasons: (BlockReason | null)[][];
  sealed: number;
}

/**
 * 运行时阻挡的唯一装配点（v3.22）：`reasonGrid()` 定原因 → `sealPockets()` 封孤格
 * → 布尔网格由原因投影而来。
 *
 * **除了这里，别再在别处把「挡不挡」算一遍**：v3.19→v3.20 期间
 * `borderOnlySolid` 与 `isSeaPixel` 各写了一套阈值，结果测试说水、游戏说陆地。
 */
export function buildBlocking(
  solid: boolean[][],
  on: boolean,
  keepTopRows: number,
  keepSolid: KeepSolid,
  spawn: { x: number; y: number },
): BlockingResult {
  const raw = reasonGrid(solid, on, keepTopRows, keepSolid);
  const { reasons, sealed } = on ? sealPockets(solid, raw, spawn) : { reasons: raw, sealed: 0 };
  return { block: reasons.map((row) => row.map((r) => r !== null)), reasons, sealed };
}
