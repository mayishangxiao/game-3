/**
 * 关卡模板与弹反的回归锁（v4.0）。
 *
 * 背景：整改前 11 场战斗全是「右侧刷 3~4 波 → 打 Boss」，三个副本也照抄这个结构。
 * 现在按 `params.template` 分成刷波次 / 守点 / 突围 / 斩首四种，并加了弹反。
 *
 * 这一层锁三件事：
 *   1. **模板真的分开了**：11 场战斗至少用到 3 种模板，且数据与场景接线都在；
 *   2. **弹反接到了所有挨打入口**：近战 / 敌弹 / 落弹 / 自爆 / Boss 冲撞都能挡；
 *   3. **「挡」键的命中圈不压别的键**（改位置要重新量）。
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTROL_HIT_PAD, CONTROL_LAYOUT } from '../src/core/constants';

const ROOT = process.cwd();
const src = (rel: string): string => readFileSync(join(ROOT, 'src', rel), 'utf8');
const scene = src('scenes/LevelScene.ts');

interface NodeRow {
  id: string;
  type: string;
  params: Record<string, unknown>;
}
const nodes: NodeRow[] = JSON.parse(
  readFileSync(join(ROOT, 'public', 'data', 'nodes', 'nodes_ch00.json'), 'utf8'),
).nodes as NodeRow[];
const combatNodes = nodes.filter((n) => n.type === 'combat');

describe('关卡模板', () => {
  it('战斗节点至少用到三种模板', () => {
    const used = new Set(combatNodes.map((n) => String(n.params.template ?? 'waves')));
    expect(used.size, `只用到 ${[...used].join('/')}，模板还是没分开`).toBeGreaterThanOrEqual(3);
    expect(used.has('defend')).toBe(true);
    expect(used.has('breakout')).toBe(true);
    expect(used.has('assassinate')).toBe(true);
  });

  it('非波次模板必须自带援军 / 追兵 / 守点数据', () => {
    for (const n of combatNodes) {
      const t = String(n.params.template ?? 'waves');
      if (t === 'defend') {
        const d = n.params.defend as { name?: string; hp?: number } | undefined;
        expect(d?.name, `${n.id} 守点没有名字`).toBeTruthy();
        expect(d?.hp ?? 0, `${n.id} 守点没有血量`).toBeGreaterThan(0);
      }
      if (t === 'breakout') {
        const b = n.params.breakout as { time_ms?: number } | undefined;
        expect(b?.time_ms ?? 0, `${n.id} 突围没有时限`).toBeGreaterThan(0);
        expect(n.params.breakout_enemy, `${n.id} 突围没有追兵`).toBeTruthy();
      }
      if (t === 'assassinate') {
        expect(n.params.reinforce_enemy, `${n.id} 斩首没有援军`).toBeTruthy();
        expect(n.params.waves, `${n.id} 是斩首，不该再带波次`).toBeUndefined();
      }
    }
  });

  it('场景侧把四种模板都接上了', () => {
    expect(scene).toContain('function readTemplate');
    expect(scene).toContain('private beginCombat()');
    expect(scene).toContain('private setupDefendPoint()');
    expect(scene).toContain('private damageDefendPoint(');
    expect(scene).toContain('private updateBreakout(');
    expect(scene).toContain('private updateAssassinate(');
    // 守点：敌人打更近的那个目标
    expect(scene).toContain('dPoint < dPlayer');
    // 突围：到终点即完成，不必清场
    expect(scene).toContain('this.player.x >= this.breakoutGoalX');
  });
});

describe('弹反', () => {
  it('输入层有「挡」，且键盘 K 也能触发', () => {
    const input = src('systems/InputSystem.ts');
    expect(input).toContain('parryPressed');
    expect(input).toContain("JustDown(k.K)");
    expect(input).toContain("'挡'");
  });

  it('玩家实体有窗口与冷却，挡住后给短暂无敌', () => {
    const player = src('entities/Player.ts');
    expect(player).toContain('tryParry(');
    expect(player).toContain('rewardParry()');
    expect(player).toContain('get isParrying()');
  });

  it('五类挨打入口都能被弹反挡掉', () => {
    // 近战
    expect(scene).toContain('if (this.player.isParrying) {\n              this.parrySuccess(from);');
    // 敌弹（弹反后原路奉还）
    expect(scene).toContain('p.fromPlayer = true;');
    // 落弹与自爆
    expect(scene).toContain("emitToast('挡下了炮火！'");
    expect(scene).toContain("emitToast('挡下了爆炸！'");
    // Boss 冲撞
    expect(scene).toContain('this.parrySuccess(e);\n            e.setWeakpoint(8000);');
  });

  it('弹反成功会露出破绽，处决每个弱点期只有一次', () => {
    expect(scene).toContain('private parrySuccess(');
    expect(scene).toContain('from.setWeakpoint(2500)');
    const enemy = src('entities/Enemy.ts');
    expect(enemy).toContain('takeExecute()');
    expect(enemy).toContain('this.executeReady = false');
  });
});

describe('按键命中圈互不重叠', () => {
  it('「挡」与攻 / 闪 / 炮 / 查的命中圈两两外离', () => {
    const zones = Object.entries(CONTROL_LAYOUT) as [string, { x: number; y: number; r: number }][];
    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        const [na, a] = zones[i];
        const [nb, b] = zones[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const need = a.r + b.r + CONTROL_HIT_PAD * 2;
        expect(d, `${na} 与 ${nb} 的命中圈重叠：圆心距 ${d.toFixed(1)} < ${need}`).toBeGreaterThanOrEqual(need);
      }
    }
  });
});

/**
 * v4.0 复盘补的运行期细节锁。
 *
 * 这一批全是「测试全绿、实机才发现」的问题——`combatTemplates.test.ts` 原本只锁
 * 「模板接没接线」，下面这些是接线之后的**语义**：
 *   - 爆破手 / 狙击手打不到守点目标（守点关的招牌威胁等于不存在）；
 *   - 守点名字写在 canvas 上（480×270 后缓冲放大后中文是糊的）；
 *   - 突围目标条每帧重写 DOM；
 *   - 战斗字幕没人收，压到下一关的对白上；
 *   - 旗手光环只在出怪 / 死亡时刷一次，走出去的兵一直带着加成；
 *   - 顿帧里按的「挡」被吞；
 *   - 狙击红线只烧 900ms，而前摇是 1100ms —— 线先灭、枪后响。
 */
describe('v4.0 运行期细节', () => {
  const between = (from: string, to: string): string => {
    const a = scene.indexOf(from);
    const b = scene.indexOf(to, a + 1);
    expect(a, `找不到 ${from}`).toBeGreaterThan(-1);
    expect(b, `找不到 ${to}`).toBeGreaterThan(a);
    return scene.slice(a, b);
  };

  it('爆破手自爆与狙击手冷枪都打得到守点目标', () => {
    expect(between('private enemyExplode(', 'private enemyShieldBreak(')).toContain('damageDefendPoint');
    expect(between('private bossSnipe(', 'private enemyExplode(')).toContain('toPoint');
  });

  it('守点目标有血条、有名字标签，挨打时还有节流过的提示', () => {
    const fn = between('private setupDefendPoint()', 'private setupBreakout()');
    // 名字 + 剩余血量标在阵地上方（canvas 文字自 v1.9.1 起统一超采样，中文清晰）
    expect(fn).toContain('`${name} ${maxHp}`');
    // 目标条也报一次，开场就能在 HUD 上看到「守住什么、还剩多少」
    expect(fn).toContain('emitObjective(`守住${name}（${maxHp}）`)');
    // 挨打要有提示，而且必须节流：被五六个兵围着砍时每下都弹，玩家什么都读不到
    const hit = between('private damageDefendPoint(', 'private setupBreakout()');
    expect(hit).toContain('d.toastAt = this.time.now + 2500');
    expect(hit).toContain('d.label.setText(');
  });

  it('突围：开打前不计时不补兵，目标条只在变秒时重写', () => {
    expect(scene).toContain('if (this.nodeBusy || !this.player?.alive || !this.combatStarted) return;');
    expect(scene).toContain('if (left !== this.breakoutShownSec)');
    expect(scene).toContain('this.combatStarted = true;');
  });

  it('战斗字幕会被收掉（对白开始 / 战败面板 / 换节点）', () => {
    expect(scene).toContain('hideBark();');
    expect(scene).toContain("import { hideBark,");
    // `playDialogue` 开头那几十个字符里就该收字幕（对白一开口，上一句战斗台词就不能还在）
    const at = scene.indexOf('private playDialogue(');
    expect(at).toBeGreaterThan(-1);
    expect(scene.slice(at, at + 400)).toContain('hideBark();');
  });

  it('旗手光环按位置周期重算（不是只在出怪 / 死亡时刷一次）', () => {
    expect(scene).toContain('this.auraTimer >= 300');
    expect(scene).toContain('this.applyAuras();');
  });

  it('顿帧里按下的「挡」不会被吞', () => {
    expect(scene).toContain('this.parryLatchUntil = this.time.now + 180');
    expect(scene).toContain('this.time.now < this.parryLatchUntil');
  });

  it('狙击红线烧满整个前摇，且前摇由实体传进来（场景不许自己猜）', () => {
    const fn = between('private snipeAimLine(', 'private bossSnipe(');
    // 段数按传进来的 windupMs 算；写死 `repeat: 2` 就是 900ms，狙击手前摇 1100ms 时线先灭
    expect(fn).toContain('windupMs');
    expect(fn).not.toContain('repeat: 2,');
    // 两个触发点都必须把真实前摇传下去：Boss 走招式表，小兵走 ai_params
    const enemy = src('entities/Enemy.ts');
    expect(enemy).toContain('cb.onSnipeAim?.(this, player.x, player.y, BOSS_MOVE_TELEGRAPH[move.kind]);');
    expect(enemy).toContain('cb.onSnipeAim?.(this, player.x, player.y, p.attack_windup_ms);');
    expect(scene).toContain('onSnipeAim: (en, tx, ty, ms) => this.snipeAimLine(en, tx, ty, ms),');
  });
});
