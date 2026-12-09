// 戊戌政变「清军马队站桩空挥」专项探针。
//
// 甲方截图：第 3/4 波右侧那个小兵贴着地图边缘不动，红色扇形却画得半屏宽。
// 根因是 en_qing_cavalry 的 attack_range=200，但 tier 是 standard（近战），
// AI 一进 200px 就切 windup 原地蓄力，再也不往前走；实际判定框只有 26px。
//
// 本探针直接进第四幕戊戌政变，清场后单独刷一只马队，采样 4 秒：
//   ① 起手时的 attack_range 必须落在近战判定框内；
//   ② 马队必须朝玩家推进（x 明显变小）；
//   ③ 只有贴到近战距离才允许进 windup，不许半屏空挥。
//
// 用法：node tools/_cdp/wuxu-cavalry.mjs "<edgePath>" "<baseUrl>" <outDir>
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const edgePath = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173';
const outDir = resolve(process.argv[4] ?? 'tools/_cdp');
const PORT = 9413;
const profile = join(outDir, '_profile-wuxu');

if (!edgePath) {
  console.error('usage: node tools/_cdp/wuxu-cavalry.mjs "<edgePath>" [baseUrl] [outDir]');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await fn();
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}`);
}

await mkdir(outDir, { recursive: true });
await rm(profile, { recursive: true, force: true }).catch(() => {});
await mkdir(profile, { recursive: true });

const edge = spawn(
  edgePath,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=960,540',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const cleanup = async () => { try { edge.kill(); } catch { /* ignore */ } };
const report = { url: baseUrl, checks: {}, snapshots: {}, errors: [] };

try {
  const list = await waitFor(async () => {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const j = await r.json();
      const page = j.find((t) => t.type === 'page');
      return page ? page.webSocketDebuggerUrl : null;
    } catch { return null; }
  }, 20000, 'devtools');
  const ws = new WebSocket(list);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(JSON.stringify(m.error))); else res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      report.errors.push(m.params.exceptionDetails?.exception?.description ?? 'exception');
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      report.errors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id; pending.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      const text = r.exceptionDetails.exception?.description ?? r.exceptionDetails.text;
      throw new Error(`EVAL FAILED: ${text}`);
    }
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(outDir, name), Buffer.from(r.data, 'base64'));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: baseUrl });
  await sleep(600);
  await evaluate('(() => { try { localStorage.clear(); } catch {} return true; })()').catch(() => {});
  await send('Page.reload', { ignoreCache: true });
  await sleep(800);
  await waitFor(() => evaluate('!!window.__dshGate'), 40000, 'gate');
  await evaluate(`(() => { const g=document.getElementById('tap-gate'); const b=g&&g.querySelector('.tg-go'); if(b) b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,view:window})); return true; })()`);
  await waitFor(() => evaluate(`!!window.__dshGame && window.__dshGame.scene.isActive('Title')`), 40000, 'title');
  await sleep(400);

  // 第四幕第 3 个节点就是 nd_1898_coup_battle
  await evaluate(`(() => { window.__dshGame.scene.start('Level', { actId: 'ch00_act4', chapterId: 'ch00', startNode: 2 }); return true; })()`);
  await waitFor(() => evaluate(`!!window.__dshGame.scene.getScene('Level')?.node`), 40000, 'level node');
  await waitFor(() => evaluate(`!!window.__dshGame.scene.getScene('Level').map`), 40000, 'beijing map');
  await sleep(600);

  // 开场卡两段式点击 + 对白
  const tap = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(300);
  };
  for (let i = 0; i < 3; i++) {
    const open = await evaluate(`!!window.__dshGame.scene.getScene('Level').introOpen`);
    if (!open) break;
    await tap(480, 270);
  }
  for (let i = 0; i < 60; i++) {
    const active = await evaluate(`!!window.__dshGame.scene.getScene('Level').dialogue?.isActive`);
    if (!active) break;
    await evaluate(`window.__dshGame.scene.getScene('Level').dialogue.advance()`);
    await sleep(120);
  }

  // 清掉自动刷出来的杂兵，单独刷一只马队，避免别的敌人干扰距离采样。
  const setup = await evaluate(`(() => {
    const l = window.__dshGame.scene.getScene('Level');
    l.enemies.forEach(e => { e.hp = 0; e.alive = false; e.rig.setVisible(false); });
    const def = l.findEnemy('en_qing_cavalry');
    l.spawnEnemy(def, 'right');
    const idx = l.enemies.length - 1;
    window.__probeCavalryIndex = idx; // 波次计时器还会继续刷兵，必须钉住这一只
    const e = l.enemies[idx];
    return {
      tier: def.tier,
      attackRange: def.ai_params.attack_range,
      runtimeAttackRange: e.def.ai_params.attack_range,
      spd: def.spd,
      x: e.x, y: e.y,
      player: window.__dshLevel.playerAt(),
    };
  })()`);
  report.snapshots.setup = setup;
  report.checks.meleeRange = setup.tier !== 'ranged' && setup.attackRange <= 34;

  // 把玩家挪到马队 150px 内：旧配置会立刻进 windup 站桩，新配置必须继续压上来。
  // 头less RAF 慢，直接改 rig 位置比靠走路等它靠近要稳。
  await evaluate(`(() => {
    const l = window.__dshGame.scene.getScene('Level');
    l.player.rig.setPosition(300, 136);
    return true;
  })()`);
  await sleep(300);

  const samples = [];
  for (let i = 0; i < 14; i++) {
    await sleep(300);
    const s = await evaluate(`(() => {
      const l = window.__dshGame.scene.getScene('Level');
      const e = l.enemies[window.__probeCavalryIndex];
      const p = window.__dshLevel.playerAt();
      return {
        x: Math.round(e.x), y: Math.round(e.y), state: e.state,
        px: Math.round(p.x), py: Math.round(p.y),
        ar: e.def.ai_params.attack_range,
        homeDist: Math.round(Math.hypot(e.x - e.homeX, e.y - e.homeY)),
        dist: Math.round(Math.hypot(e.x - p.x, e.y - p.y)),
      };
    })()`);
    samples.push(s);
  }
  report.snapshots.samples = samples;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const earlyWindup = samples.find((s) => s.state === 'windup' && s.dist > 60);
  report.checks.advanced = last.x < first.x - 40;
  report.checks.noLongRangeWindup = !earlyWindup;
  report.checks.reachedMelee = last.dist <= 60;
  await shot('wuxu-cavalry.png');
} catch (err) {
  report.fatal = String(err?.stack ?? err);
} finally {
  await writeFile(join(outDir, 'wuxu-cavalry.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await cleanup();
}
