'use client';
import BrandLoading from '../ui/brand-loading';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';
type Campaign = {
  id: string;
  text: string;
  type: string;
  total: number;
  estimatedCost: number;
  accepted: number;
  failed: number;
  unknown: number;
  cancelled: number;
  skipped: number;
  pending?: number;
  sending?: number;
  startedAt: number;
  actorName: string;
  status: string;
  failures?: { phone: string; reason: string }[];
};
type Data = {
  connected: boolean;
  recipients: {
    total: number;
    records: number;
    duplicates: number;
    invalid: number;
    excluded: number;
  };
  blocked: string[];
  active: Campaign | null;
  history: Campaign[];
};
type Preview = {
  id: string;
  text: string;
  type: string;
  total: number;
  unitPrice: number;
  estimatedCost: number;
  expiresAt: number;
};
const money = (n: number) =>
  n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원';
const time = (n: number) =>
  new Date(n).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const phoneLabel = (phone: string) =>
  phone.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3');
const statusLabel: Record<string, string> = {
  complete: '접수 완료',
  attention: '결과 확인',
  cancelled: '중단',
  queued: '발송 대기',
  sending: '발송 중',
  stopping: '중단 중',
};
async function api(body?: object) {
  const response = await fetch(
    '/api/customer-broadcasts',
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  );
  const data = (await response.json()) as any;
  if (!response.ok) throw Error(data.error || '연결 상태를 확인해 주세요.');
  return data;
}
export default function CustomerBroadcastSettings() {
  const [data, setData] = useState<Data | null>(null),
    [text, setText] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null),
    [available, setAvailable] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [phone, setPhone] = useState(''),
    [cancelId, setCancelId] = useState<string | null>(null);
  const lock = useRef(false);
  const refresh = useCallback(async () => {
    try {
      setData(await api());
    } catch (e) {
      setError(e instanceof Error ? e.message : '정보를 불러오지 못했습니다.');
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!data?.active) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 8000);
    return () => clearInterval(timer);
  }, [!!data?.active, refresh]);
  async function run(body: object, success: (result: any) => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api(body);
      success(result);
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '요청 결과를 확인하지 못했습니다. 아래 발송 내역을 확인하세요.',
      );
      await refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const rendered = text.trim().startsWith('[진심우]')
    ? text.trim()
    : '[진심우]\n' + text.trim();
  const bytes = [...rendered].reduce(
    (n, c) => n + (c.codePointAt(0)! > 127 ? 2 : 1),
    0,
  );
  if (!data)
    return (
      <section className="surface stack">
        {error ? <p role="alert">{error}</p> : <BrandLoading />}
        {error && (
          <button className="secondary" onClick={() => void refresh()}>
            다시 불러오기
          </button>
        )}
      </section>
    );
  const active = data.active;
  return (
    <div className="customer-broadcast stack">
      <section className="surface stack">
        <div className="broadcast-audience">
          <div>
            <span>발송 가능 고객</span>
            <strong>
              {data.recipients.total.toLocaleString()}
              <small>명</small>
            </strong>
          </div>
          <span className="broadcast-label">운영 안내·공지</span>
        </div>
        <p className="muted-caption">
          중복 {data.recipients.duplicates.toLocaleString()}건 · 번호 오류{' '}
          {data.recipients.invalid.toLocaleString()}건 · 수신 제외{' '}
          {data.recipients.excluded.toLocaleString()}명
        </p>
        <label className="field">
          문자 내용
          <textarea
            className="input broadcast-composer"
            rows={6}
            maxLength={2000}
            placeholder="전달할 운영 안내를 입력하세요."
            value={text}
            disabled={busy}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
          />
        </label>
        <div className="row">
          <span className={bytes > 2000 ? 'error' : 'muted-caption'}>
            {bytes.toLocaleString()} / 2,000 byte
          </span>
          <span className="broadcast-label">
            {bytes <= 90 ? 'SMS 단문' : 'LMS 장문'}
          </span>
        </div>
        <p className="muted-caption">
          앞에 [진심우]가 표시됩니다. 홍보·이벤트 문자는 이 화면에서 보내지
          마세요.
        </p>
        {!data.connected && (
          <p className="info warning">문자 발송 연결이 필요합니다.</p>
        )}
        <button
          className="primary wide"
          disabled={
            busy ||
            !text.trim() ||
            bytes > 2000 ||
            !data.recipients.total ||
            !data.connected ||
            !!active
          }
          onClick={() =>
            void run({ type: 'preview', text }, (r) => {
              setPreview(r.preview);
              setAvailable(r.quote.available);
            })
          }
        >
          {busy ? '확인 중' : '발송 내용 확인'}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="info" role="status">
            {notice}
          </p>
        )}
      </section>
      {active && (
        <section className="surface stack" aria-live="polite">
          <div className="row">
            <h3>{statusLabel[active.status]}</h3>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void refresh()}
            >
              새로고침
            </button>
          </div>
          <progress
            aria-label="전체 문자 처리 진행"
            max={active.total}
            value={
              active.accepted +
              active.failed +
              active.unknown +
              active.cancelled +
              active.skipped
            }
          />
          <div className="broadcast-counts">
            <span>
              접수 <b>{active.accepted}</b>
            </span>
            <span>
              대기 <b>{(active.pending || 0) + (active.sending || 0)}</b>
            </span>
            <span>
              실패·확인 <b>{active.failed + active.unknown}</b>
            </span>
          </div>
          <p className="muted-caption">
            앱을 닫아도 발송이 이어집니다. 접수 완료는 실제 수신 완료와
            다릅니다.
          </p>
          <button
            className="secondary wide"
            disabled={busy || !active.pending}
            onClick={() => setCancelId(active.id)}
          >
            남은 발송 중단
          </button>
        </section>
      )}
      <section className="surface stack">
        <div className="row">
          <h3>발송 내역</h3>
          <a
            className="text-button"
            href="https://console.solapi.com/"
            target="_blank"
            rel="noreferrer"
          >
            솔라피 확인
          </a>
        </div>
        {!data.history.length && (
          <p className="muted-caption">발송 내역 없음</p>
        )}
        {data.history.map((c) => (
          <details className="broadcast-history" key={c.id}>
            <summary>
              <span>
                <strong>{time(c.startedAt)}</strong>
                <small>
                  {c.actorName} · {c.total.toLocaleString()}명 ·{' '}
                  {statusLabel[c.status]}
                </small>
              </span>
              <span aria-hidden="true">＋</span>
            </summary>
            <p className="broadcast-message">{c.text}</p>
            <p>
              접수 {c.accepted} · 실패 {c.failed} · 확인 필요 {c.unknown} ·
              제외·중단 {c.skipped + c.cancelled}
            </p>
            <p className="muted-caption">
              예상 {money(c.estimatedCost)} · 부가세 별도
            </p>
            {!!c.unknown && (
              <p className="info warning">
                확인 필요 건은 중복 발송 방지를 위해 자동 재전송하지 않습니다.
                솔라피에서 결과를 확인하세요.
              </p>
            )}
            {c.failures?.map((f, i) => (
              <p className="muted-caption" key={i}>
                {f.phone} · {f.reason}
              </p>
            ))}
          </details>
        ))}
      </section>
      <section className="surface">
        <details>
          <summary className="broadcast-block-title">
            수신 제외 번호 <span>{data.blocked.length}</span>
          </summary>
          <div className="stack top-space">
            <form
              className="broadcast-block-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run({ type: 'block', phone, blocked: true }, () => {
                  setPhone('');
                  setNotice('전체 문자 대상에서 제외했습니다.');
                });
              }}
            >
              <input
                className="input"
                type="tel"
                inputMode="tel"
                aria-label="수신 제외할 전화번호"
                placeholder="010-1234-5678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
              <button className="secondary" disabled={busy}>
                추가
              </button>
            </form>
            <p className="muted-caption">
              전체 공지 문자에서 제외합니다. 예약 안내 설정은 유지됩니다.
            </p>
            {data.blocked.map((p) => (
              <div className="row" key={p}>
                <span>{phoneLabel(p)}</span>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    void run({ type: 'block', phone: p, blocked: false }, () =>
                      setNotice('전체 문자 대상에 포함했습니다.'),
                    )
                  }
                >
                  제외 해제
                </button>
              </div>
            ))}
          </div>
        </details>
      </section>
      <AlertDialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open && !busy) setPreview(null);
        }}
      >
        <AlertDialogContent className="broadcast-confirm">
          <AlertDialogTitle>전체 고객 문자 발송</AlertDialogTitle>
          <AlertDialogDescription>
            아래 내용으로 {preview?.total.toLocaleString()}명에게 발송합니다.
          </AlertDialogDescription>
          <div className="broadcast-confirm-body">
            <p className="broadcast-message">{preview?.text}</p>
            <dl className="broadcast-quote">
              <div>
                <dt>발송 방식</dt>
                <dd>{preview?.type}</dd>
              </div>
              <div>
                <dt>예상 비용</dt>
                <dd>{preview && money(preview.estimatedCost)}</dd>
              </div>
              <div>
                <dt>잔액 + 포인트</dt>
                <dd>{money(available)}</dd>
              </div>
            </dl>
            <p className="muted-caption">
              부가세 별도 · 솔라피 조회 단가 기준. 이미 접수된 문자는 취소할 수
              없습니다.
            </p>
            {preview && available < preview.estimatedCost && (
              <p className="info warning">
                잔액이 부족합니다. 솔라피 충전 후 다시 확인하세요.
              </p>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
          </div>
          <div className="broadcast-confirm-actions">
            <AlertDialogCancel className="secondary" disabled={busy}>
              돌아가기
            </AlertDialogCancel>
            <button
              className="primary"
              disabled={busy || !preview || available < preview.estimatedCost}
              onClick={() =>
                preview &&
                void run({ type: 'send', previewId: preview.id }, () => {
                  setPreview(null);
                  setText('');
                  setNotice(
                    '전체 문자 발송을 시작했습니다. 아래에서 진행 상태를 확인하세요.',
                  );
                })
              }
            >
              {busy
                ? '처리 중'
                : `${preview?.total.toLocaleString()}명에게 발송`}
            </button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!cancelId}
        onOpenChange={(open) => {
          if (!open) setCancelId(null);
        }}
      >
        <AlertDialogContent className="broadcast-confirm">
          <AlertDialogTitle>남은 발송을 중단할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            아직 접수하지 않은 문자만 중단합니다. 이미 요청 중인 문자는 발송될
            수 있습니다.
          </AlertDialogDescription>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="broadcast-confirm-actions">
            <AlertDialogCancel className="secondary" disabled={busy}>
              돌아가기
            </AlertDialogCancel>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run({ type: 'cancel', id: cancelId }, () => {
                  setCancelId(null);
                  setNotice('남은 발송을 중단했습니다.');
                })
              }
            >
              발송 중단
            </button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
