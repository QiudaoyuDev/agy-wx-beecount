Component({
  externalClasses: ['class'],
  properties: {
    // 插画地址，默认品牌蜜蜂 logo
    icon: { type: String, value: '' },
    // 主标题
    title: { type: String, value: '' },
    // 说明文案
    desc: { type: String, value: '' },
    // 主行动按钮文案；为空则不展示 CTA
    ctaText: { type: String, value: '' },
    // 紧凑插画（用于区块内空态）
    compact: { type: Boolean, value: false },
    // 是否启用动效
    animationEnabled: { type: Boolean, value: true },
    appearanceStyle: { type: String, value: '' },
    dark: { type: Boolean, value: false },
  },
  methods: {
    onAction() {
      this.triggerEvent('action');
    },
  },
});
