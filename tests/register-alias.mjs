import fs from 'node:fs';
import path from 'node:path';
import Module, { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const currentFile = fileURLToPath(import.meta.url);
const srcRoot = path.resolve(path.dirname(currentFile), '..', 'src');

function resolveWithExtensions(targetPath) {
  for (const ext of ['', '.ts', '.tsx', '.js', '.mjs']) {
    const candidate = `${targetPath}${ext}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  const indexCandidate = path.join(targetPath, 'index.ts');
  if (fs.existsSync(indexCandidate)) {
    return indexCandidate;
  }
  return null;
}

const origResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    const mapped = resolveWithExtensions(path.join(srcRoot, request.slice(2)));
    if (mapped) return mapped;
  }
  if ((request.startsWith('./') || request.startsWith('../')) && parent?.filename) {
    const mapped = resolveWithExtensions(path.resolve(path.dirname(parent.filename), request));
    if (mapped) return mapped;
  }
  return origResolveFilename.call(this, request, parent, isMain, options);
};

register('./loader.mjs', import.meta.url);
