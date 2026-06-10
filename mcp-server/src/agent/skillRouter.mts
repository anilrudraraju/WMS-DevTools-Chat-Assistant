export type SkillName = 'create-ssd-api' | 'explore-database' | 'explain-ssd';

export function selectSkill(userMessage: string): SkillName {
  const lower = userMessage.toLowerCase();
  const buildKeywords = ['create', 'build', 'generate', 'make', 'add api', 'new endpoint', 'new api', 'write', 'plan', 'what would', 'show me what'];
  const exploreKeywords = ['show', 'list', 'what', 'which', 'find', 'get', 'fetch', 'tables', 'stored procedures'];

  if (buildKeywords.some((keyword) => lower.includes(keyword))) return 'create-ssd-api';
  if (exploreKeywords.some((keyword) => lower.includes(keyword))) return 'explore-database';
  return 'explain-ssd';
}
