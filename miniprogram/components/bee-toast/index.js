Component({
  externalClasses: ['class'],
  properties: {
    show: { type: Boolean, value: false },
    text: { type: String, value: '' },
    // 语义形态：success | info | error
    variant: { type: String, value: 'success' },
    // 页面注入的动态主题变量样式
    appearanceStyle: { type: String, value: '' },
    dark: { type: Boolean, value: false },
  },
  methods: {
    noop() {},
  },
});
