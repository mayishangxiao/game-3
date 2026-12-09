// 敌方弹幕密度（v3.38）专项探针。
//
// 甲方反馈「目前的小兵弹幕比较少」：旧版远程兵一次只发一颗 5×5 红点，
// 而且戊戌 / 武昌这些后段关卡压根没有远程兵。现在一次平行双发，
// 每发伤害按 0.72 折算（合计 1.44 倍），清军鸟枪兵接进各幕波次。
//
// 本探针进第四幕戊戌政变，清场后单独刷一只鸟枪兵，直接调用场景的弹道入口，
// 断言：① 配置是双发；② 一次出手真的生成 2 枚敌弹；③ 两发左右对称；
// ④ 单发伤害 = 敌人攻击 × 0.72；⑤ 速度仍是 170px/s；⑥ 波次里确实有这只兵。
//
// 用法：node tools/_cdp/enemy-volley.mjs "<edgePath>" "<baseUrl>" <outDir>
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const edgePath = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173';
const outDir = resolve(process.argv[4] ?? 'tools/_cdp');
const PORT = 9415;
const profile = join(outDir, '_profile-volley');

if (!edgePath) {
  console.error('usage: node tools/_cdp/enemy-volley.mjs "<edgePath>" [baseUrl] [outDir]');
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

  // 第四幕第 3 个节点 = nd_1898_coup_battle（甲方刚反馈的那一幕）
  await evaluate(`(() => { window.__dshGame.scene.start('Level', { actId: 'ch00_act4', chapterId: 'ch00', startNode: 2 }); return true; })()`);
  await waitFor(() => evaluate(`!!window.__dshGame.scene.getScene('Level')?.node`), 40000, 'level node');
  await waitFor(() => evaluate(`!!window.__dshGame.scene.getScene('Level').map`), 40000, 'beijing map');
  await sleep(600);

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

  const setup = await evaluate(`(() => {
    const l = window.__dshGame.scene.getScene('Level');
    const hasRifleman = (l.node.params.waves || []).some(w =>
      w.spawns.some(s => s.enemy === 'en_qing_rifleman'));
    l.enemies.forEach(e => { e.hp = 0; e.alive = false; e.rig.setVisible(false); });
    const def = l.findEnemy('en_qing_rifleman');
    l.spawnEnemy(def, 'right');
    const e = l.enemies[l.enemies.length - 1];
    window.__probeVolleyEnemy = e;
    return {
      hasRifleman,
      tier: def.tier,
      attackRange: def.ai_params.attack_range,
      windup: def.ai_params.attack_windup_ms,
      volley: l.cfg.enemy_volley,
      enemyAtk: e.atk,
      auraMult: e.auraMult,
      enemyPos: { x: Math.round(e.x), y: Math.round(e.y) },
      playerPos: { x: Math.round(l.player.x), y: Math.round(l.player.y) },
    };
  })()`);
  report.snapshots.setup = setup;
  report.checks.waveHasRifleman = setup.hasRifleman;
  report.checks.riflemanIsRanged = setup.tier === 'ranged' && setup.attackRange >= 120 && setup.windup >= 550;
  report.checks.volleyIsTwo = setup.volley?.shots === 2 && setup.volley?.damage_scale < 1;

  // 直接调用场景弹道入口，避免 headless RAF 节流导致 AI 前摇采样不到。
  const fired = await evaluate(`(() => {
    const l = window.__dshGame.scene.getScene('Level');
    const e = window.__probeVolleyEnemy;
    const before = l.projectiles.length;
    l.spawnEnemyProjectile(e, l.player.x, l.player.y);
    const made = l.projectiles.slice(before).filter(p => !p.fromPlayer);
    return made.map(p => ({
      x: Math.round(p.obj.x * 10) / 10,
      y: Math.round(p.obj.y * 10) / 10,
      vx: Math.round(p.vx * 100) / 100,
      vy: Math.round(p.vy * 100) / 100,
      damage: Math.round(p.damage * 100) / 100,
      life: p.life,
    }));
  })()`);
  report.snapshots.fired = fired;
  report.checks.twoProjectiles = fired.length === 2;
  report.checks.damageScaled = fired.length === 2
    && Math.abs(fired[0].damage - setup.enemyAtk * setup.auraMult * setup.volley.damage_scale) < 0.05
    && Math.abs(fired[1].damage - fired[0].damage) < 0.01;
  report.checks.speedKept = fired.length === 2
    && fired.every((p) => Math.abs(Math.hypot(p.vx, p.vy) - setup.volley.speed) < 1);
  // 两发沿「垂直于飞行方向」错开：无论斜射还是平射，起点间距都等于 spread_px，
  // 且两点的中点就是敌人枪口位置（不许一发从枪口、一发从屏幕角落冒出来）。
  const gap = fired.length === 2
    ? Math.hypot(fired[0].x - fired[1].x, fired[0].y - fired[1].y)
    : -1;
  const midX = fired.length === 2 ? (fired[0].x + fired[1].x) / 2 : 0;
  const midY = fired.length === 2 ? (fired[0].y + fired[1].y) / 2 : 0;
  report.snapshots.spacing = { gap, midX, midY };
  report.checks.sideBySide = Math.abs(gap - setup.volley.spread_px) < 1
    && Math.abs(midX - setup.enemyPos.x) < 1
    && Math.abs(midY - setup.enemyPos.y) < 1;
  await shot('enemy-volley.png');
  report.checks.noConsoleErrors = report.errors.length === 0;
} catch (e) {
  report.fatal = String(e?.stack ?? e);
} finally {
  await cleanup();
}

const failed = Object.entries(report.checks).filter(([, v]) => v !== true).map(([k]) => k);
console.log(JSON.stringify({ ...report, failed }, null, 2));
process.exit(report.fatal || failed.length ? 1 : 0);
