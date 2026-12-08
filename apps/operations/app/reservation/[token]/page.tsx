import type { Metadata } from 'next';
import GuestReservation from '../../../features/reservations/guest-reservation';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '예약 안내 | 진심우',
  robots: { index: false, follow: false, noarchive: true },
  referrer: 'no-referrer',
};
export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <GuestReservation key={token} token={token} />;
}
