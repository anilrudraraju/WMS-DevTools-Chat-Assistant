# Phase 1 Roadblock Checklist

Use this checklist in the Codespace before adding Phase 2 write tools.

## 1. Workspace Shape

- Open the MVP repo root as the active workspace folder.
- Confirm `.vscode/mcp.json` is discovered by VS Code.
- Do not copy `QA-SQLServiceDesigner` workspace-specific settings like `openWorkspaceFile` unless the dev lead asks for them.

## 2. Copilot Chat Access

- Build/install the `vscode-participant/` extension.
- Type `@wms hello`.
- Expected: a real Copilot response, not placeholder text.
- Expected model selection: prefer Copilot `gpt-4o`; fall back to any available Copilot chat model.
- If this fails, ask the GitHub/Codespaces admin to confirm Copilot Chat and VS Code LM API access.
- Follow-up messages in the same `@wms` chat thread do not need to repeat `@wms`.

## 3. IPC Bridge

- Confirm `GET http://127.0.0.1:47291/ping` returns `{ "ok": true }` while the extension is active.
- If this fails, the MCP server cannot reach extension-host commands.
- If extension activation fails with `EADDRINUSE`, confirm whether an existing WMS bridge is healthy:

```bash
curl http://127.0.0.1:47291/ping
```

- Current bridge behavior: reuse an existing healthy WMS bridge; otherwise report a clear port-conflict error.

## 4. Read-Only Tool Chain

- In `mcp-server/`, run:

```bash
npm test
node --experimental-strip-types src/index.mts list-tools
```

- Expected before Phase 2A: five read-only tools are listed:
  - `list_stored_procedures`
  - `list_tables_and_views`
  - `read_workspace_files`
  - `read_database_folder`
  - `build_assistant_context`
- `build_assistant_context` is read-only. It packages SSD docs, selected skill guidance, workspace summaries, and recent history for Copilot.
- Expected after Phase 2A: `plan_api_from_sql_object` is also listed. No write tools should be listed before Phase 2B.

## 5. MSSQL Extension Connection

- Check the installed MSSQL extension version in the target Codespace.
- Pin `.devcontainer/devcontainer.json` from `ms-mssql.mssql` to that exact version before demo validation.
- Confirm the SQL Service Designer devcontainer feature installs successfully.
- Confirm installed SQL extensions:

```bash
code --list-extensions | grep -i sql
```

- Expected includes `infios.sqlservicedesigner` and `ms-mssql.mssql`.
- Connect to SQL Server through the MSSQL extension.
- Type `@wms show me the stored procedures`.
- Expected: stored procedure results from the live database.
- If disconnected, expected response is a plain-English `NO_CONNECTION` message.

## 6. Sample Database Seed

- If a real database connection string is not available, use a toy sample from `infios-tools/QA-SQLServiceDesigner/tree/develop/samples`.
- Copy the sample `Database/` folder into this repo's initialized SQL Service Designer project folder.
- Copy only the sample `.infios.yaml` `databaseName` key/value into this repo's `.infios.yaml`.
- Run `SQL Service Designer: Apply Changelog to Database`.
