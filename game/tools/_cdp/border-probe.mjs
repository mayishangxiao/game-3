/**
 * 精确验证「只保留边框」（v3.6）：按**已知格坐标**读地面画布的像素，不靠肉眼。
 *
 * 每个 case 是一条断言：某个逻辑坐标上应该 / 不应该出现 2px `greyLight`(c2bcd1) 亮沿。
 * - 应出现：可通行区域最外一圈（外框、海岸线）；
 * - 不应出现：建筑 / 围墙 / 石块的边缘（那是 v3.4 的遗留，v3.6 已删）。
 *
 * Usage: node tools/_cdp/border-probe.mjs <edgePath> <baseUrl>
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join, resolve } from 'node:path';

const edge = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4201';
const outDir = resolve('tools/_cdp/border-probe');
const port = 9395;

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

async function gotoScene(data) {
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
  await sleep(400);
  await evaluate(`window.__dshGame.scene.start('Level', ${JSON.stringify(data)}), 'ok'`);
  await waitFor(
    async () =>
      await evaluate(
        `(function () { var s = window.__dshGame.scene.getScene('Level'); return !!(s && s.scene.isActive()); })()`,
      ),
    15000,
    'Level active',
  );
  for (let i = 0; i < 14; i++) {
    const busy = await evaluate(`
      (function () {
        var l = window.__dshGame.scene.getScene('Level');
        if (l.dialogue && l.dialogue.isActive) { l.dialogue.advance(); return 'dlg'; }
        if (l.pendingCardTap) { l.pendingCardTap(); return 'card'; }
        return 'idle';
      })()
    `);
    if (busy === 'idle') break;
    await sleep(130);
  }
  await sleep(400);
}

async function probe(points) {
  return await evaluate(`
    (function () {
      var l = window.__dshGame.scene.getScene('Level');
      var m = l.map;
      var tex = window.__dshGame.textures.get(m.groundTextureKey);
      var src = tex.getSourceImage();
      var ctx = src.getContext('2d');
      var W = src.width, H = src.height;
      var data = ctx.getImageData(0, 0, W, H).data;
      function hexAt(x, y) {
        if (x < 0 || y < 0 || x >= W || y >= H) return 'oob';
        var i = (y * W + x) * 4;
        return ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]).toString(16).padStart(6, '0');
      }
      var points = ${JSON.stringify(points)};
      return {
        map: m.def.id,
        size: [W, H],
        results: points.map(function (p) {
          return { label: p.label, x: p.x, y: p.y, want: p.want, hex: hexAt(p.x, p.y), got: hexAt(p.x, p.y) === 'c2bcd1' };
        }),
      };
    })()
  `);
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
      '--window-size=980,600',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const report = { maps: [], errors: [], pass: 0, fail: 0 };
  try {
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch {
        /* not up */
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
    await sleep(700);

    const cases = [
      {
        data: { actId: 'ch00_act2', chapterId: 'ch00', startNode: 1 },
        points: [
          // 外框左沿：col 1 的左边缘 x=16..17 应该有线
          { label: '外框 左沿', x: 16, y: 100, want: 1 },
          { label: '外框 左沿+1', x: 17, y: 100, want: 1 },
          // 外框上沿：row 1 的上边缘 y=16..17
          { label: '外框 上沿', x: 100, y: 16, want: 1 },
          // 内部房屋（行 11-12 列 2-6）右侧：v3.4 会在 (1,11) 右边缘 x=30..31 画线，v3.6 不该有
          { label: '房屋右侧(不该有)', x: 30, y: 184, want: 0 },
          { label: '房屋右侧+1(不该有)', x: 31, y: 184, want: 0 },
          // 内部石台（行 2 列 9-12）左侧：(8,2) 右边缘 x=142..143，v3.6 不该有
          { label: '石台左侧(不该有)', x: 142, y: 40, want: 0 },
        ],
      },
      {
        data: { actId: 'ch00_act4', chapterId: 'ch00', startNode: 2 },
        points: [
          { label: '外框 左沿', x: 16, y: 100, want: 1 },
          // 明沟（行 11 列 2-8）是内部水体：只挡人、不描线（v3.6 只留边框），
          // 玩家靠「蓝=水」判断，不该出现额外的亮沿
          { label: '明沟上沿(不该有)', x: 40, y: 174, want: 0 },
          // 街面中部：没有任何内部障碍
          { label: '街面中部(不该有)', x: 24, y: 150, want: 0 },
        ],
      },
    ];

    for (const c of cases) {
      await gotoScene(c.data);
      const r = await probe(c.points);
      report.maps.push(r);
      for (const p of r.results) {
        if (p.got === !!p.want) report.pass += 1;
        else report.fail += 1;
      }
    }
  } finally {
    try {
      await send('Page.close');
    } catch {
      /* ignore */
    }
    ws?.close();
    proc.kill();
    console.log(JSON.stringify(report, null, 2));
  }
}

main().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
