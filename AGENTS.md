# AGENTS.md

This folder contains the WMS DevTools Chat Assistant spike.

## Phase Boundary

Phase 1 is read-only:

- `list_stored_procedures`
- `list_tables_and_views`
- `read_workspace_files`
- `read_database_folder`

Do not add write tools, SQL Service Designer commands, or Git commands until the later phases require them.

## Commands

```bash
cd mcp-server
npm test
node --experimental-strip-types src/index.mts list-tools
node --experimental-strip-types src/index.mts serve
```

## Rules

- Keep the assistant isolated under `WMS-DevTools-Chat-Assistant/`.
- Do not modify shared repo root `.vscode/`, `.devcontainer/`, or `README.md` without dev-lead approval.
- Workspace YAML summaries should be injected by default; full file contents only when a user asks for a specific file.
- Session history is capped at the last 20 messages for Phase 1.
- SQL Service Designer dependency order is model -> command/query -> controller.
- Pin `ms-mssql.mssql` to the exact version installed in the target Codespace before demo validation.
