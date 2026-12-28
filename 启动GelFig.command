#!/bin/bash
# GelFig 本地一键启动器（本地回环服务，解锁直接写入原图文件夹 GelFig_Export/ 与剪贴板复制高清图）
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR" || exit 1

PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
PROTO="http"
ADDR="${PROTO}://127.0.0.1:${PORT}/index.html"
echo "=========================================="
echo "  GelFig 已在本地启动"
echo "  地址: ${ADDR}"
echo "  关闭此终端窗口即可停止服务"
echo "=========================================="

(sleep 0.6 && open "${ADDR}") &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
