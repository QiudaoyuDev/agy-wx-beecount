const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("miniprogram/app.json 注册微信同声传译插件 WechatSI", () => {
  const appJson = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../miniprogram/app.json"), "utf8")
  );
  assert.ok(appJson.plugins && appJson.plugins.WechatSI);
  assert.deepEqual(appJson.plugins.WechatSI, {
    version: "0.3.10",
    provider: "wx069ba97219f66d99",
  });
});

test("wechat-si: 错误码映射、权限检查、翻译与语音合成封装", async () => {
  const modPath = require.resolve("../miniprogram/utils/wechat-si");
  const prevWx = global.wx;
  const prevRequirePlugin = global.requirePlugin;

  try {
    const fakeManager = { start() {}, stop() {} };
    global.requirePlugin = (id) => {
      assert.equal(id, "WechatSI");
      return {
        getRecordRecognitionManager: () => fakeManager,
        translate: ({ lfrom, lto, content, success }) => {
          success({ retcode: 0, origin: content, result: `${lfrom}->${lto}:ok` });
        },
        textToSpeech: ({ lang, content, success }) => {
          success({ retcode: 0, origin: content, filename: `https://example.com/${lang}.mp3` });
        },
      };
    };

    delete require.cache[modPath];
    const si = require(modPath);

    assert.equal(si.getRecordRecognitionManager(), fakeManager);
    assert.match(si.mapRecordErrorMessage(-30003), /未采集到有效语音/);
    assert.match(si.mapRecordErrorMessage(-40001), /过于频繁/);
    assert.equal(si.mapRecordErrorMessage(999, "自定义错误"), "自定义错误");

    // 1) 已授权
    global.wx = {
      getSetting: ({ success }) => success({ authSetting: { "scope.record": true } }),
    };
    assert.deepEqual(await si.ensureRecordPermission(), { granted: true, needOpenSetting: false });

    // 2) 首次授权成功
    global.wx = {
      getSetting: ({ success }) => success({ authSetting: {} }),
      authorize: ({ scope, success }) => {
        assert.equal(scope, "scope.record");
        success();
      },
    };
    assert.deepEqual(await si.ensureRecordPermission(), { granted: true, needOpenSetting: false });

    // 3) 曾拒绝授权
    global.wx = {
      getSetting: ({ success }) => success({ authSetting: { "scope.record": false } }),
    };
    assert.deepEqual(await si.ensureRecordPermission(), {
      granted: false,
      needOpenSetting: true,
      reason: "DENIED_BEFORE",
    });

    // 4) translate & textToSpeech
    const tr = await si.translateText({ lfrom: "en_US", lto: "zh_CN", content: "hello" });
    assert.equal(tr.result, "en_US->zh_CN:ok");

    const tts = await si.textToSpeech({ lang: "zh_CN", content: "记一笔" });
    assert.equal(tts.filename, "https://example.com/zh_CN.mp3");
  } finally {
    global.wx = prevWx;
    global.requirePlugin = prevRequirePlugin;
    delete require.cache[modPath];
  }
});

test("voice.js: 接入 WechatSI 语音识别完整链路、错误复位、权限弹窗与卸载停止", async () => {
  const prevApp = global.getApp;
  const prevPage = global.Page;
  const prevWx = global.wx;
  const prevRequirePlugin = global.requirePlugin;
  const voicePath = require.resolve("../miniprogram/pkg-record/record/voice");
  const siPath = require.resolve("../miniprogram/utils/wechat-si");
  const cloud = require("../miniprogram/utils/cloud");
  const originalCallCloud = cloud.callCloud;

  try {
    const toasts = [];
    let openSettingCalled = 0;
    let startOptions = null;
    let stopCalled = 0;
    let authState = true;

    const manager = {
      start(opts) {
        startOptions = opts;
        if (typeof this.onStart === "function") this.onStart({ msg: "Ok" });
      },
      stop() {
        stopCalled += 1;
      },
    };

    global.requirePlugin = (id) => {
      assert.equal(id, "WechatSI");
      return { getRecordRecognitionManager: () => manager };
    };

    const storage = new Map();
    global.wx = {
      showToast: (opts) => toasts.push(opts),
      getStorageSync: (k) => storage.get(k),
      setStorageSync: (k, v) => storage.set(k, v),
      removeStorageSync: (k) => storage.delete(k),
      getSetting: ({ success }) => success({ authSetting: { "scope.record": authState } }),
      openSetting: () => {
        openSettingCalled += 1;
      },
    };

    cloud.callCloud = async (route) => {
      if (route === "category/list") {
        return { categories: [{ type: "expense", _id: "cat-food", name: "餐饮" }] };
      }
      if (route === "asset/accounts/get") {
        return { accounts: [{ id: "wx", name: "微信", scope: "personal" }] };
      }
      return {};
    };

    const app = { globalData: { openid: "u1", currentLedger: { _id: "l1", role: "owner" } } };
    let pageDef;
    global.getApp = () => app;
    global.Page = (def) => { pageDef = def; };

    delete require.cache[siPath];
    delete require.cache[voicePath];
    require(voicePath);

    const page = {
      ...pageDef,
      data: structuredClone(pageDef.data),
      _contextRequestSeq: 0,
      setData(fields) {
        Object.assign(this.data, fields);
      },
    };

    await page.syncLedgerContext();

    // 1) 开始录音并识别成功 -> 自动解析进 confirm
    await page.onTapBottomInputAction();
    assert.deepEqual(startOptions, { duration: 60000, lang: "zh_CN" });
    assert.equal(page.data.isRecording, true);

    page.onTapVoiceButton();
    assert.equal(stopCalled, 1);
    assert.equal(page.data.isRecognizing, true);

    manager.onStop({ tempFilePath: "wxfile://tmp.mp3", duration: 2100, fileSize: 4096, result: "午饭牛肉面28块5，微信支付" });
    assert.equal(page.data.isRecording, false);
    assert.equal(page.data.isRecognizing, false);
    assert.equal(page.data.stage, "confirm");
    assert.equal(page.data.records.length, 1);
    assert.equal(page.data.records[0].amount, "28.5");

    // 2) 空识别结果与识别出错均使用内部 bee-toast (toastState)
    page.recordAnother();
    await page.onTapBottomInputAction();
    assert.equal(page.data.isRecording, true);
    manager.onStop({ tempFilePath: "wxfile://empty.mp3", duration: 500, fileSize: 512, result: "" });
    assert.equal(page.data.isRecording, false);
    assert.equal(page.data.toastState.show, true);
    assert.equal(page.data.toastState.variant, "info");
    assert.match(page.data.toastState.text, /未识别到语音内容/);

    await page.onTapBottomInputAction();
    assert.equal(page.data.isRecording, true);
    manager.onError({ retcode: -30004, msg: "network error" });
    assert.equal(page.data.isRecording, false);
    assert.equal(page.data.toastState.show, true);
    assert.equal(page.data.toastState.variant, "error");
    assert.match(page.data.toastState.text, /网络异常/);

    // 3) 权限被拒弹出 bee-confirm 引导去设置
    authState = false;
    await page.onTapBottomInputAction();
    assert.equal(page.data.showMicPermissionModal, true);
    page.onConfirmMicPermission();
    assert.equal(page.data.showMicPermissionModal, false);
    assert.equal(openSettingCalled, 1);

    // 4) 点击“试试这样说”示例仅填充输入框，不直接跳转确认态
    page.recordAnother();
    page.onTapExample({ currentTarget: { dataset: { text: "中午吃牛肉面28块5，微信支付" } } });
    assert.equal(page.data.transcript, "中午吃牛肉面28块5，微信支付");
    assert.equal(page.data.stage, "input");

    // 5) 页面卸载时停止正在进行的录音
    page.clearTranscript();
    authState = true;
    await page.onTapBottomInputAction();
    assert.equal(page.data.isRecording, true);
    page.onUnload();
    assert.equal(stopCalled, 2);
  } finally {
    cloud.callCloud = originalCallCloud;
    global.getApp = prevApp;
    global.Page = prevPage;
    global.wx = prevWx;
    global.requirePlugin = prevRequirePlugin;
    delete require.cache[voicePath];
    delete require.cache[siPath];
  }
});

test("gemini-client: parseVoiceWithGemini 记录正则命中与真实 AI 请求分流日志", async () => {
  const { parseVoiceWithGemini, LOCAL_VOICE_REGEX_MODEL } = require("../cloudfunctions/yueji/shared/gemini-client");
  const prevInfo = console.info;
  const logs = [];
  console.info = (...args) => logs.push(args);

  try {
    // 1) 简单单笔（含口语小数与逗号分隔账户）命中本地正则快路径
    const regexRes = await parseVoiceWithGemini({
      transcript: "中午吃牛肉面28块5，微信支付",
      expenseCategories: ["餐饮", "其他"],
      incomeCategories: ["工资", "其它"],
      accounts: ["微信", "银行卡"],
      today: "2026-12-09",
    });
    assert.equal(regexRes.model, LOCAL_VOICE_REGEX_MODEL);
    assert.equal(regexRes.parsed.records[0].amount, 28.5);
    assert.equal(regexRes.parsed.records[0].categoryName, "餐饮");
    assert.equal(regexRes.parsed.records[0].accountName, "微信");
    assert.equal(regexRes.parsed.records[0].note, "中午吃牛肉面");
    assert.equal(logs[0][0], "[VoiceParse][gemini-client]");
    assert.equal(logs[0][1].matchedBy, "local_regex");

    const incomeRegexRes = await parseVoiceWithGemini({
      transcript: "今天发工资8500元，银行卡",
      expenseCategories: ["餐饮", "其他"],
      incomeCategories: ["工资", "其它"],
      accounts: ["微信", "银行卡"],
      today: "2026-12-09",
    });
    assert.equal(incomeRegexRes.model, LOCAL_VOICE_REGEX_MODEL);
    assert.equal(incomeRegexRes.parsed.records[0].type, "income");
    assert.equal(incomeRegexRes.parsed.records[0].amount, 8500);
    assert.equal(incomeRegexRes.parsed.records[0].categoryName, "工资");
    assert.equal(incomeRegexRes.parsed.records[0].accountName, "银行卡");

    // 2) 复杂多笔绕过正则，真正发起 Gemini 请求
    logs.length = 0;
    const fakeClient = {
      interactions: {
        create: async () => ({
          output_text: JSON.stringify({
            records: [
              {
                type: "expense",
                amount: 20,
                categoryName: "餐饮",
                accountName: "微信",
                date: "2026-12-09",
                note: "咖啡",
                sourceText: "咖啡20",
                issues: [],
              },
            ],
            notices: [],
          }),
        }),
      },
    };
    const aiRes = await parseVoiceWithGemini({
      transcript: "早饭豆浆8块，午饭外卖32块5，昨天打车26",
      expenseCategories: ["餐饮", "交通", "其他"],
      incomeCategories: ["工资", "其它"],
      accounts: ["微信"],
      today: "2026-12-09",
      client: fakeClient,
      fallbackModel: "",
    });
    assert.notEqual(aiRes.model, LOCAL_VOICE_REGEX_MODEL);
    assert.equal(logs[0][1].matchedBy, "gemini_request");
    assert.equal(logs[1][1].matchedBy, "gemini_response");
  } finally {
    console.info = prevInfo;
  }
});
