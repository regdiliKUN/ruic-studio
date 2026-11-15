#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Node.js 20+ was not found."
  echo "  Install from https://nodejs.org/ and run this file again,"
  echo "  OR just open index.html in your browser - no install needed."
  echo ""
  read -r -p "Press Enter to close... " _
  exit 1
fi
echo ""
echo "  RuiC Studio -> http://127.0.0.1:8797/"
echo "  Press Ctrl+C in this window to stop."
echo ""
( sleep 2; if command -v open >/dev/null 2>&1; then open "http://127.0.0.1:8797/"; else xdg-open "http://127.0.0.1:8797/" 2>/dev/null; fi ) &
node server.mjs
