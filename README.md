# 悦记 微信小程序

> 纯粹、高效、治愈的微信云开发双人/个人记账小程序。1:1 还原 BeeCount 经典设计语言，适配 iPhone 16 Pro / 17 Pro 灵动岛与底部安全区域，120Hz 流畅交互体验。

---

## 🌟 核心特性

- **1:1 原生视觉与交互**：沉淀 Honey Gold (`#F8C91C`) 经典品牌暖金色，Tabular 数字字体与高对比度排版。
- **全链路云开发 (WeChat CloudBase)**：单云函数微服务架构 (`yueji`)，聚合路由、原子事务、严格权限校验。
- **多账本协同**：支持个人账本与多成员家庭/情侣共享账本，邀请码一键加入与微信卡片裂变分享。
- **沉浸式记账**：支出/收入/转账三模态，内置 4x4 表达式计算键盘与震动触感反馈 (`vibrateShort`)。
- **精细化图表分析**：月度/年度/全部收支透视、6 个月动态柱状图、分类排行与金银铜勋章。
- **资产与预算管理**：现金、微信、支付宝、借记卡、信用卡净资产统计与分类预算超支预警。
- **极致平台适配**：完整支持微信深色/浅色模式、胶囊按钮避让与 `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`。
- **轻量纯粹**：完全移除本地 AI 与原生 OS 依赖，秒级冷启动与零体积冗余。

---

## 📁 目录结构

```text
agy-wx-beecount/
├── miniprogram/                     # 小程序前端根目录
│   ├── app.js                       # 全局生命周期、云开发初始化与登录引导
│   ├── app.json                     # 全局路由、Window 与 TabBar 配置
│   ├── app.wxss                     # 全局设计规范、CSS Token 与安全区样式
│   ├── sitemap.json                 # 微信搜索索引配置
│   ├── utils/                       # 核心通用工具
│   │   ├── cloud.js                 # callCloud 云函数统一调用与错误拦截封装
│   │   ├── format.js                # 金额 (¥)、日期与百分比格式化
│   │   └── icons.js                 # 收支分类 Emoji、图标库与账户元数据
│   ├── images/                      # 品牌图标与 TabBar 图标资源
│   ├── icons/                       # 资产与社交 SVG 图标集
│   └── pages/                       # 18 个核心页面
│       ├── index/                   # 明细首页（月度卡片、分组流水、右滑删除、更多操作菜单）
│       ├── analytics/               # 图表分析（收支透视、趋势对比、排行榜）
│       ├── ledgers/                 # 账本管理（多账本切换、创建、共享、清空与退出）
│       ├── mine/                    # 个人中心（资料卡片、统计、三大分组功能导航）
│       ├── record/
│       │   ├── editor               # 记账编辑器（计算键盘、分类、转账、票据）
│       │   ├── detail               # 账单详情（金额卡片、多维属性、凭证预览、编辑与删除）
│       │   └── search               # 账单搜索（关键字、维度过滤、操作抽屉）
│       ├── calendar/
│       │   └── calendar             # 日历视图（月度网格打卡、单日收支小计、当日明细）
│       ├── report/
│       │   ├── share_card           # 月度海报（收支总览、双风格切换、Canvas生成图片、分享）
│       │   └── annual_report        # 年度账单（年度收支透视、月度趋势、高光之最、勋章榜）
│       ├── data/
│       │   └── export               # 数据导出（多周期筛选、UTF-8 CSV导出、复制与下载）
│       ├── budget/                  # 预算中心（月度预算、分类预算、超支提示）
│       ├── category/                # 分类管理（收支分类增删改、图标色板）
│       ├── account/
│       │   ├── account              # 资产账户（资产负债卡片、账户列表与配置）
│       │   └── detail               # 账户明细（账户余额校准、历史流水、专属记账入口）
│       ├── share/                   # 邀请共享（8位邀请码、微信好友分享）
│       └── settings/
│           ├── about                # 关于悦记（版本信息、故事、反馈建议）
│           └── help_center          # 帮助中心（折叠面板、分类指南、实时问答检索）
├── cloudfunctions/
│   └── yueji/                       # 核心业务云函数 (WeChat CloudBase)
│       ├── index.js                 # 统一路由网关分发
│       ├── package.json             # wx-server-sdk 依赖定义
│       ├── handlers/                # 业务控制器 (auth, record, ledger, budget, analysis...)
│       ├── actions/                 # 反馈与外部动作
│       ├── shared/                  # 错误码、常量、响应封装
│       └── validators/              # 参数校验与权限策略
├── project.config.json              # 微信开发者工具项目配置
└── .gitignore                       # Git 忽略配置
```

---

## 🚀 快速开始

### 1. 微信开发者工具打开
1. 启动 **微信开发者工具**。
2. 选择 **导入项目**，项目目录指向本仓库根目录。
3. AppID 填入你自己的微信小程序 AppID（或测试号）。
4. 项目配置会自动加载 `miniprogram/` 为小程序根目录，`cloudfunctions/` 为云函数根目录。

### 2. 部署云函数
1. 在微信开发者工具左侧资源管理器中，右键点击 `cloudfunctions/yueji`。
2. 选择 **上传并部署：云端安装依赖**。
3. 在微信云开发控制台中开通云数据库，集合命名根据 handlers 自动索引或首次写入自动生成。

---

## 📄 License
MIT License
