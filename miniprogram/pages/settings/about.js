/**
 * 蜜记 - 关于我们与反馈建议 (about.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");

const FEEDBACK_TYPES = [
  { key: "feature", label: "功能建议", emoji: "💡", icon: "/icons/ui/Lightbulb.svg" },
  { key: "bug", label: "问题反馈", emoji: "🐞", icon: "/icons/ui/Bug.svg" },
  { key: "improvement", label: "体验优化", emoji: "🚀", icon: "/icons/ui/Zap.svg" },
  { key: "other", label: "其他意见", emoji: "💬", icon: "/icons/ui/MessageSquare.svg" },
];

Page({
  data: {
    version: "0.0.1",
    introText: "蜜记账本是一款轻快温暖的个人与家庭记账小程序。支持多人共享账本、账户净资产管理、智能分类与预算洞察。像小蜜蜂采蜜般积攒点滴财富，界面纯净无干扰，3秒轻松随手记，让每笔收支清晰明了，见账心悦。",
    features: [
      { icon: "/icons/ui/Zap.svg", title: "3秒极速记账", desc: "纯净界面无干扰，分类直选与凭证保存" },
      { icon: "/images/logo_216.png", title: "多人协同蜜巢", desc: "家庭情侣账本，多端流水实时同步" },
      { icon: "/icons/ui/ChartColumn.svg", title: "账户与净资产", desc: "资产与负债统一视图，看清资金全景" },
      { icon: "/icons/ui/Sprout.svg", title: "预算与洞察", desc: "智能预算监控，月度年度多维分析" },
    ],
    feedbackTypes: FEEDBACK_TYPES,
    selectedType: "feature",
    feedbackContent: "",
    uploadedImages: [], // 本地临时路径
    cloudImageIds: [],  // 上传后的 cloud:// ID
    isSubmitting: false,

    // 安全区域
    safeBottom: 0,
    showStoryModal: false,
    showFeedbackSuccessModal: false,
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

  // 选择反馈类型
  onSelectType(e) {
    this.setData({
      selectedType: e.currentTarget.dataset.type,
    });
  },

  // 输入反馈内容
  onContentInput(e) {
    this.setData({
      feedbackContent: e.detail.value,
    });
  },

  // 选择上传截图
  onChooseImage() {
    const currentCount = this.data.uploadedImages.length;
    if (currentCount >= 3) {
      wx.showToast({ title: "最多上传3张截图", icon: "none" });
      return;
    }

    wx.chooseMedia({
      count: 3 - currentCount,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (res) => {
        const newImages = (res.tempFiles || []).map(f => f.tempFilePath);
        this.setData({
          uploadedImages: [...this.data.uploadedImages, ...newImages],
        });
      },
    });
  },

  // 删除已选截图
  onRemoveImage(e) {
    const index = e.currentTarget.dataset.index;
    const images = [...this.data.uploadedImages];
    images.splice(index, 1);
    this.setData({ uploadedImages: images });
  },

  // 提交反馈
  async onSubmitFeedback() {
    const { selectedType, feedbackContent, uploadedImages, isSubmitting } = this.data;
    const trimmed = String(feedbackContent || "").trim();

    if (isSubmitting) return;

    if (!trimmed) {
      wx.showToast({ title: "请填写反馈内容", icon: "none" });
      return;
    }

    if (trimmed.length > 200) {
      wx.showToast({ title: "反馈内容最多不超过200字", icon: "none" });
      return;
    }

    this.setData({ isSubmitting: true });
    wx.showLoading({ title: "正在提交反馈...", mask: true });

    try {
      // 1. 若有截图，先并发上传至云存储
      let cloudIds = [];
      if (uploadedImages.length > 0) {
        const uploadPromises = uploadedImages.map((filePath, i) => {
          const cloudPath = `feedback/fb_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}.png`;
          return wx.cloud.uploadFile({
            cloudPath,
            filePath,
          }).then(res => res.fileID);
        });

        cloudIds = await Promise.all(uploadPromises);
      }

      // 2. 调用 feedback/create 云函数
      await callCloud("feedback/create", {
        type: selectedType,
        content: trimmed,
        images: cloudIds,
      });

      wx.hideLoading();
      this.setData({
        isSubmitting: false,
        feedbackContent: "",
        uploadedImages: [],
        cloudImageIds: [],
        showFeedbackSuccessModal: true,
      });
    } catch (err) {
      this.setData({ isSubmitting: false });
      wx.hideLoading();
      console.error("[AboutPage] onSubmitFeedback error:", err);
      wx.showToast({ title: err.message || "提交失败，请重试", icon: "none" });
    }
  },

  onCloseFeedbackSuccessModal() {
    this.setData({ showFeedbackSuccessModal: false });
  },
});
