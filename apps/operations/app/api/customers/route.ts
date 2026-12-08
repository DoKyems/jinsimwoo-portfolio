import { changeStore, readStore } from '@/lib/store';
import { sessionUser } from '@/lib/service';
import { isManager } from '@/domain/accounts/access.mjs';
import { findCustomers } from '@/domain/customers/customers.mjs';
import {
  listCustomerDirectory,
  customerDetail,
  changeCustomer,
  previewCustomerCleanup,
  cleanupCustomers,
} from '@/domain/customers/customer-directory.mjs';
import { respond, sameOrigin, tokenFrom } from '@/lib/transport';
export async function GET(request: Request) {
  const { value } = await readStore();
  const actor = sessionUser(value, tokenFrom(request));
  if (!isManager(actor))
    return respond({ error: '관리자 이상만 조회할 수 있습니다.' }, 403);
  const params = new URL(request.url).searchParams;
  if (params.get('view') === 'cleanup')
    return respond(previewCustomerCleanup(value, actor));
  const query = params.get('q') || '';
  if (query.length > 100)
    return respond({ error: '검색어가 너무 깁니다.' }, 400);
  if (params.get('view') === 'manage') {
    return respond(
      listCustomerDirectory(value, actor, {
        q: query,
        page: params.get('page'),
        deleted: params.get('deleted') === 'true',
        sort: params.get('sort'),
      }),
    );
  }
  if (params.has('id')) {
    try {
      return respond(customerDetail(value, actor, params.get('id')));
    } catch (error) {
      return respond(
        {
          error:
            error instanceof Error
              ? error.message
              : '손님 정보를 불러오지 못했습니다.',
        },
        404,
      );
    }
  }
  return respond({
    customers: findCustomers(value, query),
    total: value.customers?.length || 0,
  });
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const token = tokenFrom(request),
      { value } = await readStore();
    if (!isManager(sessionUser(value, token)))
      return respond({ error: '관리자 이상만 변경할 수 있습니다.' }, 403);
    const raw = await request.text();
    if (raw.length > 6000)
      return respond({ error: '요청 내용이 너무 큽니다.' }, 413);
    const body = JSON.parse(raw);
    const { result } = await changeStore((s) =>
      body?.type === 'cleanup'
        ? cleanupCustomers(s, sessionUser(s, token), body.fingerprint)
        : changeCustomer(s, sessionUser(s, token), body),
    );
    return respond(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : '변경하지 못했습니다. 다시 시도하세요.';
    return respond(
      { error: message },
      message.includes('변경됐습니다') ? 409 : 400,
    );
  }
}
