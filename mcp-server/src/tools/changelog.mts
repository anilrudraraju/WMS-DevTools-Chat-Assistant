import { promises as fs } from 'node:fs';
import path from 'node:path';

export async function readDatabaseFolder(workspaceRoot: string) {
  const root = path.resolve(workspaceRoot);
  const databaseRoot = path.join(root, 'Database');
  const changesets: { path: string; content: string }[] = [];
  await collectYaml(databaseRoot, root, changesets);
  changesets.sort((a, b) => a.path.localeCompare(b.path));
  return { changesets };
}

async function collectYaml(directory: string, workspaceRoot: string, changesets: { path: string; content: string }[]) {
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
      await collectYaml(fullPath, workspaceRoot, changesets);
    } else if (entry.isFile() && /\.(yaml|yml)$/i.test(entry.name)) {
      changesets.push({
        path: path.relative(workspaceRoot, fullPath).replaceAll(path.sep, '/'),
        content: await fs.readFile(fullPath, 'utf8')
      });
    }
  }
}
