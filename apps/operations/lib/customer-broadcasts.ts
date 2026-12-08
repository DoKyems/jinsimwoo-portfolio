import { changeStore, readStore, runtime } from './store';
import {
  claimBroadcast,
  completeBroadcast,
} from '@/shared/customer-broadcasts.mjs';
import { sendBroadcastBatch } from '@/shared/broadcast-provider.mjs';
import { smsConnected } from '@/shared/sms-provider.mjs';
export async function flushCustomerBroadcasts() {
  if (!smsConnected(runtime())) return;
  const { value } = await readStore();
  if (!value.customerBroadcasts?.active) return;
  const { result: claim } = await changeStore((s) => claimBroadcast(s));
  if (!claim) return;
  const results = await sendBroadcastBatch(runtime(), claim);
  await changeStore((s) => completeBroadcast(s, claim, results));
}
