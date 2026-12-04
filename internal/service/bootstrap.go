package service

import (
	"fmt"
	"os"
	"path/filepath"
)

// BootstrapScript renders the one-liner installer a machine can pipe into a
// shell. It exists because the previous flow asked a human to (1) find and
// install a matching workloop CLI, (2) remember the daemon address, (3) run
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
# workloop 机器接入（由 daemon 生成，幂等：重复执行只会换二进制并重启 sidecar）
set -eu

SERVER=%s
NAME="${WORKLOOP_MACHINE_NAME:-$(hostname)}"
HOME_DIR="${HOME}/.workloop"
BIN_DIR="${HOME_DIR}/bin"
LOG="${HOME_DIR}/connect.log"

mkdir -p "${BIN_DIR}"
echo "→ 取 workloop CLI 自 ${SERVER}"
if ! curl -fsSL "${SERVER}/download/workloop" -o "${BIN_DIR}/workloop.tmp"; then
  echo "✗ 下载失败：确认 daemon 在 ${SERVER} 且该目录下有 workloop 二进制" >&2
  exit 1
fi
chmod +x "${BIN_DIR}/workloop.tmp"
mv "${BIN_DIR}/workloop.tmp" "${BIN_DIR}/workloop"

if [ "${WORKLOOP_FOREGROUND:-}" = "1" ]; then
  exec "${BIN_DIR}/workloop" connect --server "${SERVER}" --name "${NAME}"%s
fi

# 后台常驻：先停掉上一份 connect（同一个 machine_id 不能并发）
if pkill -f "${BIN_DIR}/workloop connect" 2>/dev/null; then
  sleep 1
fi
nohup "${BIN_DIR}/workloop" connect --server "${SERVER}" --name "${NAME}"%s >> "${LOG}" 2>&1 &
sleep 2
echo "✓ 已在后台启动 connect（日志 ${LOG}）"
"${BIN_DIR}/workloop" status || true
echo
echo "常驻建议：写进 systemd/cron，或保持这一行在 tmux 里跑："
echo "  ${BIN_DIR}/workloop connect --server ${SERVER} --name \"${NAME}\""
`, shellQuote(serverURL), q, q)
}

// LocalCLIBinary locates the workloop CLI shipped next to the running
// daemon (build/workloop vs build/workloop-daemon). Missing = the daemon was
// installed without its sibling CLI, which the bootstrap endpoint reports
// instead of silently serving nothing.
func LocalCLIBinary() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", fmt.Errorf("locate daemon binary: %w", err)
	}
	dir := filepath.Dir(exe)
	candidates := []string{filepath.Join(dir, "workloop"), filepath.Join(dir, "workloop-cli")}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c, nil
		}
	}
	return "", fmt.Errorf("没有随 daemon 一起安装 workloop CLI（找不到 %s）；请先构建 ./build.sh", candidates[0])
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
