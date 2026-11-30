/**
 * 蜜记 - 帮助中心与指南 (help_center.js)
 */
const app = getApp();

const HELP_TOPICS = [
  {
    id: "record_1",
    category: "record",
    categoryName: "记账指引",
    question: "如何快速记录一笔支出、收入或转账？",
    answer: "点击底部「记账」或首页「随手记一笔」，先选择支出或收入分类，再输入金额并补充账户、日期、标签、凭证和备注。金额键盘支持「+ − × ÷」四则运算。保存后可选择「再记一笔」继续记录；转账可在记账页切换到「转账」后填写账户与金额。",
  },
  {
    id: "record_2",
    category: "record",
    categoryName: "记账指引",
    question: "如何给消费记录添加票据或小票凭证照片？",
    answer: "在记账页面点击工具栏的「凭证」按钮，可直接拍照或从微信相册选取消费收据、电子发票或账单截图。凭证会加密保存在云端，您随时可在账单详情中点击放大查看。",
  },
  {
    id: "record_3",
    category: "record",
    categoryName: "记账指引",
    question: "如何自定义分类名称、图标和专属颜色？",
    answer: "在「我的」页面点击「分类与标签 - 分类管理」，支持支出分类与收入分类的分别配置。点击已有分类卡片可重命名或修改线性图标与 8 大主题色族；点击「新建分类」可添加属于您的专属消费品类。",
  },
  {
    id: "account_1",
    category: "account",
    categoryName: "资产管理",
    question: "资产账户与负债账户（信用卡）有什么区别？",
    answer: "现金、微信支付、支付宝与银行储蓄卡为资产账户，计入您的正向总资产；信用卡等透支信用工具为负债账户，记录当前待还金额。净资产 = 总资产 - 总负债，帮您全盘掌握财务健康状况。",
  },
  {
    id: "account_2",
    category: "account",
    categoryName: "资产管理",
    question: "如何校准或调整账户的实际可用余额？",
    answer: "进入「资产账户」页面，点击任意账户卡片，输入当前银行卡或微信钱包的真实资金数值，点击确认保存即可一键完成校准，系统会自动维护资金池动态。",
  },
  {
    id: "share_1",
    category: "share",
    categoryName: "共享协作",
    question: "如何邀请伴侣或家庭成员共同记账？",
    answer: "在「账本」管理页面或「我的-邀请加入」进入协作页面。生成专属 8 位协作邀请码或直接点击「微信分享给好友」。对方点击微信卡片即可一键加入共享蜜巢，实时双向同步收支流水。",
  },
  {
    id: "share_2",
    category: "share",
    categoryName: "共享协作",
    question: "蜜巢共享账本的所有者与普通成员权限有何不同？",
    answer: "账本所有者拥有预算限额调整、账户配置、成员管理和账本删除权限；普通协作成员拥有完整的记账、修改自己记账、查看明细与图表分析权限，既保证协同自由又防误操作。",
  },
  {
    id: "budget_1",
    category: "budget",
    categoryName: "预算与导出",
    question: "月度总预算与分类预算如何协同工作？",
    answer: "在「预算设置」中可设立全月总消费额度（如 ¥5,000），同时可为餐饮、购物等特定大项设立子预算。页面将实时展示消耗百分比与三阶预警状态（充裕主题色、接近琥珀色、超支预警红），并贴心计算日均可用金额。",
  },
  {
    id: "budget_2",
    category: "budget",
    categoryName: "预算与导出",
    question: "如何将账单数据导出到电脑 Excel 或 Numbers？",
    answer: "进入「我的-数据导出」，选择需要导出的时间范围（本月/今年/全部），点击「开始生成 CSV 数据」。生成后可点击「一键复制 CSV」发送至微信电脑端，或点击「保存为文件」直接发送给微信好友。",
  },
];

const DEFAULT_EXPANDED_IDS = []; // 进入帮助中心时所有条目默认收起

// 将整段答案按中文句读拆成编号要点，仅用于展开区结构化展示；answer 原文保留供搜索。
function toAnswerPoints(answer) {
  const sentences = String(answer || "").match(/[^。；？!]+[。；？!]?/g) || [];
  return sentences
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, index) => ({ no: index + 1, text }));
}

function enrichTopic(item) {
  return { ...item, answerPoints: toAnswerPoints(item.answer) };
}

Page({
  data: {
    activeCategory: "all",
    searchKeyword: "",
    allTopics: HELP_TOPICS.map(enrichTopic),
    filteredTopics: HELP_TOPICS.map((item) => ({
      ...enrichTopic(item),
      expanded: DEFAULT_EXPANDED_IDS.indexOf(item.id) >= 0,
    })),
    expandedIds: [...DEFAULT_EXPANDED_IDS],

    // 安全区域
    safeBottom: 0,
  },

  onLoad() {
    this.initSafeArea();
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  // 分类筛选
  onSelectCategory(e) {
    const cat = e.currentTarget.dataset.category;
    this.setData({ activeCategory: cat }, () => {
      this.filterTopics();
    });
  },

  // 搜索关键字输入
  onSearchInput(e) {
    const keyword = e.detail.value.trim().toLowerCase();
    this.setData({ searchKeyword: keyword }, () => {
      this.filterTopics();
    });
  },

  onClearSearch() {
    this.setData({ searchKeyword: "" }, () => {
      this.filterTopics();
    });
  },

  // 过滤逻辑
  filterTopics() {
    const { allTopics, activeCategory, searchKeyword, expandedIds } = this.data;
    let list = allTopics;

    if (activeCategory !== "all") {
      list = list.filter((item) => item.category === activeCategory);
    }

    if (searchKeyword) {
      list = list.filter(
        (item) =>
          item.question.toLowerCase().includes(searchKeyword) ||
          item.answer.toLowerCase().includes(searchKeyword) ||
          item.categoryName.toLowerCase().includes(searchKeyword)
      );
    }

    // WXML 表达式不支持方法调用，展开状态需在 JS 侧预先计算到每个条目上。
    this.setData({
      filteredTopics: list.map((item) => ({
        ...item,
        expanded: expandedIds.indexOf(item.id) >= 0,
      })),
    });
  },

  // 展开/收起手风琴
  onToggleItem(e) {
    const id = e.currentTarget.dataset.id;
    const { expandedIds, filteredTopics } = this.data;
    const index = expandedIds.indexOf(id);

    let updated = [...expandedIds];
    if (index >= 0) {
      updated.splice(index, 1);
    } else {
      updated.push(id);
    }

    // 同时更新列表项的 expanded 字段，供 WXML 直接读取。
    const topicIndex = filteredTopics.findIndex((item) => item.id === id);
    const patch = { expandedIds: updated };
    if (topicIndex >= 0) {
      patch[`filteredTopics[${topicIndex}].expanded`] = index < 0;
    }
    this.setData(patch);
  },
});
