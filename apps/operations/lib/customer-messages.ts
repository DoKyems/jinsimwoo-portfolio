import { changeStore, readStore, runtime } from './store';
import {
  claimCustomerReminder,
  completeCustomerReminder,
  reminderPlan,
  isCustomerMessageDue,
} from '@/domain/customers/customer-reminders.mjs';
import { sendCustomerSms, smsConnected } from '@/integrations/sms/sms-provider.mjs';

export async function flushCustomerMessages(registrationId?: string) {
  const env = runtime();
  if (!smsConnected(env)) return;
  const { value } = await readStore();
  const now = Date.now();
  if (!value.customerMessages) return;
  const due = reminderPlan(value, now, false).some((p: any) =>
    isCustomerMessageDue(
      p,
      value.customerMessages.config.enabled,
      now,
      registrationId,
    ),
  );
  const abandoned = value.customerMessages.jobs.some(
    (j: any) => j.status === 'sending' && j.startedAt < now - 120000,
  );
  if (!due && !abandoned) return;
  // Claim is committed with a compare-and-swap before any external request.
  const { result: claim } = await changeStore((s) =>
    claimCustomerReminder(s, Date.now(), registrationId),
  );
  if (!claim) return;
  const result = await sendCustomerSms(env, {
    ...claim,
    subject: '진심우 예약 안내',
  });
  await changeStore((s) => completeCustomerReminder(s, claim, result));
}
