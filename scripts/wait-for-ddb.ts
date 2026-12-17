/**
 * Blocks until DynamoDB Local answers, so `npm run dev` never starts the backend
 * against a container that is still booting.
 *
 * Any HTTP response counts as ready: DynamoDB Local replies 400 to a bare GET /,
 * which still proves the listener is up.
 */

const endpoint = process.env.DDB_ENDPOINT ?? 'http://localhost:8000';
const timeoutMs = Number(process.env.DDB_WAIT_TIMEOUT_MS ?? 60_000);
const intervalMs = 500;

async function probe(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(endpoint, { signal: controller.signal });
    clearTimeout(timer);
    return res.status > 0;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  process.stdout.write(`[wait-for-ddb] waiting for ${endpoint} `);
  for (;;) {
    if (await probe()) {
      process.stdout.write(' ready\n');
      return;
    }
    if (Date.now() > deadline) {
      process.stdout.write('\n');
      console.error(
        `[wait-for-ddb] DynamoDB Local did not answer at ${endpoint} within ${timeoutMs}ms.\n` +
          '  Is Docker Desktop running? Try: npm run ddb:up && docker compose logs dynamodb-local',
      );
      process.exit(1);
    }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

void main();
