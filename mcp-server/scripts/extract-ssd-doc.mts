import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assistantRoot = path.resolve(__dirname, '../..');
const sourcePath = path.resolve(assistantRoot, '../SQL-Service-Designer-Documentation-pass2_3.html');
const targetPath = path.join(assistantRoot, 'mcp-server/src/docs/ssd-domain.md');

const html = await fs.readFile(sourcePath, 'utf8');
const text = html
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .replace(/<style[\s\S]*?<\/style>/gi, '')
  .replace(/<(h1)[^>]*>/gi, '\n# ')
  .replace(/<(h2)[^>]*>/gi, '\n## ')
  .replace(/<(h3)[^>]*>/gi, '\n### ')
  .replace(/<\/(p|li|tr|div|h1|h2|h3)>/gi, '\n')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

await fs.mkdir(path.dirname(targetPath), { recursive: true });
await fs.writeFile(targetPath, `# SQL Service Designer Documentation\n\n${text}\n`, 'utf8');
console.log(`Extracted ${targetPath}`);
