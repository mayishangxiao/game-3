#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v4.0 文本整改：重写全部 48 段对话。

整改前的问题（统计自 dlg_ch00.json）：
  - 173 句里旁白 63 句（36%），全是「道光十九年六月，钦差大臣林则徐到了广东虎门」这种史书句式；
  - 玩家没有名字、没有台词，全文只有 5 句带「你」—— 玩家是台隐形摄像机；
  - 每段都是「旁白报时间地点 → 人物各说一句史实 → 旁白总结」，句式高度同质。

这一版的三条规矩：
  1. **旁白只留「坐标」**（时间地点）与「史实定论」，其余一律交给人物；
  2. **玩家（「我」）在场**：关键节点至少一句，有情绪、有立场、会问问题；
  3. **信息长在动作上**：先写人做了什么、看见什么，再让史实从台词里出来。

保留项：对话 id、每句的 `action`（知识点发放 / flag / bgm / end）、
以及测试钉死的关键词（东王 / 韦昌辉 / 杨秀清死于 / 韦昌辉被擒处死 / 洋枪队 / 太平军）。

用法：python tools/retune_dialogues.py（工程根目录），幂等。
"""
import io
import json
import os

P = os.path.join('public', 'data', 'dialogues', 'dlg_ch00.json')
d = json.load(io.open(P, encoding='utf-8'))
d['npcs']['wo'] = '我'


def L(speaker, text, action=None):
    line = {'speaker': speaker, 'text': text}
    if action:
        line['action'] = action
    return line


BLOCKS = {}

# ============================== 第一幕 · 鸦片战争 ==============================
BLOCKS['dlg_ch00_act1_intro'] = [
    L('narrator', '道光十九年六月，\n虎门海滩。'),
    L('xiangmin', '钦差大臣到了？\n滩上堆成山的箱子，\n就是洋人的烟土。'),
    L('lin_zexu', '若犹泄泄视之，\n数十年后，中原\n几无可以御敌之兵。'),
    L('wo', '大人，这一箱箱的\n要搬到哪里去？'),
    L('lin_zexu', '先听吩咐，再搬箱；\n末了守炮台。', {'type': 'flag', 'value': 'pool_started'}),
]

BLOCKS['dlg_ch00_act1_pool'] = [
    L('narrator', '海水灌进池子，\n撒下石灰。'),
    L('xiangmin', '池水滚起来了！\n那黑东西在化。'),
    L('lin_zexu', '若鸦片一日未绝，\n本大臣一日不回。', {'type': 'knowledge', 'item': 'kc_1839_humen'}),
    L('wo', '二十三天，\n二百三十七万斤。\n手都搬麻了。'),
    L('guan_tianpei', '要让洋人看清楚：\n中国人不是好欺的。'),
    L('narrator', '海雾里，\n英国的兵船已经来了。', {'type': 'end'}),
]

BLOCKS['dlg_ch00_act1_pool_lin'] = [
    L('lin_zexu', '鸦片一日未绝，\n本大臣一日不回。'),
    L('shuiyong', '大人，箱子都齐了。'),
    L('wo', '滩上两万来箱，\n一箱不留？'),
    L('lin_zexu', '一箱不留，全数销尽。\n浇上海水与石灰便是。\n动手罢。'),
]

BLOCKS['dlg_ch00_act1_fort_intro'] = [
    L('guan_tianpei', '（把火把按在炮门上）\n这尊炮，跟了我十一年。'),
    L('shuiyong', '大人，库里的炮弹\n数过了——三十四发。'),
    L('guan_tianpei', '够了。\n一发，换它一条船。'),
    L('narrator', '海雾里，\n铁壳舰的轮廓压过来。'),
    L('wo', '提督，那铁壳\n我们的炮打得穿吗？'),
    L('lin_zexu', '关军门……'),
    L('guan_tianpei', '钦差不必说了。\n守住这里。', {'type': 'bgm', 'value': 'bgm_battle'}),
]

BLOCKS['dlg_ch00_act1_cannon'] = [
    L('guan_tianpei', '这门炮还能打。\n弹药库里只剩三十几发。'),
    L('shuiyong', '提督，省着用。'),
    L('wo', '我来装填。'),
    L('guan_tianpei', '瞄准船身与桅杆。\n打不穿铁壳，\n就打它的炮位。'),
]

BLOCKS['dlg_ch00_act1_nanjing'] = [
    L('narrator', '道光二十二年七月，\n英舰泊在下关江面。'),
    L('pottinger', '条款拟好了：\n割地、赔款、五口通商。'),
    L('qiying', '朝廷准了。\n签罢，便退兵。'),
    L('wo', '虎门那些弟兄，\n就换来这一纸？'),
    L('lin_zexu', '海防一日不修，\n这样的约还会有。', {'type': 'knowledge', 'item': 'kc_1842_nanjing'}),
    L('narrator', '第一个不平等条约。', {'type': 'end'}),
]

BLOCKS['dlg_ch00_act1_intro_outro'] = [
    L('shuiyong', '箱子都搬进池了，\n大人。'),
    L('wo', '滩上空了。'),
    L('lin_zexu', '销烟不是终点。\n海口还要人守。'),
    L('guan_tianpei', '我去威远炮台，\n炮位再校一遍。'),
    L('narrator', '滩上的烟散了，\n海面的船没有走。'),
]

BLOCKS['dlg_ch00_act1_pool_outro'] = [
    L('xiangmin', '潮水退了，\n一星烟土也没剩。'),
    L('lin_zexu', '奏折今日发出，\n京城该有回音了。'),
    L('guan_tianpei', '英国兵船仍在口外，\n炮台不能撤防。'),
    L('wo', '那我们还守在这儿。'),
    L('narrator', '道光二十年四月，\n鸦片战争爆发。'),
]

BLOCKS['dlg_ch00_act1_fort_outro'] = [
    L('narrator', '炮声停了。\n威远炮台的旗\n还立在硝烟里。'),
    L('shuiyong', '提督，弹药尽了。'),
    L('guan_tianpei', '吾今有死而已，\n尔等可去。'),
    L('wo', '提督，我不走。'),
    L('guan_tianpei', '走。\n把炮台上能带走的\n都带走。'),
    L('lin_zexu', '史书会记下：\n关提督力战殉国。'),
    L('narrator', '英舰溯江而上，\n直逼南京下关。'),
]

BLOCKS['dlg_ch00_act1_nanjing_outro'] = [
    L('pottinger', '条约已换文，\n五口即日开埠。'),
    L('qiying', '此事，只能如此了。'),
    L('wo', '签完字，\n我们就能回家了吗？'),
    L('lin_zexu', '虎门的潮声，\n我仍记着。'),
    L('narrator', '旧中国的第一次失败，\n记在了这里。'),
]

# ============================== 副本 ==============================
BLOCKS['dlg_dg01_intro'] = [
    L('xiangmin', '巡捕刚过去。\n走巷子别踩响竹签。'),
    L('wo', '这巷子窄得\n只能一个人过。'),
    L('lin_zexu', '用地形，别硬拼。'),
    L('narrator', '租界暗巷。'),
]

BLOCKS['dlg_dg01_outro'] = [
    L('xiangmin', '巷子清静了，\n多谢。'),
    L('wo', '东西捡好了。'),
    L('narrator', '回长廊看看。'),
]

BLOCKS['dlg_dg02_intro'] = [
    L('taiping_bing', '弩手在高台上，\n先绕开正面。'),
    L('wo', '寨门那边人更多。'),
    L('narrator', '广州城外匪寨。'),
]

BLOCKS['dlg_dg02_outro'] = [
    L('taiping_bing', '头目倒了，\n寨子散了。'),
    L('wo', '缴获都在这儿了。'),
    L('narrator', '回长廊复命。'),
]

BLOCKS['dlg_dg03_intro'] = [
    L('shuiyong', '跳板窄，\n当心被人堵住。'),
    L('wo', '货栈里堆的什么？'),
    L('shuiyong', '烟。\n还没来得及上船。'),
    L('narrator', '沪上码头。'),
]

BLOCKS['dlg_dg03_outro'] = [
    L('shuiyong', '码头安静了，\n这趟没白来。'),
    L('wo', '潮水正涨，\n该回去了。'),
    L('narrator', '收队。'),
]

# ============================== 第二幕 · 太平天国 ==============================
BLOCKS['dlg_ch00_act2_jintian_intro'] = [
    L('narrator', '咸丰元年正月，\n广西桂平金田村。'),
    L('hong_xiuquan', '今日团营起兵，\n建号太平天国。'),
    L('yang_xiuqing', '清军从浔州压来，\n先打退这一阵。'),
    L('taiping_bing', '锄头、刀矛都拿上，\n跟清军拼了！'),
    L('wo', '我也去。'),
    L('yang_xiuqing', '走左翼。\n别让他们结成阵。', {'type': 'bgm', 'value': 'bgm_battle'}),
]

BLOCKS['dlg_ch00_act2_jintian_outro'] = [
    L('taiping_bing', '清军退了！'),
    L('wo', '我们站住了。'),
    L('hong_xiuquan', '两年之后进南京，\n改名叫天京。'),
    L('yang_xiuqing', '这一仗，\n太平军站住了。'),
    L('narrator', '咸丰三年，\n太平军定都天京。', {'type': 'knowledge', 'item': 'kc_1851_jintian'}),
]

BLOCKS['dlg_ch00_act2_dongwang_intro'] = [
    L('narrator', '咸丰六年八月，天京。\n东王权倾朝野。'),
    L('yang_xiuqing', '天京的兵、粮、刑赏，\n都在东殿。'),
    L('hong_xiuquan', '天无二日。\n这江山姓洪。'),
    L('wo', '天王要动东王？\n可东殿的兵……'),
    L('yang_xiuqing', '那就看天王府的兵，\n拦不拦得住。'),
    L('taiping_bing', '东殿的人马，\n已经把宫门围了！', {'type': 'bgm', 'value': 'bgm_battle'}),
]

BLOCKS['dlg_ch00_act2_dongwang_outro'] = [
    L('taiping_bing', '东王带伤突围，\n退回东王府了。'),
    L('wo', '追吗？'),
    L('hong_xiuquan', '密诏北王韦昌辉，\n连夜带兵回京。'),
    L('taiping_bing', '天王，都是自己人啊。'),
    L('narrator', '刀已出鞘，\n收不回去了。'),
]

BLOCKS['dlg_ch00_act2_zhudong_intro'] = [
    L('narrator', '咸丰六年九月，\n北王韦昌辉入城。'),
    L('wei_changhui', '奉天王密诏，\n今夜围东王府。'),
    L('wo', '诏书上写的什么？'),
    L('wei_changhui', '写的不是你该问的。\n跟紧我。'),
    L('yang_xiuqing', '韦昌辉！\n你敢动东殿？'),
    L('wei_changhui', '动的不是我，\n是天王的诏书。'),
    L('taiping_bing', '都是自家兄弟，\n何必走到这一步。', {'type': 'bgm', 'value': 'bgm_battle'}),
]

BLOCKS['dlg_ch00_act2_zhudong_outro'] = [
    L('narrator', '杨秀清死于东王府。'),
    L('wei_changhui', '东殿余党，\n一个不留。'),
    L('wo', '街上到处是尸首。\n我们杀的是自己人。'),
    L('taiping_bing', '都是太平军啊……', {'type': 'knowledge', 'item': 'kc_1856_intrigue'}),
    L('narrator', '这一夜起，\n天京杀了两个月，\n两万余人。'),
]

BLOCKS['dlg_ch00_act2_beiwang_intro'] = [
    L('narrator', '咸丰六年十一月，\n韦昌辉的刀没收。'),
    L('hong_xiuquan', '杀戮太过，\n天京人心尽失。'),
    L('wei_changhui', '我为天王清君侧，\n如今要治我的罪？'),
    L('shi_dakai', '我回京才几个月，\n也险些死在你手里。'),
    L('wo', '宫门被北王的兵\n堵死了。'),
    L('taiping_bing', '天王府前，\n又是一场自己人的仗。', {'type': 'bgm', 'value': 'bgm_battle'}),
]

BLOCKS['dlg_ch00_act2_beiwang_outro'] = [
    L('narrator', '韦昌辉被擒处死。'),
    L('shi_dakai', '满朝皆敌，\n我只能再走。'),
    L('hong_xiuquan', '东王、北王、翼王，\n还剩几个兄弟。'),
    L('wo', '我们流的血，\n流的也是清朝的血吗？'),
    L('narrator', '天京事变，\n太平军元气大伤。'),
]

BLOCKS['dlg_ch00_act2_fall_intro'] = [
    L('narrator', '同治三年六月，\n湘军与洋枪队围城两年。'),
    L('zeng_guofan', '地道填了火药，\n城墙塌三十丈。'),
    L('li_xiucheng', '城里没粮了，\n只剩最后一口气。'),
    L('wo', '树皮都啃光了。'),
    L('taiping_bing', '忠王，城破了！', {'type': 'bgm', 'value': 'bgm_battle'}),
]

BLOCKS['dlg_ch00_act2_fall_outro'] = [
    L('narrator', '天京陷落，\n太平天国十四年而终。'),
    L('li_xiucheng', '我把幼主送出去了，\n剩下的我来担。'),
    L('wo', '忠王，\n我们还能去哪儿？'),
    L('zeng_guofan', '十四年，江南白骨。\n这笔账记在谁头上？', {'type': 'knowledge', 'item': 'kc_1864_tianjing_fall'}),
    L('narrator', '农民能揭竿，\n却建不起新朝廷。'),
]

# ============================== 第三幕 · 洋务运动 ==============================
BLOCKS['dlg_ch00_act3_intro'] = [
    L('narrator', '咸丰十一年，\n总理各国事务衙门开张。'),
    L('yixin', '洋人的船炮，\n我们造不出来，\n就只能挨打。'),
    L('woren', '以夷变夏，\n此风一开，\n人心就散了。'),
    L('li_hongzhang', '师夷长技以制夷。\n先学造船，再谈别的。'),
    L('wo', '大人，洋人的炮\n真那么厉害？'),
]

BLOCKS['dlg_ch00_act3_intro_outro'] = [
    L('li_hongzhang', '江南制造总局，\n机器已经装船。'),
    L('wo', '那铁家伙\n能造出炮来？'),
    L('narrator', '同治四年，\n中国第一批近代兵工厂\n在上海开工。'),
]

BLOCKS['dlg_ch00_act3_jiangnan'] = [
    L('narrator', '江南制造总局，\n机器昼夜不停。'),
    L('li_hongzhang', '枪、炮、弹药，\n一样一样来。\n先能自造，再谈自强。'),
    L('gongjiang', '洋匠说，\n照着图样做，\n不许改分毫。'),
    L('wo', '改一改会怎样？'),
    L('gongjiang', '他说，\n改了就没人敢用。'),
]

BLOCKS['dlg_ch00_act3_jiangnan_outro'] = [
    L('gongjiang', '头一批枪出来了。\n可钢材、机器，\n还是买的。'),
    L('wo', '我们造得出枪，\n造不出钢。'),
    L('li_hongzhang', '买得到钢，\n买不到强。'),
    L('narrator', '洋务三十年，\n造出了船炮，\n没造出制度。'),
]

BLOCKS['dlg_ch00_act3_jiawu_intro'] = [
    L('narrator', '光绪二十年八月十八，\n黄海大东沟。'),
    L('jp_captain', '吉野比致远快五节，\n炮多一倍，装甲还厚。\n这一仗不用打就赢了。'),
    L('deng_shichang', '炮打不穿它，\n就用舰艏撞。\n致远轮不到后退。'),
    L('wo', '邓管带，\n锅炉已经超压了！'),
    L('deng_shichang', '够了。\n全速。'),
    L('li_hongzhang', '守住队形。\n舰在，国门才在。'),
]

BLOCKS['dlg_ch00_act3_jiawu_outro'] = [
    L('wo', '管带，舰艏卷成一团铁，\n舵失灵了！'),
    L('deng_shichang', '弟兄们，跳海。\n把救生圈\n留给伤员。'),
    L('wo', '我不跳。'),
    L('deng_shichang', '这是命令。'),
    L('narrator', '致远沉没，\n全舰二百余人无一生还。\n次年北洋全军覆没。'),
    L('wo', '三十年洋务，\n打不过一个岛国。'),
]

BLOCKS['dlg_ch00_act3_maguan'] = [
    L('narrator', '光绪二十一年三月，\n日本马关春帆楼。'),
    L('li_hongzhang', '赔两亿两白银，\n割台湾、澎湖、辽东。'),
    L('wo', '李中堂，\n这字不能签。'),
    L('li_hongzhang', '我知道。'),
    L('narrator', '笔放在纸上，\n屋里只有风声。'),
]

BLOCKS['dlg_ch00_act3_maguan_outro'] = [
    L('li_hongzhang', '签了是卖国。\n不签，京城就没了。'),
    L('wo', '那台湾呢？'),
    L('narrator', '《马关条约》签下。\n洋务运动的答案，\n是一纸更重的条约。'),
]

# ============================== 第四幕 · 戊戌变法 ==============================
BLOCKS['dlg_ch00_act4_intro'] = [
    L('narrator', '光绪二十一年，\n《马关条约》的消息\n传到北京。'),
    L('kang_youwei', '十八省举人，\n都到了都察院门前。'),
    L('liang_qichao', '上书请愿：\n拒和、迁都、变法。'),
    L('wo', '举人也上街了？\n那我们呢？'),
]

BLOCKS['dlg_ch00_act4_intro_outro'] = [
    L('liang_qichao', '递上去的折子，\n没有回音。'),
    L('kang_youwei', '那就再递。\n递到有人听为止。'),
    L('wo', '街上都在传，\n说朝廷要变了。'),
    L('narrator', '公车上书，\n是维新变法的起点。'),
]

BLOCKS['dlg_ch00_act4_bianfa'] = [
    L('narrator', '光绪二十四年四月，\n百日维新开始。'),
    L('guangxu', '朕要变法。\n先从科举、学堂改起。'),
    L('kang_youwei', '请开制度局，\n定宪法，裁冗官。'),
    L('cixi', '祖宗的家法，\n说改就改？'),
    L('wo', '诏书一天一道，\n旧衙门全慌了。'),
]

BLOCKS['dlg_ch00_act4_bianfa_outro'] = [
    L('guangxu', '一百零三天。\n朕只改了一百零三天。'),
    L('cixi', '皇帝病了。\n政事由我垂帘。'),
    L('wo', '宫里传出消息，\n说是太后回銮。'),
    L('narrator', '九月二十一日，\n政变发生。'),
]

BLOCKS['dlg_ch00_act4_coup_intro'] = [
    L('narrator', '城门已闭。\n兵马正往南海会馆来。'),
    L('liang_qichao', '先生先走，\n我断后。'),
    L('tan_sitong', '你们走。\n总要有人留下来流血。'),
    L('wo', '先生，\n后门还能走。'),
    L('tan_sitong', '你带他们走。'),
]

BLOCKS['dlg_ch00_act4_coup_outro'] = [
    L('tan_sitong', '各国变法，\n无不从流血而成。'),
    L('wo', '先生……'),
    L('narrator', '康、梁出京。\n谭嗣同留下。'),
]

BLOCKS['dlg_ch00_act4_liujunzi'] = [
    L('narrator', '光绪二十四年八月十三，\n刑部狱。'),
    L('cixi', '写下悔过书，\n可免一死。'),
    L('tan_sitong', '有心杀贼，\n无力回天。'),
    L('wo', '先生，\n写一个字就能活。'),
    L('tan_sitong', '那两个字，\n写不出来。'),
]

BLOCKS['dlg_ch00_act4_liujunzi_outro'] = [
    L('tan_sitong', '死得其所，\n快哉快哉。'),
    L('wo', '我记住了。'),
    L('narrator', '戊戌六君子死于菜市口。\n变法只活了一百零三天。'),
]

# ============================== 第五幕 · 辛亥革命 ==============================
BLOCKS['dlg_ch00_act5_intro'] = [
    L('narrator', '宣统三年八月十九夜，\n武昌城。'),
    L('xinhai_bing', '工程营的枪，\n已经上了膛。'),
    L('li_yuanhong', '你们这是造反。'),
    L('xinhai_bing', '不反，\n明天就轮到我们死。'),
    L('wo', '楚望台的炮，\n是我们的人。'),
]

BLOCKS['dlg_ch00_act5_intro_outro'] = [
    L('xinhai_bing', '总督衙门拿下了。\n城里都挂了白旗。'),
    L('wo', '一夜之间。'),
    L('li_yuanhong', '既然走到这一步，\n我来当这个都督。'),
    L('narrator', '十三省响应。'),
]

BLOCKS['dlg_ch00_act5_nanjing'] = [
    L('narrator', '民国元年元旦，\n南京。'),
    L('sun_zhongshan', '中华民国，\n今天成立。'),
    L('wo', '我们……\n不再有皇上了？'),
]

BLOCKS['dlg_ch00_act5_nanjing_outro'] = [
    L('sun_zhongshan', '临时约法：\n主权属于国民全体。'),
    L('wo', '纸上的东西，\n有人守吗？'),
    L('narrator', '两千年的帝制，\n第一次被写在纸上否定。'),
]

BLOCKS['dlg_ch00_act5_tuwei'] = [
    L('narrator', '民国元年二月，\n南北对峙。'),
    L('yuan_shikai', '清帝退位，\n民国给皇室优待。'),
    L('longyu', '诏书我来颁。\n只求别再死人。'),
    L('sun_zhongshan', '只要帝制终结，\n总统之位可让。'),
    L('wo', '让给他？\n那我们流的血呢？'),
]

BLOCKS['dlg_ch00_final'] = [
    L('narrator', '宣统三年十二月二十五，\n清帝退位诏书颁下。'),
    L('longyu', '朕……准。\n诏书已下。'),
    L('wo', '完了？'),
    L('narrator', '两千一百三十二年的帝制，\n到此终结。'),
    L('sun_zhongshan', '民国纪元，\n自此始。'),
]

# ---- 写回：保留没重写的块，重写块替换 lines / participants ----
by_id = {b['id']: b for b in d['dialogues']}
missing = [bid for bid in BLOCKS if bid not in by_id]
if missing:
    raise SystemExit('数据里没有这些对话：%s' % missing)

for bid, lines in BLOCKS.items():
    b = by_id[bid]
    b['lines'] = lines
    b['speaker'] = lines[0]['speaker']
    # 在场人物 = 这一段实际说话的人（顺序按首次出场）
    seen = []
    for l in lines:
        if l['speaker'] not in seen:
            seen.append(l['speaker'])
    b['participants'] = seen

# ---- 节点 / 副本的 participants 必须等于「开场 ∪ 收尾」的实际说话人 ----
def cast_of(ref):
    b = by_id.get(ref)
    return b['participants'] if b else []


def union(*lists):
    out = []
    for lst in lists:
        for x in lst:
            if x not in out:
                out.append(x)
    return out


np = os.path.join('public', 'data', 'nodes', 'nodes_ch00.json')
nodes = json.load(io.open(np, encoding='utf-8'))
for n in nodes['nodes']:
    if not n.get('dialogue_ref') and not n.get('outro_dialogue_ref'):
        continue
    n['participants'] = union(cast_of(n.get('dialogue_ref')), cast_of(n.get('outro_dialogue_ref')))
io.open(np, 'w', encoding='utf-8', newline='\n').write(json.dumps(nodes, ensure_ascii=False, indent=1) + '\n')

dp = os.path.join('public', 'data', 'dungeons', 'dungeons.json')
dgs = json.load(io.open(dp, encoding='utf-8'))
for g in dgs['dungeons']:
    if not g.get('intro_dialogue_ref') and not g.get('outro_dialogue_ref'):
        continue
    g['participants'] = union(cast_of(g.get('intro_dialogue_ref')), cast_of(g.get('outro_dialogue_ref')))
io.open(dp, 'w', encoding='utf-8', newline='\n').write(json.dumps(dgs, ensure_ascii=False, indent=1) + '\n')

io.open(P, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')

# ---- 自检：旁白占比 ----
total = sum(len(b['lines']) for b in d['dialogues'])
narr = sum(1 for b in d['dialogues'] for l in b['lines'] if l['speaker'] == 'narrator')
mine = sum(1 for b in d['dialogues'] for l in b['lines'] if l['speaker'] == 'wo')
print('dialogues rewritten: %d / %d' % (len(BLOCKS), len(d['dialogues'])))
print('台词 %d 句 | 旁白 %d（%.0f%%）| 玩家 %d 句' % (total, narr, 100.0 * narr / total, mine))
