# public/data/ —— 内容数据地图

> 整个游戏的内容都在这里，**改内容不用改代码**。但数据之间有引用关系，写错一个 id 会让某个节点不可通关——所以这份文件按「谁引用谁」写，并列出 `tests/data.test.ts` 已经替你挡住的检查项。
> 字段级 schema 见 `src/core/types.ts`（与设计书 5.2 节一一对应）；骨架清单用 `node tools/map_repo.mjs .` 生成。

## 一、文件总览

| 路径 | 内容 | 数量 | 主键 |
| --- | --- | --- | --- |
| `index.json` | 游戏索引：章列表与每章已实现的 `acts`（本期只有 ch00，五幕都已完成；旧字段 `acts_planned` 已删除） | 1 章 | `chapters[].id` |
| `config.json` | **数值唯一真相**：经验曲线、HP/攻/防公式、伤害与闪避、**`damage.player_damage_mult`（我方出手总体倍率）**、等级系数、4 把武器、敌人档位（含 Boss HP）、10 条词条、品质倍率、知识加成、战斗反馈、UI、**`ui.portraits`（说话人 → 立绘路径）**、**`enemy_volley`（v3.38 敌方弹幕密度：发数 / 间隔 / 伤害折算 / 弹速）** | — | `weapons[].id` `affixes[].id` |
| `chapters/ch00.json` | 章节元数据：名称、年代、主角链、长廊地图、完成度权重 | 1 | `id` |
| `acts/ch00_act1.json` `acts/ch00_act2.json` `acts/ch00_act3.json` `acts/ch00_act4.json` `acts/ch00_act5.json` | 幕定义：`events[]` `nodes[]` `map_refs[]` 顺序、原型（主/次）、首通奖励、`exp_base`、**`year_label`（长廊年代石柱）**、**`dynasty_after`（通关后国运落在几）** | 5 | `id` |
| `nodes/nodes_ch00.json` | 节点（关卡内的一次挑战）：`type` = explore/combat/cutscene/choice/escort/management + `params` | 20 | `id` |
| `events/events_ch00.json` | 历史事件卡（图鉴条目 + 关卡题材）：时间、地点、人物、文献、结果、五要素核对 | 21 | `id` |
| `knowledge/knowledge_all.json` | 知识卡：摘要/详解/出处/标签/**`links`（因果边，图谱玩法就靠它，只能指向事件卡 id）** | 22 | `id` |
| `enemies/enemies_ch00.json` | 敌人：`tier` `hp_base` `atk_base` `def_base` `spd` `ai_params`（`attack_cooldown_ms` = 出手间隔）、`boss_phases`、**`final_strike`（Boss 半血剧情杀）**、`color` `size`、**`ship_art`（`body:'ship'` 时选 6 帧贴图集：`steamfrigate` 第一幕英舰 / `yoshino` 第三幕日舰吉野号；缺省回落英舰帧）** | 24 | `id` |
| `equipment/items_base.json` | 装备模板：`slot` `quality` `stat` `base_value` `quality_multiplier` `source`，武器模板可选 `weapon_ref`（指向 `config.json.weapons`，进关卡真的换武器；见 `design/03_systems.md` 4.3.7） | 16 | `id` |
| `equipment/drops.json` | 掉落规则：按来源类型的掉率、部位权重、品质权重；`pity` 保底参数 | 5 条规则 | `rules[].source_type` |
| `dungeons/dungeons.json` | 副本：波次（`waves[]`）、Boss、`quality_weights`、`unique_drop`、`unlock_act` | 3 | `id` |
| `maps/map_ch00_act1a.json` `maps/map_ch00_act1b.json` `maps/map_ch00_act2a.json` `maps/map_ch00_act2b.json` `maps/map_ch00_tp_village.json` `maps/map_ch00_tp_city.json` `maps/map_ch00_tp_battlefield.json` `maps/map_ch00_act3_sea.json` `maps/map_ch00_act3_factory.json` `maps/map_ch00_act4_beijing.json` `maps/map_ch00_act5_wuchang.json` `maps/map_dg01_alley.json` `maps/map_dg02_bandit.json` `maps/map_dg03_dock.json` | 瓦片地图：`width/height` `tileset` `tile_colors` `spawn` `layers[]` `objects[]` `triggers[]`（清单见第六节）。`map_ch00_act2a/b` 自 v1.1 起保留为回退素材、不再被引用；**第三～五幕的三张陆地地图是 v2.2 新做的 `tp_late_qing`**，不再复用第二幕的太平天国天京城 | 14 张 | `id` |
| `quiz/quiz_ch00.json` | 章末题库：题干/选项/答案/解析/`knowledge_ref` | 22 题（抽 5） | `pool[].id` |
| `dialogues/dlg_ch00.json` | 对话块 + NPC 表 | 48 块 | `dialogues[].id` |

> **美术资源不在这张表里**：图片放 `public/art/`（`ship/` 舰船帧、`props/` 地图物件、`portrait_*.png` 立绘），
> 路径登记在两处——立绘在 `config.json → ui.portraits`（说话人 id → 文件，v2.2 起共 32 人（除旁白外每位 NPC 都有）），舰船/箱子在 `src/core/constants.ts` 的 `ART`。
> `ui.portraits` 是立绘的**唯一登记处**：`systems/DialogueBox.ts` 只把这里的路径交给 DOM 的 `#dom-dlg-portrait`（canvas 上的图会被半透明对白底板压暗，所以不在 canvas 画）。
> `tests/art.test.ts` 会拿磁盘上的 `art/portrait_*.png` 与这张登记表**互相**校验（多一张、少一张、文件名与说话人 id 不一致都红），并检查尺寸统一 96×112。
> 加一位说话人：① 用 `tools/gen_portraits.py` 的 AI 后处理链出一张 96×112 RGBA 立绘（`tools/_gen_portraits/_<id>_*.png` → 抠底/裁水印/降采样），② 在这里加一条 `"<speaker>": "art/portrait_<speaker>.png"`，③ 对白数据里 `speaker` 用同一个 id。**`gen_portraits.py` 的旧版几何色块生成器（v1.9.0）已作废**：重跑旧逻辑会把 v2.2 的精细渐变立绘覆盖回 16 色占位图。
> **三套瓦片集**：`tp_act2`（太平天国 36 块）/ `tp_sea`（黄海海战 24 块）/ `tp_late_qing`（洋务及之后 36 块：青砖巷、灰瓦门楼、机器厂房、近代街景）。第三～五幕的 `map_refs` 与节点 `map_ref` 一律指向新图，判据在 `tests/lateQingMap.test.ts`。

## 二、包装形状（**最容易踩的坑**）

有的文件是裸对象，有的把数组包了一层。测试里 `JSON.parse` 后取错层级，断言会静默跳过或直接抛错（本项目已经踩过一次）：

```js
index.json         → 裸对象            { version, chapters: [...] }
chapters/ch00.json → 裸对象
acts/*.json        → 裸对象（自带 events/nodes 数组）
config.json        → 裸对象
maps/*.json        → 裸对象
nodes/*.json       → { nodes: [...] }
events/*.json      → { events: [...] }
knowledge/*.json   → { cards: [...] }
enemies/*.json     → { enemies: [...] }
items_base.json    → { items: [...] }
dungeons.json      → { dungeons: [...] }
quiz_ch00.json     → 裸对象，题库在 pool: [...]
dlg_ch00.json      → { dialogues: [...], npcs: [...] }
```

## 三、引用关系（写数据时按这张图查）

```
index.chapters[].acts ──▶ acts[].id
index.chapters[].quiz_id ──▶ quiz 文件
acts[].nodes ──▶ nodes[].id
acts[].events ──▶ events[].id
acts[].map_refs ──▶ maps[].id

nodes[].event_id      ──▶ events[].id
nodes[].dialogue_ref  ──▶ dialogues[].id
nodes[].enemy_ref     ──▶ enemies[].id
nodes[].map_ref       ──▶ maps[].id

events[].knowledge_id ──▶ knowledge[].id
knowledge[].links     ──▶ events[].id      ← 图谱的因果边（不是知识卡 id！）
quiz.pool[].knowledge_ref ──▶ knowledge[].id

dungeons[].map_ref     ──▶ maps[].id
dungeons[].boss        ──▶ enemies[].id
dungeons[].waves[].spawns[].enemy ──▶ enemies[].id
dungeons[].unique_drop ──▶ items_base[].id
dungeons[].unlock_act  ──▶ index.chapters[0].acts 里真实存在的幕 id
```

## 四、编码与格式纪律

- **UTF-8，不能带 BOM。** 测试用 `readFileSync(p,'utf8')` + `JSON.parse`，BOM 会让它直接 `SyntaxError: Unexpected token '﻿'`。PowerShell 的 `Set-Content -Encoding UTF8` 会写 BOM——**改数据请用 Python（`encoding='utf-8'`）或写字节**。
- 文件是 CRLF、2 空格缩进、`links` 等短数组会折行。用字符串 `Replace` 批量改容易匹配不上，宁可正则捕获缩进再重建（踩过）。
- id 一律 `snake_case` 带语义前缀：`ev_`（事件）/`nd_`（节点）/`en_`（敌人）/`eq_`（装备）/`kc_`（知识卡）/`dg_`（副本）/`map_`/`dlg_`/`qz_`/`af_`（词条）。

## 五、已经替你挡住的检查（改完数据必跑 `pnpm test`）

**`tests/data.test.ts` —— 引用与可达性**

- 所有跨文件引用都存在（上表每条箭头）；索引里每一幕都有幕定义文件，幕的 `nodes` 与节点表双向一致，每个节点都属于本幕的事件卡。
- 事件卡五要素齐全；每个事件卡都有对应知识卡；知识卡正文与出处齐全；隐藏事件卡确实标了 `hidden`。
- 敌人：Boss 阶段区间**连续覆盖 100%→0%** 且招式名合法；普通敌人 `ai_params` 在合理范围；按行为分类检查射程与前摇搭配；Boss 基准 HP 与设计书一致。
- 对话：每行 ≤3 行 ×18 字（对话框容量），说话人都在 `npcs` 表里。
- 地图：所有 `tile_colors` 都有定义、出生点不在实心格；**可交互物本身或四邻可达**（BFS）；护送地图右端可达；战斗节点至少有一个可用敌人出生点；通用「右侧 55% 之后有可站立出生格」（`minCol = floor(cols*0.55)`，需 `!solid[y][col] && !solid[y+1][col]`）。
- 地图：**非探索关不得残留第一幕鸦片箱**——`kind:'pickup', payload:'crate'` 只允许出现在被 `crate_target>0` 的 explore 节点引用的地图上；`map_ch00_tp_*` 三图不允许任何 `pickup`。这条来自真机截图反馈「太平天国地图上还有鸦片箱」，引擎侧 `LevelScene.startNode()` 另有非探索模式自动隐藏 pickup 的兜底。
- 地图：**可交互物不能摆在虚拟按键底下**——单屏地图（`width*16 ≤ 480` 且 `height*16 ≤ 256`）不滚动，世界坐标即屏幕坐标，物件圆心离 `CONTROL_LAYOUT` 里每个按键圆心必须 ≥ `r + CONTROL_HIT_PAD`。这条来自玩家反馈「第八个鸦片找不到」：两个箱子正好压在「攻」「技」按钮下面，既看不见也点不到。
- 副本：`quality_weights` 三档键恰为 `blue/purple/white`、非负、`white > 0`（否则保底扣不动）、`purple > 0`、**和为 100**；`waves` 2—5；`unlock_act` 是本章已实现的幕；Boss/副 Boss 存在；`unique_drop` 存在且全局唯一。

**`tests/graph.test.ts` —— 图谱真实数据校对**

- 事件卡与知识卡一一对应；`links` **无自指**、**无悬空**；每条边两端真实存在、键集合无重复；边数 ≥3；**不出现孤岛**（所有连边节点同属一个脉络）。

**`tests/quiz.test.ts` —— 题库**

- 题量 ≥12（抽 5 还有余量）、题干/选项/解释/知识卡齐全、题号唯一、正确答案不集中在同一个位置。

## 六、地图清单（都由脚本生成，不要手写）

| 地图 | 用途 | 生成脚本 |
| --- | --- | --- |
| `maps/map_ch00_act1a.json` | 第一幕 · 虎门海滩（探索、搬箱、销烟池、NPC） | `tools/gen_maps.py` |
| `maps/map_ch00_act1b.json` | 第一幕 · 威远炮台（战斗、三波 + Boss） | `tools/gen_maps.py` |
| `maps/map_ch00_act2a.json` | 第二幕 · 金田村山地（护送走廊，从走到右） | `tools/gen_maps_act2.py` |
| `maps/map_ch00_act2b.json` | 第二幕 · 天京城（经营模块背景，角色冻结） | `tools/gen_maps_act2.py` |
| `maps/map_dg01_alley.json` | 副本「租界暗巷」（上下砖墙夹出的窄巷） | `tools/gen_maps_dungeon.py` |
| `maps/map_dg02_bandit.json` | 副本「广州城外匪寨」（寨门广场 + 高台） | `tools/gen_maps_dungeon.py` |
| `maps/map_dg03_dock.json` | 副本「沪上码头」（空地 + 货箱堆 + 吊机） | `tools/gen_maps_dungeon.py` |
| `maps/map_ch00_tp_village.json` | 太平天国专题 · 村落「金田村」（战斗，`nd_1851_jintian_uprising` 第一幕） | `tools/gen_taiping_tilemap.py` |
| `maps/map_ch00_tp_city.json` | 太平天国专题 · 城池「天京城」（战斗，天京事变 ①②③ 三场共用） | `tools/gen_taiping_tilemap.py` |
| `maps/map_ch00_tp_battlefield.json` | 太平天国专题 · 战场「天京城墙夜战」（Boss 战，`sky_rows=4` + `battle_scars`）；已接入 `nd_1864_tianjing_fall` | `tools/gen_taiping_tilemap.py` |
| `maps/map_ch00_act3_sea.json` | 海战专题 · 「黄海 · 大东沟海面」（Boss 战，`tp_sea` 图集 + `sky_rows=4` + `boss_anchor`）；已接入 `nd_1894_jiawu_battle` | `tools/gen_sea_map.py` |

> 上面三张是 `tp_act2` 图块集的**太平天国专题地图**：自 v1.1 起已登记进第二幕三个节点的
> `map_ref` 与 `acts/ch00_act2.json` 的 `map_refs`，是线上正在跑的关卡地图。
> 规格见 `design/12_taiping_tilemap_spec.md`，四层编辑源与 36 张瓦片在 `public/art/tiles/tp/`。
> 三张图的 `tileset` 字段是 `tp_act2`（旧图仍是 `placeholder`，渲染器按该字段切换图集绘制）。
>
> **海战图（`map_ch00_act3_sea.json`）是第二套图集，不是 `tp_act2`**：它的 `tileset` 是 `tp_sea`，
> 瓦片在 `public/art/tiles/sea/`（24 块：海面 / 甲板 / 舷墙 / 舰炮 / 沉船），由 `tools/gen_sea_tiles.py` 生成。
> 可走区只有中间一条甲板（col 4..19 × row 6..12），四周与上下都是不可走的海面；
> `boss_anchor` 把吉野号钉在右舷外，保证玩家近战 60px 够得着它（默认的右端 −100px 会让它飘在 90 多像素外）。第三幕海战节点 `nd_1894_jiawu_battle` 还带 `ship_duel`：双舰对照卡（五项实力对比）/ 逐阶段交锋 / 致远撞向吉野的撞舰收尾，全部数据驱动。`ship_duel.finale.charge_ms`（v3.36）控制撞击冲刺时长（2600ms，旧版写死 900ms 太快）；`ship_duel.finale.barrage` 是起航前的全屏齐射剧情杀：`hp_mult=3`、`warn_ms=1800`、`hold_ms=1100`，文案与伤害数字都由场景读这段配置演出。
> **v1.2**：`objects[]` 只放 `kind:'prop'` 静态布景，禁止第一幕的 `pickup/crate` 鸦片箱；
> 装饰层也不再摆放 `tp_deco_crate` 木箱瓦片。生成器与 `tests/data.test.ts` 双重断言。

**静态布景（`kind:'prop'` + `payload` = `SUNNY_PROPS` 里的道具名）**：act1b / act2a / act2b / dg01 四张图上有
`rock / skulls / spikeSkull / spikes` 这几件，由 `art_ref/place_sunny_props.py` 落进 JSON（不在 `tools/`，因为它是
美术导入脚本的配套，见 `art_ref/art_credits.json`）。摆位规则写在脚本里，三条都是踩着坑改出来的：

- **只摆「墙顶」或「非海平地」，且要贴地**。地毯式扫全图会出两种怪图：① 图里有横贯全宽的边界行列，按列扫会**全落在同一行**；
  ② 碰撞层里大片的空地其实是空气，立起来的石堆会飘在空中。
- **`bush`（亮绿灌木）不进布景**：它是这批素材里饱和度最高的一件，压在紫灰砖地上是全屏最跳的色块，甲方看过直接要求全部去掉。
  贴图仍留在 `SUNNY_PROPS` 表里（删表项要连带改测试与文件），只是摆位脚本的 `order` 循环不用它；想恢复就往 `order` 里加。
- **第一幕（act1a / act1b）除了边界不留空气墙**（甲方原话：「除了边界全去掉」）。这两张图的碰撞层现在只有一圈边：
  act1a 是顶部 4 行（海 3 行 + 湿沙带）+ 底行 + 左右两列，act1b 是整圈 1 格。`tests/art.test.ts` 有一条断言锁着这件事
  （内部任何一格非 0 就红），改 `tools/gen_maps.py` 时别再把「看起来像礁石/柱子/远景」的格子写成实心——
  `MapRenderer.paintWalls()` 会给它们画上石墙色，玩家撞上去就是撞隐形墙。
- 布景**只画不登记**（不进 `worldObjects`、不进 `extraSolid`），所以 `tests/data.test.ts` 的「可交互物不能压虚拟按键」对它们不生效——
  但 `tests/art.test.ts` 会检查每个布景 `payload` 都在 `SUNNY_PROPS` 表里（写错名字运行时只会留一条 `console.warn`，截图看不出来）。
- **第一幕的围观百姓已去掉**（甲方 m01249）。`door_0..4` 那套 `kind:'prop'` + payload 判别式还在 `LevelScene.spawnCrowd` 里，
  但 `spawnWorldObject` 已经不再调用它，地图数据里也没有 `door_N` 条目了。想放回来：往 JSON 里加 `{"kind":"prop","payload":"door_2"}`
  再把 `spawnWorldObject` 里那两行分支恢复。**注意人群会挡路**（它往 `extraSolid` 登记格子），加回来要重跑可达性测试。

## 七、加内容的配方

- **加一个事件 + 节点**：`events` 加事件卡 → `knowledge` 加对应知识卡（并让它的 `links` 指向已有事件，避免孤岛）→ `nodes` 加节点（`event_id` 指过去）→ `acts[].nodes` 插入顺序 → 若涉及新地图就加 `maps/map_*.json`。
- **加一件装备**：`items_base.json` 加模板（`quality` 决定能否带词条：只有 `purple` 会 roll 词条）→ `drops.json` 加进对应 `quality_weights`/`slot_weights`，或直接挂某个副本的 `unique_drop`。**若是武器**：再加可选 `weapon_ref`，且必须指向 `config.json.weapons` 里真实存在的 id（`tests/data.test.ts` 会拦拼错），否则它仍只是个 +ATK 数字挂件。
- **加一个敌人**：`enemies_ch00.json` 加条目，`ai_params` 决定行为（不为单个敌人写新 AI）；远程需要 `tier:'ranged'` + `projectile` 且前摇 ≥550ms；Boss 用 `boss_phases`。**近战兵的 `attack_range` 必须 ≤ `presenceOf(tier).attackReach + 8`**（杂鱼 30 / 正规兵 34 / 精英 44）——清军马队曾写 200，结果在 173px 外就进 `windup` 站桩空挥（v3.37）；想让它冲锋就调高 `spd`、压低 `attack_range`，别把射程写长。**v3.38 敌方弹幕密度**：一次发几发 / 横向间隔 / 每发伤害折算 / 弹速只在 `config.json → enemy_volley` 配（默认双发 7px / 0.72 倍 / 170px/s），`LevelScene.spawnEnemyProjectile()` 不许写死 170；清军鸟枪兵 `en_qing_rifleman` 是给金田 / 戊戌 / 武昌补的远程弹幕来源，贴图走 `xiang_rifle`，别再只给虎门和天京刷远程兵。
- **加一个副本**：`dungeons.json` 加定义 → 新地图（右侧留出生格）→ `unlock_act` 指向已实现的幕。
- **加数值平衡**：改 `config.json`（不用动代码），但设计书 4.4 / 4.3 的表格也要同步，否则 `tests/balance.test.ts` 会红。
- **加一章（本期不做）**：`index.json` 加 chapter、`chapters/` 加章定义、`acts/` 加幕、各文件按 `chXX` 命名——工程侧没有为下一章预留字段，`acts_planned` 已经删了。

### 「打不过才是史实」那套数值（甲方 m01507）

第一幕虎门之战被故意调成了**打不赢**，玩家要活的不是胜利，是亲眼看它怎么输。四处开关：

| 位置 | 作用 | 现用值 |
| --- | --- | --- |
| `config.json → damage.player_damage_mult` | 我方出手的总倍率，乘在 `LevelScene` 的三条出手路径上（远程、近战、弹道） | `0.5` |
| `enemies_ch00.json → 敌兵.atk_base` | 单次伤害基数 | 蒸汽炮舰 `56`（其余未动） |
| `enemies_ch00.json → 敌兵.ai_params.attack_cooldown_ms` | 两次出手的间隔，**越小越快** | 全体减半（floor `140`） |
| `enemies_ch00.json → Boss.final_strike` | Boss 跌破半血时的剧情杀：`{warn, hit_line, hp_mult, warn_ms}` | `hp_mult: 3`、`warn_ms: 2600` |

`final_strike` 走的是 `LevelScene.startFinalStrike` → 白光 + 伤害数字 → `playDefeatSequence()`（城破演出 → 战败卡 → 条约 → 牺牲 → 继续），
**不会卡关**（节点的 `defeat_continues` 为真）。它不是普通伤害：护盾、闪避、无敌帧一律不生效，因为这不是数值，是剧情。

> 改这几项时**不要只改一面**：光把敌人调快一点、玩家调慢一点，玩家会觉得是 bug 而不是史实——所以开场卡上要有 `banner.power` 的战力对比把话说明白。

### 场景对白与参与人物（v1.8.7）

- `dialogues/dlg_ch00.json`：`npcs` 是**唯一显示名表**；每个块写 `participants`，**每一行**都写 `speaker`（多人对话靠它标归属，缺一句 `tests/sceneDialogue.test.ts` 就红）。老块没写 `participants` 时由逐句 speaker 兜底，但新增块一律写全。
- `nodes/nodes_ch00.json`：`dialogue_ref` = 开场、`outro_dialogue_ref` = 收尾、`participants` = 两段人物的并集。少任何一个，场景就会退回「只在开头两句、打完直接跳手工处理」。
- **《太平天国运动》五仗的小兵按翻倍配置出怪**：`mob` 档的 `en_qing_green` / `en_taiping_bing` 逐波翻倍（金田 4/3/3 → 8/6/6，天京事变 3/4、4/3、4/4 → 6/8、8/6、8/8，天京陷落 5/4/3 → 10/8/6）；正规军 / 远程 / 精英 / Boss 不动，判据在 `tests/taiping.test.ts`。
- `dungeons/dungeons.json`：副本同样是这三件套；开场对白读完才放第一波，通关结算面板之前必播收尾对白。
- `events/events_ch00.json`：`figures` 不许为空，人物 id 都要能在 `npcs` 查到显示名。
- 逐场清单、说话顺序与改动摘要见 `design/14_scene_dialogue_roster.md`。

### 结算参数（v4.4）

每一场 `combat` 与每一幕的**末节点**都要写齐一组结算字段，漏一个就「打完直接没了」：

- 演出：`drop_cinema_title` / `drop_cinema_line` / `drop_cinema_note`（大字 / 副行 / 落款），
  可选 `drop_cinema_kind`（`sea` `village` `city` `fall` `alley` `yamen`，不写就按地图推）。
- 血条卡：`drop_note_title` / `drop_note_lines`，以及至少一条**会动**的血条：
  战斗用 `dynasty_delta`（负数）或 `taiping_after`；幕末用 `dynasty_after`（绝对值）。
- 是否演：`dynasty_delta` / `taiping_after` / `settle:true` 任一存在即演。**不要再只写 `taiping_after`**
  ——那是第二幕专用字段，第三、四、五幕会整幕跳过（v4.4 修复的正是这条）。
- 一幕内的 `dynasty_after` 必须**单调不增**，末节点必须等于 `acts/ch00_actN.json → dynasty_after`，
  否则进下一幕血条会倒涨；判据在 `tests/settlement.test.ts`（18 条）。
- 清帝退位（`nd_1912_tuwei_choice`）的 `dynasty_after: 0` 演完后，终局不再演 0→0；`playFinaleBloodDrop()`
  会直接交给结局卡。改这条前先看 `tests/settlement.test.ts` 的「终局与清帝退位兼容」。

### 虎门销烟池只有一个大长方体（v1.8.8）

- `maps/map_ch00_act1a.json` 的**地面层不再写 6/7**：x=15..21 / y=8..11 那 28 格已改回沙地 `1`。修之前地面层的 6(木框)/7(石灰) 被材质画成一块大砖池，`obj_pool` 又在 y=12 另画 40×26 小池，玩家看到的是两个长方体。
- **碰撞层仍保留 6/7**：这是池沿的 28 格实心，池子依旧挡人。`MapRenderer.paintWalls()` 现在同时看地面层与碰撞层的 6/7 才跳过墙皮——只看地面层会把池区刷成紫灰石墙，从池沿透出「第二个矩形」。
- `objects.obj_pool` 的坐标 `(18, 9.5)` 就是池区几何中心；画出来的尺寸由 `core/constants.ts → HUMEN_POOL`（7×4 格 = 112×64）决定。碰撞层范围、`obj_pool` 坐标、`HUMEN_POOL` 三者必须一起改，判据在 `tests/humenPool.test.ts`，实拍在 `tools/_cdp/pool-single.mjs`。
- `tools/gen_maps.py` 已同步（只写碰撞层、不再写地面层），但脚本里的箱子坐标是历史值，**别整表重跑覆盖**这张已手工调过的地图。

### 林则徐不被销烟池遮挡（v1.8.9）

- `objects.obj_linzexu` 从 `(15, 12)` 挪到 `(17, 13.5)`。NPC 贴图 24×32、`origin(0.5,1)` 放在格心 +8（真值 `NPC_FOOT_OFFSET_Y`），旧站位的人形上沿落在 y=176，正好插进池区 (128..192)；新站位包围盒是 x=268..292 / y=200..232，离池下沿 7px。
- **不能只下移到 (15,13)**：那里距 `interact` 虚拟按键 (240,240) 只有 25.3px，会落进它的 26px 命中圈，人物又被圆按钮盖住。`tests/humenPool.test.ts` 拿 `CONTROL_LAYOUT` + `CONTROL_HIT_PAD` 逐个量了所有按键。
- 层级不靠调坐标硬躲：站着的人（玩家 / 敌人 / 剧情 NPC）统一用 `core/constants.ts → entityDepth(脚底y)`，静态布景 `DEPTH.deco + N` 永远压不到人物身上。头顶「!」提示也从「固定 rect.y-50」改成贴人物右肩，否则会漂在池水中央。
- 池子尺寸 `HUMEN_POOL` (112×64) 与碰撞层 28 格**都没动**——为露脸去缩池子会把玩家能站的位置一起改坏。