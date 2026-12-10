import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const currentFile = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(currentFile), '..');
const srcRoot = path.join(projectRoot, 'src');

function resolveWithExtensions(targetPath) {
  for (const ext of ['', '.ts', '.tsx', '.js', '.mjs']) {
    const candidate = `${targetPath}${ext}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  const indexCandidate = path.join(targetPath, 'index.ts');
  if (fs.existsSync(indexCandidate)) {
    return pathToFileURL(indexCandidate).href;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const mapped = resolveWithExtensions(path.join(srcRoot, specifier.slice(2)));
    if (mapped) {
      return { url: mapped, shortCircuit: true };
    }
  }

  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL) {
    const parentFile = fileURLToPath(context.parentURL);
    const resolved = resolveWithExtensions(path.resolve(path.dirname(parentFile), specifier));
    if (resolved) {
      return { url: resolved, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && url.endsWith('.ts') && !url.includes('node_modules')) {
    const filePath = fileURLToPath(url);
    const source = fs.readFileSync(filePath, 'utf8');
    const result = ts.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        isolatedModules: true,
      },
    });
    return {
      format: 'commonjs',
      shortCircuit: true,
      source: result.outputText,
    };
  }
  return nextLoad(url, context);
}
