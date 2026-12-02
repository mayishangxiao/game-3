/**
 * 虎门销烟场景装饰探针（v3.28）。
 *
 * 判据：装饰确实烘进地面纹理（旗顶金黄像素 > 0）、不进碰撞网格 / 交互列表、
 * 整体画面截图可见。Usage: node tools/_cdp/humen-decor.mjs <edgePath> <baseUrl> <outDir>
 */
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join, resolve } from 'node:path';
import { Buffer } from 'node:buffer';

const edge = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4188';
const outDir = resolve(process.argv[4] ?? 'tools/_cdp/_humen-decor');
const port = 9407;

const errors = [];
const consoleErrors = [];
const report = { checks: {}, snapshots: {} };
let ws;
let msgId = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((res, rej) => {
    const id = ++msgId;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r?.result?.exceptionDetails) {
    throw new Error(String(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails)).slice(0, 400));
  }
  return r?.result?.result?.value;
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(120);
  }
  throw new Error('timeout: ' + label);
}

function assert(cond, label) {
  report.checks[label] = !!cond;
  if (!cond) errors.push('ASSERT FAILED: ' + label);
}

async function shot(name) {
  await evaluate('new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(function () { r(1); }); }); })');
  const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  if (r?.result?.data) await writeFile(join(outDir, name), Buffer.from(r.result.data, 'base64'));
}

/** 只导 Phaser canvas：对白 / HUD 都是 DOM 层，不进 canvas，能看到完整地图 */
async function shotCanvas(name) {
  const data = await evaluate(`(() => {
    const cv = document.querySelector('#game canvas') || document.querySelector('canvas');
    return cv ? cv.toDataURL('image/png') : null;
  })()`);
  if (data && data.startsWith('data:image/png;base64,')) {
    await writeFile(join(outDir, name), Buffer.from(data.slice('data:image/png;base64,'.length), 'base64'));
  }
  return !!data;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  await rm(join(outDir, 'profile'), { recursive: true, force: true });
  const proc = spawn(edge, [
    '--headless=new', `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(outDir, 'profile')}`, '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--window-size=1000,620', 'about:blank',
  ], { stdio: 'ignore' });

  try {
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch { /* not up */ }
      if (!target) await sleep(300);
    }
    if (!target) throw new Error('devtools not up');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(JSON.stringify(msg.error)));
        else res(msg);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(String(msg.params?.exceptionDetails?.text ?? 'exception').slice(0, 160));
      }
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: baseUrl + '/index.html' });
    await waitFor(async () => await evaluate("!!document.getElementById('tap-gate')"), 25000, 'gate');
    // 事件绑在 .tg-go 按钮上，点容器没用（旧探针就踩了这个坑，游戏在门禁后面跑）
    await evaluate("document.querySelector('#tap-gate .tg-go').click(), 'ok'");
    await waitFor(async () => await evaluate('!!window.__dshGame'), 40000, 'ready');
    await waitFor(
      async () => await evaluate("!!window.__dshGame.scene.getScene('Title')?.scene.isActive()"),
      20000, 'title active',
    );
    await sleep(600);

    // nodeIndex 1 = 虎门销烟（nodeIndex 0 是林则徐赴粤，同一张图）
    await evaluate("window.__dshGame.scene.start('Level', { actId: 'ch00_act1', chapterId: 'ch00', startNode: 1 }), true");
    await waitFor(
      async () => await evaluate("(() => { const l = window.__dshGame.scene.getScene('Level'); return window.__dshGame.scene.isActive('Level') && !!l?.map && l.nodeIndex === 1; })()"),
      30000, 'humen level',
    );
    await sleep(400);

    // 不按 Enter：对白是 DOM 层，直接导 canvas 就能看到完整地图；
    // 以前探针狂按回车会把节点推进到结束、场景退回标题，截图全错。
    await sleep(500);

    const state = await evaluate(`(() => {
      const g = window.__dshGame;
      const l = g.scene.getScene('Level');
      const solid = l.map.grid.solid;
      let innerSolid = 0;
      // 行 0-3 是海 + 湿沙边界，行 15 / 列 0 / 列 29 也是边界（原地图如此）
      for (let y = 4; y < 15; y++) {
        for (let x = 1; x < solid[y].length - 1; x++) {
          if (solid[y][x] && !(x >= 15 && x <= 21 && y >= 8 && y <= 11)) innerSolid++;
        }
      }
      const key = l.map.groundTextureKey;
      const cv = key ? g.textures.get(key).getSourceImage() : null;
      let star = 0, paper = 0;
      if (cv && cv.getContext) {
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] === 0xD4 && d[i+1] === 0xA8 && d[i+2] === 0x40) star++;
          if (d[i] === 0xF2 && d[i+1] === 0xED && d[i+2] === 0xE4) paper++;
        }
      }
      return {
        decor: l.map.def.scene_decor,
        innerSolid,
        objects: l.map.def.objects.length,
        worldObjects: l.worldObjects.length,
        texture: { key, w: cv?.width ?? 0, h: cv?.height ?? 0, star, paper },
        ambientSmoke: typeof l.stopOpiumSmoke === 'function',
      };
    })()`);
    report.snapshots.state = state;

    assert(state.decor === 'humen_opium', '虎门图声明了场景装饰');
    assert(state.innerSolid === 0, '装饰没有制造内部空气墙');
    assert(state.worldObjects === state.objects, '装饰没有混进交互列表');
    assert(state.texture.w === 480 && state.texture.h === 256, '地面纹理尺寸仍是 480×256');
    assert(state.texture.star > 0, '旗顶金黄像素已烘进地面纹理');
    assert(state.texture.paper > 20, '石灰堆 / 帆的纸白像素已烘进地面纹理');
    assert(state.ambientSmoke === true, '销烟池常驻轻烟已启动');

    assert(await evaluate("window.__dshGame.scene.isActive('Level')"), '截图时仍停在虎门关卡');
    // 对白 / HUD 是 DOM 层，canvas 本身没有它们；临时隐藏 DOM 再截整页，
    // 比 WebGL canvas.toDataURL 可靠（后者无 preserveDrawingBuffer 时导出全黑）。
    await evaluate("(() => { for (const id of ['tap-gate','dom-title','dom-dialogue','dom-hud','dom-overlay']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; } return true; })()");
    await shot('humen-map.png');
    await shot('humen-page.png');
    assert(consoleErrors.length === 0, '控制台零异常');
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    proc.kill();
  }

  report.errors = errors;
  report.consoleErrors = consoleErrors;
  await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.checks, null, 2));
  for (const e of errors) console.log('ERR ' + e);
  for (const e of consoleErrors) console.log('CONSOLE ' + e);
  const pass = Object.values(report.checks).filter(Boolean).length;
  const total = Object.keys(report.checks).length;
  console.log(`\n${pass}/${total} checks passed`);
  if (pass !== total) process.exitCode = 1;
}

main().catch((e) => { console.error('PROBE FAILED', e); process.exitCode = 1; });
