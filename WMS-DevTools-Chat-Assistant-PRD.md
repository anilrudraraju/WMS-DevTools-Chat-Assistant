# PRD: WMS DevTools Chat Assistant
**Product:** Conversational AI assistant for SQL Service Designer  
**Architecture:** MCP Server + VSCode Chat Participant (Option 2 → Option 3)  
**Version:** 1.0  
**Status:** Ready for implementation

---

## 1. Purpose and context

SQL Service Designer is a VSCode extension that lets developers build REST APIs from SQL Server stored procedures, tables, and views — without writing controller code. It tracks schema changes through a Liquibase-backed changelog and generates `.mdl.yaml`, `.cmd.yaml`, `.qry.yaml`, and `.ctl.yaml` configuration files that compile into a running .NET API.

The tool is powerful but has many interdependent steps. Users — including PSG team members, partners, and technical warehouse operations customers — frequently need guidance on which step to take next, what a YAML field means, how to structure a multi-file API, and what happens when they make a schema change.

This PRD defines a conversational AI assistant that sits inside VSCode and makes SQL Service Designer fully guided — reducing the learning curve from days to minutes and eliminating common configuration errors.

---

## 2. Goals

- A user with no prior SQL Service Designer experience can build their first working API endpoint through conversation, without reading the documentation.
- A returning user can resume where they left off, with the assistant recalling what was being built.
- Schema changes, YAML file writes, and Git commits only happen after the user explicitly confirms them.
- The assistant can answer questions about SQL Service Designer in plain English, at any point in the workflow.
- The architecture is extensible: when mPages and Flex Pages extensions are added, they plug into the same MCP server as additional tool groups.

---

## 3. Users

**Primary:** Warehouse operations developers and configurators who use SQL Service Designer to build APIs for WMS workflows. They know SQL and stored procedures but may be unfamiliar with the YAML configuration layer or the Liquibase changelog model.

**Secondary:** PSG team members setting up new customer projects. They run the one-time administrator setup (Initialize, Import Changelog, Apply Changelog) and need the assistant to guide them through it.

**Tertiary:** Partners building integrations on top of customer databases. They need to explore the schema, understand existing stored procedures, and create new API endpoints.

---

## 4. Recommended architecture

### 4.1 Overview

The system has two layers:

**Layer 1 — WMS DevTools MCP Server**  
A Node.js/TypeScript process that exposes SQL Service Designer operations as MCP tools. This is the permanent investment. Any front end — VSCode Chat, Claude Code, or a future custom webview — calls these same tools. The MCP server holds no UI logic; it only knows about SQL Service Designer operations, the workspace file system, and the VSCode extension API bridge.

**Layer 2 — VSCode Chat Participant (`@wms`)**  
A thin VSCode extension that registers a chat participant and routes messages to the MCP server. Users type `@wms help me create an API for the Products table` in the VSCode Chat panel. The participant owns the LLM call via the VSCode Language Model API (Copilot), executes the agent loop, and streams the response back.

**LLM provider — VSCode Chat / Copilot (hackathon)**  
The @wms participant uses `vscode.lm.selectChatModels` to call the Copilot LLM. No separate API key is required — the cost is covered by the user's Copilot licence. To switch to Claude or another model in a future version, only this one call changes; the MCP server and all tools are unaffected.

**IPC bridge**  
Because the MCP server runs as a separate Node.js process, it cannot call VSCode APIs directly. A lightweight HTTP server on port 47291 runs inside the extension host. The MCP server sends requests to it; the extension host executes `vscode.commands.executeCommand` and returns the result.

### 4.2 Component diagram

```
User types in VSCode Chat
         │
         ▼
  @wms Chat Participant
  (VSCode extension — owns LLM call via Copilot)
         │  vscode.lm.selectChatModels
         ▼
  Copilot LLM (Microsoft)
  LLM decides which MCP tools to call
         │
         ▼
  WMS DevTools MCP Server  ←──── .vscode/mcp.json tells VSCode where to start it
  ┌──────────────────────────────────────────┐
  │  Agent loop (tool execution)             │
  │  System prompt (SSD domain knowledge)    │
  │  Skill router (selects active skill)     │
  │  Session store (per-workspace history)   │
  │                                          │
  │  Tools:                                  │
  │   list_stored_procedures  (read-only)    │
  │   list_tables_and_views   (read-only)    │
  │   read_workspace_files    (read-only)    │
  │   read_database_folder    (read-only)    │
  │   plan_api_from_sql_object (read-only)    │
  │   create_api_from_sql_object(confirm req.)│
  │   write_yaml_file          (confirm req.) │
  │   run_ssd_command         (confirm req.) │
  │   git_stage_and_commit    (confirm req.) │
  └──────────────────────────────────────────┘
         │
         ├── IPC bridge → extension host → vscode.commands (SSD cmds, MSSQL)
         ├── filesystem (read_workspace_files, write_yaml_file)
         └── vscode.git API (git_stage_and_commit)
```

### 4.3 Future upgrade path

When the custom webview is built (Phase 6), the MCP server does not change. Only the front end is swapped: the `@wms` participant is replaced by a webview panel that calls the same MCP server. At that point the LLM provider can also be swapped — from Copilot to Claude API or any other provider — by changing a single call in the participant layer. Session history migrates intact.


---

## 5. Functional requirements

### 5.1 Conversational guidance

**FR-1** The assistant must be able to answer any question about SQL Service Designer in plain English, drawing from the full documentation embedded in its system prompt. This includes explanations of the changelog model, YAML field semantics, endpoint types, validation rules, field types, error response formats, and warnings.

**FR-2** The assistant must understand the four-file dependency chain and guide users through it in the correct order:
1. Model (`.mdl.yaml`) — defines the data shape
2. Command (`.cmd.yaml`) or Query (`.qry.yaml`) — defines the endpoint
3. Controller (`.ctl.yaml`) — groups endpoints under a route

The assistant must not suggest creating a command before its referenced model exists.

**FR-3** When a user asks about a concept (e.g. "what is a changeset?", "what does `source: body` mean?", "when do I use a query vs a command?"), the assistant answers directly and accurately, without requiring the user to navigate the documentation.

**FR-4** The assistant must distinguish between administrator-level operations (Initialize Project, Import Changelog) and developer-level operations (Update Changelog, Sync Model Fields, write YAML files) and apply appropriate guidance for each.

### 5.2 Schema introspection

**FR-5** When a user asks to see available stored procedures, the assistant calls `list_stored_procedures` and presents the results in a readable format — name, parameters, and parameter types.

**FR-6** When a user asks to see tables or views, the assistant calls `list_tables_and_views` and presents the results with column names and types.

**FR-7** When a user says they want to create an API for a specific stored procedure or table, the assistant automatically calls the relevant introspection tool to retrieve the schema before generating any YAML. It does not ask the user to provide schema details manually if they can be fetched.

**FR-8** Schema introspection results are read-only. No confirmation is required for introspection calls.

### 5.3 YAML file generation

**FR-9** The assistant generates syntactically valid YAML for all four file types. Generated YAML must conform exactly to the schemas documented in section 7 of this PRD.

**FR-10** Before writing any YAML file to disk, the assistant shows the user a preview of the full file content and asks for explicit confirmation. The confirmation message must include the filename and destination path.

**FR-11** After the user confirms, the assistant calls `write_yaml_file`. If the file already exists, the assistant warns the user and asks whether to overwrite.

**FR-12** After writing a model file, the assistant proactively suggests running `Sync Model Fields` to populate it with actual database column definitions.

**FR-13** The assistant understands the `source` field options for command parameters (`body`, `path`, `query`, `header`) and asks the user clarifying questions if the source of a parameter is ambiguous.

### 5.4 Schema change workflow

**FR-14** The assistant guides users through the full schema change lifecycle:
1. Make the change in the working database (via SQL Server extension)
2. Run `Update Changelog from Database` to capture it
3. Review any warnings in the Output panel
4. Commit and open a PR

**FR-15** Before calling `run_ssd_command` for any schema command, the assistant shows the user what the command will do and requires explicit confirmation.

**FR-16** For destructive operations (table drops, column drops, type changes, renames), the assistant surfaces the appropriate warning from the Warnings Reference. Specifically:

| Operation | Risk level | Required check shown to user |
|-----------|-----------|------------------------------|
| Drop table | High — permanent data loss | Confirm table is unused; no dependent FK, views, stored procs |
| Drop column | High — permanent data loss | Confirm no stored proc, view, or YAML references the column |
| Change column type | Medium | Confirm existing values can convert; test on staging first |
| Rename table | Medium | Update all stored procs, views, and `.qry.yaml` `target:` fields |
| Rename column | Medium | Update stored procs, `.mdl.yaml`, `.cmd.yaml` parameter mappings |

The assistant must not proceed with a destructive operation after only a single confirmation. It must surface the checklist items above and ask the user to confirm each is addressed.

**FR-17** The assistant never modifies the working database directly. All schema changes are made by the user in the SQL Server extension; the assistant only helps capture them to the changelog.

### 5.5 Git check-in

**FR-18** After YAML files are written or a changelog is updated, the assistant offers to stage and commit the changes to Git.

**FR-19** Before calling `git_stage_and_commit`, the assistant shows the user: the list of files to be staged, the proposed commit message, and the target branch. The user must explicitly confirm.

**FR-20** The assistant suggests meaningful commit messages based on what was done (e.g. "Add Products model and GetProducts query endpoint", "Capture schema change: add discountRate column to Products").

### 5.6 Session memory

**FR-21** The assistant persists conversation history per workspace. When the user reopens VSCode and types `@wms`, the assistant can refer to what was being built in the previous session.

**FR-22** At the start of a resumed session, the assistant proactively summarises what was last being worked on and offers to continue. Example: "Last time we were building the Products API — you created the model and the query. The command and controller are still outstanding. Want to continue?"

**FR-23** Session history is stored in VSCode `workspaceState` keyed to the workspace root folder. A maximum of 20 messages are retained. Older messages are trimmed from the oldest end.

**FR-24** The user can clear session history by typing `@wms /clear` or via a VSCode command.

### 5.7 Confirmation UX pattern

All tools that write to disk, execute commands, or interact with Git require confirmation. The confirmation pattern is:

1. The assistant describes what it is about to do in plain English.
2. It shows a preview (file content, command name, file list).
3. It asks: "Shall I proceed?" with explicit yes/no framing.
4. On "yes" (or "go ahead", "confirm", "do it"), the assistant executes.
5. On "no" (or "stop", "cancel", "don't"), the assistant asks what the user wants to do instead.
6. Ambiguous responses trigger a clarification, not an assumption.

---

## 6. Non-functional requirements

**NFR-1 Latency.** First token of the assistant's response must appear within 3 seconds of the user sending a message on a standard GitHub Codespaces instance.

**NFR-2 Streaming.** The assistant streams its response token-by-token. The user sees words appearing progressively, not a blank wait followed by a full response.

**NFR-3 YAML correctness.** All generated YAML must pass schema validation before being offered to the user. Invalid YAML must never be presented as a preview. If the agent generates YAML that fails internal validation, it retries silently up to 2 times before surfacing an error.

**NFR-4 Safety.** The MCP server enforces that `write_yaml_file`, `run_ssd_command`, `apply_schema_change`, and `git_stage_and_commit` can only be called after an explicit confirmation has been recorded in the current session turn. A tool call without a corresponding confirmation in the same turn is rejected and logged.

**NFR-5 Isolation.** The assistant operates only within the current workspace. It does not access files outside the workspace root. For the hackathon architecture, LLM access goes through the VS Code Language Model API/Copilot from the VS Code participant layer; the MCP server does not make outbound LLM API calls.

**NFR-6 Extensibility.** The MCP server tool registry must support adding new tool groups without modifying existing ones. Adding mPages tools must not require changes to SQL Service Designer tools.

---

## 7. YAML schema reference (for system prompt and validation)

This section documents the exact YAML schemas the assistant must generate. These are embedded verbatim in the system prompt.

### 7.1 Model file (`.mdl.yaml`)

A model defines the data shape returned by a command or used by a query endpoint. It maps to a .NET model class.

```yaml
# Filename convention: <ModelName>.mdl.yaml
# Example: Products.mdl.yaml

name: Products                    # Required. PascalCase. No spaces.
displayName: "Products"           # Required. Human-readable label.
fields:
  productId:                      # camelCase field name
    displayName: "Product ID"
    type: int                     # See field types below
  productName:
    displayName: "Product Name"
    type: string
    validation:
      minLength: 1
      maxLength: 200
  price:
    displayName: "Price"
    type: decimal
    validation:
      precision: 10
      scale: 2
  isActive:
    displayName: "Is Active"
    type: bool
  createdAt:
    displayName: "Created At"
    type: DateTime
```

**Field types:** `bool`, `char`, `DateTime`, `Guid`, `sbyte`, `byte`, `short`, `int`, `long`, `float`, `double`, `decimal`, `string`

**Validation options by type:**

| Type | Validation keys |
|------|----------------|
| string | `minLength`, `maxLength`, `pattern` |
| int, long, short, byte, sbyte | `minValue`, `maxValue` |
| float, double | `minValue`, `maxValue` |
| decimal | `precision`, `scale`, `minValue`, `maxValue` |
| DateTime | `minDate`, `maxDate` |
| char | `pattern` |
| Guid | `pattern` |
| bool | (none) |

### 7.2 Command file (`.cmd.yaml`)

A command exposes a stored procedure as an API endpoint. It maps to a .NET controller action.

```yaml
# Filename convention: <CommandName>.cmd.yaml
# Example: CreateProduct.cmd.yaml

name: CreateProduct               # Required. PascalCase.
displayName: "Create Product"
method: POST                      # GET | POST | PUT | PATCH | DELETE
storedProcedure: usp_CreateProduct  # Exact stored procedure name in the DB
model: Products                   # References a .mdl.yaml by its name field
parameters:
  productName:
    displayName: "Product Name"
    source: body                  # body | path | query | header
    type: string
  tenantId:
    displayName: "Tenant ID"
    sourceName: tenant_id         # DB param name if different from the key
    source: path
    type: int
  correlationId:
    displayName: "Correlation ID"
    sourceName: X-Correlation-ID  # Header name
    source: header
    type: string
```

**Parameter source options:**

| Source | Bound from | Use when |
|--------|-----------|---------|
| `body` | JSON request body | Most parameters — user-submitted data |
| `path` | URL path segment (e.g. `/api/products/{tenantId}`) | Tenant IDs, resource IDs in the URL |
| `query` | URL query string (e.g. `?client_ref=abc`) | Optional filters |
| `header` | HTTP header (e.g. `X-Correlation-ID`) | Correlation IDs, auth tokens |

### 7.3 Query file (`.qry.yaml`)

A query exposes a table or view as an OData-enabled GET endpoint. It supports `$filter`, `$orderby`, `$top`, `$skip`, and `$count`.

```yaml
# Filename convention: <QueryName>.qry.yaml
# Example: GetProducts.qry.yaml

name: GetProducts                 # Required. PascalCase.
displayName: "Get Products"
target: Products                  # Exact table or view name in the DB
model: Products                   # References a .mdl.yaml by its name field
```

### 7.4 Controller file (`.ctl.yaml`)

A controller groups commands and queries under a shared route prefix. It maps to a .NET controller class.

```yaml
# Filename convention: <ControllerName>.ctl.yaml
# Example: ProductsController.ctl.yaml

name: ProductsController          # Required. PascalCase. Conventionally ends in "Controller".
displayName: "Products"
route: products                   # URL route prefix. e.g. /api/products
operations:
  - CreateProduct                 # References .cmd.yaml or .qry.yaml by name
  - GetProducts
  - UpdateProduct
  - DeleteProduct
```

### 7.5 Project config file (`.infios.yaml`)

Created by the `Initialize SQL Service Designer Project` command. The assistant does not generate this file directly — it instructs the user to run the Initialize command.

```yaml
# Created by: SQL Service Designer: Initialize SQL Service Designer Project
# Location: workspace root (.infios.yaml)
# Contents managed by the extension — do not edit manually.
```

### 7.6 Changelog changeset format

Changesets are generated by `Update Changelog from Database`. The assistant does not write these directly — it helps the user run the command. For context when explaining the changelog model:

```yaml
# Location: /Database/{databaseName}/
# Generated by: SQL Service Designer: Update Changelog from Database

databaseChangeLog:
  - changeSet:
      id: 20d74436-0739-4486-ac25-8acdc2a2497d   # UUID — generated by the tool
      author: sqlservicedesigner
      contextFilter: auto-gen
      changes:
        - addColumn:
            tableName: Products
            columns:
              - column:
                  name: discountRate
                  type: decimal(5,2)
                  constraints:
                    nullable: true
```

---

## 8. MCP server tool specifications

Each tool below is implemented in the MCP server. The agent calls these tools during its reasoning loop.

### 8.1 Read-only tools (no confirmation required)

**`list_stored_procedures`**  
Returns all stored procedures in the working database with their parameter names and types.  
Input: none  
Output: `{ procedures: [{ name: string, parameters: [{ name, type, direction }] }] }`

**`list_tables_and_views`**  
Returns all tables and views with column names and types.  
Input: none  
Output: `{ tables: [{ name, type: 'table'|'view', columns: [{ name, type, nullable }] }] }`

**`read_workspace_files`**  
Lists all `.mdl.yaml`, `.cmd.yaml`, `.qry.yaml`, `.ctl.yaml` files in the workspace and returns their contents.  
Input: `{ pattern?: string }` — optional glob filter  
Output: `{ files: [{ path, content }] }`

**`read_database_folder`**  
Returns the contents of the `/Database/` changelog folder.  
Input: none  
Output: `{ changesets: [{ path, content }] }`

### 8.2 Write tools (confirmation required before execution)

**`plan_api_from_sql_object`**  
Read-only planning tool. Returns a complete proposed API plan with files to create, type mappings, questions, and warnings. No files written. No confirmation required.  
Input: `{ sqlObjectType: 'table'|'view'|'storedProcedure', schema: string, name: string, apiName?: string, route?: string, method?: string }`  
Output: `{ plan: { apiName, route, method, filesToCreate, filesToUpdate }, typeMapping: [...], questions: string[], warnings: string[] }`

**`create_api_from_sql_object`**  
Orchestrator. Takes a confirmed plan and calls `write_yaml_file` for each file in sequence. Also generates a `.http` test file. Confirmation guard enforced internally.  
Input: `{ sqlObjectType, schema, name, apiName, route, method, confirmed: boolean }`  
Output: `{ createdFiles: string[], updatedFiles: string[], warnings: string[] }`  
Precondition: confirmation recorded in current turn.

**`write_yaml_file`**  
Atomic primitive. Writes one YAML file to the correct subfolder under `MixedVerbsCRUD/`. Routes automatically: `.mdl.yaml` → `models/`, `.cmd.yaml` → `command/`, `.qry.yaml` → `query/`, `.ctl.yaml` → `controller/`, `.http` → `tests/`.  
Input: `{ path: string, content: string, overwrite?: boolean }`  
Output: `{ success: boolean, path: string }`  
Precondition: confirmation recorded in current turn.

**`run_ssd_command`**  
Executes a SQL Service Designer VSCode command.  
Input: `{ command: 'syncModelFields' | 'syncCommandParameters' | 'updateChangelog' | 'applyChangelog' | 'importChangelog' | 'runApiService' | 'initializeProject' }`  
Output: `{ success: boolean, output: string }`  
Precondition: confirmation recorded in current turn.

**`git_stage_and_commit`**  
Stages specified files and creates a Git commit.  
Input: `{ files: string[], message: string }`  
Output: `{ success: boolean, commitHash?: string }`  
Precondition: confirmation recorded in current turn.

---

## 9. System prompt specification

The system prompt is the most important quality lever in the entire system. It must be embedded in every API call.

### 9.1 Structure

```
[IDENTITY]
You are the WMS DevTools assistant, built into the SQL Service Designer VSCode 
extension. You help developers build REST APIs backed by SQL Server stored 
procedures, tables, and views — using the SQL Service Designer tooling.

[DOMAIN KNOWLEDGE]
<full text of SQL Service Designer documentation — all sections>

[YAML SCHEMAS]
<verbatim schemas from section 7 of this PRD>

[TOOL DESCRIPTIONS]
<tool names, inputs, outputs, and when to call each one>

[OPERATING RULES]
1. Never write a file, execute a command, or commit to Git without showing 
   the user a preview and receiving explicit confirmation in the same turn.
2. For destructive schema operations, show the full warnings checklist 
   from the documentation before asking for confirmation.
3. Never generate YAML that references a model name that doesn't exist 
   in the workspace, unless you are in the process of creating that model 
   in the same conversation turn.
4. Always fetch schema from the database (list_stored_procedures, 
   list_tables_and_views) before generating YAML — never ask the user 
   to type out column names manually.
5. The four-file dependency order is: model → command/query → controller. 
   Always guide the user in this order.
6. When in doubt about a parameter's source (body/path/query/header), 
   ask the user before generating the YAML.
7. Keep explanations concise but complete. Use the documentation as 
   your source of truth — do not invent field names, options, or behaviors.

[SESSION CONTEXT]
<last 20 messages from workspaceState — trimmed oldest-first>

[WORKSPACE STATE]
<workspace file summaries — names and key fields only, not full YAML contents>
```

### 9.2 Context injection on every call

Before each agent call, the MCP server injects:

- A summary of the current workspace files (file names and key fields — not full file contents) so the agent knows what already exists. Full file content is only injected when the user explicitly asks about a specific file by name.
- The last 20 messages of session history (trimmed oldest-first to stay within the prompt token budget).
- The current date, VSCode workspace name, and active branch.

---

## 10. Key user flows

### Flow A: First-time user — build an API from scratch

```
User:  "I want to create an API for the Products table."

Agent: [calls list_tables_and_views]
       "I found the Products table with these columns: productId (int), 
       productName (nvarchar 200), price (decimal 10,2), isActive (bit), 
       createdAt (datetime2).

       I'll need to create four files. Let's start with the model.

       Here's a preview of Products.mdl.yaml:
       [shows YAML preview]

       Shall I write this to MixedVerbsCRUD/models/Products.mdl.yaml?"

User:  "Yes"

Agent: [calls write_yaml_file]
       "Done. Now let's create a query endpoint. Here's GetProducts.qry.yaml:
       [shows YAML preview]

       Shall I write this to MixedVerbsCRUD/query/GetProducts.qry.yaml?"
...
```

### Flow B: Schema change with destructive operation

```
User:  "I need to drop the legacyNotes column from the Orders table."

Agent: "Before we do that — dropping a column permanently deletes all 
       data in it across every row. Let me check what references it.

       [calls read_workspace_files]

       I can see Orders.mdl.yaml references the legacyNotes field. 
       You'll need to remove it from that model file after the drop.

       Checklist before proceeding:
       ☐ No stored procedure references legacyNotes?
       ☐ No view references legacyNotes?
       ☐ Ready to update Orders.mdl.yaml after the column is dropped?
       ☐ Data in this column is not needed?

       Please confirm each of these is addressed, then I'll run 
       Update Changelog after you make the change in SQL Server."
```

### Flow C: Returning user — session resume

```
User:  "@wms"

Agent: "Welcome back. Last session we were building the Inventory API.
       You created InventoryItem.mdl.yaml and GetInventoryItems.qry.yaml. 
       Still outstanding: the UpdateInventory command and the 
       InventoryController.

       Want to continue where we left off?"
```

### Flow D: Administrator setup

```
User:  "I'm setting up a new customer project."

Agent: "This is the one-time administrator setup. Here's what we'll do:

       1. Initialize the project — creates .infios.yaml
       2. Import Changelog from the source database — captures the existing schema
       3. Apply Changelog to the local Dev Container database
       4. Commit everything to Git

       Let's start. Do you have the source database connection details 
       (host, database name, user, password, port)?"
```

---

## 11. Out of scope for v1

- Custom webview UI (planned for v2 after user feedback on the Chat participant)
- Cloud-hosted backend for multi-user session persistence
- mPages or Flex Pages tools (plugged in as separate MCP tool groups in v2)
- The agent modifying the working database directly (users always make SQL changes themselves)
- Authentication/authorization management
- Running or debugging the generated .NET API service

---

## 12. File and folder structure

```
wms-devtools/
├── mcp-server/
│   ├── src/
│   │   ├── index.mts                # MCP server entry point
│   │   ├── tools/
│   │   │   ├── registry.mts         # Tool registration
│   │   │   ├── introspection.mts    # list_stored_procedures, list_tables_and_views
│   │   │   ├── fileSystem.mts       # read_workspace_files, write_yaml_file
│   │   │   ├── ssdCommands.mts      # run_ssd_command
│   │   │   ├── git.mts              # git_stage_and_commit
│   │   │   └── changelog.mts        # read_database_folder
│   │   ├── agent/
│   │   │   ├── loop.mts             # Agent/tool-use loop
│   │   │   ├── systemPrompt.mts     # Prompt builder with context injection
│   │   │   └── confirmation.mts     # Confirmation guard enforcement
│   │   ├── session/
│   │   │   └── store.mts            # workspaceState read/write
│   │   ├── validation/
│   │   │   └── yamlSchemas.mts      # Schema validators for all 4 YAML types
│   │   └── docs/
│   │       └── ssd-domain.md        # Stripped text version of SSD documentation
│   └── package.json
│
├── vscode-participant/
│   ├── src/
│   │   ├── extension.mts            # Registers @wms participant
│   │   ├── participant.mts          # Routes chat messages to MCP server
│   │   └── mcpClient.mts            # MCP protocol client
│   └── package.json
│
└── README.md
```

---

## 13. Acceptance criteria

The following scenarios must pass end-to-end before v1 is considered complete:

**AC-1** A user with no existing workspace files types "create an API for the Customers table." The assistant fetches the schema, generates all four YAML files in the correct dependency order, asks for confirmation before each write, and produces files that pass `Run API Service` validation without errors.

**AC-2** A user asks "what is a changeset?" The assistant explains it accurately and concisely, consistent with the documentation, without calling any tools.

**AC-3** A user attempts to drop a table. The assistant surfaces the high-risk warning, shows the full checklist, and does not execute any command until the user has explicitly confirmed all checklist items are addressed.

**AC-4** A user closes VSCode and reopens it. They type "@wms". The assistant correctly identifies what was being built in the previous session and offers to resume.

**AC-5** A user asks to commit. The assistant shows the file list, the proposed commit message, and the branch. It does not commit until the user confirms.

**AC-6** A user asks to create a command before a model exists for it. The assistant explains the dependency order, offers to create the model first, and does not generate a command that references a non-existent model.

**AC-7** The assistant generates a `.cmd.yaml` for a stored procedure with 5 parameters. The YAML is valid, all parameters are present, types match the database, and the file can be consumed by `Run API Service` without modification.

---

## 14. Implementation notes for Codex

### Hackathon constraint

1 developer · 3–4 hours/day · 4-week deadline · ~70 hours total.  
**Priority rule:** Working end-to-end beats feature-complete. If a choice arises between finishing a feature and keeping the system runnable, keep it runnable.

### Phase order

Build in this order. Each phase produces a fully working system — later phases add capability, not missing plumbing.

**Phase 1 — Read-only end-to-end (weeks 1–2)**  
Goal: `@wms` returns a real LLM response. Agent lists stored procedures and tables from the live database. Session history persists across VSCode restarts. Skill router selects the correct skill. IPC bridge with readiness check. No write tools registered anywhere.

Tasks in order:
1. Fix `.mjs` → `.mts` — resolve the mixed-type issue before anything else
2. Build `ipcServer.mts` — HTTP listener with `/ping` and `/execute`
3. Build `bridgeClient.mts` — polls `/ping` until ready, then sends requests
4. Wire `introspection.mts` to use bridge for MSSQL queries
5. Build `skillRouter.mts` — keyword-based skill selection
6. Wire @wms participant to `vscode.lm.selectChatModels` (Copilot LLM)
7. Build `systemPrompt.mts` — SSD docs + active skill + workspace summaries + last 20 messages
8. Build `sessionStore.mts` — load/save history, trim to 20 messages
9. Write `explain-ssd.md` and `explore-database.md` skills
10. Write `.vscode/mcp.json`
11. Pin MSSQL extension version in `.devcontainer/devcontainer.json`
12. Write tests: bridge readiness, skill router, NO_CONNECTION error, BRIDGE_NOT_READY error
13. Run all tests. Type `@wms show me the stored procedures` in VSCode Chat. Verify real data returns.
14. If MCP tool calls are not received by VSCode Chat, migrate to `@modelcontextprotocol/sdk` and retry.

**Phase 2A — API plan preview, no writes (hackathon demo target starts here)**  
Goal: Agent generates a complete API plan showing all files to be created, type mappings, and warnings. No files written. Tests prompt quality before write tools exist.

- `plan_api_from_sql_object` tool — read-only planning
- `create-ssd-api.md` skill with chain-of-thought pre-generation check
- Type mapping table + one-shot YAML examples + negative examples added to `ssd-domain.md`
- Mutating stored procedure detection (warn on Create/Update/Delete patterns)

**Phase 2B — YAML generation for tables and views (core hackathon demo moment)**  
Goal: Agent generates and writes YAML for table and view GET endpoints after confirmation. Scope: tables and views only, GET endpoints only.

- `confirmation.mts` — server-side confirmation guard with `pendingConfirmation` state
- `yamlSchemas.mts` — validators for all four file types against PRD section 7
- `create_api_from_sql_object` — orchestrator calling `write_yaml_file` in sequence
- `write_yaml_file` — atomic primitive, routes to correct subfolder under MixedVerbsCRUD/
- `.http` test file generated alongside YAML files into `MixedVerbsCRUD/tests/`
- `debugChannel.mts` — VSCode output channel gated on `wms.debug` setting

**Phase 2C — YAML generation for stored procedures**  
Goal: Same write capability as 2B, extended to read-like stored procedures. Mutating procedures (Create/Update/Delete) deferred to Phase 3 mutating APIs (Phase 6).

- Extend `create_api_from_sql_object` to support `storedProcedure` sqlObjectType
- Output parameters supported with comment annotation
- Source inference: path for IDs, header for correlation IDs, body for all others

**Phase 3 — Safe SSD command execution (if time allows before hackathon)**  
Goal: Agent can fire Sync Model Fields and Run API Service. Full end-to-end demo: stored procedure → YAML files → API running with Swagger open.

- `run_ssd_command` for: `syncModelFields`, `syncCommandParameters`, `runApiService`
- Confirmation required for all commands
- `run-api.md` skill

**Phase 4 — Git check-in (post-hackathon or if time allows)**  
- `git_stage_and_commit` with confirmation
- `commit-work.md` skill

**Phase 5 — Production hardening (post-hackathon)**  
- IPC bridge shared secret authentication
- Full error contract for all failure conditions
- Full token budget enforcement (named slots replacing 20-message cap)
- MSSQL direct npm fallback
- Session key with `machineId` for multi-user collision prevention
- Destructive command two-tier confirmation
- `updateChangelog` and `applyChangelog` commands
- Official MCP SDK adoption if not already done
- CI tests, audit logging, documentation

**Phase 6 — Scope expansion**  
- mPages and Flex Pages tool groups
- Custom webview UI
- Multi-user session persistence

### Critical implementation detail: the confirmation guard (Phase 2)

The confirmation guard in `confirmation.mts` must be server-side state, not inferred from the LLM's response. The guard works like this:

1. When the agent shows a preview and asks "Shall I proceed?", the MCP server sets: `pendingConfirmation: { tool: 'write_yaml_file', payload: {...}, turnId: string }`.
2. The next user message is checked: if it contains a confirmation signal, the tool executes with the stored payload.
3. The pending confirmation is cleared after every turn — a "yes" from a previous turn never carries forward.
4. A tool call without `pendingConfirmation` set is rejected with a structured error.

### IPC bridge (Phase 1)

```
MCP server                     Extension host (port 47291)
GET  /ping               →     200 OK — readiness check
POST /execute            →     vscode.commands.executeCommand(...)
{ command: "mssql.runQuery",
  args: [...] }          ←     { result: [...] } or { error: ... }
```

No authentication for the hackathon (isolated environment). Shared-secret authentication added in Phase 5.

### SQL Server extension bridge

MSSQL extension commands used for introspection:
- `mssql.getConnections` — get active connections
- `mssql.runQuery` — execute a SQL query against an active connection

Pin the MSSQL extension version in `.devcontainer/devcontainer.json` before starting.

```sql
-- Stored procedures
SELECT p.name, par.name AS param_name, t.name AS param_type, par.is_output
FROM sys.procedures p
LEFT JOIN sys.parameters par ON par.object_id = p.object_id
LEFT JOIN sys.types t ON t.user_type_id = par.user_type_id
ORDER BY p.name, par.parameter_id;

-- Tables and columns
SELECT o.name AS table_name, o.type_desc,
       c.name AS column_name, t.name AS column_type, c.is_nullable
FROM sys.objects o
JOIN sys.columns c ON c.object_id = o.object_id
JOIN sys.types t ON t.user_type_id = c.user_type_id
WHERE o.type IN ('U', 'V')
ORDER BY o.name, c.column_id;
```

### AGENTS.md

```markdown
# AGENTS.md

This repo contains the WMS DevTools Chat Assistant.

## Architecture
- `mcp-server/` — Node.js/TypeScript MCP server. All SQL Service Designer logic lives here.
- `vscode-participant/` — VSCode extension that owns the Copilot LLM call and routes @wms chat messages to the MCP server via the IPC bridge.

## Key files
- `mcp-server/src/docs/ssd-domain.md` — SSD documentation embedded in the system prompt. Do not modify without retesting prompt quality.
- `mcp-server/src/agent/skillRouter.mts` — Selects which skill to inject based on user message keywords.
- `mcp-server/src/validation/yamlSchemas.mts` — YAML schema validators. Every generated YAML file is validated here before being shown to the user. Added in Phase 2.
- `mcp-server/src/agent/confirmation.mts` — The confirmation guard. Safety-critical. Write tools cannot be called without a confirmed pending action. Added in Phase 2.
- `vscode-participant/src/ipcServer.mts` — HTTP server inside extension host. Bridges MCP server to VSCode APIs.

## Testing
Run `npm test` in `mcp-server/` to execute unit tests.
Integration tests require a running Codespace with the MSSQL extension connected.

## TypeScript
All files use `.mts` (ESM TypeScript). No mixed `.mjs` / `.ts` files.

## Do not
- Call write tools without going through the confirmation guard in confirmation.mts.
- Modify ssd-domain.md without retesting the agent's answers against real SSD questions.
- Use localStorage or sessionStorage — all session state goes through VSCode workspaceState.
- Accept tool calls in the MCP server before the IPC bridge /ping responds successfully.
```
