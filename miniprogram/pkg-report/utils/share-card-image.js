// miniprogram/pkg-report/utils/share-card-image.js
// 报表分享配置唯一出口：5:4 极简品牌封面（封面不展示账单明细）+ 1:1 朋友圈封面。

const {
  BRAND_SHARE_COVER_5X4,
  BRAND_SHARE_COVER_1X1,
  buildMonthlyReportShareConfig,
  buildAnnualReportShareConfig,
} = require('../../utils/share');

const SHARE_FALLBACK_COVER = BRAND_SHARE_COVER_5X4;

function buildShareConfig({ title, shareCardImage = '', shareCardWithBill = true, path = '/pages/index/index' } = {}) {
  const withBill = shareCardWithBill && !!shareCardImage;
  return {
    title: title || '一起来记账吧，每一笔都清晰',
    path,
    imageUrl: withBill ? shareCardImage : SHARE_FALLBACK_COVER,
  };
}

function buildTimelineConfig({ title, query = '' } = {}) {
  return {
    title: title || '一起来记账吧，点滴采蜜见账心悦',
    query: String(query || ''),
    imageUrl: BRAND_SHARE_COVER_1X1,
  };
}

module.exports = {
  SHARE_FALLBACK_COVER,
  buildShareConfig,
  buildTimelineConfig,
  buildMonthlyReportShareConfig,
  buildAnnualReportShareConfig,
};
