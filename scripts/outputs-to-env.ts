/**
 * Turns the deployed stack's CloudFormation outputs into:
 *   .env.aws                  (repo root, gitignored)   for seed-aws / reset-aws / proof-lab-aws
 *   frontend/.env.production  (gitignored)              for a local `vite build`
 * and prints the variables to paste into the Amplify console.
 *
 *   npm run outputs:env [-- --stack winterrelief] [--region <r>] [--cors-origin https://main.x.amplifyapp.com]
 *
 * Region: --region, else samconfig.toml (what `sam deploy` used), else AWS_REGION.
 * Never a hardcoded default (Phase 9).
 *
 * Read-only on AWS (DescribeStacks). Keeps DEMO_PASSWORD from an existing
 * .env.aws; on the first run, fill it in by hand. Never prints the password.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation';
import { outputsToEnvFiles, parseEnvFile, resolveRegion } from './lib/aws-ops.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const stack = arg('stack', 'winterrelief')!;
  const samPath = resolve(ROOT, 'samconfig.toml');
  const region = resolveRegion({
    arg: arg('region'),
    samconfig: existsSync(samPath) ? readFileSync(samPath, 'utf8') : undefined,
    env: process.env,
  });
  const corsOrigin = arg('cors-origin');

  const cfn = new CloudFormationClient({ region });
  const res = await cfn.send(new DescribeStacksCommand({ StackName: stack }));
  const outputs: Record<string, string> = {};
  for (const o of res.Stacks?.[0]?.Outputs ?? []) {
    if (o.OutputKey && o.OutputValue) outputs[o.OutputKey] = o.OutputValue;
  }

  const awsPath = resolve(ROOT, '.env.aws');
  const existing = existsSync(awsPath) ? parseEnvFile(readFileSync(awsPath, 'utf8')) : {};
  const files = outputsToEnvFiles(
    outputs,
    existing,
    () => randomBytes(24).toString('hex'),
    corsOrigin,
  );

  writeFileSync(awsPath, files.envAws, 'utf8');
  writeFileSync(resolve(ROOT, 'frontend/.env.production'), files.envProduction, 'utf8');

  console.log(`[outputs-to-env] wrote .env.aws and frontend/.env.production from stack ${stack} (${region})`);
  if (!existing.DEMO_PASSWORD) {
    console.log('[outputs-to-env] NOW: open .env.aws and set DEMO_PASSWORD (12+ chars, upper, lower, digit).');
  }
  console.log('[outputs-to-env] Amplify console > App settings > Environment variables:');
  for (const line of files.amplifyVars) console.log(`  ${line}`);
  console.log(`[outputs-to-env] API: ${outputs.ApiUrl}`);
  console.log(`[outputs-to-env] Dashboard: ${outputs.DashboardUrl ?? '(none)'}`);
}

main().catch((err: unknown) => {
  console.error('[outputs-to-env] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
