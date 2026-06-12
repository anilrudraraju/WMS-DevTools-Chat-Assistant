export function validateModelYaml(content: string) {
  rejectMatch(content, /^name:\s+\S+/m, 'model must not have a top-level name');
  requireMatch(content, /^displayName:\s*.*$/m, 'model display name');
  requireMatch(content, /^description:\s*.*$/m, 'model description');
  requireMatch(content, /^dbSource:\s*$/m, 'model dbSource block');
  requireMatch(content, /^\s{2}type:\s+(table|view)\s*$/m, 'model dbSource type');
  requireMatch(content, /^\s{2}name:\s+\S+/m, 'model dbSource name');
  requireMatch(content, /^fields:\s*$/m, 'model fields block');
  validateModelFields(content);
}

export function validateQueryYaml(content: string) {
  requireMatch(content, /^displayName:\s*.*$/m, 'query display name');
  requireMatch(content, /^description:\s*.*$/m, 'query description');
  requireMatch(content, /^target:\s+\S+/m, 'query target');
  requireMatch(content, /^model:\s+\S+/m, 'query model');
}

export function validateControllerYaml(content: string) {
  requireMatch(content, /^name:\s+\S+/m, 'controller name');
  requireMatch(content, /^type:\s+\S+/m, 'controller type');
  requireMatch(content, /^route:\s+\S+/m, 'controller route');
  requireMatch(content, /^operations:\s*$/m, 'controller operations block');
  requireMatch(content, /^\s*-\s+\S+/m, 'controller operation entry');
}

export function validateHttpTest(content: string, method: string) {
  requireMatch(content, new RegExp(`${method.toUpperCase()}\\s+http://localhost:\\{\\{port\\}\\}/api/`), 'http test request line');
}

function requireMatch(content: string, pattern: RegExp, label: string) {
  if (!pattern.test(content)) {
    throw new Error(`Generated ${label} did not match the expected SSD shape.`);
  }
}

function rejectMatch(content: string, pattern: RegExp, label: string) {
  if (pattern.test(content)) {
    throw new Error(`Generated ${label} did not match the expected SSD shape.`);
  }
}

function validateModelFields(content: string) {
  const lines = content.split(/\r?\n/);
  const fieldsIndex = lines.findIndex((line) => line.trim() === 'fields:');
  if (fieldsIndex === -1) return;

  let currentField: string | undefined;
  let currentLines: string[] = [];
  const flush = () => {
    if (!currentField) return;
    const block = currentLines.join('\n');
    rejectMatch(block, /^\s{4}displayName:/m, `field ${currentField} displayName`);
    for (const key of ['type', 'description', 'dbName', 'isKey']) {
      requireMatch(block, new RegExp(`^\\s{4}${key}:`, 'm'), `field ${currentField} ${key}`);
    }
  };

  for (const line of lines.slice(fieldsIndex + 1)) {
    if (/^\S/.test(line)) break;
    const fieldMatch = line.match(/^\s{2}([A-Za-z0-9_]+):\s*$/);
    if (fieldMatch) {
      flush();
      currentField = fieldMatch[1];
      currentLines = [];
      continue;
    }
    if (currentField) currentLines.push(line);
  }
  flush();
}
