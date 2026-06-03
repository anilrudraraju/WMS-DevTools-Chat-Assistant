# WMS DevTools Chat Assistant

Roadblock-first Phase 1 implementation for the SQL Service Designer assistant.

Open this folder as the active VS Code/Codespaces workspace when testing MCP discovery:

```text
WMS-DevTools-Chat-Assistant/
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

- Keep this folder isolated in the shared repo until the dev lead approves root integration.
- Do not copy this folder's `.vscode/mcp.json` into the shared repo root.
- For MCP discovery testing, open `WMS-DevTools-Chat-Assistant/` as the workspace folder.
- Pin the exact `ms-mssql.mssql` extension version after checking the installed version inside the target Codespace.
"# WMS-DevTools-Chat-Assistant" 
