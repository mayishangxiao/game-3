/**
 * 阵营血条「固定 / 预设」探针（2026-12-02）。
 *
 * 判据：同一个幕 / 节点第一次进和重进必须显示同一个数；存档里的旧
 * progress.dynasty / taiping 残留值不得参与显示，也不能被玩法改写。
 *
 * Usage: node tools/_cdp/faction-health.mjs <edgePath> <baseUrl> <outDir>
 */
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join, resolve } from 'node:path';
import { Buffer } from 'node:buffer';

const edge = process.argv[2];
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4188';
const outDir = resolve(process.argv[4] ?? 'tools/_cdp/_faction-health');
const port = 9399;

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
    const d = r.result.exceptionDetails;
    throw new Error('evaluate threw: ' + (d?.exception?.description ?? JSON.stringify(d)).slice(0, 300));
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

async function startLevel(actId, startNode) {
  await evaluate(`(() => { window.__dshGame.scene.start('Level', { actId: '${actId}', chapterId: 'ch00', startNode: ${startNode} }); return true; })()`);
  await waitFor(
    async () => await evaluate(`(() => { const l = window.__dshGame.scene.getScene('Level'); return window.__dshGame.scene.isActive('Level') && !!l?.act && l.nodeIndex === ${startNode}; })()`),
    30000,
    `level ${actId}#${startNode}`,
  );
  await sleep(350);
}

async function readHud() {
  return await evaluate(`(() => ({
    dynasty: (document.querySelector('#dom-hud-dynasty') || {}).textContent || '',
    taiping: (document.querySelector('#dom-hud-taiping-label') || {}).textContent || '',
    save: (() => { const l = window.__dshGame.scene.getScene('Level'); return l?.save ? { dynasty: l.save.progress.dynasty, taiping: l.save.progress.taiping } : null; })(),
  }))()`);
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
    await evaluate("document.getElementById('tap-gate').click(), 'ok'");
    await waitFor(async () => await evaluate('!!window.__dshGame'), 40000, 'ready');
    await waitFor(
      async () => await evaluate("!!window.__dshGame.scene.getScene('Title')?.scene.isActive()"),
      20000,
      'title active',
    );
    await sleep(600); // 等 DataLoader 把全局 JSON 拉完，直接 start Level 会撞上「未加载全局数据」

    // 先进一关拿到 save 单例，写入两个哨兵值：显示层若读它们，后面立刻露馅。
    await startLevel('ch00_act1', 0);
    await evaluate(`(() => { const l = window.__dshGame.scene.getScene('Level'); l.save.progress.dynasty = 7; l.save.progress.taiping = 9; return true; })()`);
    const sentinelStart = await readHud();
    report.snapshots.sentinelStart = sentinelStart;
    assert(/清王朝\s*100/.test(sentinelStart.dynasty), '关卡显示预设 100，不读存档残值 7');
    assert(sentinelStart.save.dynasty === 7 && sentinelStart.save.taiping === 9, '哨兵值已写入存档');

    // 长廊：虽然存档是 7，血条仍按成就推导（没通关 = 100）
    await evaluate("window.__dshGame.scene.start('Hub', { chapterId: 'ch00' }), true");
    await waitFor(async () => await evaluate("window.__dshGame.scene.isActive('Hub') && window.__dshGame.scene.getScene('Hub').doors.length > 0"), 30000, 'hub');
    await sleep(400);
    const hubText = await evaluate(`(() => window.__dshGame.scene.getScene('Hub').children.list
      .filter(o => o.type === 'Text').map(o => o.text).find(t => /^清王朝\\s*\\d+/.test(t)) || '')()`);
    report.snapshots.hub = hubText;
    assert(/^清王朝\s*100$/.test(hubText), '长廊血条也是预设 100，不受存档残值影响');

    // 第一幕重进：和第一次一模一样
    await startLevel('ch00_act1', 0);
    const act1Again = await readHud();
    report.snapshots.act1Again = act1Again;
    assert(/清王朝\s*100/.test(act1Again.dynasty), '重进第一幕仍是 100（不重复扣血）');

    // 第二幕：幕首 70 / 100，内讧节点 55，殉国节点 0；同节点重进数字不变
    await startLevel('ch00_act2', 0);
    const act2Start = await readHud();
    report.snapshots.act2Start = act2Start;
    assert(/清王朝\s*70/.test(act2Start.dynasty), '第二幕国运预设 70');
    assert(/太平军\s*100/.test(act2Start.taiping), '第二幕幕首太平军预设 100');

    await startLevel('ch00_act2', 3);
    const coup1 = await readHud();
    await startLevel('ch00_act2', 3);
    const coup2 = await readHud();
    report.snapshots.coup = { coup1, coup2 };
    assert(/太平军\s*55/.test(coup1.taiping), '内讧节点太平军预设 55');
    assert(coup1.taiping === coup2.taiping && coup1.dynasty === coup2.dynasty, '同一节点重进血条完全不变');
    assert(coup1.save.dynasty === 7 && coup1.save.taiping === 9, '跑完节点演出后存档哨兵值仍在（未落盘扣血）');

    await startLevel('ch00_act2', 4);
    const fall = await readHud();
    report.snapshots.fall = fall;
    assert(/太平军\s*0/.test(fall.taiping), '殉国节点太平军预设 0');

    // 终局后再回头重打第一幕：仍然是该幕的固定刻度，不是终局的 0
    await evaluate(`(() => { const l = window.__dshGame.scene.getScene('Level'); l.save.achievements = ['ch00_act1','ch00_act2','ch00_act3','ch00_act4','ch00_act5','finale_seen']; return true; })()`);
    await startLevel('ch00_act1', 0);
    const afterFinale = await readHud();
    report.snapshots.afterFinale = afterFinale;
    assert(/清王朝\s*100/.test(afterFinale.dynasty), '终局后重打第一幕仍显示该幕固定刻度 100');
    assert(afterFinale.save.dynasty === 7 && afterFinale.save.taiping === 9, '全程未改写存档血量');

    await shot('faction-health.png');
    assert(consoleErrors.length === 0, '控制台零异常');
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    proc.kill();
  }

  report.errors = errors;
  report.consoleErrors = consoleErrors;
  await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  const pass = Object.values(report.checks).filter(Boolean).length;
  const total = Object.keys(report.checks).length;
  console.log(JSON.stringify(report.checks, null, 2));
  for (const e of errors) console.log('ERR ' + e);
  for (const e of consoleErrors) console.log('CONSOLE ' + e);
  console.log(`\n${pass}/${total} checks passed`);
  if (pass !== total) process.exitCode = 1;
}

main().catch((e) => { console.error('PROBE FAILED', e); process.exitCode = 1; });
