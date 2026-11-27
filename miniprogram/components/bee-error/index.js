Component({
  externalClasses: ['class'],
  properties: {
    // 是否降级条模式（保留旧数据时的顶部提示）
    compact: { type: Boolean, value: false },
    // 错误主文案
    message: { type: String, value: '加载失败，请重试' },
    // 补充文案（降级条中的时间等）
    extra: { type: String, value: '' },
    // 说明文案（整页模式）
    desc: { type: String, value: '' },
    // 重试按钮文案；为空则不展示
    retryText: { type: String, value: '重试' },
    appearanceStyle: { type: String, value: '' },
    dark: { type: Boolean, value: false },
  },
  methods: {
    onRetry() {
      this.triggerEvent('retry');
    },
  },
});
