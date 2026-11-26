Component({
  externalClasses: ['class'],
  properties: {
    // 形态：dashboard | list | profile | analytics | assets | calendar
    variant: { type: String, value: 'dashboard' },
    // 主题外观样式变量（组件样式隔离时由宿主页面透传）
    appearanceStyle: { type: String, value: '' },
    dark: { type: Boolean, value: false },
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
