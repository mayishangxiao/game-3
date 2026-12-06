# -*- coding: utf-8 -*-
"""从甲方给的「金色闪爆烟散」48 帧派生几种同风格特效。

为什么不再拆一次 GIF
------------------
`import_fx.py` 已经把源 GIF 拆成对齐好的 `public/art/fx/cannon_blast/fx_00..47.png`。
这 48 帧本身就是「闪 → 火球 → 烟散」的完整时间轴，直接按时间段取子集、
换色、缩放，就能得到风格一致但用途不同的特效，不需要再去找新素材，也不会
出现两套拆帧参数把爆心对齐搞乱。

产出（全部写进 `public/art/fx/`，不覆盖原炮火帧）
- `hit_flash/`   16 帧 48×48：前段闪光，暖白金，命中反馈用；
- `death_smoke/` 24 帧 72×72：后段烟散，灰紫，杂兵/精英倒下时用；
- `boss_blast/`  32 帧 96×96：中段火球到烟散，深红金，Boss / 舰船沉没用。

用法（在 game/ 目录下）：

    py -3 tools/gen_fx_variants.py

改色/改帧段只改本文件的 VARIANTS 表；常量与测试要同步 `core/constants.ts → FX_SETS`。
"""
from __future__ import annotations

import os
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "art" / "fx" / "cannon_blast"
OUT = ROOT / "public" / "art" / "fx"

# (目录名, 起始帧, 帧数, 边长, 换色函数)
VARIANTS: list[tuple[str, int, int, int, object]] = [
    ("hit_flash", 2, 16, 48, "flash"),
    ("death_smoke", 18, 24, 72, "smoke"),
    ("boss_blast", 8, 32, 96, "blast"),
]


def recolor(im: Image.Image, kind: str) -> Image.Image:
    """只改 RGB，alpha 原样保留——透明区不能因为换色变成方块。"""
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a <= 8:
                continue
            if kind == "flash":
                # 闪光：把火球压成暖白金，保留一点点金色火舌
                r = min(255, int(r * 0.55 + 170))
                g = min(255, int(g * 0.60 + 150))
                b = min(255, int(b * 0.25 + 55))
            elif kind == "smoke":
                # 烟散：去饱和后偏灰紫，和夜战 / 城破的冷色背景同调
                lum = int(0.299 * r + 0.587 * g + 0.114 * b)
                r, g, b = int(lum * 0.78), int(lum * 0.72), min(255, int(lum * 1.02 + 18))
            else:
                # Boss 爆裂：深红金，比原版更沉、更危险
                r = min(255, int(r * 1.02 + 28))
                g = int(g * 0.58)
                b = int(b * 0.32)
            px[x, y] = (r, g, b, a)
    return im


def main() -> int:
    frames: list[Image.Image] = []
    for i in range(48):
        p = SRC / f"fx_{i:02d}.png"
        if not p.is_file():
            raise SystemExit(f"缺源帧：{p}，先跑 tools/import_fx.py 拆甲方 GIF")
        frames.append(Image.open(p).convert("RGBA"))

    for name, start, count, size, kind in VARIANTS:
        outdir = OUT / name
        outdir.mkdir(parents=True, exist_ok=True)
        for old in outdir.glob("fx_*.png"):
            old.unlink()
        for i in range(count):
            src = frames[start + i]
            im = recolor(src.resize((size, size), Image.LANCZOS), str(kind))
            im.save(outdir / f"fx_{i:02d}.png", optimize=True)
        print(f"{name}: {count} 帧 {size}x{size}（源帧 {start}..{start + count - 1}）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
