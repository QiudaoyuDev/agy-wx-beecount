const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVoiceTranscript } = require('../miniprogram/utils/voice-record-parser');

const baseDate = '2026-12-01';
const run = (input, options) => parseVoiceTranscript(input, { baseDate, ...options });
const amounts = (input) => run(input).drafts.map((row) => row.amount);
const codes = (input) => run(input).drafts.flatMap((row) => row.issues);

test('合计、原价、优惠和更正不产生额外账单', () => {
  assert.deepEqual(amounts('早餐12元，午餐25元，一共37元'), ['12', '25']);
  assert.deepEqual(amounts('午饭原价50元，优惠10元，实付40元'), ['40']);
  assert.deepEqual(amounts('午饭25元不对是28元'), ['28']);
  assert.deepEqual(amounts('买苹果和香蕉一共30元'), ['30']);
  assert.ok(codes('早餐12元，午餐25元，一共38元').includes('TOTAL_MISMATCH'));
  assert.ok(codes('午饭原价50元优惠10元').includes('MISSING_AMOUNT'));
  assert.deepEqual(amounts('午饭25元，不对是28元，然后打车30元'), ['28', '30']);
});

test('待到账、取消和划转只提示，垫付等报销是支出', () => {
  const cases = [
    ['退款还没到账100元', 'NOT_COMPLETED'],
    ['取消了午饭订单28元', 'NOT_COMPLETED'],
    ['给自己从微信转到银行卡500元', 'TRANSFER_UNSUPPORTED'],
    ['用零钱还信用卡1000元', 'TRANSFER_UNSUPPORTED'],
  ];
  for (const [input, code] of cases) {
    const result = run(input);
    assert.deepEqual(result.drafts, [], input);
    assert.equal(result.notices[0].code, code, input);
  }
  assert.deepEqual(amounts('午饭没花钱，打车20元'), ['20']);
  assert.equal(run('打车先垫付了100元等报销').drafts[0].type, 'expense');
  assert.equal(run('退款100元已到账').drafts[0].type, 'income');
  assert.ok(codes('收到发票100元').includes('AMBIGUOUS_TYPE'));
});

test('完整日期、上周五和未确定日期的作用范围', () => {
  assert.equal(run('2025年11月30日打车26元').drafts[0].date, '2025-11-30');
  assert.equal(run('上周五午饭28元').drafts[0].date, '2026-11-27');
  assert.deepEqual(run('昨天早餐12，午饭18；今天奶茶12').drafts.map(r => r.date), ['2026-11-30','2026-11-30','2026-12-01']);
  const invalid = run('2月30日打车26元，午饭18元，昨天奶茶12元').drafts;
  assert.deepEqual(invalid.map(r => r.date), ['', '', '2026-11-30']);
  assert.ok(invalid.slice(0, 2).every(r => r.issues.includes('INVALID_DATE')));
  assert.ok(codes('明天午饭28元').includes('INVALID_DATE'));
});

test('金额按完整货币、数量、精度识别，保留独立缺失项', () => {
  assert.deepEqual(amounts('咖啡1,200元'), ['1200']);
  assert.deepEqual(amounts('停车五毛五分'), ['0.55']);
  assert.deepEqual(amounts('运费5毛'), ['0.5']);
  assert.deepEqual(amounts('停车.5元'), ['0.5']);
  for (const [input, code] of [
    ['咖啡$12', 'INVALID_AMOUNT'],
    ['咖啡12美元', 'INVALID_AMOUNT'],
    ['午饭12.345元', 'INVALID_AMOUNT'],
    ['买面包－3元', 'INVALID_AMOUNT'],
    ['出差补贴1e3元', 'INVALID_AMOUNT'],
    ['花了一亿两百块', 'INVALID_AMOUNT'],
    ['买苹果三斤每斤8元', 'UNIT_PRICE_ONLY'],
    ['午饭大约30元', 'AMBIGUOUS_AMOUNT'],
  ]) assert.ok(codes(input).includes(code), input);
  assert.deepEqual(amounts('早餐8元，买了牛奶忘了金额'), ['8', '']);
  assert.equal(run('打车两百五块').drafts[0].sourceText, '打车两百五块');
  assert.equal(run('一'.repeat(401)).notices[0].code, 'TRANSCRIPT_LIMIT');
});

test('只选择当前账本中唯一匹配的真实账户', () => {
  const options = { accounts: [
    { id: 'cc', name: '信用卡', scope: 'personal' },
    { id: 'cmb', name: '招商储蓄卡', scope: 'personal' },
  ] };
  assert.equal(run('咖啡20元用招行付的', options).drafts[0].accountId, 'cmb');
  assert.equal(run('支付宝买咖啡20元').drafts[0].accountId, '');
  assert.ok(codes('支付宝买咖啡20元').includes('ACCOUNT_UNRESOLVED'));
  const two = { accounts: [
    { id: 'mine', name: '微信支付', scope: 'personal' },
    { id: 'shared', name: '微信支付', scope: 'ledger' },
  ] };
  const draft = run('午饭20元微信支付', two).drafts[0];
  assert.equal(draft.accountId, '');
  assert.ok(draft.issues.includes('ACCOUNT_UNRESOLVED'));
});

test('审查基线 12 条常规语句保持识别结果，18 条边界语句正确或进入复核', () => {
  const ordinary = [
    ['中午吃牛肉面28块5，微信支付', [28.5]],
    ['今天发工资8500元，银行卡', [8500]],
    ['昨天打车26，午饭18；今天奶茶12', [26, 18, 12]],
    ['午饭25奶茶18打车12', [25, 18, 12]],
    ['买了2瓶牛奶33.9元', [33.9]],
    ['晚上吃关东煮。吃了29', [29]],
    ['打车两百五块', [250]],
    ['买了三瓶牛奶', [null]],
    ['11月30日打车26元', [26]],
    ['买苹果和香蕉一共30元', [30]],
    ['早饭豆浆8块，午饭外卖32块5，昨天打车26', [8, 32.5, 26]],
    ['收到红包520，然后交房租3000', [520, 3000]],
  ];
  const corrected = [
    ['早餐12元，午餐25元，一共37元', [12, 25]],
    ['午饭原价50元，优惠10元，实付40元', [40]],
    ['午饭25元不对是28元', [28]],
    ['午饭没花钱，打车20元', [20]],
    ['取消了午饭订单28元', []],
    ['给自己从微信转到银行卡500元', []],
    ['退款还没到账100元', []],
    ['打车先垫付了100元等报销', [100]],
    ['上周五午饭28元', [28]],
    ['2025年11月30日打车26元', [26]],
    ['咖啡1,200元', [1200]],
    ['停车五毛五分', [0.55]],
    ['运费5毛', [0.5]],
    ['早餐8元，买了牛奶忘了金额', [8, null]],
  ];
  for (const [input, expected] of [...ordinary, ...corrected]) {
    const actual = amounts(input).map(amount => amount ? Number(amount) : null);
    assert.deepEqual(actual, expected, input);
  }
  for (const [input, expected] of [
    ['2月30日打车26元', 'INVALID_DATE'],
    ['咖啡$12', 'INVALID_AMOUNT'],
    ['午饭12.345元', 'INVALID_AMOUNT'],
    ['买苹果三斤每斤8元', 'UNIT_PRICE_ONLY'],
  ]) assert.ok(codes(input).includes(expected), input);
});
