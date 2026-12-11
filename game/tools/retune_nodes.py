#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v4.0 关卡整改：把 11 场「右侧刷 3~4 波 → 打 Boss」的同质化战斗拆成四种模板，
并把新增的行为原型敌人编进波次。

用法：python tools/retune_nodes.py（工程根目录），幂等。
"""
import json
import io
import os

P = os.path.join('public', 'data', 'nodes', 'nodes_ch00.json')
d = json.load(io.open(P, encoding='utf-8'))
by_id = {n['id']: n for n in d['nodes']}


def w(enemy, count, spawn='right'):
    return {'enemy': enemy, 'count': count, 'spawn': spawn}


def set_waves(nid, waves):
    by_id[nid]['params']['waves'] = [{'spawns': ws} for ws in waves]


# 1) 虎门炮台 —— 守点：守住炮台，敌人会绕过你去拆阵地
n = by_id['nd_1841_humen_battle']
n['params']['template'] = 'defend'
n['params']['defend'] = {'name': '威远炮台', 'hp': 340}
n['params']['objective'] = '守住威远炮台，别让英军摸上来'
set_waves('nd_1841_humen_battle', [
    [w('en_uk_infantry', 4)],
    [w('en_uk_infantry', 3), w('en_uk_grenadier', 2)],
    [w('en_uk_infantry', 3), w('en_uk_sapper', 2), w('en_gough', 1)],
])

# 2) 金田起义 —— 刷波次：清军第一次用上藤牌兵与旗手
set_waves('nd_1851_jintian_uprising', [
    [w('en_qing_green', 8)],
    [w('en_qing_green', 6), w('en_qing_rifleman', 1), w('en_qing_shield', 2)],
    [w('en_qing_green', 6), w('en_qing_rifleman', 1), w('en_qing_banner', 1)],
])

# 3) 天京事变① 天王对东王 —— 斩首：没有前菜，开场就是东王
n = by_id['nd_1856_coup_hong_vs_yang']
n['params']['template'] = 'assassinate'
n['params']['reinforce_enemy'] = 'en_taiping_bing'
n['params'].pop('waves', None)
n['params']['objective'] = '拿下东王杨秀清'

# 4) 天京事变② 北王诛东王 —— 突围：限时杀进东王府
n = by_id['nd_1856_coup_wei_vs_yang']
n['params']['template'] = 'breakout'
n['params']['breakout'] = {'time_ms': 75000}
n['params']['breakout_enemy'] = ['en_taiping_bing', 'en_taiping_bing']
n['params'].pop('waves', None)
n['params']['objective'] = '限时杀进东王府'

# 5) 天京事变③ 北王伏诛 —— 斩首
n = by_id['nd_1856_coup_wei_vs_hong']
n['params']['template'] = 'assassinate'
n['params']['reinforce_enemy'] = 'en_taiping_bing'
n['params'].pop('waves', None)
n['params']['objective'] = '诛杀北王韦昌辉'

# 6) 天京殉国 —— 守点：守住城墙，湘军与英军联军一起压上来
n = by_id['nd_1864_tianjing_fall']
n['params']['template'] = 'defend'
n['params']['defend'] = {'name': '天京城墙', 'hp': 420}
n['params']['objective'] = '守住天京城墙'

# 7) 黄海海战 —— 刷波次：吉野号身边有狙击手
set_waves('nd_1894_jiawu_battle', [
    [w('en_jp_infantry', 5)],
    [w('en_jp_infantry', 4), w('en_jp_sniper', 1)],
    [w('en_jp_officer', 2), w('en_jp_sniper', 1)],
    [w('en_jp_infantry', 4), w('en_jp_officer', 1)],
])

# 8) 戊戌政变之夜 —— 突围：谭嗣同夜奔，限时冲出南海会馆
n = by_id['nd_1898_coup_battle']
n['params']['template'] = 'breakout'
n['params']['breakout'] = {'time_ms': 80000}
n['params']['breakout_enemy'] = ['en_qing_green', 'en_qing_rifleman']
n['params'].pop('waves', None)
n['params']['objective'] = '限时冲出南海会馆'

# 9) 武昌起义 —— 刷波次 + 专属 Boss（原先与戊戌共用「清军统制」）
n = by_id['nd_1911_wuchang_battle']
n['params']['boss'] = 'en_boss_wuchang'
set_waves('nd_1911_wuchang_battle', [
    [w('en_qing_green', 6), w('en_qing_rifleman', 1)],
    [w('en_qing_green', 5), w('en_qing_shield', 2), w('en_qing_banner', 1)],
    [w('en_qing_cavalry', 3), w('en_qing_rifleman', 1)],
    [w('en_qing_batou', 2), w('en_qing_shield', 2)],
])


# ---------------------------------------------------------------- 抉择后果（v4.0）
# 整改前 4 个抉择的「后果」只是一段说明文字，选哪个都不改任何东西。
# 现在每个选项挂真实后果：知识点立刻发，下一场战斗的敌我修正进存档排队。
def fx(node_id, index, effects):
    opts = by_id[node_id]['params']['options']
    opts[index]['effects'] = effects


# 南京条约：只有一个选项能点（历史没给第二条路）—— 代价落在下一场战斗上
fx('nd_1842_nanjing_choice', 0, {
    'toast': '军费已空，援兵无望',
    'next_battle': {'enemy_count_mult': 1.3, 'enemy_hp_mult': 1.15, 'note': '《南京条约》之后：下一战敌军更多、更硬'},
})
fx('nd_1842_nanjing_choice', 1, {
    'toast': '条约签下，士气低落',
    'next_battle': {'player_atk_pct': -12, 'player_def_pct': -15, 'note': '《南京条约》之后：下一战我方攻防下降'},
})

# 马关条约：三个选项，代价各不相同
fx('nd_1895_maguan_choice', 0, {
    'toast': '赔款要还四十年',
    'next_battle': {'player_def_pct': -20, 'note': '巨额赔款：下一战我方防御下降'},
})
fx('nd_1895_maguan_choice', 1, {
    'toast': '日军逼近山海关',
    'next_battle': {'enemy_count_mult': 1.35, 'note': '再打下去：下一战敌军多三成半'},
})
fx('nd_1895_maguan_choice', 2, {
    'toast': '调停的结果是更多的要求',
    'next_battle': {'enemy_hp_mult': 1.25, 'player_atk_pct': -8, 'note': '列强调停：下一战敌军更耐打、我方攻击下降'},
})

# 六君子的选择
fx('nd_1898_liujunzi_choice', 0, {
    'toast': '谭嗣同留下',
    'next_battle': {'player_atk_pct': 15, 'note': '有人留下来流血：下一战我方攻击提升'},
})
fx('nd_1898_liujunzi_choice', 1, {
    'toast': '走得掉',
    'next_battle': {'enemy_count_mult': 1.25, 'note': '无人断后：下一战敌军更多'},
})
fx('nd_1898_liujunzi_choice', 2, {
    'toast': '兵没有来，刀来了',
    'next_battle': {'enemy_hp_mult': 1.3, 'note': '袁世凯倒戈：下一战敌军更耐打'},
})

# 清帝退位：这是全篇最后一场抉择，后面没有战斗了 —— 代价落在「你带走哪张知识卡」
fx('nd_1912_tuwei_choice', 0, {
    'toast': '帝制终结，隐患埋下',
    'knowledge': 'kc_1912_tuwei',
})
fx('nd_1912_tuwei_choice', 1, {
    'toast': '北伐要钱要兵',
    'knowledge': 'kc_1911_nanjing',
})
fx('nd_1912_tuwei_choice', 2, {
    'toast': '纸上的东西，日后要靠人来守',
    'knowledge': 'kc_1912_yuefa',
})

io.open(P, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
print('nodes updated:', len(d['nodes']))
for nid in ('nd_1841_humen_battle', 'nd_1856_coup_hong_vs_yang', 'nd_1856_coup_wei_vs_yang',
            'nd_1864_tianjing_fall', 'nd_1898_coup_battle', 'nd_1911_wuchang_battle'):
    p = by_id[nid]['params']
    print(' ', nid, '| template=', p.get('template', 'waves'), '| boss=', p.get('boss'))
