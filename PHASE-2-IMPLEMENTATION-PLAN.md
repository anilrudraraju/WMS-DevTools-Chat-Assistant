# Phase 2 Implementation Plan: API Generation

Phase 2 adds controlled write-capable API generation on top of the Phase 1 read-only assistant. The goal is to let `@wms` help create API files from SQL Service Designer tables, views, and stored procedures without letting the LLM freely write arbitrary source.

## Guiding Decision

Use the chatbot as an orchestrator and use deterministic generator tools for file creation.

The assistant should:

- Identify the user's intent.
- Inspect table, view, or stored procedure metadata using read tools.
- Ask for missing API contract details.
- Produce a preview plan.
- Request confirmation before writing files.
- Call a scoped generator tool to create or update files.
- Run validation and present a test artifact.

The generator should:

- Use templates and repo naming conventions.
- Validate inputs before writing.
- Detect existing files and collisions.
- Return created files, updated files, warnings, and verification commands.

## Recommended Phase Split

### Phase 2A: API Plan Preview Only

Add a read-only planning flow before adding file writes.

User flow:

1. User asks to create an API for a table, view, or stored procedure.
2. Assistant resolves the SQL object and summarizes the discovered schema.
3. Assistant asks for missing details such as API name, route, method, and parameter mapping.
4. Assistant returns a proposed API generation plan.

Output should include:

- SQL object type, schema, and name.
- Proposed route and HTTP method.
- Request parameters.
- Response fields.
- Proposed model, query or command, controller, YAML, and test files.
- Warnings for ambiguous or risky cases.

No files are written in Phase 2A.

### Phase 2B: Generate Read-Only APIs From Tables and Views

Add the first write-capable generator, limited to safe read APIs.

Initial scope:

- Tables and views only.
- `GET` endpoints only.
- Template-driven file creation.
- User confirmation required.
- Generate a test artifact such as a VS Code REST Client `.http` file, OpenAPI entry, or Postman collection.

Preferred first demo path:

```text
View: dbo.vw_UserDepartmentSummary
Route: GET /api/user-department-summary
Generated:
- API YAML/OpenAPI entry
- model/DTO
- query
- controller route
- basic route test artifact
```

The generated code should follow SQL Service Designer dependency order:

```text
model -> command/query -> controller
```

### Phase 2C: Generate Read-Only APIs From Stored Procedures

Support stored procedures after table/view generation is stable.

Initial stored procedure scope:

- Procedures that are query-like and return data.
- Scalar input parameters only.
- Output parameters may be summarized as warnings until explicitly supported.
- No procedures with obvious write behavior unless the user explicitly opts into a later mutation phase.

Examples of safer candidates:

- `usp_GetUsersByFilter`
- `usp_GetUserCount`
- `usp_GetSystemStatus`

Riskier candidates to defer:

- `usp_CreateUser`
- `usp_UpdateUser`
- `usp_DeleteUser`
- Bulk insert or transactional procedures

### Phase 2D: Test Experience

Prefer a lightweight generated test artifact before trying to automate Postman UI.

Recommended order:

1. Generate a VS Code REST Client `.http` file for immediate demo testing.
2. Generate or update OpenAPI YAML.
3. Generate a Postman collection JSON.
4. Later, optionally open Postman or another API client window.

This keeps the demo reliable inside VS Code and Codespaces.

### Phase 3: Mutating APIs

Add write-side API generation only after the read-only path is reliable.

Future scope:

- `POST`, `PUT`, `PATCH`, and `DELETE` endpoints.
- Command handlers.
- Transaction-aware stored procedure mapping.
- Request body validation.
- Error mapping and rollback behavior.
- Stronger review gates before file writes.

## Proposed MCP Tools

### `plan_api_from_sql_object`

Read-only planning tool.

Input:

```json
{
  "sqlObjectType": "table | view | storedProcedure",
  "schema": "dbo",
  "name": "vw_UserDepartmentSummary",
  "apiName": "UserDepartmentSummary",
  "route": "/api/user-department-summary",
  "method": "GET"
}
```

Output:

```json
{
  "plan": {
    "apiName": "UserDepartmentSummary",
    "route": "/api/user-department-summary",
    "method": "GET",
    "sqlObject": "dbo.vw_UserDepartmentSummary",
    "files": []
  },
  "questions": [],
  "warnings": []
}
```

### `create_api_from_sql_object`

Write-capable generator tool. Add only after Phase 2A is validated.

Input:

```json
{
  "sqlObjectType": "view",
  "schema": "dbo",
  "name": "vw_UserDepartmentSummary",
  "apiName": "UserDepartmentSummary",
  "route": "/api/user-department-summary",
  "method": "GET",
  "confirmed": true
}
```

Output:

```json
{
  "createdFiles": [],
  "updatedFiles": [],
  "skippedFiles": [],
  "warnings": [],
  "verificationCommands": []
}
```

## Required Guardrails

- Keep Phase 1 tools read-only.
- Require user confirmation before the first file write.
- Keep write tools scoped to API generation only.
- Do not add SQL Service Designer command execution or Git commands as part of Phase 2B.
- Default to YAML summaries and object metadata; include full file contents only when needed.
- Detect existing files and ask whether to overwrite, merge, or choose a new API name.
- Reject or warn on stored procedures that appear mutating until Phase 3.
- Generate predictable names from the API name and route.
- Validate generated output by running build/tests where available.

## Open Questions To Resolve Before Coding

- What exact application folder owns generated API files?
- What are the canonical file templates for model, query, controller, and route YAML?
- Should OpenAPI YAML be source-of-truth, generated output, or both?
- Which API runtime should be used in the demo?
- Should the first test artifact be `.http`, OpenAPI, or Postman collection?
- How should pagination, sorting, and filtering be represented for table/view APIs?
- How should SQL types map to TypeScript/API schema types?

## Suggested First Milestone

Implement Phase 2A first:

- Add `plan_api_from_sql_object`.
- Reuse existing introspection and workspace summary tools.
- No file writes.
- Produce a clear preview plan and unresolved questions.
- Add tests for table, view, and stored procedure planning.

Then implement Phase 2B with one table/view `GET` template path and a generated `.http` test file.
