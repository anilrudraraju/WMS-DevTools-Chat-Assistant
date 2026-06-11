export function validateModelYaml(content: string) {
  requireMatch(content, /^name:\s+\S+/m, 'model name');
  requireMatch(content, /^displayName:\s+.+/m, 'model display name');
  requireMatch(content, /^fields:\s*$/m, 'model fields block');
}

export function validateQueryYaml(content: string) {
  requireMatch(content, /^name:\s+\S+/m, 'query name');
  requireMatch(content, /^target:\s+\S+/m, 'query target');
  requireMatch(content, /^model:\s+\S+/m, 'query model');
}

export function validateControllerYaml(content: string) {
  requireMatch(content, /^name:\s+\S+/m, 'controller name');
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
