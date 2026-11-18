Component({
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
  },
  data: {
    innerShow: false,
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
