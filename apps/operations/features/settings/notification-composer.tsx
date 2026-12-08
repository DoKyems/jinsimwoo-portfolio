'use client';
import { useId, useState } from 'react';
import { Bell, Check, ArrowRight } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';

type Change = {
  employeeId: string;
  name: string;
  from: number | null;
  to: number | null;
};
type Recipient = {
  employeeId: string;
  userId: string | null;
  name: string;
  tableId: number | null;
  devices: number;
};
type Draft = {
  assignmentId: string;
  changeId?: string;
  selectedEmployeeIds?: string[];
  changes?: Change[];
  tableChanges?: { tableId: number; active: boolean; capacity: number }[];
  managerRecipients?: { id: string; name: string }[];
};
type NotificationData = {
  assignmentId: string;
  notifyRecipients?: Recipient[];
  sentEmployeeIds?: string[];
  assignmentWarnings?: string[];
};
type SendCommand = {
  type: 'notify-change';
  assignmentId: string;
  changeId?: string;
  employeeIds: string[];
  managers: boolean;
};

export default function NotificationComposer({
  draft,
  data,
  busy,
  error,
  open,
  onClose,
  onSend,
}: {
  draft: Draft;
  data: NotificationData;
  busy: boolean;
  error: string;
  open: boolean;
  onClose: () => void;
  onSend: (body: SendCommand) => Promise<boolean>;
}) {
  const controlId = useId();
  const available = (data.notifyRecipients || []).filter(
    (r) => r.userId && !data.sentEmployeeIds?.includes(r.employeeId),
  );
  const [selected, setSelected] = useState<string[]>(
    draft.selectedEmployeeIds || [],
  );
  const [managers, setManagers] = useState(false);
  const stale = draft.assignmentId !== data.assignmentId;
  const recipients = selected.filter((id) =>
    available.some((r) => r.employeeId === id),
  );
  const location = (table: number | null) =>
    table == null ? '대기' : `${table}번`;
  const allSelected =
    available.length > 0 && recipients.length === available.length;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) onClose();
      }}
    >
      <DialogContent className="product-dialog notification-composer">
        <DialogTitle>변경 알림</DialogTitle>
        <DialogDescription>배정은 저장되었습니다.</DialogDescription>
        {(!!draft.changes?.length || !!draft.tableChanges?.length) && (
          <div className="change-summary">
            {draft.changes?.map((c) => (
              <div key={c.employeeId}>
                <strong>{c.name}</strong>
                <span>
                  {location(c.from)} <ArrowRight size={13} />
                  {location(c.to)}
                </span>
              </div>
            ))}
            {draft.tableChanges?.map((t) => (
              <div key={'table' + t.tableId}>
                <strong>{t.tableId}번</strong>
                <span>{t.active ? `활성 · ${t.capacity}명` : '비활성'}</span>
              </div>
            ))}
          </div>
        )}
        {draft.changeId && (
          <label className="notify-managers" htmlFor={controlId + '-managers'}>
            <Checkbox
              id={controlId + '-managers'}
              checked={managers}
              disabled={busy || stale || !draft.managerRecipients?.length}
              onCheckedChange={(value) => setManagers(!!value)}
            />
            <span>
              <strong>관리자에게 전체 변경 알림</strong>
              <small>
                {draft.managerRecipients?.length
                  ? draft.managerRecipients.map((u) => u.name).join(' · ')
                  : '출근한 관리자 없음'}
              </small>
            </span>
            <Bell size={18} />
          </label>
        )}
        <div className="between">
          <h3>직원에게 본인 배정 알림</h3>
          <button
            type="button"
            className="text-button"
            disabled={busy || stale || !available.length}
            onClick={() =>
              setSelected(allSelected ? [] : available.map((r) => r.employeeId))
            }
          >
            {allSelected ? '전체 해제' : '전체 선택'}
          </button>
        </div>
        <div className="recipient-list">
          {(data.notifyRecipients || []).map((r) => {
            const sent = data.sentEmployeeIds?.includes(r.employeeId);
            const change = draft.changes?.find(
              (c) => c.employeeId === r.employeeId,
            );
            return (
              <label
                className="recipient-row"
                key={r.employeeId}
                htmlFor={controlId + '-' + r.employeeId}
              >
                <Checkbox
                  id={controlId + '-' + r.employeeId}
                  checked={recipients.includes(r.employeeId)}
                  disabled={busy || stale || !r.userId || sent}
                  onCheckedChange={(value) =>
                    setSelected((old) =>
                      value
                        ? [...new Set([...old, r.employeeId])]
                        : old.filter((id) => id !== r.employeeId),
                    )
                  }
                />
                <span>
                  <strong>{r.name}</strong>
                  <small>
                    {sent
                      ? '전송 완료'
                      : !r.userId
                        ? '미가입 · 알림 불가'
                        : change
                          ? `${location(change.from)} → ${location(change.to)}`
                          : r.devices
                            ? '기기 알림 수신 가능'
                            : '앱에서 확인'}
                  </small>
                </span>
                <b>{location(r.tableId)}</b>
                {sent && <Check size={15} />}
              </label>
            );
          })}
          {!data.notifyRecipients?.length && (
            <p className="muted-caption">알림을 받을 출근 직원이 없습니다.</p>
          )}
        </div>
        {!!data.assignmentWarnings?.length && (
          <p className="info warning">{data.assignmentWarnings.join(' ')}</p>
        )}
        {stale && (
          <p className="error">
            배정이 변경됐습니다. 이 창을 닫고 최신 배정에서 다시 선택하세요.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="notify-actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={onClose}
          >
            보내지 않기
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || stale || (!recipients.length && !managers)}
            onClick={async () => {
              if (
                await onSend({
                  type: 'notify-change',
                  assignmentId: draft.assignmentId,
                  changeId: draft.changeId,
                  employeeIds: recipients,
                  managers,
                })
              )
                onClose();
            }}
          >
            {busy ? '전송 중' : '선택한 대상에게 보내기'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
