'use client';
import BrandLoading from '../../features/ui/brand-loading';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DataGrid,
  renderTextEditor,
  type Column,
  type DataGridHandle,
} from 'react-data-grid';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  Moon,
  Printer,
  Redo2,
  Settings2,
  ShieldCheck,
  Sun,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  durationLabel,
  normalizeTime,
  reconcileDocuments,
  validateEdits,
  validDate,
  payrollTotals,
} from '@/domain/office/office-model.mjs';
import { userRoleLabel } from '@/domain/accounts/access.mjs';
import OfficePrint from './office-print';
import OfficeSchedule from './office-schedule';
import Logo from '../../features/ui/logo';
import { saveDeviceFile, printDocument } from '@/lib/device-files';
import officeWorkerUrl from './office-worker.ts?worker&url';
import type {
  OfficeDocument,
  OfficeEdits,
  OfficeRow,
  OfficeSnapshot,
} from './office-types';
import 'react-data-grid/lib/styles.css';
import './office.css';

const APP_URL = 'http://localhost:3000/';
const editableKeys = ['inTime', 'outTime', 'note'];
const money = (value: number | null | undefined) =>
  value == null ? '—' : value.toLocaleString('ko-KR');
const rowKey = (row: OfficeRow) => row.id;
type WorkerResult = {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
};

export default function OfficeApp() {
  const [snapshot, setSnapshot] = useState<OfficeSnapshot | null>(null);
  const snapshotRef = useRef<OfficeSnapshot | null>(null);
  const [auth, setAuth] = useState<'loading' | 'login' | 'forbidden' | 'ready'>(
    'loading',
  );
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(''),
    [progress, setProgress] = useState('');
  const [documents, setDocuments] = useState<OfficeDocument[]>([]);
  const [edits, setEdits] = useState<OfficeEdits>({});
  const editsRef = useRef<OfficeEdits>({});
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState(''),
    [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlyMissing, setOnlyMissing] = useState(false),
    [search, setSearch] = useState('');
  const [mode, setMode] = useState('review'),
    [dragging, setDragging] = useState(false);
  const [range, setRange] = useState({ from: '', to: '' });
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [mappingId, setMappingId] = useState('');
  const [mappingDraft, setMappingDraft] = useState<Record<string, any>>({});
  const mappings = useRef<Record<string, any>>({});
  const [printDocs, setPrintDocs] = useState<OfficeDocument[] | null>(null);
  const [autoPrint, setAutoPrint] = useState(false);
  const [dark, setDark] = useState(false);
  const [history, setHistory] = useState<{
    past: OfficeEdits[];
    future: OfficeEdits[];
  }>({ past: [], future: [] });
  const [saved, setSaved] = useState('{}');
  const [focusRow, setFocusRow] = useState<OfficeRow | null>(null);
  const [scheduleSelection, setScheduleSelection] = useState<{
    documentId: string;
    date: string;
  } | null>(null);
  const [pendingDate, setPendingDate] = useState('');
  const [mobileView, setMobileView] = useState('editor');
  const gridRef = useRef<DataGridHandle>(null);
  const input = useRef<HTMLInputElement>(null),
    worker = useRef<Worker | null>(null);
  const requests = useRef(new Map<string, WorkerResult>()),
    generation = useRef(0),
    working = useRef(false);
  const refreshPromise = useRef<Promise<OfficeSnapshot | null> | null>(null);
  const authEpoch = useRef(0);
  const dirty = JSON.stringify(edits) !== saved;

  function stopWorker() {
    worker.current?.terminate();
    worker.current = null;
    for (const pending of requests.current.values())
      pending.reject(Error('작업이 취소되었습니다.'));
    requests.current.clear();
    generation.current++;
  }
  function clearWorkspace() {
    stopWorker();
    setDocuments([]);
    setEdits({});
    editsRef.current = {};
    setMatches({});
    setSelected(new Set());
    setActiveId('');
    setPrintDocs(null);
    setMappingId('');
    setImportErrors([]);
    mappings.current = {};
    setHistory({ past: [], future: [] });
    setSaved('{}');
    setRange({ from: '', to: '' });
    setFocusRow(null);
    setSearch('');
    setOnlyMissing(false);
    setScheduleSelection(null);
    setPendingDate('');
    setMobileView('editor');
  }
  function newWorkspace() {
    if (
      !dirty ||
      window.confirm(
        '저장하지 않은 수정 내용이 있습니다. 새 작업을 시작할까요?',
      )
    )
      clearWorkspace();
  }
  const refresh = useCallback((): Promise<OfficeSnapshot | null> => {
    if (refreshPromise.current) return refreshPromise.current;
    const epoch = authEpoch.current;
    const operation = (async () => {
      try {
        const response = await fetch('/api/office', {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: AbortSignal.timeout(20000),
        });
        const value = (await response.json()) as OfficeSnapshot & {
          error?: string;
        };
        if (epoch !== authEpoch.current) return null;
        if ([401, 403].includes(response.status)) {
          clearWorkspace();
          setSnapshot(null);
          snapshotRef.current = null;
          setAuth(response.status === 401 ? 'login' : 'forbidden');
          setError(
            response.status === 403
              ? value.error || '접근 권한이 없습니다.'
              : '',
          );
          return null;
        }
        if (!response.ok) throw Error(value.error || '연결을 확인해 주세요.');
        const changedUser =
          !!snapshotRef.current &&
          snapshotRef.current.user.id !== value.user.id;
        if (changedUser) clearWorkspace();
        snapshotRef.current = value;
        setSnapshot(value);
        setAuth('ready');
        return changedUser ? null : value;
      } catch (cause) {
        if (epoch !== authEpoch.current) return null;
        setError((cause as Error).message || '연결을 확인해 주세요.');
        setAuth((previous) => (previous === 'loading' ? 'login' : previous));
        return null;
      }
    })();
    refreshPromise.current = operation;
    void operation.finally(() => {
      if (refreshPromise.current === operation) refreshPromise.current = null;
    });
    return operation;
  }, []);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    const loginError = new URLSearchParams(location.search).get('login');
    if (loginError)
      setError(
        loginError === 'limited'
          ? '로그인 시도가 많습니다. 10분 후 다시 시도해 주세요.'
          : '이름과 비밀번호를 확인해 주세요.',
      );
    void refresh();
    const onFocus = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = setInterval(onFocus, 60000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      authEpoch.current++;
      refreshPromise.current = null;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      stopWorker();
    };
  }, [refresh]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (!autoPrint || !printDocs) return;
    let cancelled = false;
    void document.fonts.ready.then(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!cancelled) {
            setAutoPrint(false);
            try { printDocument(); } catch (error) { setError((error as Error).message); }
          }
        }),
      ),
    );
    return () => {
      cancelled = true;
    };
  }, [autoPrint, printDocs]);

  function runWorker(type: string, payload: any = {}): Promise<any> {
    if (!worker.current) {
      worker.current = new Worker(officeWorkerUrl, { type: 'module' });
      worker.current.onmessage = ({ data }) => {
        if (data.progress) {
          setProgress(data.progress);
          return;
        }
        const pending = requests.current.get(data.id);
        if (!pending) return;
        requests.current.delete(data.id);
        data.error
          ? pending.reject(Error(data.error))
          : pending.resolve(data.value);
      };
      worker.current.onerror = () => {
        stopWorker();
        setError('파일 처리기가 중단되었습니다. 작업을 새로 열어 주세요.');
      };
    }
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      requests.current.set(id, { resolve, reject });
      worker.current!.postMessage({ id, type, payload });
    });
  }
  async function work(label: string, action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError((cause as Error).message || '작업을 완료하지 못했습니다.');
    } finally {
      working.current = false;
      setBusy('');
      setProgress('');
    }
  }
  const model = useMemo(
    () =>
      snapshot
        ? reconcileDocuments(documents, snapshot, edits, matches, range)
        : { documents: [], missingPeople: [], from: '', to: '' },
    [documents, snapshot, edits, matches, range],
  );
  const prepared = model.documents as OfficeDocument[];
  const current = prepared.find((doc) => doc.id === activeId) || prepared[0];
  const totals = current
    ? payrollTotals(current.rows, current.hourlyRate)
    : { minutes: 0, amount: null };
  const visibleRows =
    current?.rows.filter(
      (row) =>
        !onlyMissing ||
        ['missing', 'invalid', 'duplicate'].includes(row.status || ''),
    ) || [];
  const visibleDocs = prepared.filter((doc) =>
    `${doc.employeeName} ${doc.filename}`.includes(search),
  );
  const missingCount = prepared.reduce(
    (n, doc) =>
      n +
      doc.rows.filter((row) =>
        ['missing', 'invalid', 'duplicate'].includes(row.status || ''),
      ).length,
    0,
  );
  const mappingDoc = documents.find((doc) => doc.id === mappingId);
  const scheduleDate =
    scheduleSelection && scheduleSelection.documentId === current?.id
      ? scheduleSelection.date
      : current?.rows.find((row) => row.status === 'missing')?.date ||
        current?.rows[0]?.date ||
        snapshot?.workDate ||
        '';
  const availablePeople = new Set(
    prepared.flatMap((doc) => (doc.person ? [doc.person.key] : [])),
  );
  const missingDates = new Set(
    current?.rows
      .filter((row) =>
        ['missing', 'invalid', 'duplicate'].includes(row.status || ''),
      )
      .map((row) => row.date),
  );
  useEffect(() => {
    setFocusRow(null);
  }, [current?.id]);
  useEffect(() => {
    if (!pendingDate) return;
    if (!gridRef.current?.element?.clientHeight) return;
    const rowIdx = visibleRows.findIndex((row) => row.date === pendingDate);
    if (rowIdx >= 0) gridRef.current?.scrollToCell({ rowIdx });
    setPendingDate('');
  }, [pendingDate, visibleRows, mobileView]);
  function selectScheduleDate(date: string) {
    if (!current) return;
    setScheduleSelection({ documentId: current.id, date });
    const row = current.rows.find((row) => row.date === date);
    if (row) {
      if (!visibleRows.some((visible) => visible.id === row.id))
        setOnlyMissing(false);
      setFocusRow(row);
      setPendingDate(date);
    } else setFocusRow(null);
  }
  function selectSchedulePerson(key: string) {
    const doc = prepared.find((candidate) => candidate.person?.key === key);
    if (!doc) return;
    setActiveId(doc.id);
    setScheduleSelection({ documentId: doc.id, date: scheduleDate });
    setOnlyMissing(false);
    setPendingDate(scheduleDate);
    setSearch('');
    setMobileView('editor');
  }

  function updateEdits(next: OfficeEdits) {
    const previous = editsRef.current;
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    setHistory((state) => ({
      past: [...state.past.slice(-59), previous],
      future: [],
    }));
    editsRef.current = next;
    setEdits(next);
    setError('');
  }
  function editRows(rows: OfficeRow[]) {
    try {
      const next = { ...editsRef.current };
      for (const row of rows) {
        const previous = current?.rows.find((item) => item.id === row.id);
        if (!previous) continue;
        const patch = { ...next[row.id] };
        for (const field of ['inTime', 'outTime'] as const) {
          if (row[field] !== previous[field])
            patch[field] = normalizeTime(row[field]);
        }
        if (row.note !== previous.note) patch.note = row.note.slice(0, 1000);
        if (row.noWork !== previous.noWork) patch.noWork = row.noWork;
        next[row.id] = patch;
      }
      updateEdits(next);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  function undo(redo = false) {
    const list = redo ? history.future : history.past;
    if (!list.length) return;
    const next = list.at(-1)!;
    setHistory(
      redo
        ? {
            past: [...history.past, edits],
            future: history.future.slice(0, -1),
          }
        : {
            past: history.past.slice(0, -1),
            future: [...history.future, edits],
          },
    );
    editsRef.current = next;
    setEdits(next);
    setFocusRow(null);
  }
  function pasteCells(row: OfficeRow, key: string, text: string) {
    const startRow = visibleRows.findIndex((item) => item.id === row.id),
      startCol = columns.findIndex((column) => column.key === key);
    const lines = text.replaceAll('\r', '').replace(/\n$/, '').split('\n');
    if (lines.length > 1000 || startRow + lines.length > visibleRows.length)
      throw Error('붙여넣을 행 수가 현재 표의 범위를 넘습니다.');
    const changed = lines.map((line, index) => {
      const next = { ...visibleRows[startRow + index] };
      for (const [offset, value] of line.split('\t').entries()) {
        const field = columns[startCol + offset]?.key;
        if (!field || !editableKeys.includes(field))
          throw Error('출근·퇴근시간과 비고 칸에만 붙여넣을 수 있습니다.');
        if (field === 'inTime' || field === 'outTime')
          next[field] = normalizeTime(value);
        else next.note = value.slice(0, 1000);
      }
      return next;
    });
    editRows(changed);
    return changed[0];
  }
  function download(result: { bytes: Uint8Array; filename: string }) {
    return saveDeviceFile(
      new Blob([new Uint8Array(result.bytes)], {
        type: /\.zip$/i.test(result.filename)
          ? 'application/zip'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }), result.filename,
    );
  }
  async function importFiles(files: FileList | File[]) {
    const chosen = Array.from(files);
    if (!chosen.length) return;
    await work('파일 읽는 중', async () => {
      const live = await refresh();
      if (!live) return;
      if (
        chosen.length > 100 ||
        chosen.reduce((sum, file) => sum + file.size, 0) > 100 * 1024 * 1024 ||
        chosen.some((file) => file.size > 40 * 1024 * 1024)
      )
        throw Error('파일당 40MB, 전체 100MB·100개 이하로 나누어 주세요.');
      const ticket = generation.current;
      const inputs = await Promise.all(
        chosen.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const result = await runWorker('import', { files: inputs });
      if (ticket !== generation.current) return;
      const all = [...documents, ...result.documents];
      setDocuments(all);
      setImportErrors((previous) => [...previous, ...result.errors]);
      if (input.current) input.current.value = '';
      if (result.documents.length) {
        setActiveId(result.documents[0].id);
        setSelected(
          (previous) =>
            new Set([
              ...previous,
              ...result.documents
                .filter((d: OfficeDocument) => d.recognized && !d.hidden)
                .map((d: OfficeDocument) => d.id),
            ]),
        );
        if (mode === 'print') {
          const ready = reconcileDocuments(
            result.documents,
            live,
            {},
            {},
            {},
          ).documents.filter((d: OfficeDocument) => d.recognized && !d.hidden);
          if (ready.length) {
            validateEdits(ready);
            setPrintDocs(ready as OfficeDocument[]);
            setAutoPrint(true);
          }
        }
      } else
        setError(
          '읽을 수 있는 근태표가 없습니다. 아래 파일별 안내를 확인해 주세요.',
        );
    });
    if (input.current) input.current.value = '';
  }
  async function save(single = false) {
    await work('엑셀 저장 중', async () => {
      const live = await refresh();
      if (!live) return;
      const latest = reconcileDocuments(
        documents,
        live,
        editsRef.current,
        matches,
        range,
      ).documents as OfficeDocument[];
      const chosen = single
        ? latest.filter((doc) => doc.sourceId === current?.sourceId)
        : latest;
      validateEdits(chosen);
      const ticket = generation.current;
      const result = await runWorker('export', { documents: chosen, single });
      if (ticket !== generation.current) return;
      await download(result);
      if (!single) setSaved(JSON.stringify(edits));
      setNotice('수정본을 내려받았습니다. 원본 파일은 그대로 유지됩니다.');
    });
  }
  async function previewPrint() {
    await work('인쇄 준비 중', async () => {
      const live = await refresh();
      if (!live) return;
      const ready = reconcileDocuments(
        documents,
        live,
        edits,
        matches,
        range,
      ).documents.filter(
        (doc: OfficeDocument) => selected.has(doc.id) && doc.recognized,
      );
      if (!ready.length)
        throw Error('인쇄할 근태표를 왼쪽 목록에서 선택해 주세요.');
      validateEdits(ready);
      setPrintDocs(ready as OfficeDocument[]);
    });
  }
  const columns: Column<OfficeRow>[] = [
    {
      key: 'date',
      name: '날짜',
      width: 104,
      frozen: true,
      renderCell: ({ row }) => (
        <span className="office-date">
          {row.date.slice(5).replace('-', '.')}
          <small>
            {new Intl.DateTimeFormat('ko-KR', {
              weekday: 'short',
              timeZone: 'Asia/Seoul',
            }).format(new Date(row.date + 'T12:00:00+09:00'))}
          </small>
          {row.added && <span title="원본에 없는 날짜"> *</span>}
        </span>
      ),
    },
    ...(['inTime', 'outTime'] as const).map((key) => ({
      key,
      name: key === 'inTime' ? '실 출근시간' : '실 퇴근시간',
      width: 122,
      editable: !busy,
      renderEditCell: renderTextEditor,
      cellClass: (row: OfficeRow) =>
        (key === 'inTime' ? row.missingIn : row.missingOut)
          ? 'office-cell-missing'
          : '',
      renderCell: ({ row }: { row: OfficeRow }) => (
        <span
          title={
            row.appFilled?.includes(key)
              ? '진심우 앱 출퇴근 기록으로 보완'
              : `원본: ${row.original[key] || '빈칸'}`
          }
          className={row[key] !== row.original[key] ? 'office-changed' : ''}
        >
          {row[key] || (
            <span className="office-empty-cell">
              {(key === 'inTime' ? row.missingIn : row.missingOut)
                ? '입력 필요'
                : '—'}
            </span>
          )}
        </span>
      ),
    })),
    {
      key: 'minutes',
      name: '실 근무시간',
      width: 112,
      renderCell: ({ row }) => durationLabel(row.minutes ?? null),
    },
    {
      key: 'label',
      name: '확인 상태',
      width: 158,
      renderCell: ({ row }) => (
        <span className={`office-status office-status-${row.status}`}>
          {row.label}
        </span>
      ),
    },
    {
      key: 'plannedStart',
      name: '예정 출근',
      width: 105,
      renderCell: ({ row }) => (
        <span className="office-secondary">{row.plannedStart || '—'}</span>
      ),
    },
    {
      key: 'amount',
      name: '일급여',
      width: 117,
      cellClass: 'office-number',
      renderCell: ({ row }) => money(row.amount),
    },
    {
      key: 'note',
      name: '비고',
      minWidth: 190,
      renderEditCell: renderTextEditor,
      editable: !busy,
    },
  ];
  async function logout() {
    if (
      dirty &&
      !window.confirm('저장하지 않은 수정 내용이 있습니다. 로그아웃할까요?')
    )
      return;
    await work('로그아웃 중', async () => {
      authEpoch.current++;
      refreshPromise.current = null;
      const response = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'logout' }),
      });
      if (!response.ok)
        throw Error('로그아웃하지 못했습니다. 다시 시도해 주세요.');
      authEpoch.current++;
      refreshPromise.current = null;
      clearWorkspace();
      snapshotRef.current = null;
      setSnapshot(null);
      setAuth('login');
    });
  }
  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    document.documentElement.style.colorScheme = next ? 'dark' : 'light';
    try {
      localStorage.setItem('jw-theme', next ? 'dark' : 'light');
    } catch {}
  }
  const feedback = (
    <>
      {error && (
        <div className="office-feedback office-error" role="alert">
          {error}
          <button aria-label="오류 닫기" onClick={() => setError('')}>
            <X size={17} />
          </button>
        </div>
      )}
      {notice && (
        <div className="office-feedback" role="status">
          <Check size={16} />
          {notice}
        </div>
      )}
      {busy && (
        <div className="office-feedback" role="status" aria-live="polite">
          <BrandLoading size="inline" />
          {busy}
          {progress && ` · ${progress}`}
          <button
            onClick={() => {
              stopWorker();
              clearWorkspace();
              setNotice('작업을 취소했습니다. 파일을 다시 열어 주세요.');
            }}
          >
            작업 취소
          </button>
        </div>
      )}
    </>
  );

  if (auth === 'loading') return <BrandLoading size="screen" />;
  if (auth !== 'ready')
    return (
      <main className="office-login">
        <a className="office-return" href={APP_URL}>
          <ArrowLeft size={16} /> 진심우 앱
        </a>
        <section>
          <Logo compact />
          <h1>진심우 근태</h1>

          {auth === 'forbidden' ? (
            <>
              <ShieldCheck size={28} />
              <p>관리자·손CEO·개발자 계정으로 이용해 주세요.</p>
              <button className="office-button primary" onClick={logout}>
                다른 계정으로 로그인
              </button>
            </>
          ) : (
            <form method="post" action="/api/login?returnTo=office">
              <label>
                진심우 이름
                <input
                  name="username"
                  autoComplete="username"
                  required
                  maxLength={40}
                />
              </label>
              <label>
                비밀번호
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label className="office-check">
                <input name="autoLogin" type="checkbox" />
                로그인 유지
              </label>
              <button className="office-button primary" type="submit">
                진심우 계정으로 로그인
              </button>
            </form>
          )}
          {feedback}
        </section>
      </main>
    );

  return (
    <div className={'office-app' + (printDocs ? ' office-printing' : '')}>
      <header className="office-header office-no-print">
        <div className="office-brand">
          <Logo compact />
          <h1>근태</h1>
        </div>
        <div className="office-header-actions">
          <span className="office-account">
            {snapshot?.user.name}
            <small>{userRoleLabel(snapshot?.user)}</small>
          </span>
          <a
            className="office-button"
            href={APP_URL}
            aria-label="진심우 앱"
            title="진심우 앱"
          >
            <span>진심우 앱</span>
            <ArrowUpRight size={16} />
          </a>
          <button
            className="office-icon-button"
            onClick={toggleTheme}
            aria-label={dark ? '라이트모드' : '다크모드'}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            className="office-icon-button"
            onClick={logout}
            aria-label="로그아웃"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>
      <input
        ref={input}
        className="office-file-input"
        type="file"
        accept=".zip,.xlsx"
        multiple
        onChange={(event) =>
          event.target.files && void importFiles(event.target.files)
        }
        aria-label="ZIP 또는 엑셀 파일 선택"
      />
      {printDocs ? (
        <>
          <div className="office-print-toolbar office-no-print">
            <button
              className="office-button"
              onClick={() => {
                setPrintDocs(null);
                setAutoPrint(false);
              }}
            >
              <ArrowLeft size={17} /> 편집으로
            </button>
            <p>{printDocs.length}개 근태표</p>
            <button
              className="office-button primary"
              disabled={!!busy}
              onClick={() =>
                void work('인쇄 준비 중', async () => {
                  if (await refresh()) setAutoPrint(true);
                })
              }
            >
              <Printer size={17} /> 전체 인쇄
            </button>
          </div>
          <div className="office-no-print">{feedback}</div>
          <OfficePrint documents={printDocs} />
        </>
      ) : (
        <>
          <div className="office-messages">{feedback}</div>
          {documents.length === 0 ? (
            <main
              className="office-start"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void importFiles(event.dataTransfer.files);
              }}
            >
              <div className="office-start-heading">
                <h2>근태표 열기</h2>
              </div>
              <div
                className={'office-dropzone' + (dragging ? ' is-dragging' : '')}
              >
                <Upload size={36} strokeWidth={1.5} />
                <h3>ZIP 파일을 여기에 놓으세요</h3>

                <button
                  className="office-button primary"
                  disabled={!!busy}
                  onClick={() => input.current?.click()}
                >
                  <FolderOpen size={18} /> 파일 선택
                </button>
                <small>ZIP · XLSX / 파일당 40MB</small>
              </div>
              <fieldset className="office-start-mode">
                <legend>파일을 연 뒤</legend>
                <label className={mode === 'review' ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === 'review'}
                    onChange={() => setMode('review')}
                  />
                  <span>
                    <strong>누락 확인하고 인쇄</strong>
                  </span>
                </label>
                <label className={mode === 'print' ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === 'print'}
                    onChange={() => setMode('print')}
                  />
                  <span>
                    <strong>바로 일괄인쇄</strong>
                  </span>
                </label>
              </fieldset>
              <ImportErrors errors={importErrors} />
            </main>
          ) : (
            <main className="office-workbench" data-mobile-view={mobileView}>
              <aside className="office-files">
                <div className="office-files-title">
                  <h2>
                    근태표 <span>{prepared.length}</span>
                  </h2>
                  <button
                    className="office-icon-button"
                    title="파일 추가"
                    aria-label="파일 추가"
                    disabled={!!busy}
                    onClick={() => input.current?.click()}
                  >
                    <Upload size={18} />
                  </button>
                </div>
                <details className="office-mobile-tools">
                  <summary>직원 검색 · 인쇄 선택 · 새 작업</summary>
                  <input
                    aria-label="직원·파일 검색"
                    placeholder="직원·파일 검색"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <div>
                    <label className="office-check">
                      <input
                        type="checkbox"
                        checked={prepared
                          .filter((doc) => doc.recognized && !doc.hidden)
                          .every((doc) => selected.has(doc.id))}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? new Set(
                                  prepared
                                    .filter((doc) => doc.recognized && !doc.hidden)
                                    .map((doc) => doc.id),
                                )
                              : new Set(),
                          )
                        }
                      />
                      전체 인쇄 선택
                    </label>
                    <button
                      className="office-button"
                      disabled={!!busy}
                      onClick={newWorkspace}
                    >
                      새 작업
                    </button>
                  </div>
                </details>
                <input
                  className="office-search"
                  placeholder="직원·파일 검색"
                  aria-label="직원·파일 검색"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <label className="office-check office-select-all">
                  <input
                    type="checkbox"
                    checked={prepared
                      .filter((d) => d.recognized && !d.hidden)
                      .every((d) => selected.has(d.id))}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? new Set(
                              prepared
                                .filter((d) => d.recognized && !d.hidden)
                                .map((d) => d.id),
                            )
                          : new Set(),
                      )
                    }
                  />
                  전체 인쇄 선택
                </label>
                <div className="office-file-list">
                  {visibleDocs.map((doc) => (
                    <div
                      className={
                        'office-file-row' +
                        (doc.id === current?.id ? ' is-active' : '')
                      }
                      key={doc.id}
                    >
                      <input
                        type="checkbox"
                        aria-label={`${doc.employeeName} 인쇄 선택`}
                        disabled={!doc.recognized}
                        checked={selected.has(doc.id)}
                        onChange={(event) =>
                          setSelected((old) => {
                            const next = new Set(old);
                            event.target.checked
                              ? next.add(doc.id)
                              : next.delete(doc.id);
                            return next;
                          })
                        }
                      />
                      <button
                        onClick={() => {
                          setActiveId(doc.id);
                          setFocusRow(null);
                        }}
                      >
                        <span>{doc.person?.name || doc.employeeName}</span>
                        <small>
                          {doc.rows.filter((r) =>
                            ['missing', 'invalid', 'duplicate'].includes(
                              r.status || '',
                            ),
                          ).length > 0
                            ? `확인 필요 ${doc.rows.filter((r) => ['missing', 'invalid', 'duplicate'].includes(r.status || '')).length}건`
                            : doc.recognized
                              ? `${doc.rows.length}일 기록`
                              : '열 연결 필요'}
                        </small>
                        <small className="office-filename">
                          {doc.hidden ? '숨김 시트 · ' : ''}{doc.filename}
                        </small>
                      </button>
                    </div>
                  ))}
                </div>
                <div className="office-files-bottom">
                  <span>
                    확인 필요 <strong>{missingCount}건</strong>
                  </span>
                  <button
                    className="office-button"
                    disabled={!!busy}
                    onClick={newWorkspace}
                  >
                    새 작업
                  </button>
                </div>
              </aside>
              <div
                className="office-view-tabs"
                role="tablist"
                aria-label="근태 작업 화면"
              >
                {[
                  ['editor', '엑셀 편집'],
                  ['schedule', '근무 스케줄'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    role="tab"
                    aria-selected={mobileView === value}
                    onClick={() => setMobileView(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <section className="office-editor">
                <div className="office-editor-top">
                  <div>
                    <h2>{current?.person?.name || current?.employeeName}</h2>
                    <p>엑셀 편집</p>
                  </div>
                  <div className="office-actions">
                    <button
                      className="office-button"
                      disabled={!!busy}
                      onClick={() => void save()}
                    >
                      <FileSpreadsheet size={17} /> ZIP 저장
                    </button>
                    <button
                      className="office-button primary"
                      disabled={!!busy || !selected.size}
                      onClick={() => void previewPrint()}
                    >
                      <Printer size={17} /> 인쇄 미리보기{' '}
                      <span>{selected.size}</span>
                    </button>
                  </div>
                </div>
                {current && (
                  <>
                    <details
                      className="office-options"
                      open={!current.person || !current.hourlyRate}
                    >
                      <summary>파일 설정</summary>
                      <div className="office-controls">
                        <label>
                          진심우 직원
                          <select
                            value={current.person?.key || ''}
                            onChange={(event) =>
                              setMatches((previous) => ({
                                ...previous,
                                [current.id]: event.target.value,
                              }))
                            }
                          >
                            <option value="">직원 연결 선택</option>
                            {snapshot?.people.map((person) => (
                              <option key={person.key} value={person.key}>
                                {person.name}
                                {person.disabled ? ' (비활성)' : ''}
                                {snapshot.people.filter(
                                  (p) => p.name === person.name,
                                ).length > 1
                                  ? ` · ${person.key.slice(-6)}`
                                  : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          시급 (원)
                          <input
                            type="number"
                            min={0}
                            max={10000000}
                            step={1}
                            value={current.hourlyRate || ''}
                            placeholder="원본에서 확인"
                            onChange={(event) => {
                              const value =
                                event.target.value === ''
                                  ? null
                                  : Number(event.target.value);
                              if (
                                value === null ||
                                (Number.isInteger(value) &&
                                  value >= 0 &&
                                  value <= 10000000)
                              )
                                updateEdits({
                                  ...editsRef.current,
                                  ...Object.fromEntries(
                                    prepared
                                      .filter(
                                        (doc) =>
                                          doc.mappingKey === current.mappingKey,
                                      )
                                      .map((doc) => [
                                        `rate:${doc.id}`,
                                        { value },
                                      ]),
                                  ),
                                });
                            }}
                          />
                        </label>
                        <button
                          className="office-button"
                          disabled={!!busy || current.synthetic}
                          onClick={() => {
                            setMappingId(current.id);
                            setMappingDraft({
                              ...current.mapping,
                              employeeName: current.employeeName,
                            });
                          }}
                        >
                          <Settings2 size={16} /> 열 연결
                        </button>
                      </div>
                      <div className="office-period">
                        <span>스케줄 대조 기간</span>
                        <input
                          type="date"
                          aria-label="대조 시작일"
                          value={range.from || model.from}
                          onChange={(event) =>
                            setRange((old) => ({
                              ...old,
                              from: event.target.value,
                            }))
                          }
                        />
                        <span>~</span>
                        <input
                          type="date"
                          aria-label="대조 종료일"
                          value={range.to || model.to}
                          onChange={(event) =>
                            setRange((old) => ({
                              ...old,
                              to: event.target.value,
                            }))
                          }
                        />
                      </div>
                    </details>
                    {model.from > model.to && (
                      <p className="office-inline-warning">
                        대조 종료일을 시작일 이후로 지정해 주세요.
                      </p>
                    )}
                    {!current.person && (
                      <p className="office-inline-warning">
                        진심우 직원을 연결하면 예정 근무일의 빈칸을 찾을 수
                        있습니다.
                      </p>
                    )}
                    {current.warnings.map((warning) => (
                      <p className="office-inline-warning" key={warning}>
                        {warning}
                      </p>
                    ))}
                    <div className="office-grid-toolbar">
                      <label className="office-check">
                        <input
                          type="checkbox"
                          checked={onlyMissing}
                          onChange={(event) =>
                            setOnlyMissing(event.target.checked)
                          }
                        />
                        누락만 보기
                      </label>
                      <div>
                        <span>
                          {dirty
                            ? '저장 전'
                            : saved === '{}'
                              ? '수정 없음'
                              : '저장 완료'}
                        </span>
                        <button
                          className="office-icon-button"
                          aria-label="실행 취소"
                          disabled={!history.past.length || !!busy}
                          onClick={() => undo()}
                        >
                          <Undo2 size={18} />
                        </button>
                        <button
                          className="office-icon-button"
                          aria-label="다시 실행"
                          disabled={!history.future.length || !!busy}
                          onClick={() => undo(true)}
                        >
                          <Redo2 size={18} />
                        </button>
                      </div>
                    </div>
                    <DataGrid
                      ref={gridRef}
                      className="office-grid"
                      rowClass={(row) =>
                        row.date === scheduleDate
                          ? 'office-row-current'
                          : undefined
                      }
                      onActivePositionChange={({ row }) => {
                        if (row)
                          setScheduleSelection({
                            documentId: current.id,
                            date: row.date,
                          });
                      }}
                      aria-label={`${current.employeeName} 실근무시간 편집표`}
                      columns={columns}
                      rows={visibleRows}
                      getRowKey={rowKey}
                      rowHeight={44}
                      headerRowHeight={44}
                      onRowsChange={(rows, { indexes }) =>
                        editRows(indexes.map((index) => rows[index]))
                      }
                      onCellClick={({ column, row, setActivePosition }) => {
                        setFocusRow(row);
                        setScheduleSelection({
                          documentId: current.id,
                          date: row.date,
                        });
                        if (editableKeys.includes(column.key) && !busy)
                          setActivePosition({ enableEditor: true });
                      }}
                      onCellCopy={({ row, column }, event) => {
                        event.preventDefault();
                        event.clipboardData.setData(
                          'text/plain',
                          String(row[column.key as keyof OfficeRow] ?? ''),
                        );
                      }}
                      onCellPaste={({ row, column }, event) => {
                        if (!editableKeys.includes(column.key) || busy)
                          return row;
                        event.preventDefault();
                        try {
                          return pasteCells(
                            row,
                            column.key,
                            event.clipboardData.getData('text/plain'),
                          );
                        } catch (cause) {
                          setError((cause as Error).message);
                          return row;
                        }
                      }}
                      onCellKeyDown={(args, event) => {
                        if (
                          args.mode === 'ACTIVE' &&
                          (event.ctrlKey || event.metaKey) &&
                          event.key.toLowerCase() === 'z'
                        ) {
                          event.preventDefault();
                          event.preventGridDefault();
                          undo(event.shiftKey);
                        }
                      }}
                      renderers={{
                        noRowsFallback: (
                          <div className="office-grid-empty">
                            {current.recognized
                              ? '표시할 누락이 없습니다.'
                              : '열 연결을 지정하면 기록이 표시됩니다.'}
                          </div>
                        ),
                      }}
                    />
                    {focusRow && (
                      <div className="office-row-detail">
                        {current.rows.find((row) => row.id === focusRow.id)?.duplicate && (
                          <button type="button" className="office-button" disabled={!!busy}
                            onClick={() => updateEdits({ ...editsRef.current, [focusRow.id]: {
                              ...editsRef.current[focusRow.id], excludeDuplicate: !editsRef.current[focusRow.id]?.excludeDuplicate,
                            } })}>
                            {edits[focusRow.id]?.excludeDuplicate ? '제외 취소' : '중복 근무 제외'}
                          </button>
                        )}
                        <span>
                          {focusRow.date} 원본 · 출근{' '}
                          {focusRow.original.inTime || '빈칸'} / 퇴근{' '}
                          {focusRow.original.outTime || '빈칸'}
                        </span>
                        <button
                          className="office-button"
                          disabled={!!busy}
                          onClick={() => {
                            const row = current.rows.find(
                              (r) => r.id === focusRow.id,
                            );
                            if (!row) return;
                            if (row.inTime || row.outTime) {
                              setError(
                                '시간이 입력된 날은 근무 없음으로 표시할 수 없습니다.',
                              );
                              return;
                            }
                            updateEdits({
                              ...editsRef.current,
                              [row.id]: {
                                ...editsRef.current[row.id],
                                noWork: !row.noWork,
                              },
                            });
                          }}
                        >
                          {edits[focusRow.id]?.noWork
                            ? '근무 없음 확인 취소'
                            : '근무 없음으로 확인'}
                        </button>
                        <button
                          className="office-icon-button"
                          aria-label="선택 행 닫기"
                          onClick={() => setFocusRow(null)}
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}
                    <div className="office-totals">
                      <span>
                        실근무시간{' '}
                        <strong>{durationLabel(totals.minutes)}</strong>
                      </span>
                      <span>
                        급여 합계{' '}
                        <strong>
                          {totals.amount == null
                            ? (current.rows.some(row => row.overlap) ? '중복 확인 필요' : '시급 확인 필요')
                            : money(totals.amount) + '원'}
                        </strong>
                      </span>
                      <button
                        className="office-button"
                        disabled={!!busy}
                        onClick={() => void save(true)}
                      >
                        현재 파일 저장
                      </button>
                    </div>
                  </>
                )}
                {model.missingPeople.length > 0 && (
                  <details className="office-details">
                    <summary>
                      근태표가 없는 예정 근무자 {model.missingPeople.length}명
                    </summary>
                    {model.missingPeople.map((person: any) => (
                      <div className="office-missing-person" key={person.key}>
                        <span>
                          {person.name} · {person.dates.length}일
                        </span>
                        <button
                          className="office-button"
                          disabled={!!busy}
                          onClick={() => {
                            const id = `new:${crypto.randomUUID()}`;
                            const doc: OfficeDocument = {
                              id,
                              sourceId: id,
                              filename: `${person.name}.xlsx`,
                              sheetName: '누락 보완',
                              sheetId: 1,
                              mappingKey: id,
                              mapping: {},
                              columns: [],
                              preview: [],
                              recognized: true,
                              synthetic: true,
                              hourlyRate: null,
                              originalRate: null,
                              employeeName: person.name,
                              rows: [],
                              warnings: [
                                '스케줄 기준으로 만든 보완표입니다. 실제 출퇴근시간을 확인해 주세요.',
                              ],
                            };
                            setDocuments((previous) => [...previous, doc]);
                            setMatches((previous) => ({
                              ...previous,
                              [id]: person.key,
                            }));
                            setSelected(
                              (previous) => new Set([...previous, id]),
                            );
                            setActiveId(id);
                          }}
                        >
                          보완표 만들기
                        </button>
                      </div>
                    ))}
                  </details>
                )}
                <ImportErrors errors={importErrors} />
              </section>
              {current && snapshot && (
                <OfficeSchedule
                  snapshot={snapshot}
                  date={scheduleDate}
                  personKey={current.person?.key}
                  availablePeople={availablePeople}
                  missingDates={missingDates}
                  busy={!!busy}
                  onDate={selectScheduleDate}
                  onPerson={selectSchedulePerson}
                  onRefresh={() =>
                    void work('스케줄 새로고침 중', async () => {
                      await refresh();
                    })
                  }
                />
              )}
            </main>
          )}
          {mappingDoc && (
            <OfficeDialog close={() => setMappingId('')}>
              <header>
                <div>
                  <h2 id="office-mapping-title">엑셀 열 연결</h2>
                  <p>
                    {mappingDoc.filename} · {mappingDoc.sheetName}
                  </p>
                </div>
                <button
                  className="office-icon-button"
                  aria-label="열 연결 닫기"
                  onClick={() => setMappingId('')}
                >
                  <X size={20} />
                </button>
              </header>
              <div className="office-mapping-fields">
                {[
                  ['date', '날짜'],
                  ['name', '이름'],
                  ['clockIn', '실 출근시간'],
                  ['clockOut', '실 퇴근시간'],
                  ['duration', '실 근무시간'],
                  ['payIn', '근무시간 출근'],
                  ['payOut', '근무시간 퇴근'],
                  ['payDuration', '근무시간 합계 열'],
                  ['dayPay', '일급여'],
                  ['note', '비고'],
                ].map(([key, name]) => (
                  <label key={key}>
                    {name}
                    <select
                      value={mappingDraft[key] || 0}
                      onChange={(event) =>
                        setMappingDraft((old) => ({
                          ...old,
                          [key]: Number(event.target.value),
                        }))
                      }
                    >
                      <option value={0}>없음</option>
                      {mappingDoc.columns.map((column) => (
                        <option key={column.value} value={column.value}>
                          {column.label}열
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  첫 데이터 행
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={mappingDraft.dataStart || 1}
                    onChange={(event) =>
                      setMappingDraft((old) => ({
                        ...old,
                        dataStart: Number(event.target.value),
                      }))
                    }
                  />
                </label>
                <label>
                  이름 열이 없을 때
                  <input
                    value={mappingDraft.employeeName || ''}
                    maxLength={40}
                    onChange={(event) =>
                      setMappingDraft((old) => ({
                        ...old,
                        employeeName: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>
              <div className="office-sheet-preview">
                <table>
                  <thead>
                    <tr>
                      <th>행</th>
                      {mappingDoc.columns.slice(0, 24).map((col) => (
                        <th key={col.value}>{col.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {mappingDoc.preview.map((row, i) => (
                      <tr key={i}>
                        <th>{i + 1}</th>
                        {row.map((value, c) => (
                          <td key={c}>{value}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer>
                <span>
                  열 연결을 바꾸면 이 파일의 입력 중인 수정은 초기화됩니다.
                </span>
                <button
                  className="office-button primary"
                  disabled={!!busy}
                  onClick={() =>
                    void work('열 연결 적용 중', async () => {
                      if (
                        !mappingDraft.date ||
                        !mappingDraft.clockIn ||
                        !mappingDraft.clockOut ||
                        new Set([
                          mappingDraft.date,
                          mappingDraft.clockIn,
                          mappingDraft.clockOut,
                        ]).size !== 3
                      )
                        throw Error(
                          '날짜·출근·퇴근은 서로 다른 열로 선택해 주세요.',
                        );
                      if (
                        !Number.isInteger(mappingDraft.dataStart) ||
                        mappingDraft.dataStart < 1 ||
                        mappingDraft.dataStart > 5000
                      )
                        throw Error('첫 데이터 행을 1~5000 사이로 지정하세요.');
                      if (!(await refresh())) return;
                      const nextMappings = {
                        ...mappings.current,
                        [mappingDoc.mappingKey]: mappingDraft,
                      };
                      const result = await runWorker('remap', {
                        sourceId: mappingDoc.sourceId,
                        mappings: nextMappings,
                      });
                      mappings.current = nextMappings;
                      const removed = documents.filter(
                        (doc) => doc.sourceId === mappingDoc.sourceId,
                      );
                      const rowIds = new Set(
                        removed.flatMap((doc) => [
                          ...doc.rows.map((r) => r.id),
                          `rate:${doc.id}`,
                          ...(prepared
                            .find((d) => d.id === doc.id)
                            ?.rows.map((r) => r.id) || []),
                        ]),
                      );
                      const next = Object.fromEntries(
                        Object.entries(editsRef.current).filter(
                          ([id]) => !rowIds.has(id),
                        ),
                      );
                      setDocuments((previous) => [
                        ...previous.filter(
                          (d) => d.sourceId !== mappingDoc.sourceId,
                        ),
                        ...result,
                      ]);
                      editsRef.current = next;
                      setEdits(next);
                      setHistory({ past: [], future: [] });
                      setSelected(
                        (previous) =>
                          new Set(
                            [...previous]
                              .filter((id) => !removed.some((d) => d.id === id))
                              .concat(
                                result
                                  .filter((d: OfficeDocument) => d.recognized && !d.hidden)
                                  .map((d: OfficeDocument) => d.id),
                              ),
                          ),
                      );
                      setActiveId(result[0]?.id || '');
                      setMappingId('');
                      setNotice('열 연결을 적용했습니다.');
                    })
                  }
                >
                  열 연결 적용
                </button>
              </footer>
              {feedback}
            </OfficeDialog>
          )}
        </>
      )}
    </div>
  );
}
function ImportErrors({ errors }: { errors: string[] }) {
  return errors.length ? (
    <details className="office-details" open>
      <summary>파일 확인 안내 {errors.length}건</summary>
      <ul>
        {errors.map((error, index) => (
          <li key={index}>{error}</li>
        ))}
      </ul>
    </details>
  ) : null;
}
function OfficeDialog({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="office-dialog"
      ref={ref}
      aria-labelledby="office-mapping-title"
      onCancel={close}
    >
      <section className="office-mapping">{children}</section>
    </dialog>
  );
}
