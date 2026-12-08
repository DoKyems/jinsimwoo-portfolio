import type { ReactNode } from 'react';
import { staffSections } from '@/domain/accounts/staff-directory.mjs';

export default function StaffSections({
  people,
  query = '',
  children,
}: {
  people: any[];
  query?: string;
  children: (person: any) => ReactNode;
}) {
  const groups = staffSections(people, query);
  if (!groups.length) return <p className="muted-caption">직원 없음</p>;
  return (
    <div className="staff-sections">
      {groups.map((group) => (
        <section
          key={group.key}
          className="staff-section"
          aria-label={group.label}
        >
          <h3>
            {group.label} <span>{group.people.length}명</span>
          </h3>
          <div className="account-list">{group.people.map(children)}</div>
        </section>
      ))}
    </div>
  );
}
