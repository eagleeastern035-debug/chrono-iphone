#!/bin/bash
# 时序 Chrono · iPhone 13 原生工程（在 Mac 上双击本文件即可）
set -e
cd "$(dirname "$0")"

echo "=========================================="
echo "  时序 Chrono · iPhone 原生工程"
echo "=========================================="

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先到 https://nodejs.org 安装 LTS 版本（22 或以上）。"
  read -p "按回车退出..."
  exit 1
fi
if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "未检测到 Xcode，请先到 Mac App Store 安装 Xcode。"
  read -p "按回车退出..."
  exit 1
fi

if [ ! -d node_modules/@capacitor/cli ]; then
  echo "首次运行，安装 Capacitor 依赖（需联网）…"
  npm install
fi

echo "同步最新网页资源到 iOS 工程…"
node 同步网页.mjs
npm run sync

# cap sync 会重置插件注册表，这里把自定义本地通知插件补回去
node -e "const fs=require('fs');const p='ios/App/App/capacitor.config.json';const c=JSON.parse(fs.readFileSync(p,'utf8'));c.packageClassList=Array.from(new Set([...(c.packageClassList||[]),'ChronoBridgePlugin']));fs.writeFileSync(p,JSON.stringify(c,null,'\t'));"

echo ""
echo "正在打开 Xcode…"
echo "接下来在 Xcode 里只需 3 步："
echo "  1) 左侧选中 App 目标 → Signing & Capabilities → Team 选你的 Apple ID"
echo "  2) 用数据线连接 iPhone 13，顶部设备栏选你的手机"
echo "  3) 点 ▶ 运行；手机上若提示「不受信任的企业级开发者」，到 设置 → 通用 → VPN与设备管理 里信任"
echo ""
echo "说明：首次安装需手机信任证书；免费 Apple ID 签名的 App 7 天后会过期，需重新运行安装。"
echo ""

npm run open
