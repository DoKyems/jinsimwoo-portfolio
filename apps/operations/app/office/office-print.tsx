import { durationLabel, payrollTotals } from '@/domain/office/office-model.mjs';
import type { OfficeDocument } from './office-types';
export default function OfficePrint({
  documents,
}: {
  documents: OfficeDocument[];
}) {
  return (
    <div className="office-print-pages">
      {documents.flatMap((doc) => {
        const totals = payrollTotals(doc.rows, doc.hourlyRate);
        const pages = Array.from(
          { length: Math.max(1, Math.ceil(doc.rows.length / 31)) },
          (_, index) => doc.rows.slice(index * 31, index * 31 + 31),
        );
        const incomplete = doc.rows.filter((r) =>
          ['missing', 'invalid', 'duplicate'].includes(r.status || ''),
        ).length;
        return pages.map((rows, index) => (
          <article className="office-print-page" key={`${doc.id}-${index}`}>
            <header>
              <div>
                <span>진심우</span>
                <h1>급여 시간 기록부</h1>
              </div>
              <p>
                {index + 1} / {pages.length}
              </p>
            </header>
            <div className="office-print-meta">
              <strong>{doc.person?.name || doc.employeeName}</strong>
              <span>
                {doc.rows[0]?.date} ~ {doc.rows.at(-1)?.date}
              </span>
              <span>
                시급{' '}
                {doc.hourlyRate
                  ? doc.hourlyRate.toLocaleString('ko-KR') + '원'
                  : '미설정'}
              </span>
            </div>
            {incomplete > 0 && (
              <p className="office-print-notice">
                확인 필요 {incomplete}건 · 아래 합계는 입력된 기록 기준입니다.
              </p>
            )}
            <table>
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>요일</th>
                  <th>실 출근시간</th>
                  <th>실 퇴근시간</th>
                  <th>실 근무시간</th>
                  <th>일급여</th>
                  <th>비고</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.date}</td>
                    <td>
                      {new Intl.DateTimeFormat('ko-KR', {
                        weekday: 'short',
                        timeZone: 'Asia/Seoul',
                      }).format(new Date(row.date + 'T12:00:00+09:00'))}
                    </td>
                    <td>
                      {row.inTime || <span className="office-print-blank" />}
                    </td>
                    <td>
                      {row.outTime || <span className="office-print-blank" />}
                    </td>
                    <td>{durationLabel(row.minutes ?? null)}</td>
                    <td>{row.amount?.toLocaleString('ko-KR') ?? '—'}</td>
                    <td>
                      {row.noWork ? '근무 없음 확인 · ' : ''}
                      {row.note}
                      {row.appFilled?.length ? ' ' + row.label : ''}
                      {row.added ? ' (누락 보완)' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {index === pages.length - 1 && (
              <div className="office-print-total">
                <span>
                  입력된 실근무시간{' '}
                  <strong>{durationLabel(totals.minutes)}</strong>
                </span>
                <span>
                  급여 합계{' '}
                  <strong>
                    {totals.amount == null
                      ? '시급 확인 필요'
                      : totals.amount.toLocaleString('ko-KR') + '원'}
                  </strong>
                </span>
              </div>
            )}
            <footer>
              실근무시간 기준 ·{' '}
              {doc.hourlyRate
                ? '총 근무 분 기준 / 원 단위 반올림'
                : '시급 미설정 / 원본 급여 참고'}
              <span>
                {doc.filename} · {doc.sheetName}
              </span>
            </footer>
          </article>
        ));
      })}
    </div>
  );
}
