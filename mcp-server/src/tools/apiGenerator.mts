import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BridgeClient } from '../ipc/bridgeClient.mts';
import { consumeConfirmation, stageConfirmation } from '../agent/confirmation.mts';
import { planApiFromSqlObject } from './apiPlanner.mts';
import {
  renderControllerYaml,
  renderHttpTest,
  renderModelYaml,
  renderQueryYaml,
  toPascalCase
} from '../templates/apiTemplates.mts';
import {
  validateControllerYaml,
  validateHttpTest,
  validateModelYaml,
  validateQueryYaml
} from '../validation/yamlSchemas.mts';

type ApiObjectType = 'table' | 'view';

interface GeneratorInput {
  sqlObjectType?: string;
  schema?: string;
  name?: string;
  apiName?: string;
  route?: string;
  method?: string;
  confirmationId?: string;
  confirmed?: boolean;
}

interface WriteSpec {
  path: string;
  absolutePath: string;
  content: string;
  kind: 'model' | 'query' | 'controller' | 'httpTest';
}

interface PlanFileSpec {
  type?: string;
  path?: string;
  preview?: string;
}

interface PreviewPayload {
  plan: unknown;
  files: WriteSpec[];
  warnings: string[];
}

export async function createApiFromSqlObject(
  workspaceRoot: string,
  bridge: BridgeClient,
  input: GeneratorInput
) {
  const sqlObjectType = normalizeApiObjectType(input.sqlObjectType);
  const planResult = await planApiFromSqlObject(workspaceRoot, bridge, {
    sqlObjectType,
    schema: input.schema,
    name: input.name,
    apiName: input.apiName,
    route: input.route,
    method: input.method
  }) as Record<string, unknown>;

  if (planResult.error || !planResult.plan) {
    return planResult;
  }

  const files = await buildWriteSpecs(workspaceRoot, planResult.plan as Record<string, unknown>);
  const warnings = [
    ...(Array.isArray(planResult.warnings) ? planResult.warnings as string[] : [])
  ];

  if (!input.confirmed) {
    const confirmationId = stageConfirmation<PreviewPayload>('create_api_from_sql_object', {
      plan: planResult.plan,
      files,
      warnings
    });
    return {
      confirmationRequired: true,
      confirmationId,
      plan: planResult.plan,
      files: files.map(({ path: filePath, content, kind }) => ({
        kind,
        path: filePath,
        preview: content
      })),
      warnings,
      questions: planResult.questions ?? [],
      message: 'Preview ready. Re-run with confirmed: true and this confirmationId to write the files.'
    };
  }

  const staged = consumeConfirmation<PreviewPayload>('create_api_from_sql_object', String(input.confirmationId ?? ''));
  if (!staged) {
    return {
      error: 'CONFIRMATION_REQUIRED',
      message: 'No matching pending API creation confirmation was found.',
      plan: planResult.plan,
      warnings
    };
  }

  const writtenFiles = [];
  for (const file of staged.files) {
    await writeFileWithValidation(workspaceRoot, file);
    writtenFiles.push(file.path);
  }

  return {
    ok: true,
    confirmationId: input.confirmationId,
    plan: staged.plan,
    writtenFiles,
    warnings: staged.warnings
  };
}

export async function writeYamlFile(
  workspaceRoot: string,
  input: {
    path?: string;
    content?: string;
    kind?: 'model' | 'query' | 'controller' | 'httpTest';
    confirmationId?: string;
    confirmed?: boolean;
  }
) {
  const filePath = requiredString(input.path, 'path');
  const content = requiredString(input.content, 'content');
  const kind = input.kind ?? inferKindFromPath(filePath);

  if (!input.confirmed) {
    const confirmationId = stageConfirmation('write_yaml_file', {
      path: filePath,
      content,
      kind
    });
    return {
      confirmationRequired: true,
      confirmationId,
      path: filePath,
      kind,
      preview: content,
      message: 'Preview ready. Re-run with confirmed: true and this confirmationId to write the file.'
    };
  }

  const staged = consumeConfirmation<{ path: string; content: string; kind: string }>('write_yaml_file', String(input.confirmationId ?? ''));
  if (!staged) {
    return {
      error: 'CONFIRMATION_REQUIRED',
      message: 'No matching pending file write confirmation was found.'
    };
  }

  await writeFileWithValidation(workspaceRoot, {
    path: staged.path,
    absolutePath: resolveWorkspacePath(workspaceRoot, staged.path),
    content: staged.content,
    kind: staged.kind as WriteSpec['kind']
  });
  return {
    ok: true,
    path: staged.path,
    kind: staged.kind
  };
}

async function buildWriteSpecs(workspaceRoot: string, plan: Record<string, unknown>): Promise<WriteSpec[]> {
  const apiName = String(plan.apiName ?? '');
  const route = String(plan.route ?? '');
  const method = String(plan.method ?? 'GET');
  const sqlObject = String(plan.sqlObject ?? '');
  const modelName = apiName;
  const queryName = apiName.startsWith('Get') ? apiName : `Get${apiName}`;
  const controllerName = `${modelName}Controller`;
  const controllerRoute = route.replace(/^\/?api\//i, '');

  const files: WriteSpec[] = [];

  const modelFile = findCreateSpec(plan, 'model');
  if (modelFile) {
    files.push({
      kind: 'model',
      path: modelFile.path,
      absolutePath: path.resolve(workspaceRoot, modelFile.path),
      content: modelFile.preview ?? renderModelYaml(modelName, [])
    });
  }

  const queryFile = findCreateSpec(plan, 'query');
  if (queryFile) {
    files.push({
      kind: 'query',
      path: queryFile.path,
      absolutePath: path.resolve(workspaceRoot, queryFile.path),
      content: queryFile.preview ?? renderQueryYaml(queryName, sqlObject.split('.').pop() ?? sqlObject, modelName)
    });
  }

  const controllerFile = findCreateSpec(plan, 'controller');
  const controllerPath = path.resolve(
    workspaceRoot,
    controllerFile?.path
    ?? findUpdatedPath(plan, 'controller')
    ?? `MixedVerbsCRUD/controller/${controllerName}.ctl.yaml`
  );
  const controllerPreview = controllerFile?.preview
    ?? renderControllerYaml(controllerName, modelName, controllerRoute, [queryName]);
  const controllerContent = await buildControllerContent(controllerPath, controllerPreview, controllerName, modelName, controllerRoute, queryName);
  if (controllerContent) {
    files.push({
      kind: 'controller',
      path: path.relative(workspaceRoot, controllerPath).replaceAll(path.sep, '/'),
      absolutePath: controllerPath,
      content: controllerContent
    });
  }

  const httpFile = findCreateSpec(plan, 'httpTest');
  if (httpFile) {
    files.push({
      kind: 'httpTest',
      path: httpFile.path,
      absolutePath: path.resolve(workspaceRoot, httpFile.path),
      content: httpFile.preview ?? renderHttpTest(queryName, controllerRoute, method)
    });
  }

  return files;
}

async function buildControllerContent(
  controllerPath: string,
  preview: string,
  controllerName: string,
  modelName: string,
  route: string,
  operation: string
) {
  try {
    const existing = await fs.readFile(controllerPath, 'utf8');
    if (existing.includes(`- ${operation}`)) return existing;
    if (/^\s*operations:\s*$/m.test(existing)) {
      const lines = existing.split(/\r?\n/);
      const index = lines.findIndex((line) => line.trim() === 'operations:');
      if (index !== -1) {
        lines.splice(index + 1, 0, `  - ${operation}`);
        return lines.join('\n');
      }
    }
    return preview;
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return renderControllerYaml(controllerName, modelName, route, [operation]);
    }
    throw error;
  }
}

async function writeFileWithValidation(
  workspaceRoot: string,
  file: WriteSpec
) {
  const absolutePath = file.absolutePath ?? resolveWorkspacePath(workspaceRoot, file.path);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });

  if (file.kind === 'model') validateModelYaml(file.content);
  if (file.kind === 'query') validateQueryYaml(file.content);
  if (file.kind === 'controller') validateControllerYaml(file.content);
  if (file.kind === 'httpTest') validateHttpTest(file.content, inferHttpMethod(file.content));

  await fs.writeFile(absolutePath, file.content, 'utf8');
}

function inferKindFromPath(filePath: string): WriteSpec['kind'] {
  if (filePath.endsWith('.mdl.yaml')) return 'model';
  if (filePath.endsWith('.qry.yaml')) return 'query';
  if (filePath.endsWith('.ctl.yaml')) return 'controller';
  return 'httpTest';
}

function inferHttpMethod(content: string) {
  return (content.match(/^(GET|POST|PUT|PATCH|DELETE)\s+/m)?.[1] ?? 'GET').toUpperCase();
}

function normalizeApiObjectType(value: string | undefined): ApiObjectType {
  if (value === 'table' || value === 'view') return value;
  throw new Error('Phase 2B currently supports table and view APIs only.');
}

function requiredString(value: unknown, name: string) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required`);
  return value.trim();
}

function resolveWorkspacePath(workspaceRoot: string, relativePath: string) {
  const root = path.resolve(workspaceRoot);
  const absolute = path.resolve(root, relativePath);
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (absolute !== root && !absolute.startsWith(prefix)) {
    throw new Error(`Refusing to write outside the workspace: ${relativePath}`);
  }
  return absolute;
}

function findCreateSpec(plan: Record<string, unknown>, kind: WriteSpec['kind']): PlanFileSpec | undefined {
  const files = Array.isArray(plan.filesToCreate) ? plan.filesToCreate as PlanFileSpec[] : [];
  return files.find((file) => file.type === kind);
}

function findUpdatedPath(plan: Record<string, unknown>, kind: WriteSpec['kind']) {
  const files = Array.isArray(plan.filesToUpdate) ? plan.filesToUpdate as PlanFileSpec[] : [];
  return files.find((file) => file.type === kind)?.path as string | undefined;
}
