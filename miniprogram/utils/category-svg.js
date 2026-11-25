/**
 * 蜜记 - 预设分类双色矢量模板引擎 (category-svg.js)
 *
 * 解决微信小程序 <image> 无法通过 CSS color 给外部 .svg 着色的限制：
 * 统一使用 24x24 Duotone（22% 柔光填充面 + 1.9px 圆润主线）路径模板，
 * 按常态/选中态动态注入语义色并编码为 Base64 Data URI。
 */

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeUtf8Base64(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      i++;
      code = 0x10000 + (((code & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const hasB2 = i + 1 < bytes.length;
    const hasB3 = i + 2 < bytes.length;
    const b2 = hasB2 ? bytes[i + 1] : 0;
    const b3 = hasB3 ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b1 >> 2];
    out += BASE64_CHARS[((b1 & 3) << 4) | (b2 >> 4)];
    out += hasB2 ? BASE64_CHARS[((b2 & 15) << 2) | (b3 >> 6)] : "=";
    out += hasB3 ? BASE64_CHARS[b3 & 63] : "=";
  }
  return out;
}

const DUOTONE_GLYPHS = Object.freeze({
  "category-food":
    '<path d="M4 12.5h16a7.5 7.5 0 0 1-16 0Z" fill="__C__" opacity="0.24"/><path d="M4 12.5h16a7.5 7.5 0 0 1-16 0Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M8.5 19.5h7M14.5 9.5 18 4M11.5 9.5 13.5 4" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-shopping":
    '<path d="M5 8.5h14l1 10.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2l1-10.5Z" fill="__C__" opacity="0.22"/><path d="M5 8.5h14l1 10.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2l1-10.5Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M9 8.5V6.5a3 3 0 0 1 6 0v2" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-daily":
    '<rect x="7" y="8.5" width="10" height="12" rx="3" fill="__C__" opacity="0.22"/><rect x="7" y="8.5" width="10" height="12" rx="3" stroke="__C__" stroke-width="1.9"/><path d="M12 8.5V4.5M9.5 4.5h4.5a1.5 1.5 0 0 1 1.5 1.5v.5M10 13.5h4" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-transport":
    '<rect x="4" y="5" width="16" height="12" rx="3.5" fill="__C__" opacity="0.22"/><rect x="4" y="5" width="16" height="12" rx="3.5" stroke="__C__" stroke-width="1.9"/><path d="M4 11.5h16M7 17v2.5M17 17v2.5" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/><circle cx="7.8" cy="14.3" r="1" fill="__C__"/><circle cx="16.2" cy="14.3" r="1" fill="__C__"/>',
  "category-vegetable":
    '<path d="M15.8 8.2c2.2 2.2 1 5.6-2 8.6-2.4 2.4-7.8 4-8.8 3-1-1 .6-6.4 3-8.8 3-3 5.6-5 7.8-2.8Z" fill="__C__" opacity="0.24"/><path d="M15.8 8.2c2.2 2.2 1 5.6-2 8.6-2.4 2.4-7.8 4-8.8 3-1-1 .6-6.4 3-8.8 3-3 5.6-5 7.8-2.8Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M15.8 8.2c0-2.2 1.2-3.7 3.2-4.2M15.8 8.2c2.2 0 3.7-1.2 4.2-3.2M10.5 12.5l2 2" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-fruit":
    '<path d="M12 7.5c-3.5-1.5-7 1-7 5.2 0 4.6 3.2 8.3 5.4 8.3.8 0 1.2-.4 1.6-.4s.8.4 1.6.4c2.2 0 5.4-3.7 5.4-8.3 0-4.2-3.5-6.7-7-5.2Z" fill="__C__" opacity="0.24"/><path d="M12 7.5c-3.5-1.5-7 1-7 5.2 0 4.6 3.2 8.3 5.4 8.3.8 0 1.2-.4 1.6-.4s.8.4 1.6.4c2.2 0 5.4-3.7 5.4-8.3 0-4.2-3.5-6.7-7-5.2Z" stroke="__C__" stroke-width="1.9"/><path d="M12 7.5C12 5.2 13.5 3.5 15.5 3" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-snack":
    '<path d="M6.5 8.5h11l-1.4 10.5a2 2 0 0 1-2 1.8h-4.2a2 2 0 0 1-2-1.8L6.5 8.5Z" fill="__C__" opacity="0.24"/><path d="M6.5 8.5h11l-1.4 10.5a2 2 0 0 1-2 1.8h-4.2a2 2 0 0 1-2-1.8L6.5 8.5Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M5 8.5h14M13.5 8.5l2-5" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/><circle cx="10.2" cy="15.5" r="1" fill="__C__"/><circle cx="13.5" cy="14" r="1" fill="__C__"/><circle cx="12.8" cy="17" r="1" fill="__C__"/>',
  "category-sport":
    '<rect x="4" y="8" width="3" height="8" rx="1.2" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9"/><rect x="17" y="8" width="3" height="8" rx="1.2" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9"/><path d="M7 12h10M2.5 10v4M21.5 10v4" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-entertainment":
    '<path d="M6.5 7.5h11a4 4 0 0 1 3.9 4.8l-.8 4.2a2.8 2.8 0 0 1-4.8 1.4l-1.6-1.6H9.8l-1.6 1.6a2.8 2.8 0 0 1-4.8-1.4l-.8-4.2A4 4 0 0 1 6.5 7.5Z" fill="__C__" opacity="0.22"/><path d="M6.5 7.5h11a4 4 0 0 1 3.9 4.8l-.8 4.2a2.8 2.8 0 0 1-4.8 1.4l-1.6-1.6H9.8l-1.6 1.6a2.8 2.8 0 0 1-4.8-1.4l-.8-4.2A4 4 0 0 1 6.5 7.5Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M7.5 12h3M9 10.5v3" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/><circle cx="15.8" cy="11.5" r="1" fill="__C__"/><circle cx="14.2" cy="13.2" r="1" fill="__C__"/>',
  "category-phone":
    '<rect x="6.5" y="3" width="11" height="18" rx="2.5" fill="__C__" opacity="0.22"/><rect x="6.5" y="3" width="11" height="18" rx="2.5" stroke="__C__" stroke-width="1.9"/><path d="M10.5 17.5h3" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-clothes":
    '<path d="m8 4 4 2 4-2 4.5 3-2 4-2.5-1v10H8V10L5.5 11l-2-4L8 4Z" fill="__C__" opacity="0.22"/><path d="m8 4 4 2 4-2 4.5 3-2 4-2.5-1v10H8V10L5.5 11l-2-4L8 4Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/>',
  "category-beauty":
    '<path d="m12 3.5 2.1 5.4 5.4 2.1-5.4 2.1L12 18.5l-2.1-5.4L4.5 11l5.4-2.1L12 3.5Z" fill="__C__" opacity="0.24"/><path d="m12 3.5 2.1 5.4 5.4 2.1-5.4 2.1L12 18.5l-2.1-5.4L4.5 11l5.4-2.1L12 3.5Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><circle cx="18.2" cy="18" r="1.4" fill="__C__"/>',
  "category-house":
    '<path d="M4 11.5 12 4.5l8 7V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7.5Z" fill="__C__" opacity="0.22"/><path d="M3.5 11.5 12 4.5l8.5 7M5.5 10.2V19a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-8.8" stroke="__C__" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 21v-5.5a2 2 0 0 1 4 0V21" stroke="__C__" stroke-width="1.9"/>',
  "category-home":
    '<path d="M5 10V7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5V10" stroke="__C__" stroke-width="1.9"/><path d="M4 11.5a1.5 1.5 0 0 1 1.5-1.5h13a1.5 1.5 0 0 1 1.5 1.5v4.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4.5Z" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M6.5 18v2M17.5 18v2" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-baby":
    '<circle cx="12" cy="12.5" r="7.5" fill="__C__" opacity="0.22"/><circle cx="12" cy="12.5" r="7.5" stroke="__C__" stroke-width="1.9"/><path d="M12 5c0-1.5 1-2.5 2.2-2.5M9.5 12h.01M14.5 12h.01" stroke="__C__" stroke-width="2" stroke-linecap="round"/><path d="M9.8 15.2a2.8 2.8 0 0 0 4.4 0" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/>',
  "category-elder":
    '<path d="M12 19.5s-6.5-4.3-6.5-9.2a3.8 3.8 0 0 1 6.5-2.6 3.8 3.8 0 0 1 6.5 2.6c0 4.9-6.5 9.2-6.5 9.2Z" fill="__C__" opacity="0.24"/><path d="M12 19.5s-6.5-4.3-6.5-9.2a3.8 3.8 0 0 1 6.5-2.6 3.8 3.8 0 0 1 6.5 2.6c0 4.9-6.5 9.2-6.5 9.2Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M9.5 11.5h5M12 9v5" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/>',
  "category-social":
    '<circle cx="9" cy="8.5" r="3" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9"/><path d="M3.5 19c0-2.8 2.4-4.8 5.5-4.8s5.5 2 5.5 4.8" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/><circle cx="16.2" cy="9.5" r="2.3" stroke="__C__" stroke-width="1.8"/><path d="M16.5 14.5c2.2.4 4 1.9 4 4.2" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/>',
  "category-flight":
    '<path d="M3.5 13.5 19.5 5l-4 15-4.2-4.8-3.8 1.3-.3-3.2L3.5 13.5Z" fill="__C__" opacity="0.24"/><path d="M3.5 13.5 19.5 5l-4 15-4.2-4.8-3.8 1.3-.3-3.2L3.5 13.5Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M19.5 5 11.3 15.2" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/>',
  "category-alcohol":
    '<path d="M7 4h10l-.8 5.2a4.2 4.2 0 0 1-8.4 0L7 4Z" fill="__C__" opacity="0.24"/><path d="M7 4h10l-.8 5.2a4.2 4.2 0 0 1-8.4 0L7 4Z" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 13.5V20M8.5 20h7" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-digital":
    '<rect x="4" y="5" width="16" height="11" rx="2" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M2.5 19h19" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-car":
    '<path d="M5 11.5 6.8 6.8A2 2 0 0 1 8.7 5.5h6.6a2 2 0 0 1 1.9 1.3L19 11.5v5.2a1.3 1.3 0 0 1-1.3 1.3H6.3A1.3 1.3 0 0 1 5 16.7v-5.2Z" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M5 11.5h14M6.5 18v1.5M17.5 18v1.5" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/><circle cx="8" cy="14.5" r="1" fill="__C__"/><circle cx="16" cy="14.5" r="1" fill="__C__"/>',
  "category-medical":
    '<rect x="4" y="7" width="16" height="13" rx="3" fill="__C__" opacity="0.22"/><rect x="4" y="7" width="16" height="13" rx="3" stroke="__C__" stroke-width="1.9"/><path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2M12 10.5v6M9 13.5h6" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-book":
    '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21V5.5Z" fill="__C__" opacity="0.22"/><path d="M12 3h5.5A2.5 2.5 0 0 1 20 5.5V21a2.5 2.5 0 0 0-2.5-2H12V3Z" fill="__C__" opacity="0.12"/><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21V5.5Zm8-2.5h5.5A2.5 2.5 0 0 1 20 5.5V21a2.5 2.5 0 0 0-2.5-2H12" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/>',
  "category-study":
    '<path d="m12 4 9 4.5-9 4.5-9-4.5L12 4Z" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M6.5 11v5c0 1.5 2.5 2.8 5.5 2.8s5.5-1.3 5.5-2.8v-5M20 9.5v5" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-pet":
    '<path d="M12 12.5c-2.5 0-4.8 2.2-4.8 4.4 0 1.5 1.1 2.4 2.6 2.4 1 0 1.5-.4 2.2-.4s1.2.4 2.2.4c1.5 0 2.6-.9 2.6-2.4 0-2.2-2.3-4.4-4.8-4.4Z" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9"/><circle cx="7" cy="9.5" r="1.4" fill="__C__"/><circle cx="10.2" cy="7" r="1.4" fill="__C__"/><circle cx="13.8" cy="7" r="1.4" fill="__C__"/><circle cx="17" cy="9.5" r="1.4" fill="__C__"/>',
  "category-giftmoney":
    '<rect x="5" y="4" width="14" height="16" rx="2.5" fill="__C__" opacity="0.22"/><rect x="5" y="4" width="14" height="16" rx="2.5" stroke="__C__" stroke-width="1.9"/><path d="M5 8.5c2.2 2 4.6 3 7 3s4.8-1 7-3" stroke="__C__" stroke-width="1.9"/><circle cx="12" cy="14" r="2" fill="__C__" opacity="0.35" stroke="__C__" stroke-width="1.8"/>',
  "category-gift":
    '<rect x="4" y="8.5" width="16" height="4" rx="1" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M5.5 12.5h13v6.5a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5v-6.5Z" fill="__C__" opacity="0.14" stroke="__C__" stroke-width="1.9"/><path d="M12 8.5v12M12 8.5c-1.5-3-5-2.5-4.5-.5.3 1 2.5.5 4.5.5Zm0 0c1.5-3 5-2.5 4.5-.5-.3 1-2.5.5-4.5.5Z" stroke="__C__" stroke-width="1.8" stroke-linejoin="round"/>',
  "category-office":
    '<rect x="3.5" y="7.5" width="17" height="12" rx="2.5" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M8.5 7.5V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5v2M3.5 12.5h17" stroke="__C__" stroke-width="1.9"/>',
  "category-repair":
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5.5 5.5 0 0 1-7.3 7.3L7.2 19.8a2 2 0 0 1-2.8-2.8l6.3-6.3a5.5 5.5 0 0 1 7.3-7.3l-3.3 2.9Z" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/>',
  "category-donation":
    '<path d="M12 16.5s-5-3.2-5-6.6a2.9 2.9 0 0 1 5-2 2.9 2.9 0 0 1 5 2c0 3.4-5 6.6-5 6.6Z" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M4 19.5h16" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-lottery":
    '<path d="M3.5 7.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2.3a2.2 2.2 0 0 0 0 4.4v2.3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-2.3a2.2 2.2 0 0 0 0-4.4V7.5Z" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M12 8.5v7M9.5 12h5" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/>',
  "category-family":
    '<circle cx="9" cy="8.5" r="2.8" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.9"/><circle cx="15.5" cy="9.5" r="2.2" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.8"/><path d="M4 19c0-2.6 2.2-4.5 5-4.5s5 1.9 5 4.5M14.5 14.8c2.2.3 4.5 1.7 4.5 4.2" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-delivery":
    '<path d="M4.5 8.5 12 4.5l7.5 4v7.5L12 20l-7.5-4V8.5Z" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9" stroke-linejoin="round"/><path d="M4.5 8.5 12 12.5l7.5-4M12 12.5V20M8.5 6.5l7.2 3.8" stroke="__C__" stroke-width="1.8" stroke-linecap="round"/>',
  "category-repayment":
    '<rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M3 10h18M7 14.5h4" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/>',
  "category-train":
    '<rect x="5" y="4" width="14" height="13" rx="4" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M5 11.5h14M8 17l-1.5 3M16 17l1.5 3" stroke="__C__" stroke-width="1.9" stroke-linecap="round"/><circle cx="8.5" cy="14.2" r="1" fill="__C__"/><circle cx="15.5" cy="14.2" r="1" fill="__C__"/>',
  "category-other":
    '<rect x="4" y="4" width="6.5" height="6.5" rx="2" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" stroke="__C__" stroke-width="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2" stroke="__C__" stroke-width="1.8"/><circle cx="16.8" cy="16.8" r="3.2" fill="__C__" opacity="0.24" stroke="__C__" stroke-width="1.8"/>',
  "category-salary":
    '<rect x="3" y="6" width="18" height="12" rx="2.5" fill="__C__" opacity="0.22"/><rect x="3" y="6" width="18" height="12" rx="2.5" stroke="__C__" stroke-width="1.9"/><circle cx="12" cy="12" r="2.5" stroke="__C__" stroke-width="1.9"/><path d="M6.5 12h.01M17.5 12h.01" stroke="__C__" stroke-width="2.2" stroke-linecap="round"/>',
  "category-parttime":
    '<circle cx="12" cy="12" r="8.5" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M12 7.5V12l3 2" stroke="__C__" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  "category-investment":
    '<path d="M4 18V13l4-4 4 3 8-7v13H4Z" fill="__C__" opacity="0.22"/><path d="M3.5 15.5 8.5 10l4 3.5L20 5.5" stroke="__C__" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 5.5h4v4" stroke="__C__" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  "category-income-other":
    '<circle cx="12" cy="12" r="8" fill="__C__" opacity="0.22" stroke="__C__" stroke-width="1.9"/><path d="M9.5 9.5 12 12l2.5-2.5M9 12.5h6M9 15h6M12 12v4.5" stroke="__C__" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
});

const URI_CACHE = new Map();

function hasDuotoneGlyph(iconKey) {
  return Object.prototype.hasOwnProperty.call(DUOTONE_GLYPHS, iconKey);
}

function buildDuotoneSvg(iconKey, color) {
  const body = DUOTONE_GLYPHS[iconKey];
  if (!body) return "";
  const safeColor = typeof color === "string" && color ? color : "#647082";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">${body.replace(/__C__/g, safeColor)}</svg>`;
}

function getDuotoneDataUri(iconKey, color) {
  if (!hasDuotoneGlyph(iconKey)) return "";
  const safeColor = typeof color === "string" && color ? color : "#647082";
  const cacheKey = `${iconKey}|${safeColor}`;
  const cached = URI_CACHE.get(cacheKey);
  if (cached) return cached;
  const svg = buildDuotoneSvg(iconKey, safeColor);
  const uri = `data:image/svg+xml;base64,${encodeUtf8Base64(svg)}`;
  URI_CACHE.set(cacheKey, uri);
  return uri;
}

module.exports = {
  DUOTONE_GLYPHS,
  encodeUtf8Base64,
  hasDuotoneGlyph,
  buildDuotoneSvg,
  getDuotoneDataUri,
};
