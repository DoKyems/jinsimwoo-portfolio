import { changeStore, readStore, runtime } from '@/lib/store';
import { digest, equal } from '@/lib/security';
import { respond } from '@/lib/transport';
import { importCustomers, importStatus } from '@/domain/customers/customers.mjs';
function authorization(request: Request) {
  try {
    const permit = JSON.parse(runtime().CUSTOMER_IMPORT_PERMIT || 'null');
    const token = request.headers.get('authorization') || '';
    if (
      !permit ||
      !Number.isFinite(permit.expiresAt) ||
      permit.expiresAt < Date.now() ||
      !/^[a-f0-9]{64}$/.test(permit.digest) ||
      !token.startsWith('Bearer ') ||
      !equal(digest(token.slice(7)), permit.tokenHash)
    )
      return null;
    return permit;
  } catch {
    return null;
  }
}
// One expiring capability, restricted to one exact workbook payload digest.
// No login bypass, arbitrary database writes, SMS, or reservations are exposed.
export async function POST(request: Request) {
  const permit = authorization(request);
  if (!permit) return respond({ error: 'Unauthorized' }, 401);
  const text = await request.text();
  if (
    new TextEncoder().encode(text).length > 2_000_000 ||
    !equal(digest(text), permit.digest)
  )
    return respond({ error: 'Import payload mismatch' }, 400);
  try {
    const body = JSON.parse(text);
    const { result } = await changeStore((s) =>
      importCustomers(s, body, permit.digest),
    );
    return respond(result);
  } catch {
    return respond({ error: '고객 명단을 저장하지 못했습니다.' }, 400);
  }
}
export async function GET(request: Request) {
  const permit = authorization(request);
  if (!permit) return respond({ error: 'Unauthorized' }, 401);
  const { value } = await readStore();
  return respond({ import: importStatus(value, permit.digest) });
}
