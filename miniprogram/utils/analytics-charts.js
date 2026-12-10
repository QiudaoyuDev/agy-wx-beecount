/**
 * 蜜记 - 洞察页 Canvas 2D 图表绘制与命中计算纯工具 (miniprogram/utils/analytics-charts.js)
 * 零 wx 依赖，支持周度双柱、月度 6 月柱图、年度 12 月柱图与外引线环形图。
 */

function drawRoundTopBar(ctx, x, y, w, h, r) {
  if (h <= 0.5) {
    ctx.beginPath();
    ctx.arc(x + w / 2, y - 2, Math.min(2.6, w / 2), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

function drawWeekDualBarChart({
  ctx,
  width,
  height,
  dpr = 2,
  prevValues = [],
  curValues = [],
  labels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
  accentColor = "#22C55E",
  textSecondary = "#6B7280",
  dividerColor = "#ECEEEF",
} = {}) {
  if (!ctx || !width || !height) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const maxV = Math.max(1, ...prevValues.map(Number), ...curValues.map(Number));
  const padB = 22;
  const padT = 10;
  const plotH = Math.max(1, height - padB - padT);
  const step = width / 7;
  const barW = Math.min(9, step * 0.22);

  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, height - padB);
  ctx.lineTo(width - 8, height - padB);
  ctx.stroke();

  labels.forEach((lb, i) => {
    const cx = step * i + step / 2;
    const h1 = (Math.max(0, Number(prevValues[i] || 0)) / maxV) * plotH;
    const h2 = (Math.max(0, Number(curValues[i] || 0)) / maxV) * plotH;
    ctx.fillStyle = `${accentColor}45`;
    drawRoundTopBar(ctx, cx - barW - 2, height - padB - h1, barW, h1, 4);
    ctx.fillStyle = accentColor;
    drawRoundTopBar(ctx, cx + 2, height - padB - h2, barW, h2, 4);

    ctx.fillStyle = textSecondary;
    ctx.font = "11px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(lb, cx, height - 5);
  });

  ctx.restore();
}

function drawMonthRecentBarChart({
  ctx,
  width,
  height,
  dpr = 2,
  items = [],
  selectedKey = "",
  accentColor = "#22C55E",
  textPrimary = "#111827",
  textSecondary = "#6B7280",
  dividerColor = "#ECEEEF",
  hideAmounts = false,
} = {}) {
  if (!ctx || !width || !height || !items.length) return { hitBoxes: [] };
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const vals = items.map((x) => Math.max(0, Number(x.val || 0)));
  const maxV = Math.max(1, ...vals);
  const padT = 22;
  const padB = 22;
  const plotH = Math.max(1, height - padT - padB);
  const step = width / items.length;
  const barW = Math.min(28, step * 0.48);

  const avgV = vals.reduce((s, v) => s + v, 0) / items.length;
  const avgY = height - padB - (avgV / maxV) * plotH;
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, avgY);
  ctx.lineTo(width - 8, avgY);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, height - padB);
  ctx.lineTo(width - 8, height - padB);
  ctx.stroke();

  const hitBoxes = [];
  const activeKey = selectedKey || (items[items.length - 1] && items[items.length - 1].key) || "";
  items.forEach((m, i) => {
    const val = vals[i];
    const cx = step * i + step / 2;
    const bh = (val / maxV) * plotH;
    const isCur = m.key ? m.key === activeKey : i === items.length - 1;
    ctx.fillStyle = isCur ? accentColor : `${accentColor}42`;
    drawRoundTopBar(ctx, cx - barW / 2, height - padB - bh, barW, bh, 12);

    ctx.fillStyle = isCur ? textPrimary : textSecondary;
    ctx.font = isCur ? "600 11px -apple-system, sans-serif" : "11px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(m.label || ""), cx, height - 5);

    if (val > 0) {
      const topText = hideAmounts
        ? "••••"
        : val >= 10000
          ? `¥${(val / 10000).toFixed(1)}万`
          : `¥${Math.round(val)}`;
      ctx.fillStyle = textSecondary;
      ctx.font = "10px -apple-system, sans-serif";
      ctx.fillText(topText, cx, Math.max(11, height - padB - bh - 5));
    }

    hitBoxes.push({
      index: i,
      key: m.key || "",
      left: step * i,
      right: step * (i + 1),
    });
  });

  ctx.restore();
  return { hitBoxes };
}

function drawYearMonthlyBarChart({
  ctx,
  width,
  height,
  dpr = 2,
  values = [],
  selectedIndex = 0,
  avgVal = 0,
  accentColor = "#22C55E",
  textPrimary = "#111827",
  textMuted = "#9CA3AF",
  dividerColor = "#ECEEEF",
} = {}) {
  if (!ctx || !width || !height || !values.length) return { step: 0, count: 0 };
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const absVals = values.map((v) => Math.abs(Number(v || 0)));
  const absMax = Math.max(1, ...absVals);
  const padT = 10;
  const padB = 22;
  const plotH = Math.max(1, height - padT - padB);
  const count = values.length;
  const step = width / count;
  const barW = Math.min(13, step * 0.52);

  const avgY = height - padB - (Math.abs(Number(avgVal || 0)) / absMax) * plotH;
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, avgY);
  ctx.lineTo(width - 8, avgY);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, height - padB);
  ctx.lineTo(width - 8, height - padB);
  ctx.stroke();

  absVals.forEach((val, i) => {
    const cx = step * i + step / 2;
    const bh = (val / absMax) * plotH;
    const isSel = i === selectedIndex;
    ctx.fillStyle = isSel ? accentColor : `${accentColor}36`;
    drawRoundTopBar(ctx, cx - barW / 2, height - padB - bh, barW, bh, 6);
    ctx.fillStyle = isSel ? textPrimary : textMuted;
    ctx.font = isSel ? "700 11px -apple-system, sans-serif" : "11px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(i + 1), cx, height - 5);
  });

  ctx.restore();
  return { step, count };
}

function drawDonutCalloutChart({
  ctx,
  width,
  height,
  dpr = 2,
  slices = [],
  selectedIndex = -1,
  haloProgress = 1,
  surfaceColor = "#FFFFFF",
  textPrimary = "#111827",
  textSecondary = "#6B7280",
  lineColor = "#9CA3AF",
  hideAmounts = false,
} = {}) {
  if (!ctx || !width || !height || !slices.length) return null;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const outerR = Math.min(width, height) * 0.36;
  const innerR = outerR * 0.54;
  const total = slices.reduce((s, x) => s + Math.max(0, Number(x.amountNum || x.amount || 0)), 0) || 1;
  const haloT = Math.max(0, Math.min(1, Number(haloProgress)));

  let startAng = -Math.PI / 2;
  const geomSlices = [];

  slices.forEach((cat, idx) => {
    const amt = Math.max(0, Number(cat.amountNum !== undefined ? cat.amountNum : cat.amount || 0));
    const sweep = (amt / total) * Math.PI * 2;
    const endAng = startAng + sweep;
    const midAng = (startAng + endAng) / 2;
    const isSel = idx === selectedIndex;

    if (isSel && haloT > 0.01) {
      const haloOuter = outerR + 1 + 6 * haloT;
      ctx.save();
      ctx.globalAlpha = 0.4 * haloT;
      ctx.beginPath();
      ctx.arc(cx, cy, haloOuter, startAng, endAng);
      ctx.arc(cx, cy, outerR + 1, endAng, startAng, true);
      ctx.closePath();
      ctx.fillStyle = cat.color || "#3B82F6";
      ctx.fill();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, startAng, endAng);
    ctx.arc(cx, cy, innerR, endAng, startAng, true);
    ctx.closePath();
    ctx.fillStyle = cat.color || "#F8C91C";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = surfaceColor;
    ctx.stroke();

    geomSlices.push({ idx, cat, startAng, endAng, midAng });
    startAng = endAng;
  });

  const leftLabels = [];
  const rightLabels = [];
  geomSlices.slice(0, 5).forEach((s) => {
    const cos = Math.cos(s.midAng);
    const sin = Math.sin(s.midAng);
    const item = {
      ...s,
      x0: cx + cos * (outerR + (s.idx === selectedIndex ? 8 : 3)),
      y0: cy + sin * (outerR + (s.idx === selectedIndex ? 8 : 3)),
      x1: cx + cos * (outerR + 13),
      y1: cy + sin * (outerR + 13),
      isRight: cos >= 0,
    };
    (item.isRight ? rightLabels : leftLabels).push(item);
  });

  const layoutSide = (arr, isRight) => {
    arr.sort((a, b) => a.y1 - b.y1);
    for (let i = 1; i < arr.length; i += 1) {
      if (arr[i].y1 - arr[i - 1].y1 < 22) arr[i].y1 = arr[i - 1].y1 + 22;
    }
    arr.forEach((item) => {
      const endX = isRight ? Math.min(width - 6, item.x1 + 42) : Math.max(6, item.x1 - 42);
      ctx.beginPath();
      ctx.moveTo(item.x0, item.y0);
      ctx.lineTo(item.x1, item.y1);
      ctx.lineTo(endX, item.y1);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = item.idx === selectedIndex ? textPrimary : textSecondary;
      ctx.font =
        item.idx === selectedIndex
          ? "600 10.5px -apple-system, sans-serif"
          : "10.5px -apple-system, sans-serif";
      ctx.textAlign = isRight ? "right" : "left";
      ctx.fillText(`${item.cat.name} ${item.cat.percent}`, endX, item.y1 - 3);
    });
  };
  layoutSide(leftLabels, false);
  layoutSide(rightLabels, true);

  if (selectedIndex >= 0 && selectedIndex < slices.length) {
    const selCat = slices[selectedIndex];
    if (selCat) {
      ctx.textAlign = "center";
      ctx.fillStyle = textSecondary;
      ctx.font = "12px -apple-system, sans-serif";
      ctx.fillText(String(selCat.name || ""), cx, cy - 6);
      ctx.fillStyle = textPrimary;
      ctx.font = "700 18px -apple-system, sans-serif";
      ctx.fillText(String(selCat.percent || ""), cx, cy + 16);
    }
  }

  ctx.restore();
  return { cx, cy, innerR, outerR, slices: geomSlices };
}

function hitTestDonutSlice(localX, localY, geometry) {
  if (!geometry || !Array.isArray(geometry.slices) || !geometry.slices.length) return -1;
  const dx = localX - geometry.cx;
  const dy = localY - geometry.cy;
  const dist = Math.hypot(dx, dy);
  if (dist < geometry.innerR || dist > geometry.outerR + 18) return -1;
  let ang = Math.atan2(dy, dx);
  if (ang < -Math.PI / 2) ang += Math.PI * 2;
  const hit = geometry.slices.find((s) => ang >= s.startAng && ang <= s.endAng);
  return hit ? hit.idx : -1;
}

module.exports = {
  drawWeekDualBarChart,
  drawMonthRecentBarChart,
  drawYearMonthlyBarChart,
  drawDonutCalloutChart,
  hitTestDonutSlice,
};
