'use client';
import Logo from '../features/ui/logo';
import BrandLoading from '../features/ui/brand-loading';
import {
  useEffect,
  useRef,
  useState,
  useCallback,
  lazy,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  LayoutGrid,
  UsersRound,
  ArrowLeftRight,
  Settings2,
  Bell,
  Plus,
  Minus,
  Play,
  Pause,
  RotateCw,
  Coffee,
  Pencil,
  Copy,
  Pin,
  ChevronRight,
  SlidersHorizontal,
  Upload,
  Check,
  ShieldCheck,
  LogOut,
  Share2,
  Share,
  Smartphone,
  TriangleAlert,
  UserRoundCheck,
  X,
  CalendarDays,
  LockKeyhole,
  Palette,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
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
  AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { Switch } from '../features/reservations/store-switch';
import { Checkbox } from '@/components/ui/checkbox';
import { parseRoster } from '@/domain/attendance/roster.mjs';
import { assignedTable } from '@/domain/assignments/rotation.mjs';
import ReservationBoard from '../features/reservations/reservation-board';
import TabletReservations from '../features/reservations/tablet-reservations';
import { PhoneInput, PasswordInput } from '../features/ui/input-controls';
import { phoneDigits } from '@/domain/platform/phone-input.mjs';
import { DEFAULT_START } from '@/domain/attendance/planned-start.mjs';
import { formatPhone } from '@/domain/accounts/accounts.mjs';
import { shiftActions } from '@/domain/attendance/workday.mjs';
import {
  isManager,
  isTablet,
  canViewReservations,
  isMaster,
  roleLabels,
  userRoleLabel,
  isMaleStaff,
  isWorkforceMember,
} from '@/domain/accounts/access.mjs';
import NotificationComposer from '../features/settings/notification-composer';
import OcrPhoto from '../features/workforce/ocr-photo';
import ThemeSettings from '../features/settings/theme-settings';
import SettingsNavigator from '../features/settings/settings-navigator';
import { canAccessOffice } from '@/domain/office/office-access.mjs';
import AppInfo from '../features/settings/app-info';
import AppShare from '../features/settings/app-share';
import { createStateReader, nextClockDelay } from '@/domain/storage/state-reader.mjs';
import { noticeIsFresh } from '@/domain/notifications/notice-lifetime.mjs';
import { startTabletConnectionChecks } from '@/domain/platform/tablet-connection.mjs';
import {
  bindAudioActivation,
  createAudioActivation,
} from '@/domain/notifications/audio-activation.mjs';
import type { CropRegion } from '../features/workforce/ocr-client';
import EmploymentFields from '../features/workforce/employment-fields';
import PayrollPrompt from '../features/workforce/payroll-prompt';
import ScheduleBoard from '../features/assignments/schedule-board';
const AttendanceLedger = lazy(() => import('../features/attendance/attendance-ledger'));
import type { reconcileOcr } from '@/domain/platform/ocr-roster.mjs';

const RosterBoard = lazy(() => import('../features/workforce/roster-board'));
const EmployeeInformation = lazy(() => import('../features/workforce/employee-information'));
const WorkCalendar = lazy(() => import('../features/calendar/work-calendar'));
const AccountManager = lazy(() => import('../features/workforce/account-manager'));
const CustomerManager = lazy(() => import('../features/customers/customer-manager'));
const CustomerMessageSettings = lazy(
  () => import('../features/customers/customer-message-settings'),
);
const CustomerBroadcastSettings = lazy(
  () => import('../features/customers/customer-broadcast-settings'),
);

type Employee = {
  id: string;
  userId?: string;
  role: string;
  name: string;
  attendance: 'pending' | 'present' | 'left';
  plannedStart?: string;
};
const roleLabel: Record<string, string> = roleLabels;
const NAV = [
  { id: 'tables', label: '예약', icon: LayoutGrid },
  { id: 'rotation', label: '배정표', icon: ArrowLeftRight },
  { id: 'people', label: '직원 정보', icon: UsersRound },
  { id: 'calendar', label: '스케줄', icon: CalendarDays },
  { id: 'settings', label: '설정', icon: Settings2 },
];
const time = (value: number | null) =>
  value
    ? new Date(value).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Seoul',
      })
    : '—';
const minutes = (value: number = 0) => Math.round(value) + '분';
function Modal({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="product-dialog">
        <div className="stack" style={{ gap: 9 }}>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
function Empty({
  icon: Icon = UsersRound,
  title,
  description,
  action,
}: {
  icon?: any;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="icon-box">
        <Icon />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export default function CrewApp() {
  const [nativeAndroid, setNativeAndroid] = useState(false);
  useEffect(() => {
    try {
      for (const key of Object.keys(localStorage))
        if (key.startsWith('jw-notices-')) localStorage.removeItem(key);
    } catch {}
    setNativeAndroid(/\bJinsimwooAndroid\//.test(navigator.userAgent));
  }, []);
  const [data, setData] = useState<any>(null),
    [loading, setLoading] = useState(true),
    [connected, setConnected] = useState(true),
    [tab, setTab] = useState('tables');
  const [now, setNow] = useState(Date.now()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [toast, setToast] = useState('');
  const [notifyDraft, setNotifyDraft] = useState<any>(null);
  const [modal, setModal] = useState<any>(null),
    [confirmation, setConfirmation] = useState<any>(null),
    [authMode, setAuthMode] = useState('login'),
    [setupKey, setSetupKey] = useState('');
  const [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [passwordConfirmation, setPasswordConfirmation] = useState(''),
    [authNotice, setAuthNotice] = useState(''),
    [password, setPassword] = useState(''),
    [inviteCode, setInviteCode] = useState('');
  const [rememberName, setRememberName] = useState(true),
    [autoLogin, setAutoLogin] = useState(true);
  const [roster, setRoster] = useState(''),
    [ocrProgress, setOcrProgress] = useState<number | null>(null),
    [ocrLabel, setOcrLabel] = useState('');
  const [ocrPhoto, setOcrPhoto] = useState<File | null>(null);
  const [ocrResult, setOcrResult] = useState<ReturnType<
    typeof reconcileOcr
  > | null>(null);
  const ocrController = useRef<AbortController | null>(null);
  const [filter, setFilter] = useState('all');
  const [hasPush, setHasPush] = useState(false),
    [sound, setSound] = useState(true);
  const seenNotices = useRef<{ userId: string; ids: Set<string> }>({
    userId: '',
    ids: new Set(),
  });
  const liveData = useRef<any>(null);
  const serverClock = useRef({ at: Date.now(), receivedAt: Date.now() });
  const stateReader = useRef<ReturnType<typeof createStateReader> | null>(null);
  const stateEtag = useRef<string | null>(null);
  useEffect(() => {
    if (
      (!data?.shift && !isTablet(data?.user)) ||
      !['tables', 'rotation'].includes(tab) ||
      document.visibilityState !== 'visible'
    )
      return;
    const current =
      serverClock.current.at + Date.now() - serverClock.current.receivedAt;
    const timer = setTimeout(
      () => {
        if (document.visibilityState === 'visible')
          setNow(
            serverClock.current.at +
              Date.now() -
              serverClock.current.receivedAt,
          );
      },
      nextClockDelay(data.schedule?.columns, now, current),
    );
    return () => clearTimeout(timer);
  }, [data?.schedule?.columns, now, tab]);
  const [childDialogOpen, setChildDialogOpen] = useState(false);
  const [payrollOpen, setPayrollOpen] = useState(false);
  const childEditing = useCallback((value: boolean) => {
    setChildDialogOpen(value);
  }, []);
  const localEndpoint = useRef<string | null>(null);
  const changing = useRef(false),
    lastRound = useRef<string | null>(null),
    toastTimer = useRef<any>(null),
    audioRef = useRef<ReturnType<typeof createAudioActivation> | null>(null),
    pushRef = useRef(false),
    soundRef = useRef(true);
  const say = (message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  };
  const audioActivation = useCallback(() => {
    audioRef.current ??= createAudioActivation(
      () => new AudioContext(),
      () => soundRef.current,
    );
    return audioRef.current;
  }, []);
  const unlockAudio = () => audioActivation().unlock();
  const audioUser = data?.user?.id;
  useEffect(() => {
    if (!audioUser || !sound || !globalThis.requestIdleCallback) return;
    const idle = globalThis.requestIdleCallback(() => {
      if (document.visibilityState === 'visible') audioActivation().prepare();
    });
    return () => globalThis.cancelIdleCallback(idle);
  }, [audioUser, sound, audioActivation]);
  const chime = () => {
    if (!soundRef.current || document.visibilityState !== 'visible') return;
    try {
      const ctx = audioRef.current?.getContext();
      if (!ctx || ctx.state !== 'running') return;
      for (let i = 0; i < 3; i++) {
        const at = ctx.currentTime + i * 0.8,
          oscillator = ctx.createOscillator(),
          gain = ctx.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(1046.5, at);
        oscillator.frequency.setValueAtTime(784, at + 0.2);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.38, at + 0.025);
        gain.gain.setValueAtTime(0.3, at + 0.28);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.6);
      }
    } catch {}
  };
  const apply = (value: any) => {
    if (value.user?.name) {
      try {
        if (
          localStorage.getItem('jw-remember-name') !== 'off' &&
          localStorage.getItem('jw-login-name') !== value.user.name
        )
          localStorage.setItem('jw-login-name', value.user.name);
      } catch {}
    }
    if (
      value.user?.id === liveData.current?.user?.id &&
      value.user?.name &&
      value.user.name !== liveData.current?.user?.name
    ) {
      setName(value.user.name);
      try {
        if (localStorage.getItem('jw-remember-name') !== 'off')
          localStorage.setItem('jw-login-name', value.user.name);
      } catch {}
    }
    if (
      liveData.current?.shift?.id &&
      value.shift?.id &&
      liveData.current.shift.id !== value.shift.id
    ) {
      setModal(null);
      setConfirmation(null);
      setRoster('');
      ocrController.current?.abort();
      setOcrPhoto(null);
      setOcrResult(null);
      setOcrProgress(null);
      setOcrLabel('');
      setFilter('all');
      setNotifyDraft(null);
    }
    if (
      liveData.current?.user?.role &&
      (value.user?.role !== liveData.current.user.role ||
        value.user?.id !== liveData.current.user.id)
    ) {
      ocrController.current?.abort();
      setOcrPhoto(null);
      setOcrResult(null);
      setModal(null);
      setConfirmation(null);
      setNotifyDraft(null);
      if (!isManager(value.user))
        setTab((previous) =>
          ['rotation', 'calendar', 'settings'].includes(previous)
            ? previous
            : 'rotation',
        );
    }
    if (isTablet(value.user)) setTab('tables');
    else if (value.user && !isManager(value.user))
      setTab((previous) =>
        ['rotation', 'calendar', 'settings'].includes(previous)
          ? previous
          : 'rotation',
      );
    liveData.current = value;
    setData(value);
    setModal((current: any) =>
      current?.type === 'rotation-alert' &&
      !value.notifications?.some(
        (notice: any) => notice.id === current.notice?.id,
      )
        ? null
        : current,
    );
    if (value.now) {
      serverClock.current = { at: value.now, receivedAt: Date.now() };
      setNow(value.now);
    }
    if (value.user && localEndpoint.current)
      setHasPush(
        !!value.subscriptionEndpoints?.includes(localEndpoint.current),
      );
    if (seenNotices.current.userId !== (value.user?.id || '')) {
      try {
        if (seenNotices.current.userId)
          localStorage.removeItem('jw-alerts-' + seenNotices.current.userId);
      } catch {}
      let ids: string[] = [];
      try {
        const stored = JSON.parse(
          (value.user && localStorage.getItem('jw-alerts-' + value.user.id)) ||
            '[]',
        );
        if (Array.isArray(stored))
          ids = stored.filter((id) => typeof id === 'string');
      } catch {}
      seenNotices.current = { userId: value.user?.id || '', ids: new Set(ids) };
    }
  };
  // Present only after editing has ended, even if polling keeps returning 304.
  // The latest authorized snapshot is the queue; don't mark unshown events read.
  useEffect(() => {
    if (
      !data?.user ||
      modal ||
      childDialogOpen ||
      payrollOpen ||
      notifyDraft ||
      confirmation ||
      busy
    )
      return;
    const time =
      serverClock.current.at + Date.now() - serverClock.current.receivedAt;
    const notice = data.notifications?.find(
      (item: any) =>
        !seenNotices.current.ids.has(item.id) && noticeIsFresh(item, time),
    );
    if (!notice) return;
    seenNotices.current.ids.add(notice.id);
    try {
      localStorage.setItem(
        'jw-alerts-' + data.user.id,
        JSON.stringify([...seenNotices.current.ids].slice(-500)),
      );
    } catch {}
    setModal({
      type:
        notice.kind === 'rotation-manager' ? 'rotation-alert' : 'notice-alert',
      notice,
    });
    chime();
  }, [
    data,
    modal,
    childDialogOpen,
    payrollOpen,
    notifyDraft,
    confirmation,
    busy,
  ]);
  const refresh = async (full = false) => {
    if (changing.current) return;
    if (full) {
      stateEtag.current = null;
      stateReader.current?.cancel();
    }
    stateReader.current ??= createStateReader({
      read: async (signal: AbortSignal) => {
        const response = await fetch('/api/state', {
          cache: 'no-store',
          signal,
          headers: stateEtag.current
            ? { 'If-None-Match': stateEtag.current }
            : {},
        });
        if (response.status === 304)
          return {
            unchanged: true,
            serverTime: Number(response.headers.get('X-Server-Time')),
          };
        const value: any = await response.json();
        if (!response.ok || value.error) throw Error(value.error);
        return { value, etag: response.headers.get('etag') };
      },
      apply: (result: any) => {
        if (result.unchanged) {
          if (Number.isFinite(result.serverTime) && result.serverTime > 0)
            serverClock.current = {
              at: result.serverTime,
              receivedAt: Date.now(),
            };
        } else {
          stateEtag.current = result.etag;
          apply(result.value);
        }
        setConnected(true);
      },
      failed: () => setConnected(false),
      settled: () => setLoading(false),
    });
    await stateReader.current.refresh();
  };
  useEffect(() => {
    const hash = new URLSearchParams(location.hash.slice(1));
    if (hash.get('setup')) {
      setSetupKey(hash.get('setup')!);
      setAuthMode('setup');
      history.replaceState(null, '', location.pathname);
    }
    try {
      const saved = localStorage.getItem('jw-sound');
      setSound(saved !== 'off');
      soundRef.current = saved !== 'off';
      setRememberName(localStorage.getItem('jw-remember-name') !== 'off');
      setAutoLogin(localStorage.getItem('jw-auto-login') !== 'off');
      const storedName = localStorage.getItem('jw-login-name');
      const draft = sessionStorage.getItem('jw-login-draft');
      if (!hash.get('setup')) setName(draft || storedName || '');
      sessionStorage.removeItem('jw-login-draft');
    } catch {}
    const query = new URLSearchParams(location.search);
    if (query.has('login')) {
      setError(
        query.get('login') === 'limited'
          ? '시도가 너무 많습니다. 10분 후 다시 로그인하세요.'
          : '이름 또는 비밀번호를 확인하세요.',
      );
      query.delete('login');
      history.replaceState(
        null,
        '',
        location.pathname +
          (query.size ? '?' + query.toString() : '') +
          location.hash,
      );
    }
    void refresh();
    let lastPoll = Date.now();
    const poll = setInterval(() => {
      const cadence = canViewReservations(liveData.current?.user)
        ? 5000
        : 15000;
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastPoll >= cadence
      ) {
        lastPoll = Date.now();
        void refresh();
      }
    }, 5000);
    const tabletConnection = startTabletConnectionChecks({
      getUser: () => liveData.current?.user,
      isVisible: () => document.visibilityState === 'visible',
      reconnect: () => void refresh(true),
    });
    const visible = () => {
      if (document.visibilityState === 'visible') {
        setNow(
          serverClock.current.at + Date.now() - serverClock.current.receivedAt,
        );
        if (!tabletConnection.check()) void refresh();
      }
    };
    const offline = () => {
      if (!isTablet(liveData.current?.user)) return;
      stateReader.current?.cancel();
      setConnected(false);
    };
    document.addEventListener('visibilitychange', visible);
    const stopAudioActivation = bindAudioActivation(document, unlockAudio);
    window.addEventListener('online', visible);
    window.addEventListener('offline', offline);
    window.addEventListener('pageshow', visible);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(async (r) => {
          const sub = await r.pushManager?.getSubscription();
          localEndpoint.current = sub?.endpoint || null;
          setHasPush(
            !!sub &&
              !!liveData.current?.subscriptionEndpoints?.includes(sub.endpoint),
          );
          pushRef.current = !!sub;
        })
        .catch(() => {});
      navigator.serviceWorker.addEventListener('message', visible);
    }
    return () => {
      ocrController.current?.abort();
      clearInterval(poll);
      tabletConnection.stop();
      stateReader.current?.cancel();
      clearTimeout(toastTimer.current);
      document.removeEventListener('visibilitychange', visible);
      stopAudioActivation();
      window.removeEventListener('online', visible);
      window.removeEventListener('offline', offline);
      window.removeEventListener('pageshow', visible);
      navigator.serviceWorker?.removeEventListener('message', visible);
    };
    // Initial synchronization installs a single timer for this mounted app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const perform = async (body: any, message?: string) => {
    if (
      shiftActions.includes(body.type) &&
      !isManager(liveData.current?.user)
    ) {
      setError('교체 관련 변경은 관리자 이상만 가능합니다.');
      return false;
    }
    if (changing.current) return false;
    changing.current = true;
    let refreshAttendance = false;
    stateEtag.current = null;
    stateReader.current?.cancel();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          shiftActions.includes(body.type)
            ? { ...body, shiftId: body.shiftId ?? liveData.current?.shift?.id }
            : body,
        ),
      });
      const value: any = await response.json();
      if (!response.ok || value.error) {
        refreshAttendance =
          body.type === 'attendance' || body.type === 'self-attendance';
        if (refreshAttendance) setConfirmation(null);
        throw Error(value.error || '다시 시도해 주세요.');
      }
      if (value.loggedOut) {
        setNotifyDraft(null);
        apply({ authenticated: false });
        lastRound.current = null;
        setPassword('');
        setAuthMode('login');
      } else if (value.recovered) {
        setAuthMode('login');
        setAuthNotice('비밀번호 변경 완료');
        setPasswordConfirmation('');
      } else apply(value);
      if (value.notificationPrompt)
        setNotifyDraft({ ...value.notificationPrompt, openedAt: Date.now() });
      setConnected(true);
      if (value.notificationResult)
        say(
          value.notificationResult.sent +
            '명에게 알림 전송' +
            (value.notificationResult.managers
              ? ' · 관리자 ' + value.notificationResult.managers + '명'
              : '') +
            (value.notificationResult.skipped
              ? ' · 이미 보낸 ' + value.notificationResult.skipped + '명 제외'
              : ''),
        );
      else if (message) say(message);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '연결을 확인해 주세요.');
      return false;
    } finally {
      changing.current = false;
      setBusy(false);
      if (refreshAttendance) void refresh(true);
    }
  };
  const open = (value: any) => {
    setError('');
    setModal(value);
  };
  const close = () => {
    ocrController.current?.abort();
    setModal(null);
    setError('');
  };
  const ask = (title: string, description: string, body: any) => {
    setError('');
    setConfirmation({ title, description, body });
  };
  const auth = async (event: React.FormEvent) => {
    const submittedName = String(
      new FormData(event.currentTarget as HTMLFormElement).get('username') ||
        name,
    )
      .normalize('NFKC')
      .trim();
    if (authMode === 'login' || authMode === 'join' || authMode === 'setup') {
      try {
        localStorage.setItem('jw-remember-name', rememberName ? 'on' : 'off');
        localStorage.setItem('jw-auto-login', autoLogin ? 'on' : 'off');
        if (rememberName) localStorage.setItem('jw-login-name', submittedName);
        else localStorage.removeItem('jw-login-name');
        if (authMode === 'login')
          sessionStorage.setItem('jw-login-draft', submittedName);
      } catch {}
    }
    if (authMode === 'login') {
      // Let the browser submit the password form and recognize the sign-in.
      if (busy) event.preventDefault();
      else {
        setBusy(true);
        setError('');
      }
      return;
    }
    event.preventDefault();
    if (authMode === 'join') {
      if (busy) return;
      const form = new FormData(event.currentTarget as HTMLFormElement);
      form.set('name', submittedName);
      form.set('phone', phone);
      form.set('password', password);
      form.set('inviteCode', inviteCode);
      form.set('autoLogin', String(autoLogin));
      setBusy(true);
      setError('');
      try {
        const response = await fetch('/api/enroll', {
          method: 'POST',
          body: form,
        });
        const result: any = await response.json();
        if (!response.ok) throw Error(result.error);
        stateEtag.current = null;
        stateReader.current?.cancel();
        apply(result);
        setPassword('');
        setInviteCode('');
      } catch (e) {
        setError(e instanceof Error ? e.message : '가입하지 못했습니다.');
      } finally {
        setBusy(false);
      }
      return;
    }
    if (
      await perform({
        type: authMode === 'recover-phone' ? 'recover-by-phone' : authMode,
        name,
        phone,
        password,
        confirmation: passwordConfirmation,
        inviteCode,
        setupKey,
        autoLogin,
      })
    ) {
      setPassword('');
      setInviteCode('');
      setSetupKey('');
    }
  };
  const punchSelf = () => {
    const current = liveData.current;
    const punch = current?.myAttendance;
    if (!punch || (punch.status === 'left' && !punch.canResume)) return;
    const command =
      punch.status === 'present'
        ? 'out'
        : punch.status === 'left'
          ? 'resume'
          : 'in';
    const body = {
      type: 'self-attendance',
      command,
      revision: punch.revision,
      shiftId: current.shift.id,
    };
    if (command === 'out')
      ask('퇴근할까요?', '현재 시각으로 퇴근을 기록합니다.', body);
    else
      void perform(
        body,
        command === 'in'
          ? '출근을 기록했습니다.'
          : '퇴근을 취소하고 기존 근무를 이어갑니다.',
      );
  };
  const handleAttendance = useCallback((employee: any) => {
    if (employee.userId && employee.userId === liveData.current?.user?.id) {
      punchSelf();
      return;
    }
    if (employee.attendance === 'present')
      ask(employee.name + ' 퇴근 처리', '현재 배정에서 제외됩니다.', {
        type: 'attendance',
        id: employee.id,
        attendance: 'left',
        revision: employee.punchRevision || 0,
        shiftId: liveData.current?.shift?.id,
      });
    else
      void perform(
        {
          type: 'attendance',
          id: employee.id,
          attendance: 'present',
          revision: employee.punchRevision || 0,
          shiftId: liveData.current?.shift?.id,
        },
        '출근 완료',
      );
  }, []);
  const handleEmployee = useCallback(
    (employee: any) =>
      open({
        type: 'employee',
        ...employee,
        plannedStart: employee.plannedStart || DEFAULT_START,
        previousStart: employee.plannedStart || DEFAULT_START,
      }),
    [],
  );
  const enablePush = async () => {
    unlockAudio();
    setError('');
    if (nativeAndroid) {
      setError('이 설치 앱은 앱을 보는 동안의 알림만 지원합니다.');
      return;
    }
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as any).standalone;
    if (
      (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
      !standalone
    ) {
      open({ type: 'install' });
      return;
    }
    if (
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      setError(
        '이 기기는 알림을 지원하지 않아요. iPhone은 iOS 16.4 이상에서 홈 화면에 추가해 주세요.',
      );
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted')
        throw Error('아이폰 설정에서 진심우 알림을 허용해 주세요.');
      if (!data.vapidPublicKey) throw Error('서버 알림 설정을 준비 중이에요.');
      const reg = await navigator.serviceWorker.ready;
      const key = Uint8Array.from(
        atob(data.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/')),
        (c) => c.charCodeAt(0),
      );
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      localEndpoint.current = sub.endpoint;
      if (
        await perform(
          { type: 'subscribe', subscription: sub.toJSON() },
          '이 기기에서 교체 알림을 받아요.',
        )
      ) {
        setHasPush(true);
        pushRef.current = true;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '알림을 등록하지 못했어요.');
    }
  };
  const disablePush = async () => {
    const sub = await (
      await navigator.serviceWorker.ready
    ).pushManager.getSubscription();
    if (sub) {
      if (!(await perform({ type: 'unsubscribe', endpoint: sub.endpoint })))
        return;
      await sub.unsubscribe();
    }
    setHasPush(false);
    localEndpoint.current = null;
    pushRef.current = false;
    say('이 기기의 알림을 껐어요.');
  };
  const recognize = async (file?: File, region?: CropRegion) => {
    if (!file) return;
    if (!isManager(liveData.current?.user) || ocrController.current) return;
    if (file.size > 15 * 1024 * 1024) {
      setError('사진은 15MB 이하로 올려 주세요.');
      return;
    }
    const recognizedShiftId = liveData.current?.shift?.id;
    const controller = new AbortController();
    ocrController.current = controller;
    setOcrPhoto(file);
    setOcrResult(null);
    setError('');
    setOcrProgress(0);
    setOcrLabel('사진 처리 중');
    try {
      const { readRosterPhoto } = await import('../features/workforce/ocr-client');
      const result = await readRosterPhoto(
        file,
        (liveData.current?.users || [])
          .filter((user: any) => !user.disabled && isWorkforceMember(user))
          .map((user: any) => user.name),
        {
          region,
          signal: controller.signal,
          onProgress: (progress, label) => {
            if (
              controller.signal.aborted ||
              liveData.current?.shift?.id !== recognizedShiftId
            )
              return;
            setOcrLabel(label);
            setOcrProgress(progress);
          },
        },
      );
      if (
        controller.signal.aborted ||
        liveData.current?.shift?.id !== recognizedShiftId
      )
        return;
      setOcrResult(result);
      if (result.names.length) setRoster(result.names.join('\n'));
      say(
        result.names.length || result.review.length
          ? '이름과 확인이 필요한 항목을 검토하세요.'
          : '이름을 찾지 못했습니다. 이름 영역을 선택해 다시 읽어보세요.',
      );
    } catch {
      if (
        controller.signal.aborted ||
        liveData.current?.shift?.id !== recognizedShiftId
      )
        return;
      setError(
        '사진을 읽지 못했어요. 선명한 JPG·PNG 사진으로 다시 시도하거나 이름을 직접 입력해 주세요.',
      );
    } finally {
      if (ocrController.current === controller) ocrController.current = null;
      if (liveData.current?.shift?.id === recognizedShiftId)
        setOcrProgress(null);
    }
  };
  if (loading) return <BrandLoading size="screen" />;
  if (!data?.user && authMode === 'recover-phone')
    return (
      <div className="auth-wrap">
        <main className="auth-card">
          <Logo />
          <h1>비밀번호 재설정</h1>
          <p>직원은 관리자에게 요청하세요.</p>
          <p>관리자 계정은 손CEO·개발자가 재설정합니다.</p>
          <button
            type="button"
            className="primary wide"
            onClick={() => {
              setAuthMode('login');
              setError('');
            }}
          >
            로그인으로
          </button>
        </main>
      </div>
    );
  if (!data?.user)
    return (
      <div className="auth-wrap">
        <main className="auth-card">
          <Logo />
          <h1>
            {authMode === 'setup'
              ? '손CEO 등록'
              : authMode === 'join'
                ? '직원 가입'
                : authMode === 'recover-phone'
                  ? '비밀번호 재설정'
                  : '로그인'}
          </h1>
          {!connected && (
            <div className="error">
              연결을 확인해 주세요.{' '}
              <button className="text-button" onClick={() => void refresh()}>
                다시 연결
              </button>
            </div>
          )}
          {data?.setupRequired && authMode !== 'setup' && (
            <div className="info" style={{ marginBottom: 20 }}>
              손CEO 등록이 필요합니다.
            </div>
          )}
          <form
            id={authMode === 'login' ? 'login-form' : 'registration-form'}
            className="auth-form"
            method="post"
            action={authMode === 'login' ? '/api/login' : undefined}
            autoComplete="on"
            onSubmit={auth}
          >
            <label className="field">
              이름
              <input
                id="login-username"
                name="username"
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="username"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 민주"
                aria-describedby={
                  authMode === 'join' ? 'signup-name-help' : undefined
                }
                required
                maxLength={40}
              />
              {authMode === 'join' && (
                <span id="signup-name-help" className="muted-caption">
                  성 없이 이름만
                </span>
              )}
            </label>
            {authMode !== 'login' && (
              <label className="field">
                전화번호
                <PhoneInput
                  value={phone}
                  onValueChange={setPhone}
                  placeholder="010-0000-0000"
                  required
                  disabled={busy}
                />
              </label>
            )}
            <label className="field">
              {authMode === 'recover-phone' ? '새 비밀번호' : '비밀번호'}
              <PasswordInput
                key={authMode}
                id={authMode === 'login' ? 'current-password' : 'new-password'}
                name="password"
                autoComplete={
                  authMode === 'login' ? 'current-password' : 'new-password'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                maxLength={128}
              />
            </label>
            {authMode === 'recover-phone' && (
              <label className="field">
                새 비밀번호 확인
                <PasswordInput
                  autoComplete="new-password"
                  value={passwordConfirmation}
                  onChange={(e) => setPasswordConfirmation(e.target.value)}
                  required
                  minLength={8}
                  maxLength={128}
                />
              </label>
            )}
            {(authMode === 'join' || authMode === 'setup') && (
              <label className="field">
                직원 초대 코드
                <PasswordInput
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder={
                    authMode === 'setup' ? '8자 이상' : '직원 초대 코드'
                  }
                  minLength={8}
                  maxLength={64}
                  required
                />
              </label>
            )}
            {authMode !== 'login' && (
              <p className="muted-caption">비밀번호 8자 이상</p>
            )}
            {authMode === 'join' && <EmploymentFields disabled={busy} />}
            {authMode === 'login' && (
              <div className="login-preferences">
                <label>
                  <input
                    type="checkbox"
                    checked={rememberName}
                    onChange={(e) => {
                      setRememberName(e.target.checked);
                      if (!e.target.checked) {
                        try {
                          localStorage.removeItem('jw-login-name');
                          localStorage.setItem('jw-remember-name', 'off');
                        } catch {}
                      }
                    }}
                  />
                  아이디 저장
                </label>
                <label>
                  <input
                    name="autoLogin"
                    type="checkbox"
                    checked={autoLogin}
                    onChange={(e) => setAutoLogin(e.target.checked)}
                  />
                  자동 로그인
                </label>
              </div>
            )}
            {authNotice && (
              <div className="info" role="status">
                {authNotice}
              </div>
            )}
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <button
              className="primary wide"
              disabled={busy || (!connected && data === null)}
            >
              {busy
                ? '처리 중'
                : authMode === 'setup'
                  ? '등록'
                  : authMode === 'join'
                    ? '가입'
                    : authMode === 'recover-phone'
                      ? '비밀번호 재설정'
                      : '로그인'}
            </button>
          </form>
          <div className="auth-links">
            {(authMode === 'login'
              ? [
                  { id: 'join', label: '가입' },
                  { id: 'recover-phone', label: '비밀번호 재설정' },
                ]
              : [{ id: 'login', label: '로그인' }]
            ).map((link) => (
              <button
                key={link.id}
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setAuthMode(link.id);
                  setPassword('');
                  setPasswordConfirmation('');
                  setError('');
                  setAuthNotice('');
                }}
              >
                {link.label}
              </button>
            ))}
          </div>
          <button
            className="text-button wide"
            onClick={() => open({ type: 'install' })}
          >
            <Smartphone size={17} />
            앱 설치 안내
          </button>

          <InstallModal open={modal?.type === 'install'} onClose={close} />
        </main>
      </div>
    );
  if (isTablet(data.user))
    return (
      <TabletReservations
        reservations={data.reservations || []}
        now={now}
        connected={connected}
        busy={busy}
        error={error}
        onRefresh={() => void refresh(true)}
        onLogout={() => void perform({ type: 'logout' })}
        onEditingChange={childEditing}
      />
    );
  const shift = data.shift,
    employees: Employee[] = shift.employees,
    manager = isManager(data.user),
    owner = isMaster(data.user);
  const showPunch = tab === 'tables' || tab === 'rotation';
  const attendance = data.myAttendance;
  const punchState = attendance?.status;
  const selfPunchUnavailable =
    !attendance || (punchState === 'left' && !attendance.canResume);
  const punchLabel =
    punchState === 'present'
      ? '퇴근하기'
      : punchState === 'left'
        ? attendance.canResume
          ? '퇴근 취소'
          : '퇴근 완료'
        : '출근하기';
  const punchStatus =
    punchState === 'present'
      ? '근무 중'
      : punchState === 'left'
        ? '퇴근 완료'
        : attendance
          ? '출근 전'
          : '근무 명단에 없음';
  const boardShift = shift;
  const checked = employees.filter((e) => e.attendance === 'present').length;
  const title =
    tab === 'tables'
      ? '예약 현황'
      : tab === 'people'
        ? '직원 정보'
        : tab === 'rotation'
          ? '배정표'
          : tab === 'calendar'
            ? '근무 스케줄'
            : tab === 'accounts'
              ? '직원 관리'
              : '설정';
  const openNotify = () => {
    close();
    const draft = data.latestChange || {
      assignmentId: data.assignmentId,
      changes: [],
      tableChanges: [],
      managerRecipients: [],
    };
    setNotifyDraft({
      ...draft,
      openedAt: Date.now(),
      selectedEmployeeIds: (data.notifyRecipients || [])
        .filter(
          (r: any) => r.userId && !data.sentEmployeeIds?.includes(r.employeeId),
        )
        .map((r: any) => r.employeeId),
    });
  };
  const visibleTabs = NAV.filter(
    (item) => manager || ['rotation', 'calendar', 'settings'].includes(item.id),
  );
  const nav = (className: string) => (
    <TabsList
      className={className}
      style={{
        '--nav-count': visibleTabs.length,
        '--nav-index': visibleTabs.findIndex((item) => item.id === tab),
      } as CSSProperties}
    >
      {visibleTabs.map(({ id, label, icon: Icon }) => (
        <TabsTrigger key={id} value={id}>
          <Icon />
          <span>{label}</span>
        </TabsTrigger>
      ))}
    </TabsList>
  );
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(String(value))}
      className={'app-tabs view-' + tab + (!manager ? ' staff-view' : '')}
    >
      <aside className="desktop-sidebar">
        <div className="brand">
          <Logo compact />
        </div>
        {nav('sidebar-nav')}
        <div className="sidebar-bottom">
          <div className="row">
            <div className="avatar">{data.user.name.slice(0, 1)}</div>
            <div>
              <div className="user-name">{data.user.name}</div>
              <div className="user-role">{userRoleLabel(data.user)}</div>
            </div>
          </div>
          <div className="divider" />
          <div className="status-caption">
            <span
              className="dot"
              style={{
                color: connected ? 'var(--success-text)' : 'var(--error-text)',
              }}
            />
            {connected ? '매장과 연결됨' : '연결 확인 필요'}
          </div>
        </div>
      </aside>
      <main className="workspace">
        <div className="content-width">
          <header
            className={`page-header app-topbar${showPunch ? ' punch-topbar' : ''}`}
          >
            <button
              type="button"
              className="brand-home"
              aria-label={manager ? '진심우 예약 현황' : '진심우 내 배정'}
              onClick={() => setTab(manager ? 'tables' : 'rotation')}
            >
              <Logo compact />
            </button>
            <div className="page-heading">
              <h1>{title}</h1>
              {showPunch ? (
                <p className="punch-caption" id="current-punch-status">
                  <span className="punch-name">{data.user.name}</span>
                  <span aria-live="polite">{punchStatus}</span>
                  <time dateTime={data.workDate}>
                    {data.workDate?.slice(5).replace('-', '.')} 근무
                  </time>
                </p>
              ) : (
                <p className="eyebrow">
                  {data.workDate?.slice(5).replace('-', '.')} 근무
                </p>
              )}
            </div>
            <div className="header-actions">
              <span className="badge">{userRoleLabel(data.user)}</span>
              {showPunch && (
                <section className="attendance-strip" aria-label="내 출퇴근">
                  <button
                    className="self-punch"
                    type="button"
                    aria-describedby="current-punch-status"
                    onClick={punchSelf}
                    disabled={selfPunchUnavailable || busy || !connected}
                  >
                    <span>{punchLabel}</span>
                  </button>
                </section>
              )}
              <button
                className="icon-btn"
                aria-label="앱 공유 및 설치"
                onClick={() => open({ type: 'install' })}
              >
                <Share2 size={18} />
              </button>
            </div>
          </header>
          <PayrollPrompt
            key={data.user.id}
            userId={data.user.id}
            available={
              !modal && !childDialogOpen && !confirmation && !notifyDraft
            }
            onOpen={setPayrollOpen}
          />
          {!connected && (
            <div className="notification-status">
              <TriangleAlert />
              <span>
                연결이 끊겼어요. 표시된 배정은 최신 정보가 아닐 수 있어요.
              </span>
              <button className="text-button" onClick={() => void refresh()}>
                다시 연결
              </button>
            </div>
          )}
          {error && !modal && !confirmation && (
            <div className="error" role="alert" style={{ marginBottom: 20 }}>
              {error}
            </div>
          )}
          {manager && (
            <TabsContent value="tables" className="tables-view">
              <ReservationBoard
                smsConnected={!!data.customerMessages?.connected}
                smsTemplate={data.customerMessages?.config.template}
                tables={shift.tables}
                smsReady={
                  !!data.customerMessages?.connected &&
                  !!data.customerMessages?.config.enabled
                }
                key={data.user.id + data.user.role}
                onEditingChange={childEditing}
                reservations={data.reservations || []}
                manager={manager}
                busy={busy}
                connected={connected}
                error={error}
                now={now}
                perform={perform}
              />
            </TabsContent>
          )}
          <TabsContent value="rotation" className="schedule-view">
            <ScheduleBoard
              selfPunchUnavailable={selfPunchUnavailable}
              onEditingChange={childEditing}
              key={shift.id + data.user.id + data.user.role}
              data={data}
              manager={manager}
              busy={busy}
              connected={connected}
              error={error}
              now={now}
              perform={perform}
              onNotify={openNotify}
              onAttendance={handleAttendance}
              onRoster={() => open({ type: 'roster-panel' })}
              onConfigure={(table) => open({ type: 'table', ...table })}
            />
          </TabsContent>
          {manager && (
            <TabsContent value="people" className="employee-information-view">
              <EmployeeInformation
                key={data.user.id + data.user.role}
                privateAccess={data.user.role === 'owner'}
                onEditingChange={childEditing}
              />
            </TabsContent>
          )}
          <TabsContent value="calendar" className="calendar-view">
            <WorkCalendar
              key={data.user.id + data.user.role}
              days={data.workCalendar?.days || {}}
              users={data.users}
              workDate={data.workDate || shift.date}
              manager={manager}
              busy={busy}
              connected={connected}
              error={error}
              perform={perform}
              onEditingChange={childEditing}
              onImport={() => {
                setRoster('');
                open({ type: 'roster' });
              }}
            />
          </TabsContent>
          <TabsContent value="settings" className="settings-view">
            <SettingsNavigator
              key={data.user.id + data.user.role}
              profile={{ name: data.user.name, role: userRoleLabel(data.user) }}
              categories={[
                {
                  id: 'employment',
                  title: '내 직원 정보',
                  description: '급여 계좌 · 주소 · 서류',
                  group: '개인 설정',
                  keywords: '주민번호 계좌 은행 주소 보건증 근로계약서 동의',
                  icon: <UsersRound />,
                  content: (
                    <EmployeeInformation
                      key={data.user.id}
                      self
                      privateAccess={data.user.role === 'owner'}
                      onEditingChange={childEditing}
                      onSaved={() => void refresh(true)}
                    />
                  ),
                },
                ...(canAccessOffice(data.user)
                  ? [
                      {
                        id: 'office',
                        title: '근태·일괄인쇄',
                        description: '엑셀 누락 확인 · 수정 · ZIP 저장',
                        group: '매장 관리',
                        keywords: '급여 근태 출퇴근 엑셀 인쇄 ZIP',
                        icon: <CalendarDays />,
                        content: (
                          <section className="surface">
                            <div className="setting-row">
                              <div>
                                <h3>진심우 근태</h3>
                                <p>
                                  실근무시간을 스케줄과 대조하고 한 번에
                                  인쇄합니다.
                                </p>
                              </div>
                              <a className="text-button" href="/office">
                                근태 열기
                              </a>
                            </div>
                          </section>
                        ),
                      },
                    ]
                  : []),
                {
                  id: 'profile',
                  title: '내 계정',
                  description: '이름 · 전화번호 · 로그인',
                  group: '개인 설정',
                  keywords: '비밀번호 보안 자동 로그인 로그아웃 정보 수정',
                  icon: <UserRoundCheck />,
                  content: (
                    <section className="surface">
                      <div className="setting-row">
                        <div className="row">
                          <div className="avatar">
                            {data.user.name.slice(0, 1)}
                          </div>
                          <div>
                            <h3>{data.user.name}</h3>
                            <p>{userRoleLabel(data.user)}</p>
                          </div>
                        </div>
                        <button
                          className="text-button"
                          onClick={() =>
                            open({
                              type: 'my-profile',
                              name: data.user.name,
                              phone: data.user.phone || '',
                              originalPhone: data.user.phone || '',
                              updatedAt: data.user.updatedAt,
                              password: '',
                            })
                          }
                        >
                          내 정보 수정
                        </button>
                      </div>
                      <div className="setting-row">
                        <div>
                          <h3>자동 로그인</h3>
                          <p>이 기기에서 최대 90일 유지</p>
                        </div>
                        <Switch
                          aria-label="이 기기 자동 로그인"
                          checked={!!data.session?.autoLogin}
                          disabled={busy}
                          onCheckedChange={async (value) => {
                            if (
                              await perform(
                                {
                                  type: 'session-preference',
                                  autoLogin: value,
                                },
                                value ? '자동 로그인 켜짐' : '자동 로그인 꺼짐',
                              )
                            ) {
                              setAutoLogin(value);
                              try {
                                localStorage.setItem(
                                  'jw-auto-login',
                                  value ? 'on' : 'off',
                                );
                              } catch {}
                            }
                          }}
                        />
                      </div>
                      {data.user.role === 'owner' && <div className="setting-row">
                        <div><h3>전화번호</h3><p>{formatPhone(data.user.phone) || '미등록'}</p></div>
                      </div>}
                      <button
                        className="secondary wide top-space"
                        onClick={() =>
                          open({ type: 'password', current: '', password: '' })
                        }
                      >
                        비밀번호 변경
                      </button>
                      <button
                        className="text-button wide top-space"
                        onClick={() =>
                          ask('로그아웃할까요?', '', { type: 'logout' })
                        }
                      >
                        <LogOut size={17} />
                        로그아웃
                      </button>
                    </section>
                  ),
                },
                {
                  id: 'appearance',
                  title: '화면',
                  description: '다크모드 · 강조색',
                  group: '개인 설정',
                  keywords:
                    '테마 라이트 밝기 색상 빨강 주황 노랑 초록 파랑 남색 보라 흑백',
                  icon: <Palette />,
                  content: <ThemeSettings showHeading={false} />,
                },
                {
                  id: 'notifications',
                  title: '알림',
                  description: '기기 알림 · 소리 · 테스트',
                  group: '개인 설정',
                  keywords: '교체 푸시 소리 알림음 잠금 예약 실행 연결',
                  icon: <Bell />,
                  content: (
                    <section className="surface">
                      {nativeAndroid ? (
                        <div className="setting-row">
                          <div>
                            <h3>앱 안에서 알림</h3>
                            <p>
                              앱을 보는 동안 교체 안내를 표시합니다. 앱
                              종료·화면 잠금 시 푸시 알림은 지원하지 않습니다.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="setting-row">
                          <div>
                            <h3>이 기기에서 알림 받기</h3>
                            <p>
                              {data.user.role === 'manager'
                                ? '출근 체크된 동안 전체 교체 내역 자동 수신'
                                : isMaleStaff(data.user)
                                  ? '스케줄에 등록된 근무일의 예약 알림 수신'
                                  : owner
                                    ? data.user.role === 'owner'
                                      ? '테이블 활성화·직원 출근 처리 알림'
                                      : '매장 전체 조회·관리 권한'
                                    : '관리자가 선택해 보낸 본인 배정만 수신'}
                            </p>
                          </div>
                          <Switch
                            aria-label="이 기기 알림 받기"
                            checked={hasPush}
                            onCheckedChange={(value) =>
                              void (value ? enablePush() : disablePush())
                            }
                          />
                        </div>
                      )}
                      <div className="setting-row">
                        <div>
                          <h3>앱을 보는 동안 알림음</h3>
                          <p>3회 재생</p>
                        </div>
                        <Switch
                          aria-label="앱 알림음"
                          checked={sound}
                          onCheckedChange={(value) => {
                            unlockAudio();
                            setSound(value);
                            soundRef.current = value;
                            localStorage.setItem(
                              'jw-sound',
                              value ? 'on' : 'off',
                            );
                          }}
                        />
                      </div>
                      {manager && (
                        <div className="setting-row">
                          <div>
                            <h3>예약 실행 연결</h3>
                          </div>
                          <span
                            className={
                              'badge ' + (data.schedulerHealthy ? 'green' : '')
                            }
                          >
                            {data.schedulerHealthy ? '정상' : '미연결'}
                          </span>
                        </div>
                      )}
                      {!nativeAndroid && (
                        <button
                          className="text-button wide top-space"
                          disabled={!hasPush || busy}
                          onClick={() =>
                            void perform(
                              { type: 'test-push' },
                              '테스트 알림을 보냈어요.',
                            )
                          }
                        >
                          기기 알림 테스트
                        </button>
                      )}
                      <button
                        className="secondary wide"
                        onClick={() => {
                          unlockAudio();
                          setTimeout(chime, 100);
                        }}
                        disabled={!sound}
                      >
                        알림음 3회 듣기
                      </button>
                      {!nativeAndroid && (
                        <p className="muted-caption">
                          잠금 화면의 알림 소리는 아이폰의 무음·집중 모드·알림
                          설정을 따릅니다. 웹앱은 잠금 화면 소리의 3회 반복을
                          지정할 수 없습니다.
                        </p>
                      )}
                    </section>
                  ),
                },
                ...(manager
                  ? [
                      {
                        id: 'attendance-records',
                        title: '직원 근태',
                        description: '직원별 출퇴근 시각 · 근무시간',
                        group: '매장 관리',
                        keywords: '출근 퇴근 근태 기록 근무시간 조회',
                        icon: <CalendarDays />,
                        content: (
                          <AttendanceLedger
                            workDate={data.workDate || shift.date}
                          />
                        ),
                      },
                      {
                        id: 'accounts',
                        title: '직원 관리',
                        description: '등급 · 연락처 · 근무 기록',
                        group: '매장 관리',
                        keywords:
                          '직급 남직원 신입 관리자 개발자 직원 비밀번호 초기화 재설정 이름 전화번호 계정 비활성 출퇴근 이력',
                        icon: <UsersRound />,
                        content: (
                          <div className="settings-accounts">
                            <AccountManager
                              key={data.user.role}
                              data={data}
                              busy={busy}
                              error={error}
                              perform={perform}
                            />
                          </div>
                        ),
                      },
                      {
                        id: 'customers',
                        title: '손님 관리',
                        description: '연락처 · 예약 기록 · 삭제',
                        group: '매장 관리',
                        keywords:
                          '고객 손님 이름 전화번호 검색 메모 정보 수정 삭제 복원 기록',
                        icon: <UsersRound />,
                        content: <CustomerManager />,
                      },
                      {
                        id: 'customer-messages',
                        title: '예약 안내 문자',
                        description: '자동 발송 · 발송 내역',
                        group: '매장 관리',
                        keywords:
                          '고객 예약 문자 SMS LMS 메시지 등록 직후 7일 전날 당일 발송시간',
                        icon: <Bell />,
                        content: (
                          <CustomerMessageSettings
                            data={data.customerMessages}
                            busy={busy}
                            connected={connected}
                            error={error}
                            perform={perform}
                          />
                        ),
                      },
                      {
                        id: 'customer-broadcasts',
                        title: '전체 고객 문자',
                        description: '운영 공지 · 발송 내역',
                        group: '매장 관리',
                        keywords: '고객 전체 단체 문자 SMS LMS 공지 발송',
                        icon: <Bell />,
                        content: <CustomerBroadcastSettings />,
                      },
                      {
                        id: 'invitation',
                        title: '직원 초대',
                        description: '가입 링크 · 초대 안내',
                        group: '매장 관리',
                        keywords: '가입 초대 코드 링크 복사 카톡 공유',
                        icon: <Share2 />,
                        content: (
                          <>
                            <section className="surface">
                              <AppShare />
                            </section>
                            {owner && (
                              <section className="surface">
                                <div className="row">
                                  <div className="icon-box">
                                    <ShieldCheck />
                                  </div>
                                  <h2>초대 코드</h2>
                                </div>
                                <button
                                  className="text-button wide"
                                  onClick={() =>
                                    open({
                                      type: 'code',
                                      kind: 'invite',
                                      code: '',
                                    })
                                  }
                                >
                                  직원 초대 코드 변경
                                </button>
                              </section>
                            )}
                          </>
                        ),
                      },
                      {
                        id: 'closing',
                        title: '근무 마무리',
                        description: '당일 근무 종료 · 명단 초기화',
                        group: '매장 관리',
                        keywords: '영업 종료 퇴근 마감 초기화',
                        icon: <LogOut />,
                        content: (
                          <section className="surface">
                            <p className="muted-caption top-space">
                              출근 명단과 배정을 초기화합니다.
                            </p>
                            <button
                              className="secondary wide top-space"
                              disabled={busy}
                              onClick={() =>
                                ask(
                                  '근무를 마무리할까요?',
                                  '출근 명단·출근 체크·배정표·대기 인원을 초기화합니다. 직원 계정과 고객 예약은 유지하고 근무 기록은 보관합니다.',
                                  { type: 'finish-shift', shiftId: shift.id },
                                )
                              }
                            >
                              근무 마무리
                            </button>
                          </section>
                        ),
                      },
                    ]
                  : []),
                {
                  id: 'app',
                  title: '앱 정보·설치',
                  description: '연결 상태 · 설치 방법 · 새로고침',
                  group: '앱',
                  keywords:
                    '인터넷 오프라인 업데이트 최신 새로 고침 홈 화면 아이폰 사파리 크롬 설치',
                  icon: <Smartphone />,
                  content: (
                    <AppInfo
                      connected={connected}
                      lastSyncedAt={data.now}
                      onInstall={() => open({ type: 'install' })}
                      onEditingChange={childEditing}
                    />
                  ),
                },
              ]}
            />
          </TabsContent>
        </div>
      </main>
      {nav('mobile-nav')}
      <Modal
        open={manager && modal?.type === 'roster-panel'}
        onClose={close}
        title="근무 명단"
      >
        <div className="schedule-roster-panel">
          <RosterBoard
            key={shift.id}
            users={data.users}
            employees={employees}
            unavailableSelfId={selfPunchUnavailable ? data.user.id : undefined}
            editable={!busy && connected}
            onAdd={(userId) =>
              open({
                type: 'roster-add',
                userId,
                name: data.users.find((u: any) => u.id === userId)?.name,
                plannedStart: DEFAULT_START,
              })
            }
            onAttendance={handleAttendance}
            onConfigure={handleEmployee}
          />
        </div>
      </Modal>
      <Modal
        open={manager && modal?.type === 'roster'}
        onClose={close}
        title="오늘의 출근 명단"
        description="명단 등록 후 출근 체크가 필요합니다."
      >
        <label className="upload-area">
          <Upload />
          <strong>스케줄 사진에서 이름 가져오기</strong>
          <small>JPG·PNG · 최대 15MB</small>
          <input
            type="file"
            accept="image/*"
            disabled={ocrProgress !== null}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void recognize(file);
            }}
          />
        </label>
        {ocrProgress !== null && (
          <div className="stack" style={{ gap: 9 }}>
            <p className="small muted">
              {ocrLabel} {ocrProgress}%
            </p>
            <div className="progress-track">
              <i style={{ width: ocrProgress + '%' }} />
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => ocrController.current?.abort()}
            >
              인식 취소
            </button>
          </div>
        )}
        {ocrPhoto && (
          <OcrPhoto
            file={ocrPhoto}
            busy={ocrProgress !== null}
            onRead={(region) => void recognize(ocrPhoto, region)}
          />
        )}
        {ocrResult && (
          <div className="ocr-review">
            <p className="small">
              이름 {ocrResult.names.length}개 인식 · 확인 필요{' '}
              {ocrResult.review.length}개
            </p>
            {!!ocrResult.review.length && (
              <p className="muted-caption">
                흐린 글자와 가입 이름이 다른 항목입니다. 맞는 이름을 누르면 아래
                명단에 추가됩니다.
              </p>
            )}
            {ocrResult.review.map((item) => (
              <div className="ocr-review-item" key={item.raw}>
                <div>
                  <strong>{item.raw}</strong>
                  <small>{item.reason}</small>
                </div>
                <div className="ocr-review-choices">
                  {[...new Set([...item.suggestions, item.raw])].map(
                    (candidate) => (
                      <button
                        type="button"
                        className="choice"
                        key={candidate}
                        disabled={ocrProgress !== null}
                        onClick={() => {
                          setRoster((current) =>
                            [
                              ...new Set([...parseRoster(current), candidate]),
                            ].join('\n'),
                          );
                          setOcrResult(
                            (current) =>
                              current && {
                                ...current,
                                review: current.review.filter(
                                  (value) => value.raw !== item.raw,
                                ),
                              },
                          );
                        }}
                      >
                        {candidate}
                        {candidate === item.raw && item.suggestions.length
                          ? ' 그대로'
                          : ''}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    className="text-button"
                    disabled={ocrProgress !== null}
                    onClick={() =>
                      setOcrResult(
                        (current) =>
                          current && {
                            ...current,
                            review: current.review.filter(
                              (value) => value.raw !== item.raw,
                            ),
                          },
                      )
                    }
                  >
                    제외
                  </button>
                </div>
              </div>
            ))}
            <details className="ocr-raw">
              <summary>인식 원문 확인</summary>
              <pre>{ocrResult.rawText || '인식된 글자 없음'}</pre>
            </details>
          </div>
        )}
        <label className="field">
          이름 확인 · 직접 입력
          <textarea
            placeholder={'김민수\n이서연\n박지훈'}
            value={roster}
            disabled={ocrProgress !== null}
            onChange={(e) => setRoster(e.target.value)}
          />
        </label>
        <p className="muted-caption">
          공백과 줄바꿈마다 직원을 분리합니다. 동명이인은 김민수A처럼 구분해
          주세요.
          {ocrResult &&
            ' 확인 항목에서 선택하지 않은 글자는 등록되지 않습니다.'}
        </p>
        {ocrResult && !ocrResult.names.length && roster.trim() && (
          <p className="info">
            확실히 인식된 이름이 없어 기존 입력을 유지했습니다. 등록할 명단을
            확인하세요.
          </p>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <button
          className="primary wide"
          disabled={busy || ocrProgress !== null || !parseRoster(roster).length}
          onClick={async () => {
            if (
              await perform(
                { type: 'roster', names: parseRoster(roster) },
                '명단을 등록했어요. 출근을 확인해 주세요.',
              )
            )
              close();
          }}
        >
          {parseRoster(roster).length}명 등록하기
        </button>
      </Modal>
      <Modal
        open={manager && modal?.type === 'table'}
        onClose={close}
        title={(modal?.id || '') + '번 테이블 인원'}
      >
        <div className="between">
          <h3>테이블 활성화</h3>
          <Switch
            aria-label="테이블 활성화"
            checked={!!modal?.active}
            onCheckedChange={(value) => setModal({ ...modal, active: value })}
          />
        </div>
        <div className="counter">
          <button
            aria-label="상주 인원 줄이기"
            disabled={!modal?.capacity}
            onClick={() => setModal({ ...modal, capacity: modal.capacity - 1 })}
          >
            <Minus />
          </button>
          <strong>
            {modal?.capacity || 0}
            <span className="small muted" style={{ marginLeft: 6 }}>
              명
            </span>
          </strong>
          <button
            aria-label="상주 인원 늘리기"
            disabled={
              (modal?.capacity || 0) >=
              Math.max(
                0,
                checked -
                  boardShift.tables.reduce(
                    (sum: number, t: any) =>
                      sum + (t.id !== modal?.id && t.active ? t.capacity : 0),
                    0,
                  ),
              )
            }
            onClick={() => setModal({ ...modal, capacity: modal.capacity + 1 })}
          >
            <Plus />
          </button>
        </div>
        <p className="info">
          출근 완료 {checked}명 · 전체 테이블 설정{' '}
          {boardShift.tables.reduce(
            (sum: number, t: any) => sum + (t.active ? t.capacity : 0),
            0,
          )}
          명
        </p>
        {error && <div className="error">{error}</div>}
        <button
          className="primary wide"
          disabled={busy}
          onClick={async () => {
            if (
              await perform(
                {
                  type: 'table',
                  id: modal.id,
                  active: modal.active,
                  capacity: modal.capacity,
                },
                '테이블 저장',
              )
            )
              close();
          }}
        >
          저장하기
        </button>
      </Modal>
      <Modal
        open={manager && modal?.type === 'roster-add'}
        onClose={close}
        title={(modal?.name || '') + ' · 당일 근무 추가'}
      >
        <label className="field" htmlFor="roster-start">
          예정 출근시간
        </label>
        <input
          id="roster-start"
          className="input"
          type="time"
          value={modal?.plannedStart || DEFAULT_START}
          disabled={busy}
          onChange={(e) => setModal({ ...modal, plannedStart: e.target.value })}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button
          className="primary wide"
          disabled={busy || !modal?.plannedStart}
          onClick={async () => {
            if (
              await perform(
                {
                  type: 'roster-users',
                  userIds: [modal.userId],
                  plannedStart: modal.plannedStart,
                },
                '당일 근무 추가',
              )
            )
              close();
          }}
        >
          추가
        </button>
      </Modal>
      <Modal
        open={manager && modal?.type === 'employee'}
        onClose={close}
        title={(modal?.name || '') + ' · 근무 상세'}
      >
        <div className="stack">
          <label className="field" htmlFor="employee-start">
            예정 출근시간
          </label>
          <div className="row">
            <input
              id="employee-start"
              className="input"
              type="time"
              value={modal?.plannedStart || DEFAULT_START}
              disabled={busy}
              onChange={(e) =>
                setModal({ ...modal, plannedStart: e.target.value })
              }
            />
            <button
              className="secondary"
              disabled={
                busy ||
                !modal?.plannedStart ||
                modal?.plannedStart === modal?.previousStart
              }
              onClick={async () => {
                if (
                  await perform(
                    {
                      type: 'planned-start',
                      id: modal.id,
                      plannedStart: modal.plannedStart,
                      previousStart: modal.previousStart,
                    },
                    '출근시간 저장',
                  )
                )
                  setModal(
                    (current: any) =>
                      current && {
                        ...current,
                        previousStart: current.plannedStart,
                      },
                  );
              }}
            >
              저장
            </button>
          </div>
        </div>
        {modal &&
          (!modal.userId ||
            data.users
              .find((u: any) => u.id === modal.userId)
              ?.assignableRoles?.some((r: string) =>
                ['newcomer', 'employee'].includes(r),
              )) && (
            <div className="stack">
              <h3>직원 등급</h3>
              <div className="role-choices">
                {['newcomer', 'employee'].map((role) => (
                  <button
                    type="button"
                    key={role}
                    className={
                      'choice' + (modal.role === role ? ' selected' : '')
                    }
                    disabled={busy || modal.role === role}
                    onClick={async () => {
                      const account = data.users.find(
                        (u: any) => u.id === modal.userId,
                      );
                      if (
                        await perform(
                          account
                            ? {
                                type: 'set-role',
                                userId: account.id,
                                role,
                                updatedAt: account.updatedAt,
                              }
                            : { type: 'roster-role', id: modal.id, role },
                          '등급 변경',
                        )
                      )
                        setModal(
                          (current: any) => current && { ...current, role },
                        );
                    }}
                  >
                    {roleLabel[role]}
                  </button>
                ))}
              </div>
            </div>
          )}
        {error && <div className="error">{error}</div>}
        {modal?.attendance !== 'present' && (
          <button
            className="text-button danger"
            onClick={() => {
              const id = modal.id;
              close();
              ask(
                '근무 명단에서 제외할까요?',
                '가입 계정과 이미 기록된 근무 내역은 보관됩니다.',
                { type: 'remove-employee', id },
              );
            }}
          >
            근무 명단 제외
          </button>
        )}
      </Modal>
      <Modal
        open={modal?.type === 'my-profile'}
        onClose={close}
        title="내 정보 수정"
        description="이름을 바꾸면 변경한 이름으로 로그인합니다."
      >
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await perform(
                {
                  type: 'my-profile',
                  name: modal.name,
                  ...(modal.phone || data.user.role === 'owner' ? { phone: modal.phone } : {}),
                  password: modal.password,
                  updatedAt: modal.updatedAt,
                },
                '내 정보 저장',
              )
            )
              close();
          }}
        >
          <label className="field">
            이름
            <input
              value={modal?.name || ''}
              onChange={(e) => setModal({ ...modal, name: e.target.value })}
              required
              maxLength={40}
              autoComplete="username"
              placeholder="예: 민주"
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
            />
            <span className="muted-caption">성 없이 이름만</span>
          </label>
          <label className="field">
            전화번호
            <PhoneInput
              value={modal?.phone || ''}
              onValueChange={(phone) => setModal({ ...modal, phone })}
                placeholder={data.user.role === 'owner' ? '010-0000-0000' : '변경할 때만 입력'}
              disabled={busy}
            />
          </label>
          {phoneDigits(modal?.phone) !== phoneDigits(modal?.originalPhone) && (
            <label className="field">
              현재 비밀번호
              <PasswordInput
                value={modal?.password || ''}
                onChange={(e) =>
                  setModal({ ...modal, password: e.target.value })
                }
                autoComplete="current-password"
                required
                maxLength={128}
                disabled={busy}
              />
              <span className="muted-caption">
                전화번호를 변경할 때만 확인합니다.
              </span>
            </label>
          )}
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <button className="primary wide" disabled={busy}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </form>
      </Modal>
      <Modal
        open={['code', 'password', 'reset-password'].includes(modal?.type)}
        onClose={close}
        title={
          modal?.type === 'code'
            ? '직원 초대 코드 변경'
            : modal?.type === 'reset-password'
              ? '직원 비밀번호 초기화'
              : '비밀번호 변경'
        }
        description="8자 이상"
      >
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const type = modal.type === 'code' ? 'codes' : modal.type;
            if (await perform({ ...modal, type }, '변경을 저장했어요.'))
              close();
          }}
        >
          {modal?.type === 'reset-password' && (
            <div className="constraint-grid">
              {data.users
                .filter((u: any) => u.role !== 'owner')
                .map((u: any) => (
                  <button
                    key={u.id}
                    type="button"
                    className={
                      'choice ' + (modal.userId === u.id ? 'selected' : '')
                    }
                    onClick={() => setModal({ ...modal, userId: u.id })}
                  >
                    {u.name}
                  </button>
                ))}
            </div>
          )}
          {modal?.type === 'password' && (
            <label className="field">
              현재 비밀번호
              <PasswordInput
                autoComplete="current-password"
                value={modal.current}
                onChange={(e) =>
                  setModal({ ...modal, current: e.target.value })
                }
                required
              />
            </label>
          )}
          <label className="field">
            {['password', 'reset-password'].includes(modal?.type)
              ? '새 비밀번호'
              : '코드'}
            <PasswordInput
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={64}
              value={modal?.code ?? modal?.password ?? ''}
              onChange={(e) =>
                setModal({
                  ...modal,
                  ...(['password', 'reset-password'].includes(modal.type)
                    ? { password: e.target.value }
                    : { code: e.target.value }),
                })
              }
            />
          </label>
          {error && <div className="error">{error}</div>}
          <button
            className="primary wide"
            disabled={
              busy || (modal?.type === 'reset-password' && !modal.userId)
            }
          >
            확인
          </button>
        </form>
      </Modal>
      <Modal
        open={manager && modal?.type === 'rotation-alert'}
        onClose={close}
        title="전체 교체 내역"
        description="직원 알림은 관리자가 선택해서 보냅니다."
      >
        <div className="stack">
          {modal?.notice?.changes?.length ? (
            modal.notice.changes.map((change: any) => (
              <div className="next-row" key={change.employeeId}>
                <strong>{change.name}</strong>
                <span>
                  {change.from === null ? '대기' : change.from + '번'} →{' '}
                  {change.to === null ? '대기' : change.to + '번'}
                </span>
              </div>
            ))
          ) : (
            <p className="info">배정 변경 없음. 현재 배정을 유지합니다.</p>
          )}
        </div>
        {manager && (
          <button className="primary wide" onClick={openNotify}>
            출근 직원에게 알림 보내기
          </button>
        )}
        <button
          className="primary wide"
          onClick={() => {
            close();
            setTab('tables');
          }}
        >
          확인
        </button>
      </Modal>
      <Modal
        open={modal?.type === 'notice-alert'}
        onClose={close}
        title={modal?.notice?.title || '배정 알림'}
        description={modal?.notice?.body}
      >
        <button
          className="primary wide"
          onClick={() => {
            close();
            setTab('rotation');
          }}
        >
          확인
        </button>
      </Modal>
      {manager && notifyDraft && (
        <NotificationComposer
          key={notifyDraft.openedAt}
          draft={notifyDraft}
          data={data}
          busy={busy}
          error={error}
          open={!modal && !confirmation}
          onClose={() => {
            setNotifyDraft(null);
            setError('');
          }}
          onSend={perform}
        />
      )}
      <InstallModal open={modal?.type === 'install'} onClose={close} />
      <AlertDialog
        open={!!confirmation}
        onOpenChange={(value) => {
          if (!value) setConfirmation(null);
        }}
      >
        <AlertDialogContent className="product-dialog">
          <AlertDialogTitle>{confirmation?.title}</AlertDialogTitle>
          {confirmation?.description && (
            <AlertDialogDescription>
              {confirmation.description}
            </AlertDialogDescription>
          )}
          {error && <div className="error">{error}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <AlertDialogCancel disabled={busy}>취소</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={async (event: any) => {
                event.preventDefault();
                unlockAudio();
                if (await perform(confirmation.body, '반영했어요.'))
                  setConfirmation(null);
              }}
            >
              확인
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </Tabs>
  );
}
function InstallModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [browser, setBrowser] = useState<'Safari' | 'Chrome'>('Safari');
  const [android, setAndroid] = useState(false);
  const [nativeAndroid, setNativeAndroid] = useState(false);
  useEffect(() => {
    if (open) {
      const isAndroid = /Android/i.test(navigator.userAgent);
      setAndroid(isAndroid);
      setNativeAndroid(/\bJinsimwooAndroid\//.test(navigator.userAgent));
      setBrowser(
        isAndroid || /CriOS/i.test(navigator.userAgent) ? 'Chrome' : 'Safari',
      );
    }
  }, [open]);
  if (nativeAndroid)
    return (
      <Modal open={open} onClose={onClose} title="진심우 Android">
        <AppShare />
        <p>
          현재 설치 버전{' '}
          {navigator.userAgent.match(/JinsimwooAndroid\/([\d.]+)/)?.[1] ||
            '확인 필요'}
        </p>
        <p className="muted-caption">
          앱 종료·화면 잠금 시 푸시 알림은 지원하지 않습니다.
        </p>
        <a
          className="secondary wide"
          href="/android-source.html"
        >
          Android 빌드 안내
        </a>
      </Modal>
    );
  return (
    <Modal open={open} onClose={onClose} title="앱 공유 및 설치">
      <AppShare />
      {android && (
        <section className="surface stack">
          <a
            className="primary wide"
            href="/android-source.html"
          >
            Android 빌드 안내
          </a>
          <p className="muted-caption">
            저장소의 Android 폴더에서 디버그 앱을 빌드할 수 있습니다.
          </p>
        </section>
      )}
      <h3>홈 화면에 추가</h3>
      <div
        className="install-browser"
        role="group"
        aria-label="설치할 기기 선택"
      >
        {[false, true].map((value) => (
          <button
            type="button"
            key={String(value)}
            className={'choice ' + (android === value ? 'selected' : '')}
            aria-pressed={android === value}
            onClick={() => {
              setAndroid(value);
              setBrowser(value ? 'Chrome' : 'Safari');
            }}
          >
            {value ? '갤럭시·Android' : '아이폰'}
          </button>
        ))}
      </div>
      {!android && (
        <div
          className="install-browser"
          role="group"
          aria-label="설치할 브라우저 선택"
        >
          {(['Safari', 'Chrome'] as const).map((value) => (
            <button
              type="button"
              key={value}
              className={'choice ' + (browser === value ? 'selected' : '')}
              aria-pressed={browser === value}
              onClick={() => setBrowser(value)}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      <ol className="install-steps" aria-label={`${browser} 설치 순서`}>
        <li className="install-step">
          <div>
            <strong>{browser}에서 주소 열기</strong>
            <p>
              위 주소를 복사한 뒤 {browser} 앱을 직접 열고 주소창에
              붙여넣으세요. 카카오톡 안에서 열린 화면이라면 이 방법으로
              이동하세요.
            </p>
          </div>
        </li>
        <li className="install-step">
          <div>
            <strong>
              {android ? (
                '오른쪽 위 메뉴(⋮) 누르기'
              ) : (
                <>
                  <Share aria-hidden="true" /> 공유 버튼 누르기
                </>
              )}
            </strong>
            <p>
              {android
                ? 'Chrome 오른쪽 위 점 세 개(⋮)를 누르세요.'
                : browser === 'Safari'
                  ? '네모에서 위쪽 화살표가 나오는 버튼을 누르세요. 보이지 않으면 주소창 옆 더 보기(…) → 공유를 선택하세요.'
                  : '주소창 오른쪽의 공유 버튼(네모와 위쪽 화살표)을 누르세요.'}
            </p>
          </div>
        </li>
        <li className="install-step">
          <div>
            <strong>홈 화면에 추가 선택</strong>
            <p>
              {android
                ? '‘홈 화면에 추가’ 또는 ‘설치 및 바로가기 만들기’를 누른 뒤 ‘설치’를 선택하세요.'
                : '공유 메뉴의 목록을 위로 쓸어 올려 ‘홈 화면에 추가’를 누르세요.'}
            </p>
          </div>
        </li>
        <li className="install-step">
          <div>
            <strong>이름 확인 후 추가</strong>
            <p>
              {android
                ? '‘진심우’를 확인하고 ‘설치’를 누르세요. 설치가 끝나면 홈 화면이나 앱 목록에 아이콘이 생깁니다.'
                : '이름은 ‘진심우’로 지정하세요. ‘웹 앱으로 열기’ 옵션이 보이면 켜고 ‘추가’를 누르세요.'}
            </p>
          </div>
        </li>
        <li className="install-step">
          <div>
            <strong>진심우 아이콘으로 로그인</strong>
            <p>
              홈 화면으로 나가 진심우 아이콘을 누르세요. 로그인 화면에서 자동
              로그인을 선택하면 다음 실행 때 로그인이 유지됩니다.
            </p>
          </div>
        </li>
        <li className="install-step">
          <div>
            <strong>알림 허용</strong>
            <p>
              진심우 앱의 설정 → 알림 → ‘이 기기에서 알림 받기’를 켜고, 기기가
              묻는 창에서 ‘허용’을 누르세요.
            </p>
          </div>
        </li>
      </ol>
      <div className="install-help">
        <details>
          <summary>‘홈 화면에 추가’가 안 보일 때</summary>
          <p>
            {android
              ? 'Play 스토어에서 Chrome을 업데이트하고 이 주소를 다시 여세요.'
              : browser === 'Safari'
                ? '공유 목록 맨 아래의 ‘동작 편집’에서 ‘홈 화면에 추가’를 추가하세요.'
                : 'iOS와 Chrome을 최신 버전으로 업데이트한 뒤 다시 확인하세요. 메뉴가 없으면 Safari에서 같은 주소를 열어 추가할 수 있습니다.'}{' '}
            카카오톡 내부 화면이 아닌 {browser} 앱에서 진행하고 있는지도
            확인하세요.
          </p>
        </details>
        {android && (
          <details>
            <summary>‘실행 중지됨’이 표시될 때</summary>
            <p>
              Play 스토어에서 Chrome을 업데이트하고 휴대폰을 재시작하세요.
              계속되면 휴대폰 설정 → 애플리케이션 → 진심우 → 삭제 후, Chrome에서
              위 주소를 열어 다시 설치하세요.
            </p>
            <p>
              서버에 저장한 예약·직원 기록은 유지됩니다. 다시 로그인하고 알림을
              허용하세요.
            </p>
          </details>
        )}
        <details>
          <summary>설치 후 알림이 안 올 때</summary>
          <p>
            {android
              ? '휴대폰 설정 → 애플리케이션 → 진심우 → 알림에서 허용을 확인하세요. Chrome의 사이트 알림과 방해 금지 설정도 확인하세요.'
              : '홈 화면의 진심우 아이콘으로 실행했는지, iOS가 16.4 이상인지 확인하세요. 아이폰 설정 → 알림 → 진심우에서 알림 허용·잠금 화면·사운드를 확인하세요.'}
          </p>
          <p>
            전체 교체 알림은 출근 체크된 관리자만 받습니다. 신입·직원은 관리자가
            선택해 보낸 본인 알림을 받습니다. 손CEO는 테이블 활성화와 출근 처리
            알림을 받습니다.
          </p>
        </details>
        <div className="install-source">
          <a
            href={
              android
                ? 'https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=ko'
                : browser === 'Safari'
                  ? 'https://support.apple.com/ko-kr/guide/iphone/iph42ab2f3a7/ios'
                  : 'https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DiOS&hl=ko'
            }
            target="_blank"
            rel="noreferrer"
          >
            {browser === 'Safari' ? 'Apple' : 'Google'} 설치 안내
          </a>
        </div>
      </div>
      <button className="primary wide" onClick={onClose}>
        닫기
      </button>
    </Modal>
  );
}
