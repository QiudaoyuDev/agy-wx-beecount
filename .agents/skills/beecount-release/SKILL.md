---
name: beecount-release
description: 为蜜记账本（BeeCount）微信小程序执行发版与上线操作。当用户完成某阶段开发并提出“发版”“上线”“发布”“上传体验版”“打体验版”或要求执行 uploadMiniProgram 时触发：自动递增或采用指定版本号、生成或采用指定版本说明，并调用根目录 uploadMiniProgram 脚本完成版本同步与体验版上传。
---

# BeeCount 微信小程序发版与上线执行指南

本 Skill 落地 [spec/release-workflow.md](../../../spec/release-workflow.md) 规范。**仅在用户明确指示发版/上线时执行**，不在普通开发完成后擅自触发。

## 执行步骤

### 1. 读取当前版本并确定目标版本号

- 读取 `miniprogram/pkg-settings/settings/about.js` 的 `version` 字段（真源），并核对 `miniprogram/pages/mine/mine.js` 的 `appVersion` 字段。
- **用户指定优先**：若用户明确给出版本号（例如“发版 0.0.1 版本”），直接采用该版本号。
- **未指定时自动递增**：将当前 `major.minor.patch` 的修订号 `patch` 加 `1`（例如 `0.0.3` → `0.0.4`）。
- 校验目标版本号符合 `^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$`；不合法则停止并提示用户。

### 2. 确定版本说明（Desc）

- **用户指定优先**：若用户明确给出版本说明（例如`说明是“ui进行了升级”`），原样采用。
- **未指定时自动汇总**（不要留空）：
  1. 优先汇总本阶段已完成的功能改动或缺陷修复（可参考本次对话上下文及最新 `changes/YYYY/MM/DD/<change-id>/change.md`）；
  2. 若无明确会话摘要，检查 `git status --short` 与 `git diff --stat`（或最近 `feat: 升级版本*` 之后的 `git log`），提炼本批次代码改动的核心摘要；
  3. 输出简洁、清晰、可读的中文版本说明。

### 3. 执行前安全核查（Preflight）

- 运行 `git status --short`：
  - **暂存区提醒**：`uploadMiniProgram` 脚本内部会对 `miniprogram/pages/mine/mine.js` 与 `miniprogram/pkg-settings/settings/about.js` 执行 `git add`、`git commit -m "feat: 升级版本<版本号>"` 和 `git push`。若暂存区中已有其他无关已暂存文件，先向用户确认，避免误提交。
  - **云函数变动自动部署**：检查改动是否涉及 `cloudfunctions/yueji/`。若涉及，在完成本地校验后**自动调用根目录 `uploadCloudFunction.sh` 部署 `yueji` 云函数**（需确保 `installPath`、`envId`、`projectPath` 环境变量就绪；若缺少 `envId` 等变量，向用户确认后再执行，禁止将真实 `envId` 写入源码或文档）。如同时发版前端，先部署云函数再执行 `uploadMiniProgram`。

### 4. 调用根目录 `uploadMiniProgram` 脚本

按当前运行环境执行对应脚本（支持先用 `-DryRun` / `--dry-run` 预览）：

- **Windows PowerShell**：
  ```powershell
  .\uploadMiniProgram.ps1 -v "<目标版本号>" -d "<版本说明>"
  ```
- **Windows CMD**：
  ```cmd
  uploadMiniProgram.cmd "<目标版本号>" "<版本说明>"
  ```
- **macOS / Linux / Git Bash / WSL**：
  ```bash
  ./uploadMiniProgram.sh -v "<目标版本号>" -d "<版本说明>"
  ```

- 若命令失败（如未找到微信开发者工具 CLI、未登录、网络失败或 Git 推送报错），立即停止并如实报告退出码和错误信息，禁止伪造成功。

### 5. 结果回报与口径校准

执行成功后向用户汇报：
- 最终版本号（注明“由 `<旧版本>` 自动递增”或“用户指定”）与实际上传的版本说明；
- 实际执行的命令与结果（若涉及 `cloudfunctions/yueji/` 变动，一并汇报 `uploadCloudFunction.sh` 自动部署结果；以及小程序版本文件同步、体验版上传与版本文件 Git 提交推送结果）；
- 明确边界：体验版上传与云函数部署均不代表已提审、已发布正式版或已完成真机/云端验收。
