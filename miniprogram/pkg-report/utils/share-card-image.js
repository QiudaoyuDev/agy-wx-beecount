// miniprogram/pkg-report/utils/share-card-image.js
// 小程序分享卡片图（5:4）：展示账期与账单概览，金额受全局金额隐私开关控制。
// 只负责 Canvas 绘制，导出临时文件由页面负责，便于在纯 Node 测试里校验文案与对齐。

const SHARE_W = 500;
const SHARE_H = 400;
// 项目已有品牌封面：不含任何账单数据，作为「不含账单」与导出失败时的统一回退。
const SHARE_FALLBACK_COVER = '/images/launcher_legacy.png';

const PAPER = '#FFFCF2';
const INK = '#292D31';
const MUTED = '#8C8D88';

function tint(hex, alpha) {
  const raw = String(hex || '').trim().replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(248, 201, 28, ${alpha})`;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function roundRect(ctx, x, y, width, height, radius, fill, stroke) {
  if (!ctx || typeof ctx.beginPath !== 'function') return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.arcTo(x + width, y, x + width, y + radius, radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
  ctx.lineTo(x + radius, y + height);
  ctx.arcTo(x, y + height, x, y + height - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  ctx.restore();
}

/**
 * 统一栅格：左右内边距 40，内容区 40..460，双列等宽，三列等宽。
 * 所有标签左对齐、所有金额/百分比右对齐到列右边界，避免文字贴边或错位。
 */
function drawShareCard(ctx, spec = {}) {
  const {
    period = '',
    ledgerName = '日常账本',
    kind = 'month',
    expenseFormatted = '0.00',
    incomeFormatted = '0.00',
    recordDays = 0,
    recordCount = 0,
    categories = [],
    hidden = false,
    primaryColor = '#F8C91C',
  } = spec;

  const L = 40;
  const R = 460;
  const W = R - L;
  const PAD = 18;
  const font = (weight, size) => `${weight} ${size}px -apple-system, sans-serif`;
  const amount = (value) => (hidden ? '••••' : `¥${value}`);

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  ctx.fillStyle = tint(primaryColor, 0.92);
  ctx.fillRect(0, 0, SHARE_W, 10);

  // 品牌行：logo 占位 + 名称左对齐，账本名右对齐
  roundRect(ctx, L, 26, 34, 34, 10, tint(primaryColor, 0.16), null);
  ctx.textAlign = 'left';
  ctx.font = font('bold', 21);
  ctx.fillStyle = INK;
  ctx.fillText('蜜记', L + 44, 50);
  ctx.font = font('bold', 11);
  ctx.fillStyle = MUTED;
  ctx.fillText(kind === 'year' ? 'ANNUAL REPORT' : 'MONTH IN REVIEW', L + 100, 48);
  ctx.textAlign = 'right';
  ctx.font = font('normal', 16);
  ctx.fillStyle = MUTED;
  ctx.fillText(String(ledgerName || '日常账本').slice(0, 12), R, 49);
  ctx.textAlign = 'left';

  ctx.strokeStyle = tint(primaryColor, 0.24);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(L, 72);
  ctx.lineTo(R, 72);
  ctx.stroke();

  // 账期标题与说明
  ctx.font = font('bold', 36);
  ctx.fillStyle = INK;
  ctx.fillText(String(period || '账单报告'), L, 120, W);
  ctx.font = font('normal', 18);
  ctx.fillStyle = MUTED;
  ctx.fillText(kind === 'year' ? '年度财务账单 · 账单概览' : '月度财务账单 · 账单概览', L, 148, W);

  // 双列金额卡片：两列等宽，标签与数值都从各自列左内边距起，右边统一留出 PAD
  const colW = (W - 14) / 2;
  [
    { x: L, label: '总支出', value: amount(expenseFormatted), color: INK },
    { x: L + colW + 14, label: '总收入', value: amount(incomeFormatted), color: INK },
  ].forEach((col) => {
    roundRect(ctx, col.x, 166, colW, 84, 16, tint(primaryColor, 0.07), tint(primaryColor, 0.16));
    ctx.font = font('normal', 17);
    ctx.fillStyle = MUTED;
    ctx.fillText(col.label, col.x + PAD, 196);
    ctx.font = font('bold', 27);
    ctx.fillStyle = col.color;
    ctx.fillText(col.value, col.x + PAD, 232, colW - PAD * 2);
  });

  // 三列事实：列起点等分，标签在上、数值在下，全部左对齐
  const factW = W / 3;
  [
    { label: '记账天数', value: `${recordDays} 天` },
    { label: '累计笔数', value: `${recordCount} 笔` },
    { label: '支出分类', value: `${categories.length} 类` },
  ].forEach((fact, i) => {
    const x = L + i * factW;
    ctx.font = font('normal', 15);
    ctx.fillStyle = MUTED;
    ctx.fillText(fact.label, x, 282, factW - 10);
    ctx.font = font('bold', 21);
    ctx.fillStyle = INK;
    ctx.fillText(fact.value, x, 312, factW - 10);
  });

  ctx.strokeStyle = tint(primaryColor, 0.20);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(L, 330);
  ctx.lineTo(R, 330);
  ctx.stroke();

  // 分类概览：只展示名称与占比，不含金额
  const names = categories.slice(0, 3).map((item) => item.name).filter(Boolean);
  ctx.font = font('normal', 16);
  ctx.fillStyle = MUTED;
  ctx.fillText(names.length ? `主要支出  ${names.join(' · ')}` : '主要支出  暂无分类记录', L, 358, W);
  ctx.textAlign = 'right';
  ctx.font = font('bold', 16);
  ctx.fillStyle = INK;
  ctx.fillText('蜜记 · 每一笔都清晰', R, 386);
  ctx.textAlign = 'left';
}

/**
 * 把 canvasToTempFilePath 产出的 wxfile:// 临时图落到用户目录。
 * 微信 onShareAppMessage 的 imageUrl 对临时路径的接受度在真机存在差异：
 * 持久化后返回稳定本地路径；任何能力缺失或异常都返回空串，由调用方回退品牌封面。
 * 基础库版本与 saveFile 行为需以微信官方文档核实，此处仅做能力探测 + 静默降级。
 */
function persistShareCard(tempFilePath) {
  if (!tempFilePath || typeof wx === 'undefined') return '';
  try {
    // 必须用同步版：onShareAppMessage 是同步返回，异步 saveFile 拿不到 savedFilePath。
    if (typeof wx.getFileSystemManager !== 'function' || !wx.env || !wx.env.USER_DATA_PATH) return '';
    const fs = wx.getFileSystemManager();
    if (!fs || typeof fs.saveFileSync !== 'function') return '';
    const target = `${wx.env.USER_DATA_PATH}/bee-share-card.png`;
    // 部分基础库对已存在的目标路径会拒绝写入：每次先清理旧文件再落盘，
    // 避免第二次预生成失败而回退到可能被回收的 wxfile:// 临时路径。
    if (typeof fs.unlinkSync === 'function') {
      try { fs.unlinkSync(target); } catch (_) { /* 首次生成时文件不存在 */ }
    }
    return fs.saveFileSync(tempFilePath, target) || '';
  } catch (_) {
    return '';
  }
}

/**
 * 统一分享卡片配置：title / path / imageUrl 全站一致。
 * 页面可传 shareCardWithBill 控制卡片是否携带账单概览；否则使用品牌封面。
 */
function buildShareConfig({ title, shareCardImage = '', shareCardWithBill = true, path = '/pages/index/index' } = {}) {
  const withBill = shareCardWithBill && !!shareCardImage;
  return {
    title: title || '蜜记 · 账单报告',
    path,
    imageUrl: withBill ? shareCardImage : SHARE_FALLBACK_COVER,
  };
}

module.exports = { SHARE_W, SHARE_H, SHARE_FALLBACK_COVER, drawShareCard, persistShareCard, buildShareConfig };
