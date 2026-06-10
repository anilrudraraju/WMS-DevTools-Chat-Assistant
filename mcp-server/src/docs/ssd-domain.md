# SQL Service Designer Documentation

## WMS DevTools Assistant Addendum: SQL Server to SSD Type Mapping

When generating or planning SQL Service Designer YAML, map SQL Server types to SSD field types. Never use SQL Server type names directly in `.mdl.yaml` or `.cmd.yaml` files.

| SQL Server type | SSD type | Validation to extract |
|---|---|---|
| `int` | `int` | none |
| `bigint` | `long` | none |
| `smallint` | `short` | none |
| `tinyint` | `byte` | none |
| `bit` | `bool` | none |
| `decimal(p,s)`, `numeric(p,s)` | `decimal` | `precision: p`, `scale: s` |
| `float` | `double` | none |
| `real` | `float` | none |
| `nvarchar(n)`, `varchar(n)`, `char(n)`, `nchar(n)` | `string` | `maxLength: n`; omit for `max` |
| `nvarchar(max)`, `varchar(max)`, `text`, `ntext` | `string` | none |
| `datetime`, `datetime2`, `date`, `smalldatetime` | `DateTime` | none |
| `uniqueidentifier` | `Guid` | none |
| `money`, `smallmoney` | `decimal` | `precision: 19`, `scale: 4` |
| `binary`, `varbinary`, `xml`, `sysname` | `string` | none |

Common mistakes to avoid:

```yaml
## WRONG - SQL Server type names must not appear in SSD YAML
fields:
  username:
    type: nvarchar
  isActive:
    type: bit
  createdAt:
    type: datetime2
```

```yaml
## CORRECT
fields:
  username:
    type: string
  isActive:
    type: bool
  createdAt:
    type: DateTime
```

## WMS DevTools Assistant Addendum: Correct YAML Examples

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

```yaml
## Correct .qry.yaml example
# Input: view dbo.vw_ActiveUsers
name: GetActiveUsers
displayName: "Get Active Users"
target: vw_ActiveUsers
model: User
```

```yaml
## Correct .ctl.yaml example
name: UserController
displayName: "User"
route: users
operations:
  - GetUsersByFilter
  - GetActiveUsers
```

```yaml
## WRONG - do not generate this
name: GetUsers
method: GET
parameters:
  userId:
    type: integer
    required: true

## CORRECT
name: GetUsers
method: POST
parameters:
  userId:
    source: body
    type: int
```

SQL Service Designer — Documentation 

 
 

 
 
 SQL Service Designer 
 
 
 Search
 Ctrl K 
 

 
 Home 
 Examples 
 
 

 

 

 
 

 Getting Started

 What is SQL Service Designer 
 How It Works 
 Start Working on a Project 

 Outcome 1 · Schema Management

 How Schema Changes Work 
 Making a Schema Change 
 Warnings Reference 

 Outcome 2 · API Development

 How API Generation Works 
 Building an API 
 API Framework Reference 
 Models 
 Commands 
 Queries 
 Controllers 

 Reference

 VS Code Commands 
 Quick Reference 

 Administrator

 Project Setup 

 API Consumer Guide

 Overview 
 Field Types & Validation 
 Response Structure 
 Error Handling 

 

 
 
 

 
 
 Getting Started

 
# What is SQL Service Designer

 SQL Service Designer is a VS Code extension that solves two problems dev teams face when building data APIs: databases have no version control, and writing REST API boilerplate is slow and repetitive.

 
## Two Problems, One Tool

 When your team makes a database change — adding a column, modifying a stored procedure — that change exists only on the machine where it was made. There is no file, no Git diff, no way to review it before it reaches production. SQL Service Designer captures every schema change as a YAML file you can commit, review in a PR, and replay identically on any environment.

 At the same time, exposing database operations as REST endpoints requires the same boilerplate every time — controllers, routing, parameter binding, validation, Swagger annotations. SQL Service Designer eliminates that entirely. You describe what you want in YAML configuration files and the tool generates and runs the complete REST API.

 
 
 🗄️

 
### Manage Database Schema

 Every schema change becomes a versioned YAML changeset — committed to Git, reviewed in a PR, and applied consistently to every environment. No more manual SQL scripts or environment drift.

 

 
 ⚡

 
### Generate REST APIs

 Define your data shapes, stored procedure mappings, and route structure in YAML files. SQL Service Designer generates a complete REST API with Swagger documentation — callable from any HTTP client.

 

 

 
## Project File Structure

 Every project contains two categories of files. System-managed files are generated automatically — do not edit them. Configuration files are created and maintained by your team.

 
 
 
System-Managed Files

 /Database/ Auto-generated changelog folder. Contains migration history for your source database. Do not edit manually. 

 .infios.yaml Project configuration — service name, database connections, environment settings. Created by Initialize command. 

 

 
 
Your Configuration Files

 *.mdl.yaml Model definitions — the shape of data returned by your API. 

 *.cmd.yaml Command definitions — maps a stored procedure to an API endpoint. 

 *.qry.yaml Query definitions — exposes a table or view for read-only OData queries. 

 *.ctl.yaml Controller definitions — groups related endpoints under a single route prefix. 

 

 

 
 File discovery 
 SQL Service Designer auto-discovers all config files in your project, excluding .git/ , .vscode/ , and Database/ directories.
 

 
## How the Four Components Work Together

 The four file types have a strict dependency order — each can reference types defined by the components before it.

 
 
 
 
 Models 
 *.mdl.yaml 
 Define data shapes 
 
 
 Commands 
 *.cmd.yaml 
 Map stored procs 
 
 
 Queries 
 *.qry.yaml 
 Expose tables/views 
 
 
 Controllers 
 *.ctl.yaml 
 Define API routes 
 Each component can reference types defined in the previous components 
 
 

 
 File Type Extension What it defines References 
 
 
 Model .mdl.yaml The shape of data your API returns — fields, types, validation rules Nothing (base layer) 

 Command .cmd.yaml Maps a database stored procedure to an API operation with typed inputs and outputs Models ( .mdl.yaml ) 

 Query .qry.yaml Exposes a database table or view for read-only access with OData filtering/sorting Models ( .mdl.yaml ) 

 Controller .ctl.yaml Groups related commands and queries under a single API route prefix (e.g. /api/users ) Commands + Queries 

 
 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 What You Can Do

 
# What You Can Do

 
 
 🗄️

 
### Manage Database Schema

 Track database structural changes using version-controlled changelog files. Apply changes consistently across every environment and roll back when needed.

 

 
 ⚡

 
### Generate API Services

 Define data structures and operations in YAML files. SQL Service Designer generates a complete .NET API with Swagger documentation automatically.

 

 

 
## Schema Changes

 Schema changes are recorded as YAML changeset files, committed to Git, reviewed in a PR, and applied to every environment consistently. The table below shows what changes are supported and the risk level of each.

 
 How it works 
 You make changes in your local working database. SQL Service Designer detects the differences and writes them to the changelog. See Schema Changes for the full workflow.
 

 
 Change type Examples Risk level 
 
 
 Add objects New table, new column, new index, new stored procedure ✓ Safe 

 Modify objects Change column default, add constraint, alter stored procedure ⚠ Review carefully 

 Rename objects Rename table, rename column ⚠ Breaking — update references 

 Remove objects Drop table, drop column, drop index 🚨 High — data loss risk 

 Type changes Change column data type 🚨 High — conversion may fail 

 
 

 
 Step-by-step workflow 
 See Schema Changes for the full workflow with flowcharts, changelog examples, and warning explanations.
 

 
## Create APIs

 You define the data shapes, endpoint parameters, and route structure in YAML files. SQL Service Designer generates the complete .NET application — no boilerplate controllers or routing code required.

 
 What gets generated 
 Each YAML file type produces a specific .NET output. Configure all four together and run the service to get a fully working API with Swagger documentation.
 

 
 You configure SQL Service Designer generates 
 
 
 A .mdl.yaml model .NET model class with typed properties and validation attributes 

 A .cmd.yaml command API endpoint that calls the stored procedure and returns the typed model 

 A .qry.yaml query OData-enabled read endpoint with filtering, sorting, and pagination 

 A .ctl.yaml controller .NET controller class grouping all operations under the configured route 

 All of the above together Full .NET application + Swagger UI at localhost:PORT/swagger 

 
 

 
 
 🔌

 
### Stored Procedure Endpoints

 Any stored procedure becomes an API endpoint. Parameters are passed as a typed JSON body and the response includes return codes and output parameters.

 

 
 🔍

 
### OData Query Endpoints

 Tables and views are exposed as queryable endpoints supporting $filter , $orderby , $top , $skip , and $count .

 

 
 📄

 
### Swagger / OpenAPI Docs

 Every generated endpoint is documented automatically in Swagger UI — available when the service is running.

 

 
 ✅

 
### Built-in Validation

 Field types, length limits, numeric ranges, and regex patterns defined in your model are enforced on every request before the stored procedure executes.

 

 

 
 Step-by-step guide 
 See Create APIs for the full phase-by-phase guide with YAML examples and validation error reference.
 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 Reference

 
# VS Code Commands

 This page lists all SQL Service Designer commands available in the VS Code Command Palette. Open the palette with Ctrl+Shift+P (or Cmd+Shift+P on Mac) and type "SQL Service De" to see them.

 
 
 
 >SQL Service De|

 SQL Service De signer: Initialize SQL Service Designer Project recently used 

 SQL Service De signer: Apply Changelog to Database 

 SQL Service De signer: Delete SQL Service Designer Project 

 SQL Service De signer: Import Changelog from Database 

 SQL Service De signer: Run API Service 

 SQL Service De signer: Sync Model Fields 

 SQL Service De signer: Update Changelog from Database 

 

 

 Codespaces: probable space guide Authenticated QA-SQLServiceDesigner/samples/serviceone (develop) 

 Opening the Command Palette and typing "SQL Service De" reveals all available commands

 

 
## Schema Management Commands

 These commands manage the relationship between your source database, the changelog, and your local working database.

 
 
 Schema

 Import Changelog from Database

 Connects to an existing source database and generates the initial changelog files. Run once per project during administrator setup.

 Creates /Database/ folder with schema snapshots

 

 
 Schema

 Apply Changelog to Database

 Replays all changelog entries against the local working database in your Dev Container. Run once after opening a new Codespace.

 Sets up the local working database from changelog

 

 
 Schema

 Update Changelog from Database

 Detects changes in the working database and records them as new changelog entries. Run after every schema change to capture it for version control.

 Writes new changesets to /Database/ YAML files

 

 

 
## Service Configuration Commands

 These commands help you build and run your API service.

 
 
 Service

 Run API Service

 Validates all YAML configuration files, generates and builds the .NET API, then starts it. Swagger UI opens automatically in a new browser tab.

 Launches API service + Swagger UI

 

 
 Service

 Sync Model Fields

 Reads a database table or view and populates the corresponding .mdl.yaml file with field definitions. Run when creating a new model.

 Populates model with DB column definitions

 

 
 Service

 Sync Command Parameters

 Reads a stored procedure signature and populates the corresponding .cmd.yaml file with parameter definitions. Run when creating a new command.

 Populates command with stored proc parameters

 

 

 
## Project Commands

 These commands manage the project configuration file.

 
 
 Project

 Initialize SQL Service Designer Project

 Creates the .infios.yaml configuration file in your workspace. Run once during project setup.

 Creates project config file

 

 
 Project

 Delete SQL Service Designer Project

 Removes .infios.yaml from the workspace. Does not delete your YAML configuration files or changelog data.

 Removes .infios.yaml config

 

 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 Administrator

 
# Project Setup

 This document describes the one-time setup process an administrator performs for each customer project. Once complete, developers can open a Codespace and start working immediately.

 
 Who runs this 
 Project Setup is performed by an administrator, not by developers. It is done once per customer project and does not need to be repeated.
 

 
 Are you a developer joining an existing project? 
 The administrator has already completed these steps. Go to Start Working on a Project instead.
 

 
## What Gets Created

 Setup connects your source database to a version-controlled changelog. Every developer who clones the repository can then rebuild an identical local database from that changelog.

 
 
 
 
 Source Database 
 External / Production-like 
 Reference schema 
 
 Import 
 (one-time) 
 
 Changelog Files 
 /Database/ folder 
 Version-controlled YAML 
 Committed to Git 
 Shared with team 
 
 Apply 
 
 Update 
 
 Working Database 
 Local / Dev Container 
 Developers make changes here 
 
 Developers modify schema here 
 
 Deploy via PR 
 
 Prod 
 Env 
 
 

 
## Setup Steps

 ① Initialise the project
 
 Open the customer's workspace in VS Code or GitHub Codespaces

 Open Command Palette → SQL Service Designer: Initialize SQL Service Designer Project 

 This creates .infios.yaml in the workspace root — the project configuration file

 

 ② Import the existing schema as a changelog
 
 Open Command Palette → SQL Service Designer: Import Changelog from Database 

 Enter the source database connection details when prompted:
 Host Name Database Name User Id Password Port Number 

 SQL Service Designer reads the full schema and writes it to Database/{databaseName}/ as versioned YAML changelog files

 

 ③ Apply the changelog to the local working database
 
 Open Command Palette → SQL Service Designer: Apply Changelog to Database 

 This rebuilds the schema inside the Dev Container's local database from the changelog

 Verify that the working database matches the source before proceeding

 

 ④ Commit to source control
 
 Commit .infios.yaml and the entire Database/ folder to the repository

 Push to the remote — every developer who clones this repo can now run Apply Changelog to set up their local database

 

 
 For developers joining an existing project 
 The administrator has already completed these steps. Clone the repository, open a Codespace, then run Apply Changelog to Database once to set up your local working database.
 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 
 🗄️

 
 Schema Management

 Making a Schema Change

 

 

 Step-by-step workflow for making, capturing, and deploying a database schema change using the changelog.

 
 New to schema changes? 
 Read How Schema Changes Work first — it explains the three databases, what the changelog is, and how changes flow to production. This page covers the step-by-step workflow.
 

 
 Precondition 
 This workflow requires an administrator to have completed Project Setup and your local database to be set up. If you have not yet run Apply Changelog, see Start Working on a Project first.
 

 
## Making a Schema Change

 Schema changes follow a four-step cycle: make the change locally, capture it to the changelog, review any warnings, then commit and deploy.

 
 
 
 
 Modify working database 
 Add column, new table, etc. 
 
 
 Run: Update Changelog 
 from Database (Command Palette) 
 
 
 Changelog warnings? 
 (drop table, rename, etc.) 
 
 Yes 
 
 Review warning 
 in Output channel 
 
 No 
 
 
 
 Commit changelog to Git 
 PR → develop branch 
 Step 1 
 Step 2 
 Step 3 
 Step 4 
 
 

 
 1
 Make your schema changes in the working database Use the SQL Server extension in VS Code or any database tool to add columns, create tables, or modify stored procedures. Work against the local Dev Container database, not the source database.

 2
 Run "Update Changelog from Database" Command Palette → SQL Service Designer: Update Changelog from Database . The tool compares your working database against the stored changelog and writes new changeset entries to /Database/ .

 3
 Review any warnings in the Output channel Open the SQL Service Designer output channel. Destructive operations — dropping a table, renaming a column, changing a type — are flagged with warnings. Review these before proceeding.

 4
 Commit changelog files and open a Pull Request Commit the updated files in /Database/ and open a PR to the develop branch. When merged, CI/CD applies the changes to staging and production environments.

 

 
## Understanding Changelog Warnings

 The following operations trigger warnings when detected during Update Changelog . Warnings do not block the changelog from being written but require review before merging.

 
 Operation Risk What to check 
 
 
 Dropping a table ⚠️ High — data loss Is the table genuinely unused? Is data migrated elsewhere? 

 Dropping a column ⚠️ High — data loss Does any application or stored proc still reference this column? 

 Changing column type ⚠️ Medium — conversion risk Will existing values survive the type conversion? (e.g. varchar → int ) 

 Renaming a table or column ⚠️ Medium — breaking change Update all stored procedures, commands, and queries that reference the old name 

 
 

 
 Irreversible in production 
 Any change that drops or converts existing data cannot be undone. Review all warnings before merging and test the changeset against a staging environment first.
 

 
## Example: What a Changelog Entry Looks Like

 # Generated by SQL Service Designer — Update Changelog 
databaseChangeLog:
 - changeSet:
 id: 20d74436-0739-4486-ac25-8acdc2a2497d 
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

 
 Manual changesets 
 The contextFilter: auto-gen field marks this as machine-generated. You can add manual changesets to the same file — use a unique ID for each one.
 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 
 ⚡

 
 API Development

 Building an API

 

 

 Step-by-step workflow for building a REST API from YAML configuration files using SQL Service Designer.

 
 New to the API framework? 
 Read How API Generation Works first — it explains the two endpoint types, the four-file dependency chain, and what gets generated. This page covers the step-by-step workflow.
 

 
## How the API Generation Works

 You configure four YAML file types, then run Run API Service . SQL Service Designer validates the configuration, generates the .NET source code, builds it, and starts the API.

 
 
 
 
 Your YAML Files 
 
 *.mdl.yaml — Models 
 
 *.cmd.yaml — Commands 
 
 *.qry.yaml — Queries 
 
 *.ctl.yaml — Controllers 
 
 Run API Service 
 
 Validate 
 → Generate code 
 → Build .NET app 
 
 
 Running .NET API 
 HTTP endpoints ready 
 Swagger UI opens 
 localhost:PORT/swagger 
 
 
 Frontend 
 
 Integra- 
 tions 
 
 

 
## Step-by-Step: Build Your First API

 Complete all four phases in order. Each phase produces a YAML file that the next phase depends on.

 Phase 1 — Create a Model
 
 Right-click your service folder in the VS Code Explorer and select Add New Model 

 A new .mdl.yaml template opens in the editor

 Open Command Palette → SQL Service Designer: Sync Model Fields to populate fields from a database table

 Adjust field types, validation rules, and display names as needed

 
 # Example: product.mdl.yaml 
 displayName : Product 
 fields :
 - name : productId 
 type : int 
 - name : productName 
 type : string 
 validation :
 maxLength : 200 
 - name : price 
 type : decimal 

 → Full reference: field types, validation rules, annotated examples — Models 

 

 Phase 2 — Create a Command (for stored procedures)
 
 Right-click your service folder → Add New Command 

 Open Command Palette → Sync Command Parameters to pull parameters from the stored procedure

 Set the returns field to reference your model and specify the return type ( entity , list , scalar , or set )

 
 # Example: getProducts.cmd.yaml 
 displayName : Get Products 
 storedProcedure : sp_GetProducts 
 parameters :
 - name : categoryId 
 type : int 
 returns :
 type : list 
 model : product.mdl.yaml 

 → Full reference: all return types, nonQuery, response structure — Commands 

 

 Phase 3 — Create a Query (for direct table/view access)
 
 Right-click your service folder → Add New Query 

 Set target to the database table or view name

 Set model to reference your model file

 The query automatically supports OData filtering, sorting, and pagination

 
 # Example: ProductQuery.qry.yaml 
 displayName : Product Query 
 target : Products 
 model : product.mdl.yaml 

 → Full reference: OData parameters, response format, controller field naming — Queries 

 

 Phase 4 — Create a Controller and Run
 
 Right-click your service folder → Add New Controller 

 Set the baseRoute (e.g. api/products )

 Add your commands and queries as operations with HTTP methods

 Open Command Palette → SQL Service Designer: Run API Service 

 The system validates configs, generates the REST API code, builds, and launches the API

 Swagger UI opens automatically in a new browser tab for testing

 
 → Full reference: route structure, parameter mapping, request sources — Controllers 

 

 
## Fixing Validation Errors Before Running

 SQL Service Designer validates all configuration files in dependency order when you run the service. All errors must be resolved before the API will start.

 
 Error Type Cause Fix 
 
 
 File parsing error Invalid YAML syntax in any config file Check indentation — VS Code's YAML extension highlights problems 

 Missing model reference A .cmd.yaml or .qry.yaml references a .mdl.yaml that doesn't exist Verify the model: path is correct and the model file exists 

 Missing command reference A .ctl.yaml references a .cmd.yaml that doesn't exist Check the command name and path match the file 

 Parameter mapping error Mismatch between parameters in the YAML and the actual stored procedure signature Re-run Sync Command Parameters to refresh from the database 

 Duplicate controller routes Two controllers use the same baseRoute Rename one controller's route to be unique 

 Duplicate operations Same HTTP method + route used twice in one controller Change the route path or HTTP method on one operation 

 
 

 
 Command vs Query 
 Use Commands for write operations, business logic, and stored procedure calls. Use Queries for read-only access to a table or view — filtering, sorting, and pagination are included automatically.
 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 Reference

 
# Quick Reference

 This page lists all commands, file types, and common tasks in one place for quick lookup.

 
## All Commands at a Glance

 
 Command Who runs it When Output 
 
 
 Initialize SQL Service Designer Project Admin only Once per customer project Creates .infios.yaml project config 

 Import Changelog from Database Admin only Once per customer project Creates /Database/ changelog from source DB 

 Apply Changelog to Database Developer Once per new Codespace Local working database matches changelog 

 Update Changelog from Database Developer After any schema change New changeset entries written to /Database/ 

 Sync Model Fields Developer When creating/updating a model Populates model fields from database object 

 Sync Command Parameters Developer When creating/updating a command Populates command params from stored procedure 

 Run API Service Developer After configuring controllers Starts .NET API + opens Swagger UI 

 Delete SQL Service Designer Project Admin Removing project config (rare) Removes .infios.yaml 

 
 

 
## File Type Reference

 
 File Type Extension Created by Purpose References 
 
 
 Model .mdl.yaml Add New Model (right-click) Defines data shape returned by API Nothing 

 Command .cmd.yaml Add New Command (right-click) Maps stored procedure to API endpoint Models 

 Query .qry.yaml Add New Query (right-click) Exposes table/view with OData support Models 

 Controller .ctl.yaml Add New Controller (right-click) Groups endpoints under a route prefix Commands + Queries 

 Project config .infios.yaml Initialize command Project-level settings Nothing 

 Changelog /Database/ Import/Update commands Schema version history (do not edit) N/A 

 
 

 
## Decision Guide

 
 I want to… Use Command 
 
 
 Set up SQL Service Designer for a new customer Project Setup (admin) Initialize → Import Changelog → Apply Changelog → commit 

 Set up my Codespace after cloning an existing project Schema management Apply Changelog to Database 

 Track a schema change I made Schema management Update Changelog from Database 

 Expose a stored procedure as an API endpoint Command ( .cmd.yaml ) Add New Command → Sync Command Parameters 

 Expose a table for read-only queries with filtering Query ( .qry.yaml ) Add New Query 

 Group my endpoints under /api/users Controller ( .ctl.yaml ) Add New Controller 

 Generate and test the API locally Run service Run API Service 

 Auto-fill a model from a database table Model sync Sync Model Fields 

 Check field types and validation rules API Consumer Guide See Field Types & Validation 

 Understand the API response format API Consumer Guide See Response Structure 

 Handle API errors in my frontend API Consumer Guide See Error Handling 

 
 

 Last updated: 9/30/25, 1:46 PM · Edit this page 

 
 
 API Consumer Guide

 
# API Consumer Guide

 This guide is for anyone consuming a SQL Service Designer–generated API. It covers how to make requests, handle responses, and work with the data types and validation rules enforced by the API.

 
## Who This Guide Is For

 
 Frontend developers building user interfaces that consume the API

 Integration developers connecting external systems to the API

 QA engineers testing API endpoints

 Anyone who needs to understand how the generated API behaves at runtime

 
 If you're configuring the service itself (defining models, commands, and queries), see the previous SQL Service designer guide instead.

 
## API Architecture

 SQL Service Designer generates two types of API endpoints:

 
### Command Endpoints

 Command endpoints execute stored procedures and return structured data. They support all HTTP methods (GET, POST, PUT, PATCH, DELETE) and provide a consistent response format with metadata.

 Use commands for: 

 
 Creating, updating, or deleting data

 Executing business logic

 Operations that modify database state

 Complex queries that require stored procedure logic

 
 Example: 

 http 
POST /api/users/create/1?client_ref=mobile-app
X-Correlation-ID: 8b0f29b6-8d6d-4d3e-ae70-96a935ad2f64
Content-Type: application/json

{
 "userName" : "jdoe" ,
 "email" : "jdoe@example.com" ,
 "age" : 30 
} 

 
### Query Endpoints

 Query endpoints expose database tables and views using the OData protocol. They provide powerful filtering, sorting, and pagination capabilities without requiring custom code.

 Use queries for: 

 
 Reading data from tables or views

 Simple filtering and sorting operations

 Pagination of large datasets

 Standard CRUD read operations

 
 Example: 

 http 
GET /odata/users?$filter=age gt 25&$orderby=userName 

 
## Request Format

 
### Parameters

 Command endpoints resolve parameters in two ways:

 
 Without request.map : parameters are read from query string by default.

 With request.map : each command parameter is explicitly mapped from request sources ( query , header , path , or body ).

 
 All parameters are nullable unless constrained by your command or database logic.

 For detailed request.map , see Request Parameter Mapping.

 Here is an example showing both the controller ( .ctl.yaml ) and the referenced command ( .cmd.yaml ):

 yaml — myController.ctl.yaml 
displayName: "User Controller" 
description: "User endpoints" 
type: web
route: "/api/users" 
operations:
 CreateUser:
 route: create/{tenant_Id}
 command: ./myCommand.cmd.yaml
 method: post
 request:
 map:
 userName:
 displayName: "User Name" 
 source: body
 email:
 displayName: "Email" 
 source: body
 age:
 displayName: "Age" 
 source: body
 tenantId:
 sourceName: tenant_Id
 displayName: "Tenant Id" 
 source: path
 clientRef:
 sourceName: client_ref
 displayName: "Client Reference" 
 source: query
 correlationId:
 sourceName: X-Correlation-ID
 displayName: "Correlation Id" 
 source: header 

 Example command parameters resolved from the request above:

 
 userName ← body userName 

 email ← body email 

 age ← body age 

 tenantId ← path tenant_Id 

 clientRef ← query client_ref 

 correlationId ← header X-Correlation-ID 

 

 
### Field Types

 The API accepts various data types in JSON format. Understanding how each type is parsed and validated is crucial for successful integration.

 Key concepts: 

 
 All parameters are nullable (can be omitted from the incoming request)

 Type mismatches are rejected (e.g., age=abc for an integer parameter returns 400)

 Integer types reject decimal values — no rounding or truncation

 Validation rules are enforced before your stored procedure executes

 
 See Field Types and Validation for complete details on each data type.

 
### Validation

 Validation occurs automatically during request processing:

 
 Type validation — Ensures values match expected types

 Constraint validation — Checks length, range, pattern, precision, and scale rules

 Business validation — Custom logic in your stored procedures

 
 Failed validation returns a 400 Bad Request with detailed error information.

 
## Response Format

 
### Success Responses

 Successful requests return a 200 OK status with data in a structured format.

 Command responses include:

 
 data — The primary result from the stored procedure

 returnCode — The stored procedure's return value

 outputParameters — Any output or input/output parameters passed to the stored procedure

 
 Query responses use OData format:

 
 value — Array of result objects

 @odata.context — Metadata about the query

 @odata.count — Total count (when requested)

 
 See API Response Structure for complete details.

 
### Error Responses

 Failed requests return appropriate HTTP status codes with error details:

 
 400 Bad Request — Invalid input or validation failures

 403 Forbidden — Authorization failures

 500 Internal Server Error — Unexpected system errors

 
 See Error Responses for complete details on error formats and handling.

 
## Quick Start

 
### Making Your First Request

 
 Identify the endpoint — Check your API documentation or Swagger UI

 Prepare your data — Format values according to field types

 Validate locally — Check constraints before sending

 Send the request — Use your preferred HTTP client

 Handle the response — Process success or error responses

 

 
### Example: Creating a User

 javascript 
async function createUser(payload) {
 const response = await fetch(`/api/users/create/${payload.tenantId}?client_ref=${encodeURIComponent(payload.clientRef)}`, {
 method: 'POST' ,
 headers: {
 'Content-Type' : 'application/json' ,
 'X-Correlation-ID' : payload.correlationId
 },
 body: JSON.stringify({
 userName: payload.userName,
 email: payload.email,
 age: payload.age
 })
 });

 if (!response.ok) {
 throw new Error(`HTTP ${response.status}`);
 }

 const result = await response.json();
 return result.data;
} 

 
## Key Differences from Typical REST APIs

 
### Consistent Response Wrapper

 Command responses always include data , returnCode , and outputParameters — even when the stored procedure returns no data. This provides a predictable structure for all operations.

 
### Nullable Everything

 All parameters and fields are nullable by default. Omitting a parameter from the incoming request passes null to your stored procedure.

 
### Strict Type Handling

 Integer types reject decimal values entirely — sending age=25.5 returns a 400 error rather than rounding to 25. This prevents unintended data loss.

 
### Trace ID Inconsistency

 Error responses use different field names for trace IDs:

 
 400 errors: traceId 

 500 errors: Id 

 
 Be sure to check both when implementing error logging.

 
## Next Steps

 
 Field Types and Validation — Learn how each data type behaves and what validation rules apply

 API Response Structure — Understand the format of successful responses

 Error Responses — Learn how to handle and recover from errors

 

 
## Additional Resources

 
 Swagger UI — Interactive API documentation (available when running the service)

 OData Documentation — https://www.odata.org/documentation/ 

 Service Configuration Guide — Service Configuration Overview

 

 Last updated: 3/3/26, 4:30 PM · Edit this page 

 
 
 API Consumer Guide · 4.1

 
# Field Types & Validation

 This document describes how the API service handles different field types, including how values are parsed from JSON requests and how validation rules are enforced.

 
 Part of API Consumer Guide 
 This page is part of the API Consumer Guide . For service configuration, see Models.
 

 
## Field Type Behavior

 All field types in the API service are nullable, meaning they can accept null values in JSON requests. The API uses ASP.NET Core's model binding to convert JSON values to .NET types.

 
### Boolean (bool)

 Expected JSON values: 

 
 true or false (boolean literals)

 "true" or "false" (case-insensitive strings)

 1 or 0 (numeric values)

 
 Behavior: 

 // Valid requests 
{ "isActive" : true }
{ "isActive" : "true" }
{ "isActive" : 1 }
{ "isActive" : null }

 // Invalid - returns 400 Bad Request 
{ "isActive" : "yes" }
{ "isActive" : 2 } 

 Validation: No validation options available for boolean fields.

 
### Character (char)

 Expected JSON values: 

 
 Single character string: "A" 

 
 Behavior: 

 // Valid requests 
{ "grade" : "A" }
{ "grade" : null }

 // Invalid - returns 400 Bad Request 
{ "grade" : "AB" } // Multiple characters 
{ "grade" : "" } // Empty string 

 Validation: 

 
 pattern : Regular expression to validate the character

 

 
### Date and Time (DateTime)

 Expected JSON values: 

 
 ISO 8601 format: "2024-01-15T10:30:00Z" 

 Date only: "2024-01-15" 

 Various other standard formats supported by .NET

 
 Behavior: 

 // Valid requests 
{ "hireDate" : "2024-01-15T10:30:00Z" }
{ "hireDate" : "2024-01-15" }
{ "hireDate" : null }

 // Invalid - returns 400 Bad Request 
{ "hireDate" : "01/15/2024" } // May fail depending on culture 
{ "hireDate" : "invalid" } 

 Validation: 

 
 minDate : Minimum allowed date/time (ISO 8601 format)

 maxDate : Maximum allowed date/time (ISO 8601 format)

 

 
### Globally Unique Identifier (Guid)

 Expected JSON values: 

 
 Standard GUID format: "550e8400-e29b-41d4-a716-446655440000" 

 Formats with or without hyphens and braces are supported

 
 Behavior: 

 // Valid requests 
{ "userId" : "550e8400-e29b-41d4-a716-446655440000" }
{ "userId" : "550e8400e29b41d4a716446655440000" }
{ "userId" : null }

 // Invalid - returns 400 Bad Request 
{ "userId" : "not-a-guid" }
{ "userId" : "123" } 

 Validation: 

 
 pattern : Uses standard GUID format validation

 

 
### Integer Types

 Integer types include sbyte , byte , short , int , and long .

 Expected JSON values: 

 
 Numeric values within the type's range

 Numeric strings are converted: "123" → 123 

 
 Behavior: 

 // Valid requests (for int) 
{ "age" : 25 }
{ "age" : "25" }
{ "age" : null }

 // Invalid - returns 400 Bad Request 
{ "age" : 25.5 } // Decimal values are rejected 
{ "age" : "25.5" } // Not rounded or truncated 
{ "age" : 2147483648 } // Exceeds int max value 
{ "age" : "abc" } 

 Important: Decimal values are rejected , not rounded or truncated. If you send 25.5 for an integer field, you will receive a 400 Bad Request error.

 Validation: 

 
 minValue : Minimum allowed value

 maxValue : Maximum allowed value

 
 Type Ranges: 

 
 Type Minimum Maximum 
 
 
 sbyte -128 127 

 byte 0 255 

 short -32,768 32,767 

 int -2,147,483,648 2,147,483,647 

 long -9,223,372,036,854,775,808 9,223,372,036,854,775,807 

 
 

 
### Floating-Point Types (float, double)

 Expected JSON values: 

 
 Numeric values with or without decimal points

 Scientific notation: 1.23e10 

 
 Behavior: 

 // Valid requests 
{ "temperature" : 98.6 }
{ "temperature" : "98.6" }
{ "temperature" : 98 }
{ "temperature" : 1.23e10 }
{ "temperature" : null }

 // Invalid - returns 400 Bad Request 
{ "temperature" : "abc" }
{ "temperature" : "98.6.5" } 

 Validation: 

 
 minValue : Minimum allowed value

 maxValue : Maximum allowed value

 

 
### Decimal

 Expected JSON values: 

 
 Numeric values with or without decimal points

 Must be within the range of .NET decimal type

 
 Behavior: 

 // Valid requests 
{ "salary" : 75000.50 }
{ "salary" : "75000.50" }
{ "salary" : 75000 }
{ "salary" : null }

 // Invalid - returns 400 Bad Request 
{ "salary" : "abc" }
{ "salary" : 1e50 } // Exceeds decimal range 

 Validation: 

 
 precision : Total number of digits (both before and after decimal point)

 scale : Number of digits after the decimal point

 minValue : Minimum allowed value

 maxValue : Maximum allowed value

 
 Precision and Scale Example: 

 yaml — # Configuration 
validation:
 precision: 10 
 scale: 2 

 # Valid values: 12345678.90, 1.23, 0.01 
 # Invalid: 123456789.00 (11 digits total), 1.234 (3 decimal places) 

 
### String

 Expected JSON values: 

 
 Text values enclosed in quotes

 Empty strings are allowed: "" 

 
 Behavior: 

 // Valid requests 
{ "name" : "John Doe" }
{ "name" : "" }
{ "name" : null }

 // All string values are accepted unless validation rules reject them 

 Validation: 

 
 minLength : Minimum string length (in characters)

 maxLength : Maximum string length (in characters)

 pattern : Regular expression pattern the string must match

 

 
## Validation Enforcement

 
### When Validation Occurs

 Validation is enforced automatically by the API service during request processing, before your stored procedure is called. This happens in two stages:

 
 Model Binding — ASP.NET Core converts JSON values to .NET types
 
 Type mismatches are caught here (e.g., sending "abc" for an integer field)

 Returns 400 Bad Request with model binding error details

 
 

 Data Annotation Validation — Validation rules from your configuration are checked
 
 Length, range, pattern, precision, and scale constraints are enforced

 Returns 400 Bad Request with validation error details

 
 

 

 
### Client-Side Validation

 To avoid unnecessary API calls, implement the same validation rules on the client side:

 String Validation: 

 javascript // Example: minLength: 3, maxLength: 50 
function validateString(value) {
 if (value === null) return true; // Nullable 
 if (value.length < 3) return false;
 if (value.length > 50) return false;
 return true;
} 

 Numeric Validation: 

 javascript // Example: minValue: 0, maxValue: 100 
function validateNumber(value) {
 if (value === null) return true; // Nullable 
 if (value < 0 || value > 100) return false;
 return true;
} 

 Decimal Precision/Scale: 

 javascript // Example: precision: 10, scale: 2 
function validateDecimal(value) {
 if (value === null) return true; // Nullable 

 const str = value.toString();
 const parts = str.split('.');
 const integerDigits = parts[0].replace('-', '').length;
 const decimalDigits = parts[1] ? parts[1].length : 0;

 if (integerDigits + decimalDigits > 10) return false; // precision 
 if (decimalDigits > 2) return false; // scale 

 return true;
} 

 Pattern Validation: 

 javascript // Example: pattern: "^[A-Z]{2}[0-9]{4}$" 
function validatePattern(value, pattern) {
 if (value === null) return true; // Nullable 
 const regex = new RegExp(pattern);
 return regex.test(value);
} 

 
### Validation Error Response

 When validation fails, the API returns a 400 Bad Request response. See Error Responses for the complete error response structure.

 
## Null Handling

 All fields in the API service are nullable. This means:

 
 You can omit fields from your JSON request

 You can explicitly send null values

 The API will pass null to your stored procedure for that parameter

 
 // All of these are valid 
{ "userId" : 123 , "userName" : "jdoe" }
{ "userId" : 123 , "userName" : null }
{ "userId" : 123 } // userName is implicitly null 

 
## Type Conversion Summary

 
 Field Type Accepts Numbers Accepts Strings Accepts Booleans Conversion Behavior 
 
 
 bool Yes (0, 1) Yes ("true", "false") Yes Case-insensitive string conversion 

 char No Yes (single char) No Must be exactly one character 

 DateTime No Yes (ISO 8601) No Parses standard date formats 

 Guid No Yes (GUID format) No Accepts various GUID formats 

 sbyte , byte , short , int , long Yes (integers only) Yes (numeric strings) No Rejects decimals — no rounding 

 float , double Yes Yes (numeric strings) No Accepts decimals and scientific notation 

 decimal Yes Yes (numeric strings) No High precision, limited range 

 string Yes (converted) Yes Yes (converted) Accepts any value, converts to string 

 
 

 Last updated: 12/18/25, 7:11 PM · Edit this page 

 
 
 API Consumer Guide · 4.2

 
# Response Structure

 SQL Service Designer generates two types of API endpoints, each with its own response format. This document describes the response structure for successful requests.

 
 Part of API Consumer Guide 
 This page is part of the API Consumer Guide . For error responses, see Error Handling .
 

 
 Command Endpoints — Execute stored procedures and return a structured response with metadata

 Query Endpoints — Expose tables/views using OData format for read-only operations

 

 
## Command Responses

 Command endpoints return a consistent response structure, regardless of the specific command or data being returned. This standardized format makes it easier to handle responses consistently across your application.

 
### Response Properties

 Every command response includes the following top-level properties:

 
 Property Type Description 
 
 
 data varies The primary result data from the command (type depends on command configuration) 

 returnCode int? The return code from the stored procedure 

 outputParameters object Collection of output and input/output parameters from the stored procedure 

 
 

 
### Response Structure by Return Type

 The structure of the data property varies based on the command's configured return type:

 
### nonQuery

 No data is returned in the data property. Results are passed through outputParameters only.

 {
 "data" : null ,
 "returnCode" : 0 ,
 "outputParameters" : {
 "recordsAffected" : 5 
 }
} 

 
### scalar

 A single value is returned in the data property.

 {
 "data" : 42 ,
 "returnCode" : 0 ,
 "outputParameters" : {}
} 

 
### entity

 A single object with multiple fields is returned in the data property.

 {
 "data" : {
 "userId" : 123 ,
 "userName" : "jdoe" ,
 "email" : "jdoe@example.com" 
 },
 "returnCode" : 0 ,
 "outputParameters" : {}
} 

 
### list

 An array of objects is returned in the data property.

 {
 "data" : [
 {
 "userId" : 123 ,
 "userName" : "jdoe" 
 },
 {
 "userId" : 456 ,
 "userName" : "asmith" 
 }
 ],
 "returnCode" : 0 ,
 "outputParameters" : {}
} 

 
### set

 Multiple datasets are returned as named properties within the data object. Each property can be a scalar, entity, or list.

 {
 "data" : {
 "users" : [
 {
 "userId" : 123 ,
 "userName" : "jdoe" 
 }
 ],
 "totalCount" : 1 ,
 "summary" : {
 "activeUsers" : 50 ,
 "inactiveUsers" : 10 
 }
 },
 "returnCode" : 0 ,
 "outputParameters" : {}
} 

 
### Output Parameters

 The outputParameters object contains all output and input/output parameters defined in the command configuration. The property names match the parameter names defined in the command.

 {
 "data" : { ... },
 "returnCode" : 0 ,
 "outputParameters" : {
 "newUserId" : 789 ,
 "errorMessage" : null ,
 "recordsProcessed" : 15 
 }
} 

 
### Return Code

 The returnCode property contains the return value from the stored procedure. This is typically used to indicate success (0) or various error conditions (non-zero values), depending on your stored procedure implementation.

 
## Query Responses

 Query endpoints use the OData format and return data directly without the command response wrapper structure. This format is optimized for read-only operations and supports standard OData query parameters for filtering, sorting, and pagination.

 
### OData Response Structure

 {
 "value" : [
 {
 "userId" : 123 ,
 "userName" : "jdoe" 
 }
 ],
 "@odata.context" : "..." ,
 "@odata.count" : 1 
} 

 For more information on OData query capabilities, see the OData documentation .

 
## Related Documentation

 
 Error Handling — Error response formats and status codes

 Field Types & Validation — How field types are parsed and validated

 API Consumer Guide — Complete guide for API consumers

 

 Last updated: 12/18/25, 7:11 PM · Edit this page 

 
 
 API Consumer Guide · 4.3

 
# Error Handling

 This document describes the error response formats returned by the API service when requests fail. Understanding these formats allows you to handle errors appropriately in your client application.

 
 Part of API Consumer Guide 
 This page is part of the API Consumer Guide . For successful responses, see Response Structure .
 

 
## HTTP Status Codes

 The API service uses standard HTTP status codes to indicate the type of error:

 
 Status Code Description When It Occurs 
 
 
 400 Bad Request The request is invalid Type conversion failures, validation errors, or malformed requests 

 403 Forbidden Access is denied Authorization failures or business rule violations that throw ForbiddenException 

 500 Internal Server Error An unexpected error occurred Unhandled exceptions, database errors, or system failures 

 
 

 
## Error Response Formats

 
### 400 Bad Request

 The 400 status code is returned for two types of errors: model binding failures and validation failures.

 
### Model Binding Errors

 Model binding errors occur when the API cannot convert the provided JSON values to the expected .NET types.

 Example Request: 

 POST /api/users/create
{
 "age" : "not-a-number" ,
 "salary" : 50000 
} 

 Response: 

 HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
 "errors" : {
 "age" : [
 "The value 'not-a-number' is not valid for age." 
 ]
 },
 "type" : "https://tools.ietf.org/html/rfc7231#section-6.5.1" ,
 "title" : "One or more validation errors occurred." ,
 "status" : 400 ,
 "traceId" : "00-1234567890abcdef-1234567890abcdef-00" 
} 

 Response Structure: 

 
 Property Type Description 
 
 
 type string URI reference identifying the problem type 

 title string Human-readable summary of the error 

 status number HTTP status code (400) 

 errors object Dictionary of field names to error message arrays 

 traceId string Unique identifier for tracing the request 

 
 

 
### Validation Errors

 Validation errors occur when values pass type conversion but fail validation rules defined in your model or command configuration.

 Example Request: 

 POST /api/users/create
{
 "userName" : "ab" ,
 "age" : 150 
} 

 Response (when using DataAnnotations): 

 HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
 "type" : "https://tools.ietf.org/html/rfc7231#section-6.5.1" ,
 "title" : "One or more validation errors occurred." ,
 "status" : 400 ,
 "errors" : {
 "userName" : [
 "The field userName must be a string with a minimum length of 3 and a maximum length of 50." 
 ],
 "age" : [
 "The field age must be between 0 and 120." 
 ]
 },
 "traceId" : "00-1234567890abcdef-1234567890abcdef-00" 
} 

 Response (when using ValidationException): 

 HTTP/1.1 400 Bad Request
Content-Type: text/plain

Validation failed: userName must be at least 3 characters long. 

 The format depends on where the validation occurs:

 
 DataAnnotations (automatic) — Returns structured problem details with all validation errors

 ValidationException (thrown in code) — Returns plain text with the exception message

 

 
### 403 Forbidden

 The 403 status code is returned when a ForbiddenException is thrown, typically for authorization failures or business rule violations.

 Example Request: 

 POST /api/users/delete
{
 "userId" : 123 
} 

 Response: 

 HTTP/1.1 403 Forbidden
Content-Length: 0 

 The 403 response has no body content . The status code itself indicates that the operation is forbidden.

 Common Scenarios: 

 
 User lacks permission to perform the operation

 Business rules prevent the operation (e.g., cannot delete a user with active orders)

 Resource is locked or in a state that prevents modification

 
 
 Note: While ForbiddenException can include an error message in the code (for server-side logging), this message is not returned to the client. Only the 403 status code is sent.
 

 
### 500 Internal Server Error

 The 500 status code is returned for unexpected errors that are not handled by the application code.

 Response: 

 HTTP/1.1 500 Internal Server Error
Content-Type: application/json

{
 "Id" : "6599cd9d-0de2-4653-b0c3-333aabf36b11" ,
 "StatusCode" : 500 ,
 "Message" : "Something went wrong. Exception message: The INSERT statement conflicted..." ,
 "Type" : "Microsoft.Data.SqlClient.SqlException" 
} 

 Response Structure: 

 
 Property Type Description 
 
 
 Id string Unique identifier (GUID) for tracing the request 

 StatusCode number HTTP status code (500) 

 Message string Error message including exception details 

 Type string The .NET exception type that occurred 

 
 
 Common Scenarios: 

 
 Database connection failures

 Stored procedure errors (e.g., constraint violations, syntax errors)

 Unhandled exceptions in application code

 System resource exhaustion

 
 Important: The Message field includes detailed error information from the database or application. Use the Id (trace ID) when reporting issues to the development team.

 
## Error Handling Best Practices

 
### Client-Side Error Handling

 Implement error handling that accounts for all possible status codes:

 javascript 
async function callApi(endpoint, data) {
 try {
 const response = await fetch(endpoint, {
 method: 'POST' ,
 headers: { 'Content-Type' : 'application/json' },
 body: JSON.stringify(data)
 });

 if (response.ok) {
 return await response.json();
 }

 // Handle error responses 
 switch (response.status) {
 case 400 :
 const errorData = await response.json();
 if (errorData.errors) {
 // Structured validation errors 
 handleValidationErrors(errorData.errors);
 } else {
 // Plain text error 
 const errorText = await response.text();
 handleValidationError(errorText);
 }
 break;

 case 403 :
 handleForbidden();
 break;

 case 500 :
 const serverError = await response.json();
 handleServerError(serverError);
 break;

 default:
 handleUnexpectedError(response.status);
 }
 } catch (error) {
 // Network errors, timeouts, etc. 
 handleNetworkError(error);
 }
}

function handleValidationErrors(errors) {
 // errors is an object like: { "userName": ["error1", "error2"], "age": ["error3"] } 
 for (const [field, messages] of Object.entries(errors)) {
 messages.forEach(message => {
 console.error(`${field}: ${message}`);
 // Display error next to the field in your UI 
 });
 }
} 

 
### Displaying Validation Errors

 For 400 Bad Request responses with structured errors, display messages next to the relevant form fields:

 javascript 
function displayFieldErrors(errors) {
 // Clear previous errors 
 document.querySelectorAll('.error-message').forEach(el => el.remove());

 // Display new errors 
 for (const [fieldName, messages] of Object.entries(errors)) {
 const field = document.querySelector(`[name="${fieldName}"]`);
 if (field) {
 const errorDiv = document.createElement('div');
 errorDiv.className = 'error-message';
 errorDiv.textContent = messages.join(', ');
 field.parentNode.appendChild(errorDiv);
 }
 }
} 

 
### Logging and Monitoring

 Always log the traceId from error responses for troubleshooting:

 javascript 
function handleServerError(errorResponse) {
 console.error(`Server error occurred. Trace ID: ${errorResponse.Id}`);
 console.error(`Error type: ${errorResponse.Type}`);
 console.error(`Message: ${errorResponse.Message}`);

 // Send to your logging service 
 logToMonitoring({
 level: 'error' ,
 message: 'API server error' ,
 traceId: errorResponse.Id,
 errorType: errorResponse.Type,
 errorMessage: errorResponse.Message,
 timestamp: new Date().toISOString()
 });

 // Show user-friendly message 
 showErrorMessage( 'An unexpected error occurred. Please try again later.' );
} 

 
## Preventing Errors

 
### Validate Before Sending

 Implement client-side validation to catch errors before making API calls:

 
 Type Validation — Ensure values match expected types (see Field Types )

 Range Validation — Check min/max values for numeric fields

 Length Validation — Verify string length constraints

 Pattern Validation — Test regular expression patterns

 Required Fields — Ensure all required fields are provided

 

 
### Handle Null Values Appropriately

 Remember that all fields are nullable:

 
 Omitting a field is equivalent to sending null 

 Explicitly sending null is valid

 Empty strings ( "" ) are different from null 

 
 javascript // Good: Explicitly handle null/undefined 
const requestData = {
 userId: userId ?? null,
 userName: userName ?? null,
 age: age ?? null
};

 // Better: Only include non-null values if that's your intent 
const requestData = {};
if (userId !== null && userId !== undefined) requestData.userId = userId;
if (userName !== null && userName !== undefined) requestData.userName = userName;
if (age !== null && age !== undefined) requestData.age = age; 

 
## Summary

 
 Status Code Response Format Body Content Trace ID Field 
 
 
 400 JSON (problem details) or plain text Validation error details traceId 

 403 Empty None N/A 

 500 JSON (custom format) Detailed error message and exception type Id 

 
 
 For successful responses, see Response Structure .

 Last updated: 12/18/25, 7:11 PM · Edit this page 

 
 
 Getting Started

 
# How It Works

 Before writing a single YAML file, it helps to understand the environment you work in, how SQL Service Designer tracks database changes, and how the four configuration files compose into a running REST API.

 
## The Environment You Work In

 SQL Service Designer runs inside GitHub Codespaces — a cloud-hosted development environment that opens directly in VS Code in your browser. When you open a Codespace, a Dev Container provisions automatically. This is a Docker container pre-configured for your project.

 Inside that Dev Container, a SQL Server instance runs locally . This is a real, fully functional SQL Server — not a mock or a stub. You can query it, insert rows, execute stored procedures, and modify its schema using the SQL Server extension in VS Code, Azure Data Studio, or any SQL client that can connect to it.

 Every developer gets their own isolated copy. Changes one developer makes to their local database do not affect anyone else's.

 
 
 
 
 GitHub Repo 
 Code + /Database/ 
 
 
 GitHub Codespace 
 Cloud VM · VS Code 
 
 Dev Container 
 
 
 SQL Server 
 Local to your Codespace 
 
 
 Your Work 
 Schema changes 
 + YAML config files 
 One isolated environment per developer — each Codespace has its own SQL Server 
 
 

 
 The local database starts empty 
 Every time you open a new Codespace, the SQL Server inside it starts with an empty database. Running Apply Changelog to Database replays all committed changesets and builds the full schema. See Start Working on a Project for the exact steps.
 

 
## The Changelog — Git for Your Database

 SQL code doesn't live in files the way application code does. When you add a column or modify a stored procedure locally, that change exists only in your database instance — it has no Git history, no diff, no way to review it before it reaches production.

 The changelog is how SQL Service Designer bridges that gap. It is a folder — /Database/ — containing YAML files that record every schema change your team has ever made. Each individual change is a changeset : a single atomic operation (add a column, create a table, alter a stored procedure) with a unique ID, author, and timestamp.

 
 Concept Analogy In SQL Service Designer 
 
 
 Changelog A Git repository The /Database/ folder — the complete ordered history of all schema changes 

 Changeset A Git commit One YAML entry — a single atomic change with a unique ID 

 Apply Changelog Git clone + checkout Replays all changesets in order to rebuild the schema from scratch 

 Update Changelog Git diff + commit Detects what changed in your working database and writes new changeset entries 

 
 

 
### Liquibase under the hood

 SQL Service Designer uses Liquibase — an open-source database migration tool — to manage the changelog. The YAML format you see in /Database/ (with databaseChangeLog , changeSet , id , author ) is Liquibase's format. You never interact with Liquibase directly — SQL Service Designer handles it — but knowing it is there explains why the changeset format looks the way it does, and why developers familiar with Liquibase will immediately recognise it.

 
### Forward-only by default

 The changelog is primarily a forward deployment mechanism. Adding a column, creating a table, or adding a stored procedure can be reversed by a rollback changeset. Dropping a table or converting existing data cannot — that data is gone. This is why SQL Service Designer flags destructive operations with warnings before you commit them. See Warnings Reference for the full list.

 
## The Three Databases

 Three distinct database concepts exist at any point in a project. Understanding which is which prevents a lot of confusion.

 
 Database Where it lives Who owns it What it's for 
 
 
 Source database External server (production-like) Administrator / customer The reference schema. Used once during initial setup to generate the first changelog. Developers never connect to it directly. 

 Changelog /Database/ folder in the Git repo The whole team The version-controlled history of every schema change. The single source of truth for what the database structure should be. 

 Working database SQL Server inside your Dev Container You — isolated per Codespace Where you make and test schema changes before capturing them. Rebuilt from the changelog each time you open a new Codespace. 

 
 

 
## The Four-File API Framework

 When building a REST API, you create up to four types of YAML configuration files. SQL Service Designer reads these files, validates them, generates the server-side code, and starts the API. You never write the server code directly.

 The four file types have a strict dependency order — each layer can reference the layer before it, but not the other way around.

 
 
 
 
 Models 
 *.mdl.yaml 
 Define data shapes 
 
 
 Commands 
 *.cmd.yaml 
 Map stored procs 
 
 
 Queries 
 *.qry.yaml 
 Expose tables/views 
 
 
 Controllers 
 *.ctl.yaml 
 Define API routes 
 Each layer can reference the layer before it — not the other way around 
 
 

 
 File What you define What SQL Service Designer generates 
 
 
 .mdl.yaml Fields, types, validation rules Typed response class used by commands and queries 

 .cmd.yaml Stored procedure name, parameters, return type REST endpoint that calls the stored procedure 

 .qry.yaml Target table or view, model reference Read-only OData endpoint with filtering, sorting, pagination 

 .ctl.yaml Route prefix, operations, parameter mapping Controller grouping endpoints under a single route 

 
 

 
 Where to go next 
 For the schema change workflow, start with How Schema Changes Work . For building an API, start with How API Generation Works .
 

 Last updated: May 2026 · Edit this page 

 
 
 Getting Started

 
# Start Working on a Project

 You have been added to an existing project. The administrator has already completed setup — the changelog is in the repo and ready to use. This page walks you through everything you need before you can start working.

 
 Precondition 
 An administrator must have completed Project Setup before you follow this guide. If the /Database/ folder does not exist in the repo, setup has not been done yet.
 

 
## What You Are Setting Up

 When a Codespace first opens, the SQL Server instance inside it starts with an empty database — no tables, no stored procedures, nothing. The schema is not automatically applied. You need to run one command — Apply Changelog to Database — which replays every changeset in the /Database/ folder in order and rebuilds the full schema from scratch.

 You do this once per new Codespace. After that your local database is ready and matches the last committed schema.

 
 
 1

 
 Open your Codespace 
 Tool: GitHub / Codespaces UI — Navigate to the repository on github.com. Click Code → Codespaces → Open in Codespace (or create a new one). VS Code opens in your browser and the Dev Container provisions — this takes one to three minutes the first time. Wait until VS Code is fully loaded before proceeding.

 

 

 
 2

 
 Confirm the changelog is present 
 Tool: SQL Service Designer extension — In the VS Code Explorer, expand the /Database/ folder. You should see YAML changeset files — these are the schema history committed by your team. If this folder is empty or missing, the admin has not completed project setup yet.

 

 

 
 3

 
 Apply the changelog to your local database 
 Tool: SQL Service Designer extension — Open the Command Palette ( Ctrl+Shift+P ) and run SQL Service Designer: Apply Changelog to Database . Watch the Output panel — you will see each changeset being applied one by one. Wait for completion before continuing.

 

 

 
 4

 
 Connect to your local SQL Server 
 Tool: SQL Server extension — Open the SQL Server extension in the VS Code sidebar. Click Add Connection and enter the local connection details from your project's devcontainer.json — typically localhost , port 1433 , with the credentials defined there. Once connected, your server appears in the extension's tree view.

 

 

 
 5

 
 Verify the schema was built correctly 
 Tool: SQL Server extension — Expand the connection in the tree view and navigate to your database. Open the Tables folder — you should see all the tables that exist in the source schema. Expand a table to confirm its columns are present. Open Programmability → Stored Procedures to confirm stored procedures are there. If the database looks empty, re-run Apply Changelog and check the Output panel for errors.

 

 

 

 
 Schema only — no data 
 Your local database will have the correct structure but no rows of data. This is expected. The changelog tracks schema (tables, columns, indexes, stored procedures) — not data. Insert test data manually or use seed scripts provided by your team.
 

 
## What You Can See After Setup

 Once Apply Changelog completes and you connect via the SQL Server extension, you should see:

 
 Object type Where to find it What to expect 
 
 
 Tables SQL Server extension → your database → Tables All tables from the source schema, with correct columns and types 

 Stored procedures SQL Server extension → Programmability → Stored Procedures All stored procedures from the source schema 

 Views SQL Server extension → Views All views from the source schema 

 Data (rows) Right-click table → Select Top 1000 Empty — no data rows are applied by the changelog 

 
 

 
## What to Do Next

 Your local database is ready. Choose the path that matches your task:

 
 
 🗄️

 
### Make a schema change

 Add a table, modify a column, create a stored procedure. Start with How Schema Changes Work if this is your first time, or go straight to Making a Schema Change for the step-by-step workflow.

 

 
 ⚡

 
### Build or update an API

 Expose a stored procedure or table as a REST endpoint. Start with How API Generation Works if this is your first time, or go straight to Building an API for the step-by-step workflow.

 

 

 Last updated: May 2026 · Edit this page 

 
 
 API Development

 
# Models

 A model defines the shape of data your API returns — the field names, their types, and the validation rules enforced on every request. Every command and query must reference a model.

 
## What a Model Does

 When a command endpoint executes a stored procedure or a query endpoint reads a table, the data it returns is shaped by a model. The model says: "the response will have these fields, these types, and these constraints." SQL Service Designer generates a typed response class from the model and enforces all validation rules before any stored procedure executes.

 Models are the base layer — they have no dependencies. Commands and queries reference models; models reference nothing.

 
## Creating a Model

 In the VS Code Explorer, right-click your service folder and select Add New Model . A new .mdl.yaml file opens in the editor with a template. Give it a descriptive name — for example product.mdl.yaml .

 After creating the file, run Sync Model Fields to populate it automatically from a database table or view.

 
## Syncing Fields from the Database

 Open the Command Palette and run SQL Service Designer: Sync Model Fields . You will be prompted to select a database table or view. SQL Service Designer reads the column definitions and populates the model with field names and types matching the database schema.

 After syncing, review each field. The sync gives you a starting point — you still need to add validation rules, adjust display names, and remove any fields that should not be exposed in the API response.

 
 Sync reads from your working database 
 Sync Model Fields connects to your local Dev Container SQL Server. Make sure Apply Changelog has been run and the table exists before syncing. See Start Working on a Project if your local database is not yet set up.
 

 
## Field Types

 Each field in a model has a type that maps to a .NET type and determines what JSON values the API accepts. The available types are:

 
 Type Accepts in JSON Notes 
 
 
 bool true , false , "true" , 0 , 1 Case-insensitive string conversion 

 char Single character string: "A" Rejects empty strings and multi-character strings 

 DateTime ISO 8601: "2024-01-15T10:30:00Z" , "2024-01-15" Standard .NET date formats supported 

 Guid "550e8400-e29b-41d4-a716-446655440000" With or without hyphens 

 int , long , short , byte , sbyte Whole numbers only Decimal values rejected — no rounding 

 float , double Numbers with or without decimal points Scientific notation supported 

 decimal Numbers with or without decimal points High precision — use for currency and financial values 

 string Any text value, including empty string Null and empty string are treated differently 

 
 
 See Field Types & Validation in the API Consumer Guide for the complete type reference including all edge cases and conversion behaviour.

 
## Validation Rules

 Validation rules are applied before your stored procedure executes. A request that fails validation returns a 400 response with field-level error details — the stored procedure is never called.

 
 Rule Applies to Example 
 
 
 minLength string Minimum number of characters 

 maxLength string , char Maximum number of characters 

 pattern string , char , Guid Regular expression the value must match 

 minValue Numeric types, DateTime Inclusive minimum value 

 maxValue Numeric types, DateTime Inclusive maximum value 

 precision decimal Total digits allowed (before + after decimal point) 

 scale decimal Digits allowed after the decimal point 

 minDate DateTime Earliest allowed date (ISO 8601) 

 maxDate DateTime Latest allowed date (ISO 8601) 

 
 

 
## Annotated Example

 # product.mdl.yaml 
 displayName : Product # Human-readable name used in Swagger 

 fields :
 - name : productId # Maps to column name in the database 
 type : int # .NET int — rejects decimals 

 - name : productName 
 type : string 
 validation :
 minLength : 1 
 maxLength : 200 

 - name : sku 
 type : string 
 validation :
 pattern : "^[A-Z]{2}[0-9]{4}$" # e.g. AB1234 

 - name : price 
 type : decimal 
 validation :
 precision : 10 # Max 10 total digits 
 scale : 2 # Max 2 decimal places 
 minValue : 0 

 - name : createdAt 
 type : DateTime 
 validation :
 minDate : "2020-01-01T00:00:00Z" 

 - name : isActive 
 type : bool # No validation options for bool 

 
 All fields are nullable 
 Every field in a model is nullable by default. Omitting a field from the request or sending null passes null to the stored procedure for that parameter. Empty string ( "" ) is different from null .
 

 Last updated: May 2026 · Edit this page 

 
 
 API Development

 
# Commands

 A command maps a stored procedure to a REST API endpoint. It defines which stored procedure to call, what parameters it accepts, and what shape of data it returns.

 
## Command vs Query — When to Use Each

 
 Use a Command when… Use a Query when… 
 
 
 You need to write, update, or delete data You need read-only access to a table or view 

 You need to execute business logic in a stored procedure You want built-in filtering, sorting, and pagination without a stored procedure 

 You need any HTTP method: GET, POST, PUT, PATCH, DELETE GET only is sufficient 

 The result has complex logic the database needs to compute A direct table or view read is sufficient 

 
 

 
## Creating a Command

 In the VS Code Explorer, right-click your service folder and select Add New Command . A new .cmd.yaml file opens with a template. Then run SQL Service Designer: Sync Command Parameters from the Command Palette — select the stored procedure and SQL Service Designer populates the parameter list automatically from the stored procedure's signature.

 
## Return Types

 The returns section of a command defines what the stored procedure returns and how it should be shaped in the API response. The type field determines the structure of the data property in the response.

 
 Return type What data contains Use when 
 
 
 entity A single object The stored procedure returns one row 

 list An array of objects The stored procedure returns multiple rows 

 scalar A single value (number, string, etc.) The stored procedure returns a count, sum, or single computed value 

 set An object with named properties, each being a scalar, entity, or list The stored procedure returns multiple result sets 

 nonQuery null The stored procedure performs an action but returns no data — results come through outputParameters 

 
 

 
## Annotated Example

 # getProducts.cmd.yaml 
 displayName : Get Products # Appears in Swagger UI 
 storedProcedure : sp_GetProducts # Exact name in the database 

 parameters : # Populated by Sync Command Parameters 
 - name : categoryId 
 type : int 
 - name : isActive 
 type : bool 

 returns :
 type : list # data will be an array 
 model : product.mdl.yaml # Must exist before this file 

 # createProduct.cmd.yaml — nonQuery example 
 displayName : Create Product 
 storedProcedure : sp_CreateProduct 

 parameters :
 - name : productName 
 type : string 
 - name : price 
 type : decimal 

 returns :
 type : nonQuery # data will be null 
 # Results come through outputParameters 

 
## What the Response Looks Like

 Every command response wraps the result in a consistent structure:

 {
 "data" : [ ... ], // Shape determined by return type + model 
 "returnCode" : 0 , // Return value from the stored procedure 
 "outputParameters" : { ... } // Any output/input-output parameters 
} 

 See Response Structure for complete examples of each return type.

 
 Referencing a command in a controller 
 In your .ctl.yaml , reference this file using the command: field — for example command: ./getProducts.cmd.yaml . See Controllers for the full controller configuration.
 

 Last updated: May 2026 · Edit this page 

 
 
 API Development

 
# Queries

 A query exposes a database table or view as a read-only REST endpoint. OData filtering, sorting, and pagination are built in — no stored procedure required.

 
## What a Query Does

 A query file points at a table or view in your working database and a model that defines the field shape. SQL Service Designer generates an OData-enabled GET endpoint from this configuration. The caller can filter, sort, and paginate results using standard OData query parameters — no custom code needed on the server side.

 Queries are GET only. If you need to write data or execute business logic, use a Command instead.

 
## Creating a Query

 In the VS Code Explorer, right-click your service folder and select Add New Query . A .qry.yaml file opens with a template. Set target to the exact name of the table or view in your database, and set model to the path of the model file you have already created.

 
## OData Query Parameters

 Query endpoints automatically support the following OData parameters. No configuration is needed to enable them.

 
 Parameter What it does Example 
 
 
 $filter Filter results by field values ?$filter=price gt 50 and isActive eq true 

 $orderby Sort results ?$orderby=productName asc 

 $top Limit the number of results returned ?$top=20 

 $skip Skip a number of results (for pagination) ?$skip=40 

 $count Include total result count in the response ?$count=true 

 
 

 
## Annotated Example

 # ProductQuery.qry.yaml 
 displayName : Product Query # Appears in Swagger UI 
 target : Products # Exact table or view name in the database 
 model : product.mdl.yaml # The model that defines the field shape 

 The response follows OData format:

 {
 "value" : [
 { "productId" : 1 , "productName" : "Widget" , "price" : 9.99 },
 { "productId" : 2 , "productName" : "Gadget" , "price" : 24.99 }
 ],
 "@odata.context" : "..." ,
 "@odata.count" : 2 // Only present when $count=true 
} 

 
 Referencing a query in a controller 
 In your .ctl.yaml , reference a query file using the command: field — not query: . For example: command: ./ProductQuery.qry.yaml . Set method: get for all query operations. This naming is intentional — both commands and queries use the same command: field in the controller.
 

 Last updated: May 2026 · Edit this page 

 
 
 API Development

 
# Controllers

 A controller groups related commands and queries under a single route prefix and defines how request parameters are mapped from the request to stored procedure parameters.

 
## What a Controller Does

 A controller is the outermost layer of the API framework. It sets the base route for a group of operations (for example /api/products ) and lists the commands and queries that are accessible under that route. It also defines how each operation receives its parameters — from the request body, the URL path, query string, or HTTP headers.

 A controller can reference both .cmd.yaml and .qry.yaml files. Both use the command: field in the controller regardless of file type.

 
## Route Structure

 The full URL of an endpoint is composed from two parts: the controller's route (the base prefix) and the operation's route (the specific path for that operation).

 # Controller route: /api/products 
 # Operation route: list 
 # Full endpoint: GET /api/products/list 

 # Controller route: /api/products 
 # Operation route: {id} (path parameter) 
 # Full endpoint: GET /api/products/{id} 

 
## Annotated Example

 # myController.ctl.yaml 
 displayName : "Product Controller" 
 type : web 
 route : "/api/products" # Base route for all operations 

 operations :
 GetProducts: # Operation name — appears in Swagger 
 route : list # Full path: GET /api/products/list 
 command : ./getProducts.cmd.yaml 
 method : get 

 QueryProducts: # A query endpoint — still uses command: 
 route : query # Full path: GET /api/products/query 
 command : ./ProductQuery.qry.yaml 
 method : get 

 CreateProduct:
 route : create/{tenantId} # Path parameter 
 command : ./createProduct.cmd.yaml 
 method : post 
 request :
 map :
 productName :
 displayName : "Product Name" 
 source : body # From JSON request body 
 price :
 displayName : "Price" 
 source : body 
 tenantId :
 sourceName : tenantId # Matches the path parameter name 
 displayName : "Tenant ID" 
 source : path # From the URL path 
 correlationId :
 sourceName : X-Correlation-ID 
 displayName : "Correlation ID" 
 source : header # From an HTTP header 

 
## Parameter Sources

 When request.map is defined, each stored procedure parameter is explicitly mapped from a source in the HTTP request. Without request.map , all parameters are read from the query string by default.

 
 Source Where the value comes from Example 
 
 
 body JSON request body { "productName": "Widget" } 

 path URL path segment /api/products/create/42 where 42 is tenantId 

 query URL query string ?client_ref=mobile-app 

 header HTTP request header X-Correlation-ID: 8b0f29b6-... 

 
 

 
 sourceName vs name 
 The key under map: is the stored procedure parameter name. Use sourceName when the request field name differs from the parameter name — for example when reading from a header like X-Correlation-ID into a parameter named correlationId .
 

 
## Validation Errors at Startup

 SQL Service Designer validates all controller configurations before the API starts. Common errors to watch for:

 
 Error Fix 
 
 
 Missing command reference — .cmd.yaml or .qry.yaml path does not exist Check the command: path is correct and the file exists 

 Duplicate controller routes — two controllers share the same route Rename one controller's route to be unique 

 Duplicate operations — same HTTP method and route used twice in one controller Change the route or method on one operation 

 
 

 Last updated: May 2026 · Edit this page 

 
 
 Schema Management

 
# How Schema Changes Work

 This page explains the three databases, what the changelog is, how changesets work, and what happens when a change flows from your local database to production — before you make a single change.

 
## The Problem Databases Don't Solve Themselves

 Application code lives in files. Every change is a Git commit — reviewable, revertable, deployable to any environment by checking out the right branch. SQL databases work differently. When you add a column or modify a stored procedure in your local SQL Server, that change exists only in your database instance. There is no file, no diff, no history. Getting that change to staging or production is a manual process prone to drift and missed steps.

 SQL Service Designer solves this by capturing every schema change as a YAML file that goes into Git — giving your database the same version-control workflow your application code already has.

 
## The Three Databases

 Three distinct databases exist at any point in a project. Keeping them straight is essential.

 
 
 
 
 Source Database 
 External server 
 Admin connects once 
 to import initial schema 
 
 Import 
 (once) 
 
 Changelog 
 /Database/ in Git 
 Ordered YAML changesets 
 Reviewed in PRs 
 Shared across the team 
 
 Apply 
 
 Update 
 
 Working Database 
 SQL Server in Dev Container 
 Where you make changes 
 
 PR merge 
 
 Staging 
 Production 
 
 

 
 Database Where Who touches it Purpose 
 
 
 Source database External server Administrator once, during initial setup The reference. Used to generate the first changelog. Developers never connect to it. 

 Changelog /Database/ folder in Git Everyone — via PR review and merge The version-controlled history. The single source of truth for what the database structure should be at any point in time. 

 Working database SQL Server inside your Dev Container You — isolated per Codespace Where you make and test changes before capturing them to the changelog. 

 
 

 
## Changelog and Changesets

 The changelog is the /Database/ folder — the complete, ordered history of all schema changes ever made to the project. It is committed to Git and shared across the team.

 A changeset is one entry inside the changelog — a single atomic operation with a unique ID, author, and timestamp. Adding a column is one changeset. Creating a table is one changeset. Modifying a stored procedure is one changeset. Each changeset is applied exactly once to any given database — Liquibase tracks which ones have already been applied and only runs new ones.

 # A changeset inside /Database/ — generated by Update Changelog 
databaseChangeLog:
 - changeSet:
 id: 20d74436-0739-4486-ac25-8acdc2a2497d 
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

 
## How Apply Changelog Works

 When you run Apply Changelog to Database , SQL Service Designer reads every changeset in the /Database/ folder in order, starting from the very first one, and executes each operation against your local SQL Server. The result is a database structurally identical to the source at the point of the last committed changeset.

 Liquibase tracks which changesets have already been applied in a table inside the database itself. If you run Apply Changelog again — for example after pulling new changesets from teammates — it skips the ones already applied and only runs the new ones.

 
## The Full Lifecycle of a Schema Change

 Every schema change follows the same path from your local Codespace to production:

 
 1
 Make the change in your working database Use the SQL Server extension to run DDL — ALTER TABLE , CREATE TABLE , CREATE PROCEDURE — against your local Dev Container SQL Server. The change is visible immediately in the object explorer.

 2
 Capture it to the changelog Run Update Changelog from Database . SQL Service Designer diffs your working database against the stored changelog and writes the difference as a new changeset YAML file in /Database/ . Review the generated file — it shows exactly what SQL operations will run on every environment when this changeset is applied.

 3
 Review warnings Check the Output panel. Destructive operations — drops, renames, type changes — are flagged. See Warnings Reference for what each warning means and what to check before proceeding.

 4
 Commit and open a PR Commit the new changeset file to Git and open a PR. Reviewers can read the YAML diff and understand exactly what database change is coming — no surprises on merge.

 5
 CI/CD applies the change to every environment When the PR merges, CI/CD runs Apply Changelog against staging and then production. The same changeset that ran on your local database runs identically everywhere — no manual SQL scripts, no drift.

 

 
 Ready to make a change? 
 See Making a Schema Change for the step-by-step workflow with the full tool breakdown.
 

 Last updated: May 2026 · Edit this page 

 
 
 Schema Management

 
# Warnings Reference

 When Update Changelog detects a potentially destructive operation, it writes the changeset and raises a warning in the Output panel. Warnings do not block the changeset — they require human review before the PR is merged.

 
 How to see warnings 
 After running Update Changelog from Database , open the Output panel in VS Code and select the SQL Service Designer channel. Warnings are listed there with the operation type and affected object.
 

 
## Dropping a Table

 High risk — permanent data loss All rows in the table are deleted when this changeset is applied. This cannot be reversed by a rollback changeset.

 
 Check Why it matters 
 
 
 Is the table genuinely unused? Search the codebase for any references to the table name in stored procedures, views, application code, and other YAML config files. 

 Is any data in the table needed? If the table has rows in staging or production, export or migrate the data before merging this changeset. 

 Are any foreign keys referencing this table? Dropping a table with dependent foreign keys will fail unless dependencies are dropped first. 

 Have dependent views or stored procedures been updated? Any view or stored procedure that references this table will become invalid after the drop. 

 
 

 
## Dropping a Column

 High risk — permanent data loss All values in the column are deleted when this changeset is applied across all rows in the table.

 
 Check Why it matters 
 
 
 Does any stored procedure reference this column? Stored procedures that SELECT, INSERT, or UPDATE this column will fail after the drop. 

 Does any view reference this column? Views that include this column will become invalid. 

 Does any .mdl.yaml or .cmd.yaml reference this column? Your YAML config files may reference this field by name. Remove or update those references before running the API service. 

 Is the column data needed? If any downstream system depends on this column's values, migrate or archive the data first. 

 
 

 
## Changing a Column Type

 Medium risk — conversion may fail or lose precision The existing values in the column must survive conversion to the new type. If they cannot, the changeset will fail when applied.

 
 Check Why it matters 
 
 
 Can existing values convert without loss? Examples: varchar → int will fail if any value contains non-numeric characters. decimal(10,4) → decimal(10,2) silently truncates precision. 

 Have you tested the conversion on staging? Always apply type-change changesets to a staging environment with real data before merging to production. 

 Are stored procedures or views affected? Type changes can cause implicit conversion warnings or failures in dependent objects. 

 
 

 
## Renaming a Table

 Medium risk — breaking change for all consumers Any object that references the old table name will break after this changeset is applied.

 
 Check Why it matters 
 
 
 Update all stored procedures that reference the old name Every stored procedure that queries or modifies this table needs to be updated and captured as a changeset in the same PR. 

 Update all views that reference the old name Same as stored procedures — views referencing the old name will become invalid. 

 Update all .qry.yaml files with target: pointing to the old name Query files reference the table name directly in the target: field. 

 Check application code for hardcoded table names Any direct SQL in application code referencing the old table name needs updating. 

 
 

 
## Renaming a Column

 Medium risk — breaking change for all consumers of that column 

 
 Check Why it matters 
 
 
 Update all stored procedures that reference the old column name Every SELECT, INSERT, UPDATE, or WHERE clause using the old name will fail. 

 Update all .mdl.yaml files that include this field Model fields reference column names. Update the field name and re-run Sync Model Fields to confirm alignment. 

 Update all .cmd.yaml parameter mappings Command parameter names that match old column names may need updating. 

 Check views that reference the old column name Views that SELECT this column by name become invalid after the rename. 

 
 

 
## What Cannot Be Undone

 The changelog applies changes in one direction — forward. Operations that delete data (drops) or convert data (type changes) cannot be reversed by a rollback changeset because the original data no longer exists. The only recovery path is a database restore from backup.

 Before merging any PR that contains these warning types, always apply the changeset to a staging environment with a copy of production data and confirm it runs cleanly. Never apply destructive changesets directly to production without staging validation.

 
 No automatic rollback for data loss 
 A changeset that drops a table or column with existing data cannot be rolled back by SQL Service Designer. Always validate on staging before merging to production.
 

 Last updated: May 2026 · Edit this page 

 
 
 API Development

 
# How API Generation Works

 This page explains what SQL Service Designer generates, the two types of endpoint it produces, and how the four YAML configuration files depend on each other — before you write a single file.

 
## What Gets Generated

 SQL Service Designer generates a standard REST API . Any HTTP client can call it — a React frontend, a mobile app, a Java service, a Python script, Postman. The server runs on .NET, but that is an implementation detail invisible to the caller. The generated API exposes standard HTTP endpoints, accepts JSON request bodies, and returns JSON responses.

 When you run Run API Service , SQL Service Designer validates your YAML files, generates the server-side code, builds it, and starts the API. You never write controllers, routing code, or parameter binding — the tool generates all of it from your configuration.

 
 
 
 
 Your YAML Files 
 
 mdl · cmd · qry · ctl 
 
 Run API Service 
 
 
 SQL Service Designer 
 1. Validate configs 
 2. Generate server code 
 3. Build and start API 
 
 
 Running REST API 
 HTTP endpoints ready 
 Swagger UI at /swagger 
 Request validation built in 
 Any HTTP client can call it 
 
 
 Any Client 
 
 React · Java · Python 
 mobile · Postman 
 
 

 
## Two Types of Endpoint

 SQL Service Designer generates two fundamentally different types of REST endpoint. You choose which type to build based on what you need to expose.

 
 Endpoint type Backed by HTTP methods Use when 
 
 
 
 Command endpoint 
 .cmd.yaml 
 A stored procedure 
 GET, POST, PUT, PATCH, DELETE 
 You need to write data, execute business logic, or call a stored procedure with custom parameters 
 

 
 Query endpoint 
 .qry.yaml 
 A table or view 
 GET only 
 You need read-only access to a table or view with built-in filtering, sorting, and pagination 
 

 
 

 
## The Four-File Dependency Chain

 Four YAML file types compose into a running API. They have a strict dependency order — you must create them in sequence because each layer references the one before it.

 
 
 
 
 1. Model 
 *.mdl.yaml 
 Fields · types · validation 
 
 
 2a. Command 
 *.cmd.yaml 
 Stored procedure endpoint 
 GET · POST · PUT · PATCH · DELETE 
 — OR — 
 
 
 2b. Query 
 *.qry.yaml 
 Table / view endpoint 
 GET only · OData built in 
 
 
 
 3. Controller 
 *.ctl.yaml 
 Route prefix · operations 
 
 

 
 Layer File References What it defines 
 
 
 Model .mdl.yaml Nothing — base layer The shape of data the API returns. Every command and query needs a model. 

 Command .cmd.yaml A model Which stored procedure to call, its parameters, and what the response looks like. 

 Query .qry.yaml A model Which table or view to expose for read-only OData access. 

 Controller .ctl.yaml Commands and queries The route prefix, the HTTP method for each operation, and how request parameters are mapped. 

 
 

 
## What the Running API Includes

 Once Run API Service completes successfully, you have a running REST API with the following built in — no additional configuration needed:

 
 Feature Where to see it 
 
 
 HTTP endpoints at the routes you configured Browser or any HTTP client 

 Swagger UI for interactive testing and documentation localhost:PORT/swagger — opens automatically 

 Request validation — type checking, length limits, range checks, regex patterns Returns 400 with field-level error details on failure 

 OData filtering, sorting, pagination on query endpoints ?$filter=price gt 50&$orderby=name&$top=10 

 Structured response wrapper on command endpoints data , returnCode , outputParameters 

 
 

 
 Ready to build? 
 See Building an API for the step-by-step workflow, or go to Models to start with the base layer.
 

 Last updated: May 2026 · Edit this page 

 

 
 
 On this page
