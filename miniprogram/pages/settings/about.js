/**
 * 蜜蜂记账 - 关于我们与反馈建议 (about.js)
 * 1:1 匹配 BeeCount Flutter AboutPage
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");

const FEEDBACK_TYPES = [
  { key: "feature", label: "功能建议", emoji: "💡" },
  { key: "bug", label: "问题反馈", emoji: "🐞" },
  { key: "improvement", label: "体验优化", emoji: "🚀" },
  { key: "other", label: "其他意见", emoji: "💬" },
];

Page({
  data: {
    version: "1.0.0",
    feedbackTypes: FEEDBACK_TYPES,
    selectedType: "feature",
    feedbackContent: "",
    uploadedImages: [], // 本地临时路径
    cloudImageIds: [],  // 上传后的 cloud:// ID
    isSubmitting: false,

    // 安全区域
    safeBottom: 0,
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
    wx.showModal({
      title: "关于蜜蜂记账",
      content: "蜜蜂记账诞生于对极简生活与家庭协作的美好追求。我们希望用最轻快纯粹的体验，帮助每个人和小家清晰打理财务，如蜜蜂筑巢般积累点滴幸福。\n\n项目完全开源，感谢所有陪伴蜜蜂成长的贡献者与用户！",
      showCancel: false,
      confirmText: "温暖前行",
      confirmColor: "#F8C91C",
    });
  },

  // 复制社交/官网链接
  onCopySocialLink(e) {
    const type = e.currentTarget.dataset.type;
    let url = "";
    let name = "";

    switch (type) {
      case "website":
        url = "https://beecount.app";
        name = "官方网站";
        break;
      case "github":
        url = "https://github.com/TNT-Likely/BeeCount";
        name = "GitHub 开源仓库";
        break;
      case "xiaohongshu":
        url = "https://xhslink.com/m/8K1ekg7EFOq";
        name = "小红书官方号";
        break;
      case "douyin":
        url = "https://v.douyin.com/YG7tUweYYyQ/";
        name = "抖音官方号";
        break;
      default:
        url = "https://github.com/TNT-Likely/BeeCount";
        name = "项目主页";
    }

    wx.setClipboardData({
      data: url,
      success: () => {
        wx.showToast({
          title: `${name}链接已复制`,
          icon: "success",
        });
      },
    });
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
      });

      wx.showModal({
        title: "感谢反馈",
        content: "我们已收到您的宝贵意见，蜜蜂团队会认真阅读并持续打磨产品体验！",
        showCancel: false,
        confirmColor: "#F8C91C",
      });
    } catch (err) {
      this.setData({ isSubmitting: false });
      wx.hideLoading();
      console.error("[AboutPage] onSubmitFeedback error:", err);
      wx.showToast({ title: err.message || "提交失败，请重试", icon: "none" });
    }
  },
});
