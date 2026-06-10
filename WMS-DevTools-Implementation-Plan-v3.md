# WMS DevTools Chat Assistant — Implementation Plan v3

**Principle:** End-to-end first, breadth second.  
Every phase produces a fully working system. Later phases add capability, not missing plumbing.  
VSCode Chat owns the LLM (Copilot). No separate API key needed.

**Hackathon target:** Phase 2B complete for the demo. Phase 3 if time allows.  
**Constraint:** 1 developer · 3–4 hours/day · 4-week deadline · ~70 hours total available.  
**Priority rule:** Working end-to-end beats feature-complete. The first priority in week 1 is getting one tool call working through the full chain — @wms → Copilot LLM → MCP tool → result back to user. Everything else is secondary until that works.

---

## Phase overview

```
Phase 1:   Read-only conversational assistant (end-to-end, safe)
Phase 2A:  API plan preview — no writes, just planning
Phase 2B:  YAML generation for tables and views (first writes)
Phase 2C:  YAML generation for stored procedures
Phase 3:   Safe SSD command execution (Sync, Run API)
Phase 4:   Git check-in
Phase 5:   Production hardening
Phase 6:   Scope expansion (mPages, Flex Pages, custom webview)
```

---

## Workspace structure (resolved)

From the existing QA-SQLServiceDesigner Codespace, the SSD project stores files at:

```
MixedVerbsCRUD/
  command/        ← .cmd.yaml files written here
  controller/     ← .ctl.yaml files written here
  models/         ← .mdl.yaml files written here
  query/          ← .qry.yaml files written here
  tests/          ← .http test files written here (new folder, Phase 2B)
Database/
  SqlServiceDesignerTestDB/   ← changelog files live here
.infios.yaml                  ← project config, do not touch
```

The agent detects which subfolder to write to based on the file type. This is the answer to Codex open question 1.

---

## SQL Server → SSD type mapping (resolved)

This table must be embedded in `ssd-domain.md` and used by the agent whenever it maps introspected SQL Server parameter types to SSD YAML field types. This answers Codex open question 7 — the SSD documentation defines SSD types but does not include this mapping.

| SQL Server type | SSD type | Validation to extract |
|---|---|---|
| `int` | `int` | — |
| `bigint` | `long` | — |
| `smallint` | `short` | — |
| `tinyint` | `byte` | — |
| `bit` | `bool` | — |
| `decimal(p,s)`, `numeric(p,s)` | `decimal` | `precision: p`, `scale: s` |
| `float` | `double` | — |
| `real` | `float` | — |
| `nvarchar(n)`, `varchar(n)`, `char(n)`, `nchar(n)` | `string` | `maxLength: n` (omit if `max`) |
| `nvarchar(max)`, `varchar(max)`, `text`, `ntext` | `string` | — |
| `datetime`, `datetime2`, `date`, `smalldatetime` | `DateTime` | — |
| `uniqueidentifier` | `Guid` | — |
| `money`, `smallmoney` | `decimal` | `precision: 19`, `scale: 4` |
| `binary`, `varbinary`, `xml`, `sysname` | `string` | — |

**Important:** SSD uses its own type names. The agent must never use SQL Server type names directly in YAML. `nvarchar` → `string`, `bit` → `bool`, `datetime2` → `DateTime`. These are the most common mistakes — add them as negative examples in `ssd-domain.md`.

---

## Prompt engineering strategy for ssd-domain.md

`ssd-domain.md` is the most important file in the system. It is embedded in the system prompt on every call and is the primary quality lever for YAML generation accuracy.

### Structure of ssd-domain.md

```
1. SSD documentation (existing — already extracted)
2. SQL Server → SSD type mapping table (add before Phase 2)
3. One-shot examples — one correct example per file type (add before Phase 2)
4. Negative examples — known wrong outputs labelled wrong (add during Phase 2 testing)
```

### One-shot examples to add before Phase 2 coding starts

Add these to `ssd-domain.md` under a "## File examples" section. These are the highest-value prompt engineering addition possible — without them, the LLM will invent field names and get types wrong.

**Model example:**
```yaml
## Correct .mdl.yaml example
# Input: table dbo.Users with columns userId(int), username(nvarchar 100), isActive(bit)
name: User
displayName: "User"
fields:
  userId:
    displayName: "User ID"
    type: int
  username:
    displayName: "Username"
    type: string
    validation:
      maxLength: 100
  isActive:
    displayName: "Is Active"
    type: bool
```

**Command example:**
```yaml
## Correct .cmd.yaml example
# Input: usp_GetUsersByFilter(@tenantId int, @isActive bit, @correlationId nvarchar(36))
# Note: tenantId is a path param, correlationId is a header
name: GetUsersByFilter
displayName: "Get Users By Filter"
method: POST
storedProcedure: usp_GetUsersByFilter
model: User
parameters:
  tenantId:
    displayName: "Tenant ID"
    source: path
    type: int
  isActive:
    displayName: "Is Active"
    source: body
    type: bool
  correlationId:
    displayName: "Correlation ID"
    sourceName: X-Correlation-ID
    source: header
    type: string
```

**Query example:**
```yaml
## Correct .qry.yaml example
# Input: view dbo.vw_ActiveUsers
name: GetActiveUsers
displayName: "Get Active Users"
target: vw_ActiveUsers
model: User
```

**Controller example:**
```yaml
## Correct .ctl.yaml example
name: UserController
displayName: "User"
route: users
operations:
  - GetUsersByFilter
  - GetActiveUsers
```

### Negative examples to add to ssd-domain.md (common failures)

Add these during Phase 2 testing as failures are observed. Pre-populate with the most predictable ones:

```yaml
## WRONG — do not generate this:
name: GetUsers
method: GET          # WRONG: stored procedures use POST, not GET
parameters:
  userId:
    type: integer    # WRONG: SSD uses "int" not "integer"
    required: true   # WRONG: SSD has no "required" field

## CORRECT:
name: GetUsers
method: POST
parameters:
  userId:
    source: body
    type: int
```

### Skill files and their prompt engineering technique

| Skill file | Technique used | What it contains |
|---|---|---|
| `explain-ssd.md` | Zero-shot | SSD concept explanations drawn from ssd-domain.md knowledge |
| `explore-database.md` | Zero-shot | DB introspection workflow — list, summarise, suggest next steps |
| `create-ssd-api.md` | Chain of thought + few-shot | Step sequence + "think before generating" instruction |
| `run-api.md` | Chain of thought | Sync → run → verify sequence |
| `commit-work.md` | Zero-shot | Git workflow steps |

### Chain of thought instruction for create-ssd-api.md

Add this at the top of the skill before the step sequence:

```
Before generating any YAML, think through these questions:
1. What files already exist in the workspace? Do not recreate them.
2. What SQL object type is this — table, view, or stored procedure?
3. For stored procedures: what is the correct source for each parameter?
   - Tenant/org IDs → source: path
   - Correlation/trace IDs → source: header
   - Everything else → source: body
   - Optional filters → source: query
4. Does a model already exist for this object, or does one need to be created?
5. Does a controller already exist that this operation should join, or is a new one needed?
Then generate files in dependency order: model → command/query → controller.
```

---

## Architectural decisions (all phases)

### IPC bridge readiness check — Phase 1

The MCP server starts before the extension host finishes loading. Without this, the first tool call silently fails on a cold start.

The bridge exposes `GET /ping` (no auth). On startup, the MCP server polls `/ping` at 500ms intervals, up to 10 attempts. If not ready after 10 attempts:
> "The WMS DevTools extension is still loading — please try again in a moment."

### Minimum error handling — Phase 1

| Failure | Agent message |
|---|---|
| MSSQL no active connection | "No active SQL Server connection. Please connect using the MSSQL extension first (database icon in sidebar)." |
| Bridge not responding | "The WMS DevTools extension is still loading. Please try again in a moment." |

All other error conditions handled in Phase 5.

### Session history — Phase 1

Trim to last 20 messages. Stored in `workspaceState`. Full token-budget enforcement deferred to Phase 5.

```typescript
const trimmedHistory = history.slice(-20);
```

### Skill router — Phase 1

```typescript
export function selectSkill(userMessage: string): string {
  const lower = userMessage.toLowerCase();
  const buildKeywords = ['create', 'build', 'generate', 'make', 'add', 'write', 'new endpoint', 'new api'];
  const exploreKeywords = ['show', 'list', 'what', 'which', 'find', 'get', 'fetch'];
  if (buildKeywords.some(k => lower.includes(k))) return 'create-ssd-api';
  if (exploreKeywords.some(k => lower.includes(k))) return 'explore-database';
  return 'explain-ssd';
}
```

### MSSQL extension version — Phase 1

Pin in `.devcontainer/devcontainer.json` before the hackathon. Replace `1.x.x` with the version currently installed.

```json
"customizations": {
  "vscode": {
    "extensions": ["ms-mssql.mssql@1.x.x"]
  }
}
```

### IPC bridge security — Phase 5

Isolated hackathon environment confirmed. Shared-secret authentication deferred to Phase 5.

### Confirmation guard — Phase 2B

Server-side state. The LLM cannot bypass it. `pendingConfirmation: { tool, payload, turnId }` set on preview, cleared every turn, write rejected without it.

The `confirmed: true` field in the Codex plan's tool input is NOT sufficient — that comes from the LLM which can hallucinate it. The guard must be enforced at the server layer independently.

### Two-tool write architecture — Phase 2B

- `write_yaml_file` — atomic primitive. Writes one file. All write operations go through this. Confirmation guard enforced here.
- `create_api_from_sql_object` — orchestrator. Calls `write_yaml_file` multiple times in sequence. Builds the complete API (model + command/query + controller + .http test file) from one user intent. Confirmation required before each individual file write.

This architecture gives you UX quality (one command creates everything) while maintaining safety (each file individually confirmed, atomic writes, guard cannot be bypassed).

---

## Phase 1 — End-to-end read-only

**Goal:** Real LLM response, live database introspection, session memory, skill routing. Nothing writes to disk.

**Hackathon demo value:** "Watch it list my stored procedures and remember our conversation tomorrow."

### What is built

**@wms Chat Participant**
- Registers `@wms` in VSCode Chat
- Skill router selects active skill from user message
- Injects: SSD docs + active skill + workspace file summaries + last 20 messages
- Streams Copilot LLM response back to chat window
- Saves each turn to `workspaceState`
- `WMS DevTools: Clear Session History` command

**IPC bridge**
- HTTP server port 47291 in extension host
- `GET /ping` — readiness check
- `POST /execute` — tool calls (mssql.getConnections, mssql.runQuery only)
- Phase 1: only MSSQL read commands registered

**MCP server**
- `node src/index.mts serve`
- `.vscode/mcp.json` for VSCode auto-discovery
- Polls `/ping` on startup before accepting calls
- Returns NO_CONNECTION and BRIDGE_NOT_READY as plain English

**Read-only tools**
- `list_stored_procedures` — via IPC → MSSQL → SQL Server. Returns proc names, param names, SQL types, directions.
- `list_tables_and_views` — same pattern. Returns tables/views with column names and SQL types.
- `read_workspace_files` — reads `MixedVerbsCRUD/` subfolders directly. Returns summaries by default; full content only when specific file is named.
- `read_database_folder` — reads `Database/SqlServiceDesignerTestDB/` directly.

**Skills (Phase 1)**
- `explain-ssd.md` — zero-shot SSD concept answers
- `explore-database.md` — zero-shot DB introspection workflow

**Prep work before Phase 2 starts (do during Phase 1)**
- Add SQL Server → SSD type mapping table to `ssd-domain.md`
- Add one-shot examples for all four YAML file types to `ssd-domain.md`
- Add pre-populated negative examples (wrong method, wrong type names) to `ssd-domain.md`
- This preparation is what makes Phase 2 YAML generation accurate from day one

### Phase 1 task order for Codex

1. Fix `.mjs` → `.mts` across all existing files
2. Build `ipcServer.mts` — `/ping` and `/execute`, no auth
3. Build `bridgeClient.mts` — polls `/ping` until ready, sends requests
4. Wire `introspection.mts` to bridge for MSSQL queries
5. Build `skillRouter.mts` — keyword matcher
6. Wire participant to `vscode.lm.selectChatModels` (Copilot)
7. Build `systemPrompt.mts` — assembles full prompt within context
8. Build `sessionStore.mts` — load/save/trim to 20 messages
9. Write `explain-ssd.md` and `explore-database.md` skills
10. Add type mapping table + one-shot examples + negative examples to `ssd-domain.md`
11. Write `.vscode/mcp.json`
12. Pin MSSQL version in `.devcontainer/devcontainer.json`
13. Write tests: bridge readiness, skill router, NO_CONNECTION, BRIDGE_NOT_READY
14. Run all tests. Type `@wms show me the stored procedures`. Verify real data returns.
15. If MCP tool calls not received by Copilot, switch to `@modelcontextprotocol/sdk` and retry.

### Phase 1 acceptance criteria

| # | Test | Pass condition |
|---|---|---|
| 1 | `@wms what stored procedures exist` | Returns real proc names + params from live DB |
| 2 | `@wms what is a command file` | Answers from SSD docs, no tool call |
| 3 | `@wms what yaml files have been created` | Returns file summaries from MixedVerbsCRUD/ |
| 4 | Close VSCode, reopen, `@wms` | Summarises prior session, offers to continue |
| 5 | `node src/index.mts list-tools` | Phase 1 read-only tools plus `plan_api_from_sql_object` after Phase 2A. No write tools. |
| 6 | `@wms show me the Users table columns` | Returns correct columns from live DB |
| 7 | Multi-turn follow-up | Uses history, does not re-fetch known data |
| 8 | MCP server starts before extension host | Waits for /ping, then accepts calls |
| 9 | MSSQL not connected | Plain-English NO_CONNECTION message |
| 10 | Bridge slow | Plain-English BRIDGE_NOT_READY message |
| 11 | "show me stored procs" | `explore-database` skill selected |
| 12 | "what is a controller" | `explain-ssd` skill selected |

---

## Phase 2A — API plan preview (no writes)

**Goal:** Agent generates and presents a complete API plan — all files that will be created, all parameters mapped, all warnings — before a single file is touched.

**Why this phase exists:** Testing the plan output before adding write capability catches prompt quality issues cheaply. If the plan is wrong (wrong types, wrong parameter sources, missing files), fix the prompts now. Do not discover this after write tools exist.

### What is added

**New MCP tool**
- `plan_api_from_sql_object` — read-only planning tool. Takes SQL object details, returns a complete proposed API plan. No files written. No confirmation required.

Input:
```typescript
{
  sqlObjectType: 'table' | 'view' | 'storedProcedure',
  schema: string,          // e.g. 'dbo'
  name: string,            // e.g. 'vw_UserDepartmentSummary'
  apiName?: string,        // optional — agent proposes if not given
  route?: string,          // optional — agent asks if not given
  method?: string          // optional — defaults to GET for views/tables, POST for procs
}
```

Output:
```typescript
{
  plan: {
    apiName: string,
    route: string,
    method: string,
    sqlObject: string,
    filestoCreate: [
      { type: 'model' | 'command' | 'query' | 'controller', path: string, preview: string }
    ],
    filesToUpdate: [
      { type: 'controller', path: string, change: string }
    ]
  },
  typeMapping: [{ sqlParam: string, sqlType: string, ssdType: string, source: string }],
  questions: string[],     // unresolved decisions needing user input
  warnings: string[]       // risky patterns detected (mutating proc, output params, etc.)
}
```

**Mutating stored procedure detection**

Before generating a plan for a stored procedure, the agent checks the name for mutation patterns:
- Names containing: `Create`, `Update`, `Delete`, `Insert`, `Upsert`, `Merge`, `Archive`, `Remove`, `Bulk`
- The agent surfaces a warning: "This procedure appears to be a write operation. Phase 2 supports read-only APIs. Proceed with caution or defer until Phase 3."

**Updated skill router**
- "plan", "what would", "show me what" → `create-ssd-api` skill (now handles planning too)

### Phase 2A demo conversation

```
User:   @wms plan an API for usp_GetUsersByFilter

Agent:  [calls plan_api_from_sql_object]
        Here is the proposed API plan:

        SQL object: dbo.usp_GetUsersByFilter
        Route: GET /api/users/filter
        Method: POST

        Files to create:
        ✦ models/User.mdl.yaml — 4 fields (userId, username, email, isActive)
        ✦ command/GetUsersByFilter.cmd.yaml — 3 parameters
        ✦ controller/UserController.ctl.yaml — new controller

        Parameter mapping:
        @tenantId int → tenantId: int (source: path)
        @isActive bit → isActive: bool (source: body)
        @correlationId nvarchar(36) → correlationId: string (source: header)

        One question: what route prefix do you want? I've suggested /api/users — is that right?

        No warnings.

        Shall I generate these files?
```

### Phase 2A acceptance criteria

- `plan_api_from_sql_object` returns correct type mappings for all SQL types
- Plan correctly identifies which files already exist vs need to be created
- Mutating proc warning appears for usp_CreateUser, usp_DeleteUser
- No warning appears for usp_GetUsersByFilter
- No files are written in Phase 2A under any circumstance

---

## Phase 2B — YAML generation for tables and views

**Goal:** Agent generates and writes YAML files for table and view GET endpoints after user confirmation. This is the core hackathon demo moment.

**Scope:** Tables and views only. GET endpoints only. No stored procedures (Phase 2C).

**Hackathon demo value:** "Watch it create a complete API for my Users view in one conversation."

### What is added

**New MCP tools**
- `create_api_from_sql_object` — orchestrator. Takes a confirmed plan, calls `write_yaml_file` for each file in sequence. Generates `.http` test file alongside YAML files. Returns list of created/updated files.
- `write_yaml_file` — atomic primitive. Writes one file to the correct subfolder. Enforces confirmation guard. Validates YAML schema before writing. Detects overwrite.

**Subfolder routing in write_yaml_file**

```typescript
const subfolderMap = {
  '.mdl.yaml': 'models/',
  '.cmd.yaml': 'command/',
  '.qry.yaml': 'query/',
  '.ctl.yaml': 'controller/',
  '.http':     'tests/'
};
// Detect file type from content, route to correct subfolder under MixedVerbsCRUD/
```

**Confirmation guard (confirmation.mts)**
- `pendingConfirmation: { tool, payload, turnId }` stored server-side
- Set when plan is shown and agent asks "shall I generate these files?"
- Cleared after every turn — a "yes" from the previous turn never carries forward
- `write_yaml_file` and `create_api_from_sql_object` both rejected without it
- Test: `confirmation.test.mts`

**YAML validation (yamlSchemas.mts)**
- Schema validators for all four file types against PRD section 7 specs
- Runs before YAML is shown as preview — invalid YAML never shown to user
- Fails silently and retries up to 2 times, then: "I could not generate valid YAML for this file."

**.http test file generation**

Generated alongside YAML files. One file per API, written to `MixedVerbsCRUD/tests/`.

```http
### Get Active Users
GET http://localhost:{{port}}/api/{{route}}
Content-Type: application/json

### Get Active Users — with OData filter
GET http://localhost:{{port}}/api/{{route}}?$filter=isActive eq true&$top=10
Content-Type: application/json
```

**Debug output channel (debugChannel.mts)**
- VSCode output channel: `WMS DevTools Debug`
- Enabled via `wms.debug: true`
- Logs per turn: skill selected, tools called with inputs/outputs, YAML validation result, token estimate
- Essential for Phase 2 prompt iteration — enable this before testing YAML generation

**New skill**
- `create-ssd-api.md` — includes chain-of-thought pre-generation check, step sequence, confirmation rules

### Phase 2B conversation

```
User:   @wms create an API for the vw_ActiveUsers view

Agent:  [calls plan_api_from_sql_object]
        [calls read_workspace_files — checks what exists]

        I found vw_ActiveUsers with 5 columns:
        userId(int), username(nvarchar 200), email(nvarchar 200),
        departmentId(int), isActive(bit)

        No User model exists yet. Here is what I will create:
        ✦ models/User.mdl.yaml
        ✦ query/GetActiveUsers.qry.yaml
        ✦ controller/UserController.ctl.yaml
        ✦ tests/GetActiveUsers.http

        Route: GET /api/users — is that right?

User:   Yes, go ahead

Agent:  [confirmation guard: set]
        [calls create_api_from_sql_object]

        Writing models/User.mdl.yaml...
        [YAML preview]
        Written ✓

        Writing query/GetActiveUsers.qry.yaml...
        [YAML preview]
        Written ✓

        Writing controller/UserController.ctl.yaml...
        [YAML preview]
        Written ✓

        Writing tests/GetActiveUsers.http...
        Written ✓

        All done. Your API is ready to test.
        Want me to run Sync Model Fields to verify the model matches the database?
```

### Phase 2B acceptance criteria

- Agent generates correct YAML for a table GET endpoint — passes Run API Service validation
- Agent generates correct YAML for a view GET endpoint — passes Run API Service validation
- Each file written to correct subfolder under MixedVerbsCRUD/
- `.http` test file generated alongside YAML files
- Confirmation guard blocks write without same-turn confirmation
- A "yes" from a previous turn never carries forward
- Overwrite detection warns before overwriting
- Agent reuses existing models and controllers rather than recreating them
- Debug output channel shows YAML validation results when `wms.debug: true`
- No stored procedure APIs generated in Phase 2B (deferred to 2C)
- OpenAPI generation not present (deferred to Phase 5)

---

## Phase 2C — YAML generation for stored procedures

**Goal:** Same write capability as Phase 2B, extended to stored procedures. Read-like procedures only in this phase.

**Scope:** Stored procedures that return data. Scalar input parameters. Output parameters supported (included in response model). Mutating procedures deferred to Phase 3.

### Safe vs deferred stored procedures

Phase 2C supports:
- Procedures with names suggesting reads: `Get`, `Fetch`, `List`, `Search`, `Find`, `Count`, `Check`, `Validate`
- Procedures with only input parameters or a mix of input + output parameters
- Procedures returning result sets (tabular data)

Phase 3 (mutating APIs) handles:
- `Create`, `Update`, `Delete`, `Insert`, `Upsert`, `Merge`, `Archive`, `Remove`, `Bulk`
- Procedures with transaction behaviour

### Output parameter handling

When a stored procedure has output parameters (`is_output = true` from introspection):
- Include in the command YAML with a comment `# output parameter`
- Surface in the `.http` test file as a note in the response shape
- Do not block generation — output parameters are valid

### Phase 2C acceptance criteria

- Agent generates correct `.cmd.yaml` for a read stored procedure
- SQL types correctly mapped to SSD types using the mapping table
- `source` correctly assigned: path for IDs, header for correlation IDs, body for everything else
- Output parameters included with comment, not excluded
- Mutating procedure warning shown — user must explicitly confirm to proceed
- `.http` test file generated with request body matching the command parameters

---

## Phase 3 — Safe SSD command execution

**Goal:** Agent can trigger existing SSD VSCode commands. Full end-to-end demo: stored procedure → YAML → API running with Swagger.

**Hackathon demo value:** "Watch it create the API and start the service without me touching Ctrl+Shift+P once."

### What is added

**New MCP tool**
- `run_ssd_command` — via IPC bridge → extension host → `vscode.commands.executeCommand`. Confirmation required for all.

**Phase 3a safe commands**
- `syncModelFields` — populates model fields from database
- `syncCommandParameters` — syncs command parameters with stored procedure
- `runApiService` — compiles YAML, starts .NET API, opens Swagger

**Deferred to Phase 5**
- `updateChangelog`, `applyChangelog` — destructive, require two-tier confirmation
- Destructive operation checklist enforcement

**New skill**
- `run-api.md` — write files → sync model fields → run API → confirm Swagger opened

### Phase 3 acceptance criteria

- Agent calls Sync Model Fields and reports result to user
- Agent calls Run API Service and confirms Swagger is open
- All commands require confirmation before execution
- IPC bridge correctly routes SSD command calls to extension host
- All Phase 1 and 2 tests still pass

---

## Phase 4 — Git check-in

**Goal:** Agent stages and commits files after user confirmation. Completes the full story.

**Hackathon value:** If time allows. The demo is already strong at Phase 3.

### What is added

**New MCP tool**
- `git_stage_and_commit` — via `vscode.git` API. Shows file list and proposed commit message before executing. Confirmation required.

**Commit message generation**
- Generated from what was built: "Add GetActiveUsers API — view endpoint backed by vw_ActiveUsers"
- Not generic "update files"

**New skill**
- `commit-work.md` — list changed files → propose message → confirm → commit → report branch and hash

### Phase 4 acceptance criteria

- File list and commit message shown before commit
- Commit includes only files from the current session
- Agent reports branch name and commit hash after success

---

## Phase 5 — Production hardening

**Goal:** Safe for broader team use, shared repos, and partner environments. Do not start Phase 6 until this is signed off.

### What is built

**Security**
- IPC bridge shared secret: `ipcSecret.mts`, `/bootstrap` endpoint, `X-WMS-Secret` header
- Security review of IPC/MCP/tool execution model
- Feature flags: settings to disable write tools, Git commits, destructive SSD commands independently

**Reliability**
- Full error contract for all 5 failure conditions (NO_CONNECTION, DB_UNREACHABLE, BRIDGE_NOT_READY, AUTH_FAILED, INTERNAL)
- MSSQL direct npm fallback when extension is not connected
- Multi-file transaction recovery: detect incomplete API creation on session resume
- Retry logic for transient failures

**Observability**
- Debug output channel polished: per-slot token counts, full tool I/O logging
- Copilot model ID change detection and warning
- Audit log: every tool call, confirmation, write, SSD command, Git commit

**Correctness**
- Full token budget table with named slots (replacing 20-message cap)
- Session key updated to `workspaceRoot + machineId` for multi-user collision prevention
- Official MCP SDK adoption if not already done
- Compatibility testing against pinned MSSQL and SSD extension versions

**Destructive commands**
- `updateChangelog`, `applyChangelog` added with two-tier confirmation
- Tool registry safety levels: `safe`, `moderate`, `destructive`
- `destructiveConfirmation` flag required at tool layer (not just LLM instructions)
- Full SSD warning checklist before any destructive operation

**OpenAPI generation (moved from Phase 2)**
- Generate OpenAPI YAML alongside SSD YAML files
- Configurable: on/off per project via settings

**Process**
- Full TypeScript cleanup
- CI tests
- End-to-end Codespace test checklist
- Developer documentation

### Phase 5 sign-off checklist

- [ ] Phases 1–4 demonstrated end-to-end in a Codespace
- [ ] No write, command, or Git action without confirmation
- [ ] Debug logs sufficient to troubleshoot any failure
- [ ] Error messages understandable (no raw error codes)
- [ ] Tested with pinned MSSQL and SSD extension versions
- [ ] IPC security review approved
- [ ] Team agrees assistant is safe for additional tool groups

---

## Phase 6 — Scope expansion

**Do not start until Phase 5 sign-off is complete.**

- mPages tool group
- Flex Pages tool group
- Cross-extension skills: "create a model in SSD then scaffold the mPage form"
- Administrator setup flows: `initializeProject`, `importChangelog`
- `deleteProject` (elevated confirmation)
- Multi-user session persistence beyond workspaceState
- Custom webview UI replacing VSCode Chat participant
- Mutating API generation: POST, PUT, PATCH, DELETE endpoints from stored procedures

---

## File structure after Phase 2B

```
WMS-DevTools-Chat-Assistant/
├── AGENTS.md
├── README.md
├── WMS-DevTools-Chat-Assistant-PRD.md
│
├── .vscode/
│   ├── mcp.json
│   └── skills/
│       ├── explain-ssd.md
│       ├── explore-database.md
│       └── create-ssd-api.md          ← added Phase 2A
│
├── mcp-server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.mts
│       ├── agent/
│       │   ├── systemPrompt.mts
│       │   ├── loop.mts
│       │   ├── skillRouter.mts
│       │   └── confirmation.mts       ← added Phase 2B
│       ├── docs/
│       │   └── ssd-domain.md          ← type mapping + examples added before Phase 2
│       ├── ipc/
│       │   └── bridgeClient.mts
│       ├── session/
│       │   └── store.mts
│       ├── tools/
│       │   ├── registry.mts
│       │   ├── introspection.mts
│       │   ├── fileSystem.mts
│       │   ├── changelog.mts
│       │   ├── apiPlanner.mts         ← added Phase 2A (plan_api_from_sql_object)
│       │   └── apiGenerator.mts       ← added Phase 2B (create_api_from_sql_object, write_yaml_file)
│       └── validation/
│           └── yamlSchemas.mts        ← added Phase 2B
│   └── test/
│       ├── introspection.test.mts
│       ├── fileSystem.test.mts
│       ├── registry.test.mts
│       ├── skillRouter.test.mts
│       ├── bridgeReadiness.test.mts
│       ├── confirmation.test.mts      ← added Phase 2B
│       ├── yamlSchemas.test.mts       ← added Phase 2B
│       └── typeMapping.test.mts       ← added Phase 2A
│
└── vscode-participant/
    ├── package.json
    └── src/
        ├── extension.mts
        ├── participant.mts
        ├── ipcServer.mts
        ├── mcpClient.mts
        ├── sessionStore.mts
        └── debugChannel.mts           ← added Phase 2B
```

---

## Key technical decisions for Codex

### LLM: Copilot via VSCode Language Model API

```typescript
const [model] = await vscode.lm.selectChatModels({ vendor: 'copilot', family: 'gpt-4o' });
const response = await model.sendRequest(messages, { tools: mcpTools }, token);
```

No API key. No billing setup. Swap to Claude or another model later by changing this one call.

### IPC bridge

```
MCP server          Extension host (port 47291)
GET  /ping     →    200 OK
POST /execute  →    { command, args } → vscode.commands.executeCommand → { result } or { error }
```

### Two-tool write pattern

```typescript
// write_yaml_file — atomic, always goes through confirmation guard
write_yaml_file({ path, content, overwrite }) → { success, path }

// create_api_from_sql_object — orchestrator, calls write_yaml_file internally
create_api_from_sql_object({ plan, confirmed: true }) → { createdFiles, updatedFiles, warnings }
```

The `confirmed` field in `create_api_from_sql_object` is NOT the confirmation guard. It signals the LLM has shown the plan. The server-side guard in `confirmation.mts` is the real enforcement — it rejects write calls if `pendingConfirmation` is not set for the current turn.

### YAML file routing

```typescript
// write_yaml_file internally routes to correct subfolder
const projectRoot = 'MixedVerbsCRUD';
const subfolderMap: Record<string, string> = {
  'mdl': 'models',
  'cmd': 'command',
  'qry': 'query',
  'ctl': 'controller',
  'http': 'tests'
};
```

### TypeScript: .mts throughout

All files `.mts` (ESM TypeScript). No `.mjs` or `.ts` mixing. Single `tsconfig.json` per package. Fix the existing scaffold before writing any new code.

### mcp.json

```json
{
  "servers": {
    "wms-devtools": {
      "type": "stdio",
      "command": "node",
      "args": ["./mcp-server/dist/index.mjs", "serve"]
    }
  }
}
```

### MCP SDK

Use `@modelcontextprotocol/sdk` if custom stdio does not work with Copilot in Phase 1 testing. Try the existing implementation first — migrate only if tool calls are not received.

---

## AGENTS.md for this repo

```markdown
# AGENTS.md — WMS DevTools Chat Assistant

## Architecture
- `mcp-server/` — Node.js/TypeScript MCP server. All SQL Service Designer logic here.
- `vscode-participant/` — VSCode extension. Owns Copilot LLM call and @wms participant.
- `.vscode/skills/` — Markdown skill files read by the LLM as workflow guides.

## Key files
- `mcp-server/src/docs/ssd-domain.md` — SSD documentation + type mapping + YAML examples.
  Do not modify without retesting YAML generation quality end-to-end.
- `mcp-server/src/agent/skillRouter.mts` — Keyword-based skill selection.
- `mcp-server/src/agent/confirmation.mts` — Server-side confirmation guard. Safety-critical.
  Write tools are rejected without a same-turn pendingConfirmation. Do not bypass.
- `mcp-server/src/validation/yamlSchemas.mts` — YAML validators against PRD section 7.
- `mcp-server/src/tools/apiPlanner.mts` — plan_api_from_sql_object (read-only planning).
- `mcp-server/src/tools/apiGenerator.mts` — create_api_from_sql_object + write_yaml_file.
- `vscode-participant/src/ipcServer.mts` — HTTP bridge inside extension host.

## Workspace file locations
Generated SSD YAML files go here:
- models/     ← .mdl.yaml
- command/    ← .cmd.yaml
- query/      ← .qry.yaml
- controller/ ← .ctl.yaml
- tests/      ← .http test files

## TypeScript
All files use .mts (ESM TypeScript). No .mjs or .ts mixing.

## Build and test
cd mcp-server && npm install && npm test
node src/index.mts list-tools

## Rules
- Never call write tools without confirmation guard in confirmation.mts.
- Never generate YAML that references a model not yet in the workspace.
- Always check read_workspace_files before creating files — reuse existing models and controllers.
- Dependency order is always: model → command/query → controller.
- SQL types must be mapped using the table in ssd-domain.md — never use SQL type names in YAML.
- write_yaml_file routes to the correct subfolder automatically — do not hardcode paths.
```
