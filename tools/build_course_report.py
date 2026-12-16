# -*- coding: utf-8 -*-
"""按学校封面模板生成《软件工程专业导论》实验报告 docx。

模板：微信收到的「软件工程专业导论+姓名+学号.docx」
做法：复制模板 → 填封面 → 在既有小标题下插入正文、图片与代码 → 另存。
    py tools\\build_course_report.py
"""
from __future__ import annotations

import os
import shutil

import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TPL = r"D:\微信\xwechat_files\wxid_u26ku9cyy6d422_7557\temp\RWTemp\2026-11\37fdd3ffbd4a9cdafdfd8f44877684dd\软件工程专业导论+姓名+学号.docx"
OUT_DIR = os.path.join(ROOT, "课程作业")
OUT = os.path.join(OUT_DIR, "软件工程专业导论·实验报告（班级+姓名+学号）.docx")
IMG = os.path.join(ROOT, "showcase", "assets", "img")
SHOTS = os.path.join(OUT_DIR, "_工作文件", "_shots")

SONG = "宋体"
HEI = "黑体"
MONO = "Consolas"


def set_run(run, font=SONG, size=12, bold=False, color=None):
    run.font.name = font
    run.font.size = Pt(size)
    run.bold = bold
    if color:
        run.font.color.rgb = color
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = rPr.makeelement(qn("w:rFonts"), {})
        rPr.append(rFonts)
    rFonts.set(qn("w:eastAsia"), font)
    rFonts.set(qn("w:ascii"), font)
    rFonts.set(qn("w:hAnsi"), font)


def add_borders(table, sz=6):
    """模板里没有 Table Grid 样式，直接给表格加单线边框。"""
    tbl = table._tbl
    tblPr = tbl.tblPr
    borders = tblPr.makeelement(qn("w:tblBorders"), {})
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = borders.makeelement(qn("w:" + edge), {})
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), str(sz))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), "7F7F7F")
        borders.append(el)
    tblPr.append(borders)


class Builder:
    def __init__(self, doc):
        self.doc = doc
        self.cursor = None  # 当前插入锚点（docx 段落对象）

    def anchor(self, para):
        self.cursor = para
        return para

    def _new(self, style=None):
        p = self.doc.add_paragraph(style=style)
        if self.cursor is None:
            self.doc.element.body.append(p._p)
        else:
            self.cursor._p.addnext(p._p)
        self.cursor = p
        return p

    def h3(self, text):
        p = self._new()
        pf = p.paragraph_format
        pf.space_before = Pt(10)
        pf.space_after = Pt(4)
        pf.line_spacing = 1.3
        pf.keep_with_next = True
        r = p.add_run(text)
        set_run(r, HEI, 12.5, True)
        return p

    def body(self, text, indent=True, size=12, space_after=4):
        p = self._new()
        pf = p.paragraph_format
        pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
        pf.space_after = Pt(space_after)
        if indent:
            pf.first_line_indent = Pt(size * 2)
        r = p.add_run(text)
        set_run(r, SONG, size)
        return p

    def items(self, rows):
        for row in rows:
            self.body(row)

    def fig(self, path, caption, width_cm=12.0):
        p = self._new()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(6)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.keep_with_next = True
        p.add_run().add_picture(path, width=Cm(width_cm))
        c = self._new()
        c.alignment = WD_ALIGN_PARAGRAPH.CENTER
        c.paragraph_format.space_after = Pt(10)
        r = c.add_run(caption)
        set_run(r, SONG, 10.5)

    def code(self, text, size=8.5):
        p = self._new()
        pf = p.paragraph_format
        pf.line_spacing = 1.0
        pf.space_before = Pt(4)
        pf.space_after = Pt(8)
        pf.left_indent = Pt(12)
        # 浅灰底，让代码块与正文区分开
        shd = OxmlElement("w:shd")
        shd.set(qn("w:val"), "clear")
        shd.set(qn("w:color"), "auto")
        shd.set(qn("w:fill"), "F4F4F2")
        p._p.get_or_add_pPr().insert_element_before(
            shd,
            "w:tabs", "w:spacing", "w:ind", "w:jc", "w:rPr",
        )
        for i, line in enumerate(text.rstrip("\n").split("\n")):
            r = p.add_run(line)
            set_run(r, MONO, size)
            if i < len(text.rstrip("\n").split("\n")) - 1:
                r.add_break()
        return p

    def table(self, header, rows, widths=None):
        t = self.doc.add_table(rows=len(rows) + 1, cols=len(header))
        t.autofit = False
        add_borders(t)
        for i, h in enumerate(header):
            cell = t.cell(0, i)
            cell.text = ""
            r = cell.paragraphs[0].add_run(h)
            set_run(r, HEI, 10, True)
            cell.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
        for ri, row in enumerate(rows, start=1):
            for ci, val in enumerate(row):
                cell = t.cell(ri, ci)
                cell.text = ""
                r = cell.paragraphs[0].add_run(val)
                set_run(r, SONG, 10)
        # 列宽：#1 知识点、#2 具体用法、#3 出现位置
        cols = widths or [3.8, 7.5, 3.2]
        for ci, w in enumerate(cols):
            t.columns[ci].width = Cm(w)
            for row in t.rows:
                row.cells[ci].width = Cm(w)
        # 表格内部行距收紧，行不跨页，表头跨页重复
        for row in t.rows:
            trPr = row._tr.get_or_add_trPr()
            cant = OxmlElement("w:cantSplit")
            trPr.append(cant)
            for cell in row.cells:
                for para in cell.paragraphs:
                    para.paragraph_format.space_after = Pt(1)
                    para.paragraph_format.space_before = Pt(1)
                    para.paragraph_format.line_spacing = 1.0
        trPr0 = t.rows[0]._tr.get_or_add_trPr()
        trPr0.append(OxmlElement("w:tblHeader"))
        # add_table 永远追加到文末：先补一个尾段，再把 表→尾段 整体挪到锚点之后
        after = self.doc.add_paragraph()
        if self.cursor is not None:
            self.cursor._p.addnext(t._tbl)
            t._tbl.addnext(after._p)
        self.cursor = after
        after.paragraph_format.space_after = Pt(6)
        return t


def fill_cover(doc):
    ps = doc.paragraphs
    # 题目
    p1 = ps[1]
    r = p1.add_run("《觉醒年代》项目展示站的设计与实现")
    set_run(r, SONG, 16, True)

    # 班级 / 姓名 / 学号 / 学院 / 专业：把下划线空白处换成占位符
    fields = {9: "【班级】", 10: "【姓名】", 11: "【学号】", 12: "【学院】", 13: "【专业】"}
    for idx, value in fields.items():
        para = ps[idx]
        underlined = [r for r in para.runs if r.underline]
        if underlined:
            underlined[0].text = value
            for extra in underlined[1:]:
                extra.text = ""
        else:
            raise RuntimeError("封面字段找不到下划线占位：" + para.text)

    # 2.1—2.5 小标题统一成黑体 12.5 加粗，与插入的三级标题一致
    for para in ps[18:23]:
        t = para.text.strip()
        if para.runs and len(t) > 3 and t[1] == "." and not t[3].isspace():
            para.runs[0].text = t[:3] + " " + t[3:]
            for r in para.runs[1:]:
                r.text = ""
        for r in para.runs:
            set_run(r, HEI, 12.5, True)

    # 年月号
    p15 = ps[15]
    for r in p15.runs:
        r.text = ""
    p15.runs[0].text = "    2026 年 12 月 24 日"


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    shutil.copyfile(TPL, OUT)

    doc = docx.Document(OUT)
    fill_cover(doc)

    heads = {}
    for para in doc.paragraphs:
        t = para.text.replace(" ", "")
        if t in ("页面展示", "报告内容", "2.1设计思路", "2.2设计创新点", "2.3学习收获",
                 "2.4改进思路", "2.5语法知识点运用总结", "代码内容"):
            heads[t] = para

    # 章节分页
    heads["报告内容"].paragraph_format.page_break_before = True
    heads["代码内容"].paragraph_format.page_break_before = True

    b = Builder(doc)

    # ---------------- 1 页面展示 ----------------
    b.anchor(heads["页面展示"])
    b.body("本次作业的前端网页作品是《觉醒年代》项目展示站，共四个页面，全部手写 HTML、CSS 与原生 JavaScript，"
           "不使用框架与构建工具。作品已部署在阿里云服务器上，地址为 http://39.103.58.244/showcase/ ，"
           "可直接在浏览器中打开。下面按页面顺序展示实际运行效果（截图为线上站点实际渲染结果）。")

    b.h3("1.1 首页：首屏")
    b.body("首屏以作品的黄海海战实机画面作背景并压暗，主标题为「八十年的找路」，副标题用一句话交代作品题材与玩家身份。"
           "下方一条四格数据带给出作品规模：5 幕、14 张地图、34 位人物立绘、900 余条自动化测试断言。"
           "右侧固定的「在线试玩」按钮直接把访客带到游戏本体。")
    b.fig(os.path.join(SHOTS, "page-index.png"), "图 1-1 首页首屏（线上实际渲染）")

    b.h3("1.2 首页：五幕长廊与阅读进度")
    b.body("五幕被做成五个可点击的幕门，门上的年份与游戏内一致，底部的进度条对应国运刻度。点开任意一幕，"
           "下方展开该幕的场景、目标与国运落点；点开过的幕会写入浏览器本机存储，并在「阅读进度」面板上累计，"
           "关掉页面再回来仍然保留。")
    b.fig(os.path.join(SHOTS, "page-index-acts.png"), "图 1-2 五幕长廊与进度面板")

    b.h3("1.3 玩法页")
    b.body("玩法页用六张卡片介绍关卡形态与辅助系统，接一张按键说明表，再放虎门海滩对话、黄海海战、终局卡三张实机截图，"
           "最后是 34 位历史人物的立绘拼版。这一页承担「让人看懂怎么玩」的任务，因此以图和短句为主。")
    b.fig(os.path.join(SHOTS, "page-game.png"), "图 1-3 玩法页")

    b.h3("1.4 技术页")
    b.body("技术页讲实现：三层分工（表现层、纯逻辑层、数据层）、技术栈标签、工程规模表、国运曲线，以及部署与验证方式。"
           "其中曲线由本页的 Canvas 2D 接口现场绘制，数值读自游戏章节配置，不是贴图。")
    b.fig(os.path.join(SHOTS, "page-tech.png"), "图 1-4 技术页")

    b.h3("1.5 关于页")
    b.body("关于页放开发时间线、制作内容与交付信息。时间线按月份列出六个阶段，制作内容部分列出像素地图、"
           "人物立绘与关卡空间设计三块工作，并注明展示站由本人手写完成。")
    b.fig(os.path.join(SHOTS, "page-about.png"), "图 1-5 关于页")

    b.h3("1.6 作品本体：在线游戏")
    b.body("展示站介绍的游戏部署在同一台服务器的 /game/ 目录下，是打包后的前端产物，打开即可游玩，"
           "支持键盘与触屏两套操作。下面的截图取自游戏第三幕的黄海海战关卡。")
    b.fig(os.path.join(IMG, "battle.png"), "图 1-6 游戏本体：黄海海战关卡实机画面", width_cm=13.0)

    # ---------------- 2 报告内容 ----------------
    b.anchor(heads["2.1设计思路"])
    b.body("本次作业要解决的问题很具体：用网页把一个已经做完的游戏讲清楚。游戏本身有两万多行代码、五幕关卡、"
           "十四张地图，直接展示源码没人看得下去；而课程要求的是前端网页作品，考察的是 HTML、CSS、JavaScript 的基本功。"
           "因此我把作品定位成「项目展示站」：它不承担游戏逻辑，只承担三件事——让人知道这是什么、怎么看懂它、"
           "以及它是怎么做出来的。")

    b.h3("（1）先定信息主线，再定页面")
    b.body("动笔之前先写了一句主线：从「是什么」到「怎么玩」到「怎么做」再到「谁做的」。四个页面正好对应四段，"
           "顺序不能换：访客先被画面吸引，才愿意看玩法；看懂了玩法，才会关心实现。导航条固定这四项，"
           "任何一页都能一步跳到感兴趣的部分，也都能一步回到游戏。")

    b.h3("（2）每屏只讲一件事")
    b.body("页面按「一个观点一块内容」切分：首屏只讲题材与规模，第二块只讲国运这条数值，第三块只讲五幕，"
           "第四块放一张截图收尾。段与段之间用一条 1px 细线和 104px 的留白隔开，不用花哨的分隔图形。"
           "这样即使只扫一眼，也能抓住每条信息的边界。")

    b.h3("（3）配色与质感从作品里取")
    b.body("既然是给游戏做的站，视觉不能另起一套。四个主色直接取自游戏画面：夜海的墨蓝 #0D1018、炮火的暗红 #8F2F2F、"
           "纸与字的米黄 #ECE3CF、强调用的金 #D9A94A。质感上用两条规则约束自己：层次用 1px 细线而不是阴影，"
           "纹理用 CSS 的 repeating-linear-gradient 叠扫描线而不是贴图，这样像素图放进来不会和背景打架。")

    b.h3("（4）技术选择：原生三件套")
    b.body("课程考察的是基础语法，所以刻意不用框架：四个 HTML 文件、一份 CSS、一份 JS，加一个图片目录，"
           "双击能打开，上传就能跑。好处有两个：一是每一行代码都能在报告里讲清楚；二是部署时不需要 Node 环境，"
           "直接放进静态目录即可。")

    b.anchor(heads["2.2设计创新点"])

    b.h3("（1）把叙事数值搬进网页，用 Canvas 现场绘制")
    b.body("游戏的核心是一条从 100 掉到 0 的国运曲线。网页没有直接放一张图表截图，而是用 Canvas 2D 按固定逻辑坐标"
           "（960×380）重画：五点坐标与数值取自游戏配置文件 acts/*.json，网页与游戏共用同一份数据。"
           "这样改一次配置，网页上的图跟着变，不会出现「文档和图对不上」的情况。")

    b.h3("（2）用本机存储做一点「仪式感」")
    b.body("五幕幕门点开即记账：点过的幕写入 localStorage，进度条按 5 幕折算百分比，并提供一个「清空进度」按钮。"
           "这个功能没有后端，也不上传任何数据，但它让浏览从「翻页」变成「推进」，与作品本身的叙事节奏一致。")

    b.h3("（3）动效克制：只做两件事")
    b.body("全站只有两类动画：元素进入视口时淡入上移 22px（700ms），以及悬停时位移 3px。二者都用 CSS 过渡实现，"
           "由同一个 IntersectionObserver 统一触发，不写逐元素的定时器。动效只负责提示「这里有新内容」，不抢注意力。")

    b.h3("（4）零依赖交付")
    b.body("整个站点 4 个页面加 1 份样式、1 份脚本、6 张图片，合计 12 个文件约 1.2 MB（图片占 1.1 MB），没有 CDN、没有字体外链、没有第三方统计。"
           "断网环境（除图片外）也能打开，答辩现场不依赖任何外部服务，这是我在交付时特意保留的性质。")

    b.anchor(heads["2.3学习收获"])

    b.h3("（1）先结构、再样式、最后行为")
    b.body("第一版我是边写样式边补结构的，结果是每加一个区块就要改一遍 CSS。后来改成先把 HTML 骨架写完，"
           "确认标题层级、语义标签、图片与图注都到位，再统一定义 CSS 变量和栅格，最后才写 JS。返工量明显下降。")

    b.h3("（2）响应式不是「能缩放」，而是「每一档都好用」")
    b.body("站点在 960px 与 720px 各设一个断点：三列变两列、两列变单列，导航收进汉堡菜单。这个过程中最容易被忽略的是"
           "数字与单位:在窄屏下 hero 数据条原本用 span 直接跟文字，会因宽度不足把「幕」挤到下一行，改成 flex + nowrap 才稳定。")

    b.h3("（3）语义化和可读性不是形式")
    b.body("用 header、nav、section、figure、figcaption、table 组织内容之后，读屏与键盘操作都能正常工作，"
           "自己也更容易定位问题。图片统一写了 width/height 与 alt，既避免加载时抖动，也让图注有了语义归属。")

    b.h3("（4）部署也是作品的一部分")
    b.body("静态站点看似「传上去就行」，实际要考虑缓存：服务器上旧版本的哈希化脚本一旦被清掉，浏览器缓存了旧 index.html "
           "就会白屏。因此部署脚本改成「覆盖式合并 + index.html 禁止缓存」，并在上传后自动检查首页、样式、脚本、"
           "图片四个地址是否都返回 200。")

    b.anchor(heads["2.4改进思路"])

    b.h3("（1）图片压缩与懒加载")
    b.body("立绘拼版一张 683 KB，在移动网络下首屏会被拖慢。下一步先做 WebP 与尺寸自适应（srcset），再给首屏以下的图片"
           "统一加 loading=\"lazy\"，并给图片容器预留宽高比占位。")

    b.h3("（2）公共部分组件化")
    b.body("目前导航与页脚在四个页面里各写了一遍，改动要同步四处。下一步可以在构建时用一个极简的包含脚本（或改为由 JS "
           "注入导航），把公共结构收成一份模板；也可以在保留「零依赖」的前提下，用一个本地 Node 脚本做预渲染。")

    b.h3("（3）无障碍与多语言")
    b.body("补齐键盘焦点样式、aria-expanded 状态、图片 alt 的语义描述，并把对比度逐项核到 WCAG AA；"
           "文案层抽出中英两套 JSON，用 lang 属性切换。这两项目前只做了基础版本。")

    b.h3("（4）内容与结构彻底分离")
    b.body("五幕的文案现在写在 JS 数组里，新增一幕要改代码。可以把幕门数据抽成 JSON，用 fetch 读取后渲染列表，"
           "顺便给列表加筛选与搜索；这也正好把「数据驱动」的思路从游戏延伸到网页。")

    b.anchor(heads["2.5语法知识点运用总结"])
    b.body("下表按「知识点—具体用法—出现位置」整理本次实际用到的语法，均为手写代码，未使用框架或代码生成工具。")

    b.table(
        ["知识点", "具体用法", "出现位置"],
        [
            ["HTML 语义化", "header / nav / section / article / figure / figcaption / table / caption", "四个页面"],
            ["文档元信息", "meta charset、meta viewport、description、lang=\"zh-CN\"", "head"],
            ["图片与可访问性", "alt 文本、width/height、loading=\"lazy\"", "截图与立绘"],
            ["CSS 自定义属性", ":root 内定义颜色与字号变量，var() 引用", "全部样式"],
            ["Grid 布局", "grid-template-columns、repeat()、minmax(0,1fr)、grid-column: 1/-1", "五幕、卡片、数据条"],
            ["Flex 布局", "display:flex、justify-content、align-items、gap、flex-wrap", "导航、按钮、图注"],
            ["响应式", "@media (max-width: 960px / 720px)、clamp() 字号", "全站"],
            ["定位", "position: sticky 吸顶导航、fixed 回顶按钮、absolute 背景层", "导航与首屏"],
            ["过渡与动画", "transition、@keyframes、transform: translateY/scale", "进场与悬停"],
            ["伪元素", "::before 扫描线纹理、::after 下划线动画", "body、导航"],
            ["选择器与状态", ":hover、:not()、[aria-expanded=\"true\"]、.is-read", "交互状态"],
            ["JS 变量与函数", "const / let、箭头函数、模板字符串、可选链式判断", "全部脚本"],
            ["数组与对象方法", "forEach、filter、map、JSON.parse / stringify", "数据渲染"],
            ["DOM 操作", "querySelector、classList.toggle、dataset、innerHTML 拼接", "手风琴与导航"],
            ["事件", "addEventListener、事件委托、passive 监听、scroll 节流判断", "导航、回顶"],
            ["观察器 API", "IntersectionObserver 做滚动进场与数字滚动", "首页、全站"],
            ["本地存储", "localStorage 读写阅读进度、异常兜底", "首页"],
            ["Canvas 2D", "getContext('2d')、moveTo/lineTo/stroke、fillRect、textAlign、setTransform", "技术页"],
            ["高分屏适配", "devicePixelRatio 缩放画布、resize 重绘", "技术页"],
            ["动画帧", "requestAnimationFrame 驱动数字递增", "首页数据条"],
        ],
    )

    b.body("这些语法点集中反映了三个层次：结构层解决「内容是什么」，样式层解决「看起来怎样」，行为层解决「交互如何响应」。"
           "真正写起来，难点不在单个 API，而在它们的配合——例如 Canvas 的坐标要跟着容器宽度走，就必须同时处理 CSS 尺寸、"
           "画布像素尺寸与设备像素比三者关系；再如手风琴展开时的高度变化，会触发相邻元素的滚动进场，需要把观察器的"
           "触发阈值调低，否则会出现「还没看到就淡入完了」。")
    b.body("另一个体会是 CSS 变量的价值：最初四页各写各的颜色，改一次主题要全局替换几十处；改成 :root 变量后，"
           "整站配色只需改四行。这类「一次投入、长期收益」的写法，比记住某个属性更有用。")

    # ---------------- 3 代码内容 ----------------
    b.anchor(heads["代码内容"])
    b.body("下面只摘录关键片段，完整源码见提交压缩包中的 showcase 目录（index.html、game.html、tech.html、about.html、"
           "assets/css/style.css、assets/js/main.js）。")

    b.h3("3.1 首页结构（index.html 节选）")
    b.code("""<header class="nav">
  <div class="wrap nav-inner">
    <a class="brand" href="index.html"><span class="dot"></span>觉醒年代 · 项目站</a>
    <button class="nav-toggle" aria-label="展开菜单" aria-expanded="false">
      <span></span><span></span><span></span>
    </button>
    <nav class="nav-links">
      <a href="index.html" class="is-active">首页</a>
      <a href="game.html">玩法</a>
      <a href="tech.html">技术</a>
      <a href="about.html">关于</a>
      <a class="nav-cta" href="http://39.103.58.244/game/" target="_blank">在线试玩</a>
    </nav>
  </div>
</header>

<div class="acts reveal">
  <button class="act" data-act="act1" aria-expanded="true">
    <span class="no">第一幕</span>
    <h3>鸦片战争</h3>
    <span class="year">1840 · 国运 70</span>
    <span class="pat" style="--v:70"></span>
  </button>
  <div class="act-detail open"></div>
</div>""")

    b.h3("3.2 样式核心（style.css 节选）")
    b.code(""":root {
  --ink: #0d1018;  --paper: #ece3cf;
  --gold: #d9a94a; --blood: #8f2f2f;
}
.nav { position: sticky; top: 0; z-index: 50; }

.acts { display: grid; gap: 12px;
  grid-template-columns: repeat(5, minmax(0, 1fr)); }

.act .pat { position: relative; height: 4px;
  background: rgba(236,227,207,.12); overflow: hidden; }
.act .pat::after { content: ""; position: absolute; left: 0;
  height: 100%; width: calc(var(--v, 0) * 1%); background: var(--blood); }
.act.is-read .pat::after { background: var(--gold); }

.hero h1 { font-size: clamp(40px, 8vw, 84px); line-height: 1.06; }

@media (max-width: 960px) {
  .acts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 720px) {
  .acts { grid-template-columns: minmax(0, 1fr); }
  .nav-links { position: absolute; display: none; }
  .nav-links.open { display: flex; }
}""")

    b.h3("3.3 交互脚本（main.js 节选）")
    b.code("""var STORE_KEY = "jxnnd_read_acts";

function readStore() {
  try { var raw = localStorage.getItem(STORE_KEY);
        return raw ? JSON.parse(raw) : []; }
  catch (err) { return []; }
}

function openAct(id) {
  var act = ACTS.filter(function (i) { return i.id === id; })[0];
  detail.innerHTML = '<h4>' + act.no + " · " + act.name + '</h4><p>'
    + act.text + '</p>';
  detail.classList.add("open");
  var read = readStore();
  if (read.indexOf(id) === -1) { read.push(id); writeStore(read); }
  paintActProgress();
}

var io = new IntersectionObserver(function (entries) {
  entries.forEach(function (entry) {
    if (entry.isIntersecting) {
      entry.target.classList.add("in");
      io.unobserve(entry.target);
    }
  });
}, { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });""")

    b.h3("3.4 Canvas 图表（main.js 节选）")
    b.code("""function py(v) {
  var innerH = H - PAD.top - PAD.bottom;
  return PAD.top + innerH * (1 - v / 100);
}

function fit() {
  var w = canvas.clientWidth;
  var ratio = Math.min(window.devicePixelRatio || 1, 2);
  var h = Math.round((w * 380) / 960);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  canvas.style.height = h + "px";
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  W = w; H = h;
  drawChart();
}
fit();
window.addEventListener("resize", fit, { passive: true });""")

    b.h3("3.5 部署脚本（deploy_showcase.py 节选）")
    b.body("展示站用 SFTP 上传到服务器的静态目录，只新增 showcase 目录，不触碰原有站点与 Nginx 配置。", indent=True)
    b.code("""client = paramiko.SSHClient()
client.connect(HOST, port=22, username=USER, password=os.environ["DSP_PW"])
with client.open_sftp() as sftp:
    for full, rel in walk(LOCAL):
        sftp.put(full, posixpath.join(REMOTE, rel))

checks = ["index", "style", "script", "img"]
for name in checks:
    cmd = "curl -s -o /dev/null -w '%{http_code}' " + URL[name]
    print(name, client.exec_command(cmd)[1].read().decode())""")

    b.body("发布完成后在服务器侧自检，首页、样式表、脚本与图片四个地址均返回 200，"
           "线上地址 http://39.103.58.244/showcase/ 可正常访问。")

    doc.save(OUT)
    print("已生成:", OUT)
    print("段落数:", len(doc.paragraphs))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())