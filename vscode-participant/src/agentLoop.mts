import * as vscode from 'vscode';
import { type McpToolDefinition, startMcpSession } from './mcpClient.mjs';

const MAX_TOOL_ROUNDS = 6;

export async function runWmsAgentLoop(input: {
  model: vscode.LanguageModelChat;
  prompt: string;
  systemPrompt: string;
  stream: vscode.ChatResponseStream;
  token: vscode.CancellationToken;
  log: (message: string) => void;
}): Promise<string> {
  const session = startMcpSession();
  try {
    input.stream.progress('Connecting to MCP server...');
    await session.initialize();
    input.stream.progress('Loading available MCP tools...');
    const mcpTools = await session.listTools();
    const lmTools = toLanguageModelTools(mcpTools);

    const messages: vscode.LanguageModelChatMessage[] = [
      vscode.LanguageModelChatMessage.User([
        input.systemPrompt,
        '',
        '[TOOL USE RULES]',
        '- You have access to MCP tools. Use them when current database or workspace facts are needed.',
        '- When the user asks to plan or create an API for a table, view, or stored procedure, call plan_api_from_sql_object after determining the SQL object type and name.',
        '- Use list_tables_and_views or list_stored_procedures when you need to discover available SQL objects.',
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
      input.log(`agent loop round ${round + 1}: sending request with ${lmTools.length} tools`);
      input.stream.progress(`Thinking with Copilot, round ${round + 1}...`);
      const response = await input.model.sendRequest(messages, {
        tools: lmTools,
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

      const toolResultParts: vscode.LanguageModelToolResultPart[] = [];
      for (const toolCall of toolCalls) {
        input.stream.progress(`Calling MCP tool: ${toolCall.name}`);
        input.log(`calling MCP tool: ${toolCall.name}`);
        const result = await safeCallTool(async () => session.callTool(toolCall.name, asRecord(toolCall.input)));
        input.stream.progress(`MCP tool returned: ${toolCall.name}`);
        toolResultParts.push(new vscode.LanguageModelToolResultPart(toolCall.callId, [
          new vscode.LanguageModelTextPart(JSON.stringify(result, null, 2))
        ]));
      }

      input.stream.progress('Handing tool results back to Copilot...');
      messages.push(vscode.LanguageModelChatMessage.User(toolResultParts));
    }

    const message = 'I reached the tool-call limit before producing a final answer. Please try a narrower request.';
    input.stream.markdown(message);
    return message;
  } finally {
    session.dispose();
  }
}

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
