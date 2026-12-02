/**
 * 门洞对位实测（ASCII only）：验证「玩家正对 1 格门洞往上推」是否真能进去。
 *
 * 背景：v3.5 把脚盒从 14 收到 12、并加了 `fitNarrowPass()` 吸附。
 * 这里直接在真场景里把玩家摆到王府门洞 (20,6) 正下方，横向偏 0 / 2 / 8px，
 * 手动推进 `player.update()` 40 帧，读 y 位移判断进不进得去。
 *
 * Usage: node tools/_cdp/gate-pass.mjs <edgePath> <baseUrl>
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join, resolve } from 'node:path';

const edge = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4201';
const outDir = resolve('tools/_cdp/gate-pass');
const port = 9389;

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

async function gotoScene(key, data = {}) {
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
  await evaluate(`window.__dshGame.scene.start(${JSON.stringify(key)}, ${JSON.stringify(data)}), 'ok'`);
  await waitFor(
    async () =>
      await evaluate(
        `(function () { var s = window.__dshGame.scene.getScene(${JSON.stringify(key)}); return !!(s && s.scene.isActive()); })()`,
      ),
    15000,
    key + ' active',
  );
}

async function clearAll(maxTries = 14) {
  for (let i = 0; i < maxTries; i++) {
    const busy = await evaluate(`
      (function () {
        var l = window.__dshGame.scene.getScene('Level');
        if (l.dialogue && l.dialogue.isActive) { l.dialogue.advance(); return 'dlg'; }
        if (l.pendingCardTap) { l.pendingCardTap(); return 'card'; }
        return 'idle';
      })()
    `);
    if (busy === 'idle') return;
    await sleep(130);
  }
}

/** 把玩家摆到门洞下方、横向偏 offsetX，往上推 frames 帧 */
async function pushThroughGate(offsetX, frames = 40) {
  return await evaluate(`
    (function () {
      var l = window.__dshGame.scene.getScene('Level');
      var p = l.player;
      if (!p || !l.map) return { error: 'no player/map' };
      // 门洞在 (20,6)：像素中心 x = 328；玩家站在第 7 行
      p.rig.x = 328 + ${offsetX};
      p.rig.y = 120;
      p.attackCd = 0;
      p.invincibleMs = 0;
      var y0 = p.rig.y;
      var x0 = p.rig.x;
      for (var i = 0; i < ${frames}; i++) p.update(16, 0, -1, l.map);
      return {
        x0: Math.round(x0), y0: Math.round(y0),
        x: Math.round(p.rig.x), y: Math.round(p.rig.y),
        dy: Math.round(p.rig.y - y0),
        dx: Math.round(p.rig.x - x0),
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

  const report = { cases: [], errors: [] };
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
    await sleep(600);

    // 2 幕第 1 场 = 天京事变①（tp_city）
    await gotoScene('Level', { actId: 'ch00_act2', chapterId: 'ch00', startNode: 1 });
    await sleep(800);
    await clearAll();
    await sleep(300);

    const geo = await evaluate(`
      (function () {
        var l = window.__dshGame.scene.getScene('Level');
        var p = l.player;
        return { map: l.map && l.map.def && l.map.def.id, x: p && p.rig.x, y: p && p.rig.y };
      })()
    `);
    report.geo = geo;

    for (const [label, offset] of [['对准门洞', 0], ['偏右 2px', 2], ['偏左 2px', -2], ['偏右 8px', 8]]) {
      const r = await pushThroughGate(offset);
      report.cases.push({ label, offset, ...r });
      await sleep(120);
    }

    // 判定标准：dy < -16 表示真的跨过了 1 格以上（进了门洞）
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
