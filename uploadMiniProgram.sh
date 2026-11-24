#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${projectPath:-$SCRIPT_DIR}"
CLI_PATH="${installPath:-}"

VERSION=""
DESC=""
DRY_RUN=0

usage() {
  cat <<'EOF'
用法:
  ./uploadMiniProgram.sh <版本号> [版本描述]
  ./uploadMiniProgram.sh -v <版本号> [-d <版本描述>] [--dry-run]

参数:
  -v, --version   必填，上传版本号（如 1.0.0 或 1.2.3-beta.1）
  -d, --desc      选填，体验版备注描述（默认: "版本 <版本号> 体验版上传"）
      --dry-run   仅预览将要修改的文件与执行的命令，不实际改文件或上传
  -h, --help      显示帮助信息

环境变量（与 uploadCloudFunction.sh 保持兼容）:
  installPath     微信开发者工具 CLI 路径（未设置时自动探测常见安装路径）
  projectPath     小程序项目根目录（未设置时默认当前脚本所在目录）

示例:
  ./uploadMiniProgram.sh 1.0.2 "修复记账页返回确认问题"
  installPath="/Applications/wechatwebdevtools.app/Contents/MacOS/cli" ./uploadMiniProgram.sh -v 1.0.2 -d "体验版发布"
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -v|--version)
      [[ $# -ge 2 ]] || { echo "错误: $1 缺少参数值" >&2; exit 1; }
      VERSION="$2"
      shift 2
      ;;
    -d|--desc)
      [[ $# -ge 2 ]] || { echo "错误: $1 缺少参数值" >&2; exit 1; }
      DESC="$2"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "错误: 未知参数 $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -z "$VERSION" ]]; then
        VERSION="$1"
      elif [[ -z "$DESC" ]]; then
        DESC="$1"
      else
        echo "错误: 多余的位置参数 $1" >&2
        usage >&2
        exit 1
      fi
      shift
      ;;
  esac
done

if [[ -z "$VERSION" ]]; then
  echo "错误: 请提供版本号" >&2
  usage >&2
  exit 1
fi

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?$ ]]; then
  echo "错误: 版本号格式无效 '$VERSION'，请使用类似 1.0.0 或 1.0.0-beta.1 的格式" >&2
  exit 1
fi

if [[ -z "$DESC" ]]; then
  DESC="版本 ${VERSION} 体验版上传"
fi

to_win_path() {
  local p="$1"
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$p"
  elif command -v wslpath >/dev/null 2>&1; then
    wslpath -w "$p"
  else
    printf '%s\n' "$p"
  fi
}

is_windows_env() {
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) return 0 ;;
  esac
  if grep -qiE 'microsoft|wsl' /proc/version 2>/dev/null; then
    return 0
  fi
  return 1
}

if [[ -z "$CLI_PATH" ]]; then
  candidates=(
    "/Applications/wechatwebdevtools.app/Contents/MacOS/cli"
    "/c/Program Files (x86)/Tencent/微信web开发者工具/cli.bat"
    "/c/Program Files/Tencent/微信web开发者工具/cli.bat"
    "/mnt/c/Program Files (x86)/Tencent/微信web开发者工具/cli.bat"
    "/mnt/c/Program Files/Tencent/微信web开发者工具/cli.bat"
  )
  for candidate in "${candidates[@]}"; do
    if [[ -e "$candidate" ]]; then
      CLI_PATH="$candidate"
      break
    fi
  done
  if [[ -z "$CLI_PATH" ]] && command -v cli >/dev/null 2>&1; then
    CLI_PATH="$(command -v cli)"
  fi
fi

if [[ -z "$CLI_PATH" ]]; then
  if [[ "$DRY_RUN" -eq 1 ]]; then
    CLI_PATH="<wechat-devtools-cli>"
  else
    echo "错误: 未找到微信开发者工具 CLI，请先设置环境变量 installPath" >&2
    echo "示例 (Windows Git Bash): export installPath=\"/c/Program Files (x86)/Tencent/微信web开发者工具/cli.bat\"" >&2
    echo "示例 (macOS): export installPath=\"/Applications/wechatwebdevtools.app/Contents/MacOS/cli\"" >&2
    exit 1
  fi
fi

NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
elif command -v node.exe >/dev/null 2>&1; then
  NODE_BIN="$(command -v node.exe)"
fi

if [[ -z "$NODE_BIN" && "$DRY_RUN" -eq 0 ]]; then
  echo "错误: 需要 Node.js 来同步修改项目中的版本号" >&2
  exit 1
fi

CLI_PROJECT_PATH="$PROJECT_DIR"
ABOUT_FILE="${PROJECT_DIR}/miniprogram/pkg-settings/settings/about.js"
MINE_FILE="${PROJECT_DIR}/miniprogram/pages/mine/mine.js"

if is_windows_env; then
  CLI_PROJECT_PATH="$(to_win_path "$PROJECT_DIR")"
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] 将同步版本号为: ${VERSION}"
  echo "[dry-run] 目标文件: ${ABOUT_FILE} (version)"
  if [[ -f "$MINE_FILE" ]]; then
    echo "[dry-run] 目标文件: ${MINE_FILE} (appVersion)"
  fi
  echo "[dry-run] 将执行上传命令:"
  echo "  \"${CLI_PATH}\" upload --project \"${CLI_PROJECT_PATH}\" -v \"${VERSION}\" -d \"${DESC}\""
  echo "[dry-run] 将执行 Git 命令:"
  if [[ -f "$MINE_FILE" ]]; then
    echo "  git -C \"${PROJECT_DIR}\" add miniprogram/pages/mine/mine.js"
  fi
  echo "  git -C \"${PROJECT_DIR}\" add miniprogram/pkg-settings/settings/about.js"
  echo "  git -C \"${PROJECT_DIR}\" commit -m \"feat: 升级版本${VERSION}\""
  echo "  git -C \"${PROJECT_DIR}\" push"
  exit 0
fi

NODE_ABOUT_FILE="$ABOUT_FILE"
NODE_MINE_FILE="$MINE_FILE"
if [[ "$NODE_BIN" == *.exe ]] && is_windows_env; then
  NODE_ABOUT_FILE="$(to_win_path "$ABOUT_FILE")"
  NODE_MINE_FILE="$(to_win_path "$MINE_FILE")"
fi

echo "==> 同步项目版本号至 ${VERSION} ..."
"$NODE_BIN" - "$VERSION" "$NODE_ABOUT_FILE" "$NODE_MINE_FILE" <<'NODE'
const fs = require("fs");

const [, , version, aboutFile, mineFile] = process.argv;

function updateVersionField(filePath, fieldName, required) {
  if (!fs.existsSync(filePath)) {
    if (required) {
      throw new Error(`未找到文件: ${filePath}`);
    }
    return false;
  }

  const content = fs.readFileSync(filePath, "utf8");
  const pattern = new RegExp(`(\\b${fieldName}\\s*:\\s*")[^"]*(")`);
  if (!pattern.test(content)) {
    if (required) {
      throw new Error(`在 ${filePath} 中未找到 ${fieldName} 字段`);
    }
    return false;
  }

  const updated = content.replace(pattern, `$1${version}$2`);
  if (updated !== content) {
    fs.writeFileSync(filePath, updated, "utf8");
    console.log(`已更新 ${filePath} (${fieldName} -> ${version})`);
  } else {
    console.log(`无需更新 ${filePath} (${fieldName} 已是 ${version})`);
  }
  return true;
}

updateVersionField(aboutFile, "version", true);
updateVersionField(mineFile, "appVersion", false);
NODE

echo "==> 开始上传体验版 (version=${VERSION}, desc=${DESC}) ..."
if [[ "$CLI_PATH" == *.bat || "$CLI_PATH" == *.cmd ]] && grep -qiE 'microsoft|wsl' /proc/version 2>/dev/null; then
  CLI_WIN_PATH="$(to_win_path "$CLI_PATH")"
  cmd.exe /c "$CLI_WIN_PATH" upload --project "$CLI_PROJECT_PATH" -v "$VERSION" -d "$DESC"
else
  "${CLI_PATH}" upload --project "${CLI_PROJECT_PATH}" -v "${VERSION}" -d "${DESC}"
fi
echo "==> 上传完成"

echo "==> 提交版本变更到 Git ..."
if [[ -f "$MINE_FILE" ]]; then
  git -C "$PROJECT_DIR" add miniprogram/pages/mine/mine.js
fi
git -C "$PROJECT_DIR" add miniprogram/pkg-settings/settings/about.js
if git -C "$PROJECT_DIR" diff --cached --quiet; then
  echo "版本文件无新变更，跳过 git commit 与 git push"
else
  git -C "$PROJECT_DIR" commit -m "feat: 升级版本${VERSION}"
  git -C "$PROJECT_DIR" push
  echo "==> Git 提交并推送完成"
fi
