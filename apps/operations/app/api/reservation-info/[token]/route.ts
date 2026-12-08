import { readStore } from '@/lib/store';
import { respond } from '@/lib/transport';
import { customerReservationDetails } from '@/domain/reservations/reservation-details.mjs';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const headers = {
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  };
  if (!/^[a-f0-9]{48}$/.test(token))
    return respond({ error: '예약을 확인할 수 없습니다.' }, 404, headers);
  const { value } = await readStore();
  const details = customerReservationDetails(value, token);
  return details
    ? respond(details, 200, headers)
    : respond(
        { error: '예약이 취소되었거나 안내 기간이 지났습니다.' },
        404,
        headers,
      );
}
