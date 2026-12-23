// Usage: node scripts/gates/run.mjs [--base <ref>] [--pr]
// --base enables the rules about what changed; --pr also reads the PR description from $PR_BODY.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkContext } from './context.mjs';
import { changedFiles } from './lib.mjs';
import { checkMigrations } from './migrations.mjs';
import { checkPullRequest, checkSpecs } from './specs.mjs';

const { values } = parseArgs({ options: { base: { type: 'string' }, pr: { type: 'boolean', default: false } } });
if (values.pr && !values.base) throw new Error('--pr precisa de --base');

const root = fileURLToPath(new URL('../..', import.meta.url));
const files = values.base ? changedFiles(root, values.base) : [];
const gates = {
  contexto: checkContext(root),
  specs: checkSpecs(root),
  migrations: checkMigrations(root, files),
  ...(values.pr && { 'spec do PR': checkPullRequest(root, files, process.env.PR_BODY) }),
};

let failed = false;
for (const [name, errors] of Object.entries(gates)) {
  console.log(`${errors.length ? '✗' : '✓'} ${name}`);
  for (const error of errors) console.log(`    ${error}`);
  failed ||= errors.length > 0;
}
process.exit(failed ? 1 : 0);
