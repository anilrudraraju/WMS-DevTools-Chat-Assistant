# create-ssd-api

Use this skill when the user asks to create, build, generate, make, add, or write a SQL Service Designer API or endpoint.

Current capability: Phase 2A API planning is enabled. File generation is not enabled until Phase 2B write tools are added.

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
6. If the user asks you to write files, explain that writes are Phase 2B and are not enabled yet.

For tables and views, prefer a read-only GET query endpoint. For stored procedures, default to POST for command planning and warn when the procedure name suggests a mutating operation.
