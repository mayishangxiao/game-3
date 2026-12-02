/**
 * 海面空气墙 + 边框收敛实测（v3.6）。
 *
 * 验证两件事：
 *   1. 角色推不进海里（`map_ch00_act1b` 右侧整片海、`map_ch00_act4_beijing` 那条排水明沟）；
 *   2. 海面以外的地面照常通行（同一行往左走、绕开明沟往下走都要走得动）。
 *
 * 顺带把四张图截下来看边框：tp 两张只该有外轮廓，内部的房屋 / 围墙不该再被描线。
 *
 * Usage: node tools/_cdp/sea-wall.mjs <edgePath> <baseUrl>
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join, resolve } from 'node:path';

const edge = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4201';
const outDir = resolve('tools/_cdp/sea-wall');
const port = 9391;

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

async function shot(name) {
  await evaluate('new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(function () { r(1); }); }); })');
  const img = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  if (img?.result?.data) await writeFile(join(outDir, name + '.png'), Buffer.from(img.result.data, 'base64'));
}

/** 把玩家摆到 (x,y) 像素，朝 (dx,dy) 推 frames 帧，返回起止位置 */
async function push(x, y, dx, dy, frames = 80) {
  return await evaluate(`
    (function () {
      var l = window.__dshGame.scene.getScene('Level');
      var p = l.player;
      if (!p || !l.map) return { error: 'no player/map' };
      p.rig.x = ${x};
      p.rig.y = ${y};
      p.attackCd = 0;
      p.invincibleMs = 0;
      var x0 = p.rig.x, y0 = p.rig.y;
      for (var i = 0; i < ${frames}; i++) p.update(16, ${dx}, ${dy}, l.map);
      return {
        x0: Math.round(x0), y0: Math.round(y0),
        x: Math.round(p.rig.x), y: Math.round(p.rig.y),
        dx: Math.round(p.rig.x - x0), dy: Math.round(p.rig.y - y0),
        tile: [Math.floor(p.rig.x / 16), Math.floor((p.rig.y + 11) / 16)],
        inSea: l.map.isSeaAtWorld(p.rig.x, p.rig.y + 11),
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
    await evaluate(`
      (function () {
        var g = document.getElementById('tap-gate');
        if (g) { g.click(); g.style.display = 'none'; g.classList.add('hidden'); }
        return 'closed';
      })()
    `);
    await sleep(700);

    // ---- 1. 虎门海滩：右侧整片海 ----
    await gotoScene('Level', { actId: 'ch00_act1', chapterId: 'ch00', startNode: 2 });
    await sleep(700);
    await clearAll();
    await sleep(500);
    report.act1bMap = await evaluate(
      `(function () { var l = window.__dshGame.scene.getScene('Level'); return l.map.def.id; })()`,
    );
    await shot('act1b');
    // 站沙滩第 8 行往右推：脚盒右缘不许进 col 24（x >= 384）
    report.cases.push({ label: 'act1b 往右推海', ...(await push(328, 120, 1, 0, 90)) });
    // 对照组：同一位置往左走，必须真的走得动（海面空气墙不能影响陆地）
    report.cases.push({ label: 'act1b 往左走（对照）', ...(await push(328, 120, -1, 0, 60)) });

    // ---- 2. 北京街头：排水明沟 ----
    await gotoScene('Level', { actId: 'ch00_act4', chapterId: 'ch00', startNode: 2 });
    await sleep(700);
    await clearAll();
    await sleep(500);
    report.act4Map = await evaluate(
      `(function () { var l = window.__dshGame.scene.getScene('Level'); return l.map.def.id; })()`,
    );
    await shot('beijing');
    // (5,10) 站在明沟正上方往下推：脚盒底不许越过 y=176（第 11 行上沿）
    report.cases.push({ label: 'act4 往明沟里推', ...(await push(88, 158, 0, 1, 60)) });
    // 对照组：同一行往右走到 col 12（明沟断口），再往下必须能过
    report.cases.push({ label: 'act4 平走（对照）', ...(await push(88, 158, 1, 0, 60)) });
    report.cases.push({ label: 'act4 断口往下（对照）', ...(await push(200, 158, 0, 1, 40)) });

    // ---- 3. 太平天国两张图：只看边框 ----
    await gotoScene('Level', { actId: 'ch00_act2', chapterId: 'ch00', startNode: 1 });
    await sleep(700);
    await clearAll();
    await sleep(500);
    await shot('tp-city');
    report.tpCityMap = await evaluate(
      `(function () { var l = window.__dshGame.scene.getScene('Level'); return l.map.def.id; })()`,
    );

    await gotoScene('Level', { actId: 'ch00_act2', chapterId: 'ch00', startNode: 4 });
    await sleep(700);
    await clearAll();
    await sleep(500);
    await shot('tp-battlefield');
    report.tpFieldMap = await evaluate(
      `(function () { var l = window.__dshGame.scene.getScene('Level'); return l.map.def.id; })()`,
    );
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
