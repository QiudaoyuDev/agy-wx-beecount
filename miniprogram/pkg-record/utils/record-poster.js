// miniprogram/pkg-record/utils/record-poster.js
// 单笔账单票据海报（750x自适应）与极简微信分享配置。
const {
  BRAND_SHARE_COVER_1X1,
  RECORD_SHARE_COVER_5X4,
  LOGO_TIGHT_SRC,
  drawTightLogo,
  truncateText,
  buildRecordShareCardConfig,
} = require('../../utils/share');

const RECORD_POSTER_W = 750;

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

function computeRecordPosterHeight(spec = {}) {
  const tags = Array.isArray(spec.tags) ? spec.tags.filter(Boolean) : [];
  const note = String(spec.noteDisplay || '').trim();
  let h = 920;
  if (tags.length > 0) h += 68;
  if (note) h += note.length > 22 ? 104 : 68;
  return h;
}

function resolveTypeMeta(spec = {}) {
  if (spec.isTransfer) return { label: '转账', prefix: '', color: '#3B82F6' };
  if (spec.type === 'income') return { label: '收入', prefix: '+', color: spec.incomeColor || '#EF4444' };
  return { label: '支出', prefix: '-', color: spec.expenseColor || '#22C55E' };
}

function drawRecordPoster(ctx, spec = {}, logoImg = null) {
  const {
    categoryName = '日常记账',
    amountFormatted = '0.00',
    datePrimary = '',
    displayAccount = '',
    displayToAccount = '',
    ledgerName = '日常账本',
    memberName = '我',
    tags = [],
    noteDisplay = '',
    hidden = false,
    primaryColor = '#F8C91C',
  } = spec;

  const W = RECORD_POSTER_W;
  const H = computeRecordPosterHeight(spec);
  const L = 76;
  const R = 674;
  const CONTENT_W = R - L;
  const typeMeta = resolveTypeMeta(spec);

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = tint(primaryColor, 0.92);
  ctx.fillRect(0, 0, W, 12);

  ctx.strokeStyle = tint(primaryColor, 0.20);
  ctx.lineWidth = 1;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // 头部品牌徽标
  roundRect(ctx, 48, 52, 52, 52, 14, tint(primaryColor, 0.14), null);
  if (!drawTightLogo(ctx, logoImg, 55, 59, 38, 38)) {
    roundRect(ctx, 58, 62, 32, 32, 10, primaryColor, null);
  }
  ctx.textAlign = 'left';
  ctx.font = 'bold 28px -apple-system, sans-serif';
  ctx.fillStyle = INK;
  ctx.fillText('蜜记', 112, 86);
  ctx.font = 'bold 13px -apple-system, sans-serif';
  ctx.fillStyle = MUTED;
  ctx.fillText('RECORD VOUCHER', 180, 84);

  ctx.textAlign = 'right';
  ctx.font = '20px -apple-system, sans-serif';
  ctx.fillStyle = MUTED;
  ctx.fillText(truncateText(ledgerName, 10) || '日常账本', R, 86);
  ctx.textAlign = 'left';

  ctx.strokeStyle = tint(primaryColor, 0.22);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(L, 124);
  ctx.lineTo(R, 124);
  ctx.stroke();

  // 票据 Hero 区：分类 + 类型胶囊 + 居中大字金额
  roundRect(ctx, 48, 150, 654, 214, 24, tint(primaryColor, 0.075), tint(primaryColor, 0.16));
  ctx.font = 'bold 34px -apple-system, sans-serif';
  ctx.fillStyle = INK;
  ctx.fillText(truncateText(categoryName, 10) || '日常记账', L, 206, 380);

  roundRect(ctx, R - 108, 174, 108, 42, 21, tint(typeMeta.color, 0.14), null);
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px -apple-system, sans-serif';
  ctx.fillStyle = typeMeta.color;
  ctx.fillText(typeMeta.label, R - 54, 202);
  ctx.textAlign = 'left';

  const amountText = hidden ? '¥ ••••' : `${typeMeta.prefix}¥ ${amountFormatted}`;
  ctx.font = 'bold 62px -apple-system, sans-serif';
  ctx.fillStyle = hidden ? INK : typeMeta.color;
  ctx.fillText(amountText, L, 308, CONTENT_W);

  // 虚线分割
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = tint(primaryColor, 0.30);
  ctx.beginPath();
  ctx.moveTo(L, 396);
  ctx.lineTo(R, 396);
  ctx.stroke();
  ctx.restore();

  // 结构化明细行
  const rows = [
    { label: '记账时间', value: datePrimary || '—' },
    spec.isTransfer
      ? { label: '资金流向', value: `${displayAccount || '未关联'} → ${displayToAccount || '未关联'}` }
      : { label: '资产账户', value: displayAccount || '未关联账户' },
    { label: '账本归属', value: ledgerName || '日常账本' },
    { label: '记账成员', value: memberName || '我' },
  ];

  const validTags = Array.isArray(tags) ? tags.filter(Boolean).slice(0, 4) : [];
  if (validTags.length > 0) {
    rows.push({ label: '关联标签', value: validTags.join(' · ') });
  }

  let curY = 452;
  rows.forEach((row) => {
    ctx.font = '22px -apple-system, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText(row.label, L, curY);

    ctx.font = 'bold 22px -apple-system, sans-serif';
    ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    ctx.fillText(truncateText(row.value, 22), R, curY, CONTENT_W - 130);
    ctx.textAlign = 'left';

    ctx.strokeStyle = 'rgba(17, 24, 39, 0.06)';
    ctx.beginPath();
    ctx.moveTo(L, curY + 22);
    ctx.lineTo(R, curY + 22);
    ctx.stroke();
    curY += 68;
  });

  const cleanNote = String(noteDisplay || '').replace(/\r?\n+/g, ' ').trim();
  if (cleanNote) {
    ctx.font = '22px -apple-system, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText('备注', L, curY);
    ctx.font = '22px -apple-system, sans-serif';
    ctx.fillStyle = INK;
    const line1 = cleanNote.slice(0, 22);
    const line2 = cleanNote.length > 22 ? truncateText(cleanNote.slice(22), 21) : '';
    ctx.textAlign = 'right';
    ctx.fillText(line1, R, curY, CONTENT_W - 90);
    if (line2) {
      ctx.fillText(line2, R, curY + 34, CONTENT_W - 90);
    }
    ctx.textAlign = 'left';
  }

  // 海报底栏
  const footerLineY = H - 154;
  ctx.strokeStyle = tint(primaryColor, 0.22);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(L, footerLineY);
  ctx.lineTo(R, footerLineY);
  ctx.stroke();

  ctx.font = 'bold 24px -apple-system, sans-serif';
  ctx.fillStyle = INK;
  ctx.fillText('蜜记账本 · 每一笔都清晰', L, footerLineY + 52, CONTENT_W - 80);
  ctx.font = '18px -apple-system, sans-serif';
  ctx.fillStyle = MUTED;
  ctx.fillText('点滴采蜜，见账心悦', L, footerLineY + 86, CONTENT_W - 80);

  roundRect(ctx, 618, footerLineY + 32, 56, 56, 14, tint(primaryColor, 0.08), tint(primaryColor, 0.16));
  if (!drawTightLogo(ctx, logoImg, 626, footerLineY + 40, 40, 40)) {
    roundRect(ctx, 632, footerLineY + 46, 28, 28, 8, primaryColor, null);
  }
}

function loadRecordPosterLogo(canvas, callback) {
  if (canvas && typeof canvas.createImage === 'function') {
    const img = canvas.createImage();
    img.onload = () => callback(img);
    img.onerror = () => callback(null);
    img.src = LOGO_TIGHT_SRC;
    return;
  }
  callback(null);
}

function buildRecordShareConfig({ recordId = '', ledgerId = '' } = {}) {
  return buildRecordShareCardConfig({ recordId, ledgerId });
}

function buildRecordTimelineConfig() {
  return {
    title: '分享一笔账单记录给你看',
    query: '',
    imageUrl: BRAND_SHARE_COVER_1X1,
  };
}

module.exports = {
  RECORD_POSTER_W,
  RECORD_SHARE_COVER_5X4,
  computeRecordPosterHeight,
  drawRecordPoster,
  loadRecordPosterLogo,
  buildRecordShareConfig,
  buildRecordTimelineConfig,
};
