<#
.SYNOPSIS
  同步小程序版本号并上传微信开发者工具体验版。
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [Alias("v")]
  [string]$Version,

  [Parameter(Position = 1)]
  [Alias("d")]
  [string]$Desc,

  [switch]$DryRun,

  [Alias("h")]
  [switch]$Help
)

$ErrorActionPreference = "Stop"

function Show-Usage {
  @"
用法:
  .\uploadMiniProgram.ps1 <版本号> [版本描述]
  .\uploadMiniProgram.ps1 -v <版本号> [-d <版本描述>] [-DryRun]

参数:
  -Version, -v  必填，上传版本号（如 1.0.0 或 1.2.3-beta.1）
  -Desc, -d     选填，体验版备注描述（默认: "版本 <版本号> 体验版上传"）
  -DryRun       仅预览将要修改的文件与执行的命令，不实际改文件或上传
  -Help, -h     显示帮助信息

环境变量（与 uploadCloudFunction.sh 保持兼容）:
  installPath   微信开发者工具 CLI 路径（未设置时自动探测常见安装路径）
  projectPath   小程序项目根目录（未设置时默认当前脚本所在目录）

示例:
  .\uploadMiniProgram.ps1 1.0.2 "修复记账页返回确认问题"
  .\uploadMiniProgram.ps1 -v 1.0.2 -d "体验版发布"
  cmd 中调用: uploadMiniProgram.cmd 1.0.2 "体验版发布"
"@
}

if ($Help) {
  Show-Usage
  exit 0
}

if ([string]::IsNullOrWhiteSpace($Version)) {
  Write-Error "请提供版本号。`n$(Show-Usage)"
  exit 1
}

if ($Version -notmatch '^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$') {
  Write-Error "版本号格式无效 '$Version'，请使用类似 1.0.0 或 1.0.0-beta.1 的格式。"
  exit 1
}

if ([string]::IsNullOrWhiteSpace($Desc)) {
  $Desc = "版本 $Version 体验版上传"
}

$projectDir = if (-not [string]::IsNullOrWhiteSpace($env:projectPath)) {
  $env:projectPath
} else {
  $PSScriptRoot
}

$cliPath = $env:installPath
if ([string]::IsNullOrWhiteSpace($cliPath)) {
  $candidates = @(
    "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat",
    "C:\Program Files\Tencent\微信web开发者工具\cli.bat",
    (Join-Path $env:LOCALAPPDATA "Programs\微信web开发者工具\cli.bat")
  )
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) {
      $cliPath = $candidate
      break
    }
  }
  if ([string]::IsNullOrWhiteSpace($cliPath)) {
    $cmd = Get-Command cli.bat, cli.exe, cli -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) {
      $cliPath = $cmd.Source
    }
  }
}

if ([string]::IsNullOrWhiteSpace($cliPath)) {
  if ($DryRun) {
    $cliPath = "<wechat-devtools-cli>"
  } else {
    Write-Error @"
未找到微信开发者工具 CLI，请先设置环境变量 installPath。
示例 (PowerShell): `$env:installPath = "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"
示例 (CMD):        set installPath=C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat
"@
    exit 1
  }
}

$aboutFile = Join-Path $projectDir "miniprogram\pkg-settings\settings\about.js"
$mineFile = Join-Path $projectDir "miniprogram\pages\mine\mine.js"

if ($DryRun) {
  Write-Host "[dry-run] 将同步版本号为: $Version"
  Write-Host "[dry-run] 目标文件: $aboutFile (version)"
  if (Test-Path -LiteralPath $mineFile) {
    Write-Host "[dry-run] 目标文件: $mineFile (appVersion)"
  }
  Write-Host "[dry-run] 将执行上传命令:"
  Write-Host "  `"$cliPath`" upload --project `"$projectDir`" -v `"$Version`" -d `"$Desc`""
  Write-Host "[dry-run] 将执行 Git 命令:"
  if (Test-Path -LiteralPath $mineFile) {
    Write-Host "  git -C `"$projectDir`" add miniprogram/pages/mine/mine.js"
  }
  Write-Host "  git -C `"$projectDir`" add miniprogram/pkg-settings/settings/about.js"
  Write-Host "  git -C `"$projectDir`" commit -m `"feat: 升级版本$Version`""
  Write-Host "  git -C `"$projectDir`" push"
  exit 0
}

function Update-VersionField {
  param(
    [string]$FilePath,
    [string]$FieldName,
    [bool]$Required
  )

  if (-not (Test-Path -LiteralPath $FilePath)) {
    if ($Required) {
      throw "未找到文件: $FilePath"
    }
    return
  }

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $content = [System.IO.File]::ReadAllText($FilePath, $utf8NoBom)
  $pattern = "(\b$FieldName\s*:\s*`" )[^`"]*(`")" -replace ' ', ''
  $regex = [regex]::new("(\b${FieldName}\s*:\s*`")[^`"]*(`")")

  if (-not $regex.IsMatch($content)) {
    if ($Required) {
      throw "在 $FilePath 中未找到 $FieldName 字段"
    }
    return
  }

  $updated = $regex.Replace($content, "`${1}$Version`${2}", 1)
  if ($updated -ne $content) {
    [System.IO.File]::WriteAllText($FilePath, $updated, $utf8NoBom)
    Write-Host "已更新 $FilePath ($FieldName -> $Version)"
  } else {
    Write-Host "无需更新 $FilePath ($FieldName 已是 $Version)"
  }
}

Write-Host "==> 同步项目版本号至 $Version ..."
Update-VersionField -FilePath $aboutFile -FieldName "version" -Required $true
Update-VersionField -FilePath $mineFile -FieldName "appVersion" -Required $false

Write-Host "==> 开始上传体验版 (version=$Version, desc=$Desc) ..."
& $cliPath upload --project $projectDir -v $Version -d $Desc
if ($LASTEXITCODE -ne 0) {
  Write-Error "上传失败，退出码: $LASTEXITCODE"
  exit $LASTEXITCODE
}
Write-Host "==> 上传完成"

Write-Host "==> 提交版本变更到 Git ..."
if (Test-Path -LiteralPath $mineFile) {
  & git -C $projectDir add miniprogram/pages/mine/mine.js
  if ($LASTEXITCODE -ne 0) {
    Write-Error "git add mine.js 失败，退出码: $LASTEXITCODE"
    exit $LASTEXITCODE
  }
}
& git -C $projectDir add miniprogram/pkg-settings/settings/about.js
if ($LASTEXITCODE -ne 0) {
  Write-Error "git add about.js 失败，退出码: $LASTEXITCODE"
  exit $LASTEXITCODE
}

& git -C $projectDir diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
  Write-Host "版本文件无新变更，跳过 git commit 与 git push"
} else {
  & git -C $projectDir commit -m "feat: 升级版本$Version"
  if ($LASTEXITCODE -ne 0) {
    Write-Error "git commit 失败，退出码: $LASTEXITCODE"
    exit $LASTEXITCODE
  }
  & git -C $projectDir push
  if ($LASTEXITCODE -ne 0) {
    Write-Error "git push 失败，退出码: $LASTEXITCODE"
    exit $LASTEXITCODE
  }
  Write-Host "==> Git 提交并推送完成"
}
