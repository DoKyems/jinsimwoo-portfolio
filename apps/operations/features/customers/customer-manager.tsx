'use client';
import BrandLoading from '../ui/brand-loading';
import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  RefreshCw,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { PhoneInput } from '../ui/input-controls';
import { formatPhoneInput } from '@/domain/platform/phone-input.mjs';
import './customer-manager.css';

type Customer = {
  id: string;
  name: string;
  phone: string;
  memo: string;
  revision: number;
  deletedAt: number | null;
  count: number;
  lastDate: string | null;
};
type Detail = Customer & {
  reservations: {
    id: string;
    date: string;
    time: string;
    guests: number;
    tableIds: number[];
  }[];
};
type Directory = {
  customers: Customer[];
  total: number;
  page: number;
  pages: number;
  counts: { active: number; deleted: number };
};
type Draft = { name: string; phone: string; memo: string };
type Cleanup = {
  fingerprint: string;
  before: number;
  withoutPhone: number;
  duplicates: number;
  total: number;
  remaining: number;
};
const emptyDraft = { name: '', phone: '', memo: '' };
const message = (e: unknown) =>
  e instanceof Error ? e.message : '연결 상태를 확인하고 다시 시도하세요.';
const phone = (value: string) =>
  formatPhoneInput(value, false) || '전화번호 없음';
const dateLabel = (value: string) => value.replaceAll('-', '.');
async function request<T = Customer>(
  query: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch('/api/customers' + query, {
    cache: 'no-store',
    ...options,
  });
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok)
    throw Error(result.error || '손님 정보를 불러오지 못했습니다.');
  return result;
}

export default function CustomerManager() {
  const [query, setQuery] = useState(''),
    [page, setPage] = useState(1),
    [sort, setSort] = useState('name');
  const [deleted, setDeleted] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<Directory | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<string | null>(null),
    [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null),
    [draft, setDraft] = useState<Draft>(emptyDraft);
  const [detailLoading, setDetailLoading] = useState(false),
    [detailRefresh, setDetailRefresh] = useState(0),
    [detailError, setDetailError] = useState('');
  const [busy, setBusy] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false);
  const lock = useRef(false);
  const [cleanupOpen, setCleanupOpen] = useState(false),
    [cleanup, setCleanup] = useState<Cleanup | null>(null),
    [cleanupError, setCleanupError] = useState(''),
    [cleanupLoading, setCleanupLoading] = useState(false),
    [cleanupRefresh, setCleanupRefresh] = useState(0);

  useEffect(() => {
    if (!cleanupOpen) return;
    const controller = new AbortController();
    setCleanup(null);
    setCleanupError('');
    setCleanupLoading(true);
    void request<Cleanup>('?view=cleanup', { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCleanup(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setCleanupError(message(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setCleanupLoading(false);
      });
    return () => controller.abort();
  }, [cleanupOpen, cleanupRefresh]);

  async function applyCleanup() {
    if (!cleanup || !cleanup.total || lock.current) return;
    lock.current = true;
    setBusy(true);
    setCleanupError('');
    try {
      const result = await request<Cleanup & { deleted: number }>('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'cleanup',
          fingerprint: cleanup.fingerprint,
        }),
      });
      setCleanupOpen(false);
      setDeleted(false);
      setQuery('');
      setPage(1);
      setRefresh((v) => v + 1);
      setNotice(
        `중복 ${result.duplicates}건 · 전화번호 없음 ${result.withoutPhone}건 삭제했습니다. 손님 ${result.remaining.toLocaleString()}건이 남았습니다.`,
      );
    } catch (e) {
      setCleanup(null);
      setCleanupError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams({
            view: 'manage',
            q: query,
            page: String(page),
            sort,
            deleted: String(deleted),
          });
          const result = await request<Directory>('?' + params, {
            signal: controller.signal,
          });
          if (!controller.signal.aborted) setData(result);
        } catch (e) {
          if (!controller.signal.aborted) setError(message(e));
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      query ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, page, sort, deleted, refresh]);

  useEffect(() => {
    if (!selected || creating) return;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError('');
    void request<Detail>('?id=' + encodeURIComponent(selected), {
      signal: controller.signal,
    })
      .then((result: Detail) => {
        if (!controller.signal.aborted) {
          setDetail(result);
          setDraft({
            name: result.name,
            phone: result.phone,
            memo: result.memo,
          });
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setDetailError(message(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selected, creating, detailRefresh]);

  function open(customer?: Customer) {
    setCreating(!customer);
    setSelected(customer?.id || crypto.randomUUID());
    setDetail(null);
    setDraft(emptyDraft);
    setDetailError('');
    setNotice('');
    setConfirmDelete(false);
    setDetailLoading(!!customer);
  }
  async function save(type: 'create' | 'update' | 'delete' | 'restore') {
    if (!selected || lock.current) return;
    lock.current = true;
    setBusy(true);
    setDetailError('');
    try {
      await request('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          id: selected,
          revision: detail?.revision,
          ...draft,
        }),
      });
      setConfirmDelete(false);
      setSelected(null);
      setRefresh((v) => v + 1);
      setNotice(
        type === 'delete'
          ? '삭제했습니다. 삭제 목록에서 복원할 수 있습니다.'
          : type === 'restore'
            ? '복원했습니다.'
            : '저장했습니다.',
      );
    } catch (e) {
      setDetailError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const dirty =
    creating ||
    (!!detail &&
      (draft.name !== detail.name ||
        phone(draft.phone) !== phone(detail.phone) ||
        draft.memo !== detail.memo));
  const isDeleted = detail?.deletedAt != null;
  return (
    <section className="customer-manager">
      <div className="customer-directory-heading">
        <div className="customer-directory-tabs" aria-label="손님 목록">
          <button
            type="button"
            aria-pressed={!deleted}
            onClick={() => {
              setDeleted(false);
              setPage(1);
            }}
          >
            {'손님'}{' '}
            {data && <span>{data.counts.active.toLocaleString()}</span>}
          </button>
          <button
            type="button"
            aria-pressed={deleted}
            onClick={() => {
              setDeleted(true);
              setPage(1);
            }}
          >
            삭제 목록{' '}
            {data && data.counts.deleted > 0 && (
              <span>{data.counts.deleted.toLocaleString()}</span>
            )}
          </button>
        </div>
        <button
          type="button"
          className="primary customer-add"
          onClick={() => open()}
        >
          <Plus size={17} aria-hidden="true" />
          손님 추가
        </button>
      </div>
      <div className="customer-directory-tools">
        <label className="customer-directory-search">
          <Search size={18} aria-hidden="true" />
          <input
            className="input"
            type="search"
            aria-label="손님 검색"
            placeholder="이름, 전화번호, 메모 검색"
            maxLength={100}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          className="input"
          aria-label="손님 정렬"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPage(1);
          }}
        >
          <option value="name">이름순</option>
          <option value="recent">최근 예약순</option>
        </select>
        <button
          type="button"
          className="secondary customer-refresh"
          aria-label="목록 새로고침"
          disabled={loading}
          onClick={() => setRefresh((v) => v + 1)}
        >
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        className="secondary customer-cleanup"
        disabled={busy}
        onClick={() => setCleanupOpen(true)}
      >
        중복·연락처 없는 손님 정리
      </button>
      {!!notice && (
        <p className="customer-notice" role="status">
          {notice}
        </p>
      )}
      {error ? (
        <div className="customer-empty" role="alert">
          <p>{error}</p>
          <button
            className="secondary"
            onClick={() => setRefresh((v) => v + 1)}
          >
            다시 불러오기
          </button>
        </div>
      ) : (
        <>
          <div className="customer-list-meta" aria-live="polite">
            <span>
              {loading
                ? <BrandLoading size="inline" />
                : `${data?.total.toLocaleString() || 0}명`}
            </span>
            {!loading && data && data.pages > 1 && (
              <span>
                {data.page} / {data.pages} 페이지
              </span>
            )}
          </div>
          <div className="customer-directory-list" aria-busy={loading}>
            {data?.customers.map((customer) => (
              <button
                type="button"
                className="customer-directory-row"
                key={customer.id}
                disabled={loading}
                onClick={() => open(customer)}
              >
                <span className="customer-directory-person">
                  <strong>{customer.name}</strong>
                  <span>{phone(customer.phone)}</span>
                  {customer.memo && <small>{customer.memo}</small>}
                </span>
                <span className="customer-directory-history">
                  <b>
                    {customer.count
                      ? `예약 ${customer.count}건`
                      : '예약 기록 없음'}
                  </b>
                  {customer.lastDate && (
                    <small>{dateLabel(customer.lastDate)}</small>
                  )}
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            ))}
            {!loading && !data?.customers.length && (
              <p className="customer-empty">
                {query
                  ? '검색 결과가 없습니다.'
                  : deleted
                    ? '삭제한 손님이 없습니다.'
                    : '등록된 손님이 없습니다.'}
              </p>
            )}
          </div>
          {!!data && data.pages > 1 && (
            <nav className="customer-pagination" aria-label="손님 목록 페이지">
              <button
                className="secondary"
                aria-label="이전 페이지"
                disabled={loading || data.page <= 1}
                onClick={() => setPage(data.page - 1)}
              >
                <ChevronLeft size={18} />
                이전
              </button>
              <span>
                {data.page} / {data.pages}
              </span>
              <button
                className="secondary"
                aria-label="다음 페이지"
                disabled={loading || data.page >= data.pages}
                onClick={() => setPage(data.page + 1)}
              >
                다음
                <ChevronRight size={18} />
              </button>
            </nav>
          )}
        </>
      )}
      <AlertDialog
        open={cleanupOpen}
        onOpenChange={(value) => {
          if (!busy) setCleanupOpen(value);
        }}
      >
        <AlertDialogContent className="product-dialog customer-delete-dialog">
          <AlertDialogTitle>손님 목록 정리</AlertDialogTitle>
          <AlertDialogDescription>
            전화번호 없는 기록을 삭제하고, 같은 이름은 연락처가 있는 추천
            1순위만 남깁니다. 다른 사람이어도 이름이 같으면 정리됩니다. 기존
            예약은 유지되며 삭제 목록에서 복원할 수 있습니다.
          </AlertDialogDescription>
          {cleanupLoading && <BrandLoading />}
          {cleanup && (
            <dl className="customer-cleanup-summary">
              <div>
                <dt>중복 이름</dt>
                <dd>{cleanup.duplicates.toLocaleString()}건 삭제</dd>
              </div>
              <div>
                <dt>전화번호 없음</dt>
                <dd>{cleanup.withoutPhone.toLocaleString()}건 삭제</dd>
              </div>
              <div>
                <dt>정리 후</dt>
                <dd>{cleanup.remaining.toLocaleString()}건</dd>
              </div>
            </dl>
          )}
          {!!cleanup && !cleanup.total && (
            <p role="status">정리할 기록이 없습니다.</p>
          )}
          {cleanupError && (
            <div className="customer-error" role="alert">
              <p>{cleanupError}</p>
              <button
                className="secondary"
                disabled={busy || cleanupLoading}
                onClick={() => setCleanupRefresh((v) => v + 1)}
              >
                다시 확인
              </button>
            </div>
          )}
          <div className="customer-delete-actions">
            <AlertDialogCancel className="secondary" disabled={busy}>
              닫기
            </AlertDialogCancel>
            <button
              type="button"
              className="primary danger"
              disabled={busy || cleanupLoading || !cleanup?.total}
              onClick={() => void applyCleanup()}
            >
              {busy
                ? '정리 중…'
                : cleanup?.total
                  ? `${cleanup.total.toLocaleString()}건 정리`
                  : '정리'}
            </button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={selected !== null}
        onOpenChange={(value) => {
          if (!value && !busy) {
            setSelected(null);
            setConfirmDelete(false);
          }
        }}
      >
        <DialogContent className="product-dialog customer-detail-dialog">
          <DialogTitle>
            {creating ? '손님 추가' : isDeleted ? '삭제한 손님' : '손님 정보'}
          </DialogTitle>
          <DialogDescription className="sr-only">
            손님 연락처와 메모, 예약 기록을 관리합니다.
          </DialogDescription>
          {detailLoading ? (
            <BrandLoading />
          ) : (
            <>
              {detailError && (
                <div role="alert" className="customer-error">
                  <p>{detailError}</p>
                  {!creating && !confirmDelete && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => setDetailRefresh((v) => v + 1)}
                    >
                      새로 불러오기
                    </button>
                  )}
                </div>
              )}
              {(creating || detail) && (
                <form
                  className="customer-detail-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save(creating ? 'create' : 'update');
                  }}
                >
                  <fieldset
                    className="customer-detail-fields"
                    disabled={busy || isDeleted}
                  >
                    <label className="field">
                      이름
                      <input
                        className="input"
                        value={draft.name}
                        maxLength={100}
                        required
                        autoComplete="off"
                        onChange={(e) =>
                          setDraft({ ...draft, name: e.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      전화번호
                      <PhoneInput
                        className="input"
                        value={draft.phone}
                        autoComplete="off"
                        onValueChange={(value) =>
                          setDraft((d) => ({ ...d, phone: value }))
                        }
                      />
                    </label>
                    <label className="field">
                      메모
                      <textarea
                        className="input"
                        value={draft.memo}
                        maxLength={500}
                        rows={3}
                        placeholder="알레르기, 선호 좌석 등"
                        onChange={(e) =>
                          setDraft({ ...draft, memo: e.target.value })
                        }
                      />
                    </label>
                  </fieldset>
                  {!creating && (
                    <p className="customer-field-note">
                      {isDeleted
                        ? '복원하면 예약 추천과 전체 문자 대상에 다시 포함됩니다.'
                        : '정보 수정은 기존 예약에 반영되지 않습니다.'}
                    </p>
                  )}
                  <div className="customer-detail-actions">
                    {!creating && !isDeleted && (
                      <button
                        type="button"
                        className="secondary customer-delete"
                        disabled={busy}
                        onClick={() => {
                          setDetailError('');
                          setConfirmDelete(true);
                        }}
                      >
                        <Trash2 size={17} aria-hidden="true" />
                        삭제
                      </button>
                    )}
                    {isDeleted ? (
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => void save('restore')}
                      >
                        <RotateCcw size={17} aria-hidden="true" />
                        {busy ? '복원 중…' : '복원'}
                      </button>
                    ) : (
                      <button
                        type="submit"
                        className="primary"
                        disabled={busy || !dirty || !draft.name.trim()}
                      >
                        {busy ? '저장 중…' : '저장'}
                      </button>
                    )}
                  </div>
                  {!creating && detail && (
                    <section className="customer-reservation-history">
                      <h3>
                        예약 기록 <span>{detail.count}건</span>
                      </h3>
                      {detail.reservations.length ? (
                        <ol>
                          {detail.reservations.map((r) => (
                            <li key={r.id}>
                              <span>
                                <strong>{dateLabel(r.date)}</strong>
                                <small>{r.time}</small>
                              </span>
                              <span>
                                <strong>{r.guests}명</strong>
                                <small>
                                  {r.tableIds.filter(Boolean).join('·')}번
                                </small>
                              </span>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="customer-field-note">
                          예약 기록이 없습니다.
                        </p>
                      )}
                      {detail.count > 30 && (
                        <p className="customer-field-note">최근 30건 표시</p>
                      )}
                    </section>
                  )}
                </form>
              )}
            </>
          )}
          <AlertDialog
            open={confirmDelete}
            onOpenChange={(value) => {
              if (!busy) setConfirmDelete(value);
            }}
          >
            <AlertDialogContent className="product-dialog customer-delete-dialog">
              <AlertDialogTitle>
                {detail?.name}님을 삭제할까요?
              </AlertDialogTitle>
              <AlertDialogDescription>
                추천 목록과 전체 문자 대상에서 제외됩니다. 기존 예약과 예약 안내
                문자는 유지되며, 삭제 목록에서 복원할 수 있습니다.
              </AlertDialogDescription>
              {detailError && (
                <p role="alert" className="customer-error">
                  {detailError}
                </p>
              )}
              <div className="customer-delete-actions">
                <AlertDialogCancel className="secondary" disabled={busy}>
                  취소
                </AlertDialogCancel>
                <button
                  type="button"
                  className="primary danger"
                  disabled={busy}
                  onClick={() => void save('delete')}
                >
                  {busy ? '삭제 중…' : '삭제'}
                </button>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </DialogContent>
      </Dialog>
    </section>
  );
}
