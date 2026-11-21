#!/data/data/com.termux/files/usr/bin/env bash
# adbd-persist.sh —— 把 adbd 钉成 TCP 5555 常驻（一次性，root）2026-11-20
#
# 用途：her_screen（dsh-fish lib/device.js）走 adb 连这台手机。Android 11+ 的
# 「无线调试」每次重启都可能换端口、要重新配对；有 root 就不必：
#   1) setprop persist.adb.tcp.port 5555 —— 属性带 persist 前缀，多数 ROM 重启后仍有效；
#   2) /data/adb/service.d/ 开机脚本 —— Magisk/KernelSU 在开机时再钉一次，双保险。
# 之后容器里 `adb connect 127.0.0.1:5555` 静默可用；PC 端 `adb connect 手机IP:5555` 同理。
# 首次连接要在手机屏幕上点一次「允许 USB 调试（来自这台计算机）」——只有这一次。
#
# 用法（Termux 里跑，或者 ssh 进容器外层）：
#   bash adbd-persist.sh          # 正常执行
#   SKIP_BOOT_SCRIPT=1 bash ...   # 只设 persist 属性，不写开机脚本
#
# 安全须知：这只钉 adbd 的**端口**，不关认证（ro.adb.secure 不动）——
# 新设备首次连接仍要在屏幕上授权。别在 root 下关掉 adb 认证：
# 那等于同网段任何设备都能连上这台手机。

set -u
BLUE='\033[34m'; GREEN='\033[32m'; RED='\033[31m'; NC='\033[0m'
say() { printf '%b\n' "$1"; }

# ---- root 前置检查 ------------------------------------------------------
if ! command -v su >/dev/null 2>&1 && ! command -v adb >/dev/null 2>&1; then
  say "${RED}既没有 su 也没有 adb，这脚本没东西可用。${NC}"; exit 1
fi

as_root() {
  if command -v su >/dev/null 2>&1; then
    su -c "$1"
  else
    adb shell "su -c '$1'" 2>/dev/null || adb shell "$1"
  fi
}

# ---- 1. persist 属性 + 立即生效 -----------------------------------------
say "${BLUE}[1/3] 设 persist.adb.tcp.port=5555 并重启 adbd……${NC}"
as_root 'setprop persist.adb.tcp.port 5555'
as_root 'setprop service.adb.tcp.port 5555'
as_root 'stop adbd; start adbd' || as_root 'setprop ctl.stop adbd; setprop ctl.start adbd'
sleep 1

# ---- 2. 开机脚本（Magisk / KernelSU 的 service.d）-----------------------
if [ "${SKIP_BOOT_SCRIPT:-0}" != "1" ] && as_root 'test -d /data/adb/service.d' 2>/dev/null; then
  say "${BLUE}[2/3] 写 /data/adb/service.d/adbd-tcp.sh（开机自动再钉一次）……${NC}"
  as_root 'cat > /data/adb/service.d/adbd-tcp.sh << "EOF"
#!/system/bin/sh
# her_screen 部署：adbd 钉 TCP 5555（deploy/termux/adbd-persist.sh 写入）
setprop service.adb.tcp.port 5555
stop adbd
start adbd
EOF'
  as_root 'chmod 700 /data/adb/service.d/adbd-tcp.sh'
  as_root 'chown root:root /data/adb/service.d/adbd-tcp.sh'
else
  say "${BLUE}[2/3] 跳过开机脚本（没有 service.d 或 SKIP_BOOT_SCRIPT=1）——persist 属性仍在。${NC}"
fi

# ---- 3. 自检 -------------------------------------------------------------
say "${BLUE}[3/3] 自检……${NC}"
PORT=$(as_root 'getprop service.adb.tcp.port' 2>/dev/null | tr -d '\r\n')
PERSIST=$(as_root 'getprop persist.adb.tcp.port' 2>/dev/null | tr -d '\r\n')
say "  service.adb.tcp.port = ${PORT:-（空）}"
say "  persist.adb.tcp.port = ${PERSIST:-（空）}"

if command -v adb >/dev/null 2>&1; then
  adb connect 127.0.0.1:5555 >/dev/null 2>&1
  STATE=$(adb get-state 2>/dev/null | tr -d '\r\n')
  if [ "$STATE" = "device" ]; then
    say "${GREEN}✅ 127.0.0.1:5555 已连上（adb get-state = device）。${NC}"
    say "   首次连过的话，容器里现在就能 adb shell 了。"
  else
    say "${RED}❌ 127.0.0.1:5555 还没连上（state=${STATE:-unknown}）。${NC}"
    say "   多半在等屏幕上那次「允许 USB 调试」授权——看一眼手机屏幕。"
    say "   授权一次之后就永久免配对了。"
  fi
else
  say "  Termux 里没有 adb；进容器装 android-tools 后再连：apt install android-tools"
fi

say ""
say "下一步（容器里）："
say "  apt install android-tools     # 装 adb（一次性）"
say "  adb connect 127.0.0.1:5555    # 连本机 adbd"
say "  adb shell echo ok             # 验证"
