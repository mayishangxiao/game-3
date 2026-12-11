#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v4.0 敌人数据整改：给每个 Boss 一套自己的招式与台词，并新增 4 种行为原型。

用法：py -3 tools/_checks/../retune_enemies.py  （在 game/ 目录下）
直接改 public/data/enemies/enemies_ch00.json，幂等：重复跑不会叠加。
"""
import json
import io
import os

P = os.path.join('public', 'data', 'enemies', 'enemies_ch00.json')
d = json.load(io.open(P, encoding='utf-8'))
by_id = {e['id']: e for e in d['enemies']}


def set_boss(eid, phases, moves, barks):
    e = by_id[eid]
    e['boss_phases'] = phases
    e['boss_moves'] = moves
    e['barks'] = barks


def ph(a, b, attacks, adds=None, weak=False):
    return {'hp_pct': [a, b], 'attacks': attacks, 'adds': adds, 'weakpoint': weak}


# ---------------------------------------------------------------- 10 个 Boss
# 1) 英军蒸汽炮舰 —— 舰炮落点预警是它的招牌
set_boss('en_boss_steamfrigate',
         [ph(100, 70, ['salvo']),
          ph(70, 35, ['salvo', 'summon'], adds='en_uk_infantry'),
          ph(35, 0, ['salvo', 'volley'], weak=True)],
         {'salvo': {'name': '舰炮预判齐射', 'count': 3, 'spread_deg': 44},
          'summon': {'name': '放下登陆艇', 'count': 2},
          'volley': {'name': '舷炮齐射', 'count': 5, 'spread_deg': 26}},
         {'enter': '铁壳舰压上来了。岸炮打不穿船壳——那就盯住它的炮位。',
          'phase': [None, '登陆艇下水！他们要抢滩，堵住垛口！', '主炮转向炮台——全都趴下！'],
          'death': None})

# 2) 清军副将（金田）—— 排枪
set_boss('en_boss_qing_fujiang',
         [ph(100, 66, ['line']),
          ph(66, 33, ['line', 'summon'], adds='en_qing_green'),
          ph(33, 0, ['charge'], weak=True)],
         {'line': {'name': '排枪三段击', 'count': 3},
          'summon': {'name': '调营兵', 'count': 2},
          'charge': {'name': '提刀冲阵'}},
         {'enter': '长毛贼，也敢动朝廷的营盘？',
          'phase': [None, '结阵！别叫他们冲散了！', '营门破了……顶住！'],
          'death': '广西的营盘，就这么丢了。'})

# 3) 东王杨秀清 —— 天父下凡（全向开花弹）+ 狂暴
set_boss('en_boss_dongwang',
         [ph(100, 66, ['volley']),
          ph(66, 33, ['ring', 'summon'], adds='en_taiping_bing'),
          ph(33, 0, ['enrage', 'charge'], weak=True)],
         {'volley': {'name': '天父降旨', 'count': 4, 'spread_deg': 30},
          'ring': {'name': '天父下凡', 'count': 12},
          'summon': {'name': '东殿亲兵', 'count': 2},
          'enrage': {'name': '降神'},
          'charge': {'name': '神威冲撞'}},
         {'enter': '天父下凡，尔等还不跪下？',
          'phase': [None, '朕乃天父！谁敢动东殿！', '东殿的兵，全调过来！'],
          'death': '天父……弃我了。'})

# 4) 北王韦昌辉 —— 冷枪 + 屠城令
set_boss('en_boss_beiwang',
         [ph(100, 66, ['line']),
          ph(66, 33, ['snipe', 'summon'], adds='en_taiping_bing'),
          ph(33, 0, ['enrage', 'charge'], weak=True)],
         {'line': {'name': '亲兵排枪', 'count': 3},
          'snipe': {'name': '冷枪', 'dmg_mult': 2.0},
          'summon': {'name': '北殿兵', 'count': 2},
          'enrage': {'name': '屠城令'},
          'charge': {'name': '提刀追杀'}},
         {'enter': '奉诏清君侧。挡我者，同罪。',
          'phase': [None, '东殿余党，一个不留。', '杀！杀到没人敢再提东王！'],
          'death': '天王……容不得我。'})

# 5) 湘军统领 —— 结硬寨打呆仗：排枪 + 开花弹
set_boss('en_boss_xiangarmy_a',
         [ph(100, 66, ['line']),
          ph(66, 33, ['line', 'summon'], adds='en_qing_green'),
          ph(33, 0, ['ring', 'charge'], weak=True)],
         {'line': {'name': '排枪三段击', 'count': 4},
          'summon': {'name': '营兵压上', 'count': 2},
          'ring': {'name': '开花弹', 'count': 10},
          'charge': {'name': '督战冲阵'}},
         {'enter': '结硬寨，打呆仗。',
          'phase': [None, '排枪——放！', '城墙已破，随我入城。'],
          'death': '曾帅，天京拿下了。'})

# 6) 洋枪队队长 —— 洋枪齐射 + 冷枪
set_boss('en_boss_xiangarmy_b',
         [ph(100, 50, ['volley']),
          ph(50, 0, ['snipe', 'summon'], adds='en_qing_cavalry', weak=True)],
         {'volley': {'name': '洋枪齐射', 'count': 6, 'spread_deg': 20},
          'snipe': {'name': '洋枪点射', 'dmg_mult': 2.2},
          'summon': {'name': '马队包抄', 'count': 2}},
         {'enter': '这支洋枪队，是拿银子堆出来的。',
          'phase': [None, '马队绕过去，断他们的后路！'],
          'death': '枪……卡壳了。'})

# 7) 匪寨头目 —— 滚石 + 冲撞
set_boss('en_boss_bandit_chief',
         [ph(100, 60, ['rain']),
          ph(60, 25, ['ring', 'summon'], adds='en_bandit'),
          ph(25, 0, ['enrage', 'charge'], weak=True)],
         {'rain': {'name': '滚石', 'count': 3, 'spread_deg': 30},
          'ring': {'name': '火药桶', 'count': 9},
          'summon': {'name': '喽啰齐上', 'count': 3},
          'enrage': {'name': '红了眼'},
          'charge': {'name': '扑杀'}},
         {'enter': '寨子里的东西，一件也别想带走。',
          'phase': [None, '放火药桶！烧他娘的！', '老子跟你拼了！'],
          'death': '这寨子……守了二十年。'})

# 8) 吉野号 —— 速射炮（排枪）+ 舰炮覆盖
set_boss('en_boss_jp_yoshino',
         [ph(100, 70, ['line']),
          ph(70, 35, ['line', 'salvo'], adds='en_jp_infantry'),
          ph(35, 0, ['line', 'charge'], weak=True)],
         {'line': {'name': '速射炮', 'count': 5},
          'salvo': {'name': '主炮预判齐射', 'count': 3, 'spread_deg': 50},
          'charge': {'name': '撞角'}},
         {'enter': '吉野号，航速二十三节。致远追不上它。',
          'phase': [None, '主炮转向——目标，致远！', '它要撞过来！稳住舵！'],
          'death': None})

# 9) 清军统制（戊戌政变）—— 冷枪 + 狂暴
set_boss('en_boss_qing_zhitong',
         [ph(100, 66, ['ring']),
          ph(66, 33, ['snipe', 'summon'], adds='en_qing_green'),
          ph(33, 0, ['enrage', 'charge'], weak=True)],
         {'ring': {'name': '四面合围', 'count': 10},
          'snipe': {'name': '冷枪', 'dmg_mult': 2.2},
          'summon': {'name': '调兵围堵', 'count': 2},
          'enrage': {'name': '格杀勿论'},
          'charge': {'name': '纵马冲撞'}},
         {'enter': '奉旨拿人。抗旨者，就地正法。',
          'phase': [None, '四面合围，一个也不许走脱！', '乱党！格杀勿论！'],
          'death': '宫里……还要我做什么。'})

# 10) 清英联军统领（天京陷落）—— 中西合璧：洋炮覆盖 + 排枪
set_boss('en_boss_lianjun',
         [ph(100, 66, ['rain']),
          ph(66, 33, ['rain', 'line'], adds='en_uk_infantry'),
          ph(33, 0, ['ring', 'charge'], weak=True)],
         {'rain': {'name': '洋炮轰击', 'count': 4, 'spread_deg': 50},
          'line': {'name': '联军排枪', 'count': 4},
          'ring': {'name': '开花弹', 'count': 11},
          'charge': {'name': '督战冲阵'}},
         {'enter': '湘军的枪，英国人的炮。这一仗，没得守。',
          'phase': [None, '排枪上前，洋炮压住城头！', '城破了。降者免死。'],
          'death': '天京……到底还是拿下了。'})

# ---------------------------------------------------------------- 新增：武昌专属 Boss
# 原先武昌起义和戊戌政变共用「清军统制」——同一个 Boss 打两场，等于把重复演了一遍。
new_boss = {
    'id': 'en_boss_wuchang',
    'name': '湖北新军统制',
    'tier': 'boss',
    'hp_base': 660,
    'atk_base': 32,
    'def_base': 9,
    'spd': 0.72,
    'ai_params': {'detect_radius': 230, 'attack_range': 40, 'attack_windup_ms': 500, 'attack_cooldown_ms': 280},
    'frames': 43,
    'atlas': 'placeholder',
    'boss_phases': [
        ph(100, 66, ['ring']),
        ph(66, 33, ['line', 'summon'], adds='en_qing_green'),
        ph(33, 0, ['rain', 'charge'], weak=True),
    ],
    'boss_moves': {
        'ring': {'name': '开花弹', 'count': 10},
        'line': {'name': '新军排枪', 'count': 4},
        'summon': {'name': '督战队', 'count': 2},
        'rain': {'name': '炮队轰击', 'count': 3, 'spread_deg': 40},
        'charge': {'name': '督战冲杀'},
    },
    'barks': {
        'enter': '楚望台的炮，是我下的令。',
        'phase': [None, '督战队上前！退后者斩！', '炮队——给我轰平楚望台！'],
        'death': '瑞督……早该撤了。',
    },
    'color': '#3A2F4A',
    'size': {'w': 28, 'h': 36},
}
if 'en_boss_wuchang' not in by_id:
    d['enemies'].append(new_boss)

# ---------------------------------------------------------------- 新增：4 种行为原型
def mk(eid, name, tier, hp, atk, df, spd, ai, color, w=24, h=32):
    if eid in by_id:
        return
    d['enemies'].append({
        'id': eid, 'name': name, 'tier': tier, 'hp_base': hp, 'atk_base': atk,
        'def_base': df, 'spd': spd, 'ai_params': ai, 'frames': 43,
        'atlas': 'placeholder', 'boss_phases': None, 'color': color, 'size': {'w': w, 'h': h},
    })


mk('en_qing_shield', '清军藤牌兵', 'standard', 85, 9, 6, 0.5,
   {'detect_radius': 140, 'attack_range': 28, 'attack_windup_ms': 460, 'attack_cooldown_ms': 420,
    'behavior': 'shield', 'shield_charges': 5},
   '#2F4A3A')

mk('en_uk_sapper', '英军工兵', 'standard', 55, 10, 2, 0.95,
   {'detect_radius': 160, 'attack_range': 30, 'attack_windup_ms': 900, 'attack_cooldown_ms': 600,
    'behavior': 'bomber', 'fuse_ms': 900, 'explode_radius': 46},
   '#5A3A2F')

mk('en_jp_sniper', '日军狙击手', 'ranged', 60, 16, 2, 0.5,
   {'detect_radius': 240, 'attack_range': 260, 'attack_windup_ms': 1100, 'attack_cooldown_ms': 1600,
    'behavior': 'sniper', 'snipe_mult': 2.2},
   '#4A4A2F')

mk('en_qing_banner', '清军旗手', 'mob', 55, 4, 3, 0.55,
   {'detect_radius': 120, 'attack_range': 26, 'attack_windup_ms': 400, 'attack_cooldown_ms': 400,
    'behavior': 'banner', 'aura': {'radius': 150, 'atk_pct': 20, 'def_pct': 25}},
   '#8C1C1C')

mk('en_bandit_bomber', '匪寨火药手', 'standard', 50, 9, 2, 0.9,
   {'detect_radius': 160, 'attack_range': 30, 'attack_windup_ms': 900, 'attack_cooldown_ms': 600,
    'behavior': 'bomber', 'fuse_ms': 950, 'explode_radius': 44},
   '#6B4A2F')

io.open(P, 'w', encoding='utf-8').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
print('enemies updated:', len(d['enemies']))
