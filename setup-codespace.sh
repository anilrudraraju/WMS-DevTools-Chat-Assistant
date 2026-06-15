#!/usr/bin/env bash
# setup-codespace.sh
# Run this once inside the WMS-DevTools-Chat-Assistant Codespace to wire up
# the @wms chat participant against the QA-SQLServiceDesigner project.
#
# Usage:
#   chmod +x setup-codespace.sh
#   ./setup-codespace.sh

set -e

DEVTOOLS_ROOT="/workspaces/WMS-DevTools-Chat-Assistant"
SSD_REPO="infios-tools/QA-SQLServiceDesigner"
SSD_ROOT="/workspaces/QA-SQLServiceDesigner"
EXTENSION_DIR="$HOME/.vscode-remote/extensions/undefined_publisher.wms-devtools-chat-participant-0.1.0"

echo ""
echo "=== WMS DevTools Codespace Setup ==="
echo ""

# ── 1. Check Node version ─────────────────────────────────────────────────────
echo "▶ Checking Node.js version..."
NODE_VERSION=$(node --version | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 22 ]; then
  echo "  Node.js 22+ is required (found v$NODE_VERSION). Attempting upgrade via nvm..."
  export NVM_DIR="$HOME/.nvm"
  # shellcheck disable=SC1091
  [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
  nvm install 22
  nvm use 22
  echo "  Node.js $(node --version) active."
else
  echo "  Node.js $(node --version) — OK"
fi

# ── 2. Install MCP server dependencies ───────────────────────────────────────
echo ""
echo "▶ Installing MCP server dependencies..."
cd "$DEVTOOLS_ROOT/mcp-server"
npm install
echo "  Done."

# ── 3. Install VS Code extension dependencies ─────────────────────────────────
echo ""
echo "▶ Installing VS Code extension dependencies..."
cd "$DEVTOOLS_ROOT/vscode-participant"
npm install
echo "  Done."

# ── 4. Build the VS Code extension ───────────────────────────────────────────
echo ""
echo "▶ Building VS Code extension..."
cd "$DEVTOOLS_ROOT/vscode-participant"
npm run build
echo "  Done."

# ── 5. Deploy the extension into VS Code ─────────────────────────────────────
echo ""
echo "▶ Deploying extension to VS Code..."
mkdir -p "$EXTENSION_DIR"
cp -r out package.json node_modules "$EXTENSION_DIR/"
echo "  Deployed to: $EXTENSION_DIR"

# ── 6. Clone QA-SQLServiceDesigner if not already present ────────────────────
echo ""
if [ -d "$SSD_ROOT" ]; then
  echo "▶ QA-SQLServiceDesigner already cloned — pulling latest..."
  cd "$SSD_ROOT"
  git pull
else
  echo "▶ Cloning QA-SQLServiceDesigner..."
  cd /workspaces
  gh repo clone "$SSD_REPO" QA-SQLServiceDesigner
fi
echo "  Done."

# ── 7. Summary ────────────────────────────────────────────────────────────────
echo ""
echo "=== Setup complete ==="
echo ""
echo "Next steps in VS Code:"
echo "  1. File → Add Folder to Workspace → $SSD_ROOT"
echo "  2. Ctrl+Shift+P → Developer: Reload Window"
echo "  3. Open GitHub Copilot Chat and type: @wms can you plan api for vw_ActiveUsersWithOrders"
echo ""
