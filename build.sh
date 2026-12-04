#!/bin/sh
# Builds the workloop CLI and daemon with one shared version stamp.
#
#   WORKLOOP_COMPILE_VERSION=0.0.1-beta.2 ./build.sh
#
# The env var overrides the default (0.0.1-beta.1). Both binaries MUST be
# built with the same stamp: the register-time version check between the
# CLI and the daemon warns on a mismatch, and mixed stamps are the symptom
# of a mixed deploy.
set -e
cd "$(dirname "$0")"

VERSION="${WORKLOOP_COMPILE_VERSION:-0.0.1-beta.1}"
LDFLAGS="-X main.cliVersion=$VERSION \
-X github.com/Sinkear/workloop/internal/daemon.DaemonVersion=$VERSION"

mkdir -p build
go build -ldflags "$LDFLAGS" -o build/workloop ./cmd/workloop-cli
go build -ldflags "$LDFLAGS" -o build/workloop-daemon ./cmd/workloop-daemon
echo "built build/workloop (CLI) + build/workloop-daemon v$VERSION"
