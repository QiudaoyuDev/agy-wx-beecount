Component({
  options: {
    multipleSlots: true,
  },
  properties: {
    visible: {
      type: Boolean,
      value: false,
      observer(val) {
        this.setData({ innerShow: !!val });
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
  },
  data: {
    innerShow: false,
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
