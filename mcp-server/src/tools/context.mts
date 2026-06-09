import { selectSkill } from '../agent/skillRouter.mts';
import { buildSystemPrompt } from '../agent/systemPrompt.mts';
import { summarizeDatabaseFolder } from './changelog.mts';
import { readWorkspaceFiles } from './fileSystem.mts';

export async function buildAssistantContext(
  workspaceRoot: string,
  input: Record<string, unknown>
) {
  const prompt = typeof input.prompt === 'string' ? input.prompt : '';
  const sessionHistory = Array.isArray(input.sessionHistory) ? input.sessionHistory : [];
  const skill = selectSkill(prompt);
  const workspaceSummary = await readWorkspaceFiles(workspaceRoot);
  const databaseSummary = await summarizeDatabaseFolder(workspaceRoot);
  const systemPrompt = await buildSystemPrompt({
    skill,
    workspaceSummary,
    databaseSummary,
    sessionHistory
  });

  return {
    skill,
    systemPrompt
  };
}
