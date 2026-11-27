Component({
  options: {
    multipleSlots: true,
  },
  properties: {
    visible: {
      type: Boolean,
      value: false,
      observer(val) {
        // 退出动画：visible 变 false 时先保留节点并移除 show 类，让 WXSS 的
        // opacity/transform transition 有机会播放，延时后再真正卸载。
        // 若直接 wx:if="{{visible}}"，节点被瞬间移除，退出动画永远看不到。
        if (this._exitTimer) { clearTimeout(this._exitTimer); this._exitTimer = null; }
        if (val) {
          this.setData({ innerShow: true, mounted: true });
        } else {
          this.setData({ innerShow: false });
          this._exitTimer = setTimeout(() => {
            this._exitTimer = null;
            if (!this.data.visible) this.setData({ mounted: false });
          }, 240);
        }
      },
    },
    title: {
      type: String,
      value: '提示',
    },
    content: {
      type: String,
      value: '',
    },
    confirmText: {
      type: String,
      value: '确认',
    },
    cancelText: {
      type: String,
      value: '取消',
    },
    showCancel: {
      type: Boolean,
      value: true,
    },
    variant: {
      type: String,
      value: 'normal', // 'normal' | 'danger'
    },
    icon: {
      type: String,
      value: '',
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
  },
  data: {
    innerShow: false,
    mounted: false,
  },
  lifetimes: {
    attached() {
      // 页面首次渲染就传入 visible=true 时 observer 可能不触发，这里兜底挂载。
      if (this.data.visible) this.setData({ innerShow: true, mounted: true });
    },
    detached() {
      if (this._exitTimer) { clearTimeout(this._exitTimer); this._exitTimer = null; }
    },
  },
  methods: {
    onConfirm() {
      if (this.data.busy) return;
      this.triggerEvent('confirm');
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
