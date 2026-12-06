import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('docs/models-and-prompts.md matches the prompts, models and survey in the code', () => {
 const cwd = fileURLToPath(new URL('..', import.meta.url));
 assert.doesNotThrow(() => execFileSync(process.execPath, ['scripts/export-docs.mjs', '--check'], {cwd, stdio: 'pipe'}),
  'Prompts, models or survey changed: run `node scripts/export-docs.mjs` and commit docs/models-and-prompts.md');
});
