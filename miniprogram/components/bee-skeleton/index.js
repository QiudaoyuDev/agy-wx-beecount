Component({
  externalClasses: ['class'],
  properties: {
    // 形态：dashboard | list | profile
    variant: { type: String, value: 'dashboard' },
    // 是否启用动效
    animationEnabled: { type: Boolean, value: true },
    // 无障碍标签
    ariaLabel: { type: String, value: '内容加载中' },
    // list 形态：行数
    listRows: { type: Number, value: 4 },
    // list 形态：是否两行结构
    twoLine: { type: Boolean, value: true },
    // list 形态：是否显示标题条
    showHeader: { type: Boolean, value: true },
  },
});
