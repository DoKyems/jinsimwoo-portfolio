'use client';
import {
  Fragment,
  memo,
  useCallback,
  useState,
  useEffect,
  useRef,
  useMemo,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Phone,
  UsersRound,
  Clock3,
  Armchair,
  DoorOpen,
  ExternalLink,
  MessageSquare,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { formatPhone } from '@/domain/accounts/accounts.mjs';
import { PhoneInput } from '../ui/input-controls';
import { Switch } from './store-switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  mobileNumber,
  renderReminder,
  defaultMessageTemplate,
} from '@/domain/customers/customer-reminders.mjs';
import {
  reservationTables,
  selectReservationTable,
} from '@/domain/reservations/reservation-tables.mjs';
import ReservationTablePicker from './reservation-table-picker';
import {
  dailyReservationView,
  reservationDayTotals,
  reservationDisplayDate,
  shiftReservationDate,
} from '@/domain/reservations/reservation-calendar.mjs';
import ReservationContactPicker from './reservation-contact-picker';
import {
  ReservationDatePicker,
  ReservationTimePicker,
} from './reservation-pickers';

type Reservation = {
  id: string;
  revision: number;
  date: string;
  time: string;
  tableId: number;
  tableIds?: number[];
  name: string;
  guests: number;
  phone: string;
  memo: string;
  smsEnabled?: boolean;
  detailsPath?: string | null;
  messageStatus?: { status: string; at: number; reason?: string | null } | null;
};
type Props = {
  tables: { id: number; active: boolean; capacity: number }[];
  onEditingChange: (value: boolean) => void;
  reservations: Reservation[];
  manager: boolean;
  busy: boolean;
  connected: boolean;
  error: string;
  now: number;
  smsReady?: boolean;
  smsConnected?: boolean;
  smsTemplate?: string;
  perform: (
    body: Record<string, unknown> & { type: string },
    message?: string,
  ) => Promise<boolean>;
};
const ReservationEntry = memo(function ReservationEntry({
  booking,
  onView,
}: {
  booking: Reservation;
  onView: (booking: Reservation) => void;
}) {
  return (
    <button
      className="reservation-entry"
      onClick={() => onView(booking)}
      aria-label={`${reservationTables(booking).join('·')}번 ${booking.time} ${booking.name} 총 ${booking.guests}명 예약 상세`}
    >
      <time>{booking.time}</time>
      <strong>{booking.name}</strong>
      <span>
        {booking.guests}
        <small>명</small>
      </span>
    </button>
  );
});

export default function ReservationBoard({
  tables,
  reservations,
  manager,
  busy,
  connected,
  error,
  now,
  smsReady,
  smsConnected,
  smsTemplate,
  perform,
  onEditingChange,
}: Props) {
  const today = reservationDisplayDate(now);
  const [browsingDate, setBrowsingDate] = useState<string | null>(null);
  const date = reservationDisplayDate(now, browsingDate);
  const setDate = (day: string) => setBrowsingDate(day === today ? null : day);
  const [selected, setSelected] = useState<Reservation | null>(null);
  const [draft, setDraft] = useState<Reservation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState('');
  const [multipleTables, setMultipleTables] = useState(false);
  const [smsRequest, setSmsRequest] = useState<{
    id: string;
    revision: number;
  } | null>(null);
  const sendingMessage = useRef(false);
  const reservationTotals = useMemo(
    () => reservationDayTotals(reservations),
    [reservations],
  );
  const reservationCounts = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(reservationTotals).map(
          ([date, totals]: [string, any]) => [date, totals.count],
        ),
      ),
    [reservationTotals],
  );
  const reservationGuests = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(reservationTotals).map(
          ([date, totals]: [string, any]) => [date, totals.guests],
        ),
      ),
    [reservationTotals],
  );
  const [customerQuery, setCustomerQuery] = useState('');
  const adding = draft?.revision === 0;
  const [remoteCustomers, setRemoteCustomers] = useState<{
    query: string;
    items: any[];
  } | null>(null);
  const [customerSearchError, setCustomerSearchError] = useState(false);
  useEffect(() => {
    if (!adding || !manager) {
      setRemoteCustomers(null);
      return;
    }
    const controller = new AbortController();
    setCustomerSearchError(false);
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(
          '/api/customers?q=' + encodeURIComponent(customerQuery),
          { cache: 'no-store', signal: controller.signal },
        );
        if (!r.ok) throw Error('search');
        const result = (await r.json()) as { customers: any[] };
        if (!Array.isArray(result.customers)) throw Error('search');
        if (!controller.signal.aborted) {
          setRemoteCustomers({ query: customerQuery, items: result.customers });
          setCustomerSearchError(false);
        }
      } catch {
        if (!controller.signal.aborted) setCustomerSearchError(true);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [adding, manager, customerQuery]);
  const suggestions =
    remoteCustomers?.query === customerQuery ? remoteCustomers.items : [];
  const customerSearchPending =
    remoteCustomers?.query !== customerQuery && !customerSearchError;
  const [expanded, setExpanded] = useState<number | null>(null);
  useEffect(() => {
    onEditingChange(!!(selected || draft || expanded !== null));
    return () => onEditingChange(false);
  }, [selected, draft, expanded, onEditingChange]);
  const disabled = busy || !connected;
  const activation = (
    tableId: number,
    bookingDate: string,
    compact = false,
  ) => {
    const table = tables.find((t) => t.id === tableId);
    if (!manager || !table || bookingDate !== today) return null;
    const setActive = (active: boolean) =>
      perform(
        { type: 'table', id: tableId, active },
        `${tableId}번 테이블 ${active ? '활성화' : '비활성화'}`,
      );
    if (compact) {
      return (
        <Switch
          className="reservation-activate"
          aria-label={`${tableId}번 테이블 활성`}
          checked={table.active}
          disabled={disabled}
          onCheckedChange={setActive}
        />
      );
    }
    return (
      <button
        className="secondary wide"
        aria-pressed={table.active}
        disabled={disabled}
        onClick={() => setActive(!table.active)}
      >
        {tableId}번 테이블 {table.active ? '비활성화' : '활성화'}
      </button>
    );
  };
  const dailyView = useMemo(
    () => dailyReservationView(reservations, date),
    [reservations, date],
  );
  const daily = dailyView.bookings as Reservation[];
  const reservationsById = useMemo(
    () => new Map(reservations.map((r) => [r.id, r])),
    [reservations],
  );
  const expandedBookings = expanded === null ? [] : dailyView.byTable[expanded];
  const selectedLive = selected ? reservationsById.get(selected.id) : undefined;
  const stale =
    !!draft?.revision &&
    reservationsById.get(draft.id)?.revision !== draft.revision;
  const add = (tableId: number, bookingDate = date) => {
    setMultipleTables(false);
    setSmsRequest(null);
    setFormError('');
    setCustomerQuery('');
    setDeleting(false);
    setSelected(null);
    setDraft({
      id: crypto.randomUUID(),
      revision: 0,
      date: bookingDate,
      time: '',
      tableId,
      tableIds: [tableId],
      name: '',
      guests: 2,
      phone: '',
      memo: '',
      smsEnabled: false,
    });
  };
  const moveDate = (days: number) => {
    setDate(shiftReservationDate(date, days));
  };
  const view = useCallback((r: Reservation) => {
    setSmsRequest(null);
    setExpanded(null);
    setSelected(r);
    setDraft(null);
    setDeleting(false);
  }, []);
  const row = (r: Reservation) => (
    <ReservationEntry key={r.id} booking={r} onView={view} />
  );
  return (
    <div className="reservation-workspace">
      <div className="reservation-datebar">
        <button
          className="icon-btn"
          aria-label="이전 날짜"
          onClick={() => moveDate(-1)}
        >
          <ChevronLeft />
        </button>
        <ReservationDatePicker
          compact
          value={date}
          today={today}
          onChange={setDate}
          counts={reservationCounts}
          guests={reservationGuests}
          onCreate={
            manager && !disabled
              ? (day) => {
                  setDate(day);
                  add(4, day);
                }
              : undefined
          }
        />
        <button
          className="icon-btn"
          aria-label="다음 날짜"
          onClick={() => moveDate(1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="reservation-summary">
        <span>
          <Clock3 aria-hidden="true" size={15} />
          <span className="sr-only">예약 </span>
          <b>{daily.length}건</b>
        </span>
        <span>
          <UsersRound aria-hidden="true" size={15} />
          <span className="sr-only">인원 </span>
          <b>{dailyView.guests}명</b>
        </span>
        <button
          className="text-button reservation-today"
          onClick={() => setBrowsingDate(null)}
          aria-label="오늘 예약 보기"
        >
          오늘
        </button>
        {manager && (
          <button
            className="reservation-quick-add"
            disabled={disabled}
            onClick={() => add(4)}
            aria-label="예약 추가"
          >
            <Plus />
            <span>예약 추가</span>
          </button>
        )}
      </div>
      <div className="reservation-grid">
        {[
          { label: 'Room', tables: [4, 3, 2, 1], icon: DoorOpen },
          { label: 'Hall', tables: [7, 8, 9], icon: Armchair },
        ].map(({ label, tables: areaTables, icon: AreaIcon }) => (
          <Fragment key={label}>
            <h3 className="reservation-area-heading">
              <AreaIcon size={17} aria-hidden="true" />
              {label}
            </h3>
            {areaTables.map((id) => {
              const bookings = dailyView.byTable[id] as Reservation[];
              return (
                <section
                  data-area={label}
                  className={
                    'reservation-card ' + (bookings.length ? 'has-booking' : '')
                  }
                  key={id}
                >
                  <div className="reservation-card-head">
                    <button
                      onClick={() => setExpanded(id)}
                      aria-label={`${id}번 예약 ${bookings.length}건 전체 보기`}
                    >
                      <b>{id}</b>
                      <span>번</span>
                      {bookings.length > 0 && (
                        <small>{bookings.length}건</small>
                      )}
                    </button>
                    {manager && (
                      <button
                        className="reservation-add"
                        disabled={disabled}
                        onClick={() => add(id)}
                        aria-label={`${id}번 예약 추가`}
                      >
                        <Plus size={18} />
                      </button>
                    )}
                  </div>
                  <div className="reservation-card-list">
                    {bookings.length ? (
                      bookings.slice(0, 2).map(row)
                    ) : (
                      <button
                        className="reservation-empty"
                        aria-label={
                          manager
                            ? `${id}번 빈 테이블에 예약 추가`
                            : `${id}번 예약 없음`
                        }
                        disabled={!manager || disabled}
                        onClick={() => add(id)}
                      >
                        예약 없음
                      </button>
                    )}
                  </div>
                  {activation(id, date, true)}
                </section>
              );
            })}
          </Fragment>
        ))}
      </div>
      <Dialog
        open={expanded !== null}
        onOpenChange={(open) => {
          if (!open) setExpanded(null);
        }}
      >
        <DialogContent className="product-dialog reservation-dialog">
          <DialogTitle>{expanded}번 예약</DialogTitle>
          <DialogDescription>
            {date} · {expandedBookings.length}건
          </DialogDescription>
          <div className="reservation-detail-list">
            {expandedBookings.map(row)}
            {!expandedBookings.length && <p className="info">예약 없음</p>}
          </div>
          {expanded !== null && activation(expanded, date)}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {manager && (
            <button
              className="primary wide"
              disabled={disabled}
              onClick={() => {
                if (expanded !== null) add(expanded);
                setExpanded(null);
              }}
            >
              <Plus size={17} /> 예약 추가
            </button>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!selected && !draft}
        onOpenChange={(open) => {
          if (!open && !busy) setSelected(null);
        }}
      >
        <DialogContent className="product-dialog reservation-dialog">
          <DialogTitle>
            {selectedLive
              ? `${reservationTables(selectedLive).join('·')}번 · ${selectedLive.name}`
              : '삭제된 예약'}
          </DialogTitle>
          <DialogDescription>
            {selectedLive
              ? `${selectedLive.date} ${selectedLive.time} · 총 ${selectedLive.guests}명`
              : '다른 기기에서 삭제했습니다.'}
          </DialogDescription>
          {selectedLive && (
            <>
              <dl className="reservation-details">
                <div>
                  <dt>전화번호</dt>
                  <dd>
                    {selectedLive.phone ? (
                      <a href={`tel:${selectedLive.phone}`}>
                        <Phone size={16} />
                        {formatPhone(selectedLive.phone)}
                      </a>
                    ) : (
                      '미입력'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>메모</dt>
                  <dd>{selectedLive.memo || '없음'}</dd>
                </div>
              </dl>
              {manager && (
                <div className="reservation-activation-list">
                  {reservationTables(selectedLive).map((id: number) => (
                    <div key={id}>{activation(id, selectedLive.date)}</div>
                  ))}
                </div>
              )}
              {selectedLive.detailsPath && (
                <a
                  className="secondary wide reservation-details-link"
                  href={selectedLive.detailsPath}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={17} />
                  고객 안내 페이지
                </a>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {manager && (
                <section className="reservation-message-actions stack">
                  {selectedLive.messageStatus && (
                    <p className="muted-caption" role="status">
                      문자{' '}
                      {(
                        {
                          pending: '발송 대기',
                          sending: '발송 요청 중',
                          accepted: '접수 완료',
                          failed: '발송 실패',
                          unknown: '결과 확인 필요',
                        } as Record<string, string>
                      )[selectedLive.messageStatus.status] ||
                        selectedLive.messageStatus.status}
                      {' · '}
                      {new Date(selectedLive.messageStatus.at).toLocaleString(
                        'ko-KR',
                        {
                          timeZone: 'Asia/Seoul',
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        },
                      )}
                      {selectedLive.messageStatus.reason && (
                        <>
                          <br />
                          {selectedLive.messageStatus.reason}
                        </>
                      )}
                    </p>
                  )}
                  {smsRequest ? (
                    <div className="reservation-sms-confirm stack">
                      <strong>
                        {selectedLive.name} · {formatPhone(selectedLive.phone)}
                      </strong>
                      <div className="reservation-sms-preview">
                        {renderReminder(
                          smsTemplate || defaultMessageTemplate,
                          {
                            ...selectedLive,
                            detailsToken: selectedLive.detailsPath
                              ?.split('/')
                              .pop(),
                          },
                          'manual',
                        )}
                      </div>
                      {selectedLive.messageStatus?.status === 'unknown' && (
                        <p className="info warning">
                          이전 발송 결과를 확인하지 못했습니다. 다시 보내면
                          중복될 수 있습니다.
                        </p>
                      )}
                      {smsRequest.revision !== selectedLive.revision && (
                        <p className="error">
                          예약이 변경됐습니다. 취소 후 다시 확인하세요.
                        </p>
                      )}
                      <div className="form-two">
                        <button
                          className="secondary"
                          disabled={busy}
                          onClick={() => setSmsRequest(null)}
                        >
                          취소
                        </button>
                        <button
                          className="primary"
                          disabled={
                            disabled ||
                            smsRequest.revision !== selectedLive.revision
                          }
                          onClick={async () => {
                            if (sendingMessage.current) return;
                            sendingMessage.current = true;
                            try {
                              if (
                                await perform(
                                  {
                                    type: 'reservation-message-send',
                                    id: selectedLive.id,
                                    revision: smsRequest.revision,
                                    requestId: smsRequest.id,
                                  },
                                  '문자 발송 요청 완료',
                                )
                              )
                                setSmsRequest(null);
                            } finally {
                              sendingMessage.current = false;
                            }
                          }}
                        >
                          {busy ? '요청 중' : '문자 보내기'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="secondary wide"
                      disabled={
                        disabled ||
                        !smsConnected ||
                        !mobileNumber(selectedLive.phone) ||
                        selectedLive.messageStatus?.status === 'sending'
                      }
                      onClick={() =>
                        setSmsRequest({
                          id: crypto.randomUUID(),
                          revision: selectedLive.revision,
                        })
                      }
                    >
                      <MessageSquare size={17} /> 문자 보내기
                    </button>
                  )}
                  {!smsConnected ? (
                    <p className="muted-caption">문자 발송 서비스 연결 필요</p>
                  ) : (
                    !mobileNumber(selectedLive.phone) && (
                      <p className="muted-caption">휴대폰 번호 입력 필요</p>
                    )
                  )}
                </section>
              )}
              {manager && (
                <button
                  className="primary wide"
                  disabled={disabled}
                  onClick={() => {
                    setFormError('');
                    setDeleting(false);
                    setSmsRequest(null);
                    setMultipleTables(
                      reservationTables(selectedLive).length > 1,
                    );
                    setDraft({ ...selectedLive });
                  }}
                >
                  예약 수정
                </button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={manager && !!draft}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setDraft(null);
            setSelected(null);
          }
        }}
      >
        <DialogContent className="product-dialog reservation-dialog">
          <DialogTitle>
            {draft?.revision ? '예약 수정' : '예약 추가'}
          </DialogTitle>
          {draft && (
            <form
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!draft.date || !draft.time) {
                  setFormError('예약 날짜와 시간을 선택하세요.');
                  return;
                }
                setFormError('');
                if (
                  await perform(
                    { type: 'reservation-save', ...draft },
                    draft.revision ? '예약 수정' : '예약 등록',
                  )
                ) {
                  setDraft(null);
                  setSelected(null);
                }
              }}
            >
              {draft.revision === 0 && (
                <section className="customer-recommendations">
                  <div className="between">
                    <strong>고객 검색</strong>
                    <ReservationContactPicker
                      disabled={disabled || stale}
                      onSelect={(contact) => {
                        setDraft((current) =>
                          current
                            ? {
                                ...current,
                                name: contact.name || current.name,
                                phone: contact.phone,
                                smsEnabled:
                                  !!smsReady && !!mobileNumber(contact.phone),
                              }
                            : null,
                        );
                        setCustomerQuery(contact.name);
                      }}
                    />
                  </div>
                  <input
                    type="search"
                    className="input"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="고객 이름 또는 전화번호"
                    aria-label="기존 예약 고객 검색"
                  />
                  <div className="customer-suggestion-list">
                    {suggestions.map((c) => (
                      <button
                        type="button"
                        key={c.key}
                        disabled={disabled || stale}
                        onClick={() => {
                          setDraft((current) =>
                            current
                              ? {
                                  ...current,
                                  name: c.name,
                                  phone: c.phone,
                                  guests: c.guests ?? current.guests,
                                  smsEnabled:
                                    !!smsReady && !!mobileNumber(c.phone),
                                }
                              : null,
                          );
                          setCustomerQuery(c.name);
                        }}
                      >
                        <span>
                          <strong>{c.name}</strong>
                          <small>
                            {formatPhone(c.phone) || '전화번호 없음'}
                          </small>
                        </span>
                        <span>
                          <b>{c.count ? `${c.count}회` : '등록 고객'}</b>
                          {c.lastDate && (
                            <small>{c.lastDate.slice(5)} 예약</small>
                          )}
                        </span>
                      </button>
                    ))}
                    {!suggestions.length && !customerSearchError && (
                      <p className="muted-caption">
                        {customerSearchPending
                          ? '손님 검색 중…'
                          : '일치하는 고객 없음 · 아래에서 직접 입력'}
                      </p>
                    )}
                    {customerSearchError && (
                      <p className="muted-caption">
                        고객 DB 검색에 실패했습니다. 이름을 다시 검색해 주세요.
                      </p>
                    )}
                  </div>
                </section>
              )}
              <fieldset
                disabled={disabled || stale}
                className="stack reservation-fields"
              >
                <div className="form-two">
                  <div className="field">
                    날짜
                    <ReservationDatePicker
                      today={today}
                      value={draft.date}
                      onChange={(date) =>
                        setDraft((current) =>
                          current ? { ...current, date } : null,
                        )
                      }
                      disabled={disabled || stale}
                      counts={reservationCounts}
                      guests={reservationGuests}
                    />
                  </div>
                  <div className="field">
                    시간
                    <ReservationTimePicker
                      value={draft.time}
                      onChange={(time) =>
                        setDraft((current) =>
                          current ? { ...current, time } : null,
                        )
                      }
                      disabled={disabled || stale}
                    />
                  </div>
                </div>
                <ReservationTablePicker
                  value={draft}
                  multiple={multipleTables}
                  disabled={disabled || stale}
                  onSelect={(id) =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            ...selectReservationTable(
                              current,
                              id,
                              multipleTables,
                            ),
                          }
                        : null,
                    )
                  }
                  onMultipleChange={(multiple) => {
                    setMultipleTables(multiple);
                    if (!multiple)
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              ...selectReservationTable(
                                current,
                                current.tableId,
                                false,
                              ),
                            }
                          : null,
                      );
                  }}
                />
                <div className="form-two">
                  <label className="field">
                    예약자명
                    <input
                      className="input"
                      autoComplete="off"
                      required
                      maxLength={40}
                      value={draft.name}
                      onChange={(e) => {
                        const name = e.target.value;
                        setDraft((current) =>
                          current ? { ...current, name } : null,
                        );
                      }}
                    />
                  </label>
                  <label className="field">
                    {multipleTables ? '총 인원' : '인원'}
                    <input
                      className="input"
                      type="number"
                      inputMode="numeric"
                      required
                      min={1}
                      max={100}
                      value={draft.guests || ''}
                      onChange={(e) => {
                        const guests = Number(e.target.value);
                        setDraft((current) =>
                          current ? { ...current, guests } : null,
                        );
                      }}
                    />
                  </label>
                </div>
                <label className="field">
                  <span>
                    전화번호 <small className="muted-caption">선택</small>
                  </span>
                  <PhoneInput
                    value={draft.phone}
                    onValueChange={(phone) =>
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              phone,
                              smsEnabled: mobileNumber(phone)
                                ? !mobileNumber(current.phone) &&
                                  current.revision === 0 &&
                                  smsReady
                                  ? true
                                  : current.smsEnabled
                                : false,
                            }
                          : null,
                      )
                    }
                    autoComplete="off"
                  />
                </label>
                <label className="reminder-toggle">
                  <Checkbox
                    checked={!!draft.smsEnabled}
                    disabled={!mobileNumber(draft.phone)}
                    onCheckedChange={(value) =>
                      setDraft((current) =>
                        current ? { ...current, smsEnabled: !!value } : null,
                      )
                    }
                  />
                  <span>
                    예약 안내 문자
                    <small>
                      등록·내용 변경 시 · 7일 전 · 전날 · 당일
                      {!smsReady ? ' · 자동 발송 설정 필요' : ''}
                    </small>
                  </span>
                </label>
                <label className="field">
                  <span>
                    메모 <small className="muted-caption">선택</small>
                  </span>
                  <textarea
                    className="input"
                    maxLength={500}
                    rows={3}
                    value={draft.memo}
                    onChange={(e) => {
                      const memo = e.target.value;
                      setDraft((current) =>
                        current ? { ...current, memo } : null,
                      );
                    }}
                  />
                </label>
              </fieldset>
              {stale && (
                <p className="error" role="alert">
                  다른 기기에서 예약을 변경했습니다. 닫고 다시 선택하세요.
                </p>
              )}
              {formError && (
                <p className="error" role="alert">
                  {formError}
                </p>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="primary wide" disabled={disabled || stale}>
                {busy
                  ? '저장 중'
                  : `${reservationTables(draft).join('·')}번 ${draft.revision ? '수정하기' : '예약 추가'}`}
              </button>
              {!!draft.revision && draft.smsEnabled && smsReady && (
                <p className="muted-caption">
                  내용 변경 시 문자 1회 발송 · 테이블·메모 변경 제외
                </p>
              )}
              {draft.revision > 0 &&
                (deleting ? (
                  <div className="stack">
                    <p className="info warning">
                      {draft.name} · {draft.time} 예약을 삭제할까요?
                    </p>
                    <button
                      className="secondary danger wide"
                      type="button"
                      disabled={disabled || stale}
                      onClick={async () => {
                        if (
                          await perform(
                            {
                              type: 'reservation-remove',
                              id: draft.id,
                              revision: draft.revision,
                            },
                            '예약 삭제',
                          )
                        ) {
                          setDraft(null);
                          setSelected(null);
                        }
                      }}
                    >
                      예약 삭제 확인
                    </button>
                  </div>
                ) : (
                  <button
                    className="text-button danger"
                    type="button"
                    disabled={disabled || stale}
                    onClick={() => setDeleting(true)}
                  >
                    예약 삭제
                  </button>
                ))}
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
