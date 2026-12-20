#!/bin/bash
# Double-click to start Heartways Business Tracker on this Mac, then open http://localhost:3000
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null 2>&1; then
  echo ""
  echo "Node.js is not installed yet."
  echo "Install the LTS version from https://nodejs.org (the macOS installer), then double-click this file again."
  open "https://nodejs.org/en/download"
  read -p "Press Enter to close…"
  exit 1
fi
echo "Node $(node -v) found."
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  echo "Installing (first time only, takes a minute)…"
  npm install --no-audit --no-fund || { read -p "Install failed. Press Enter to close…"; exit 1; }
fi
echo ""
echo "Starting Heartways on http://localhost:3000  (keep this window open; close it to stop the app)"
(sleep 6 && open "http://localhost:3000") &
npm run dev
