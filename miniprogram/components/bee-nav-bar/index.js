Component({
  options: {
    multipleSlots: true,
    styleIsolation: 'apply-shared',
  },
  properties: {
    title: { type: String, value: '' },
    align: { type: String, value: 'center' },
    transparent: { type: Boolean, value: false },
    frosted: { type: Boolean, value: true },
    dark: { type: Boolean, value: false },
    appearanceStyle: { type: String, value: '' },
    placeholder: { type: Boolean, value: true },
  },
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    totalHeight: 64,
    capsuleInsetRight: 96,
  },
  lifetimes: {
    attached() {
      this.measureNav();
    },
  },
  methods: {
    measureNav() {
      let statusBarHeight = 20;
      let windowWidth = 375;
      try {
        const win = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
        if (win && typeof win.statusBarHeight === 'number') {
          statusBarHeight = win.statusBarHeight;
        }
        if (win && typeof win.windowWidth === 'number' && win.windowWidth > 0) {
          windowWidth = win.windowWidth;
        }
      } catch (_) {}

      let navBarHeight = 44;
      let capsuleInsetRight = 96;
      try {
        if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
          const rect = wx.getMenuButtonBoundingClientRect();
          if (rect && rect.height > 0 && rect.top >= statusBarHeight) {
            navBarHeight = Math.max(40, (rect.top - statusBarHeight) * 2 + rect.height);
            capsuleInsetRight = Math.max(88, windowWidth - rect.left + 8);
          }
        }
      } catch (_) {}

      const totalHeight = statusBarHeight + navBarHeight;
      this.setData({ statusBarHeight, navBarHeight, totalHeight, capsuleInsetRight });
      this.triggerEvent('ready', { statusBarHeight, navBarHeight, totalHeight, capsuleInsetRight });
    },
  },
});
