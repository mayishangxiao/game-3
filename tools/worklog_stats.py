# -*- coding: utf-8 -*-
"""《鸦片战争原型 · 制作工时与产出说明》的一键取数脚本。

为什么需要它：那份 docx 是**手工维护**的（不是构建产物），每次内容上线都要刷新里面的
数字。数字散落在十几个目录里，靠记忆填必然漂移，所以统一从这里取：

    py -3 tools/worklog_stats.py            # 打印当前全部口径
    py -3 tools/worklog_stats.py --json     # 机器可读，方便脚本化写回 docx

口径与 docx 第四节一致：
- 源码 = game/src/**/*.ts；测试 = game/tests/**/*.ts；数据 = game/public/data/**/*.json；
- 验证工具 = game/tools/*.py + *.mjs（其余真机探针在 game/tools/_cdp/*.mjs）；
- 美术 = game/public/art/**/*.png；
- 净工时 = 上述目录 + design/ 的文件 mtime 排序后，间隔 > 30 分钟切段，每段取首尾差
  （不足 10 分钟按 10 分钟计）；在岗估算 = 净工时 + 18 分钟 × 段数（估算值，非实测）。
"""
import argparse
import glob
import json
import os
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = os.path.join(ROOT, 'game')

# 工时窗口：从原型第一天起算，到当前时刻
WINDOW_START = '2026-10-27 00:00'
GAP_SEC = 30 * 60
MIN_SEG_SEC = 10 * 60
ONSITE_PER_SEG_SEC = 18 * 60


def lines(path):
    try:
        with open(path, encoding='utf-8', errors='ignore') as f:
            return sum(1 for _ in f)
    except OSError:
        return 0


def walk(pattern):
    return [p for p in glob.glob(os.path.join(GAME, pattern), recursive=True)
            if os.path.isfile(p) and '_stage' not in p.replace('\\', '/')]


def count_tests():
    """粗数测试条数（it/test 调用），精确值以 vitest 输出为准。"""
    n = 0
    for p in walk('tests/**/*.ts'):
        with open(p, encoding='utf-8', errors='ignore') as f:
            for line in f:
                s = line.strip()
                if s.startswith('it(') or s.startswith('it.each') or s.startswith('test('):
                    n += 1
    return n


def work_segments():
    roots = ['design', 'game/src', 'game/public/data', 'game/public/art',
             'game/tests', 'game/tools']
    exts = ('.ts', '.json', '.png', '.md', '.py', '.mjs', '.css', '.html')
    lo = time.mktime(time.strptime(WINDOW_START, '%Y-%m-%d %H:%M'))
    hi = time.time()
    ts = []
    for r in roots:
        base = os.path.join(ROOT, r)
        if not os.path.isdir(base):
            continue
        for dp, _, fn in os.walk(base):
            if 'node_modules' in dp or '_stage' in dp:
                continue
            for f in fn:
                if f.endswith(exts):
                    t = os.stat(os.path.join(dp, f)).st_mtime
                    if lo <= t <= hi:
                        ts.append(t)
    if not ts:
        return {}
    ts.sort()
    segs, start, prev = [], ts[0], ts[0]
    for t in ts[1:]:
        if t - prev > GAP_SEC:
            segs.append((start, prev))
            start = t
        prev = t
    segs.append((start, prev))
    net = sum(max(MIN_SEG_SEC, b - a) for a, b in segs)
    fmt = lambda t: time.strftime('%m-%d %H:%M', time.localtime(t))
    return {
        'first': fmt(ts[0]),
        'last': fmt(ts[-1]),
        'files': len(ts),
        'segments': len(segs),
        'net_hours': round(net / 3600, 1),
        'onsite_hours': round((net + len(segs) * ONSITE_PER_SEG_SEC) / 3600, 1),
    }


def art_breakdown():
    out = {}
    for p in walk('public/art/**/*.png'):
        rel = os.path.relpath(p, os.path.join(GAME, 'public', 'art'))
        parts = rel.split(os.sep)
        key = parts[0] if len(parts) == 1 else (os.sep.join(parts[:2]) if len(parts) > 2 else parts[0])
        out[key] = out.get(key, 0) + 1
    return dict(sorted(out.items(), key=lambda kv: -kv[1]))


def collect():
    src = walk('src/**/*.ts')
    tst = walk('tests/**/*.ts')
    tools_py = walk('tools/*.py')
    tools_mjs = walk('tools/*.mjs')
    gen = [p for p in tools_py if any(k in os.path.basename(p) for k in ('gen_', 'import_', 'build_'))]
    data = walk('public/data/**/*.json')
    art = walk('public/art/**/*.png')
    return {
        'source': {'files': len(src), 'lines': sum(lines(p) for p in src)},
        'tests': {'files': len(tst), 'lines': sum(lines(p) for p in tst), 'count_approx': count_tests()},
        'data': {'json_files': len(data)},
        'tools': {'py_files': len(tools_py), 'py_lines': sum(lines(p) for p in tools_py),
                  'mjs_files': len(tools_mjs), 'mjs_lines': sum(lines(p) for p in tools_mjs),
                  'generators': len(gen), 'generator_lines': sum(lines(p) for p in gen)},
        'cdp_probes': {'files': len(walk('tools/_cdp/*.mjs')),
                       'lines': sum(lines(p) for p in walk('tools/_cdp/*.mjs'))},
        'art': {'total': len(art), 'by_dir': art_breakdown()},
        'maps': {'files': len(walk('public/data/maps/*.json'))},
        'work': work_segments(),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--json', action='store_true')
    args = ap.parse_args()
    d = collect()
    if args.json:
        print(json.dumps(d, ensure_ascii=False, indent=2))
        return
    s, t, g = d['source'], d['tests'], d['tools']
    print('源代码      %d 个文件 / %d 行' % (s['files'], s['lines']))
    print('自动化测试  %d 条（%d 个文件 / %d 行，条数为粗数，精确值看 vitest）'
          % (t['count_approx'], t['files'], t['lines']))
    print('数据配置    %d 个 JSON / %d 张地图' % (d['data']['json_files'], d['maps']['files']))
    print('验证工具    %d 个 Python 脚本 / %d 行 + %d 个 CDP 辅助脚本 / %d 行 + %d 个真机探针 / %d 行'
          % (g['py_files'], g['py_lines'], g['mjs_files'], g['mjs_lines'],
             d['cdp_probes']['files'], d['cdp_probes']['lines']))
    print('美术生成器  %d 个 / %d 行' % (g['generators'], g['generator_lines']))
    print('像素贴图    %d 张' % d['art']['total'])
    for k, v in d['art']['by_dir'].items():
        print('            %4d  %s' % (v, k))
    w = d['work']
    if w:
        print('工时窗口    %s → %s（%d 个文件有写入）' % (w['first'], w['last'], w['files']))
        print('净工时      %s 小时（%d 段）；在岗估算 %s 小时（每段 +18 分钟，估算值）'
              % (w['net_hours'], w['segments'], w['onsite_hours']))


if __name__ == '__main__':
    main()
