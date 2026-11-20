Component({
  externalClasses: ['class'],
  properties: {
    // 是否显示
    show: { type: Boolean, value: false },
    // 形态：inline | block | overlay
    variant: { type: String, value: 'block' },
    // 提示文案
    text: { type: String, value: '' },
    // 是否启用动效（由页面 appearance.animationEnabled 传入，关闭时静态化）
    animationEnabled: { type: Boolean, value: true },
  },
  methods: {
    noop() {},
  },
});
