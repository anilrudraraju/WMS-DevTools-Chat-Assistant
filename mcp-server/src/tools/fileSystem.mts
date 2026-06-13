import { promises as fs } from 'node:fs';
import path from 'node:path';

const SSD_EXTENSIONS = ['.mdl.yaml', '.cmd.yaml', '.qry.yaml', '.ctl.yaml'];
export const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'out']);

export interface ReadWorkspaceFilesInput {
  pattern?: string;
  file?: string;
  includeContent?: boolean;
}

export async function readWorkspaceFiles(workspaceRoot: string, input: ReadWorkspaceFilesInput = {}) {
  const root = path.resolve(workspaceRoot);
  const files = [];

  for await (const filePath of walk(root)) {
    if (!SSD_EXTENSIONS.some((extension) => filePath.endsWith(extension))) continue;
    const relativePath = path.relative(root, filePath).replaceAll(path.sep, '/');
    if (input.pattern && !relativePath.includes(input.pattern)) continue;
    if (input.file && !relativePath.endsWith(input.file)) continue;

    const content = await fs.readFile(filePath, 'utf8');
    files.push(input.includeContent || input.file
      ? { path: relativePath, content }
      : summarizeYamlFile(relativePath, content));
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files };
}

function summarizeYamlFile(filePath: string, content: string) {
  const explicitName = matchValue(content, /^name:\s*(.+)$/m);
  const inferredName = path.basename(filePath).replace(/\.(mdl|cmd|qry|ctl)\.yaml$/i, '');
  const name = explicitName ?? inferredName;
  const displayName = matchValue(content, /^displayName:\s*(.+)$/m);
  const route = matchValue(content, /^route:\s*(.+)$/m);
  const model = matchValue(content, /^model:\s*(.+)$/m);
  const target = matchValue(content, /^target:\s*(.+)$/m);
  const storedProcedure = matchValue(content, /^storedProcedure:\s*(.+)$/m);

  return {
    path: filePath,
    kind: inferKind(filePath),
    name,
    displayName,
    route,
    model,
    target,
    storedProcedure,
    fieldCount: countIndentedKeysAfter(content, 'fields'),
    operationCount: countListItemsAfter(content, 'operations')
  };
}

function inferKind(filePath: string): string {
  if (filePath.endsWith('.mdl.yaml')) return 'model';
  if (filePath.endsWith('.cmd.yaml')) return 'command';
  if (filePath.endsWith('.qry.yaml')) return 'query';
  if (filePath.endsWith('.ctl.yaml')) return 'controller';
  return 'unknown';
}

function matchValue(content: string, pattern: RegExp): string | undefined {
  return content.match(pattern)?.[1]?.trim().replace(/^["']|["']$/g, '');
}

function countIndentedKeysAfter(content: string, parentKey: string): number {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `${parentKey}:`);
  if (start === -1) return 0;
  let count = 0;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    if (/^\s{2}[A-Za-z0-9_-]+:\s*$/.test(line)) count += 1;
  }
  return count;
}

function countListItemsAfter(content: string, parentKey: string): number {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `${parentKey}:`);
  if (start === -1) return 0;
  let count = 0;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    if (/^\s*-\s+/.test(line)) count += 1;
  }
  return count;
}

async function* walk(directory: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return;
    throw error;
  }

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) yield* walk(fullPath);
    } else if (entry.isFile()) {
      yield fullPath;
    }
  }
}
