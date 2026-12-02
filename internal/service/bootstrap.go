package service

import (
	"fmt"
	"os"
	"path/filepath"
)

// BootstrapScript renders the one-liner installer a machine can pipe into a
// shell. It exists because the previous flow asked a human to (1) find and
// install a matching flowloop CLI, (2) remember the daemon address, (3) run
// connect and keep the process alive — three chances to get it wrong before
// the first heartbeat. `curl … | sh` collapses all of it into one line.
//
// The script is deliberately boring: POSIX sh, no jq, no colors, idempotent
// (re-running replaces the binary and restarts the sidecar).
func BootstrapScript(serverURL, token string) string {
	q := ""
	if token != "" {
		// Token only exists when the daemon listens off-loopback; connect
		// reads it from ?token= on that link.
		q = " --token " + shellQuote(token)
	}
	return fmt.Sprintf(`#!/bin/sh
# flowloop 机器接入（由 daemon 生成，幂等：重复执行只会换二进制并重启 sidecar）
set -eu

SERVER=%s
NAME="${FLOWLOOP_MACHINE_NAME:-$(hostname)}"
HOME_DIR="${HOME}/.flowloop"
BIN_DIR="${HOME_DIR}/bin"
LOG="${HOME_DIR}/connect.log"

mkdir -p "${BIN_DIR}"
echo "→ 取 flowloop CLI 自 ${SERVER}"
if ! curl -fsSL "${SERVER}/download/flowloop" -o "${BIN_DIR}/flowloop.tmp"; then
  echo "✗ 下载失败：确认 daemon 在 ${SERVER} 且该目录下有 flowloop 二进制" >&2
  exit 1
fi
chmod +x "${BIN_DIR}/flowloop.tmp"
mv "${BIN_DIR}/flowloop.tmp" "${BIN_DIR}/flowloop"

if [ "${FLOWLOOP_FOREGROUND:-}" = "1" ]; then
  exec "${BIN_DIR}/flowloop" connect --server "${SERVER}" --name "${NAME}"%s
fi

# 后台常驻：先停掉上一份 connect（同一个 machine_id 不能并发）
if pkill -f "${BIN_DIR}/flowloop connect" 2>/dev/null; then
  sleep 1
fi
nohup "${BIN_DIR}/flowloop" connect --server "${SERVER}" --name "${NAME}"%s >> "${LOG}" 2>&1 &
sleep 2
echo "✓ 已在后台启动 connect（日志 ${LOG}）"
"${BIN_DIR}/flowloop" status || true
echo
echo "常驻建议：写进 systemd/cron，或保持这一行在 tmux 里跑："
echo "  ${BIN_DIR}/flowloop connect --server ${SERVER} --name \"${NAME}\""
`, shellQuote(serverURL), q, q)
}

// LocalCLIBinary locates the flowloop CLI shipped next to the running
// daemon (build/flowloop vs build/flowloop-daemon). Missing = the daemon was
// installed without its sibling CLI, which the bootstrap endpoint reports
// instead of silently serving nothing.
func LocalCLIBinary() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", fmt.Errorf("locate daemon binary: %w", err)
	}
	dir := filepath.Dir(exe)
	candidates := []string{filepath.Join(dir, "flowloop"), filepath.Join(dir, "flowloop-cli")}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c, nil
		}
	}
	return "", fmt.Errorf("没有随 daemon 一起安装 flowloop CLI（找不到 %s）；请先构建 ./build.sh", candidates[0])
}

// shellQuote wraps a value for safe interpolation into single-quoted sh.
func shellQuote(s string) string {
	out := "'"
	for _, r := range s {
		if r == '\'' {
			out += `'\''`
			continue
		}
		out += string(r)
	}
	return out + "'"
}
