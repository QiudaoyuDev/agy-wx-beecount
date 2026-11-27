// miniprogram/utils/share.js
// 全站分享配置、单行短标题、紧边 Logo 绘制、权限识别与邀请错误映射唯一事实源。

const BRAND_SHARE_COVER_5X4 = "/images/share/share-brand-5x4.png";
const INVITE_SHARE_COVER_5X4 = "/images/share/share-invite-5x4.png";
const MONTHLY_SHARE_COVER_5X4 = "/images/share/share-monthly-5x4.png";
const ANNUAL_SHARE_COVER_5X4 = "/images/share/share-annual-5x4.png";
const RECORD_SHARE_COVER_5X4 = "/images/share/share-record-5x4.png";
const BRAND_SHARE_COVER_1X1 = "/images/share/share-brand-1x1.png";

const LOGO_TIGHT_SRC = "/images/logo2.png";
// logo2.png 为 256x256，不透明蜜蜂主体包围盒为 (59,51)-(196,203)，预留少量呼吸边后取 (44,38,168,178)
const LOGO_TIGHT_CROP = { sx: 44, sy: 38, sw: 168, sh: 178 };

const DEFAULT_SHARE_TITLE = "一起来记账吧，每一笔都清晰";
const DEFAULT_TIMELINE_TITLE = "一起来记账吧，点滴采蜜见账心悦";

function truncateText(value, maxChars) {
  const str = String(value == null ? "" : value).trim();
  if (!str) return "";
  const chars = Array.from(str);
  if (!maxChars || chars.length <= maxChars) return str;
  return `${chars.slice(0, maxChars).join("")}…`;
}

function drawTightLogo(ctx, logoImg, dx, dy, dw, dh) {
  if (!ctx || !logoImg || typeof ctx.drawImage !== "function") return false;
  try {
    const { sx, sy, sw, sh } = LOGO_TIGHT_CROP;
    const imgW = Number(logoImg.width) || 0;
    const imgH = Number(logoImg.height) || 0;
    if (imgW >= sx + sw && imgH >= sy + sh) {
      ctx.drawImage(logoImg, sx, sy, sw, sh, dx, dy, dw, dh);
    } else {
      ctx.drawImage(logoImg, dx, dy, dw, dh);
    }
    return true;
  } catch (_) {
    try {
      ctx.drawImage(logoImg, dx, dy, dw, dh);
      return true;
    } catch (__) {
      return false;
    }
  }
}

function formatInviteExpiry(expiresAt) {
  const ts = Number(expiresAt);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `有效期至 ${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 把后端返回的错误映射成「出了什么问题 + 下一步怎么做 + 是否允许重试」。 */
function describeInviteError(err) {
  const message = String((err && err.message) || "网络异常，请稍后重试");
  if (/过期|EXPIRED/i.test(message)) {
    return { title: "邀请码已过期", hint: "请让账本所有者重新生成一枚邀请码", canRetry: false };
  }
  if (/已使用|已被使用|已领取|INVITE_ALREADY_CLAIMED/i.test(message)) {
    return { title: "邀请码已被使用", hint: "一枚邀请码仅供一位新成员使用，请重新获取", canRetry: false };
  }
  if (/撤销|失效|INVITE_REVOKED/i.test(message)) {
    return { title: "邀请码已撤销或失效", hint: "所有者已作废该邀请，请重新获取", canRetry: false };
  }
  if (/删除|LEDGER_DELETION_IN_PROGRESS/i.test(message)) {
    return { title: "账本正在删除中", hint: "该账本暂不可加入，请联系账本创建者确认", canRetry: false };
  }
  if (/次数过多|稍后|RATE_LIMIT/i.test(message)) {
    return { title: "尝试次数过多", hint: "请稍等一分钟后再试，不要连续重复提交", canRetry: false };
  }
  if (/格式|无效|不正确|不存在|INVITE_NOT_FOUND|LEDGER_NOT_FOUND/i.test(message)) {
    return { title: "邀请码无效", hint: "请核对 8 位邀请码，或让所有者重新发送", canRetry: false };
  }
  if (/连接|超时|timeout|网络/i.test(message)) {
    return { title: "网络连接失败", hint: "请检查网络后点击「重试验证」", canRetry: true };
  }
  return { title: "验证失败", hint: "请稍后重试，或联系账本所有者重新发送邀请", canRetry: false };
}

function isShareAccessDeniedError(err) {
  const code = String((err && err.code) || "").toUpperCase();
  const msg = String((err && err.message) || "");
  if (
    code === "NO_LEDGER_ACCESS" ||
    code === "FORBIDDEN" ||
    code === "LEDGER_NOT_FOUND" ||
    code === "LEDGER_DELETED" ||
    code === "RECORD_NOT_FOUND"
  ) {
    return true;
  }
  return /无权|没有权限|不存在|已删除/.test(msg);
}

function buildAppShareConfig({ title, path, imageUrl } = {}) {
  return {
    title: title || DEFAULT_SHARE_TITLE,
    path: path || "/pages/index/index",
    imageUrl: imageUrl || BRAND_SHARE_COVER_5X4,
  };
}

function buildAppTimelineConfig({ title, query = "" } = {}) {
  return {
    title: title || DEFAULT_TIMELINE_TITLE,
    query: String(query || ""),
    imageUrl: BRAND_SHARE_COVER_1X1,
  };
}

function buildInviteShareConfig({
  token,
  ledgerName = "",
  ownerName = "",
  mode = "visitor",
  isShared = true,
  isExpired = false,
} = {}) {
  const cleanToken = String(token || "").toUpperCase().replace(/[\s-]/g, "").slice(0, 8);
  if (!cleanToken || isExpired) {
    return buildAppShareConfig();
  }
  const safeOwner = truncateText(ownerName, 4) || "好友";
  const defaultLedger = isShared === false ? "个人账本" : "共享账本";
  const safeLedger = truncateText(ledgerName, 6) || defaultLedger;
  const isMember = mode === "member" && isShared !== false;
  const title = isMember
    ? `${safeOwner}邀你一起记「${safeLedger}」`
    : `${safeOwner}分享账本「${safeLedger}」给你`;
  return {
    title,
    path: `/pages/share/invite?inviteCode=${encodeURIComponent(cleanToken)}`,
    imageUrl: INVITE_SHARE_COVER_5X4,
  };
}

function buildMonthlyReportShareConfig({ month = "", ledgerId = "" } = {}) {
  const match = String(month || "").match(/^\d{4}-(\d{2})$/);
  const monthNum = match ? Number(match[1]) : 0;
  const title = monthNum ? `来看看我的 ${monthNum} 月账单吧` : "来看看我的月度账单吧";
  const path = month && ledgerId
    ? `/pkg-report/report/share_card?month=${encodeURIComponent(month)}&ledgerId=${encodeURIComponent(ledgerId)}&fromShare=1`
    : "/pages/index/index";
  return {
    title,
    path,
    imageUrl: MONTHLY_SHARE_COVER_5X4,
  };
}

function buildAnnualReportShareConfig({ year = "", ledgerId = "" } = {}) {
  const cleanYear = String(year || "").trim();
  const title = /^\d{4}$/.test(cleanYear) ? `我的 ${cleanYear} 年度账单出炉啦` : "我的年度账单出炉啦";
  const path = cleanYear && ledgerId
    ? `/pkg-report/report/annual_report?year=${encodeURIComponent(cleanYear)}&ledgerId=${encodeURIComponent(ledgerId)}&fromShare=1`
    : "/pages/index/index";
  return {
    title,
    path,
    imageUrl: ANNUAL_SHARE_COVER_5X4,
  };
}

function buildRecordShareCardConfig({ recordId = "", ledgerId = "" } = {}) {
  const path = recordId && ledgerId
    ? `/pkg-record/record/detail?id=${encodeURIComponent(recordId)}&ledgerId=${encodeURIComponent(ledgerId)}&fromShare=1`
    : "/pages/index/index";
  return {
    title: "分享一笔账单记录给你看",
    path,
    imageUrl: RECORD_SHARE_COVER_5X4,
  };
}

function buildInviteCopyText({
  token,
  ledgerName = "",
  mode = "visitor",
  isShared = true,
} = {}) {
  const raw = String(token || "").toUpperCase().replace(/[\s-]/g, "").slice(0, 8);
  if (!raw) return "";
  const grouped = raw.length > 4 ? `${raw.slice(0, 4)} ${raw.slice(4)}` : raw;
  const defaultLedger = isShared === false ? "个人账本" : "共享账本";
  const safeLedger = truncateText(ledgerName, 12) || defaultLedger;
  const roleLabel = mode === "member" && isShared !== false ? "协作成员" : "只读访客";
  return `【蜜记账本】邀请你加入「${safeLedger}」（${roleLabel}），8位邀请码：${grouped}，打开蜜记账本→加入账本即可使用`;
}

module.exports = {
  BRAND_SHARE_COVER_5X4,
  INVITE_SHARE_COVER_5X4,
  MONTHLY_SHARE_COVER_5X4,
  ANNUAL_SHARE_COVER_5X4,
  RECORD_SHARE_COVER_5X4,
  BRAND_SHARE_COVER_1X1,
  LOGO_TIGHT_SRC,
  LOGO_TIGHT_CROP,
  DEFAULT_SHARE_TITLE,
  DEFAULT_TIMELINE_TITLE,
  truncateText,
  drawTightLogo,
  formatInviteExpiry,
  describeInviteError,
  isShareAccessDeniedError,
  buildAppShareConfig,
  buildAppTimelineConfig,
  buildInviteShareConfig,
  buildMonthlyReportShareConfig,
  buildAnnualReportShareConfig,
  buildRecordShareCardConfig,
  buildInviteCopyText,
};
