"""生成开场卡的「几何风格」底图：五种地方各一张 480×270，只用项目 24 色盘。

为什么不走 AI 生图：`圆 / 方 / 三角 + 干净线条` 交给模型一定带噪点、渐变和随手细节，
反而不「几何」。这一支用 Pillow 直接画，每个像素都能追溯到调色盘里的某一色。

五种地方（与 `core/introCard.ts → introKindOf()` 一一对应）：
  village  广西桂平 · 金田起义   峰林 / 竹林 / 茅屋 / 团营人群 / 黄旗 / 篝火 / 木栅栏 / 田埂
  city     天京 · 天王府 / 东王府  城墙垛口 / 两座门楼 / 中央城楼 / 大拱门 / 御道 / 石狮
  fall     天京 · 城墙缺口        轰开的阶梯断口 / 缺口里的火与烟 / 碎石 / 断旗 / 烧着的车
  alley    北京 · 南海会馆外      三层瓦顶 / 会馆门楼 / 匾额门钉 / 灯笼 / 槐树 / 水缸 / 石板路
  yamen    武昌 · 总督衙门        院墙 / 门楼匾额 / 石狮 / 煤气灯 / 沙袋街垒 / 十八星旗

画法约定（五张共用，风格才统一）：
  · 纵向分区：0..79 天光（五条硬边色带 + 一条暖地平线）、**40..110 地物主体**、
    110..270 地面与近景。主体要顶到标题下方——只挤在 79..110 那条窄带里，
    上下两截会空，就是甲方说的「大片空白」。
  · 文字块在 110..246：进这条带的只能是**低对比**的东西（路面 / 田埂 / 石板缝 /
    散落农具），一平方米的高光都不许有。
  · 圆 = 月 / 灯笼 / 火把 / 人头 / 树冠；方 = 垛口 / 门窗 / 台阶 / 沙袋；
    三角 / 梯形 = 屋顶 / 山峰 / 草垛 / 火焰；线 = 旗杆 / 栅栏 / 田埂 / 石板缝。
  · 一块纹理都不画：不描砖缝、不做渐变、不抖色。远近只靠「色阶 + 遮挡关系」。

跑法（默认 python 3.13 没装 Pillow，用 py -3.12）：
  py -3.12 tools/gen_intro_geo.py
"""

from __future__ import annotations

import math
import os
import random
import sys

from PIL import Image, ImageDraw

# ---- 24 色盘（与 `src/core/constants.ts` 的 PALETTE 一一对应，顺序也一致） ----
PALETTE = {
    "ink": 0x0D0B14,
    "night": 0x1C1A2B,
    "plumDark": 0x2F2B45,
    "plumMid": 0x4A4468,
    "plumLight": 0x6B6489,
    "greyPlum": 0x948DAB,
    "greyLight": 0xC2BCD1,
    "paper": 0xF2EDE4,
    "cream": 0xE8CFA8,
    "sand": 0xCFA26A,
    "brown": 0xA8763F,
    "brownDark": 0x7A4F2A,
    "brownDeep": 0x4E2F1A,
    "redDark": 0x8C1C1C,
    "red": 0xC0392B,
    "redBright": 0xE85C4A,
    "redSoft": 0xF2A08C,
    "greenDark": 0x4A7A2E,
    "green": 0x7BA84A,
    "greenLight": 0xA8D070,
    "indigo": 0x2A5A8A,
    "blue": 0x4A90C8,
    "blueLight": 0x7BC0E8,
    "star": 0xD4A840,
}

W, H = 480, 270
OUT_DIR = os.path.join("public", "art", "bg")
PREVIEW_DIR = os.path.join("tools", "_gen_intro")

# ---------------------------------------------------------------- 构图读数
# 纵向分区（逻辑像素，与 `core/introCard.ts` 的 INTRO_LAYOUT 对齐）：
#   0..24    ink        顶边收口（没有它，最上面一条会和屏幕边框糊在一起）
#   24..58   night      22px 金字标题（18..46）压在这一段
#   58..70   plumDark   15px 地点行（52..72）横跨两段，都够暗
#   70..75   plumMid    天边开始泛光
#   75..79   plumLight  最亮的一条 = 落日把天边漂白
HORIZON = 79  # 天光与地物的交界
SKY_BANDS = [
    (0, 24, "ink"),
    (24, 58, "night"),
    (58, 70, "plumDark"),
    (70, 75, "plumMid"),
    (75, 79, "plumLight"),
]
GROUND_Y = 110  # 地平面 = 文字块顶边：建筑与人群都站在这一行上
TEXT_TOP = 110  # 与 INTRO_LAYOUT.textTop 同值
TEXT_LEFT, TEXT_RIGHT = 96, 442
TITLE_TOP, TITLE_BOTTOM = 18, 46  # 金字标题占的带：主体只在两侧允许顶上去
PLACE_BOTTOM = 72  # 地点行底线：中央 170..310 这段别摆高东西

# 城门拱：拱顶 74、半径 18 → 起拱线 92，直边落到 GROUND_Y(110)，是一扇 36px 高的大门
GATE_TOP = 74
GATE_R = 18


def rgb(name: str) -> tuple[int, int, int]:
    c = PALETTE[name]
    return (c >> 16) & 0xFF, (c >> 8) & 0xFF, c & 0xFF


# 反查表：从天空图上读回来的像素要还原成色名（`rect()` 只认名字，不认 RGB）
RGB_TO_NAME = {rgb(k): k for k in PALETTE}


# ---------------------------------------------------------------- 基础画笔
def rect(d: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int, color: str) -> None:
    """半开区间矩形（x1 / y1 不含），省得每处都写 -1。"""
    if x1 <= x0 or y1 <= y0:
        return
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=rgb(color))


def poly(d: ImageDraw.ImageDraw, pts: list[tuple[int, int]], color: str) -> None:
    d.polygon(pts, fill=rgb(color))


def disc(d: ImageDraw.ImageDraw, cx: int, cy: int, r: int, color: str) -> None:
    if r <= 0:
        return
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=rgb(color))


def oval(d: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int, color: str) -> None:
    """扁椭圆：**立着的东西是圆，倒在地上的东西是扁的** —— 整套图里唯一的「倒」判据。"""
    if x1 <= x0 or y1 <= y0:
        return
    d.ellipse([x0, y0, x1 - 1, y1 - 1], fill=rgb(color))


def half_disc(d: ImageDraw.ImageDraw, cx: int, base: int, r: int, color: str) -> None:
    """上半圆：地上的圆顶帽 / 半个斗笠。"""
    if r <= 0:
        return
    d.pieslice([cx - r, base - 2 * r, cx + r, base], 180, 360, fill=rgb(color))


def ring(d: ImageDraw.ImageDraw, cx: int, cy: int, r: int, color: str) -> None:
    """1px 圆环（月亮的边、灯罩）。"""
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=rgb(color), width=1)


def line(d: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int, color: str) -> None:
    d.line([(x0, y0), (x1, y1)], fill=rgb(color))


def band(d: ImageDraw.ImageDraw, y0: int, y1: int, color: str) -> None:
    rect(d, 0, y0, W, y1, color)


def arch(d: ImageDraw.ImageDraw, cx: int, top: int, bottom: int, r: int, color: str) -> None:
    """半圆拱门：上半是个半圆（圆），下半是两条竖边（方）。圆心 = top + r。"""
    cy = top + r
    d.pieslice([cx - r, top, cx + r - 1, top + 2 * r - 1], 180, 360, fill=rgb(color))
    d.rectangle([cx - r, cy, cx + r - 1, bottom - 1], fill=rgb(color))


# ---------------------------------------------------------------- 共用构件
def sky(d: ImageDraw.ImageDraw, fire: bool = False) -> None:
    """天光：五条硬边色带。`fire=True` 时地平线换成两段烧红的硬边（城破专用）。"""
    for y0, y1, c in SKY_BANDS:
        band(d, y0, y1, c)
    if fire:
        band(d, 70, 75, "redDark")
        band(d, 75, 79, "red")


def sky_color_at(y: int, fire: bool = False) -> str:
    """天光在某一行的颜色 —— 抠豁口时逐行回填用（`fire` 含城破那两段烧红）。"""
    if fire:
        if 70 <= y < 75:
            return "redDark"
        if 75 <= y < 79:
            return "red"
    for y0, y1, c in SKY_BANDS:
        if y0 <= y < y1:
            return c
    return "ink"


def clouds(d: ImageDraw.ImageDraw, rnd: random.Random, n: int = 3) -> None:
    """云 = 横矩形，长度不同、互不对齐（不描边不渐变）。"""
    for _ in range(n):
        x = rnd.randrange(10, W - 120)
        y = rnd.choice([26, 33, 40, 48])
        rect(d, x, y, x + rnd.randrange(70, 150), y + 3, "plumDark")


def stars(d: ImageDraw.ImageDraw, rnd: random.Random, n: int = 22) -> None:
    """星：1px 方点，只落在标题带的上下两条，别钻到金字后面。"""
    for _ in range(n):
        x = rnd.randrange(4, W - 4)
        y = rnd.choice([rnd.randrange(6, 17), rnd.randrange(46, 58)])
        rect(d, x, y, x + 1, y + 1, "plumLight" if rnd.random() < 0.7 else "plumMid")


# ---------------------------------------------------------------- 火红硝烟天（城破专用）
# 城破卡的天空 = 被城里大火烧红、又被浓烟层层压住的空气。全卡只有一个光源：
# 缺口里那堆火，而且它在**下面**。所以光从下往上衰减：贴墙最亮（红），天顶最暗（墨）。
#
# 为什么用「逐行横段堆成的云块」而不是圆/椭圆/满屏独立横条（这轮踩过的坑）：
#   · 一排圆拼烟团 → 一堆黑色泡泡 / 气球（v10，甲方一眼能看出不对）；
#   · 扁椭圆 → 一排飞碟；正椭圆光穹 → 一枚落日 / 发光鸡蛋；向下半圆 → 一排吊环；
#   · 光滑大波浪色带（摆幅 5px 以上）→ 黄昏群山 / 黄土高原，怎么调色都像日落；
#   · **每行独立随机的 1px 横段铺满全天 → 红黑百叶窗 / 条纹布**（v11）：单根线没有
#     「厚度」，读不成云；再加上火光逐段抽样又叠一层红碎条，就成了栅栏。
#   · 本项目**已上线验证**的战时天空语言是 `tools/gen_jiawu_sky.py::sky_base()`：
#     长横段、边界逐行错开。这里保留「横段」这个骨架，但让**若干行共享一个块心**、
#     底边拉平、顶边做成三档台阶 —— 于是它有厚度、有平底，读成积云而不是单根线。
#     块的 y 基座随机错开、块间留缝、互相压住，就不会连成一条城墙垛口。
#
# 火光不铺满全宽、也不逐段染（逐段染 = 红碎条 = 条纹布）。它靠**云缝透红**：
# 越靠火中轴的云块越稀、越暖，露出的红底越多，光就有了「从墙后、从下往上」的方向；
# 四周云块更密更黑，于是中央亮、四周压 —— 这就是强烈光影对比与电影感。
#
# 天画在一张**独立的图**上，因为豁口是把「天」逐行回填出来的。回填直接读这张图的
# 像素（smoke_px + RGB_TO_NAME），「豁口里看见的天」和「墙上的天」永远是同一份。
#
# ★ 随机用**独立 seed**，绝不碰 scene_fall 的共享 rnd：天空怎么改都不会牵动
#   墙 / 交战 / 地面散落物的随机序列（v3.15 中途换画法时地面曾整片漂移过 3558 px）。
SMOKE_FIRE_X = 240       # 缺口里那堆火的中轴
SMOKE_SKY_SEED = 0x1864  # 天空专用，与主体随机序列隔离

# 色带：底色先通铺最亮的 `red`，再按边界**从大到小**逐层往上压暗（亮→暗）。
# 顺序不能反 —— 反了整片天只剩最后一层的颜色（v3.14 中途糊成过一整块灰）。
# 摆幅只给 3px：大波浪就是山脊，这条没有例外。
SKY_RAMP: tuple[tuple[str, int, int], ...] = (
    ("redDark", 44, 3),     # y 0..44 压成暗红，露出 44..79 的红（贴墙最亮）
    ("brownDeep", 30, 3),   # y 0..30 暖褐烟
    ("night", 17, 3),       # y 0..17 冷烟盖
    ("ink", 5, 2),          # y 0..5 天顶墨：金字标题压在这上面
)

# 三层暗云块：(颜色, y 基座范围, 块数, 半宽范围, 行数, 中央稀疏度)
# 从上层（高、冷、黑）往下层（低、暖）画，后画的盖住先画的 = 有前后。
# 颜色都比所在高度的色阶暗一档以上 —— 压在红上才读得出「暗云」。
# `sparse` 是火中轴附近被跳过的额外概率：越靠中央云越少，红透得越多。
SKY_BANKS: tuple[tuple[str, int, int, int, int, int, int, float], ...] = (
    ("ink", 18, 30, 7, 22, 52, 5, 0.55),
    ("night", 26, 40, 6, 20, 46, 5, 0.45),
    ("brownDeep", 33, 48, 5, 17, 38, 4, 0.30),
)


def make_smoke_sky(_rnd: random.Random) -> Image.Image:
    """火红硝烟天（480 × HORIZON）：色阶给质量，云块给体量，云缝给火光。

    画序：① 色阶从下往上（亮→暗）铺 → ② 三层云块（底平顶台阶，中央稀疏）
    → ③ 贴墙尘带（低能见度）→ ④ 烟柱（逐行定宽，不是圆）→ ⑤ 火星 → ⑥ 天顶保标题。
    全程**不用圆**，明暗只用色阶 —— 压暗 45% 之后仍读得出层次，靠的就是这个。
    """
    r = random.Random(SMOKE_SKY_SEED)   # 独立：不扰动 scene_fall 的共享随机序列
    im = Image.new("RGB", (W, HORIZON), rgb("red"))
    d = ImageDraw.Draw(im)

    def ragged(y0: int, amp: int) -> list[int]:
        """一条横向起伏边：三条不同波长的正弦叠加。振幅 3px，不能再大（山脊）。"""
        phase = r.random() * math.tau
        lam = 96.0
        out = []
        for x in range(W):
            v = (math.sin(math.tau * x / lam + phase) * 0.62
                 + math.sin(math.tau * x / (lam * 0.53) + phase * 2.1) * 0.28
                 + math.sin(math.tau * x / (lam * 1.8) + phase * 0.9) * 0.20)
            out.append(max(2, min(HORIZON - 2, int(y0 + amp * v))))
        return out

    def fill_to(edge: list[int], color: str) -> None:
        """从 y=0 一路铺到 edge（逐列下沿）。只能**从下往上（亮→暗）**依次调用。"""
        for x in range(W):
            rect(d, x, 0, x + 1, edge[x], color)

    def bank(cx: int, base: int, halfw: int, rows: int, color: str) -> None:
        """一块云：**若干行共享一个块心**，底边平，顶边三档台阶（下宽上窄）。

        单根 1px 横段 = 百叶窗；这里 4~5 行叠出厚度，且宽度按
        [全, 全, 0.72, 0.45, 0.24] 离散收窄 —— 是**台阶**不是斜线，所以读成
        像素积云，不会读成三角形 / 山 / 金字塔。行起点只错开 ±2px（毛边够了，
        错开大了就散成独立横条）。顶上再点一个更窄的小凸起，云顶才有起伏。
        """
        steps = (1.0, 1.0, 0.72, 0.45, 0.24)
        for k in range(rows):
            w = max(2, int(halfw * steps[min(k, len(steps) - 1)]))
            st = r.randint(-2, 2)
            rect(d, cx - w + st, base - k, cx + w + st, base - k + 1, color)
        # 云顶小凸起：只给一块里的一个偏位，别居中（居中 = 一顶尖帽）
        if rows >= 4 and halfw >= 24:
            ox = cx + r.choice((-1, 1)) * int(halfw * 0.38)
            rect(d, ox - 5, base - rows, ox + 6, base - rows + 2, color)

    # ---- ① 色阶：底色 red 已通铺，按边界从大到小逐层压暗 ----
    for color, y, amp in SKY_RAMP:
        fill_to(ragged(y, amp), color)

    # ---- ② 三层云块：块心均匀铺开再抖，中央按 `sparse` 跳过 → 露出红底 ----
    # 从上（冷黑）往下（暖）画，后画的压在先画的上面；块间留缝，缝里就是火光。
    for color, y_lo, y_hi, n, w_lo, w_hi, rows, sparse in SKY_BANKS:
        for i in range(n):
            cx = int(W * (i + 0.5) / n) + r.randint(-22, 22)
            base = r.randint(y_lo, y_hi)
            halfw = r.randint(w_lo, w_hi)
            near = max(0.0, 1.0 - abs(cx - SMOKE_FIRE_X) / 150.0)
            if r.random() < sparse * near:   # 越靠火，云越稀
                continue
            # 靠火中轴的黑云被烤成暖褐（只换色、不改形状）：四周仍是冷黑夜云，
            # 中央是暖云 + 红缝，光影对比就出来了，且不会多出一层碎条。
            tone = "brownDeep" if (near > 0.5 and color in ("ink", "night")) else color
            bank(cx, base, halfw, rows, tone)

    # ---- ③ 贴墙尘带：低能见度。褐/暗红交错，中间厚两头薄，顶上 1px 被火照透 ----
    for x in range(W):
        near = max(0.0, 1.0 - abs(x - SMOKE_FIRE_X) / 230.0)
        h = 2 + int(3 * near)
        rect(d, x, HORIZON - h - 3, x + 1, HORIZON - 3,
             "brownDeep" if x % 3 else "redDark")
    for x in range(0, W, 3):
        rect(d, x, HORIZON - 10, min(W, x + 2), HORIZON - 9, "red")

    # ---- ④ 烟柱：从缺口里顶出来（比云块更黑，是剪影）。逐行定宽，见函数注释 ----
    smoke_column(d, r, SMOKE_FIRE_X + 1, 52, -8, 14, 15, "ink")
    smoke_column(d, r, SMOKE_FIRE_X + 20, 53, 8, 24, 7, "night")

    # ---- ⑤ 火星：只落在缺口上方那一小片，1px。撒满全天就是一地红噪点 ----
    for _ in range(18):
        fx = SMOKE_FIRE_X + int(r.triangular(-64, 64, 0))
        fy = r.randrange(26, 54)
        rect(d, fx, fy, fx + 1, fy + 1,
             "redBright" if r.random() < 0.6 else "redSoft")

    # ---- ⑥ 天顶压暗：y 0..6 保金字标题可读；撒几条 night 短杠，别死黑成一块板 ----
    rect(d, 0, 0, W, 6, "ink")
    for _ in range(12):
        sx, sy = r.randrange(0, W - 30), r.randrange(0, 6)
        rect(d, sx, sy, sx + r.randrange(10, 30), sy + 1, "night")
    return im


def smoke_column(d: ImageDraw.ImageDraw, rnd: random.Random, x: int, y: int,
                 top: int, drift: int, w0: int, body: str = "ink") -> None:
    """烟柱：**逐行定宽**竖着扫出来的，不是一串圆。

    一串圆怎么摆都不行，三次都是同一个结局：
      · 等大等距的圆 → 梯子 / 珠子；半径单调变粗 → 两侧是两条**平行直线**，柱子；
      · 半径忽大忽小 → 柱顶留一顶**蘑菇帽**，柱腰挂出**念珠**；
      · 外面再描一圈「受光边」→ 烟盖上多几道 1px 划痕和亮弧，读成玻璃划伤。
    原因是圆是各向同性的：它的边在哪儿都一个曲率，而烟柱的边**只在水平方向**该变。

    所以改成一行一根横杠：半宽 `w(t)` 用一条平滑的「下细上粗 + 一胀一缩」，
    轴线再甩一道 `drift`（幅度跟着柱宽走 —— 细柱给 ±2px 就是一道蛇形折线）。
    边的高低起伏由 `w` 自己给，**不逐行抖**：逐行随机 ±1 是毛边，跳 2~3px 是台阶。

    柱顶**必须顶出画框**（`top < 0`）或者顶进同色的那层里：柱顶露在外面就是一顶帽。
    """
    span = y - top
    for i in range(span):
        yy = y - i                     # 从下往上扫
        t = i / max(1, span - 1)
        cx = int(x + drift * t * t + 2.0 * min(1.0, w0 / 18.0) * math.sin(t * 5.5))
        w = w0 * (0.34 + 0.92 * t) * (1.0 + 0.16 * math.sin(t * 9.5 + 1.1))
        rect(d, cx - max(2, int(w)), yy, cx + max(2, int(w)) + 1, yy + 1, body)


def canvas_of(d: ImageDraw.ImageDraw) -> Image.Image:
    """取回 ImageDraw 背后那张图（Pillow 新老版本里这个私有名不一样，两个都试）。"""
    for attr in ("_image", "im"):
        im = getattr(d, attr, None)
        if isinstance(im, Image.Image):
            return im
    raise RuntimeError("拿不到 ImageDraw 的画布")


def karst(d: ImageDraw.ImageDraw, cx: int, top: int, half: int, color: str, base: int = HORIZON) -> None:
    """广西喀斯特「糖loaf 峰」：两侧陡、顶平而窄，六点硬边。"""
    shoulder = max(3, half // 3)
    crest = max(2, half // 5)
    poly(
        d,
        [
            (cx - half, base + 1),
            (cx - half + shoulder, top + (base - top) // 3),
            (cx - crest, top),
            (cx + crest, top),
            (cx + half - shoulder, top + (base - top) // 3),
            (cx + half, base + 1),
        ],
        color,
    )


def rooftop(d: ImageDraw.ImageDraw, x0: int, x1: int, ridge: int, eave: int, color: str, ridge_line: str = "") -> None:
    """梯形屋顶：檐口比屋脊宽，四角硬边（歇山 / 硬山的几何概括）。"""
    inset = max(4, (x1 - x0) // 7)
    poly(d, [(x0, eave), (x0 + inset, ridge), (x1 - inset, ridge), (x1, eave)], color)
    if ridge_line:
        rect(d, x0 + inset, ridge, x1 - inset, ridge + 1, ridge_line)


def parapet(d: ImageDraw.ImageDraw, y_top: int, x0: int = 0, x1: int = W, color: str = "plumDark", rim: str = "ink") -> None:
    """墙头压顶：一条比墙身亮一档的厚边 + 上下两道收口线。

    **不做齿状垛口**：12px 的齿夹 5px 的空当，正对着看就是一根虚线（甲方亲口点过名）。
    真实城墙上肉眼读得出来的是「压顶的厚度」和「敌台/马面的凸起」，不是那排齿。
    """
    rect(d, x0, y_top, x1, y_top + 4, color)
    rect(d, x0, y_top, x1, y_top + 1, rim)
    rect(d, x0, y_top + 4, x1, y_top + 5, "ink")


def bastion(
    d: ImageDraw.ImageDraw,
    x0: int,
    x1: int,
    top: int,
    base: int,
    body: str = "plumDark",
    chamfer: int = 9,
    foot: int = 4,
) -> None:
    """斜切马面：上窄下宽的梯形，两侧斜边一明一暗，**不戴帽、不挖窗**。

    v3.12 改法。老版是「矩形 + 自己的压顶 + 两排箭孔」，压在夜色墙身上读成
    **带窗的楼**（甲方第二次点名）。马面的图形特征其实只有一条 —— 收分（下宽上窄
    的斜边），所以：
      · 顶面只比墙头高 2px，交给 `parapet()` 收口，绝不自带一道「屋檐」；
      · 迎光侧 3px 亮条顺着斜边铺（1px 斜线在 480 宽下会虚成虚线）；
      · 背光侧 2px ink 暗缝，把马面从墙面上「切」出来；
      · 墙脚外扩 `foot` px 做「下碱」—— 少了这一截，梯形会像插在墙上的帆布片；
      · 一个孔都不挖 —— 夜色里的方孔一律读成窗。
    """
    poly(d, [(x0 + chamfer, top), (x1 - chamfer, top), (x1, base), (x0, base)], body)
    rect(d, x0 - foot, base - 7, x1 + foot, base, body)  # 下碱：墙脚外扩一截
    rect(d, x0 - foot, base - 7, x1 + foot, base - 6, "ink")
    rect(d, x0 + chamfer, top, x1 - chamfer, top + 1, "plumMid")  # 压顶石被火光打亮的一条
    poly(d, [(x0 + chamfer, top), (x0 + chamfer + 3, top), (x0 + 3, base), (x0, base)], "plumMid")
    poly(d, [(x1 - chamfer - 2, top), (x1 - chamfer, top), (x1, base), (x1 - 2, base)], "ink")


def hut(d: ImageDraw.ImageDraw, x: int, w: int, h: int, base: int = GROUND_Y) -> None:
    """茅草屋：泥墙（方）+ **三角**草顶（比墙宽，檐口压一条暗线）+ 一点暖窗 + 门洞。

    草顶用梯形会读成「一根横木条」——三角才认得出是屋顶。
    """
    rect(d, x, base - h, x + w, base, "brownDeep")
    poly(d, [(x - 5, base - h + 1), (x + w + 5, base - h + 1), (x + w // 2, base - h - h // 2 - 8)], "brownDark")
    rect(d, x - 5, base - h, x + w + 5, base - h + 1, "ink")
    rect(d, x + w // 2 - 2, base - h + 4, x + w // 2 + 1, base - h + 7, "star")
    rect(d, x + 2, base - 7, x + 8, base, "ink")


def bamboo(d: ImageDraw.ImageDraw, x: int, base: int, h: int, rnd: random.Random) -> None:
    """竹：一根竖线（plumMid，比夜色亮一档才看得见）+ 顶端两片叶。

    叶子多了会在暗天上撒出一片绿点，读成「绿色噪点」而不是竹林。
    """
    rect(d, x, base - h, x + 1, base, "plumMid")
    for side in (-1, 1):
        yy = base - h + 3 + (0 if side < 0 else 4)
        line(d, x, yy, x + side * 4, yy - 4, "greenDark")
        rect(d, x + side * 4, yy - 6, x + side * 4 + 1, yy - 4, "greenDark")


def tree(d: ImageDraw.ImageDraw, x: int, base: int, h: int, leaf: str = "ink", trunk: str = "brownDeep") -> None:
    """树：树干（方）+ 三团错落的冠（圆）——单团+一杆会读成棒棒糖。"""
    rect(d, x - 2, base - h // 2, x + 3, base, trunk)
    disc(d, x, base - h, max(4, h // 3), leaf)
    disc(d, x - h // 3, base - h + h // 5, max(3, h // 4), leaf)
    disc(d, x + h // 3, base - h + h // 4, max(3, h // 4), leaf)


def cypress(d: ImageDraw.ImageDraw, x: int, base: int, h: int, color: str = "ink") -> None:
    """柏树：三层等腰三角叠起来 + 一截树干。"""
    rect(d, x - 1, base - 4, x + 2, base, "brownDeep")
    for i, (dy, half) in enumerate([(4, 4), (4 + h // 3, 6), (4 + h // 2, 8)]):
        poly(d, [(x - half, base - dy), (x + half, base - dy), (x, base - dy - h // 3 - 3)], color)


def fence(d: ImageDraw.ImageDraw, y: int, x0: int, x1: int, step: int = 18, color: str = "brownDeep") -> None:
    """木栅栏：两道横杆 + 等距立柱（线），桩头略高。"""
    rect(d, x0, y, x1, y + 1, color)
    rect(d, x0, y + 5, x1, y + 6, color)
    for x in range(x0, x1, step):
        rect(d, x, y - 2, x + 2, y + 10, color)


def flag(
    d: ImageDraw.ImageDraw,
    x: int,
    top: int,
    foot: int,
    face: str = "star",
    mark: str = "brownDeep",
    marks: bool = True,
    w: int = 18,
    h: int = 13,
) -> None:
    """旗：杆（线）+ 旗面（梯形，右缘微斜当风）+ 一块示意「字」；5px 高写不清真字。

    旗面上的字只画**一个方块**——画两笔竖划会读成「||」条码。
    """
    rect(d, x + 1, top, x + 2, foot, "brownDark")
    poly(d, [(x, top), (x + w, top + 1), (x + w, top + h - 1), (x, top + h)], face)
    if marks:
        rect(d, x + w // 2 - 3, top + 3, x + w // 2 + 2, top + h - 4, mark)


def fire(d: ImageDraw.ImageDraw, x: int, base: int, s: int = 1) -> None:
    """火：三角焰 + 圆芯 + 一圈暗红地面光（没有 alpha，光只能靠色阶）。"""
    disc(d, x, base - 1, 3 * s + 1, "redDark")
    poly(d, [(x - 2 * s, base), (x, base - 5 * s), (x + 2 * s, base)], "red")
    poly(d, [(x - 1 * s, base), (x, base - 3 * s), (x + 1 * s, base)], "star")


def lantern(d: ImageDraw.ImageDraw, x: int, y: int, r: int = 2) -> None:
    rect(d, x, y - r - 3, x + 1, y - r, "brownDark")
    disc(d, x, y, r, "redBright")
    rect(d, x - r - 1, y - 1, x + r + 2, y, "red")


def person(
    d: ImageDraw.ImageDraw,
    x: int,
    base: int,
    h: int,
    body: str = "ink",
    head: str = "",
    rim: str = "",
    tool: str = "",
) -> None:
    """一个乡民 / 兵：圆头 + 梯形身。`rim` 是肩线高光，`tool` 是举起的农具杆。"""
    hr = min(3, max(1, h // 6))
    disc(d, x, base - h + hr, hr, head or body)
    poly(
        d,
        [(x - hr - 2, base + 1), (x - hr, base - h + 2 * hr), (x + hr + 1, base - h + 2 * hr), (x + hr + 3, base + 1)],
        body,
    )
    if rim:
        rect(d, x - hr, base - h + 2 * hr, x + hr + 2, base - h + 2 * hr + 1, rim)
    if tool:
        dx = 5 if x % 2 else -5
        line(d, x, base - h + 4, x + dx, base - h - 7, tool)
        rect(d, x + dx - 1, base - h - 9, x + dx + 2, base - h - 7, tool)


def crowd_row(
    d: ImageDraw.ImageDraw,
    rnd: random.Random,
    base: int,
    x0: int,
    x1: int,
    h: int,
    step: int,
    body: str,
    head: str,
    gaps: tuple[tuple[int, int], ...] = (),
    tools: float = 0.0,
) -> None:
    """一排「象形小人」：圆头 + 梯形身，人与人之间留 2..3px 缝。

    几何风格里人群就该像一排图钉：**别让人挤成一整块**（挤成一块就读成石头堆 / 树篱）。
    分开站、各自有头有肩，远看是「很多很多人」，近看每个都是圆 + 三角。
    """
    for x in range(x0, x1, step):
        if any(g0 <= x <= g1 for g0, g1 in gaps):
            continue
        hh = h + rnd.choice([-3, -1, 0, 0, 1, 2, 3])
        cx = x + step // 2 + rnd.choice([-1, 0, 0, 1])
        person(d, cx, base + rnd.choice([-2, -1, 0, 0, 1, 2]), hh, body, head=head)
        if rnd.random() < tools:
            dx = 4 if cx % 2 else -4
            line(d, cx, base - hh + 4, cx + dx, base - hh - 6, "plumLight")
            rect(d, cx + dx - 1, base - hh - 8, cx + dx + 2, base - hh - 6, "plumLight")


def road(
    d: ImageDraw.ImageDraw,
    top_half: int,
    bottom_half: int,
    color: str = "night",
    edge: str = "plumDark",
    cx: int = 240,
) -> None:
    """路：梯形（上窄下宽）+ 两条 1px 边线，是下半屏唯一的纵深。"""
    poly(d, [(cx - top_half, GROUND_Y), (cx + top_half, GROUND_Y), (cx + bottom_half, H), (cx - bottom_half, H)], color)
    line(d, cx - top_half, GROUND_Y, cx - bottom_half, H - 1, edge)
    line(d, cx + top_half, GROUND_Y, cx + bottom_half, H - 1, edge)


def pavement(d: ImageDraw.ImageDraw, y0: int, step_x: int = 46, step_y: int = 30, color: str = "night", x_margin: int = 0) -> None:
    """石板铺装：稀疏的横缝 + 错开的纵缝（1px），把下半屏从「一块平黑」变成「有地面的地方」。

    别画成密网：缝距小于 30px 就成格子纸了；也只用 night（比 ink 亮一档），
    文字压上去的对比度只差 2:1，读得清。
    """
    row = 0
    for y in range(y0, H, step_y):
        rect(d, x_margin, y, W - x_margin, y + 1, color)
        off = 0 if row % 2 == 0 else step_x // 2
        for x in range(x_margin + off, W - x_margin, step_x):
            rect(d, x, y, x + 1, min(y + step_y, H), color)
        row += 1


def haystack(d: ImageDraw.ImageDraw, x: int, base: int, w: int, h: int) -> None:
    """草垛：大三角 + 顶上一小片亮色（被晚照到的草尖）。"""
    poly(d, [(x - w // 2, base), (x + w // 2, base), (x, base - h)], "brownDeep")
    poly(d, [(x - w // 6, base - h + 4), (x + w // 6, base - h + 4), (x, base - h)], "brown")


def hoe(d: ImageDraw.ImageDraw, x: int, y: int, lean: int = 1) -> None:
    """倒插在地里的锄头：一根斜杆 + 一小块铁刃。"""
    line(d, x, y, x + lean * 9, y - 14, "brownDark")
    rect(d, x + lean * 9 - 2, y - 16, x + lean * 9 + 2, y - 13, "plumLight")


def grass(d: ImageDraw.ImageDraw, rnd: random.Random, n: int, x0: int, x1: int, y0: int, y1: int) -> None:
    """草簇：三根短竖线，颜色压到 greenDark（亮绿会跳成噪点）。"""
    for _ in range(n):
        x = rnd.randrange(x0, x1)
        y = rnd.randrange(y0, y1)
        for dx, dy in ((-1, 0), (0, -1), (1, 0)):
            rect(d, x + dx, y + dy - 3, x + dx + 1, y + 1, "greenDark")


def back_figure(d: ImageDraw.ImageDraw, x: int, head_y: int, r: int, body: str = "ink", rim: str = "brownDeep") -> None:
    """贴底边的「背影」：只留圆头 + 一道肩线，身体出画。

    这是近景那 24px 里最划算的东西——一个大后脑勺立刻把画面从「平铺」变成「有人站在
    你前面」，而且全用 ink，文字压在它上面照样清楚。
    """
    disc(d, x, head_y, r, body)
    rect(d, x - r - 1, head_y + r + 1, x + r + 2, head_y + r + 3, rim)
    poly(d, [(x - r * 3, H), (x - r * 2, head_y + r + 3), (x + r * 2, head_y + r + 3), (x + r * 3, H)], body)


# ---------------------------------------------------------------- 交战的双方
# 1864 天京城破是五张里唯一「有两支军队」的卡，所以这一节只服务 scene_fall。
# 480×270 上认人只有三条线索，多了就糊成一团，所以每条都写死：
#   头：太平军＝**红头巾**一圈（`red`，全卡唯一的红）；清军＝**灰白帽檐**一条（`plumLight`）
#   衣：太平军＝`plumDark` 短打（褐）；清军＝`indigo` 号衣（蓝）
#   械：太平军＝**斜指的长矛**（2px 斜杆 + 三角矛头 + 红缨）；清军＝**水平的火枪**（细管 + 枪托）
# 外加阵型：清军等距一字排开、动作一致；太平军挤成一簇、高矮不齐、身子前倾。
# 这两条合起来才有「双方」，只靠颜色在压暗 0.45 之后是分不出来的。


def taiping(
    d: ImageDraw.ImageDraw,
    x: int,
    base: int,
    h: int,
    dir: int = 1,
    pose: str = "charge",
    coat: str = "ink",
) -> None:
    """太平军：红头巾 + 褐短打 + 长矛 / 大刀。`dir` 是朝向（+1 向右）。"""
    hr = min(4, max(2, h // 6))
    top = base - h
    hd = top + hr
    leg = 9 if h >= 26 else 0  # 只有近景那两个大个子够高画腿；20px 的人画腿只剩 3px，会读成钉脚
    hem = base - leg + 1
    oval(d, x - hr * 2 - 3, base - 2, x + hr * 2 + 4, base + 1, "ink")  # 脚下投影：没有它就是「飘着」
    # 身：梯形（肩 5、下摆 9）。**身必须 ink**：他背后就是 plumDark 的城墙，
    # 太平军读成「从墙里冲出来的黑影子」；身体亮一档就和墙糊成一块，只剩红点点在飘。
    poly(d, [(x - 5, hem), (x - hr, hd + hr), (x + hr + 1, hd + hr), (x + 6, hem)], coat)
    line(d, x + dir * (hr + 1), hd + hr + 1, x + dir * 5, hem - 1, "plumMid")  # 迎光侧轮廓光
    rect(d, x - hr, hd + hr, x + hr + 1, hd + hr + 1, "plumMid")  # 肩线
    if leg:
        rect(d, x - 3, base - leg, x - 1, base + 1, "ink")  # 后腿
        rect(d, x + 1 + dir, base - leg, x + 3 + dir, base + 1, "ink")  # 前腿叉开＝在冲
    disc(d, x, hd, hr, "brownDark")
    rect(d, x - hr, top, x + hr + 1, top + 2, "red")  # 红头巾（压在头顶两行）
    rect(d, x - hr - 1, top + 2, x - hr + 1, top + 4, "redDark")  # 巾脚垂在脑后
    # 红腰带：1px 一道，横在腰上。「红巾 + 黑短打」两截，人才不是一个顶着红条的柱子
    # （甲方点过名的「一排高低不齐的立柱」，根子就在这里：头是 ink、身也是 ink，整个人连成一根）。
    rect(d, x - hr - 1, hd + hr + 5, x + hr + 2, hd + hr + 7, "red")
    if pose == "raise":
        # 竖举长矛：杆从手边直上，矛头在头顶以上 —— 「冲」的姿态里最好认的一种
        sx = x + dir * 6
        rect(d, sx, top - 9, sx + 2, base - 4, "brownDark")
        poly(d, [(sx - 1, top - 13), (sx + 2, top - 9), (sx - 1, top - 7)], "plumMid")
        rect(d, sx - 1, top - 8, sx + 3, top - 6, "red")
        line(d, x + dir * 2, hd + 5, sx + 1, hd + 3, "brownDark")
    elif pose == "blade":
        # 大刀：举过肩的一把短刀（刀身 ink，只留一条刃口的亮线 —— 整片 greyPlum 会读成白翅膀）
        bx, by = x + dir * 7, hd - 5
        line(d, x + dir * 2, hd + 5, bx, by, "brownDark")
        poly(d, [(bx, by - 5), (bx + dir * 6, by - 3), (bx + dir * 2, by + 2)], "ink")
        line(d, bx, by - 5, bx + dir * 6, by - 3, "plumMid")
    else:  # charge：平端长矛往前捅
        tx, ty = x + dir * max(10, h // 2), hd - 2
        line(d, x + dir * 2, hd + 6, tx, ty, "brownDark")
        line(d, x + dir * 2, hd + 7, tx, ty + 1, "brownDark")
        poly(d, [(tx, ty - 2), (tx + dir * 3, ty), (tx, ty + 2)], "plumMid")
        rect(d, tx - dir * 4, ty + 1, tx - dir * 1, ty + 3, "red")  # 红缨


def qing(
    d: ImageDraw.ImageDraw,
    x: int,
    base: int,
    h: int,
    dir: int = -1,
    pose: str = "fire",
    coat: str = "indigo",
    flash: bool = False,
) -> None:
    """清军（湘军 / 洋枪队）：灰白帽檐 + indigo 号衣 + 水平火枪。

    阵型是这张卡的「另一半」：清军**等距、同姿势**站成一排（三排齐射），
    太平军挤成一簇、人人高度不同。两者的差别不用看脸就分得出来。
    """
    hr = min(4, max(2, h // 6))
    top = base - h
    hd = top + hr
    leg = 8 if h >= 26 else 0
    hem = base - leg + 1
    oval(d, x - hr * 2 - 3, base - 2, x + hr * 2 + 3, base + 1, "ink")  # 脚下投影
    poly(d, [(x - 4, hem), (x - hr, hd + hr), (x + hr + 1, hd + hr), (x + 5, hem)], coat)
    rect(d, x - hr, hd + hr, x + hr + 1, hd + hr + 1, "plumMid")  # 号衣肩线
    rect(d, x - 1, hd + hr + 2, x + 2, hem - 1, "plumLight")  # 号衣前襟：一排人身上同一条竖线
    if leg:
        rect(d, x - 3, base - leg, x - 1, base + 1, "ink")
        rect(d, x + 1 + dir, base - leg, x + 3 + dir, base + 1, "ink")
    disc(d, x, hd, hr, "brownDark")
    rect(d, x - hr - 1, top, x + hr + 2, top + 1, "plumLight")  # 帽檐（灰白一条）
    rect(d, x - hr, top + 1, x + hr + 1, top + 2, "ink")  # 圆顶帽
    if pose == "kneel":
        # 跪射：身子只剩半个，枪架在膝上 —— 前排跪、后排立，才像「排队齐射」
        rect(d, x + dir * 3, base - 4, x + dir * 7, base + 1, coat)
        gy = hd + 6
    elif pose == "parry":
        # 抡起来的火枪：枪托当棍子使（近战里比刺刀好画，也立刻读成「正在打」）
        line(d, x - dir * 5, hd + 4, x + dir * 5, hd - 9, "brownDeep")
        line(d, x - dir * 4, hd + 5, x + dir * 6, hd - 8, "brownDeep")
        rect(d, x + dir * 5 - 1, hd - 13, x + dir * 5 + 2, hd - 9, "ink")  # 枪口
        line(d, x - dir * 3, hd + 8, x - dir * 1, hd + 9, "brownDark")  # 握枪的手
        return
    else:
        gy = hd + 5
    mx = x + dir * max(9, h // 2)
    line(d, x, gy, mx, gy, "brownDeep")  # 枪管
    rect(d, min(x, mx) + 1, gy + 1, max(x, mx) - 1, gy + 2, "brownDeep")  # 枪身
    rect(d, mx - (1 if dir > 0 else 0), gy - 1, mx + (2 if dir > 0 else 1), gy + 1, "ink")  # 枪口
    # 刺刀：枪口前一截 4px 的亮线。一排人身上出现同一条斜线，才读成「上了刺刀的洋枪」，
    # 而不是「一排人举着棍子」—— 阵营和兵器是一起读出来的。
    line(d, mx + dir, gy, mx + dir * 5, gy - 1, "greyPlum")
    line(d, x - dir * 2, gy + 2, x + dir * 2, gy + 4, "brownDark")  # 托枪的手
    if flash:
        # 枪口焰：1px 星黄 + 一短划白烟。**只在两三支枪上点**，点多了就成一条灯带
        rect(d, mx + dir * 2, gy - 1, mx + dir * 4, gy + 1, "star")
        rect(d, mx + dir * 4, gy - 2, mx + dir * 6, gy - 1, "cream")


def fallen(
    d: ImageDraw.ImageDraw,
    x: int,
    base: int,
    h: int,
    coat: str,
    head: str = "brownDark",
    band: str = "",
    dir: int = 1,
) -> None:
    """倒在地上的人：扁椭圆当身子（**立=圆，倒=扁**），头在一端，腿是两条短线。"""
    oval(d, x - h // 2, base - 6, x + h // 2, base, coat)
    # 迎光的一条亮边：夜里一具人体全靠它和地面分开，
    # 少了它 plumDark 的尸体压在 night 上就是一块糊（v3.13 之前三具「尸体」根本看不见）。
    line(d, x - h // 2 + 2, base - 5, x + h // 2 - 3, base - 5, "plumMid")
    oval(d, x - h // 2 + 3, base - 4, x + h // 2 - 3, base - 2, "ink" if coat != "ink" else "night")
    disc(d, x + dir * (h // 2), base - 4, 2, head)
    if band:
        rect(d, x + dir * (h // 2) - 2, base - 6, x + dir * (h // 2) + 3, base - 5, band)
    line(d, x - dir * (h // 2), base - 2, x - dir * (h // 2 + 6), base + 1, "ink")


def blood_pool(d: ImageDraw.ImageDraw, rnd: random.Random, x: int, base: int, w: int = 10) -> None:
    """血泊：三四个互相咬住的暗红方块 + 一条亮红芯（圆斑会读成「红盘子」）。"""
    for i in range(4):
        bx = x + rnd.randint(-w // 2, w // 2)
        rect(d, bx - 3, base - 1 - (i % 2), bx + rnd.randint(2, 5), base + 1, "redDark")
    rect(d, x - 1, base - 1, x + 3, base, "red")


def blood_spray(d: ImageDraw.ImageDraw, rnd: random.Random, x: int, y: int, dir: int, n: int = 5, reach: int = 16) -> None:
    """溅血：从着伤处朝一侧扇形甩出去的 1px 点（越远越稀）—— 「这一下刚打中」的唯一读法。"""
    for i in range(n):
        t = (i + 1) / n
        sx = int(x + dir * reach * t)
        sy = int(y + (i - n / 2) * 1.5 * t + rnd.randint(-1, 1))
        rect(d, sx, sy, sx + 2, sy + 1, "redBright" if i % 3 == 0 else "red")


def broken_spear(d: ImageDraw.ImageDraw, x: int, base: int, dir: int = 1) -> None:
    """断矛：两截杆中间硬留 2px 断口（连在一起就读成一根完好的棍子）。"""
    line(d, x, base, x + dir * 9, base - 3, "brownDark")
    line(d, x + dir * 12, base - 5, x + dir * 19, base - 10, "brownDark")
    poly(d, [(x + dir * 19, base - 13), (x + dir * 22, base - 9), (x + dir * 18, base - 8)], "plumLight")


def shield_down(d: ImageDraw.ImageDraw, x: int, base: int, w: int = 13) -> None:
    """扔在地上的盾：扁椭圆 + 一圈暗边 + 中凸的小圆（全是「躺下」的写法）。"""
    oval(d, x - w // 2, base - 4, x + w // 2, base + 1, "brownDeep")
    oval(d, x - w // 2 + 1, base - 3, x + w // 2 - 1, base, "brownDark")
    rect(d, x - w // 2 + 2, base - 4, x + w // 2 - 2, base - 3, "plumMid")
    disc(d, x, base - 2, 2, "plumLight")


def footprints(d: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int, n: int, color: str = "night") -> None:
    """脚印：一对 2×1 的短划、交替错开。单个点读成噪点，成对才读成「有人从这儿跑过」。"""
    for i in range(n):
        t = i / max(1, n - 1)
        x = int(x0 + (x1 - x0) * t)
        y = int(y0 + (y1 - y0) * t)
        rect(d, x, y, x + 2, y + 1, color)
        rect(d, x + 3, y + 3, x + 5, y + 4, color)


def ladder(d: ImageDraw.ImageDraw, x: int, base: int, top: int, lean: int = -1) -> None:
    """靠在城墙上的云梯：两根斜杆 + 一级级横档 —— 一眼就知道这是「攻城」。"""
    x_top = x + lean * 8
    line(d, x, base, x_top, top, "brownDark")
    line(d, x + 5, base, x_top + 5, top, "brownDark")
    for i in range(1, 7):
        t = i / 7
        yy = int(base + (top - base) * t)
        xx = int(x + (x_top - x) * t)
        # 横档用 **plumLight**：两根 brownDark 的杆压在 plumDark 的墙上根本看不见，
        # 云梯只要横档亮，整架梯子就立起来了（不用描边、不用加粗）。
        line(d, xx, yy, xx + 5, yy, "plumLight")


def barricade(d: ImageDraw.ImageDraw, x: int, base: int, s: int = 1) -> None:
    """拒马：两根交叉木 + 一根横档。三角是「拦路」的几何符号，比画一堆木桩省事得多。"""
    line(d, x - 9 * s, base, x + 9 * s, base - 13 * s, "brownDeep")
    line(d, x - 9 * s, base - 13 * s, x + 9 * s, base, "brownDeep")
    line(d, x - 11 * s, base - 7 * s, x + 11 * s, base - 7 * s, "brownDark")
    line(d, x - 10 * s, base - 8 * s, x + 10 * s, base - 8 * s, "plumMid")  # 压暗后靠它认出「拒马」


def sandbags(d: ImageDraw.ImageDraw, x: int, base: int) -> None:
    """沙袋工事：三层错缝的扁方块（只画轮廓色，别用亮色 —— 它永远躺在文字底下）。"""
    for i, w in enumerate((30, 24, 16)):
        yy = base - 6 * (i + 1)
        rect(d, x - w // 2, yy, x + w // 2, yy + 5, "plumDark")
        rect(d, x - w // 2, yy, x + w // 2, yy + 1, "plumLight")  # 顶上一层亮边＝沙袋
        rect(d, x - w // 2 + 1, yy + 2, x + w // 2 - 1, yy + 3, "night")


def cart_down(d: ImageDraw.ImageDraw, x: int, base: int, w: int = 34) -> None:
    """翻倒的辎重车：一斜到底的车厢（平行四边）+ 一头一个轮 + 折断的车辕。

    三条硬规矩（都是踩出来的）：
      · 车厢必须**斜**着躺（水平的一块就是一块木板）；
      · 轮的直径不能超过车厢厚度，且必须压在下沿 —— 浮在车帮上就是「车上放了两个圈」；
      · 车身 brownDeep 起底 + 车帮一条 plumMid：比这更亮就成一块黄木板了。
    """
    # 车厢：从左下斜到右上，厚 12px
    poly(d, [(x, base - 10), (x + w, base - 22), (x + w + 3, base - 11), (x + 3, base + 1)], "brownDeep")
    poly(d, [(x, base - 10), (x + w, base - 22), (x + w, base - 19), (x, base - 7)], "brownDark")
    line(d, x + 1, base - 10, x + w - 1, base - 22, "plumMid")  # 车帮迎光的一条
    # 两个轮：一个还贴在车帮下沿，一个躺在地上
    disc(d, x + w - 1, base - 12, 5, "brownDark")
    disc(d, x + w - 1, base - 12, 2, "ink")
    oval(d, x - 13, base - 4, x - 2, base + 1, "brownDark")
    oval(d, x - 11, base - 3, x - 5, base, "ink")
    line(d, x + w + 3, base - 11, x + w + 15, base - 2, "brownDeep")  # 折断的车辕


def cannon(d: ImageDraw.ImageDraw, x: int, base: int, dir: int = 1) -> None:
    """洋炮：一根从轮心穿出去的前膛炮管 + 一个大轮 + 拖地的炮尾。

    1864 年轰开天京城墙的就是这种炮 —— 有它在，缺口才不是「自己塌的」。
    画法三条（都踩过）：
      · 炮管**先画、轮后画**（轮压在管子上，才像「穿过去」；反了只剩一个棕色月牙）；
      · 炮口用 **brownDark** 不用 ink（ink 的管口在夜色里等于没有）；
      · 管顶一道 plumLight、管底一道 ink —— 平涂的管子全靠这两条边才有体积。
    """
    poly(d, [(x - 10, base - 13), (x + dir * 26, base - 19), (x + dir * 26, base - 12), (x - 10, base - 5)], "plumDark")
    line(d, x - 10, base - 13, x + dir * 26, base - 19, "plumLight")
    line(d, x - 10, base - 5, x + dir * 26, base - 12, "ink")
    rect(d, x + dir * 24 - (2 if dir > 0 else 0), base - 20, x + dir * 26 + (1 if dir > 0 else 0), base - 11, "plumDark")
    rect(d, x + dir * 24 - (2 if dir > 0 else 0), base - 20, x + dir * 26 + (1 if dir > 0 else 0), base - 19, "plumLight")
    disc(d, x, base - 8, 8, "brownDark")  # 轮：压在炮管上
    disc(d, x, base - 8, 3, "brownDeep")
    rect(d, x - 6, base - 16, x + 7, base - 15, "plumMid")  # 轮辐上一道亮
    line(d, x - 10, base - 5, x - 19, base, "brownDeep")  # 炮尾拖地


def weapon_pile(d: ImageDraw.ImageDraw, x: int, base: int) -> None:
    """丢弃的兵器堆：三四根斜木交叉在一块，尖端压低（亮尖会跳进文字里）。"""
    for i, dx in enumerate((-8, -3, 2, 7)):
        line(d, x + dx, base, x + dx + 12, base - 5 - i, "brownDeep")
    rect(d, x - 2, base - 3, x + 9, base - 1, "brownDark")


def rubble(d: ImageDraw.ImageDraw, rnd: random.Random, y0: int, y1: int, n: int) -> None:
    """碎石：**越靠下越大**（近大远小，是不用尺子就能读出来的纵深）。

    每块只两笔：ink 投影 + plumDark 顶光。加第三笔就成纹理了，几何风格立刻没了。
    顶光只给最靠下的一小撮 —— 每块都带亮顶就是满地纸屑（v3.13 试过，像撒了一地糖）。
    """
    for _ in range(n):
        y = rnd.randrange(y0, y1)
        t = (y - GROUND_Y) / (H - GROUND_Y)
        w = 2 + int(t * 5) + rnd.randint(0, 2)
        h = 1 + int(t * 2) + rnd.randint(0, 1)
        x = rnd.randrange(2, W - 3 - w)
        rect(d, x, y + h, x + w, y + h + 1, "ink")
        rect(d, x, y, x + w, y + h, "plumDark")
        if t > 0.72 and rnd.random() < 0.35:
            rect(d, x, y, x + w, y + 1, "plumMid")


def arrows_stuck(d: ImageDraw.ImageDraw, rnd: random.Random, x: int, base: int, n: int = 4) -> None:
    """插在地上的箭：一根斜杆 + 贴着杆顶的 2×3 尾羽。

    尾羽**必须顺着杆**：横着放一块 3×2 的亮片，配上下面的细杆就是一个「三脚架」
    （v3.13 试过，满地看着像一堆小天线）。
    """
    for i in range(n):
        ax = x + i * 7 + rnd.randint(-1, 1)
        lean = rnd.choice((-5, -4, 4, 5))
        tip = base - 13 - rnd.randint(0, 4)
        line(d, ax, base, ax + lean, tip, "brownDeep")
        rect(d, ax + lean + (1 if lean > 0 else -2), tip, ax + lean + (2 if lean > 0 else -1), tip + 3, "greyPlum")


def pike_stuck(d: ImageDraw.ImageDraw, x: int, base: int, h: int, lean: int = 0, tassel: str = "redDark") -> None:
    """插进土里的长矛（近景用）：一根几乎直的杆 + 小矛尖 + 红缨。

    前景最便宜的东西就是一根竖线 —— 它把画框「立」起来，比再画十具尸体都管用。
    矛尖别做大：5px 的亮三角在近景里读成一支蜡烛。
    """
    line(d, x, base, x + lean, base - h, "brownDeep")
    poly(d, [(x + lean - 1, base - h - 4), (x + lean + 1, base - h), (x + lean - 2, base - h + 1)], "greyPlum")
    rect(d, x + lean - 2, base - h + 1, x + lean + 2, base - h + 2, tassel)


def barrel_down(d: ImageDraw.ImageDraw, x: int, base: int, w: int = 20) -> None:
    """翻倒的水桶：横躺的桶（方 + 两道亮箍）+ 流出来的一摊水（night 扁椭圆）。"""
    rect(d, x, base - 12, x + w, base, "brownDeep")
    rect(d, x, base - 12, x + w, base - 11, "brownDark")
    rect(d, x + 5, base - 11, x + 6, base, "brownDark")
    rect(d, x + w - 6, base - 11, x + w - 5, base, "brownDark")
    rect(d, x + 1, base - 3, x + w - 1, base - 2, "plumLight")  # 桶口的一道反光，横桶才不是一块砖
    oval(d, x + w, base - 3, x + w + 16, base + 1, "night")


def drum_down(d: ImageDraw.ImageDraw, x: int, base: int) -> None:
    """丢下的军鼓：一个立在地上的短柱 + 上下两道亮箍 + 一道 X 绳。

    **不能画成扁椭圆 + 一条直亮边**：那在 480 宽下读成一个「带盖的木箱」（v3.13 试过）。
    """
    rect(d, x - 7, base - 12, x + 7, base, "brownDeep")
    rect(d, x - 7, base - 12, x + 7, base - 11, "plumMid")  # 上箍
    rect(d, x - 7, base - 2, x + 7, base - 1, "plumMid")    # 下箍
    line(d, x - 5, base - 9, x + 5, base - 4, "brownDark")  # X 绳
    line(d, x + 5, base - 9, x - 5, base - 4, "brownDark")


def helmet_down(d: ImageDraw.ImageDraw, x: int, base: int) -> None:
    """滚落的圆顶帽：半个圆 + 一条帽檐线，比整圆更像「掉在地上」。"""
    half_disc(d, x, base, 4, "plumDark")
    rect(d, x - 6, base, x + 7, base + 1, "plumMid")


# ---------------------------------------------------------------- 五种地方
def scene_village(d: ImageDraw.ImageDraw, rnd: random.Random) -> None:
    """1851 广西桂平 · 金田起义：峰林、竹林、茅屋、团营（人群是唯一主体）。

    层次（由远及近，画的时候也按这个顺序，后画的压前画的）：
      天光 → 峰林两层 → 田块 / 黄泥路 → 竹林 → 茅屋 → 栅栏 → 四排乡民 → 旗与篝火 → 近景
    """
    sky(d)
    stars(d, rnd, 20)
    clouds(d, rnd, 3)
    disc(d, 44, 30, 9, "plumMid")
    ring(d, 44, 30, 10, "plumLight")

    # 远层峰林（plumDark，被雾漂白）→ 近层（night），顶压到 44..56，把天空吃掉一半
    for cx, top, half in ((30, 52, 44), (128, 44, 36), (236, 54, 30), (338, 46, 34), (444, 50, 46)):
        karst(d, cx, top, half, "plumDark")
    for cx, top, half in ((86, 58, 30), (188, 62, 22), (292, 58, 24), (396, 60, 30)):
        karst(d, cx, top, half, "night")

    # ---- 地面：先铺整块暗底，再铺两侧田块与中间黄泥路（透视靠斜向田埂） ----
    band(d, HORIZON, H, "ink")
    poly(d, [(0, 106), (222, 106), (168, H), (0, H)], "night")
    poly(d, [(W, 106), (258, 106), (312, H), (W, H)], "night")
    poly(d, [(222, 106), (258, 106), (312, H), (168, H)], "ink")
    line(d, 222, 106, 168, H - 1, "plumDark")
    line(d, 258, 106, 312, H - 1, "plumDark")
    # 田块内部的埂：短横段 + 一小块更暗的秧田，别画成「从角上射出的光线」
    for i, y in enumerate((150, 190, 230)):
        rect(d, 0, y, 84 - i * 18, y + 1, "plumDark")
        rect(d, 0, y + 1, 76 - i * 18, y + 22, "ink")
        rect(d, 396 + i * 18, y, W, y + 1, "plumDark")
        rect(d, 404 + i * 18, y + 1, W, y + 22, "ink")

    # 竹林：左右两条边（文字块从 x96 起，全在它外侧），高度顶到 46
    for i in range(9):
        bamboo(d, 4 + i * 5, 112, 46 + (i * 7) % 18, rnd)
        bamboo(d, 444 + i * 5, 112, 42 + (i * 9) % 20, rnd)

    # 茅屋：左二右二，墙高 20 让三角草顶从人头上冒出来
    hut(d, 42, 38, 21)
    hut(d, 90, 26, 15)
    hut(d, 358, 36, 20)
    hut(d, 400, 24, 14)
    for sx in (60, 374):  # 炊烟：两缕窄团
        for i in range(4):
            rect(d, sx - 1 + i, 60 - i * 5, sx + 2 + i, 63 - i * 5, "plumDark")

    # 木栅栏（营盘边界）：只铺左右两段，中间让给人群
    fence(d, 104, 0, 132, 20)
    fence(d, 104, 348, W, 20)

    # ---- 团营：四排乡民，越近越大越亮（night → plumDark），簇间留真空 ----
    crowd_row(d, rnd, 116, 2, 478, 15, 7, "night", "night", gaps=((148, 170), (314, 336)))
    crowd_row(d, rnd, 132, 4, 476, 21, 9, "night", "plumDark", gaps=((150, 168), (316, 334)), tools=0.16)
    crowd_row(d, rnd, 156, 54, 430, 27, 13, "plumDark", "brownDeep", gaps=((148, 170), (314, 336)), tools=0.26)
    crowd_row(d, rnd, 184, 120, 360, 33, 19, "plumDark", "brownDeep", tools=0.32)

    # 两面「太平」黄旗 + 两面素旗：杆插在人群里，旗面抬到地点行以下（72）
    flag(d, 108, 58, 190)
    flag(d, 348, 58, 190)
    flag(d, 80, 72, 184, marks=False, face="plumLight", w=15, h=11)
    flag(d, 394, 72, 184, marks=False, face="plumLight", w=15, h=11)

    # 篝火：两堆，落在人缝里，把人群切成三段
    fire(d, 159, 168, 1)
    fire(d, 325, 168, 1)
    for sx in (159, 325):
        for i in range(3):
            rect(d, sx - 1 + i, 148 - i * 4, sx + 1 + i, 151 - i * 4, "plumDark")

    # 近景：草垛 / 倒插的农具 / 草簇 / 贴底边的两个背影（把画面兜住）
    haystack(d, 56, 268, 40, 26)
    haystack(d, 424, 262, 30, 20)
    hoe(d, 100, 256, 1)
    hoe(d, 388, 250, -1)
    rect(d, 118, 264, 146, 266, "brownDeep")
    rect(d, 366, 268, 392, 270, "brownDeep")
    # 文字区两侧（x<96 / x>442）是唯一能放高东西的地方：两丛竹 + 一棵树把画面框住
    for i in range(5):
        bamboo(d, 2 + i * 6, 210, 96 + (i * 11) % 26, rnd)
        bamboo(d, 450 + i * 6, 206, 92 + (i * 13) % 28, rnd)
    tree(d, 462, 214, 54, "night")
    grass(d, rnd, 22, 4, 90, 200, 268)
    grass(d, rnd, 22, 452, 478, 196, 266)
    back_figure(d, 96, 234, 10)
    back_figure(d, 390, 240, 9)


def scene_city(d: ImageDraw.ImageDraw, rnd: random.Random) -> None:
    """天京 · 天王府 / 东王府：城墙、垛口、两座门楼、中央城楼、大拱门、御道、石狮。"""
    sky(d)
    stars(d, rnd, 16)
    clouds(d, rnd, 3)
    # 月：右上方大圆 + 外环，一条云带横切（几何风格的「云遮月」）
    disc(d, 400, 30, 15, "plumMid")
    ring(d, 400, 30, 16, "plumLight")
    rect(d, 372, 33, 430, 35, "plumDark")

    # 远景：左右各一座塔（在地点行外侧），中间留空给字
    for cx in (34, 448):
        for i in range(4):
            half = 11 - i * 2
            rect(d, cx - half, 62 - i * 9, cx + half, 71 - i * 9, "night")
            rect(d, cx - half - 2, 61 - i * 9, cx + half + 2, 62 - i * 9, "plumDark")
        rect(d, cx - 1, 26, cx + 1, 32, "plumLight")
        disc(d, cx, 24, 2, "plumLight")

    # 城墙：56..110（比原来厚一倍），垛口 46..56 —— 空当只有 5px，不会读成虚线
    rect(d, 0, 50, W, GROUND_Y, "night")
    parapet(d, 50)
    rect(d, 0, 68, W, 69, "plumDark")  # 墙头走道线
    for bx0, bx1 in ((120, 176), (304, 360)):
        # 敌台也用斜切马面，但这一段是「城楼之间的凸台」，要自带压顶（不然顶上一截
        # 光秃的梯形会读成一顶帐篷）。箭孔只挖在台身里，别落到墙面上去。
        bastion(d, bx0, bx1, 38, GROUND_Y, chamfer=7)
        parapet(d, 38, bx0 + 7, bx1 - 7, "plumMid", "plumLight")
        for ax in range(bx0 + 16, bx1 - 13, 20):
            rect(d, ax, 58, ax + 4, 64, "ink")
    rect(d, 0, GROUND_Y - 1, W, GROUND_Y, "ink")

    # 两座门楼：本体 plumDark（比城墙亮一档才浮得出来），屋顶 ink，顶到 30
    for cx in (86, 394):
        half = 34
        rect(d, cx - half, 44, cx + half, GROUND_Y, "plumDark")
        rooftop(d, cx - half - 10, cx + half + 10, 30, 46, "ink", "plumDark")
        disc(d, cx - half + 6, 28, 2, "plumDark")
        disc(d, cx + half - 6, 28, 2, "plumDark")
        # 窗：两组方窗，暖红
        for wx in (cx - 20, cx + 6):
            rect(d, wx, 54, wx + 8, 66, "redBright")
            rect(d, wx - 1, 53, wx + 9, 54, "ink")
            rect(d, wx + 3, 54, wx + 5, 66, "brownDark")
        # 檐下灯笼一对
        lantern(d, cx - half + 4, 50, 2)
        lantern(d, cx + half - 4, 50, 2)

    # 中央城楼：整块用 ink（近黑），地点行的浅字压上去仍然清楚
    rect(d, 202, 62, 278, 79, "ink")
    rooftop(d, 190, 290, 48, 63, "ink", "plumDark")
    for wx in (212, 254):
        rect(d, wx, 64, wx + 12, 74, "star")
        rect(d, wx + 5, 64, wx + 7, 74, "brownDeep")
    # 城头两面旗（矩形，不是燕尾 —— 燕尾在 13px 高时读成一个箭头）
    for px in (204, 268):
        flag(d, px, 40, 62, w=11, h=11, marks=False)

    # 城头火把与墙灯（圆）：一条暖点沿墙走，只放四个
    for cx in (160, 320):
        disc(d, cx, 60, 2, "redBright")
        disc(d, cx, 60, 1, "star")
    for cx in (130, 350):
        disc(d, cx, 84, 1, "star")

    # 城门：大拱（36px 高）+ 门内三层暖光（全卡唯一高光）
    arch(d, 240, GATE_TOP, GROUND_Y, GATE_R, "ink")
    arch(d, 240, GATE_TOP + 6, GROUND_Y, GATE_R - 6, "star")
    arch(d, 240, GATE_TOP + 11, GROUND_Y, GATE_R - 11, "cream")
    lantern(d, 208, 84, 2)
    lantern(d, 272, 84, 2)

    # 庭院石板：稀疏网格，只在御道两侧（中间留给路）
    pavement(d, 118, 58, 40)
    # 御道：梯形铺到画外；石阶三级（方），一级比一级宽
    poly(d, [(222, GROUND_Y), (258, GROUND_Y), (330, H), (150, H)], "night")
    line(d, 222, GROUND_Y, 150, H - 1, "plumDark")
    line(d, 258, GROUND_Y, 330, H - 1, "plumDark")
    for i in range(3):
        w0 = 26 + i * 6
        rect(d, 240 - w0, GROUND_Y + 2 + i * 4, 240 + w0, GROUND_Y + 3 + i * 4, "plumDark")

    # 石狮（门前一对）：底座 + 身 + 头，三块几何体，站在文字块顶边
    for sx in (196, 284):
        rect(d, sx - 7, 106, sx + 7, GROUND_Y + 2, "plumDark")
        poly(d, [(sx - 5, 106), (sx - 3, 96), (sx + 3, 96), (sx + 5, 106)], "night")
        disc(d, sx, 93, 4, "night")
        rect(d, sx - 4, 91, sx + 4, 93, "plumLight")

    # 庭院：两根旗杆（文字块外侧）+ 两个火盆 + 少数石板缝（只在两侧）
    for px in (46, 430):
        rect(d, px, GROUND_Y + 2, px + 2, 240, "plumDark")
        rect(d, px - 6, 240, px + 8, 242, "plumDark")
        disc(d, px + 1, GROUND_Y, 2, "plumDark")
    fire(d, 152, GROUND_Y + 2, 1)
    fire(d, 328, GROUND_Y + 2, 1)
    for px in (52, 424):  # 庭燎：一根高杆挑个火盆，是两侧竖条里唯一的暖点
        rect(d, px, 112, px + 3, 186, "plumDark")
        rect(d, px - 6, 184, px + 9, 188, "plumDark")
        fire(d, px + 1, 186, 1)
    for y in (150, 196):
        rect(d, 0, y, 96, y + 1, "plumDark")
        rect(d, 442, y, W, y + 1, "plumDark")
    # 近景：三级石阶 + 两个持矛的兵（在文字块外侧）
    for i in range(3):
        rect(d, i * 7, 250 + i * 6, W - i * 7, 252 + i * 6, "plumDark")
    rect(d, 0, 268, W, H, "night")
    person(d, 30, 268, 30, "ink", head="brownDeep", rim="brown", tool="plumLight")
    person(d, 452, 266, 28, "ink", head="brownDeep", rim="brown", tool="plumLight")


def scene_fall(d: ImageDraw.ImageDraw, rnd: random.Random) -> None:
    """1864 天京 · 城墙缺口：高大墙体 + 阶梯断口 + 缺口里的火 / 烟 / 碎石。

    这面墙占 46..110 共 64px，是一整片平色会很空，所以给它加三样「几何结构」：
      · 两段**斜切马面**（收分梯形，靠两条斜边凸出来，顶面由墙头压顶收口）
      · 两条**墙身石缝**（1px 横线；不画箭孔 —— 夜色里的方孔读成窗）
      · 墙根一条暗线 + 被火染红的墙脚
    """
    # 天：不画 `sky()` 那五条色带，画一整片硝烟（v3.14）。
    # **没有星、没有月、没有天边亮带** —— 这个夜里抬头只有烟。
    # 烟单独画在一张图上，因为豁口待会儿要逐行回填：直接读它的像素，就不会有两份「天」。
    smoke = make_smoke_sky(rnd)
    canvas_of(d).paste(smoke, (0, 0))
    smoke_px = smoke.load()

    gap_l, gap_r = 200, 280                       # 缺口在地面处的左右边界
    wall_l, wall_r = 46, 54                        # 两段的墙头高度（左高右低，塌口不会对称）
    # 豁口剖面：(起 y, 止 y, 这一层的墙边 x)。越往上墙越窄 —— 砖石是往里塌的，
    # 所以缺口**上宽下窄**，这也是豁口读得出来的唯一依据。
    LSTEP = ((wall_l, 60, 178), (60, 76, 190), (76, GROUND_Y, gap_l))
    RSTEP = ((wall_r, 68, 302), (68, 84, 290), (84, GROUND_Y, gap_r))
    SEGS = ((0, gap_l, wall_l), (gap_r, W, wall_r))

    def edge(steps: tuple[tuple[int, int, int], ...], y: int) -> int:
        for y0, y1, x in steps:
            if y0 <= y < y1:
                return x
        return steps[-1][2]

    # 墙身铺 plumDark：这张卡这段压暗系数在 0.6 以上，night 压完和 ink 地面只差
    # 五六个色阶，墙就没了（v3.12 之前正是「两条浮着的横线」）。分层只用 1px 硬线。
    for x0, x1, top in SEGS:
        rect(d, x0, top, x1, GROUND_Y, "plumDark")

    # 抠豁口：逐行把天回填进去 —— 豁口于是长在剪影上，而不是墙上挖的矩形洞。
    # 79 行以下不再是天，是城里的黑；火在洞口底下烧，把这一段照成暗红。
    # 天是一叠烟，所以**按像素问天空图**，同色合并成一段再画（逐像素画会留竖缝，也慢）。
    # 烟里有一档 `plumDark` 正好和墙身同色：照抄的话豁口会整块隐形，只剩上下两截暗，
    # 读成一个断层。所以这一档必须换成 `night` —— 破口的边缘靠的就是这一档色差。
    for y in range(wall_l, GROUND_Y):
        lx = edge(LSTEP, y)
        rx = edge(RSTEP, y) if y >= wall_r else gap_r  # 右段还没起头时，右边本来就只有天
        if lx >= rx:
            continue
        if y >= HORIZON:
            rect(d, lx, y, rx, y + 1, "ink")
            continue
        run_x, run_name = lx, RGB_TO_NAME[smoke_px[lx, y]]
        for x in range(lx + 1, rx):
            name = RGB_TO_NAME[smoke_px[x, y]]
            if name != run_name:
                rect(d, run_x, y, x, y + 1, "night" if run_name == "plumDark" else run_name)
                run_x, run_name = x, name
        rect(d, run_x, y, rx, y + 1, "night" if run_name == "plumDark" else run_name)

    # 洞里的火：**只有洞底那一层是亮的**，往上全是城里的黑 —— 洞里的火照不亮洞顶。
    # 两条弯路都试过：把整条豁口铺红＝「洞里挂了一条红横幅」；做成上窄下宽的锥形
    # ＝「一顶红帐篷」。火光只能是地面上的一个池子，剩下的交给火苗和烟。
    rect(d, 196, 96, 284, GROUND_Y, "redDark")
    rect(d, 206, 103, 274, GROUND_Y, "red")

    # 墙身石缝：只画在主墙上（1px ink），并且先于马面 —— 否则会把马面切成几节
    for steps, x0 in ((LSTEP, 0), (RSTEP, gap_r)):
        for cy in (70, 88):
            rect(d, x0, cy, edge(steps, cy), cy + 1, "ink")

    # 斜切马面：夹在「墙身」与「压顶」之间 —— 顶面让 parapet 收口，下碱贴到墙脚
    for bx0, bx1, by in ((74, 148, wall_l - 2), (332, 406, wall_r - 2)):
        bastion(d, bx0, bx1, by, GROUND_Y, body="plumMid", chamfer=10)

    # 压顶：平墙一段 + 每一级错台各一小段（断口就是靠这几段亮边读出来的）
    parapet(d, wall_l, 0, 178, "plumMid", "plumLight")
    parapet(d, 60, 178, 190, "plumMid", "plumLight")
    parapet(d, 76, 190, gap_l, "plumMid", "plumLight")
    parapet(d, wall_r, 302, W, "plumMid", "plumLight")
    parapet(d, 68, 290, 302, "plumMid", "plumLight")
    parapet(d, 84, gap_r, 290, "plumMid", "plumLight")

    # 墙基条石：整段通铺（马面下碱压在它上面，看起来才像「墙脚比墙身高一截」）
    for x0, x1 in ((0, gap_l), (gap_r, W)):
        rect(d, x0, GROUND_Y - 7, x1, GROUND_Y, "night")
        rect(d, x0, GROUND_Y - 8, x1, GROUND_Y - 7, "night")
        rect(d, x0, GROUND_Y - 1, x1, GROUND_Y, "ink")         # 压地缝：把墙和地分开

    # 缺口里的火：**三角火苗** + 一条窄的光晕，别堆成一整块「红蛋糕」
    # 光晕只铺缺口中间 44px（宽了就是一块红板），火苗高低起伏才有烧起来的样子
    # 洞底再压一道更亮的窄带：三层（redDark / red / redBright）就有「深处更热」的读法
    rect(d, 216, 106, 264, GROUND_Y, "redBright")
    for fx, fh, fw in ((210, 14, 5), (222, 22, 7), (236, 30, 9), (252, 24, 8), (266, 16, 6), (276, 11, 4)):
        poly(d, [(fx - fw, GROUND_Y), (fx, GROUND_Y - fh), (fx + fw, GROUND_Y)], "red")
        poly(d, [(fx - fw // 2, GROUND_Y), (fx, GROUND_Y - fh * 2 // 3), (fx + fw // 2, GROUND_Y)], "redBright")
        poly(d, [(fx - fw // 3, GROUND_Y), (fx, GROUND_Y - fh // 3), (fx + fw // 3, GROUND_Y)], "star")
    # 缺口两侧的墙脚被火光染红：两段错台，齐边的矩形会在墙上贴出两个红方块
    rect(d, gap_l - 24, 98, gap_l - 8, GROUND_Y, "redDark")
    rect(d, gap_l - 12, 104, gap_l - 4, GROUND_Y, "redDark")
    rect(d, gap_r + 8, 100, gap_r + 24, GROUND_Y, "redDark")
    rect(d, gap_r + 4, 105, gap_r + 12, GROUND_Y, "redDark")

    # 缺口里的碎石堆（阶梯状小方块，压住火的下半截）
    for i in range(24):
        x = gap_l - 6 + ((i * 29) % (gap_r - gap_l + 12))
        h = 4 + ((i * 7) % 11)
        rect(d, x, GROUND_Y - h, x + 6, GROUND_Y, "ink")
        rect(d, x + 1, GROUND_Y - h - 2, x + 4, GROUND_Y - h, "plumDark")

    # 火：缺口中央最大，两侧与墙头各一小堆
    fire(d, 240, GROUND_Y, 2)
    fire(d, gap_l + 10, GROUND_Y - 4, 1)
    fire(d, gap_r - 8, GROUND_Y - 6, 1)
    fire(d, 74, GROUND_Y, 1)
    fire(d, 404, GROUND_Y - 2, 1)

    # 烟：一串**圆团**往上（圆是这套几何语言里唯一的「烟」），越往上越大越淡。
    # 只铺在豁口的上半截：再往下就压到火苗上了，会读成火里破了几个洞。
    for cx, top in ((248, 40), (218, 52)):
        for i in range(3):
            disc(d, cx + (i % 2) * 3 - 2, top + i * 9, 3 + i, "plumDark")
    # 飞散的火星（1px 方点）
    for _ in range(18):
        x = rnd.randrange(170, 310)
        y = rnd.randrange(30, 96)
        rect(d, x, y, x + 1, y + 1, rnd.choice(["star", "redSoft", "redDark"]))

    # ============ 下半屏：地面 → 火光照出的土路 → 碎石 ============
    # 地面铺 night（比 ink 亮一档）：太平军是 ink 剪影，站在 night 上才立得住；
    # 铺 ink 的话，人在纯黑里只剩几个红点点在飘（v3.12 之前就是这样）。
    rect(d, 0, GROUND_Y, W, H, "night")

    # 火光照出来的土路：点光源的锥形，越靠近画面越宽 —— 这是全卡唯一的中轴。
    # 填 **plumDark**，比四周亮一档：读成「被踩烂、被火照着的浮土」，不是一道黑坑。
    # 边线只用 1px ink 收边、再沿边撒一层土块 —— **不许做成阶梯**：
    # 一段段错台在 480 宽下读成一级级台阶（v3.13 试过，像 bug）。
    poly(d, [(210, GROUND_Y), (270, GROUND_Y), (372, H), (108, H)], "plumDark")
    # 路肩：**不画边线**（两条亮线读成一条跑道），改成沿边一溜小土块 ——
    # 压暗 45% 之后，只有这些亮一点的土块还能把「路边」指出来。
    for i in range(22):
        t = i / 21
        ey = int(GROUND_Y + (H - GROUND_Y) * t)
        ew = 1 + int(2 * (1 - t))
        for sg in (-1, 1):
            ex = int(240 + sg * (30 + 102 * t)) + sg * rnd.randint(0, 4)
            rect(d, ex - ew, ey, ex + ew + 1, ey + 2, "plumMid")

    # 车辙：两道被压出来的凹槽，**断续**（连成两条直线就是铁轨），随路面一起张开
    for ry in range(GROUND_Y + 9, H, 9):
        t = (ry - GROUND_Y) / (H - GROUND_Y)
        for s in (-1, 1):
            rx = 240 + s * (10 + int(t * 66))
            rect(d, rx, ry, rx + 5 + int(t * 5), ry + 2, "ink")

    # 坑洼：路面上的 ink 斑（**不成排** —— 成排就成铺装了）
    for _ in range(34):
        x = rnd.randrange(0, W - 14)
        py = rnd.randrange(116, 262)
        rect(d, x, py, x + rnd.randint(4, 12), py + rnd.randint(2, 4), "ink")

    # 碎石：整片地面都有，越靠下越大
    rubble(d, rnd, 116, 254, 104)

    # 尘土：**不能画成贴地的扁片**（试过两版：浅色椭圆读成「一排水坑/荷叶」）。
    # 没有 alpha 就只能画成空气里的浮尘：1px 的 plumMid 点，撒在冲杀带上方。
    for _ in range(26):
        mx = rnd.randrange(8, W - 8)
        my = rnd.randrange(100, 128)
        rect(d, mx, my, mx + 1, my + 1, "plumMid")

    # 硝烟：清军枪口那几道横着的淡灰 —— 「齐射」不画烟就只能看出一排人举着棍子。
    # 只放在两队枪口前面、2px 厚，多了就成一条雾带。
    for x, y, dr in ((100, 96, 1), (128, 94, 1), (356, 96, -1), (386, 94, -1), (412, 97, -1)):
        for i in range(3):  # 三级小团往上飘：一条 2px 的实心横杠会读成一根白棍
            rect(d, x + dr * i * 4, y - i * 2, x + dr * i * 4 + 3, y - i * 2 + 1, "plumLight" if i == 0 else "plumMid")

    # 被踩翻的浮土：路面上的 night 斑（比 plumDark 暗一档 = 翻起来的湿土）
    for x, w, py in ((150, 34, 152), (300, 28, 158), (196, 40, 176), (330, 32, 182), (120, 36, 206), (286, 44, 214)):
        oval(d, x, py - 3, x + w, py + 2, "night")

    # ---- 交战带（96..132）：整条前线的接战面 ----
    # 三档身高 = 三档纵深（30 近 / 24..27 中 / 17 远），一律踩在地面线上。
    # 云梯先画（在墙前、在人后）：一眼认出这是攻城，不是两群人在墙下站着。
    ladder(d, 372, GROUND_Y, 66)

    # 清军左翼：后排立射 + 前排跪射 —— 等距、同姿势、同高度，「齐」本身就是阵营信号
    for x in (24, 48, 72):
        qing(d, x, 113, 26, dir=1, pose="fire", flash=(x == 48))
    for x in (36, 60, 84):
        qing(d, x, 122, 21, dir=1, pose="kneel")

    # 左接触点：清军抡枪托挡、太平军的矛尖顶到他胸前三格 —— 两个阵营在这里**接上**
    qing(d, 100, 131, 30, dir=1, pose="parry")
    taiping(d, 122, 132, 30, dir=-1, pose="charge")
    blood_spray(d, rnd, 106, 114, -1, 3, 8)

    # 太平军左簇：从缺口挤出来，一路顶到接触点（两军之间不留真空）
    for x, hh, pose in ((138, 27, "blade"), (152, 24, "charge"), (166, 28, "raise")):
        taiping(d, x, 129 + (x % 3), hh, dir=-1, pose=pose)

    # 缺口两沿 + 火里：最小最暗的一档（纵深就是靠这一档读出来的）
    taiping(d, 196, 117, 17, dir=-1, pose="charge")
    taiping(d, 210, 125, 24, dir=-1, pose="raise")
    taiping(d, 254, 123, 23, dir=1, pose="blade")
    taiping(d, 272, 117, 17, dir=1, pose="charge")

    # 太平军右簇
    for x, hh, pose in ((292, 24, "charge"), (306, 27, "raise"), (322, 23, "blade")):
        taiping(d, x, 129 + (x % 3), hh, dir=1, pose=pose)

    # 右接触点：镜像 —— 太平军的大刀正劈下来
    taiping(d, 344, 132, 30, dir=1, pose="blade")
    qing(d, 366, 131, 30, dir=-1, pose="parry")
    blood_spray(d, rnd, 356, 112, -1, 3, 8)

    # 清军右翼
    for x in (392, 416, 440):
        qing(d, x, 113, 26, dir=-1, pose="fire", flash=(x == 416))
    for x in (404, 428, 452):
        qing(d, x, 122, 21, dir=-1, pose="kneel")

    # 两杆旗 = 两个阵营的名字：太平军的红旗插在缺口左沿，清军的号旗压在右墙头。
    # 全卡没有第二处能像这两面旗一样，一眼分出「谁是谁」。
    flag(d, 168, 66, 118, face="red", mark="cream", w=13, h=20)
    flag(d, 316, 72, 116, face="indigo", mark="plumLight", w=12, h=16)

    # 倒在接触点上的人：**左一右一，别满地都倒** —— 都倒光了就没有「还在打」
    fallen(d, 90, 141, 18, "indigo", band="plumLight", dir=1)
    blood_pool(d, rnd, 92, 146, 22)
    fallen(d, 380, 142, 17, "ink", band="red", dir=-1)
    blood_pool(d, rnd, 382, 147, 20)

    # 血痕拖拽：从倒地处往画外拖出的一道暗红 —— 「有人被拖走了」比血泊更现场
    for bx, by, w in ((96, 150, 9), (104, 159, 8), (111, 169, 7), (117, 180, 6), (122, 192, 5)):
        rect(d, bx, by, bx + w, by + 2, "redDark")

    # 脚印：两串朝缺口跑进去（一对短划 + 交替错开；单个点只会读成噪点）
    footprints(d, 14, 246, 152, 174, 9, "ink")
    footprints(d, 470, 240, 330, 178, 9, "ink")
    footprints(d, 196, 262, 236, 206, 5, "ink")

    # ---- 前排废墟（134..174）：正文信息块从 170 才开始，这 40px 是「残迹」唯一看得清的带 ----
    # 每件都是 ink / brownDeep 起底 + 1px 亮边：压在 plumDark 的地上才不糊成一个黑疙瘩。
    cart_down(d, 142, 182, 34)        # 翻倒的辎重车（左）
    disc(d, 196, 180, 6, "brownDark")  # 滚出去的一个轮
    disc(d, 196, 180, 2, "ink")
    shield_down(d, 234, 160, 14)      # 丢下的盾（躺下＝扁）
    drum_down(d, 272, 166)            # 军鼓
    barrel_down(d, 302, 164)          # 翻倒的水桶
    helmet_down(d, 170, 152)          # 滚落的圆顶帽
    helmet_down(d, 346, 170)
    sandbags(d, 392, 172)             # 清军的沙袋工事（右）
    barricade(d, 432, 168, 1)         # 拒马
    broken_spear(d, 116, 154, 1)
    broken_spear(d, 364, 154, -1)
    arrows_stuck(d, rnd, 216, 172, 3)
    cannon(d, 54, 178, 1)  # 洋炮压在左竖带：文字块从 x=96 起，这条带子是全卡唯一「无字」的地面

    # ---- 文字块底下（174..246）：只给轮廓级的东西，认得出是什么，但不抢字 ----
    fallen(d, 330, 196, 18, "ink", band="red", dir=1)   # 倒在路当中的第三个
    blood_pool(d, rnd, 336, 199, 18)
    blood_spray(d, rnd, 318, 182, -1, 3, 9)
    pike_stuck(d, 402, 214, 26, lean=6)                 # 斜插在土里的长矛
    weapon_pile(d, 380, 228)
    arrows_stuck(d, rnd, 150, 198, 3)
    arrows_stuck(d, rnd, 330, 208, 3)
    weapon_pile(d, 246, 230)
    weapon_pile(d, 452, 216)
    fallen(d, 206, 208, 17, "ink", band="red", dir=1)  # 又躺下一个，倒在车后面
    blood_pool(d, rnd, 210, 211, 12)

    # 烧着的辎重车（近景右侧）：两个轮（圆）+ 车厢（方）+ 火
    disc(d, 344, 262, 7, "ink")
    disc(d, 378, 262, 7, "ink")
    disc(d, 344, 262, 3, "brownDark")
    disc(d, 378, 262, 3, "brownDark")
    rect(d, 332, 244, 390, 258, "brownDeep")
    rect(d, 332, 243, 390, 245, "brownDark")
    fire(d, 360, 244, 2)

    # 近景左竖条（x<96，文字块外侧）：一太平军一清军贴身肉搏 —— 大个子给足现场感
    rect(d, 30, 252, 96, 270, "plumDark")  # 脚下一堆塌下来的砖
    rect(d, 30, 250, 96, 252, "plumMid")
    qing(d, 80, 246, 30, dir=-1, pose="parry")
    taiping(d, 52, 248, 36, dir=1, pose="charge")
    blood_spray(d, rnd, 72, 218, 1, 3, 7)
    fallen(d, 66, 264, 16, "ink", band="red", dir=-1)
    blood_pool(d, rnd, 74, 267, 14)

    # 近景右竖条：一个清军刚放完一枪，枪口还垂着
    qing(d, 460, 250, 30, dir=-1, pose="fire")
    shield_down(d, 466, 268, 16)

    # ---- 最前锋（246..270）：躺着的躯体 / 踩过的旗 / 插进土里的长矛 ----
    fallen(d, 118, 266, 19, "indigo", band="plumLight", dir=1)
    blood_pool(d, rnd, 122, 268, 14)
    pike_stuck(d, 104, 270, 30, lean=5, tassel="red")   # 插进土里的长矛：前景最便宜的一根竖线
    pike_stuck(d, 402, 270, 28, lean=-4)
    # 被踩过的军旗：一块红面 + 断成两截的杆（断口 8px，接上就读成一根好杆）
    poly(d, [(286, 256), (340, 252), (346, 264), (292, 268)], "redDark")
    poly(d, [(300, 255), (326, 253), (330, 258), (304, 260)], "red")
    rect(d, 276, 256, 288, 258, "brownDark")
    rect(d, 344, 264, 354, 266, "brownDark")
    arrows_stuck(d, rnd, 246, 268, 3)
    pike_stuck(d, 436, 268, 24, lean=-5)
    helmet_down(d, 300, 266)
    blood_pool(d, rnd, 270, 266, 12)

    # 近景：两段断墙 + 草簇（底边的框）
    rect(d, 0, 250, 58, 270, "plumDark")
    rect(d, 0, 248, 58, 250, "plumMid")
    rect(d, 428, 256, W, 270, "plumDark")
    rect(d, 428, 254, W, 256, "plumMid")
    grass(d, rnd, 12, 2, 30, 246, 268)
    grass(d, rnd, 12, 398, 426, 248, 266)
    # 左边缘一截没塌完的墙垛：整张卡的竖向边框（占的是文字块外侧 x<96）。
    # **不挖箭孔**：夜色里的方孔一律读成窗（甲方点过名），只留石缝和一块崩口。
    rect(d, 0, 150, 34, H, "plumDark")
    rect(d, 0, 150, 34, 152, "plumMid")
    rect(d, 0, 152, 34, 154, "ink")
    rect(d, 30, 158, 34, 210, "ink")  # 墙内侧的暗边
    for cy in (166, 184, 202):
        rect(d, 0, cy, 26, cy + 1, "night")
    poly(d, [(0, 204), (10, 202), (16, 210), (0, 214)], "night")  # 崩口


def scene_alley(d: ImageDraw.ImageDraw, rnd: random.Random) -> None:
    """1898 北京 · 南海会馆外：三层瓦顶、会馆门楼、匾额门钉、灯笼、槐树、水缸、石板路。"""
    sky(d)
    stars(d, rnd, 14)
    clouds(d, rnd, 2)
    disc(d, 372, 26, 10, "plumMid")
    ring(d, 372, 26, 11, "plumLight")

    # 远景屋脊三层：plumDark（远）→ night（中）→ ink（近），靠色阶做纵深
    rooftop(d, -14, 150, 50, 64, "plumDark")
    rooftop(d, 156, 330, 54, 68, "plumDark")
    rooftop(d, 326, 494, 48, 62, "plumDark")
    rooftop(d, 10, 226, 58, 72, "night", "plumDark")
    rooftop(d, 236, 486, 56, 70, "night", "plumDark")
    # 瓦垄：短竖线（1px），只画在近处屋面上
    for x in range(16, 224, 10):
        rect(d, x, 59, x + 1, 72, "ink")
    for x in range(242, 484, 10):
        rect(d, x, 57, x + 1, 70, "ink")

    # 后墙 + 墙头瓦当（一排小方点）
    rect(d, 0, 72, W, GROUND_Y, "plumDark")
    rect(d, 0, 71, W, 73, "night")
    for x in range(0, W, 10):
        rect(d, x, 70, x + 4, 71, "ink")

    # 会馆门楼（左）：立面 night、屋顶 ink 顶到 38、匾额 brownDark、门洞拱 + 暖光
    rect(d, 46, 56, 140, GROUND_Y, "night")
    rooftop(d, 34, 152, 38, 58, "ink", "plumDark")
    disc(d, 52, 36, 2, "plumDark")
    disc(d, 134, 36, 2, "plumDark")
    # 匾额：深框 + 内芯 + 三点示意字
    rect(d, 66, 61, 120, 74, "brownDark")
    rect(d, 69, 63, 117, 72, "brownDeep")
    for bx in (76, 90, 104):
        rect(d, bx, 65, bx + 6, 70, "star")
    # 门洞：拱 + 暖光 + 两扇门板
    arch(d, 93, 78, GROUND_Y, 13, "brownDeep")
    arch(d, 93, 82, GROUND_Y, 9, "star")
    rect(d, 92, 84, 94, GROUND_Y, "brownDark")
    for dx in (82, 100):
        for dy in (86, 92, 98):
            rect(d, dx, dy, dx + 2, dy + 2, "plumLight")
    lantern(d, 58, 66, 2)
    lantern(d, 128, 66, 2)
    # 门墩一对（方）与三级台阶
    for bx in (74, 104):
        rect(d, bx, 104, bx + 10, GROUND_Y + 2, "plumDark")
    for i in range(3):
        rect(d, 66 - i * 5, GROUND_Y + 2 + i * 3, 120 + i * 5, GROUND_Y + 3 + i * 3, "plumDark")

    # 右侧院墙 + 一扇亮窗（窗棂两根竖线）+ 一扇木门
    rect(d, 300, 76, W, GROUND_Y, "night")
    rect(d, 300, 75, W, 77, "plumDark")
    rect(d, 332, 82, 360, 98, "brownDeep")
    rect(d, 336, 84, 356, 96, "star")
    rect(d, 344, 84, 346, 96, "brownDeep")
    rect(d, 448, 80, 476, GROUND_Y, "brownDeep")

    # 槐树：树干 + 三团冠，压住右上一个角；左边一棵小的
    tree(d, 424, GROUND_Y, 62, "ink")
    tree(d, 20, GROUND_Y, 36, "night")

    # 下半屏：石板铺装（缝距 44/38，别画密）
    pavement(d, 120, 96, 44)  # 胡同的石头路：只留横缝 + 很少的纵缝
    road(d, 56, 116, "night", "plumDark")
    for y in (128, 154, 186, 222):
        rect(d, 12, y, 150, y + 1, "plumDark")
        rect(d, 330, y + 6, 466, y + 7, "plumDark")
    for x, y0, y1 in ((120, 118, 150), (300, 118, 138), (196, 186, 230), (388, 154, 196)):
        rect(d, x, y0, x + 1, y1, "plumDark")

    # 街边物件：水缸（圆）、两个麻袋、一辆手推车（两个轮 + 车斗）
    disc(d, 158, 240, 11, "plumDark")
    disc(d, 158, 233, 9, "night")
    rect(d, 148, 240, 169, 250, "plumDark")
    poly(d, [(184, 250), (196, 244), (208, 250), (196, 256)], "brownDeep")
    disc(d, 336, 246, 5, "plumDark")
    disc(d, 362, 246, 5, "plumDark")
    rect(d, 330, 232, 370, 242, "brownDeep")

    # 落叶
    for _ in range(24):
        x = rnd.randrange(4, W - 4)
        y = rnd.randrange(170, 266)
        rect(d, x, y, x + 2, y + 1, "greenDark" if rnd.random() < 0.5 else "brownDark")

    # 右侧贴边一段院墙转角：从文字区一直落到画面底，给卡面收个右边界
    rect(d, 452, 150, W, H, "night")
    rect(d, 450, 148, 458, H, "plumDark")
    rect(d, 450, 146, W, 150, "plumDark")
    for ly in (176, 208, 240):
        lantern(d, 446, ly, 2)
        rect(d, 444, ly - 6, 448, ly - 5, "brownDark")
    # 近景：门槛石 + 两个背对镜头的行人
    rect(d, 0, 250, W, 252, "plumDark")
    person(d, 300, 268, 30, "ink", head="brownDeep", rim="brown")
    person(d, 196, 254, 22, "ink", head="brownDeep")


def scene_yamen(d: ImageDraw.ImageDraw, rnd: random.Random) -> None:
    """1911 武昌 · 总督衙门：院墙、高大的门楼匾额、石狮、煤气灯、沙袋街垒、十八星旗。"""
    sky(d)
    stars(d, rnd, 14)
    clouds(d, rnd, 3)
    disc(d, 58, 28, 10, "plumMid")
    ring(d, 58, 28, 11, "plumLight")

    # 远山（两层平顶丘陵，中间压平不抢标题）
    poly(
        d,
        [(0, 66), (44, 56), (120, 62), (196, 58), (268, 64), (344, 58), (424, 62), (W, 56), (W, HORIZON + 1), (0, HORIZON + 1)],
        "plumDark",
    )
    poly(d, [(0, 72), (96, 66), (208, 71), (312, 68), (408, 72), (W, 69), (W, HORIZON + 1), (0, HORIZON + 1)], "night")

    # 院墙：62..110（高墙），压顶 + 瓦当
    rect(d, 0, 62, W, GROUND_Y, "night")
    rect(d, 0, 62, W, 64, "plumDark")
    for x in range(0, W, 10):
        rect(d, x, 61, x + 4, 62, "ink")
    rect(d, 0, GROUND_Y - 1, W, GROUND_Y, "ink")

    # 衙门门楼（左中）：四根立柱 + 横梁 + 匾额（方）+ 檐下斗拱（小方齿）
    for px in (52, 78, 150, 176):
        rect(d, px, 46, px + 6, GROUND_Y, "plumDark")
        rect(d, px - 1, GROUND_Y - 4, px + 7, GROUND_Y, "ink")
        rect(d, px, 46, px + 6, 47, "plumLight")
    rect(d, 44, 34, 184, 46, "ink")
    rect(d, 44, 34, 184, 35, "plumDark")
    for x in range(48, 182, 13):
        rect(d, x, 38, x + 7, 46, "night")
    # 匾额
    rect(d, 94, 47, 138, 62, "brownDark")
    rect(d, 97, 49, 135, 60, "brownDeep")
    for bx in (102, 112, 122):
        rect(d, bx, 51, bx + 7, 58, "star")
    # 门洞（大拱）+ 门内暖光 + 灯笼
    arch(d, 116, 66, GROUND_Y, 16, "ink")
    arch(d, 116, 71, GROUND_Y, 10, "star")
    lantern(d, 90, 64, 2)
    lantern(d, 142, 64, 2)

    # 石狮一对：底座（方）+ 身（梯形）+ 头（圆）+ 鬃（一条亮线）
    # 石狮 → 石座 + 圆球：三段几何体（梯形身会读成一个瓶子）
    for sx in (68, 164):
        rect(d, sx - 10, 102, sx + 10, GROUND_Y + 4, "plumDark")
        rect(d, sx - 8, 102, sx + 8, 103, "plumLight")
        rect(d, sx - 6, 92, sx + 6, 102, "plumDark")
        disc(d, sx, 88, 6, "plumDark")
        disc(d, sx + 5, 84, 3, "plumLight")

    # 煤气路灯（右）：杆 + 灯头 + 一圈亮环，是画面右侧唯一的暖点
    rect(d, 340, 56, 343, 214, "plumDark")
    rect(d, 333, 50, 350, 57, "plumDark")
    disc(d, 341, 47, 4, "cream")
    ring(d, 341, 47, 6, "star")
    rect(d, 334, 214, 349, 217, "plumDark")

    # 十八星旗（右）：红底 + 黑圆 + 一圈小星点
    rect(d, 398, 30, 400, 214, "brownDark")
    poly(d, [(400, 32), (444, 38), (444, 68), (400, 62)], "red")
    disc(d, 422, 50, 8, "ink")
    for i in range(9):
        a = math.radians(i * 40)
        dx, dy = int(8 * math.cos(a)), int(8 * math.sin(a))
        rect(d, 422 + dx, 50 + dy, 423 + dx, 51 + dy, "star")

    # 沙袋街垒：三层，堵在门楼右侧（方 + 顶上一道亮边当布纹）
    for row, (y, n, off) in enumerate(((106, 7, 0), (99, 6, 9))):
        for i in range(n):
            x = 198 + i * 20 + off
            rect(d, x, y, x + 19, y + 6, "brownDeep")
            rect(d, x + 1, y, x + 18, y + 1, "brownDark")
            if (i + row) % 3 == 0:
                rect(d, x + 8, y + 1, x + 10, y + 6, "brownDark")
    # 柏树两株，压住门楼左右（三角形叠三层）
    cypress(d, 36, GROUND_Y, 40, "ink")
    cypress(d, 300, GROUND_Y, 34, "night")

    # 下半屏：石板铺装 + 散落的稻草 + 掉在地上的旗
    pavement(d, 126, 62, 44)
    road(d, 44, 110, "night", "plumDark")
    for y in (140, 180, 220):
        rect(d, 0, y, 96, y + 1, "plumDark")
        rect(d, 442, y, W, y + 1, "plumDark")
    for _ in range(22):
        x = rnd.randrange(100, 380)
        y = rnd.randrange(190, 250)
        rect(d, x, y, x + rnd.randint(3, 8), y + 1, "brownDeep")
    poly(d, [(146, 236), (188, 228), (196, 238), (154, 246)], "redDark")
    rect(d, 142, 240, 144, 256, "brownDark")

    # 左边缘一段照壁（影壁）：一块竖着的方碑，给卡面收左边界
    rect(d, 0, 132, 30, H, "night")
    rect(d, 26, 130, 30, H, "plumDark")
    rect(d, 0, 130, 30, 133, "plumDark")
    rect(d, 6, 150, 24, 156, "plumMid")
    # 近景：三级石阶 + 两个背对镜头的兵（文字块外侧）
    for i in range(3):
        rect(d, i * 7, 248 + i * 6, W - i * 7, 250 + i * 6, "plumDark")
    rect(d, 0, 266, W, H, "night")
    person(d, 26, 268, 32, "ink", head="brownDeep", rim="brown", tool="plumLight")
    person(d, 452, 264, 30, "ink", head="brownDeep", rim="brown", tool="plumLight")


SCENES = {
    "village": ("intro_jintian_geo.png", scene_village),
    "city": ("intro_tianjing_geo.png", scene_city),
    "fall": ("intro_battlefield_geo.png", scene_fall),
    "alley": ("intro_hutong_geo.png", scene_alley),
    "yamen": ("intro_yamen_geo.png", scene_yamen),
}

MAX_BYTES = 24 * 1024  # 超过这个体积说明混进了纹理 / 噪点，几何风格就没了


def build(kind: str) -> int:
    name, painter = SCENES[kind]
    im = Image.new("RGB", (W, H), rgb("ink"))
    d = ImageDraw.Draw(im)
    # 固定种子：同一份代码每次出的图逐字节一致，md5 才能当回归判据
    painter(d, random.Random(0x1850 + len(kind) * 7))

    out = os.path.join(OUT_DIR, name)
    os.makedirs(OUT_DIR, exist_ok=True)
    im.save(out, optimize=True)
    size = os.path.getsize(out)
    colors = set(im.get_flattened_data())
    stray = colors - {rgb(k) for k in PALETTE}
    print(f"{kind:<8} {out:<42} {size:>6} B  colors={len(colors):<3}", end="")
    bad = False
    if stray:
        print(f"  !! {len(stray)} 个色不在 24 色盘里: {sorted(stray)[:6]}")
        bad = True
    if size > MAX_BYTES:
        print(f"  !! 体积 {size} > {MAX_BYTES}，混进纹理了")
        bad = True
    if not bad:
        print()
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    im.resize((W * 2, H * 2), Image.NEAREST).save(os.path.join(PREVIEW_DIR, f"geo_{kind}_2x.png"))
    return 1 if bad else 0


def main() -> int:
    fail = 0
    for kind in SCENES:
        fail |= build(kind)
    return fail


if __name__ == "__main__":
    sys.exit(main())
