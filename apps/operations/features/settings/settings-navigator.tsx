'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight, Search, X } from 'lucide-react';

type Category = {
  id: string;
  title: string;
  description: string;
  group: string;
  keywords: string;
  icon: ReactNode;
  content: ReactNode;
};
const normalize = (value: string) =>
  value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '');

export default function SettingsNavigator({
  categories,
  profile,
}: {
  categories: Category[];
  profile?: { name: string; role: string };
}) {
  const [page, setPage] = useState('main');
  const [query, setQuery] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const returnTo = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);
  const active = categories.find((category) => category.id === page);
  useEffect(() => {
    if (page !== 'main' && !active) {
      setPage('main');
      return;
    }
    const workspace = root.current?.closest('.workspace') as HTMLElement | null;
    if (active) {
      workspace?.scrollTo({ top: 0, behavior: 'instant' });
      heading.current?.focus({ preventScroll: true });
    } else if (returnTo.current) {
      workspace?.scrollTo({ top: listScroll.current, behavior: 'instant' });
      buttons.current.get(returnTo.current)?.focus({ preventScroll: true });
      returnTo.current = null;
    }
  }, [page, active?.id]);

  if (active)
    return (
      <div
        ref={root}
        className={'settings-detail settings-detail-' + active.id}
      >
        <header className="settings-detail-header">
          <button
            className="icon-btn"
            aria-label="설정 목록으로 돌아가기"
            onClick={() => {
              returnTo.current = active.id;
              setPage('main');
            }}
          >
            <ArrowLeft size={20} />
          </button>
          <h2 ref={heading} tabIndex={-1}>
            {active.title}
          </h2>
        </header>
        <div className="settings-detail-content">{active.content}</div>
      </div>
    );
  const search = normalize(query);
  const matches = categories.filter((category) =>
    normalize(
      category.title + category.description + category.keywords,
    ).includes(search),
  );
  const groups = [...new Set(matches.map((category) => category.group))];
  return (
    <div ref={root} className="settings-home">
      {profile && (
        <div className="settings-profile">
          <span className="settings-profile-avatar" aria-hidden="true">
            {profile.name.slice(0, 1)}
          </span>
          <div>
            <h2>{profile.name}</h2>
            <p>{profile.role}</p>
          </div>
        </div>
      )}
      <div className="settings-search">
        <Search size={18} aria-hidden="true" />
        <input
          ref={searchInput}
          type="search"
          placeholder="설정 검색"
          aria-label="설정 검색"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {!!query && (
          <button
            className="icon-btn"
            aria-label="설정 검색 지우기"
            onClick={() => {
              setQuery('');
              searchInput.current?.focus();
            }}
          >
            <X size={17} />
          </button>
        )}
      </div>
      {groups.map((group) => (
        <section className="settings-group" key={group} aria-label={group}>
          <h2>{group}</h2>
          <div className="settings-category-list">
            {matches
              .filter((category) => category.group === group)
              .map((category) => (
                <button
                  className="settings-category"
                  key={category.id}
                  ref={(element) => {
                    if (element) buttons.current.set(category.id, element);
                    else buttons.current.delete(category.id);
                  }}
                  onClick={() => {
                    listScroll.current =
                      root.current?.closest('.workspace')?.scrollTop || 0;
                    setPage(category.id);
                  }}
                >
                  <span className="icon-box" aria-hidden="true">
                    {category.icon}
                  </span>
                  <span>
                    <strong>{category.title}</strong>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              ))}
          </div>
        </section>
      ))}
      {!matches.length && (
        <p className="settings-no-results" role="status">
          일치하는 설정이 없습니다.
        </p>
      )}
    </div>
  );
}
