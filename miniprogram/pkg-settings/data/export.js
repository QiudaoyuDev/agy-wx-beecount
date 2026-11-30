/**
 * 蜜记 - 数据导出页面 (export.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { fetchAllRecords, addOneDayYMD } = require("../../utils/record-pager");
const { formatAmount, toCSV, formatDate } = require("../../utils/format");

Page({
  data: {
    loading: true,
    ledgerId: "",
    ledgerName: "",

    // 时间范围选项: 'all' | 'current_month' | 'last_month' | 'current_year' | 'custom'
    rangeOption: "current_month",
    startDate: "",
    endDate: "",

    // 导出状态
    isExporting: false,
    exportProgress: 0,
    hasExported: false,

    // 导出结果
    exportedCount: 0,
    totalExpense: "0.00",
    totalIncome: "0.00",
    csvContent: "",
    csvPreviewLines: [],
    savedFilePath: "",

    // 自定义弹窗
    showExportSheet: false,
    exportSheetItems: [
      { id: "open", label: "查看/发送文件", icon: "/icons/ui/ReceiptText.svg" },
      { id: "copyPath", label: "复制文件系统路径", icon: "/icons/ui/Copy.svg" },
    ],
    showCopyModal: false,

    // 安全区域
    safeBottom: 0,
    hideAmounts: false,
  },

  onLoad() {
    this.initSafeArea();
    this.initDefaultDates();
    this.syncHideAmounts();
    this.initLedger();
  },

  onShow() {
    this.syncHideAmounts();
  },
  onUnload() {
    if (typeof this._unsubLoginReady === "function") { this._unsubLoginReady(); this._unsubLoginReady = null; }
  },

  syncHideAmounts() {
    const nextHide = typeof app.getHideAmounts === 'function' ? app.getHideAmounts() : false;
    if (nextHide !== this.data.hideAmounts) {
      const patch = { hideAmounts: nextHide };
      if (this._rawExportRows) {
        patch.csvPreviewLines = this.buildPreviewLines(this._rawExportRows, nextHide);
      }
      this.setData(patch);
    }
  },

  buildPreviewLines(rows, hidden) {
    return (rows || []).slice(0, 5).map((row) => {
      const displayRow = row.slice(0, 5);
      if (hidden) displayRow[2] = '••••';
      return displayRow.join(' | ');
    });
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  initDefaultDates() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");

    this.setData({
      startDate: `${y}-${m}-01`,
      endDate: `${y}-${m}-${d}`,
    });
  },

  initLedger() {
    this._unsubLoginReady = app.whenLoginReady((loginData) => {
      const currentLedger = loginData.currentLedger || app.globalData.currentLedger;
      if (!currentLedger) {
        this.setData({ loading: false });
        return;
      }

      this.setData({
        loading: false,
        ledgerId: currentLedger._id || "",
        ledgerName: currentLedger.name || "我的蜜记账本",
      });
    });
  },

  onSelectRange(e) {
    const option = e.currentTarget.dataset.range;
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = now.getDate();

    let start = "";
    let end = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

    if (option === "current_month") {
      start = `${y}-${String(m).padStart(2, "0")}-01`;
    } else if (option === "last_month") {
      const lastMonthDate = new Date(y, now.getMonth() - 1, 1);
      const ly = lastMonthDate.getFullYear();
      const lm = lastMonthDate.getMonth() + 1;
      const lastDay = new Date(ly, lm, 0).getDate();
      start = `${ly}-${String(lm).padStart(2, "0")}-01`;
      end = `${ly}-${String(lm).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    } else if (option === "current_year") {
      start = `${y}-01-01`;
    } else if (option === "all") {
      start = "2020-01-01";
    }

    this.setData({
      rangeOption: option,
      startDate: start || this.data.startDate,
      endDate: end || this.data.endDate,
      hasExported: false,
    });
  },

  onStartDateChange(e) {
    const startDate = e.detail.value;
    const patch = { rangeOption: "custom", startDate, hasExported: false };
    if (this.data.endDate && startDate > this.data.endDate) {
      patch.endDate = startDate;
    }
    this.setData(patch);
  },

  onEndDateChange(e) {
    const endDate = e.detail.value;
    const patch = { rangeOption: "custom", endDate, hasExported: false };
    if (this.data.startDate && endDate < this.data.startDate) {
      patch.startDate = endDate;
    }
    this.setData(patch);
  },

  // 执行导出 CSV 逻辑
  async onExportCSV() {
    const { ledgerId, startDate, endDate, rangeOption } = this.data;
    if (!ledgerId) {
      wx.showToast({ title: "未获取到有效账本", icon: "none" });
      return;
    }

    this.setData({
      isExporting: true,
      exportProgress: 10,
      hasExported: false,
    });

    try {
      const queryPayload = {
        ledgerId,
        pageSize: 50,
      };

      if (rangeOption !== "all") {
        queryPayload.start = startDate;
        queryPayload.end = endDate ? (addOneDayYMD(endDate) || endDate) : undefined;
      }

      this.setData({ exportProgress: 30 });

      // 游标全量拉取流水记录（带 snapshotRevision 校验，避免 500 条截断）
      const paged = await fetchAllRecords(queryPayload, {
        showError: false,
        maxPages: 1000,
        callCloud,
        onPage: ({ pageCount }) => {
          this.setData({
            exportProgress: Math.min(80, 30 + pageCount * 5),
          });
        },
      });
      const allRecords = paged.records || [];

      this.setData({ exportProgress: 85 });

      if (allRecords.length === 0) {
        wx.showToast({ title: "所选时间段暂无账单记录", icon: "none" });
        this.setData({
          isExporting: false,
          exportProgress: 0,
        });
        return;
      }

      // 计算汇总
      let sumExp = 0;
      let sumInc = 0;

      // 构建 CSV 表头与行数据
      const headers = ["记账日期", "收支类型", "金额(元)", "分类", "账户", "转入账户", "备注说明", "关联标签", "记录成员"];
      const rows = allRecords.map((r) => {
        const amt = Number(r.amount) || 0;
        if (r.type === "expense") sumExp += amt;
        else if (r.type === "income") sumInc += amt;

        const typeLabel = r.type === "expense" ? "支出" : r.type === "income" ? "收入" : "转账";
        const dateStr = r.date || (r.createdAt ? formatDate(r.createdAt, "YYYY-MM-DD") : "");
        const tagsStr = Array.isArray(r.tags) ? r.tags.join(";") : "";
        const creator = r.memberName || (r.creator && r.creator.nickName) || r.ownerName || "";
        const toAccount = r.type === "transfer" ? (r.toAccount || "") : "";
        const noteText = r.note || r.remark || "";

        return [
          dateStr,
          typeLabel,
          amt.toFixed(2),
          r.categoryName || "其他",
          r.account || r.accountName || "现金",
          toAccount,
          noteText,
          tagsStr,
          creator,
        ];
      });

      const csvString = toCSV(headers, rows);
      this._rawExportRows = rows;
      const previewLines = this.buildPreviewLines(rows, this.data.hideAmounts);

      this.setData({
        isExporting: false,
        exportProgress: 100,
        hasExported: true,
        exportedCount: allRecords.length,
        totalExpense: formatAmount(sumExp, { showSymbol: false }),
        totalIncome: formatAmount(sumInc, { showSymbol: false }),
        csvContent: csvString,
        csvPreviewLines: previewLines,
      });

      wx.showToast({ title: `成功导出 ${allRecords.length} 笔账单`, icon: "success" });
    } catch (err) {
      console.error("[ExportPage] onExportCSV error:", err);
      this.setData({ isExporting: false, exportProgress: 0 });
      wx.showToast({ title: err.message || "导出失败，请重试", icon: "none" });
    }
  },

  // 一键复制到剪贴板
  onCopyCSV() {
    const { csvContent } = this.data;
    if (!csvContent) return;

    wx.setClipboardData({
      data: csvContent,
      success: () => {
        this.setData({ showCopyModal: true });
      },
    });
  },

  onCloseCopyModal() {
    this.setData({ showCopyModal: false });
  },

  // 保存为本地 CSV 文件 (使用自定义 bee-action-sheet)
  onSaveFile() {
    const { csvContent, ledgerName } = this.data;
    if (!csvContent) return;

    try {
      const fs = wx.getFileSystemManager();
      const ts = Date.now();
      const cleanName = (ledgerName || "蜜记").replace(/[\/\\:*?"<>|]/g, "_");
      const filePath = `${wx.env.USER_DATA_PATH}/${cleanName}_账单_${ts}.csv`;

      fs.writeFile({
        filePath,
        data: csvContent,
        encoding: "utf8",
        success: () => {
          this.setData({
            savedFilePath: filePath,
            showExportSheet: true,
          });
        },
        fail: (writeErr) => {
          console.error("writeFile fail:", writeErr);
          wx.showToast({ title: "保存文件失败", icon: "none" });
        },
      });
    } catch (e) {
      console.error("Save file error:", e);
      wx.showToast({ title: "环境不支持文件落地", icon: "none" });
    }
  },

  onCloseExportSheet() {
    this.setData({ showExportSheet: false });
  },

  onExportSheetSelect(e) {
    const actionId = e.detail.id;
    const filePath = this.data.savedFilePath;
    this.setData({ showExportSheet: false });

    if (actionId === "open") {
      wx.openDocument({
        filePath,
        fileType: "csv",
        showMenu: true,
        success: () => console.log("Open document success"),
        fail: (openErr) => {
          console.warn("openDocument fail:", openErr);
          wx.showToast({ title: "已保存至本地环境", icon: "success" });
        },
      });
    } else if (actionId === "copyPath") {
      wx.setClipboardData({ data: filePath });
    }
  },
});
