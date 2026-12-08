'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  EMPLOYMENT_CONSENT_VERSION,
  EMPLOYMENT_CONSENTS,
  RESIDENT_NOTICE,
} from '@/domain/accounts/employment.mjs';

type Status = {
  userId: string;
  revision: string;
  missing: { resident: boolean; bank: boolean; account: boolean };
};

export default function PayrollPrompt({
  userId,
  available,
  onOpen,
}: {
  userId: string;
  available: boolean;
  onOpen: (open: boolean) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch('/api/employees/payroll', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = (await response.json()) as Status & { error?: string };
        if (!response.ok || result.userId !== userId)
          throw Error(result.error || '로그인 계정을 확인하세요.');
        if (!controller.signal.aborted) setStatus(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e.message || '연결을 확인해 주세요.');
      });
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setDismissed(false);
        reload();
      }
    };
    window.addEventListener('pageshow', restore);
    window.addEventListener('online', reload);
    return () => {
      controller.abort();
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('online', reload);
    };
  }, [userId, attempt, reload]);
  const open =
    !!status &&
    Object.values(status.missing).some(Boolean) &&
    !dismissed &&
    available;
  useEffect(() => {
    onOpen(open);
    return () => onOpen(false);
  }, [open, onOpen]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!status || busy) return;
    const form = new FormData(e.currentTarget);
    form.set('userId', userId);
    form.set('revision', status.revision);
    form.set('consentVersion', EMPLOYMENT_CONSENT_VERSION);
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/employees/payroll', {
        method: 'POST',
        body: form,
      });
      const result = (await response.json()) as {
        ok?: boolean;
        error?: string;
      };
      if (response.status === 409) {
        reload();
        return;
      }
      if (!response.ok) throw Error(result.error || '저장하지 못했습니다.');
      setStatus({
        ...status,
        missing: { resident: false, bank: false, account: false },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : '연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  if (!status && error)
    return (
      <button type="button" className="text-button" onClick={reload}>
        급여 정보 확인 재시도
      </button>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) setDismissed(true);
      }}
    >
      <DialogContent className="product-dialog payroll-prompt">
        <DialogTitle>급여 정보 등록</DialogTitle>
        <DialogDescription>
          급여 지급과 세금·4대 보험 신고에 필요한 정보를 입력해 주세요.
        </DialogDescription>
        {status && (
          <form className="stack" key={status.revision} onSubmit={save}>
            <fieldset className="payroll-inputs" disabled={busy}>
              {status.missing.bank && (
                <label className="field">
                  은행
                  <input
                    name="bank"
                    autoComplete="off"
                    required
                    minLength={2}
                    maxLength={40}
                    placeholder="은행명"
                  />
                </label>
              )}
              {status.missing.account && (
                <label className="field">
                  계좌번호
                  <input
                    name="accountNumber"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    minLength={6}
                    maxLength={40}
                  />
                </label>
              )}
              {status.missing.resident && (
                <label className="field">
                  주민등록번호
                  <input
                    name="residentNumber"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    minLength={13}
                    maxLength={14}
                    placeholder="13자리"
                  />
                </label>
              )}
              <details>
                <summary>수집·이용 내용</summary>
                <p>{EMPLOYMENT_CONSENTS.personal.text}</p>
                <p>{RESIDENT_NOTICE}</p>
              </details>
              <label className="employment-check">
                <input type="checkbox" name="personalConsent" required />
                급여 정보 수집·이용에 동의합니다.
              </label>
            </fieldset>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary wide" disabled={busy}>
              {busy ? '저장 중…' : '저장'}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
