/**
 * 开场卡底图自检（v3.7）。
 *
 * 目标：九张开场卡里，除两场海战之外，底图要和「马上要走进去的那张地图」是同一个地方，
 * 并且文字区（`INTRO_LAYOUT.textTop..textBottom`）必须是低对比暗场 —— 老版把文字直接
 * 压在浪花与红天光上，13px 的「我 / 敌 / 差距」读得很吃力。
 *
 * 每种底图拍两张：
 *   bg_<kind>.png    把 #dom-overlay 藏掉，只留底图 + 遮罩 → 交给 analyze-intro-bg 量亮度
 *   card_<kind>.png  带文字的实卡 → 人眼复核排版
 *
 * Usage: node tools/_cdp/intro-bg.mjs <edgePath> <baseUrl>
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join, resolve } from 'node:path';

const edge = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4207';
const outDir = resolve('tools/_cdp/intro-bg');
const port = 9395;

/** 六种底图各挑一个带开场卡的节点（city/fall 同幕，海战各一场） */
const CASES = [
  { kind: 'village', actId: 'ch00_act2', startNode: 0, expect: '广西桂平 · 金田村' },
  { kind: 'city', actId: 'ch00_act2', startNode: 1, expect: '天京 · 天王府' },
  { kind: 'fall', actId: 'ch00_act2', startNode: 4, expect: '天京 · 城墙缺口' },
  { kind: 'alley', actId: 'ch00_act4', startNode: 2, expect: '北京 · 南海会馆外' },
  { kind: 'yamen', actId: 'ch00_act5', startNode: 0, expect: '武昌 · 总督衙门' },
  { kind: 'sea', actId: 'ch00_act1', startNode: 2, expect: '虎门 · 威远炮台' },
];

let ws;
let msgId = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((res) => {
    const id = ++msgId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r?.result?.exceptionDetails) {
    const d = r.result.exceptionDetails;
    throw new Error('evaluate threw: ' + (d?.exception?.description ?? JSON.stringify(d)).slice(0, 300));
  }
  return r?.result?.result?.value;
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(200);
  }
  throw new Error('timeout: ' + label);
}

async function shot(name, clip) {
  const img = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, ...(clip ? { clip } : {}) });
  if (img?.result?.data) await writeFile(join(outDir, name + '.png'), Buffer.from(img.result.data, 'base64'));
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const profile = join(outDir, 'profile');
  const proc = spawn(
    edge,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--force-device-scale-factor=1',
      '--window-size=1000,640',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const report = { errors: [], cases: [] };
  try {
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch {
        /* not up yet */
      }
      if (!target) await sleep(300);
    }
    if (!target) throw new Error('devtools not up');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params?.exceptionDetails;
        report.errors.push((d?.exception?.description ?? 'exception').slice(0, 200));
      }
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: baseUrl + '/index.html' });
    await waitFor(async () => await evaluate('!!window.__dshGame'), 40000, 'ready');
    await evaluate(`
      (function () {
        var g = document.getElementById('tap-gate');
        if (g) { g.click(); g.style.display = 'none'; g.classList.add('hidden'); }
        return 'closed';
      })()
    `);
    await sleep(600);
    const clip = await evaluate(`
      (function () {
        var c = document.querySelector('#game-root canvas');
        var r = c.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), scale: 1 };
      })()
    `);
    report.canvas = clip;

    for (const cs of CASES) {
      await evaluate(`
        (function () {
          var g = window.__dshGame;
          ['Title','Hub','Level','UI','Equipment','Graph','Codex','Quiz'].forEach(function (k) {
            var s = g.scene.getScene(k);
            if (s && s.scene.isActive()) g.scene.stop(k);
          });
          return 'ok';
        })()
      `);
      await sleep(250);
      await evaluate(
        `window.__dshGame.scene.start('Level', {actId: ${JSON.stringify(cs.actId)}, chapterId: 'ch00', startNode: ${cs.startNode}}), 'ok'`,
      );
      // 开场卡是节点就绪后立刻弹的；等它出现（而不是等对白）
      await waitFor(
        async () =>
          await evaluate(
            `(function () { var o = document.getElementById('dom-overlay'); return !!(o && o.style.display !== 'none' && o.textContent.indexOf('点击开始战斗') >= 0); })()`,
          ),
        20000,
        'intro card ' + cs.kind,
      );
      // 等卡片自带的淡入/闪烁稳定
      await sleep(700);
      const info = await evaluate(`
        (function () {
          var o = document.getElementById('dom-overlay');
          var hint = document.getElementById('dom-hint');
          // 只量信息块（left:96px 那个），标题 / 地点是居中块，混进来会把 top 拉到 18
          var nodes = Array.prototype.slice.call(o.children).filter(function (el) {
            return el.tagName === 'DIV' && el.id !== 'dom-hint' && getComputedStyle(el).left === '96px';
          });
          return {
            text: o.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120),
            hintTop: hint ? Math.round(parseFloat(getComputedStyle(hint).top)) : null,
            bottomOfText: nodes.reduce(function (m, el) {
              var r = el.getBoundingClientRect(), o2 = o.getBoundingClientRect();
              return Math.max(m, Math.round((r.bottom - o2.top) / (o2.height / 270)));
            }, 0),
            // 文字块锚在底边（textBottom）往上长：底部固定，所以「有没有顶出安全区」
            // 只能看 top —— bottom 永远等于 textBottom，量不出溢出。
            topOfText: nodes.reduce(function (m, el) {
              var r = el.getBoundingClientRect(), o2 = o.getBoundingClientRect();
              var t = Math.round((r.top - o2.top) / (o2.height / 270));
              return m === null ? t : Math.min(m, t);
            }, null)
          };
        })()
      `);
      report.cases.push({ kind: cs.kind, actId: cs.actId, startNode: cs.startNode, expect: cs.expect, ...info });

      // 直接读底图纹理的像素（不是截屏）：用来区分「画错了」和「合成时被别的东西透出来」
      report['tex_' + cs.kind] = await evaluate(`
        (function () {
          var l = window.__dshGame.scene.getScene('Level');
          var key = 'bg_intro_${cs.kind}';
          if (!l.textures.exists(key)) return 'no texture';
          var src = l.textures.get(key).getSourceImage();
          var cv = document.createElement('canvas');
          cv.width = 480; cv.height = 270;
          var c2 = cv.getContext('2d');
          c2.drawImage(src, 0, 0);
          var rows = {};
          [92, 95, 96, 97, 99, 101, 102, 104, 150, 245].forEach(function (y) {
            var d = c2.getImageData(0, y, 480, 1).data;
            var m = [0, 0, 0];
            for (var i = 0; i < 480; i++) { m[0] += d[i * 4]; m[1] += d[i * 4 + 1]; m[2] += d[i * 4 + 2]; }
            rows[y] = m.map(function (v) { return Math.round(v / 480); });
          });
          return rows;
        })()
      `);

      await shot('card_' + cs.kind, clip);
      await evaluate(`(function(){var o=document.getElementById('dom-overlay'); if(o) o.style.display='none'; return 1;})()`);
      await sleep(200);
      await shot('bg_' + cs.kind, clip);
      await evaluate(`(function(){var o=document.getElementById('dom-overlay'); if(o) o.style.display='block'; return 1;})()`);
      await sleep(150);
    }

    // 手机横屏（844×390）：卡片是 480×270 逻辑坐标随画布等比放大，
    // 这里只验「同一套分区在窄屏上不被裁、文字不越界」。
    await send('Emulation.setDeviceMetricsOverride', {
      width: 844,
      height: 390,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(900);
    await evaluate(`
      (function () {
        var g = window.__dshGame;
        ['Title','Hub','Level','UI','Equipment','Graph','Codex','Quiz'].forEach(function (k) {
          var sc = g.scene.getScene(k);
          if (sc && sc.scene.isActive()) g.scene.stop(k);
        });
        return 'ok';
      })()
    `);
    await sleep(250);
    await evaluate(`window.__dshGame.scene.start('Level', {actId:'ch00_act2', chapterId:'ch00', startNode:0}), 'ok'`);
    await waitFor(
      async () =>
        await evaluate(
          `(function () { var o = document.getElementById('dom-overlay'); return !!(o && o.style.display !== 'none' && o.textContent.indexOf('点击开始战斗') >= 0); })()`,
        ),
      20000,
      'mobile card',
    );
    await sleep(800);
    report.mobile = await evaluate(`
      (function () {
        var o = document.getElementById('dom-overlay');
        var hint = document.getElementById('dom-hint');
        var r = o.getBoundingClientRect();
        var hr = hint.getBoundingClientRect();
        return {
          canvas: (function(){ var c = document.querySelector('#game-root canvas'); return { w: c.clientWidth, h: c.clientHeight }; })(),
          overlay: { w: Math.round(r.width), h: Math.round(r.height) },
          hintInside: hr.bottom <= r.bottom + 1,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1
        };
      })()
    `);
    await shot('mobile_village');

    report.errors.push(...(await evaluate('window.__dshGame.__errors || []')));
  } finally {
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
  }
  console.log(JSON.stringify(report, null, 1));
}

main().catch((e) => {
  console.error('FAILED: ' + e.message);
  process.exit(1);
});
