#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
AGENT_DIR="$HOME/Library/LaunchAgents"

mkdir -p "$AGENT_DIR"

# Unload existing (ignore errors if not loaded)
launchctl unload "$AGENT_DIR/com.stockalert.open.plist" 2>/dev/null || true
launchctl unload "$AGENT_DIR/com.stockalert.close.plist" 2>/dev/null || true

# Copy plists
cp "$SCRIPT_DIR/launchd/com.stockalert.open.plist" "$AGENT_DIR/"
cp "$SCRIPT_DIR/launchd/com.stockalert.close.plist" "$AGENT_DIR/"

# Load
launchctl load "$AGENT_DIR/com.stockalert.open.plist"
launchctl load "$AGENT_DIR/com.stockalert.close.plist"

echo ""
echo "Stock Alert Bot הופעל בהצלחה!"
echo ""
echo "  פתיחת מסחר: כל יום חול ב-16:32 שעון ישראל"
echo "  סיום מסחר:  כל יום חול ב-23:10 שעון ישראל"
echo ""
echo "לוגים: $SCRIPT_DIR/logs/"
echo "Config: $SCRIPT_DIR/config.json"
echo ""
echo "כדי לבדוק עכשיו (dry-run):"
echo "  node $SCRIPT_DIR/stock-alert.js open --dry-run --force"
echo ""
