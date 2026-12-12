Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
      observer(val) {
        // 与 bee-confirm 一致：保留节点播放退出动画后再卸载。
        if (this._exitTimer) { clearTimeout(this._exitTimer); this._exitTimer = null; }
        if (val) {
          this.setData({ innerShow: true, mounted: true });
        } else {
          this.setData({ innerShow: false });
          this._exitTimer = setTimeout(() => {
            this._exitTimer = null;
            if (!this.data.visible) this.setData({ mounted: false });
          }, 260);
        }
      },
    },
    title: {
      type: String,
      value: '',
    },
    titleIcon: {
      type: String,
      value: '',
    },
    subtitle: {
      type: String,
      value: '',
    },
    items: {
      type: Array,
      value: [],
    },
    selectedId: {
      type: String,
      value: '',
    },
    cancelText: {
      type: String,
      value: '取消',
    },
    showCancel: {
      type: Boolean,
      value: true,
    },
    busy: {
      type: Boolean,
      value: false,
    },
    appearanceStyle: {
      type: String,
      value: '',
    },
    maskClosable: {
      type: Boolean,
      value: true,
    },
    dark: {
      type: Boolean,
      value: false,
    },
    useSlot: {
      type: Boolean,
      value: false,
    },
    keyboardHeight: {
      type: Number,
      value: 0,
    },
    hideHeader: {
      type: Boolean,
      value: false,
    },
    maxHeight: {
      type: String,
      value: '',
    },
  },
  data: {
    innerShow: false,
    mounted: false,
  },
  lifetimes: {
    attached() {
      if (this.data.visible) this.setData({ innerShow: true, mounted: true });
    },
    detached() {
      if (this._exitTimer) { clearTimeout(this._exitTimer); this._exitTimer = null; }
    },
  },
  methods: {
    onSelectItem(e) {
      if (this.data.busy) return;
      const { id, index } = e.currentTarget.dataset;
      const item = this.data.items[index];
      if (!item || item.disabled) return;
      this.triggerEvent('select', { id, item, index });
    },
    onCancel() {
      if (this.data.busy) return;
      this.triggerEvent('cancel');
    },
    onTapOverlay() {
      if (!this.data.maskClosable || this.data.busy) return;
      this.triggerEvent('cancel');
    },
    preventBubble() {},
    preventTouchMove() {},
  },
});
