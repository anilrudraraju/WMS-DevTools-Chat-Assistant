# WMS DevTools Chat Assistant

Roadblock-first Phase 1 implementation for the SQL Service Designer assistant.

This repo is the clean MVP hackathon home for the assistant. Open the repo root as the active VS Code/Codespaces workspace when testing MCP discovery:

```text
/
```

## Phase 1 Goal

Prove the read-only end-to-end chain:

```text
@wms chat -> Copilot LLM -> MCP/tool call -> IPC bridge -> MSSQL/SSD context -> response
```

Phase 1 deliberately registers only read-only tools.

Session history is trimmed to the last 20 messages for the hackathon MVP.

## Local Verification

```bash
cd mcp-server
npm test
node --experimental-strip-types src/index.mts list-tools
```

PowerShell may require `npm.cmd test`.

## Codespace Notes

- This MVP repo owns root `.vscode/` and `.devcontainer/`.
- The devcontainer includes the SQL Service Designer feature, Infios runtime feature, .NET 9, artifacts helper, MSSQL extension, and Copilot Chat.
- For MCP discovery testing, open the MVP repo root as the workspace folder.
- Pin the exact `ms-mssql.mssql` extension version after checking the installed version inside the target Codespace.
"# WMS-DevTools-Chat-Assistant" 
