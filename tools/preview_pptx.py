# -*- coding: utf-8 -*-
"""把生成的 pptx 粗略渲染成 PNG，用来在没有 PowerPoint 的机器上做版面自查。

只处理本套 PPT 用到的元素：背景、矩形、文本框、图片、表格。
    py tools\\preview_pptx.py 输出目录
"""
from __future__ import annotations

import io
import os
import sys

from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.util import Emu

DPI = 110
FONT_REG = "C:/Windows/Fonts/msyh.ttc"
FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"
MONO = "C:/Windows/Fonts/consola.ttf"

_cache = {}


def font_for(name, size_pt, bold):
    px = max(6, int(round(size_pt * DPI / 72)))
    key = (name, px, bold)
    if key not in _cache:
        path = MONO if name and "Consol" in name else (FONT_BOLD if bold else FONT_REG)
        _cache[key] = ImageFont.truetype(path, px)
    return _cache[key]


def ins(emu):
    return float(Emu(emu).inches)


def wrap(draw, text, fnt, max_px):
    import re
    lines = []
    for para in text.split("\n"):
        if not para:
            lines.append("")
            continue
        tokens = re.findall(r"[A-Za-z0-9_\-\./:\*#%]+|.", para)
        cur = ""
        for tok in tokens:
            if draw.textlength(cur + tok, font=fnt) > max_px and cur:
                lines.append(cur)
                cur = tok
            else:
                cur += tok
        lines.append(cur)
    return lines


def render(path, out_dir):
    prs = Presentation(path)
    W = int(ins(prs.slide_width) * DPI)
    H = int(ins(prs.slide_height) * DPI)
    os.makedirs(out_dir, exist_ok=True)
    made = []

    for idx, slide in enumerate(prs.slides, start=1):
        img = Image.new("RGB", (W, H), (255, 255, 255))
        d = ImageDraw.Draw(img)
        bg = slide.background.fill
        try:
            if bg.type is not None and bg.fore_color and bg.fore_color.rgb is not None:
                img.paste(Image.new("RGB", (W, H), tuple(bg.fore_color.rgb)), (0, 0))
        except Exception:
            pass

        for sh in slide.shapes:
            x, y = ins(sh.left), ins(sh.top)
            w, h = ins(sh.width), ins(sh.height)
            box = [x * DPI, y * DPI, (x + w) * DPI, (y + h) * DPI]

            if sh.shape_type == MSO_SHAPE_TYPE.PICTURE:
                try:
                    im = Image.open(io.BytesIO(sh.image.blob)).convert("RGB")
                    im = im.resize((max(1, int(box[2] - box[0])), max(1, int(box[3] - box[1]))), Image.LANCZOS)
                    img.paste(im, (int(box[0]), int(box[1])))
                except Exception as e:
                    d.rectangle(box, outline=(200, 0, 0), width=2)
                continue

            if sh.has_table:
                tbl = sh.table
                cx = box[0]
                for c_i, col in enumerate(tbl.columns):
                    cw = ins(col.width) * DPI
                    cy = box[1]
                    for r_i, row in enumerate(tbl.rows):
                        rh = ins(row.height) * DPI
                        cell = tbl.cell(r_i, c_i)
                        fill = (247, 244, 236)
                        try:
                            if cell.fill.type is not None:
                                fill = tuple(cell.fill.fore_color.rgb)
                        except Exception:
                            pass
                        d.rectangle([cx, cy, cx + cw, cy + rh], fill=fill, outline=(201, 190, 165))
                        txt = cell.text
                        if txt:
                            para = cell.text_frame.paragraphs[0]
                            run = para.runs[0] if para.runs else None
                            sz = run.font.size.pt if run and run.font.size else 14
                            bold = bool(run.font.bold) if run else False
                            col = tuple(run.font.color.rgb) if run and run.font.color and run.font.color.rgb else (0, 0, 0)
                            fnt = font_for("微软雅黑", sz, bold)
                            d.text((cx + 8, cy + rh / 2 - sz * DPI / 145), txt, font=fnt, fill=col)
                        cy += rh
                    cx += cw
                continue

            if sh.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE:
                fill = None
                outline = None
                try:
                    if sh.fill.type is not None:
                        fill = tuple(sh.fill.fore_color.rgb)
                except Exception:
                    pass
                try:
                    if sh.line.color and sh.line.color.rgb is not None:
                        outline = tuple(sh.line.color.rgb)
                except Exception:
                    pass
                d.rectangle(box, fill=fill, outline=outline, width=1 if outline else 0)

            if sh.has_text_frame and sh.text_frame.text.strip():
                tf = sh.text_frame
                cy = box[1]
                for para in tf.paragraphs:
                    txt = "".join(r.text for r in para.runs)
                    if not txt:
                        cy += 8
                        continue
                    run = para.runs[0]
                    sz = run.font.size.pt if run.font.size else 18
                    bold = bool(run.font.bold)
                    col = tuple(run.font.color.rgb) if run.font.color and run.font.color.rgb else (0, 0, 0)
                    fam = run.font.name or "微软雅黑"
                    fnt = font_for(fam, sz, bold)
                    ls = para.line_spacing or 1.2
                    lh = sz * DPI / 72 * (ls if isinstance(ls, float) else 1.2)
                    for line in wrap(d, txt, fnt, box[2] - box[0]):
                        align = str(para.alignment or "LEFT")
                        tx = box[0]
                        if "RIGHT" in align:
                            tx = box[2] - d.textlength(line, font=fnt)
                        d.text((tx, cy), line, font=fnt, fill=col)
                        cy += lh

        out = os.path.join(out_dir, f"slide{idx:02d}.png")
        img.save(out)
        made.append(out)

    return made


if __name__ == "__main__":
    src = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       "课程作业", "软件工程专业导论·答辩PPT（班级+姓名+学号）.pptx")
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(src), "_preview")
    for f in render(src, out):
        print(f)