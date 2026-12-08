'use client';
import BrandLoading from '../ui/brand-loading';
import { useEffect, useState } from 'react';

const clock = (at: number | null) =>
  at
    ? new Date(at).toLocaleTimeString('ko-KR', {
        timeZone: 'Asia/Seoul',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';
export default function WorkRecords({
  userId,
  showHeading = true,
}: {
  userId: string;
  showHeading?: boolean;
}) {
  const [records, setRecords] = useState<any[] | null>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setRecords(null);
    setError('');
    void fetch('/api/work-history?userId=' + encodeURIComponent(userId), {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const data: any = await response.json();
        if (!response.ok)
          throw Error(data.error || '근무 기록을 불러오지 못했습니다.');
        return data.records;
      })
      .then((value) => {
        if (!controller.signal.aborted) setRecords(value);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason.message || '근무 기록을 불러오지 못했습니다.');
      });
    return () => controller.abort();
  }, [userId, retry]);
  return (
    <section className="work-records" aria-label="직원 근무 기록">
      {showHeading && <h3>근무 기록</h3>}
      <p className="muted-caption">현재 근무 · 최근 마무리한 근무 30회 기준</p>
      {error ? (
        <div role="alert">
          <p className="error">{error}</p>
          <button
            type="button"
            className="text-button"
            onClick={() => setRetry((value) => value + 1)}
          >
            다시 불러오기
          </button>
        </div>
      ) : records === null ? (
        <BrandLoading />
      ) : (
        <>
          <p className="work-summary">
            출근 기록 {records.filter((record) => record.worked).length}회
          </p>
          {records.length ? (
            records.map((record) => (
              <div key={record.shiftId} className="work-record-row">
                <div>
                  <strong>
                    {record.date}
                    {record.current ? ' · 현재' : ''}
                  </strong>
                  <span>
                    {record.removed
                      ? '명단 제외'
                      : record.current
                        ? (
                            {
                              pending: '미출근',
                              present: '출근',
                              left: '퇴근',
                            } as Record<string, string>
                          )[record.attendance]
                        : record.worked
                          ? '근무 완료'
                          : '미출근'}
                  </span>
                </div>
                <p>
                  출근 {clock(record.inAt)} ·{' '}
                  {record.outSource === 'finish-shift' ? '마무리' : '퇴근'}{' '}
                  {clock(record.outAt)}
                  <br />
                  테이블 {record.tableMinutes}분 · 대기 {record.waitingMinutes}
                  분
                </p>
                {record.attendanceEvents?.length > 0 && (
                  <details className="attendance-audit">
                    <summary>출퇴근 처리 내역</summary>
                    {record.attendanceEvents.map(
                      (entry: any, index: number) => (
                        <div key={index}>
                          <span>
                            {entry.kind} · {entry.by}
                          </span>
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
                      ),
                    )}
                  </details>
                )}
              </div>
            ))
          ) : (
            <p className="muted-caption">기록 없음</p>
          )}
          <p className="muted-caption">
            시간 기록은 이번 변경 이후 출근 체크부터 제공됩니다. 테이블·대기는
            교체 타이머 운영 중 누적 시간입니다.
          </p>
        </>
      )}
    </section>
  );
}
