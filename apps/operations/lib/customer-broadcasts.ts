import { changeStore, readStore, runtime } from './store';
import {
  claimBroadcast,
  completeBroadcast,
} from '@/domain/customers/customer-broadcasts.mjs';
import { sendBroadcastBatch } from '@/integrations/sms/broadcast-provider.mjs';
import { smsConnected } from '@/integrations/sms/sms-provider.mjs';
export async function flushCustomerBroadcasts() {
  if (!smsConnected(runtime())) return;
  const { value } = await readStore();
  if (!value.customerBroadcasts?.active) return;
  const { result: claim } = await changeStore((s) => claimBroadcast(s));
  if (!claim) return;
  const results = await sendBroadcastBatch(runtime(), claim);
  await changeStore((s) => completeBroadcast(s, claim, results));
}
