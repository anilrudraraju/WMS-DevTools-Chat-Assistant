# Phase 1 Roadblock Checklist

Use this checklist in the Codespace before adding Phase 2 write tools.

## 1. Workspace Shape

- Open `WMS-DevTools-Chat-Assistant/` as the active workspace folder.
- Confirm `.vscode/mcp.json` is discovered by VS Code.
- Do not copy `.vscode/mcp.json` into the shared repo root without dev-lead approval.

## 2. Copilot Chat Access

- Build/install the `vscode-participant/` extension.
- Type `@wms hello`.
- Expected: a real Copilot response, not placeholder text.
- Expected model selection: prefer Copilot `gpt-4o`; fall back to any available Copilot chat model.
- If this fails, ask the GitHub/Codespaces admin to confirm Copilot Chat and VS Code LM API access.

## 3. IPC Bridge

- Confirm `GET http://127.0.0.1:47291/ping` returns `{ "ok": true }` while the extension is active.
- If this fails, the MCP server cannot reach extension-host commands.

## 4. Read-Only Tool Chain

- In `mcp-server/`, run:

```bash
npm test
node --experimental-strip-types src/index.mts list-tools
```

- Expected: only four read-only tools are listed.

## 5. MSSQL Extension Connection

- Check the installed MSSQL extension version in the target Codespace.
- Pin `.devcontainer/devcontainer.json` from `ms-mssql.mssql` to that exact version before demo validation.
- Connect to SQL Server through the MSSQL extension.
- Type `@wms show me the stored procedures`.
- Expected: stored procedure results from the live database.
- If disconnected, expected response is a plain-English `NO_CONNECTION` message.
