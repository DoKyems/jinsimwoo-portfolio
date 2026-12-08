'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  FileDown,
  Eye,
  EyeOff,
  ChevronRight,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { formatPhone } from '@/domain/accounts/accounts.mjs';
import { userRoleLabel } from '@/domain/accounts/access.mjs';
import { DOCUMENT_KINDS, DOCUMENT_LABELS } from '@/domain/accounts/employment.mjs';
import { saveDeviceFile } from '@/lib/device-files';
import EmploymentFields from './employment-fields';
import BrandLoading from '../ui/brand-loading';
import StaffSections from './staff-sections';
import { PhoneInput } from '../ui/input-controls';

export default function EmployeeInformation({
  self = false,
  privateAccess,
  onEditingChange = () => {},
  onSaved,
}: {
  self?: boolean;
  privateAccess: boolean;
  onEditingChange?: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const [people, setPeople] = useState<any[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [query, setQuery] = useState('');
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState('');
  const [resident, setResident] = useState<{
      userId: string;
      value: string;
    } | null>(null),
    [phone, setPhone] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const controller = useRef<AbortController | null>(null),
    openedFrom = useRef<HTMLButtonElement | null>(null),
    revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = self
    ? people[0]
    : people.find((person) => person.id === selected);
  const revealed = resident?.userId === current?.id ? resident?.value : '';
  const load = async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/employees${self ? '?self=1' : ''}`, {
        cache: 'no-store',
        signal: request.signal,
      });
      const result: any = await response.json();
      if (!response.ok) throw Error(result.error);
      if (request.signal.aborted) return;
      setPeople(result.employees);
      if (self) setPhone(result.employees[0]?.phone || '');
    } catch (e) {
      if (!request.signal.aborted)
        setError(
          e instanceof Error ? e.message : '직원 정보를 불러오지 못했습니다.',
        );
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [self]);
  useEffect(() => {
    onEditingChange(self || !!selected);
    return () => onEditingChange(false);
  }, [self, selected, onEditingChange]);
  useEffect(() => {
    setResident(null);
    setConfirmDelete(false);
    const hide = () => {
      if (document.visibilityState !== 'visible') setResident(null);
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      if (revealTimer.current) clearTimeout(revealTimer.current);
    };
  }, [selected]);
  const reveal = async () => {
    if (revealed) {
      setResident(null);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'reveal', userId: current.id }),
      });
      const result: any = await response.json();
      if (!response.ok) throw Error(result.error);
      if (document.visibilityState === 'visible')
        setResident({
          userId: current.id,
          value: result.residentNumber.replace(/^(\d{6})(\d{7})$/, '$1-$2'),
        });
      if (revealTimer.current) clearTimeout(revealTimer.current);
      revealTimer.current = setTimeout(() => setResident(null), 30000);
    } catch (e) {
      setError(e instanceof Error ? e.message : '조회하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  const download = async (kind: string) => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        `/api/employees?userId=${encodeURIComponent(current.id)}&document=${kind}${self ? '&self=1' : ''}`,
        { cache: 'no-store' },
      );
      if (!response.ok) {
        const result: any = await response.json();
        throw Error(result.error);
      }
      await saveDeviceFile(await response.blob(), current.documents[kind].name);
    } catch (e) {
      setError(e instanceof Error ? e.message : '서류를 불러오지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    form.set('phone', phone);
    form.set('revision', current?.revision || '');
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const response = await fetch('/api/employees', {
        method: 'POST',
        body: form,
      });
      const result: any = await response.json();
      if (!response.ok) throw Error(result.error);
      await load();
      setSaved('직원 정보 저장 완료');
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'delete',
          userId: current.id,
          revision: current.revision,
        }),
      });
      const result: any = await response.json();
      if (!response.ok) throw Error(result.error);
      setSelected(null);
      setResident(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  const errorMessage = error && (
    <div className="error" role="alert">
      {error}
    </div>
  );
  if (self)
    return (
      <section className="surface employee-self">
        {loading ? (
          <BrandLoading />
        ) : (
          current && (
            <form key={current.revision} onSubmit={save}>
              <label className="field">
                전화번호
                <PhoneInput
                  value={phone}
                  onValueChange={setPhone}
                  placeholder={
                    current.hasPhone ? '변경할 때만 입력' : '010-0000-0000'
                  }
                  required={!current.hasPhone && !current.phone}
                  disabled={busy}
                />
              </label>
              {phone.replace(/\D/g, '') !==
                (current.phone || '').replace(/\D/g, '') && (
                <label className="field">
                  현재 비밀번호
                  <input
                    name="currentPassword"
                    type="password"
                    autoComplete="current-password"
                    maxLength={128}
                    required
                    disabled={busy}
                  />
                </label>
              )}
              <EmploymentFields record={current} disabled={busy} />
              {errorMessage}
              {saved && (
                <p className="info" role="status">
                  {saved}
                </p>
              )}
              <button className="primary wide" disabled={busy}>
                {busy ? '저장 중' : '저장'}
              </button>
            </form>
          )
        )}
        {!current && errorMessage}
        {!current && !loading && (
          <button className="secondary" onClick={() => void load()}>
            다시 불러오기
          </button>
        )}
      </section>
    );

  return (
    <section className="employee-directory">
      <div className="employee-directory-toolbar">
        <label className="search-field">
          <Search size={18} />
          <input
            aria-label="직원 검색"
            placeholder={privateAccess ? '이름·전화번호 검색' : '이름 검색'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          className="icon-btn"
          aria-label="직원 정보 새로고침"
          disabled={loading || busy}
          onClick={() => void load()}
        >
          <RefreshCw size={19} />
        </button>
      </div>
      {!selected && errorMessage}
      <div className="employee-directory-list" aria-busy={loading}>
        {loading ? (
          <BrandLoading />
        ) : (
          <StaffSections people={people} query={query}>
            {(person) => (
              <button
                type="button"
                key={person.id}
                className="employee-information-row"
                aria-haspopup="dialog"
                aria-label={`${person.name} 직원 정보`}
                onClick={(event) => {
                  openedFrom.current = event.currentTarget;
                  setError('');
                  setSelected(person.id);
                }}
              >
                <span className="employee-information-name">
                  <strong>{person.name}</strong>
                  <small>
                    {userRoleLabel(person)}
                    {person.disabled ? ' · 비활성' : ''}
                  </small>
                  <ChevronRight size={18} />
                </span>
                {privateAccess && (
                  <span className="employee-information-data">
                    <span>
                      <small>전화번호</small>
                      <b>{formatPhone(person.phone) || '미등록'}</b>
                    </span>
                    <span>
                      <small>주민등록번호</small>
                      <b>{person.residentMasked || '미등록'}</b>
                    </span>
                    <span>
                      <small>급여 계좌</small>
                      <b>
                        {person.bank
                          ? `${person.bank} ${person.accountNumber}`
                          : '미등록'}
                      </b>
                    </span>
                  </span>
                )}
              </button>
            )}
          </StaffSections>
        )}
      </div>
      <Dialog
        open={!!current}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            setResident(null);
          }
        }}
      >
        <DialogContent
          className="employee-information-dialog"
          finalFocus={openedFrom}
        >
          <DialogTitle>{current?.name} · 직원 정보</DialogTitle>
          <DialogDescription className="sr-only">
            {privateAccess
              ? '직책, 계정 상태, 개인정보와 제출 서류'
              : '직책과 계정 상태'}
          </DialogDescription>
          {current && (
            <dl className="employee-details">
              <div>
                <dt>직책</dt>
                <dd>{userRoleLabel(current)}</dd>
              </div>
              <div>
                <dt>계정 상태</dt>
                <dd>{current.disabled ? '비활성' : '활성'}</dd>
              </div>
            </dl>
          )}
          {current && privateAccess && (
            <>
              <dl className="employee-details">
                <div>
                  <dt>전화번호</dt>
                  <dd>
                    {current.phone ? (
                      <a href={`tel:${current.phone}`}>
                        {formatPhone(current.phone)}
                      </a>
                    ) : (
                      '미등록'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>주민등록번호</dt>
                  <dd>
                    {revealed || current.residentMasked || '미등록'}
                    {current.residentMasked && (
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={busy}
                        onClick={() => void reveal()}
                        aria-label={
                          revealed ? '주민번호 숨기기' : '주민번호 확인'
                        }
                      >
                        {revealed ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>급여 계좌</dt>
                  <dd>
                    {current.bank || '미등록'}
                    <br />
                    {current.accountNumber}
                  </dd>
                </div>
                <div>
                  <dt>주소</dt>
                  <dd>{current.address || '미등록'}</dd>
                </div>
              </dl>
              <div className="employee-document-actions">
                {DOCUMENT_KINDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="secondary"
                    disabled={busy || !current.documents?.[kind]}
                    onClick={() => void download(kind)}
                  >
                    <FileDown size={18} />
                    {DOCUMENT_LABELS[kind]}
                    {!current.documents?.[kind] && ' 미등록'}
                  </button>
                ))}
              </div>
              {current.consent && (
                <p className="muted-caption">
                  정보·건강정보 동의{' '}
                  {new Date(current.consent.at).toLocaleDateString('ko-KR', {
                    timeZone: 'Asia/Seoul',
                  })}
                </p>
              )}
              {current.submitted &&
                current.canDelete &&
                (confirmDelete ? (
                  <div className="stack">
                    <p>
                      직원 정보와 제출 서류를 삭제할까요? 가입 계정과 근무
                      기록은 유지됩니다.
                    </p>
                    <div className="row">
                      <button
                        className="secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDelete(false)}
                      >
                        취소
                      </button>
                      <button
                        className="danger"
                        type="button"
                        disabled={busy}
                        onClick={() => void remove()}
                      >
                        정보·서류 삭제
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    정보·서류 삭제
                  </button>
                ))}
              {errorMessage}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
