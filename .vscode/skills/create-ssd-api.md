# create-ssd-api

Use this skill when the user asks to create, build, generate, make, add, or write a SQL Service Designer API or endpoint.

Current capability: Phase 2B is enabled. API planning and file generation are both available.

Before generating any API plan, reason through these questions and reflect the result in the plan:

1. What files already exist in the workspace? Do not recreate them.
2. What SQL object type is this: table, view, or stored procedure?
3. Does a model already exist for this object, or does one need to be created?
4. Does a controller already exist that this operation should join, or is a new one needed?
5. Are SQL Server types mapped to SSD types? Never use SQL Server types directly in SSD YAML.
6. For stored procedures, what is the likely source for each parameter?
   - Tenant/org/resource IDs: path
   - Correlation/trace IDs: header
   - Optional filters/status flags: query
   - Everything else: body

When a user asks to create or plan an API:

1. Use database introspection rather than asking the user to type schema details.
2. Call `plan_api_from_sql_object` when the SQL object name and type are known.
3. If object type is ambiguous, ask a short clarification question.
4. Present the plan in dependency order: model -> command/query -> controller -> test file.
5. Include warnings, unresolved questions, and type mappings.
6. If the user asks to create, generate, or write files (not just plan or preview), follow this two-step confirmation flow:
   - Step 1: Call `plan_api_from_sql_object` first to get the plan.
   - Step 2: Show the FULL plan to the user — every file must be rendered as a separate heading with its complete YAML content in a fenced code block. Do not summarize. Do not skip any file. Show model, query/command, controller, and test file in full before asking anything.
   - Step 3: Only AFTER showing all file previews in full, ask: "Would you like me to write these files to the workspace?"
   - Step 4: If the user confirms, call `create_api_from_sql_object`.
   - Never ask for confirmation before showing the full file contents.

7. After files are successfully written, ask the user: "Would you like me to start the API service now? This will validate, generate, build and run the service, then open Swagger in your browser."
8. If the user confirms, the participant will execute the Run API Service command directly.
9. Never attempt to start the service without explicit user confirmation in the current turn.

For tables and views, prefer a read-only GET query endpoint. For stored procedures, default to POST for command planning and warn when the procedure name suggests a mutating operation.
