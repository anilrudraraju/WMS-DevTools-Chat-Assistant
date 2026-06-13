import * as vscode from 'vscode';
import { type McpToolDefinition, startMcpSession } from './mcpClient.mjs';

const MAX_TOOL_ROUNDS = 6;

// ---------------------------------------------------------------------------
// Conversation state machine
// ---------------------------------------------------------------------------
// All mutable cross-turn state lives here — nowhere else in this file.
// Each turn reads the current phase, acts on it, and transitions explicitly.

interface PendingApiWriteRequest {
  sqlObjectType: string;
  schema: string;
  name: string;
  apiName?: string;
  route?: string;
  method?: string;
}

type ConversationState =
  | { phase: 'idle' }
  | { phase: 'awaitingFileWriteConfirmation'; request: PendingApiWriteRequest }
  | { phase: 'awaitingServiceStartConfirmation'; apiName: string }
  | { phase: 'serviceStarting' };

let conversationState: ConversationState = { phase: 'idle' };

function transitionTo(next: ConversationState, log: (m: string) => void) {
  log(`state: ${conversationState.phase} → ${next.phase}`);
  conversationState = next;
}

// ---------------------------------------------------------------------------
// Intent detection
// ---------------------------------------------------------------------------

function isConfirmation(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  return [
    'yes', 'y', 'yes please', 'go ahead', 'do it',
    'start it', 'run it', 'start', 'run', 'ok', 'okay',
    'sure', 'yep', 'yup', 'absolutely', 'please do'
  ].some((phrase) => lower === phrase || lower.startsWith(phrase + ' '));
}

function isNegation(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  return /^(no|nope|nah|cancel|skip|not now|don't|dont)\b/.test(lower);
}

/** Matches explicit requests to start/run the API service or open Swagger. */
function isDirectServiceStartRequest(prompt: string): boolean {
  return /\b(start|run|launch|open|show)\b.{0,40}\b(api service|service|swagger|swaggerui)\b/i.test(prompt)
    || /\b(swagger|api service)\b.{0,20}\b(start|run|launch|open|show)\b/i.test(prompt);
}

function isLikelyCreateApiRequest(prompt: string): boolean {
  return /\bcreate\b.{0,30}\b(api|endpoint|controller|swagger)\b/i.test(prompt);
}

function isLikelyPlanApiRequest(prompt: string): boolean {
  return /\bplan\b.{0,30}\b(api|endpoint|controller|swagger)\b/i.test(prompt);
}

// ---------------------------------------------------------------------------
// Main agent loop
// ---------------------------------------------------------------------------

export async function runWmsAgentLoop(input: {
  model: vscode.LanguageModelChat;
  prompt: string;
  systemPrompt: string;
  stream: vscode.ChatResponseStream;
  token: vscode.CancellationToken;
  log: (message: string) => void;
}): Promise<string> {

  // ── Phase: awaitingServiceStartConfirmation ────────────────────────────────
  if (conversationState.phase === 'awaitingServiceStartConfirmation') {
    const { apiName } = conversationState;

    if (isConfirmation(input.prompt)) {
      transitionTo({ phase: 'serviceStarting' }, input.log);
      return runApiService(input);
    }

    if (isNegation(input.prompt)) {
      transitionTo({ phase: 'idle' }, input.log);
      input.stream.markdown(
        'No problem — the files are written whenever you\'re ready.\n\n' +
        'You can start the service manually: `Ctrl+Shift+P` → **Run API Service**.'
      );
      return '';
    }

    // User said something else — re-prompt rather than falling through to Copilot.
    input.stream.markdown(
      `The API files for **${apiName}** are written and ready.\n\n` +
      'Would you like me to start the API service and open Swagger? Reply **yes** or **no**.'
    );
    return '';
  }

  // ── Phase: awaitingFileWriteConfirmation ───────────────────────────────────
  if (conversationState.phase === 'awaitingFileWriteConfirmation') {
    const { request } = conversationState;

    if (isConfirmation(input.prompt)) {
      transitionTo({ phase: 'idle' }, input.log);
      return writeApiFiles(input, request);
    }

    if (isNegation(input.prompt)) {
      transitionTo({ phase: 'idle' }, input.log);
      input.stream.markdown('Okay — no files written. Let me know when you\'re ready.');
      return '';
    }

    input.stream.markdown(
      `The preview for **${request.schema}.${request.name}** is ready.\n\n` +
      'Does this look good? Reply **yes** or **no**.'
    );
    return '';
  }

  // ── Direct service-start request (phase: idle) ────────────────────────────
  if (isDirectServiceStartRequest(input.prompt)) {
    transitionTo({ phase: 'serviceStarting' }, input.log);
    return runApiService(input);
  }

  // ── Normal Copilot + MCP tool loop ────────────────────────────────────────
  return runToolLoop(input);
}

// ---------------------------------------------------------------------------
// Write API files
// ---------------------------------------------------------------------------

async function writeApiFiles(
  input: Parameters<typeof runWmsAgentLoop>[0],
  request: PendingApiWriteRequest
): Promise<string> {
  const session = startMcpSession();
  try {
    emitActivity(input, `Writing the files you confirmed for ${request.schema}.${request.name}.`);
    const result = await safeCallTool(() =>
      session.callTool('create_api_from_sql_object', { ...request, confirmed: true })
    );

    const failed = isToolFailure(result);
    emitActivity(input, buildToolStatusMessage('create_api_from_sql_object', request.name, asRecord(request), result, failed));
    emitToolResultPreview(input, 'create_api_from_sql_object', result);

    if (failed) {
      transitionTo({ phase: 'idle' }, input.log);
      input.stream.markdown('I could not write the files.');
      return 'I could not write the files.';
    }

    const text = `Done — API files written for **${request.schema}.${request.name}**.`;
    input.stream.markdown(text);

    transitionTo({ phase: 'awaitingServiceStartConfirmation', apiName: request.apiName ?? request.name }, input.log);
    input.stream.markdown(
      '\n\n---\n**Files written successfully.**\n\n' +
      'Would you like me to start the API service and open Swagger? Reply **yes** or **no**.'
    );
    return text;
  } finally {
    session.dispose();
  }
}

// ---------------------------------------------------------------------------
// Run API service + poll for Swagger
// ---------------------------------------------------------------------------

async function runApiService(input: Parameters<typeof runWmsAgentLoop>[0]): Promise<string> {
  emitActivity(input, 'Starting the API service...');
  try {
    await vscode.commands.executeCommand('sqlservicedesigner.runService');
    input.stream.markdown(
      '\n⏳ **API service is starting.**\n\n' +
      'SQL Service Designer is validating your YAML files, generating C# code, ' +
      'building and running the service.\n\n' +
      'Waiting for Swagger to become available…'
    );

    emitActivity(input, 'Waiting for Swagger UI to be ready...');
    const CANDIDATE_PORTS = [5000, 5001, 8080];
    const swaggerPort = await detectSwaggerPort(CANDIDATE_PORTS, 30_000);

    transitionTo({ phase: 'idle' }, input.log);

    if (swaggerPort !== undefined) {
      const swaggerUrl = `http://localhost:${swaggerPort}/swagger/index.html`;
      input.stream.markdown(
        `\n✅ **API service is running on port ${swaggerPort}.**\n\n` +
        `Opening Swagger UI at [${swaggerUrl}](${swaggerUrl})…`
      );
      await vscode.commands.executeCommand('simpleBrowser.show', vscode.Uri.parse(swaggerUrl));
      return '';
    }

    input.stream.markdown(
      '\n⚠️ **Service started but Swagger did not respond within 30 seconds.**\n\n' +
      'The build may still be running. Once it finishes, open Swagger manually:\n\n' +
      '`Ctrl+Shift+P` → **Simple Browser: Show** → `http://localhost:5000/swagger/index.html`\n\n' +
      'Or check the **SQL Service Designer** Output channel for the actual port.'
    );
    return '';
  } catch (error) {
    transitionTo({ phase: 'idle' }, input.log);
    input.stream.markdown(
      '\n❌ **Could not start the API service.**\n\n' +
      `Error: ${error instanceof Error ? error.message : String(error)}\n\n` +
      'You can start it manually: `Ctrl+Shift+P` → **Run API Service**.'
    );
    return '';
  }
}

// ---------------------------------------------------------------------------
// Copilot + MCP tool loop
// ---------------------------------------------------------------------------

async function runToolLoop(input: Parameters<typeof runWmsAgentLoop>[0]): Promise<string> {
  const session = startMcpSession();
  try {
    emitActivity(input, 'I\'m connecting to the MCP server.');
    await session.initialize();
    emitActivity(input, 'I\'ve got the server, and I\'m loading the available tools.');
    const mcpTools = await session.listTools();
    const lmTools = toLanguageModelTools(mcpTools);
    const failedToolSignatures = new Map<string, unknown>();
    const disabledToolNames = new Set<string>();

    const messages: vscode.LanguageModelChatMessage[] = [
      vscode.LanguageModelChatMessage.User([
        input.systemPrompt,
        '',
        '[TOOL USE RULES]',
        '- You have access to MCP tools. Use them when current database or workspace facts are needed.',
        '- When the user asks to plan an API for a specific named table, view, or stored procedure, call plan_api_from_sql_object directly with the sqlObjectType and name. Do NOT call list_tables_and_views or list_stored_procedures first.',
        '- plan_api_from_sql_object is preview-only. Show the plan and stop. Do not offer to write YAML files from the plan path.',
        '- When the user asks to create an API, call create_api_from_sql_object directly. If it returns a preview, show the preview and ask the user if it looks good before writing.',
        '- After the user confirms the create preview, call create_api_from_sql_object again with confirmed: true and the same sqlObjectType, schema, and name. This writes all four files at once.',
        '- write_yaml_file is for writing a single file only. Use create_api_from_sql_object for full API generation.',
        '- Never call create_api_from_sql_object with confirmed: true or write_yaml_file unless the user has explicitly said yes in this conversation turn.',
        '- Only use list_tables_and_views or list_stored_procedures for DISCOVERY when the user has not named a specific object (e.g. "what views exist?").',
        '- If a tool returns NO_CONNECTION or a bridge/connection error, do NOT give up. For planning a named object, call plan_api_from_sql_object, which falls back to the workspace YAML definition.',
        '- Use read_workspace_files to check existing YAML files before planning new API files.',
        '- Do not claim that files were written unless a write tool result says so.',
        '',
        '[RESPONSE STYLE]',
        '- Keep answers concise and practical.',
        '- When answering documentation questions, prefer the exact SSD terms from the documentation.',
        '- If the docs or tool results do not contain enough information, say that plainly.',
        '- When an MCP tool result is present, base the answer on it.',
        '',
        `User: ${input.prompt}`
      ].join('\n'))
    ];

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const activeTools = lmTools.filter((tool) => !disabledToolNames.has(tool.name));
      input.log(`agent loop round ${round + 1}: sending request with ${activeTools.length} tools`);
      emitActivity(input, `I am checking the request with Copilot, round ${round + 1}.`);
      const response = await input.model.sendRequest(messages, {
        tools: activeTools,
        toolMode: vscode.LanguageModelChatToolMode.Auto
      }, input.token);

      const responseParts: Array<vscode.LanguageModelTextPart | vscode.LanguageModelToolCallPart> = [];
      const toolCalls: vscode.LanguageModelToolCallPart[] = [];
      let text = '';

      for await (const chunk of response.stream) {
        if (chunk instanceof vscode.LanguageModelTextPart) {
          responseParts.push(chunk);
          text += chunk.value;
        } else if (chunk instanceof vscode.LanguageModelToolCallPart) {
          responseParts.push(chunk);
          toolCalls.push(chunk);
        }
      }

      if (toolCalls.length === 0) {
        input.stream.markdown(text);
        return text;
      }

      input.log(`agent loop round ${round + 1}: ${toolCalls.length} tool call(s) requested`);
      messages.push(vscode.LanguageModelChatMessage.Assistant(responseParts));

      const toolResults: Array<{ name: string; input: Record<string, unknown>; result: unknown }> = [];
      const toolResultParts: vscode.LanguageModelToolResultPart[] = [];

      for (const toolCall of toolCalls) {
        const toolInput = asRecord(toolCall.input);
        const toolSignature = `${toolCall.name}:${stableStringify(toolInput)}`;
        const objectName = toolInput.name;
        const repeatedFailureResult = failedToolSignatures.get(toolSignature);

        if (
          toolCall.name === 'create_api_from_sql_object'
          && toolInput.confirmed === true
          && conversationState.phase !== 'awaitingFileWriteConfirmation'
        ) {
          toolInput.confirmed = false;
        }

        const preMessage =
          toolCall.name === 'plan_api_from_sql_object'
            ? `Let me put together an API plan for ${objectName ?? 'that SQL object'}.`
            : toolCall.name === 'list_tables_and_views'
              ? 'Let me look up the tables and views - I\'ll ask the bridge for the live schema.'
              : toolCall.name === 'list_stored_procedures'
                ? 'Let me pull the stored procedures from the live database.'
                : toolCall.name === 'read_workspace_files'
                  ? 'First, let me check what\'s already in your workspace.'
                  : toolCall.name === 'write_workspace_files'
                    ? 'Now I\'ll write those files into your workspace.'
                    : toolCall.name === 'create_api_from_sql_object'
                      ? `Preparing an API preview for ${objectName ?? 'that SQL object'}...`
                      : toolCall.name === 'write_yaml_file'
                        ? `Writing ${(toolInput as any)?.path ?? 'file'} to the workspace...`
                        : `Let me call ${toolCall.name} to gather what I need.`;

        let result: unknown;
        if (repeatedFailureResult) {
          result = repeatedFailureResult;
          emitActivity(input, `I already tried ${toolCall.name} with the same input, so I'm not repeating that failure.`);
        } else {
          emitActivity(input, preMessage);
          input.log(`calling MCP tool: ${toolCall.name}`);
          result = await safeCallTool(() => session.callTool(toolCall.name, toolInput));

          if (isToolFailure(result)) {
            failedToolSignatures.set(toolSignature, result);
            disabledToolNames.add(toolCall.name);
          }

          emitActivity(input, buildToolStatusMessage(toolCall.name, objectName, toolInput, result, isToolFailure(result)));

          const shouldDeferPlanPreview =
            toolCall.name === 'plan_api_from_sql_object'
            && !isToolFailure(result)
            && Boolean((result as any)?.plan);
          if (!shouldDeferPlanPreview) {
            const planSteps = (result as any)?.plan?.steps;
            if (Array.isArray(planSteps) && planSteps.length > 0) {
              input.stream.markdown('\nHere\'s what I worked through:\n');
              for (const step of planSteps) {
                input.stream.markdown(`\n- ${step}`);
              }
              input.stream.markdown('\n');
            }

            emitToolResultPreview(input, toolCall.name, result);
          }
        }

        toolResultParts.push(new vscode.LanguageModelToolResultPart(toolCall.callId, [
          new vscode.LanguageModelTextPart(JSON.stringify(result, null, 2))
        ]));
        toolResults.push({ name: toolCall.name, input: toolInput, result });
      }

      messages.push(vscode.LanguageModelChatMessage.User(toolResultParts));

      if (toolResults.some((entry) => isLikelyIncompleteToolResult(entry.result))) {
        emitActivity(input, 'I still need a little more context, so I am taking another pass.');
        continue;
      }

      // Successful create → transition to awaitingServiceStartConfirmation.
      const successfulCreate = toolResults.find((entry) =>
        entry.name === 'create_api_from_sql_object'
        && !isToolFailure(entry.result)
        && Boolean((entry.result as any)?.ok)
      );
      if (successfulCreate) {
        const result = successfulCreate.result as Record<string, unknown>;
        const plan = result.plan && typeof result.plan === 'object' ? result.plan as Record<string, unknown> : {};
        const schema = String((successfulCreate.input as any)?.schema ?? 'dbo');
        const name = String((successfulCreate.input as any)?.name ?? '');
        const requestName = typeof plan.apiName === 'string' ? plan.apiName : name;
        transitionTo({ phase: 'awaitingServiceStartConfirmation', apiName: requestName }, input.log);
        input.stream.markdown(
          'The API files were created successfully.\n\n' +
          'Would you like me to start the API service and open Swagger? Reply **yes** or **no**.'
        );
        return `Done - API files written for **${schema}.${name}**.`;
      }

      // Successful create preview → ask for confirmation before writing.
      const successfulCreatePreview = toolResults.find((entry) =>
        entry.name === 'create_api_from_sql_object'
        && !isToolFailure(entry.result)
        && Boolean((entry.result as any)?.preview)
      );
      if (successfulCreatePreview) {
        const plan = (successfulCreatePreview.result as any).plan as Record<string, unknown> | undefined;
        const schema = String((successfulCreatePreview.input as any)?.schema ?? 'dbo');
        const name = String((successfulCreatePreview.input as any)?.name ?? '');
        const request: PendingApiWriteRequest = {
          sqlObjectType: String((successfulCreatePreview.input as any)?.sqlObjectType ?? ''),
          schema,
          name,
          apiName: typeof plan?.apiName === 'string' ? plan.apiName : undefined,
          route: typeof plan?.route === 'string' ? plan.route : undefined,
          method: typeof plan?.method === 'string' ? plan.method : undefined
        };
        transitionTo({ phase: 'awaitingFileWriteConfirmation', request }, input.log);
        const previewText = renderCreateApiPreviewResponse(successfulCreatePreview.result);
        input.stream.markdown(previewText);
        return previewText;
      }

      // Successful plan → show preview only and stop.
      const successfulPlan = toolResults.find((entry) =>
        entry.name === 'plan_api_from_sql_object'
        && !isToolFailure(entry.result)
        && Boolean((entry.result as any)?.plan)
      );
      if (successfulPlan) {
        if (isLikelyCreateApiRequest(input.prompt)) {
          const plan = (successfulPlan.result as any).plan as Record<string, unknown>;
          const schema = String((successfulPlan.input as any)?.schema ?? 'dbo');
          const name = String((successfulPlan.input as any)?.name ?? '');
          const request: PendingApiWriteRequest = {
            sqlObjectType: String((successfulPlan.input as any)?.sqlObjectType ?? ''),
            schema,
            name,
            apiName: typeof plan.apiName === 'string' ? plan.apiName : undefined,
            route: typeof plan.route === 'string' ? plan.route : undefined,
            method: typeof plan.method === 'string' ? plan.method : undefined
          };
          transitionTo({ phase: 'awaitingFileWriteConfirmation', request }, input.log);
          const previewText = renderCreateApiPreviewResponse(successfulPlan.result);
          input.stream.markdown(previewText);
          return previewText;
        }

        const planText = renderApiPlanResponse(successfulPlan.result);
        input.stream.markdown(planText);
        return planText;
      }

      emitActivity(input, 'I have enough to put together the result now.');
      const finalResponse = await input.model.sendRequest([
        ...messages,
        vscode.LanguageModelChatMessage.User([
          'Use the tool results above to answer the user now.',
          'Do not call any more tools.',
          'Keep the response concise and practical.',
          'For API plan results: show each file path as a heading and render its preview YAML in a fenced code block (```yaml ... ```). Show all files in the plan.',
          `User: ${input.prompt}`
        ].join('\n'))
      ], undefined, input.token);

      let finalText = '';
      for await (const chunk of finalResponse.stream) {
        if (chunk instanceof vscode.LanguageModelTextPart) {
          finalText += chunk.value;
          input.stream.markdown(chunk.value);
        }
      }
      return finalText;
    }

    const message = 'I reached the tool-call limit before producing a final answer. Please try a narrower request.';
    input.stream.markdown(message);
    return message;
  } finally {
    session.dispose();
  }
}

// ---------------------------------------------------------------------------
// Swagger readiness polling
// ---------------------------------------------------------------------------

async function waitForSwagger(port: number, timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  const url = `http://localhost:${port}/swagger/index.html`;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (resp.ok) return true;
    } catch {
      // not ready yet — keep polling
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 1500));
  }
  return false;
}

/**
 * Races all candidate ports simultaneously.
 * Returns the first port whose /swagger/index.html responds 200,
 * or undefined if none respond within perPortMs.
 */
async function detectSwaggerPort(
  candidates: number[],
  perPortMs = 30_000
): Promise<number | undefined> {
  const races = candidates.map(async (port) => {
    const ready = await waitForSwagger(port, perPortMs);
    return ready ? port : undefined;
  });
  return new Promise<number | undefined>((resolve) => {
    let settled = 0;
    for (const race of races) {
      race.then((port) => {
        if (port !== undefined) {
          resolve(port);
        } else {
          settled += 1;
          if (settled === candidates.length) {
            resolve(undefined);
          }
        }
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Stream helpers
// ---------------------------------------------------------------------------

function emitActivity(input: {
  stream: vscode.ChatResponseStream;
  log: (message: string) => void;
}, message: string) {
  input.stream.progress(message);
  input.stream.markdown(`\n_${message}_\n`);
  input.log(`activity: ${message}`);
}

function emitToolResultPreview(input: {
  stream: vscode.ChatResponseStream;
  log: (message: string) => void;
}, toolName: string, result: unknown) {
  const preview = formatToolResultPreview(toolName, result);
  if (!preview) return;
  input.stream.markdown(`\n${preview}`);
  input.log(`tool preview emitted for ${toolName}`);
}

function formatToolResultPreview(toolName: string, result: unknown) {
  const record = result && typeof result === 'object' ? result as Record<string, unknown> : undefined;
  const plan = record && typeof record.plan === 'object' ? record.plan as Record<string, unknown> : undefined;
  const files = Array.isArray(record?.files) ? record!.files as unknown[] : [];
  const filesToCreate = Array.isArray(plan?.filesToCreate) ? plan!.filesToCreate as unknown[] : [];
  const filesToUpdate = Array.isArray(plan?.filesToUpdate) ? plan!.filesToUpdate as unknown[] : [];
  const tables = Array.isArray(record?.tables) ? record!.tables as unknown[] : [];
  const procedures = Array.isArray(record?.procedures) ? record!.procedures as unknown[] : [];
  const storedProcedures = Array.isArray(record?.storedProcedures) ? record!.storedProcedures as unknown[] : [];
  const tableNames = Array.isArray(record?.tableNames) ? record!.tableNames as unknown[] : [];
  const viewNames = Array.isArray(record?.views) ? record!.views as unknown[] : [];
  const typeMapping = Array.isArray(plan?.typeMapping) ? plan!.typeMapping as unknown[] : [];
  const steps = Array.isArray(plan?.steps) ? plan!.steps as unknown[] : [];
  const warnings = Array.isArray(record?.warnings) ? record!.warnings as unknown[] : [];
  const questions = Array.isArray(record?.questions) ? record!.questions as unknown[] : [];
  const parts: string[] = [];

  if (record?.error) {
    parts.push(`**${escapeMarkdown(toolName)} failed**`);
    parts.push(`- ${String(record.error)}`);
    if (typeof record.message === 'string') parts.push(`- ${record.message}`);
    return parts.join('\n');
  }

  if (steps.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} progress**`);
    parts.push(...steps.map((step, index) => `${index + 1}. ${String(step)}`));
  }

  if (tables.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} result**`);
    parts.push(`- Found ${tables.length} table/view definition(s).`);
    parts.push(...tables.slice(0, 5).map((t) => formatNamedSummary(t, ['schema', 'name', 'type', 'columns'])));
  }

  if (procedures.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} result**`);
    parts.push(`- Found ${procedures.length} stored procedure(s).`);
    parts.push(...procedures.slice(0, 5).map((p) => formatNamedSummary(p, ['schema', 'name', 'parameters'])));
  }

  if (files.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} result**`);
    parts.push(`- Found ${files.length} workspace file summary item(s).`);
    parts.push(...files.slice(0, 5).map((f) => formatNamedSummary(f, ['path', 'kind', 'name', 'route', 'model', 'target', 'storedProcedure'])));
  }

  if (storedProcedures.length > 0 || tableNames.length > 0 || viewNames.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} result**`);
    if (storedProcedures.length > 0) parts.push(`- Stored procedures: ${storedProcedures.length}`);
    if (tableNames.length > 0) parts.push(`- Tables: ${tableNames.length}`);
    if (viewNames.length > 0) parts.push(`- Views: ${viewNames.length}`);
  }

  if (typeof record?.skill === 'string') {
    parts.push(`**${escapeMarkdown(toolName)} result**`);
    parts.push(`- Selected skill: ${record.skill}`);
  }

  if (typeof record?.changelogCount === 'number') {
    parts.push(`**${escapeMarkdown(toolName)} result**`);
    parts.push(`- Changelog files: ${record.changelogCount}`);
    if (storedProcedures.length > 0) parts.push(`- Stored procedures: ${storedProcedures.length}`);
    if (tableNames.length > 0) parts.push(`- Tables: ${tableNames.length}`);
    if (viewNames.length > 0) parts.push(`- Views: ${viewNames.length}`);
  }

  if (typeof record?.plan === 'object' && plan) {
    parts.push(`**${escapeMarkdown(toolName)} plan summary**`);
    if (typeof plan.apiName === 'string') parts.push(`- API: ${plan.apiName}`);
    if (typeof plan.route === 'string') parts.push(`- Route: ${plan.route}`);
    if (typeof plan.method === 'string') parts.push(`- Method: ${plan.method}`);
    if (typeof plan.sqlObject === 'string') parts.push(`- SQL object: ${plan.sqlObject}`);
    if (typeof plan.source === 'string') parts.push(`- Source: ${plan.source}`);
  }

  const filePreviews = filesToCreate.length > 0 ? filesToCreate : files;
  if (filePreviews.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} file previews**`);
    parts.push(...filePreviews.map((file) => formatFilePreview(file)));
  }

  if (filesToUpdate.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} file updates**`);
    parts.push(...filesToUpdate.map((file) => formatFileUpdate(file)));
  }

  if (typeMapping.length > 0) {
    parts.push(`**${escapeMarkdown(toolName)} type mapping**`);
    parts.push(...typeMapping.slice(0, 8).map((entry) => formatNamedSummary(entry, ['sqlField', 'sqlParam', 'sqlType', 'ssdType', 'nullable', 'source'])));
  }

  if (warnings.length > 0) {
    parts.push('**Warnings**');
    parts.push(...warnings.map((w) => `- ${String(w)}`));
  }

  if (questions.length > 0) {
    parts.push('**Questions**');
    parts.push(...questions.map((q) => `- ${String(q)}`));
  }

  return parts.join('\n');
}

function renderApiPlanResponse(result: unknown) {
  const record = result && typeof result === 'object' ? result as Record<string, unknown> : {};
  const plan = record.plan && typeof record.plan === 'object' ? record.plan as Record<string, unknown> : {};
  const steps = Array.isArray(plan.steps) ? plan.steps : [];
  const filesToCreate = Array.isArray(plan.filesToCreate) ? plan.filesToCreate : [];
  const filesToUpdate = Array.isArray(plan.filesToUpdate) ? plan.filesToUpdate : [];
  const warnings = Array.isArray(record.warnings) ? record.warnings : [];
  const questions = Array.isArray(record.questions) ? record.questions : [];
  const parts: string[] = [];

  parts.push('Here is the API plan.');

  const summary = [
    typeof plan.apiName === 'string' ? `- API: ${plan.apiName}` : undefined,
    typeof plan.route === 'string' ? `- Route: ${plan.route}` : undefined,
    typeof plan.method === 'string' ? `- Method: ${plan.method}` : undefined,
    typeof plan.sqlObject === 'string' ? `- SQL object: ${plan.sqlObject}` : undefined,
    typeof plan.source === 'string' ? `- Source: ${plan.source}` : undefined
  ].filter((line): line is string => Boolean(line));
  if (summary.length > 0) {
    parts.push('', '**Plan Summary**', ...summary);
  }

  if (steps.length > 0) {
    parts.push('', '**Planned Work**', ...steps.map((step) => `- ${String(step)}`));
  }

  if (filesToCreate.length > 0) {
    parts.push('', '**Files To Create**', ...filesToCreate.map((file) => formatPlannedFile(file)));
  }

  if (filesToUpdate.length > 0) {
    parts.push('', '**Files To Update**', ...filesToUpdate.map((file) => formatPlannedFile(file)));
  }

  if (warnings.length > 0) {
    parts.push('', '**Warnings**', ...warnings.map((warning) => `- ${String(warning)}`));
  }

  if (questions.length > 0) {
    parts.push('', '**Questions**', ...questions.map((question) => `- ${String(question)}`));
  }

  return parts.join('\n');
}

function renderCreateApiPreviewResponse(result: unknown) {
  const record = result && typeof result === 'object' ? result as Record<string, unknown> : {};
  const plan = record.plan && typeof record.plan === 'object' ? record.plan as Record<string, unknown> : {};
  const warnings = Array.isArray(record.warnings) ? record.warnings : [];
  const questions = Array.isArray(record.questions) ? record.questions : [];
  const parts: string[] = [];

  parts.push('Here is the API preview.');

  const summary = [
    typeof plan.apiName === 'string' ? `- API: ${plan.apiName}` : undefined,
    typeof plan.route === 'string' ? `- Route: ${plan.route}` : undefined,
    typeof plan.method === 'string' ? `- Method: ${plan.method}` : undefined,
    typeof plan.sqlObject === 'string' ? `- SQL object: ${plan.sqlObject}` : undefined,
    typeof plan.source === 'string' ? `- Source: ${plan.source}` : undefined
  ].filter((line): line is string => Boolean(line));
  if (summary.length > 0) {
    parts.push('', '**Preview Summary**', ...summary);
  }

  const filesToCreate = Array.isArray(plan.filesToCreate) ? plan.filesToCreate : [];
  const filesToUpdate = Array.isArray(plan.filesToUpdate) ? plan.filesToUpdate : [];
  if (filesToCreate.length > 0) {
    parts.push('', '**Files To Create**', ...filesToCreate.map((file) => formatPlannedFile(file)));
  }
  if (filesToUpdate.length > 0) {
    parts.push('', '**Files To Update**', ...filesToUpdate.map((file) => formatPlannedFile(file)));
  }

  if (warnings.length > 0) {
    parts.push('', '**Warnings**', ...warnings.map((warning) => `- ${String(warning)}`));
  }

  if (questions.length > 0) {
    parts.push('', '**Questions**', ...questions.map((question) => `- ${String(question)}`));
  }

  parts.push('', 'Does this look good?');
  return parts.join('\n');
}

function formatPlannedFile(file: unknown) {
  const record = file && typeof file === 'object' ? file as Record<string, unknown> : {};
  const path = typeof record.path === 'string' ? record.path : 'file';
  const preview = typeof record.preview === 'string' ? record.preview : '';
  const change = typeof record.change === 'string' ? record.change : '';
  const body = preview
    ? `\`\`\`${codeFenceLanguage(path)}\n${preview}\n\`\`\``
    : change
      ? `- ${change}`
      : '- No file preview was returned for this update.';
  return `### ${escapeMarkdown(path)}\n${body}`;
}

function formatFilePreview(file: unknown) {
  const record = file && typeof file === 'object' ? file as Record<string, unknown> : {};
  const path = typeof record.path === 'string' ? record.path : 'file';
  const preview = typeof record.preview === 'string' ? record.preview : '';
  return `### ${escapeMarkdown(path)}\n\`\`\`${codeFenceLanguage(path)}\n${preview}\n\`\`\``;
}

function formatFileUpdate(file: unknown) {
  const record = file && typeof file === 'object' ? file as Record<string, unknown> : {};
  const path = typeof record.path === 'string' ? record.path : 'file';
  const change = typeof record.change === 'string' ? record.change : '';
  return `### ${escapeMarkdown(path)}\n${change ? `- ${change}` : '- Update required.'}`;
}

function formatNamedSummary(item: unknown, fields: string[]) {
  const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
  const values = fields
    .map((field) => {
      const value = record[field];
      if (value === undefined || value === null) return undefined;
      if (Array.isArray(value)) return `${field}: ${value.length}`;
      return `${field}: ${String(value)}`;
    })
    .filter(Boolean);
  return `- ${values.length > 0 ? values.join(', ') : JSON.stringify(item)}`;
}

function escapeMarkdown(value: string) {
  return value.replace(/[*_`]/g, '\\$&');
}

function codeFenceLanguage(filePath: string) {
  if (filePath.endsWith('.http')) return 'http';
  if (filePath.endsWith('.yaml') || filePath.endsWith('.yml')) return 'yaml';
  return 'text';
}

// ---------------------------------------------------------------------------
// LM / MCP helpers
// ---------------------------------------------------------------------------

function toLanguageModelTools(tools: McpToolDefinition[]): vscode.LanguageModelChatTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.confirmationRequired
      ? `${tool.description} Requires explicit user confirmation before execution.`
      : tool.description,
    inputSchema: tool.inputSchema
  }));
}

function asRecord(value: object): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function buildToolStatusMessage(
  toolName: string,
  objectName: unknown,
  toolInput: Record<string, unknown>,
  result: unknown,
  failed: boolean
) {
  const record = result && typeof result === 'object' ? result as Record<string, unknown> : {};
  if (failed) {
    const detail = typeof record.message === 'string' ? ` ${record.message}` : '';
    return `That call didn't complete.${detail || ' I\'ll keep going with the context I have.'}`;
  }
  if (toolName === 'create_api_from_sql_object' && record.preview) {
    return `Good - I\'ve got a preview ready for ${objectName ?? 'that SQL object'}.`;
  }
  return toolName === 'plan_api_from_sql_object'
    ? `Good - I've got a plan ready for ${objectName ?? 'that SQL object'}.`
    : toolName === 'list_tables_and_views'
      ? `Got it - I found ${(record.tables as unknown[] | undefined)?.length ?? 0} table(s) and view(s).`
      : toolName === 'list_stored_procedures'
        ? `Got it - I found ${(record.procedures as unknown[] | undefined)?.length ?? 0} stored procedure(s).`
        : toolName === 'read_workspace_files'
          ? `Okay, I've read ${(record.files as unknown[] | undefined)?.length ?? 0} existing file(s) in the workspace.`
          : toolName === 'write_workspace_files'
            ? 'Done - the files are written.'
            : toolName === 'create_api_from_sql_object'
              ? `Done — API files written for ${objectName ?? 'that SQL object'}.`
              : toolName === 'write_yaml_file'
                ? `Done — ${(toolInput as any)?.path ?? 'file'} written.`
                : `Okay, ${toolName} came back with what I needed.`;
}

function isToolFailure(result: unknown) {
  return Boolean(result && typeof result === 'object' && 'error' in result);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((e) => stableStringify(e)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function isLikelyIncompleteToolResult(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const record = result as Record<string, unknown>;
  if (typeof record.error === 'string') return true;
  if (record.complete === false) return true;
  if (record.ok === false) return true;
  if (Array.isArray(record.missing) && record.missing.length > 0) return true;
  if (Array.isArray(record.questions) && record.questions.length > 0) return true;
  if (Array.isArray(record.needsMoreInfo) && record.needsMoreInfo.length > 0) return true;
  return false;
}

async function safeCallTool(call: () => Promise<unknown>) {
  try {
    return await call();
  } catch (error) {
    return {
      error: 'TOOL_CALL_FAILED',
      message: error instanceof Error ? error.message : String(error)
    };
  }
}
