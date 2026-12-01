const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVoiceTranscript } = require('../miniprogram/utils/voice-record-parser');

const options = {
  baseDate: '2026-12-01',
  accounts: [
    { id: 'wx', name: '微信零钱', scope: 'personal' },
    { id: 'bank', name: '招商储蓄卡', scope: 'personal' },
    { id: 'ali', name: '支付宝', scope: 'personal' },
    { id: 'cash', name: '现金', scope: 'personal' },
  ],
};

// 每行独立标注金额、日期、方向及明确提到的账户。分号连接同一原文中的多笔预期。
const ordinary = `
蒸包和豆浆十一块|11
晚餐烧鸭饭39块2|39.2
便利店买袋冰块5元|5
中午点汤粉20.5|20.5
买面粉三斤19块9|19.9
公司楼下买咖啡23元|23
路上买了一支水3.5元|3.5
剪头发25块半|25.5
配钥匙五块钱|5
加油花费二百一十六元|216
洗车花了四十|40
三号线转公交4元|4
泊车两小时花了七块|7
跑步前买个护膝48元|48
社区诊所看病付69.8块|69.8
回家前买了猫罐头68块|68
寄快递花了12|12
保温杯买了36.9元|36.9
交宽带费299元|299
今天买了三本书78块|78
给房东付了3200元房租|3200
超市买鸡蛋19块5毛|19.5
买工具箱七十五块四毛三|75.43
看场电影六十二元|62
买苹果18块零五|18.05
水费交了43.25元|43.25
交物业费一千零八块|1008
手机换膜15元|15
昨天配了副眼镜430元|430,2026-11-30
前天去看展门票58元|58,2026-11-29
大前天订民宿399元|399,2026-11-28
十一月十八号买自行车496元|496,2026-11-18
2026年10月9日付了电费83元|83,2026-10-09
2026-10-19坐船90元|90,2026-10-19
上周三吃烤鱼137元|137,2026-11-25
上周日喝粥9元|9,2026-11-29
本周一买雨伞24元|24,2026-11-30
昨晚买热饮18元|18,2026-11-30
洗衣店现金付了二十五块|25,,,cash
收纳盒16块8用支付宝|16.8,,,ali
微信支付买了蛋糕37元|37,,,wx
给小店付了13元用招行储蓄卡|13,,,bank
发工资到账6600元|6600,,income
收到奖金260元|260,,income
昨天收到红包88块|88,2026-11-30,income
稿费进账355.80元|355.8,,income
民宿退款96元已经到账|96,,income
银行卡收到工资8700元|8700,,income,bank
支付宝收到稿费125元|125,,income,ali
兼职到账三百三十元|330,,income
收到快递退款二十六元|26,,income
早餐包子6元，午餐鱼粉24元|6;24
昨天下午买雨衣27元，然后买面包15元|27,2026-11-30;15,2026-11-30
早餐玉米5午饭炒饭21晚饭砂锅38|5;21;38
昨晚吃火锅116块，今天打车15块|116,2026-11-30;15
今天补了公交卡100；收到工资9000|100;9000,,income
买自行车锁和水杯一共78块|78
买了黄瓜9.5和油菜7.5|9.5;7.5
茶饮12元，微信零钱支付|12,,,wx
买牛排。花了四十五块|45
昨天洗牙260，今天买牙刷18|260,2026-11-30;18
先买暖水袋25元接着打车19.9|25;19.9
买饺子13块，微信付了13块|13,,,wx
早饭13元午饭29元合计42元|13;29
香蕉和西瓜总共38元，支付宝付的|38,,,ali
原价155优惠30实付125元|125
花了27元，不对是29元|29
快递费15元改成12元，另外鲜花36元|12;36
收到运费退款四块五，另外买纸巾22元|4.5,,income;22
付了两份早餐一共22块，现金|22,,,cash
午饭十二块五毛一分|12.51
快递柜存件花了八角二分|0.82
租球场1,500元|1500
给宠物买药花了１２０．５元|120.5
外卖16元
公交车2元|16;2
`.trim().replace('外卖16元\n公交车2元', '外卖16元\\n公交车2元').split('\n').map(line => line.split('|'));

// 需人工核对或明确提示的句子。规则直接给出错误账单也算未通过。
const highRisk = `
奶茶可能是17元还是19元|AMBIGUOUS_AMOUNT
早餐原价26元优惠3元|MISSING_AMOUNT
午饭咖啡约24块|AMBIGUOUS_AMOUNT
充电费大约四十元|AMBIGUOUS_AMOUNT
机票890元左右|AMBIGUOUS_AMOUNT
吃面16元，停车20元，合计50元|TOTAL_MISMATCH
一共64元|AMBIGUOUS_AMOUNT
买梨三斤每斤6元|UNIT_PRICE_ONLY
包子每个2元|UNIT_PRICE_ONLY
付押金-180元|INVALID_AMOUNT
咖啡19.999元|INVALID_AMOUNT
签证$99|INVALID_AMOUNT
矿泉水三瓶|MISSING_AMOUNT
剪头发，金额忘了|MISSING_AMOUNT
买花45元，买了巧克力忘了多少钱|MISSING_AMOUNT
2月31日午饭35元|INVALID_DATE
明早买花15元|INVALID_DATE
2027年1月10日付了车票60元|INVALID_DATE
到账短信说收入可能是700元|AMBIGUOUS_AMOUNT
买票25元用现金或支付宝|ACCOUNT_UNRESOLVED
买肉34元刷建行|ACCOUNT_UNRESOLVED
等退款100元到账|NOT_COMPLETED
已经取消了健身课预约89元|NOT_COMPLETED
转回我自己的银行卡380元|TRANSFER_UNSUPPORTED
从支付宝转到微信360元|TRANSFER_UNSUPPORTED
用我的微信还花呗900元|TRANSFER_UNSUPPORTED
买饭没花20元|NOT_COMPLETED
预计收入1500元|NOT_COMPLETED
收到发票120元|AMBIGUOUS_TYPE
收到手机账单88元|AMBIGUOUS_TYPE
去年买笔记本60元|INVALID_DATE
周末买猫砂29元|INVALID_DATE
`.trim().split('\n').map(line => line.split('|'));

function project(result) {
  return result.drafts.map(({ amount, date, type, accountId }) => [amount, date, type, accountId]);
}

test('语音独立验收句库，常见整句准确率至少 95%，定向高风险错误静默放行为 0', (t) => {
  const ordinaryFailures = [];
  for (const [encoded, expected] of ordinary) {
    const input = encoded.replaceAll('\\n', '\n');
    const target = expected.split(';').map((parts) => {
      const [amount, date, type, account] = parts.split(',');
      return [amount, date || options.baseDate, type || 'expense', account || ''];
    });
    const result = parseVoiceTranscript(input, options);
    const blocking = result.drafts.flatMap((row) => row.issues.filter(code => code !== 'CATEGORY_FALLBACK'));
    if (JSON.stringify(project(result)) !== JSON.stringify(target) || blocking.length || result.notices.length) {
      ordinaryFailures.push({ input, actual: project(result), blocking, target, notices: result.notices });
    }
  }
  const riskyFailures = [];
  for (const [input, expected] of highRisk) {
    const result = parseVoiceTranscript(input, options);
    const actual = [
      ...result.drafts.flatMap(row => row.issues),
      ...result.notices.map(notice => notice.code),
    ];
    const noticeOnly = expected === 'NOT_COMPLETED' || expected === 'TRANSFER_UNSUPPORTED';
    if (!actual.includes(expected) || (noticeOnly && result.drafts.length)) {
      riskyFailures.push({ input, expected, actual, rows: project(result) });
    }
  }
  const matched = ordinary.length - ordinaryFailures.length;
  t.diagnostic(`常规整句 ${matched}/${ordinary.length}，高风险拦截 ${highRisk.length - riskyFailures.length}/${highRisk.length}`);
  if (ordinaryFailures.length) t.diagnostic(JSON.stringify(ordinaryFailures));
  assert.ok(ordinary.length + highRisk.length >= 100);
  assert.deepEqual(riskyFailures, []);
  assert.ok(matched / ordinary.length >= 0.95, JSON.stringify(ordinaryFailures, null, 2));
});
