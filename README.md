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

## Phase 2 Direction

Phase 2 should add API generation through a preview-confirm-write flow. The assistant should plan APIs from SQL Service Designer tables, views, and stored procedures, then call scoped template-driven generator tools instead of freely writing source files.

See [PHASE-2-IMPLEMENTATION-PLAN.md](PHASE-2-IMPLEMENTATION-PLAN.md) for the proposed phased rollout.

## Current Working State

As of the latest Codespace validation:

- `@wms` is the VS Code Chat participant to use for WMS DevTools conversations.
- The MCP server uses the official `@modelcontextprotocol/sdk` server.
- The VS Code participant uses the official MCP SDK client instead of the earlier hand-written JSON-RPC stdio client.
- `build_assistant_context` builds SSD documentation-grounded context for Copilot by combining SSD docs, selected skill guidance, workspace summaries, and recent session history.
- The IPC bridge runs on `127.0.0.1:47291` and exposes `/ping` plus read-only `/execute` calls.
- If port `47291` is already occupied by a healthy WMS bridge, the extension reuses it. If another process owns the port, it reports a clear error.
- The Codespace has confirmed extension installs for `infios.sqlservicedesigner`, `ms-mssql.mssql`, and related MSSQL extensions.
- Regular SSD documentation conversations work before a live SQL connection is available.

## Local Verification

```bash
cd mcp-server
npm test
node --experimental-strip-types src/index.mts list-tools
```

PowerShell may require `npm.cmd test`.

Expected Phase 1 tools:

- `list_stored_procedures`
- `list_tables_and_views`
- `read_workspace_files`
- `read_database_folder`
- `build_assistant_context`

`build_assistant_context` is read-only and exists to ground `@wms` answers in the SSD docs.

Expected Phase 2A read-only addition:

- `plan_api_from_sql_object`

No write tools should be listed until Phase 2B.

## VS Code Participant Build

After changing `vscode-participant/`, rebuild and reinstall the VSIX in Codespaces:

```bash
cd vscode-participant
npm install
npm run build
npx vsce package
code --install-extension wms-devtools-chat-participant-0.1.0.vsix --force
```

Then run `Developer: Reload Window`.

## Codespace Notes

- This MVP repo owns root `.vscode/` and `.devcontainer/`.
- The devcontainer includes the SQL Service Designer feature, Infios runtime feature, .NET 9, artifacts helper, MSSQL extension, and Copilot Chat.
- The SQL Service Designer feature installs `infios.sqlservicedesigner`; confirm with `code --list-extensions | grep -i sql`.
- For MCP discovery testing, open the MVP repo root as the workspace folder.
- Pin the exact `ms-mssql.mssql` extension version after checking the installed version inside the target Codespace.

## Sample Database Setup

Until a real SQL Server connection string is available, seed the MVP repo with a toy SQL Service Designer sample:

1. Clone or open `infios-tools/QA-SQLServiceDesigner` on branch `develop`.
2. Go to `samples/` and choose a sample project with a `Database/` folder and `.infios.yaml`.
3. Initialize SQL Service Designer in this MVP repo if `.infios.yaml` does not exist.
4. Copy the sample `Database/` folder into the initialized SSD project folder in this repo.
5. Copy only the `databaseName` key and value from the sample `.infios.yaml` into this repo's `.infios.yaml`.
6. Run `SQL Service Designer: Apply Changelog to Database`.

Do not copy the entire sample project over this repo.
