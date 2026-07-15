#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"
PORT="${1:-8082}"

echo
echo "Fractal Infinity 4K Pro"
echo "Open: http://localhost:${PORT}"
echo "Press Ctrl+C to stop."
echo

python3 -m http.server "$PORT"
