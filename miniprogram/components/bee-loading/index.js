Component({
  externalClasses: ['class'],
  properties: {
    // 是否显示（默认为 true，兼容 <bee-loading wx:if="{{loading}}" /> 写法）
    show: { type: Boolean, value: true },
    // 形态：brand | block | inline | overlay
    variant: { type: String, value: 'block' },
    // 主提示文案
    text: { type: String, value: '' },
    // 辅助提示文案（如慢请求安抚文案）
    subText: { type: String, value: '' },
    // 品牌启动/同步主标题（brand 形态）
    title: { type: String, value: '' },
    // 品牌启动/同步副标题（brand 形态）
    subtitle: { type: String, value: '' },
    // 透明底小蜜蜂 Logo 资源路径
    logoSrc: { type: String, value: '/images/logo_216.png' },
    // 页面注入的动态主题变量样式（跨组件样式隔离传递 --bee-primary 等）
    appearanceStyle: { type: String, value: '' },
    dark: { type: Boolean, value: false },
    // 是否启用动效（由页面 appearance.animationEnabled 传入，关闭时静态化）
    animationEnabled: { type: Boolean, value: true },
  },
  lifetimes: {
    attached() {
      if (this.data.variant !== 'overlay' || typeof getCurrentPages !== 'function') return;
      try {
        const pages = getCurrentPages();
        const page = Array.isArray(pages) && pages.length > 0 ? pages[pages.length - 1] : null;
        if (!page) return;
        this._boundPage = page;
        page._brandLoadingOverlayCount = (page._brandLoadingOverlayCount || 0) + 1;
        page._brandLoadingMounted = true;
      } catch (_) {}
    },
    detached() {
      const page = this._boundPage;
      this._boundPage = null;
      if (!page) return;
      page._brandLoadingOverlayCount = Math.max(0, (page._brandLoadingOverlayCount || 1) - 1);
      page._brandLoadingMounted = page._brandLoadingOverlayCount > 0;
    },
  },
  methods: {
    noop() {},
  },
});
