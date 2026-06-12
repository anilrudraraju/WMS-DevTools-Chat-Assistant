# SSD Dev Environment Cheat Sheet

## The Three Things To Keep Separate

When people talk about SQL Service Designer, Codespaces, dev containers, and SQL Server, they often blur three separate pieces:

```text
1. VS Code UI
   Where you click, type, use Explorer, Chat, Command Palette, etc.

2. VS Code extension host / workspace side
   Where workspace extensions run. This is where SSD runs.

3. SQL Server
   The actual database engine. SSD connects to this from wherever SSD is running.
```

The key rule:

```text
Wherever the VS Code extension host runs, that is where SSD runs.
Wherever SSD runs, that environment must be able to reach SQL Server.
```

## What "Workspace" Means

In VS Code, the workspace is the project folder you opened.

For this repo, that means something like:

```text
/workspaces/WMS-DevTools-Chat-Assistant
```

or locally:

```text
C:\...\WMS-DevTools-Chat-Assistant
```

The workspace contains files such as:

```text
.infios.yaml
Database/
mcp-server/
vscode-participant/
```

When someone says "workspace side," they usually mean the environment that owns the opened folder and runs:

```text
VS Code server
VS Code extension host
terminal commands
language servers
workspace extensions like SSD
```

## Where SSD Runs

SQL Service Designer is a VS Code extension. It runs in the VS Code extension host.

That means:

```text
Local VS Code without container:
  SSD runs on your laptop.

Local VS Code attached to dev container:
  SSD runs inside the dev container.

Codespaces:
  SSD runs inside the Codespace/dev container, not in your browser.
```

The VS Code UI may be local desktop VS Code or browser VS Code. The UI is where you interact, but SSD commands execute where the extension host is running.

## Where SQL Server Can Run

SQL Server does not have to be installed locally. It can run in several places:

```text
Local Windows SQL Server
SQL Server in a local Docker container
SQL Server in another dev container/service
SQL Server inside Codespaces as a service container
SQL Server on an internal VM
SQL Server on a shared dev server
```

SSD only needs a reachable connection string.

Be careful with `localhost`:

```text
If SSD runs on Windows:
  localhost = Windows machine

If SSD runs inside a dev container:
  localhost = that container

If SQL Server is another container:
  use the service/container name, such as sqlserver

If SQL Server is on the host machine from inside Docker:
  you may need host.docker.internal
```

## Codespaces Mental Model

Think of Codespaces as a remote Linux development machine/environment created for your repo.

A common setup looks like:

```text
Browser or desktop VS Code
  VS Code UI

Codespace primary dev container
  repo workspace
  VS Code server / extension host
  SSD extension
  @wms assistant
  Node/.NET/tools

SQL Server service container
  SQL Server process
  working database
```

In this model, SSD connects to SQL Server over the Codespace/container network.

## Local Dev Container Mental Model

A local dev container is similar, but the container runs on your laptop through Docker.

```text
Laptop
  VS Code UI
  Docker Desktop

Dev container
  repo workspace
  VS Code server / extension host
  SSD extension
  tools

SQL Server
  local Windows install, another container, internal VM, or shared dev server
```

This is useful when databases are only reachable from the developer's local network, VPN, or internal VM environment.

## No Container Mental Model

SSD can also run without a dev container if the extension supports the local environment and all dependencies are installed.

```text
Laptop
  VS Code UI
  VS Code extension host
  SSD extension
  repo workspace
  SQL Server local or reachable on network
```

This is simpler conceptually, but each developer's machine can drift.

## What The Database Folder Is

The `Database/` folder is not a running database. It is the version-controlled SSD changelog.

Normally it is created by:

```text
SQL Service Designer: Import Changelog from Database
```

That command connects to an existing source database, reads the schema, and writes files like:

```text
Database/{databaseName}/Structure/...
```

Those files are committed to Git.

Later, developers run:

```text
SQL Service Designer: Apply Changelog to Database
```

That command reads the `Database/` folder and builds/updates a real working SQL Server database.

## How To Test Before Committing

For schema changes:

```text
1. Make or generate changelog changes.
2. Run SQL Service Designer: Apply Changelog to Database.
3. Verify tables, views, and stored procedures in the MSSQL extension.
4. Commit the Database/ changes only after they apply successfully.
```

For API YAML changes:

```text
1. Create or update .mdl.yaml, .cmd.yaml, .qry.yaml, or .ctl.yaml files.
2. Run SQL Service Designer: Run API Service.
3. Test generated endpoints in Swagger/Postman.
4. Commit after validation passes.
```

## Quick Comparison

```text
Codespaces
  Best for standardized demos and onboarding.
  Minimal local setup.
  Harder if databases are only reachable from internal/local networks.

Local dev container
  Best for internal teams that need local/VPN/VM database access.
  More setup than Codespaces, but more enterprise-network friendly.
  Keeps tooling standardized inside the container.

Local without container
  Best for simple local workflows.
  Most dependent on each developer's machine setup.
  Easier to drift.
```

## One Sentence To Remember

```text
SSD is a VS Code extension that runs wherever the VS Code extension host runs; SQL Server can live anywhere, as long as SSD can connect to it.
```
