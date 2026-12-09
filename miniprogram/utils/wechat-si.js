// miniprogram/utils/wechat-si.js
// 微信同声传译插件 (WechatSI) 封装：语音识别、文本翻译、语音合成与麦克风权限检查

const WECHAT_SI_PLUGIN_ID = "WechatSI";

const RECORD_ERROR_MESSAGES = {
  "-30001": "录音接口启动失败，请重试",
  "-30002": "录音已中断，请重新说话",
  "-30003": "未采集到有效语音，请靠近麦克风重试",
  "-30004": "网络异常，未能获取语音识别结果",
  "-30005": "语音识别服务异常，请稍后重试",
  "-30006": "语音识别超时，请缩短单次说话时长",
  "-30007": "语音识别参数配置有误",
  "-30008": "网络请求失败，请检查网络连接",
  "-30009": "语音服务鉴权失败，请稍后重试",
  "-30010": "鉴权网络请求失败，请检查网络连接",
  "-30011": "正在录音识别中，请勿重复启动",
  "-30012": "当前没有正在进行的语音识别",
  "-30013": "语音识别发生未知错误，请重试",
  "-40001": "语音识别请求过于频繁，请稍后再试",
};

const TRANSLATE_ERROR_MESSAGES = {
  "-10001": "翻译语言参数不支持",
  "-10002": "待翻译文本格式不正确",
  "-10003": "待翻译文本过长（需在 1000 字节以内）",
  "-10004": "翻译服务内部错误，请稍后重试",
  "-10005": "翻译请求发送失败，请检查网络",
  "-10006": "翻译成功，但语音合成失败",
  "-10007": "翻译成功，但不支持该语言的语音合成",
  "-10008": "翻译成功，但语音合成达到频率限制",
  "-40001": "翻译接口调用过于频繁，请稍后再试",
};

const TTS_ERROR_MESSAGES = {
  "-20001": "语音合成语言格式有误",
  "-20002": "待合成文本格式不正确（需在 50 字以内）",
  "-20003": "语音合成服务内部错误，请稍后重试",
  "-20005": "语音合成网络错误，请检查网络",
  "-40001": "语音合成接口调用过于频繁，请稍后再试",
};

function getWechatSIPlugin() {
  if (typeof requirePlugin !== "function") return null;
  try {
    return requirePlugin(WECHAT_SI_PLUGIN_ID) || null;
  } catch (err) {
    console.warn("[WechatSI] requirePlugin failed:", err);
    return null;
  }
}

function getRecordRecognitionManager() {
  const plugin = getWechatSIPlugin();
  if (!plugin || typeof plugin.getRecordRecognitionManager !== "function") {
    return null;
  }
  try {
    return plugin.getRecordRecognitionManager() || null;
  } catch (err) {
    console.warn("[WechatSI] getRecordRecognitionManager failed:", err);
    return null;
  }
}

function mapRecordErrorMessage(retcode, fallbackMsg = "") {
  const key = retcode !== undefined && retcode !== null ? String(retcode) : "";
  if (key && RECORD_ERROR_MESSAGES[key]) {
    return RECORD_ERROR_MESSAGES[key];
  }
  return fallbackMsg || "语音识别失败，请重试或手动输入";
}

function ensureRecordPermission() {
  return new Promise((resolve) => {
    if (typeof wx === "undefined" || typeof wx.getSetting !== "function") {
      resolve({ granted: false, needOpenSetting: false, reason: "UNSUPPORTED" });
      return;
    }
    wx.getSetting({
      success: (res) => {
        const auth = res && res.authSetting ? res.authSetting : {};
        if (auth["scope.record"] === true) {
          resolve({ granted: true, needOpenSetting: false });
          return;
        }
        if (auth["scope.record"] === false) {
          resolve({ granted: false, needOpenSetting: true, reason: "DENIED_BEFORE" });
          return;
        }
        if (typeof wx.authorize !== "function") {
          resolve({ granted: false, needOpenSetting: false, reason: "UNSUPPORTED" });
          return;
        }
        wx.authorize({
          scope: "scope.record",
          success: () => resolve({ granted: true, needOpenSetting: false }),
          fail: () => resolve({ granted: false, needOpenSetting: true, reason: "USER_DENIED" }),
        });
      },
      fail: () => {
        resolve({ granted: false, needOpenSetting: false, reason: "GET_SETTING_FAILED" });
      },
    });
  });
}

function translateText(options = {}) {
  return new Promise((resolve, reject) => {
    const plugin = getWechatSIPlugin();
    if (!plugin || typeof plugin.translate !== "function") {
      reject(Object.assign(new Error("微信同声传译插件不可用"), { code: "PLUGIN_UNAVAILABLE" }));
      return;
    }
    const {
      lfrom = "zh_CN",
      lto = "en_US",
      content = "",
      tts = false,
    } = options;
    plugin.translate({
      lfrom,
      lto,
      content,
      tts: Boolean(tts),
      success: (res) => {
        if (res && (res.retcode === 0 || res.retcode === -10006 || res.retcode === -10007 || res.retcode === -10008)) {
          resolve(res);
          return;
        }
        const code = res && res.retcode !== undefined ? String(res.retcode) : "TRANSLATE_FAILED";
        reject(Object.assign(new Error(TRANSLATE_ERROR_MESSAGES[code] || (res && res.msg) || "文本翻译失败"), { code, raw: res }));
      },
      fail: (err) => {
        const code = err && err.retcode !== undefined ? String(err.retcode) : "TRANSLATE_NETWORK_ERROR";
        reject(Object.assign(new Error(TRANSLATE_ERROR_MESSAGES[code] || (err && err.msg) || "文本翻译请求失败"), { code, raw: err }));
      },
    });
  });
}

function textToSpeech(options = {}) {
  return new Promise((resolve, reject) => {
    const plugin = getWechatSIPlugin();
    if (!plugin || typeof plugin.textToSpeech !== "function") {
      reject(Object.assign(new Error("微信同声传译插件不可用"), { code: "PLUGIN_UNAVAILABLE" }));
      return;
    }
    const { lang = "zh_CN", content = "" } = options;
    plugin.textToSpeech({
      lang,
      content,
      success: (res) => {
        if (res && res.retcode === 0) {
          resolve(res);
          return;
        }
        const code = res && res.retcode !== undefined ? String(res.retcode) : "TTS_FAILED";
        reject(Object.assign(new Error(TTS_ERROR_MESSAGES[code] || (res && res.msg) || "语音合成失败"), { code, raw: res }));
      },
      fail: (err) => {
        const code = err && err.retcode !== undefined ? String(err.retcode) : "TTS_NETWORK_ERROR";
        reject(Object.assign(new Error(TTS_ERROR_MESSAGES[code] || (err && err.msg) || "语音合成请求失败"), { code, raw: err }));
      },
    });
  });
}

module.exports = {
  WECHAT_SI_PLUGIN_ID,
  RECORD_ERROR_MESSAGES,
  TRANSLATE_ERROR_MESSAGES,
  TTS_ERROR_MESSAGES,
  getWechatSIPlugin,
  getRecordRecognitionManager,
  mapRecordErrorMessage,
  ensureRecordPermission,
  translateText,
  textToSpeech,
};
