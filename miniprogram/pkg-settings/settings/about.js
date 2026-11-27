/**
 * 蜜记 - 关于我们 (about.js)
 */
const app = getApp();
const { buildAppShareConfig, buildAppTimelineConfig } = require("../../utils/share");

Page({
  data: {
    version: "0.0.27",
    introText: "蜜记账本是一款轻快温暖的个人与家庭记账小程序。支持多人共享账本、账户净资产管理、智能分类与预算洞察。像小蜜蜂采蜜般积攒点滴财富，界面纯净无干扰，3秒轻松随手记，让每笔收支清晰明了，见账心悦。",
    features: [
      { icon: "/icons/ui/Zap.svg", title: "3秒极速记账", desc: "纯净界面无干扰，极简分类与凭证保存" },
      { icon: "/icons/ui/Users.svg", title: "多人协同蜜巢", desc: "家庭情侣账本，多端流水实时同步" },
      { icon: "/icons/ui/ChartColumn.svg", title: "账户与净资产", desc: "资产与负债统一视图，看清资金全景" },
      { icon: "/icons/ui/Sprout.svg", title: "预算与洞察", desc: "智能限额监控，月度年度多维分析" },
    ],

    // 安全区域
    safeBottom: 0,
    showStoryModal: false,
  },

  onLoad() {
    this.initSafeArea();
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  // 开发者故事弹窗
  onShowDeveloperStory() {
    this.setData({ showStoryModal: true });
  },

  onCloseStoryModal() {
    this.setData({ showStoryModal: false });
  },

  onShareAppMessage() {
    return buildAppShareConfig();
  },

  onShareTimeline() {
    return buildAppTimelineConfig();
  },
});
