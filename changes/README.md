# 蜜记账本变更归档目录 (`changes/`)

本目录用于沉淀**蜜记账本（BeeCount）**日常需求开发与多模块 Bug 定位修复的完整上下文记录，为工程追溯、代码审查与未来的自动化评测 / AI Harness 落地提供结构化事实源。

## 1. 目录结构

所有变更记录按 `YYYY/MM/DD/<change-id>/change.md` 日期扁平化存放：

```text
changes/
├── README.md               # 本说明文档
├── template.md             # 标准变更记录模板
└── 2026/
    └── 11/
        └── 23/
            └── fix-dashboard-cache-race/
                └── change.md
```

- `<change-id>` 命名规则：全小写英文、中划线分隔，清晰反映变更动作（如 `feat-first-ledger-wizard`, `fix-account-delete-snapshot-conflict`, `refactor-pkg-record-split`）。

## 2. 触发条件

在以下场景开始实施前或方案对齐阶段，必须在对应日期目录下创建 `change.md`：

1. **需求开发（Feature）**：新增页面、交互流程改造、分包调整、前后端路由与数据契约扩展；
2. **多模块 Bug 定位修复（Multi-module Bugfix）**：
   - 跨两个及以上模块/文件协同定位与修复的问题（如 Page ↔ Component、客户端 ↔ 云函数、云函数 ↔ 数据库事务）；
   - 涉及异步竞态、代次冲突、缓存失效、金额精度/双算、权限校验、复杂状态机等的缺陷修复；
3. **架构与高影响变更**：集合结构演进、迁移回滚脚本、安全规则调整。

*注：单文件内的极简文本拼写修正、微小样式调优等单点微改动可走常规 Git，无需建档。*

## 3. 文档标准四段式结构

每个 `change.md` 遵循 [template.md](./template.md) 定义的标准结构：
- **`## 1. 目标与问题边界（Problem & Boundaries）`**：问题现象与复现路径（Bug）/ 需求背景与用户场景（Feature）；根因分析（Root Cause）；明确范围与排除边界。
- **`## 2. 方案决策与影响分析（Decisions & Plan）`**：详细技术方案、状态流转与失败语义；涉及模块清单与跨端契约；五维门禁评审与方案权衡。
- **`## 3. 改动实施与验证证据（Execution & Verification）`**：实际代码改动清单；本地分层测试（命令与通过输出）、语法检查、真机/模拟器验证边界；回滚与兼容策略。
- **`## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）`**：持久事实回写路径；沉淀的测试用例及为自动化 Harness 评测提供的 Ground Truth。

## 4. Harness 协同与长效价值

`change.md` 不是一次性的过程草稿，而是项目可验证的工程事实资产：
- 沉淀真实缺陷的复现逻辑与修复契约；
- 为后续落地自动化评测（Eval）、AI Harness 回归、自动化用例生成提供最真实、高保真的基准数据。
