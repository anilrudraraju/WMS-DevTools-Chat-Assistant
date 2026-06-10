# AGENTS.md

This repo contains the WMS DevTools Chat Assistant MVP hackathon spike.

## Phase Boundary

Phase 1 is read-only:

- `list_stored_procedures`
- `list_tables_and_views`
- `read_workspace_files`
- `read_database_folder`
- `build_assistant_context`

Do not add write tools, SQL Service Designer commands, or Git commands until the later phases require them.

`build_assistant_context` is allowed in Phase 1 because it only builds prompt context from SSD docs, selected skill guidance, workspace summaries, and recent session history. It does not modify files, execute SSD commands, query SQL directly, or commit to Git.

Phase 2A adds one read-only planning tool:

- `plan_api_from_sql_object`

It is allowed before write tools because it only produces a proposed API plan, YAML previews, type mappings, questions, and warnings. It must not modify files.

## Commands

```bash
cd mcp-server
npm test
node --experimental-strip-types src/index.mts list-tools
node --experimental-strip-types src/index.mts serve
```

After changing `vscode-participant/`:

```bash
cd vscode-participant
npm run build
npx vsce package
code --install-extension wms-devtools-chat-participant-0.1.0.vsix --force
```

## Rules

- The MVP repo root owns `.vscode/`, `.devcontainer/`, `mcp-server/`, and `vscode-participant/`.
- Do not copy settings from `QA-SQLServiceDesigner` that reference its workspace file or tenant-specific values unless an admin confirms they are required.
- Workspace YAML summaries should be injected by default; full file contents only when a user asks for a specific file.
- Session history is capped at the last 20 messages for Phase 1.
- SQL Service Designer dependency order is model -> command/query -> controller.
- Phase 2A may plan API files, but no file write tools, SQL Service Designer commands, or Git commands are registered yet.
- Pin `ms-mssql.mssql` to the exact version installed in the target Codespace before demo validation.
- Use the official MCP SDK for both the MCP server and the VS Code participant MCP client.
- Keep the IPC bridge fixed at `127.0.0.1:47291` for Phase 1, but handle `EADDRINUSE` by reusing an existing healthy WMS bridge.
- Confirm `infios.sqlservicedesigner` is installed in Codespaces with `code --list-extensions | grep -i sql`.
