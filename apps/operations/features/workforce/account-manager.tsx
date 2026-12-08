'use client';
import { useRef, useState } from 'react';
import {
  Search,
  ChevronRight,
  ChevronDown,
  Phone,
  KeyRound,
  Shield,
  UserRoundX,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { formatPhone } from '@/domain/accounts/accounts.mjs';
import { PhoneInput, PasswordInput } from '../ui/input-controls';
import WorkRecords from '../attendance/work-records';
import StaffSections from './staff-sections';
import { roleLabels, userRoleLabel } from '@/domain/accounts/access.mjs';

const roles: Record<string, string> = roleLabels;
export default function AccountManager({
  data,
  busy,
  error,
  perform,
}: {
  data: any;
  busy: boolean;
  error: string;
  perform: (body: any, message?: string) => Promise<boolean>;
}) {
  const [query, setQuery] = useState(''),
    [selected, setSelected] = useState<any>(null),
    [mode, setMode] = useState('profile'),
    [password, setPassword] = useState(''),
    [localError, setLocalError] = useState('');

  const titleRef = useRef<HTMLHeadingElement>(null);
  const privateAccess = data.user.role === 'owner';
  const current = selected && data.users.find((u: any) => u.id === selected.id);
  const open = (u: any) => {
    setSelected({ ...u });
    setMode('profile');
    setPassword('');
    setLocalError('');
  };
  const submit = async (body: any, message: string) => {
    setLocalError('');
    if (await perform(body, message)) {
      setSelected(null);
      setPassword('');
    }
  };
  return (
    <div className="account-manager stack">
      <p className="account-total">
        가입 직원{' '}
        {
          data.users.filter(
            (u: any) =>
              !u.disabled && u.role !== 'owner' && u.role !== 'tablet',
          ).length
        }
        명
      </p>
      <div className="account-toolbar">
        <label className="account-search">
          <Search size={18} />
          <input
            aria-label={privateAccess ? '이름 또는 전화번호 검색' : '이름 검색'}
            type="search"
            placeholder={privateAccess ? '이름 · 전화번호 검색' : '이름 검색'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <StaffSections people={data.users} query={query}>
        {(u: any) => (
          <button className="account-card" key={u.id} onClick={() => open(u)}>
            <div className="account-card-main">
              <strong>{u.name}</strong>
              <span className="badge">
                {u.disabled ? '비활성' : userRoleLabel(u)}
              </span>
            </div>
            <div className="account-card-phone">
              {privateAccess && <><Phone size={14} /><span>{formatPhone(u.phone) || '전화번호 미등록'}</span></>}
              <ChevronRight size={18} />
            </div>
          </button>
        )}
      </StaffSections>
      <details className="surface account-history">
        <summary>변경 기록</summary>
        <div className="stack top-space">
          {data.accountAudit?.length ? (
            data.accountAudit.map((entry: any) => (
              <div className="account-log" key={entry.id}>
                <div>
                  <strong>{entry.name}</strong> · {entry.action}
                  <small>{entry.actorName}</small>
                </div>
                <time>
                  {new Date(entry.at).toLocaleString('ko-KR', {
                    timeZone: 'Asia/Seoul',
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </time>
              </div>
            ))
          ) : (
            <p className="muted-caption">기록 없음</p>
          )}
        </div>
      </details>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            setPassword('');
          }
        }}
      >
        <DialogContent
          className="product-dialog account-dialog"
          initialFocus={titleRef}
        >
          <div className="account-dialog-heading">
            <span className="account-avatar" aria-hidden="true">
              {selected?.name?.slice(0, 1)}
            </span>
            <div>
              <DialogTitle ref={titleRef} tabIndex={-1}>
                {mode === 'reset'
                  ? '비밀번호 재설정'
                  : mode === 'status'
                    ? '계정 ' + (selected?.disabled ? '활성화' : '비활성화')
                    : mode === 'role'
                      ? '등급 변경'
                      : selected?.name || '직원 관리'}
              </DialogTitle>
              <DialogDescription>
                {selected ? userRoleLabel(current || selected) : ''}
                {current?.canEdit ? '' : ' · 조회만 가능'}
              </DialogDescription>
            </div>
          </div>
          {selected && (
            <form
              className="stack account-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (mode === 'profile')
                  await submit(
                    {
                      type: 'update-account',
                      userId: selected.id,
                      name: selected.name,
                      ...(privateAccess ? { phone: selected.phone } : {}),
                      updatedAt: selected.updatedAt,
                    },
                    '직원 정보 저장',
                  );
                else if (mode === 'reset') {
                  if (password.length < 8) {
                    setLocalError('비밀번호는 8자 이상입니다.');
                    return;
                  }
                  await submit(
                    { type: 'reset-password', userId: selected.id, password },
                    '비밀번호 재설정 완료',
                  );
                } else if (mode === 'status')
                  await submit(
                    {
                      type: 'account-status',
                      userId: selected.id,
                      disabled: !selected.disabled,
                      updatedAt: selected.updatedAt,
                    },
                    '계정 상태 변경',
                  );
                else
                  await submit(
                    {
                      type: 'set-role',
                      userId: selected.id,
                      role: selected.role,
                      updatedAt: selected.updatedAt,
                    },
                    '등급 변경 완료',
                  );
              }}
            >
              {mode === 'profile' ? (
                <>
                  <label className="field">
                    이름
                    <input
                      value={selected.name}
                      onChange={(e) =>
                        setSelected({ ...selected, name: e.target.value })
                      }
                      required
                      maxLength={40}
                      readOnly={!current?.canEdit}
                    />
                  </label>
                  {privateAccess && <label className="field">
                    전화번호
                    <PhoneInput
                      value={selected.phone}
                      onValueChange={(phone) =>
                        setSelected({ ...selected, phone })
                      }
                      placeholder="010-0000-0000"
                      readOnly={!current?.canEdit}
                      disabled={busy}
                    />
                  </label>}
                  {privateAccess && !selected.phone && (
                    <p className="muted-caption">
                      전화번호를 등록해야 비밀번호 찾기를 사용할 수 있습니다.
                    </p>
                  )}
                  {current?.canEdit && (
                    <button className="primary wide" disabled={busy}>
                      저장
                    </button>
                  )}
                  <div className="account-actions">
                    {current?.canReset && (
                      <button
                        className="account-action"
                        type="button"
                        disabled={busy}
                        onClick={() => setMode('reset')}
                      >
                        <KeyRound size={18} />
                        <span>비밀번호 재설정</span>
                        <ChevronRight size={17} />
                      </button>
                    )}
                    {current?.assignableRoles?.length > 0 && (
                      <button
                        className="account-action"
                        type="button"
                        disabled={busy}
                        onClick={() => setMode('role')}
                      >
                        <Shield size={18} />
                        <span>등급 변경</span>
                        <ChevronRight size={17} />
                      </button>
                    )}
                    {current?.canDisable && (
                      <button
                        className="account-action danger"
                        type="button"
                        disabled={busy}
                        onClick={() => setMode('status')}
                      >
                        <UserRoundX size={18} />
                        <span>
                          계정 {selected.disabled ? '활성화' : '비활성화'}
                        </span>
                        <ChevronRight size={17} />
                      </button>
                    )}
                  </div>
                  <details className="account-work-records" key={selected.id}>
                    <summary>
                      근무 기록
                      <ChevronDown size={18} />
                    </summary>
                    <WorkRecords userId={selected.id} showHeading={false} />
                  </details>
                </>
              ) : mode === 'reset' ? (
                <>
                  <p>{selected.name}</p>
                  <label className="field">
                    새 비밀번호
                    <PasswordInput
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      maxLength={128}
                    />
                  </label>
                  <p className="muted-caption">
                    8자 이상. 변경하면 기존 기기에서 로그아웃됩니다.
                  </p>
                  <button className="primary wide" disabled={busy}>
                    재설정
                  </button>
                </>
              ) : mode === 'status' ? (
                <>
                  <p>
                    {selected.name} 계정을{' '}
                    {selected.disabled ? '활성화' : '비활성화'}합니다.
                  </p>
                  <p className="muted-caption">
                    {selected.disabled
                      ? '로그인을 다시 허용합니다.'
                      : '로그인이 차단되고 기존 기기에서 로그아웃됩니다. 직원 정보는 보관됩니다.'}
                  </p>
                  <button className="primary wide" disabled={busy}>
                    {selected.disabled ? '활성화' : '비활성화'}
                  </button>
                </>
              ) : (
                <>
                  <div
                    className="role-choices"
                    role="group"
                    aria-label="직원 등급"
                  >
                    {(current?.assignableRoles || []).map((role: string) => (
                      <button
                        type="button"
                        key={role}
                        className={
                          'choice' + (selected.role === role ? ' selected' : '')
                        }
                        aria-pressed={selected.role === role}
                        onClick={() => setSelected({ ...selected, role })}
                      >
                        {roles[role]}
                      </button>
                    ))}
                  </div>
                  <button className="primary wide" disabled={busy}>
                    확인
                  </button>
                </>
              )}
              {(localError || error) && (
                <div className="error" role="alert">
                  {localError || error}
                </div>
              )}
              {mode !== 'profile' && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setMode('profile');
                    setPassword('');
                  }}
                >
                  돌아가기
                </button>
              )}
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
