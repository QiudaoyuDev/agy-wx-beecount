/**
 * 蜜记 - 格式化工具 (货币、日期、相对时间)
 */

/**
 * 格式化货币金额
 * @param {number|string} amount 金额
 * @param {object} options 选项
 *   - showSymbol: 是否显示货币符号 (默认 true)
 *   - symbol: 货币符号 (默认 '¥')
 *   - precision: 小数点位数 (默认 2)
 *   - forceSign: 是否强制正负号 (默认 false)
 *   - grouping: 是否使用千分符 (默认 true)
 * @returns {string} 格式化后的金额字符串，例如 "¥1,234.56"
 */
function formatAmount(amount, options = {}) {
  const {
    showSymbol = true,
    symbol = "¥",
    precision = 2,
    forceSign = false,
    grouping = true,
  } = options;

  const num = Number(amount);
  if (isNaN(num)) return showSymbol ? `${symbol}0.00` : "0.00";

  const isNegative = num < 0;
  const absNum = Math.abs(num);
  let formatted = absNum.toFixed(precision);

  if (grouping) {
    const parts = formatted.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    formatted = parts.join(".");
  }

  let sign = "";
  if (isNegative) {
    sign = "-";
  } else if (forceSign && num > 0) {
    sign = "+";
  }

  return showSymbol ? `${sign}${symbol}${formatted}` : `${sign}${formatted}`;
}

/**
 * 拆分金额为整数部分与小数部分（便于小字体渲染小数）
 * @param {number|string} amount 
 * @param {number} precision 
 * @returns {{ integer: string, decimal: string, sign: string, symbol: string }}
 */
function splitAmount(amount, precision = 2) {
  const num = Number(amount);
  if (isNaN(num)) {
    return { integer: "0", decimal: ".00", sign: "", symbol: "¥" };
  }

  const isNegative = num < 0;
  const absNum = Math.abs(num);
  const formatted = absNum.toFixed(precision);
  const parts = formatted.split(".");

  const integer = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimal = parts[1] !== undefined ? `.${parts[1]}` : "";

  return {
    integer,
    decimal,
    sign: isNegative ? "-" : "",
    symbol: "¥",
  };
}

/**
 * 解析日期对象或时间戳
 * @param {Date|number|string} dateInput
 * @returns {Date}
 */
function toDate(dateInput) {
  if (!dateInput) return new Date();
  if (dateInput instanceof Date) return dateInput;
  if (typeof dateInput === "string") {
    // 处理 iOS 格式兼容 (将 - 替换为 /)
    const normalized = dateInput.replace(/-/g, "/");
    return new Date(normalized);
  }
  return new Date(dateInput);
}

/**
 * 补零
 */
function padZero(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * 格式化日期
 * @param {Date|number|string} dateInput 
 * @param {string} pattern 格式，如 'YYYY-MM-DD', 'YYYY年MM月DD日', 'YYYY-MM-DD HH:mm'
 * @returns {string}
 */
function formatDate(dateInput, pattern = "YYYY-MM-DD") {
  const date = toDate(dateInput);
  if (isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = padZero(date.getMonth() + 1);
  const day = padZero(date.getDate());
  const hours = padZero(date.getHours());
  const minutes = padZero(date.getMinutes());
  const seconds = padZero(date.getSeconds());

  return pattern
    .replace("YYYY", year)
    .replace("MM", month)
    .replace("DD", day)
    .replace("HH", hours)
    .replace("mm", minutes)
    .replace("ss", seconds);
}

/**
 * 相对日期格式化 (今天、昨天、前天、本周X、或日期)
 * @param {Date|number|string} dateInput 
 * @returns {string}
 */
function formatRelativeDate(dateInput) {
  const target = toDate(dateInput);
  if (isNaN(target.getTime())) return "";

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();

  const diffDays = Math.round((todayStart - targetStart) / (24 * 3600 * 1000));

  if (diffDays === 0) return "今天";
  if (diffDays === 1) return "昨天";
  if (diffDays === 2) return "前天";

  const weekDays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  if (diffDays > 2 && diffDays < 7) {
    return weekDays[target.getDay()];
  }

  if (target.getFullYear() === now.getFullYear()) {
    return `${target.getMonth() + 1}月${target.getDate()}日`;
  }

  return `${target.getFullYear()}年${target.getMonth() + 1}月${target.getDate()}日`;
}

/**
 * 格式化百分比
 * @param {number} rate 0.25 -> "25.0%"
 * @param {number} decimals 
 * @returns {string}
 */
function formatPercent(rate, decimals = 1) {
  const num = Number(rate);
  if (isNaN(num)) return "0%";
  return `${(num * 100).toFixed(decimals)}%`;
}

/**
 * 获取某年某月的天数
 * @param {number} year 
 * @param {number} month 1-12
 * @returns {number}
 */
function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

/**
 * 格式化 CSV 文本（带 UTF-8 BOM 便于 Excel 正确解析中文）
 * @param {string[]} headers 
 * @param {Array<Array<any>>} rows 
 * @returns {string}
 */
function toCSV(headers, rows) {
  const escapeCell = (val) => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const headerLine = headers.map(escapeCell).join(",");
  const dataLines = rows.map((row) => row.map(escapeCell).join(","));
  return "\uFEFF" + [headerLine, ...dataLines].join("\r\n");
}

function formatDisplayAmount(amount, options = {}) {
  const { hidden = false, mask = "••••", showSymbol = true, symbol = "¥", ...rest } = options;
  if (hidden) {
    return showSymbol ? `${symbol}${mask}` : mask;
  }
  return formatAmount(amount, { showSymbol, symbol, ...rest });
}

module.exports = {
  formatAmount,
  formatDisplayAmount,
  splitAmount,
  formatDate,
  formatRelativeDate,
  formatPercent,
  toDate,
  getDaysInMonth,
  toCSV,
};
