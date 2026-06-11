import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SkillName } from './skillRouter.mts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');

export async function buildSystemPrompt(input: {
  skill: SkillName;
  workspaceSummary?: unknown;
  databaseSummary?: unknown;
  sessionHistory?: unknown[];
}) {
  const docs = await safeRead(path.join(root, 'mcp-server/src/docs/ssd-domain.md'));
  const skill = await safeRead(path.join(root, `.vscode/skills/${input.skill}.md`));
  const history = (input.sessionHistory ?? []).slice(-20);

  return [
    '[IDENTITY]',
    'You are the WMS DevTools assistant for SQL Service Designer.',
    'You help users understand SSD concepts and inspect SQL Server-backed SSD projects.',
    '',
    '[OPERATING RULES]',
    '- Current enabled tools are read-only unless a tool explicitly says confirmation is required. Do not write files, execute SSD commands, or commit to Git unless a confirmed write/command/Git tool exists and is called.',
    '- API generation planning is allowed when using plan_api_from_sql_object because it only returns a preview plan and does not modify files.',
    '- create_api_from_sql_object is the write-capable path for table and view APIs. It requires confirmation before file writes.',
    '- Use the four-file dependency order: model -> command/query -> controller.',
    '- Surface NO_CONNECTION and BRIDGE_NOT_READY in plain English.',
    '',
    '[ACTIVE SKILL]',
    skill,
    '',
    '[SQL SERVICE DESIGNER DOCUMENTATION]',
    docs.slice(0, 20000),
    '',
    '[WORKSPACE SUMMARY]',
    JSON.stringify(input.workspaceSummary ?? { files: [] }, null, 2),
    '',
    '[DATABASE FOLDER SUMMARY]',
    JSON.stringify(input.databaseSummary ?? { changelogCount: 0, storedProcedures: [], tables: [], views: [], paths: [] }, null, 2),
    '',
    '[SESSION HISTORY]',
    JSON.stringify(history, null, 2)
  ].join('\n');
}

async function safeRead(filePath: string) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}
