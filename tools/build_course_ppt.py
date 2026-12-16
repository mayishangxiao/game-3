# -*- coding: utf-8 -*-
"""生成《软件工程专业导论》课程大作业答辩 PPT（16:9，9 页，无备注、无二维码）。

只依赖 python-pptx 与 Pillow：Pillow 用来量字宽，做排版越界的自检。
    py tools\\build_course_ppt.py
"""
from __future__ import annotations

import os

from PIL import Image, ImageFont
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, "showcase", "assets", "img")
OUT_DIR = os.path.join(ROOT, "课程作业")
OUT = os.path.join(OUT_DIR, "软件工程专业导论·答辩PPT（班级+姓名+学号）.pptx")

FONT_REG = "C:/Windows/Fonts/msyh.ttc"
FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"

SW, SH = 13.333, 7.5
X0 = 0.95
CW = SW - X0 * 2
TOTAL = 9

BG = RGBColor(0xF7, 0xF4, 0xEC)
INK = RGBColor(0x1B, 0x1B, 0x1B)
MUTED = RGBColor(0x6B, 0x63, 0x55)
RED = RGBColor(0x8F, 0x2F, 0x2F)
GOLD = RGBColor(0xA8, 0x79, 0x2C)
DARK = RGBColor(0x14, 0x19, 0x26)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
CREAM = RGBColor(0xEC, 0xE3, 0xCF)

_font_cache: dict = {}
warnings: list = []


def _font(size: float, bold: bool = False):
    key = (round(size, 1), bold)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(FONT_BOLD if bold else FONT_REG, int(round(size * 96 / 72)))
    return _font_cache[key]


def text_w(s: str, size: float, bold: bool = False) -> float:
    return _font(size, bold).getlength(s) / 96.0


def wrap_count(s: str, size: float, width: float, bold: bool = False) -> int:
    """粗估换行行数：按字符累加宽度，遇到超宽就折行。"""
    lines = 1
    cur = 0.0
    for ch in s:
        w = text_w(ch, size, bold)
        if cur + w > width:
            lines += 1
            cur = w
        else:
            cur += w
    return lines


def set_font(run, name: str, size: float, bold: bool, color: RGBColor):
    f = run.font
    f.name = name
    f.size = Pt(size)
    f.bold = bold
    f.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    for tag in ("a:ea", "a:cs"):
        el = rPr.find(qn(tag))
        if el is None:
            el = rPr.makeelement(qn(tag), {})
            rPr.append(el)
        el.set("typeface", "微软雅黑")


def text(slide, s, x, y, w, h, size=18, bold=False, color=INK, font="微软雅黑",
         align=PP_ALIGN.LEFT, line=1.35, space=0, anchor=MSO_ANCHOR.TOP, tag=""):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    for i, chunk in enumerate(s.split("\n")):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = line
        p.space_after = Pt(space)
        r = p.add_run()
        r.text = chunk
        set_font(r, font, size, bold, color)
    # 排版自检：行数 × 行高 是否超过文本框高度
    need = 0.0
    for chunk in s.split("\n"):
        need += wrap_count(chunk, size, w, bold) * size * line / 72.0
    if need > h + 0.06:
        warnings.append(f"{tag or s[:12]} 文本可能超出文本框：需要 {need:.2f}in / 可用 {h:.2f}in")
    if x + w > SW - 0.35 or y + max(need, h) > SH - 0.2:
        warnings.append(f"{tag or s[:12]} 超出页面安全区")
    return tb


def rect(slide, x, y, w, h, fill=None, line=None, lw=0.75):
    sh = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    if fill is None:
        sh.fill.background()
    else:
        sh.fill.solid()
        sh.fill.fore_color.rgb = fill
    if line is None:
        sh.line.fill.background()
    else:
        sh.line.color.rgb = line
        sh.line.width = Pt(lw)
    sh.shadow.inherit = False
    if sh.has_text_frame:
        sh.text_frame.word_wrap = True
    return sh


def pic(slide, name, x, y, w=None, h=None):
    path = os.path.join(IMG, name)
    iw, ih = Image.open(path).size
    ar = ih / iw
    if w is not None and h is None:
        h = w * ar
    elif h is not None and w is None:
        w = h / ar
    slide.shapes.add_picture(path, Inches(x), Inches(y), Inches(w), Inches(h))
    return x + w, y + h


def new_slide(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = BG
    return s


def header(s, num, title, sub=""):
    text(s, num, X0, 0.5, 2.6, 0.3, size=14, bold=True, color=GOLD, tag="hdr-num")
    text(s, title, X0, 0.82, CW, 0.72, size=32, bold=True, color=INK, tag="hdr-title")
    rect(s, X0, 1.66, 0.95, 0.035, fill=RED)
    if sub:
        text(s, sub, X0, 1.82, CW, 0.4, size=16, color=MUTED, tag="hdr-sub")


def footer(s, page, note="软件工程专业导论 · 课程大作业"):
    text(s, note, X0, 6.98, 8.0, 0.3, size=14, color=MUTED, tag="footer")
    text(s, f"{page:02d} / {TOTAL}", SW - X0 - 1.2, 6.98, 1.2, 0.3, size=14,
         color=MUTED, align=PP_ALIGN.RIGHT, tag="pageno")


def bullets(s, items, x, y, w, size=17, gap=0.4, lead_size=18, bottom=6.75):
    """带引题的分组正文。items = [(小标题, 说明), ...]，按实际行高顺排，不重叠。"""
    cur = y
    for lead, body in items:
        text(s, lead, x, cur, w, 0.36, size=lead_size, bold=True, color=INK, tag="lead")
        lines = wrap_count(body, size, w)
        bh = lines * size * 1.45 / 72.0
        text(s, body, x, cur + 0.38, w, bh + 0.04, size=size, color=MUTED, line=1.45, tag="body")
        cur += 0.38 + bh + gap
    if cur - gap > bottom:
        warnings.append(f"分组正文底部到 {cur - gap:.2f}in，超过安全线 {bottom:.2f}in：{items[0][0][:8]}")
    return cur


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    prs = Presentation()
    prs.slide_width = Inches(SW)
    prs.slide_height = Inches(SH)

    # ---------------- 01 封面 ----------------
    s = new_slide(prs)
    text(s, "软件工程专业导论 · 课程大作业", X0, 1.05, 7.0, 0.33, size=15, bold=True, color=GOLD, tag="c-label")
    text(s, "八十年的找路", X0, 1.5, 6.6, 1.0, size=54, bold=True, color=INK, tag="c-title")
    rect(s, X0, 2.62, 0.9, 0.04, fill=RED)
    text(s, "《党史像素 RPG · 觉醒年代》\n浏览器里直接玩的近代史像素 RPG",
         X0, 2.9, 6.6, 1.2, size=22, color=MUTED, line=1.5, tag="c-sub")
    text(s, "答辩人：杨帆　软件实验班2601B　2026250361089", X0, 4.72, 7.2, 0.34, size=16, color=INK, tag="c-meta")
    text(s, "展示站　http://39.103.58.244/showcase/", X0, 5.36, 7.2, 0.32, size=14, color=MUTED, tag="c-url1")
    text(s, "游戏本体　http://39.103.58.244/game/", X0, 5.74, 7.2, 0.32, size=14, color=MUTED, tag="c-url2")
    rect(s, 7.62, 1.32, 5.0, 3.05, fill=DARK)
    pic(s, "battle.png", 7.72, 1.42, w=4.8)
    text(s, "黄海海战：整章只有一条可以走的甲板", 7.72, 4.52, 4.8, 0.3, size=14, color=MUTED, tag="c-cap")

    # ---------------- 02 这是什么游戏 ----------------
    s = new_slide(prs)
    header(s, "01 / 游戏", "这是一款什么游戏")
    text(s, "一款在浏览器里直接玩的横版像素历史 RPG：五幕，从 1840 走到 1912。",
         X0, 1.98, 6.7, 0.8, size=20, bold=True, color=INK, line=1.4, tag="what-lead")
    bullets(s, [
        ("五种场景，一条主线",
         "虎门销烟、金田起事、江南制造总局、南海会馆、武昌城头，按年份一路走过去。"),
        ("每一幕换一种压力",
         "打仗、经营、海战、抉择轮着来；打完一幕，清王朝的国运就往下掉一截。"),
        ("不下载，打开就玩",
         "纯网页，手机和电脑浏览器都能直接打开；阅读进度存在本机，刷新也不丢。"),
    ], X0, 3.0, 6.7, size=16, gap=0.3, lead_size=18)
    pic(s, "hub.png", 7.95, 2.05, w=4.35)
    text(s, "章节长廊：五幕按年份排开，门上的年份就是开战年份", 7.95, 5.32, 4.35, 0.55,
         size=14, color=MUTED, line=1.4, tag="hub-cap")
    footer(s, 2)

    # ---------------- 03 四种关卡形态 ----------------
    s = new_slide(prs)
    header(s, "02 / 玩法", "四种关卡形态，一套键盘")
    bullets(s, [
        ("横版战斗 · J 攻击 / K 技能 / L 闪避",
         "三段技能加闪避无敌帧，前两幕的敌人成波推进。"),
        ("资源经营 · 每月分一次粮草",
         "粮草、兵员、民心三项互相牵制，民心掉了战场兵力也掉。"),
    ], X0, 2.15, 5.0, size=16, gap=0.5, lead_size=19)
    bullets(s, [
        ("海战炮击 · 只有一条甲板",
         "可走区压成定远舰甲板，松岛舰钉在右舷齐射。"),
        ("剧情抉择 · 选了就结算",
         "公车上书、戊戌政变、清帝退位都是单选题，不给读档。"),
    ], 6.55, 2.15, 5.0, size=16, gap=0.5, lead_size=19)
    rect(s, X0, 5.5, CW, 0.86, fill=RGBColor(0xEF, 0xE7, 0xD5))
    text(s, "四种关卡共用同一套键盘操作，区别只在压力来源：怕打不过、怕分不匀、怕跑不掉、怕选错。",
         X0 + 0.25, 5.73, CW - 0.5, 0.36, size=16, color=INK, tag="play-note")
    footer(s, 3)

    # ---------------- 04 实机画面 ----------------
    s = new_slide(prs)
    header(s, "03 / 画面", "画面：开场、立绘与结局")
    ih = 2.65
    iy = 2.0
    # 三张图等高排开
    x = X0
    for name, w, cap in [
        ("dialog.png", ih / 0.732, "虎门海滩开场：旁白先交代时间与地点"),
        ("ending.png", ih / 0.5625, "终局卡：国运归零，1912 年 2 月 12 日"),
        ("portraits.png", ih / 1.167, "人物立绘：34 位登场人物"),
    ]:
        pic(s, name, x, iy, w=w, h=ih)
        text(s, cap, x, iy + ih + 0.12, w + 0.1, 0.32, size=14, color=MUTED, tag="shot-cap")
        x += w + 0.40
    text(s, "场景、立绘与特效贴图全部由脚本逐格生成，统一一套 24 色像素色板；五幕共 14 张关卡地图、34 位人物立绘。",
         X0, 5.62, CW, 0.7, size=16, color=MUTED, line=1.5, tag="art-note")
    footer(s, 4)

    # ---------------- 05 展示站 ----------------
    s = new_slide(prs)
    header(s, "04 / 展示站", "四页，都在介绍这款游戏")
    pages = [
        ("index.html", "首页", "首屏主视觉、五幕长廊、阅读进度"),
        ("game.html", "玩法", "四种关卡形态、按键表、实机画面"),
        ("tech.html", "技术", "三层分工、曲线与部署"),
        ("about.html", "关于", "开发时间线、制作方式、交付"),
    ]
    xs = [X0, X0 + 2.95, X0 + 5.9, X0 + 8.85]
    for (fn, name, desc), x in zip(pages, xs):
        rect(s, x, 2.4, 2.55, 1.62, fill=None, line=RGBColor(0xC9, 0xBE, 0xA5))
        text(s, name, x + 0.22, 2.6, 2.1, 0.4, size=22, bold=True, color=INK, tag="pg-name")
        text(s, fn, x + 0.22, 3.07, 2.1, 0.3, size=14, color=GOLD, tag="pg-file")
        text(s, desc, x + 0.22, 3.43, 2.15, 0.5, size=14, color=MUTED, line=1.35, tag="pg-desc")
    text(s, "sticky 导航：首页 / 玩法 / 技术 / 关于 ＋ 每页固定的「在线试玩」入口，直接跳进游戏本体",
         X0, 1.96, CW, 0.3, size=14, color=MUTED, tag="nav-line")
    rect(s, X0, 4.38, CW, 0.92, fill=RGBColor(0xEF, 0xE7, 0xD5))
    text(s, "展示站只做一件事：把这款游戏讲清楚——是什么、怎么玩、怎么做出来的。",
         X0 + 0.25, 4.6, CW - 0.5, 0.36, size=17, color=INK, tag="site-goal")
    text(s, "四页只用原生 HTML、CSS 与原生 JS，共用一份样式表与脚本；导航、页脚、卡片这些公共部分只写一次。",
         X0, 5.62, CW, 0.7, size=16, color=MUTED, line=1.5, tag="site-struct")
    footer(s, 5)

    # ---------------- 06 三层分工 ----------------
    s = new_slide(prs)
    header(s, "05 / 技术", "三层分工：结构、样式、行为")
    layers = [
        ("HTML", "只写结构", "header / nav / section / figure 语义化，\n标题 h1 到 h3 不跳级。"),
        ("CSS", "只写样式", "自定义属性统一配色，Grid 排两栏三栏，\n720px 折成单列。"),
        ("JS", "只写行为", "事件委托、classList 切状态、\nobserver 做进场、localStorage 存进度。"),
    ]
    y = 2.1
    for name, sub, desc in layers:
        text(s, name, X0, y, 1.1, 0.34, size=18, bold=True, color=RED, tag="l-name")
        text(s, sub, X0 + 1.15, y, 1.6, 0.34, size=17, bold=True, color=INK, tag="l-sub")
        text(s, desc, X0 + 2.45, y, 4.5, 0.95, size=15, color=MUTED, line=1.45, tag="l-desc")
        y += 1.42
    rect(s, 7.95, 2.05, 4.4, 3.62, fill=DARK)
    tree = ("showcase/\n"
            "  index.html\n"
            "  game.html\n"
            "  tech.html\n"
            "  about.html\n"
            "  assets/css/style.css\n"
            "  assets/js/main.js\n"
            "  assets/img/*.png")
    text(s, tree, 8.15, 2.28, 4.0, 2.55, size=14, color=CREAM, font="Consolas",
         line=1.5, tag="tree")
    text(s, "0 依赖 · 0 构建步骤", 8.15, 4.98, 4.0, 0.34, size=15, bold=True, color=CREAM, tag="tree-note")
    footer(s, 6)

    # ---------------- 07 Canvas 曲线 ----------------
    s = new_slide(prs)
    header(s, "06 / Canvas", "这条曲线是画出来的，不是贴图")
    pic(s, "chart.png", X0, 2.0, w=8.0)
    text(s, "截图取自 tech.html 的实际渲染结果，数值读自游戏章节配置。",
         X0, 5.42, 8.0, 0.3, size=14, color=MUTED, tag="cv-cap")
    bullets(s, [
        ("逻辑坐标固定 960×380", "按固定坐标画完，再按容器宽度等比缩放。"),
        ("数据同源", "五点取自 acts/*.json，不另写一份数据。"),
        ("重绘时机", "只在宽度变化时重画，拖动窗口不反复触发。"),
    ], 9.35, 2.05, 3.2, size=14, gap=0.4, lead_size=15)
    footer(s, 7)

    # ---------------- 08 上线与验证 ----------------
    s = new_slide(prs)
    header(s, "07 / 上线与验证", "已经上线，也验证过")
    bullets(s, [
        ("上线三步",
         "本地起静态服务看过一遍 → SFTP 上传 showcase 目录 → Nginx 当静态文件直接发，不依赖 CDN 和后端。"),
        ("上传后自检四个地址",
         "首页、样式、脚本、图片全部返回 200；index.html 禁止缓存，避免浏览器拿着旧页面白屏。"),
        ("做完了，也测过",
         "五幕 14 张地图 34 位人物立绘；941 条自动化测试全量 5 秒跑完；102 个真机探针逐张截图验收。"),
    ], X0, 1.98, 10.4, size=15, gap=0.24, lead_size=18, bottom=5.62)
    rect(s, X0, 5.72, CW, 1.06, fill=DARK)
    text(s, "展示站    http://39.103.58.244/showcase/", X0 + 0.3, 5.86, CW - 0.6, 0.38,
         size=17, color=CREAM, tag="url-1")
    text(s, "游戏本体  http://39.103.58.244/game/", X0 + 0.3, 6.24, CW - 0.6, 0.38,
         size=17, color=CREAM, tag="url-2")
    footer(s, 8)

    # ---------------- 09 结尾 ----------------
    s = new_slide(prs)
    text(s, "谢谢，欢迎提问", X0, 1.95, CW, 0.9, size=46, bold=True, color=INK, tag="end-title")
    rect(s, X0, 2.95, 0.9, 0.04, fill=RED)
    text(s, "展示站  http://39.103.58.244/showcase/", X0, 3.28, 8.0, 0.4, size=19, color=MUTED, tag="end-1")
    text(s, "游戏本体  http://39.103.58.244/game/", X0, 3.78, 8.0, 0.4, size=19, color=MUTED, tag="end-2")
    text(s, "五分钟到这里，下面是提问时间。", X0, 4.45, 8.0, 0.4, size=16, color=INK, tag="end-4")
    text(s, "杨帆　软件实验班2601B　2026250361089 · 软件工程专业导论", X0, 4.95, 8.0, 0.36,
         size=16, color=MUTED, tag="end-3")
    footer(s, 9)

    prs.save(OUT)
    print("已生成:", OUT)
    print("页数:", len(prs.slides.__iter__.__self__._sldIdLst))
    if warnings:
        print("\n排版自检提示（%d 条）：" % len(warnings))
        for w in warnings:
            print("  -", w)
    else:
        print("排版自检：未发现越界")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())