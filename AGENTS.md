# AGENTS.md —— 给 AI agent 的入场须知

这个仓库分两个区：**文档区** `design/`（设计书源文件）与**工程区** `game/`（可运行游戏）。
工程区里已有一套「目录级 README」，目的就是**让你不用遍历文件就能定位**。请遵守下面的读取顺序。

> **推送一句话**：远端是 SSH（`git@github.com:mayishangxiao/game-3.git`），`git push origin master` 直接推，
> **不要用 PAT / 不要用设备码 / 不要加 `env -u http_proxy`**（都踩过坑，详见第四节）。

## 〇、先知道本期范围（最重要的一条）

**这个项目做第一章：序章·觉醒年代，1840—1912，五幕**，一路走到清王朝覆灭：

| seq | 幕 | 年份 | 国运收在 |
| --- | --- | --- | --- |
| 1 | 鸦片战争 | 1840 | 70 |
| 2 | 太平天国运动 | 1851 | 55 |
| 3 | 洋务运动 | 1861 | 35 |
| 4 | 戊戌变法 | 1898 | 25 |
| 5 | 辛亥革命 | 1911 | 0 |

五幕都已实现、可玩通，第五幕收尾进入终局卡（`showEnding()`），**只有国运归零才说全篇终**——任何一幕结束时都不许出现「游戏结束」式的收卷台词，`tests/chronicle.test.ts` 守着这条。

- `game/public/data/index.json` 的 `acts` 是这 5 个，`period: "1840—1912"`；`ChapterMeta` 没有 `acts_planned` 字段；
- `game/src/scenes/HubScene.ts` 长廊按 `acts` 长度生成幕门（现在 5 道），门上年份读 `act.year_label`，顶部血条读 `progress.dynasty`；
- 国运刻度是**绝对值**（`act.dynasty_after`，0..100），不是增量；一关内战败再叠 `params.dynasty_delta` 扣减；
- `game/tests/data.test.ts` 断言章节里声明的幕数就是 5，`tests/chronicle.test.ts` 锁死年份递增、国运递减与终局台词。
- **v2.2 洋务及之后的陆地地图是第三套图集 `tp_late_qing`**：第三幕 `map_ch00_act3_factory`（江南制造总局）、第四幕 `map_ch00_act4_beijing`（南海会馆）、第五幕 `map_ch00_act5_wuchang`（总督衙门），都不再复用 `map_ch00_tp_city`；`MapRenderer.SHEETS` 加一行即可接新图集，判据在 `tests/lateQingMap.test.ts`。对话立绘除林则徐 / 关天培两张基准原画外，其余 30 张都是 v2.2 以林则徐为参考图重绘的 96×112 精细渐变像素胸像，`tests/portraits.test.ts` 用 md5 锁住两张基准图、用颜色数 ≥400 挡回旧的 16 色占位图。
- 第三幕的战斗关卡是**黄海海战**，地图是**海洋**（`maps/map_ch00_act3_sea.json`，`tileset: tp_sea`）：可走区只有中间一条定远舰甲板，四周海面撞得住，松岛舰由 `boss_anchor` 钉在右舷外。改这张图请连 `tests/seaMap.test.ts` 与 `tools/_cdp/jiawu-sea.mjs` 一起跑。

所以：**不要"补回"更远的章节（1921 及以后）、不要给 `acts_planned` 之类的字段复活**。要续做第二章，先在 `index.json` 加 `ch01` 再按 `design/00_front.md` 的"不覆盖"清单立项。

## 一、动手之前：按顺序读这五份（合计约 60 KB；源码 + 数据约 380 KB，翻一遍是它的 6 倍多）

| 顺序 | 文件 | 读完你会知道 |
| --- | --- | --- |
| 1 | `README.md`（本目录） | 两个区、缓存区、设计书怎么重建、当前状态 |
| 2 | `design/00_front.md` | 这份设计书覆盖什么、不覆盖什么、章节编号怎么排 |
| 3 | `game/README.md` | 已实现范围、验证方式（tsc / vitest / 三层 E2E）、与设计书的偏差 D-1…D-10、已知待办 |
| 4 | `game/src/README.md` | 代码地图：分层依赖、每个文件职责与**改动影响面**、常见改动配方、踩过的陷阱 |
| 5 | `game/public/data/README.md` | 数据 schema、**引用关系图**、编码纪律、测试已挡住的检查 |

改哪一类东西，再补读对应的一份：改测试看 `game/tests/README.md`；跑验证/生成数据看 `game/tools/README.md`；改文档看 `design/README.md`。

## 二、硬性约束（违反会导致测试或流程直接坏掉）

1. **不要在 `game/` 全盘 grep 找位置**。先查目录 README 的表格定位文件；需要骨架清单时跑
   `node game/tools/map_repo.mjs game`（打印每个文件的头部注释 + 导出符号）。
2. **`game/src/core/` 里那 24 个模块一律不许 import Phaser**（balance / bgm / cannon / constants / critShake / DataLoader / defeat / dungeon / escort / EventBus / graph / management / orientation / pixelFont / quiz / SaveManager / sceneDialogue / space / types / unitFrames / upgradeSelection / waveUpgrade / weaponSelection / weaponSwap）。它们是纯逻辑层，26 个测试文件跑在 node 环境，加了 Phaser 会全炸。
3. **改内容不动代码**：数值、事件、节点、敌人、装备、副本、地图都在 `game/public/data/`。改完必须跑 `pnpm test`——数据引用错会让关卡直接不可通关。
4. **数据文件必须 UTF-8 无 BOM**（PowerShell 的 `Set-Content -Encoding UTF8` 会写 BOM，`JSON.parse` 会报 `Unexpected token '﻿'`）。改 JSON 用 Python（`encoding='utf-8'`）。
5. **文档即契约**：新增文件必须同步写进所在目录的 `README.md`——`game/tests/docs.test.ts` 会检查「每个文件都被文档提到、每条相对链接都存在」，漏了直接红。设计书里的 `# 第X章` 与章节号也要和 `design/README.md` 的对照表一致。
6. **验证顺序**：`pnpm exec tsc --noEmit` → `pnpm test` → `pnpm build` → CDP 端到端（`game/tools/README.md` 有命令）。改动涉及 UI 时**必须用截图逐张看**，断言全绿但按钮被虚拟摇杆压住这种事发生过。
7. **改设计书数值要两头一起改**：`game/tests/balance.test.ts` 的断言直接对应设计书 4.2 / 4.3 / 4.4 / 4.7 的表格，只改一边必红。
8. **每次内容上线都要刷新工时说明文档**（用户 2026-12-08 明确要求，写在这里供所有后续 AI 遵守）：仓库根目录 `鸦片战争原型·制作工时与产出说明 v1.1.docx` 是**手工维护**的交付物，不是构建产物、也不会被任何脚本自动生成。任何内容改动上线后（哪怕只是文案 / 数据 / 一个节点）：① 先跑 `py -3 tools/worklog_stats.py` 取最新数字（**唯一取数口**，别凭记忆填——曾出现文档写 52.3h/116 段、脚本实算 50.8h/114 段的漂移）；② 同步更新版本号、统计时间、总览表、第二节产出规模、第四节工时口径、第六节版本迭代；③ 之前没更的阶段 / 数字要补齐；④ 历史版本行只增不改，旧数字保留作证据。改 docx 走 `workbuddy-office-routing` skill，别用通用 Python 库猜结构。

## 三、不要做

- 不要跳过工时说明文档的更新：`鸦片战争原型·制作工时与产出说明 v1.1.docx` 每次内容上线后都要刷（详见第二节第 8 条），漏更是硬性缺陷，等同于漏跑测试。
- 不要 `git` 提交或推送（用户没要求时）。**例外**：用户已约定「内容改动默认一条龙——测试/构建 → 部署 ECS → 提交推送 GitHub，不必逐次确认」。推送怎么推见**第四节**，别自己发明姿势。
- 不要把已删除的章节"恢复"回来：`design/` 现在只有 `00`–`07` 八个源文件（`03_ch01.md`、`04_ch02_10.md` 与旧 `05`–`09` 已随范围收缩删除，git 历史里还能找到）。`build_docx.py` 只认 `00_`–`07_` 前缀。
- 不要把 `dist/`、`node_modules/`、`game/tools/_cdp*/`、`_art_review/` 当源码读——它们是产物与验证缓存，随时可删可重建。
- 不要在同一个端口并行跑两个 `cdp-*.mjs`（`cdp-act2` 与 `cdp-dungeon` 都用 9335）。
- 不要直接编辑 `党史像素RPG游戏·第一章设计书 v2.1.docx`：它是 `design/*.md` 的构建产物，下次 `build_docx.py` 会覆盖。

## 四、推送 GitHub（唯一姿势，2026-12-12 定）

**远端已改成 SSH：`git@github.com:mayishangxiao/game-3.git`（分支 `master`）。直接 `git push origin master` 即可。**

已经配好、**不需要也不允许再折腾**的东西：

| 项 | 状态 |
| --- | --- |
| 密钥 | `~/.ssh/id_ed25519`（ed25519，**无密码短语**，公钥已加到 GitHub 账号 `mayishangxiao`） |
| `~/.ssh/config` | `github.com` 段已指定该钥匙 + `IdentitiesOnly yes` + `AddKeysToAgent yes` |
| `origin` | `git@github.com:mayishangxiao/game-3.git`（**不是** HTTPS） |
| 验证方式 | `ssh -T git@github.com` 应回 `Hi mayishangxiao! You've successfully authenticated...` |

**为什么是 SSH**：SSH 22 端口**直连 GitHub 是通的**；HTTPS 经本机代理会 502 / 超时 / 掐连接。SSH 根本不经过代理，所以最稳。

### 推送前

```bash
cd "D:/game_project/game 3"
git status --porcelain          # 确认要提交什么
git log --oneline origin/master..master   # 看待推送的提交
```

### 推送

```bash
git push origin master
```

**不要加** `env -u http_proxy -u https_proxy ...`——那是 HTTPS 时代为了绕代理留下的姿势，SSH 不需要，加了反而可能把直连改坏。

### 推送后必查

```bash
git ls-remote origin refs/heads/master   # 应与本地 git rev-parse HEAD 一致
git log --oneline origin/master..master | wc -l   # 应为 0
```

### 绝对不要试的几条死路（都真实踩过）

1. **别用 PAT token**。`.git/config` 里曾有一个明文 PAT，早已 401 `Bad credentials` 失效；而且 `origin` 走 Git Credential Manager（GCM），在**非交互终端弹不出登录框**，所以 `git push` 必然失败。
2. **别用 GCM 的设备码登录**（`git credential-manager github login --device`）。它走 .NET Framework 的 `HttpClient`，过本机代理直接 `基础连接已经关闭`。
3. **别用 curl 手工走 OAuth 设备码流程**。技术上能通（client_id 要从 `GitHub.dll` 里抠），但需要用户 **15 分钟内**去浏览器输码——试过两次都超时过期。SSH 一次配置永久有效，别退回这条路。
4. **别把 `ghp_` / `github_pat_` 明文写进 `.git/config` 或任何文件**。已清理干净（`grep -c "ghp_\|github_pat_" .git/config` 应为 0），含 token 的备份文件也已删。

### 如果 `git push` 真的失败了

先跑 `ssh -T git@github.com`：

- 回 `Hi mayishangxiao!` → 认证没问题，看 git 的具体报错（多半是冲突或分支保护）。
- 回 `Permission denied (publickey)` → 公钥没了或被删，重新生成并让用户加一次（`ssh-keygen -t ed25519 -C "mayishangxiao-game3" -f ~/.ssh/id_ed25519 -N ""`，公钥贴到 https://github.com/settings/ssh/new ）。
- **连不上 / 超时** → 才是网络问题，此时再考虑代理。

**不要在凭据问题上反复重试**——先诊断上面三条，别拿同一条命令试十遍。