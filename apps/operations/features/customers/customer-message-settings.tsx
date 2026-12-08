'use client';
import { useEffect, useState } from 'react';
import { Switch } from '../reservations/store-switch';
import {
  reminderDays,
  reminderLabel,
  renderReminder,
} from '@/domain/customers/customer-reminders.mjs';
type Config = {
  revision: number;
  enabled: boolean;
  times: Record<string, string>;
  template: string;
};
type Item = {
  id: string;
  name: string;
  date: string;
  time: string;
  days: number | 'created' | 'updated' | 'manual';
  dueAt: number;
  status: string;
  attemptId?: string;
  phone?: string;
  reason?: string;
  groupId?: string;
};
type Data = {
  config: Config;
  connected: boolean;
  upcoming: Item[];
  history: Item[];
};
const statusLabels: Record<string, string> = {
  pending: '발송 예정',
  sending: '발송 요청 중',
  accepted: '접수 완료',
  failed: '발송 실패',
  unknown: '확인 필요',
  cancelled: '발송 취소',
};
const dateTime = (at: number) =>
  new Date(at).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
export default function CustomerMessageSettings({
  data,
  busy,
  connected,
  error,
  perform,
}: {
  data: Data;
  busy: boolean;
  connected: boolean;
  error: string;
  perform: (
    body: Record<string, unknown> & { type: string },
    message?: string,
  ) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(data.config);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [previewStage, setPreviewStage] = useState<number | 'created'>(
    'created',
  );
  useEffect(() => {
    if (!dirty) setDraft(data.config);
  }, [data.config, dirty]);
  const change = (value: Partial<Config>) => {
    setDraft({ ...draft, ...value });
    setDirty(true);
    setSaved(false);
  };
  const stale = draft.revision !== data.config.revision,
    disabled = busy || !connected;
  const preview = renderReminder(
    draft.template,
    {
      date: '2026-10-20',
      time: '18:30',
      guests: 4,
      name: '민주',
      phone: '01012345678',
      detailsToken: '0'.repeat(48),
    },
    previewStage,
  );
  return (
    <div className="customer-message-settings stack">
      {!data.connected && (
        <section className="surface stack">
          <h3>문자 발송 연결 필요</h3>
          <p>발송 업체 계정·인증된 발신번호·충전 잔액이 필요합니다.</p>
          <a
            className="text-button"
            href="https://solapi.com/"
            target="_blank"
            rel="noreferrer"
          >
            SOLAPI 가입·발신번호 등록
          </a>
          <p className="muted-caption">
            API Key·Secret은 서버에 연결합니다. 연결 전에는 고객에게 문자가
            발송되지 않습니다.
          </p>
        </section>
      )}
      <form
        className="surface stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await perform(
              { type: 'customer-message-settings', ...draft },
              '예약 문자 설정 저장',
            )
          ) {
            setDirty(false);
            setSaved(true);
          }
        }}
      >
        <div className="toggle-row">
          <div>
            <strong>자동 발송</strong>
            <p>한국시간 기준 · 발송 건별 비용 발생</p>
          </div>
          <Switch
            aria-label="예약 안내 문자 자동 발송"
            checked={draft.enabled}
            disabled={disabled || !data.connected}
            onCheckedChange={(enabled) => change({ enabled })}
          />
        </div>
        <div className="toggle-row">
          <strong>예약 등록 직후</strong>
          <span>즉시 발송</span>
        </div>
        <div className="reminder-time-grid">
          {reminderDays.map((day) => (
            <label className="field" key={day}>
              {reminderLabel(day)}
              <input
                className="input"
                type="time"
                value={draft.times[day]}
                required={draft.enabled}
                disabled={disabled}
                onChange={(e) =>
                  change({ times: { ...draft.times, [day]: e.target.value } })
                }
              />
            </label>
          ))}
        </div>
        <label className="field">
          안내 문구
          <textarea
            className="input"
            rows={3}
            maxLength={500}
            required
            disabled={disabled}
            value={draft.template}
            onChange={(e) => change({ template: e.target.value })}
          />
        </label>
        <p className="muted-caption">
          {'{예약일전체} · {예약시간} · {인원} · {예약전화} · {상세링크}'}
          <br />긴 문자는 LMS로 발송됩니다.
        </p>
        <div className="reminder-preview">
          <label className="field">
            미리보기
            <select
              className="input"
              value={previewStage}
              onChange={(e) =>
                setPreviewStage(
                  e.target.value === 'created'
                    ? 'created'
                    : Number(e.target.value),
                )
              }
            >
              {(['created', ...reminderDays] as const).map((day) => (
                <option key={day} value={day}>
                  {reminderLabel(day)}
                </option>
              ))}
            </select>
          </label>
          <p>{preview}</p>
        </div>
        <p className="muted-caption">
          등록·활성화 전에 지난 발송 시점은 건너뜁니다. 장애로 1시간 이상
          지연되거나 예약시간이 지난 안내는 발송하지 않습니다.
        </p>
        {stale && (
          <div className="info warning">
            설정이 변경됐습니다.{' '}
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setDirty(false);
                setDraft(data.config);
              }}
            >
              최신 설정 불러오기
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {saved && <p role="status">저장 완료</p>}
        <button className="primary wide" disabled={disabled || stale || !dirty}>
          {busy ? '저장 중' : '설정 저장'}
        </button>
      </form>
      <section className="surface stack">
        <h3>발송 예정</h3>
        {!data.config.enabled && (
          <p className="info warning">자동 발송이 꺼져 있습니다.</p>
        )}
        {data.upcoming.length ? (
          data.upcoming.map((item) => (
            <div className="reminder-log-row" key={item.id}>
              <div>
                <strong>
                  {item.name} · {reminderLabel(item.days)}
                </strong>
                <small>
                  {item.date} {item.time} 예약
                </small>
              </div>
              <time>{dateTime(item.dueAt)}</time>
            </div>
          ))
        ) : (
          <p className="muted-caption">발송 예정 없음</p>
        )}
      </section>
      <section className="surface stack">
        <div className="row">
          <h3>발송 내역</h3>
          <a
            className="text-button"
            href="https://console.solapi.com/"
            target="_blank"
            rel="noreferrer"
          >
            발송 업체에서 확인
          </a>
        </div>
        <p className="muted-caption">
          접수 완료는 업체가 발송 요청을 받은 상태입니다. 실제 수신 결과는
          업체에서 확인하세요.
        </p>
        {data.history.length ? (
          data.history.map((item) => (
            <div className="reminder-history" key={item.id}>
              <div className="reminder-log-row">
                <div>
                  <strong>
                    {item.name} · {reminderLabel(item.days)}
                  </strong>
                  <small>
                    {item.date} {item.time} · {item.phone}
                  </small>
                </div>
                <span className={'reminder-status ' + item.status}>
                  {statusLabels[item.status] || item.status}
                </span>
              </div>
              {item.reason && <p className="muted-caption">{item.reason}</p>}
              {item.status === 'failed' && (
                <button
                  className="secondary"
                  disabled={
                    disabled ||
                    !data.connected ||
                    (!data.config.enabled && item.days !== 'manual')
                  }
                  onClick={() =>
                    void perform(
                      {
                        type: 'customer-message-retry',
                        id: item.id,
                        attemptId: item.attemptId,
                      },
                      '재시도 예약',
                    )
                  }
                >
                  재시도
                </button>
              )}
              {item.status === 'unknown' && (
                <p className="muted-caption">
                  중복 발송 방지를 위해 자동 재시도하지 않습니다.
                </p>
              )}
            </div>
          ))
        ) : (
          <p className="muted-caption">발송 내역 없음</p>
        )}
      </section>
    </div>
  );
}
