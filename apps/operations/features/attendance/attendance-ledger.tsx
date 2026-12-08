'use client';
import BrandLoading from '../ui/brand-loading';
import { useEffect, useId, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';

const statuses: Record<string, string> = {
  working: '근무 중',
  done: '퇴근',
  closed: '마감 처리',
  excluded: '근무 제외',
  review: '확인 필요',
};
type Entry = {
  id: string;
  person: string;
  date: string;
  name: string;
  inTime: string;
  outTime: string;
  nextIn: boolean;
  nextOut: boolean;
  minutes: number | null;
  status: string;
};
function monthBy(month: string, step: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7);
}
const duration = (n: number) =>
  n < 60
    ? n + '분'
    : Math.floor(n / 60) + '시간' + (n % 60 ? ' ' + (n % 60) + '분' : '');
const prettyDate = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  timeZone: 'Asia/Seoul',
});
export default function AttendanceLedger({ workDate }: { workDate: string }) {
  const [chosen, setChosen] = useState(''),
    [query, setQuery] = useState(''),
    [attempt, setAttempt] = useState(0);
  const month = chosen || workDate.slice(0, 7);
  const [result, setResult] = useState<{
      month: string;
      records: Entry[];
    } | null>(null),
    [error, setError] = useState('');
  const heading = useId();
  useEffect(() => {
    let stopped = false,
      request: AbortController | undefined;
    setResult(null);
    setError('');
    async function load() {
      if (document.hidden) return;
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch(
          '/api/work-history?month=' + encodeURIComponent(month),
          { cache: 'no-store', signal: current.signal },
        );
        const data = (await response.json()) as {
          month: string;
          records: Entry[];
          error?: string;
        };
        if (!response.ok)
          throw Error(data.error || '근태 기록을 불러오지 못했습니다.');
        if (!stopped && !current.signal.aborted) {
          setResult(data);
          setError('');
        }
      } catch (e) {
        if (!stopped && !current.signal.aborted) {
          setResult(null);
          setError(e instanceof Error ? e.message : '연결을 확인하세요.');
        }
      }
    }
    void load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    window.addEventListener('online', load);
    return () => {
      stopped = true;
      request?.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('online', load);
    };
  }, [month, attempt]);
  const days = useMemo(() => {
    const groups = new Map<string, Entry[]>();
    if (result?.month === month)
      for (const row of result.records) {
        if (!row.name.includes(query.trim())) continue;
        const rows = groups.get(row.date) || [];
        rows.push(row);
        groups.set(row.date, rows);
      }
    return [...groups];
  }, [result, month, query]);
  return (
    <section className="attendance-ledger" aria-label="직원 근태 기록">
      <div className="ledger-toolbar">
        <button
          className="icon-btn"
          aria-label="이전 달"
          onClick={() => setChosen(monthBy(month, -1))}
        >
          <ChevronLeft />
        </button>
        <label className="ledger-month">
          <span>
            {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월
          </span>
          <input
            type="month"
            aria-label="조회 월"
            value={month}
            onChange={(e) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value))
                setChosen(e.target.value);
            }}
          />
        </label>
        <button
          className="icon-btn"
          aria-label="다음 달"
          onClick={() => setChosen(monthBy(month, 1))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="ledger-search">
        <label className="account-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="근태 직원 이름 검색"
            placeholder="직원 이름 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button className="text-button" onClick={() => setChosen('')}>
          이번 달
        </button>
        <button
          className="icon-btn"
          aria-label="근태 새로고침"
          onClick={() => setAttempt((n) => n + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </div>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : result?.month !== month ? (
        <BrandLoading />
      ) : !days.length ? (
        <p className="ledger-empty">조회된 근태 기록이 없습니다.</p>
      ) : (
        days.map(([date, entries]) => (
          <section
            key={date}
            className="ledger-day"
            aria-labelledby={heading + date}
          >
            <header>
              <h3 id={heading + date}>
                {prettyDate.format(new Date(date + 'T12:00:00+09:00'))}
              </h3>
              <span>{new Set(entries.map((e) => e.person)).size}명</span>
            </header>
            {entries.map((entry) => (
              <article className="ledger-entry" key={entry.id}>
                <div className="ledger-identity">
                  <strong>{entry.name}</strong>
                  <span className={'ledger-status is-' + entry.status}>
                    {statuses[entry.status]}
                  </span>
                </div>
                <div className="ledger-times">
                  <span>
                    <small>출근</small>
                    {entry.nextIn && <em>익일 </em>}
                    {entry.inTime || '—'}
                  </span>
                  <span>
                    <small>퇴근</small>
                    {entry.nextOut && <em>익일 </em>}
                    {entry.outTime || '—'}
                  </span>
                  <span>
                    <small>근무</small>
                    {entry.minutes === null ? '—' : duration(entry.minutes)}
                  </span>
                </div>
              </article>
            ))}
          </section>
        ))
      )}
    </section>
  );
}
