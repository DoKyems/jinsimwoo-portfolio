'use client';
import { LogOut, RotateCw } from 'lucide-react';
import Logo from '../ui/logo';
import ReservationBoard from './reservation-board';

export default function TabletReservations({
  reservations,
  now,
  connected,
  busy,
  error,
  onRefresh,
  onLogout,
  onEditingChange,
}: {
  reservations: any[];
  now: number;
  connected: boolean;
  busy: boolean;
  error: string;
  onRefresh: () => void;
  onLogout: () => void;
  onEditingChange: (value: boolean) => void;
}) {
  return (
    <div className="app-tabs view-tables tablet-view">
      <main className="workspace">
        <div className="content-width">
          <header className="page-header app-topbar">
            <div className="brand-home">
              <Logo compact />
            </div>
            <div className="page-heading">
              <h1>예약 현황</h1>
            </div>
            <div className="header-actions">
              <span className="badge">태블릿</span>
              <button
                className="icon-btn"
                aria-label="예약 새로고침"
                onClick={onRefresh}
                disabled={busy}
              >
                <RotateCw size={18} />
              </button>
              <button
                className="icon-btn"
                aria-label="로그아웃"
                onClick={onLogout}
                disabled={busy}
              >
                <LogOut size={18} />
              </button>
            </div>
          </header>
          {!connected && (
            <div className="notification-status" role="status">
              연결 끊김 · 자동 재연결 중
            </div>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <section
            className="tables-view tablet-reservations"
            aria-label="예약 현황"
          >
            <ReservationBoard
              reservations={reservations}
              tables={[]}
              now={now}
              manager={false}
              smsReady={false}
              busy={busy}
              connected={connected}
              error=""
              perform={async () => false}
              onEditingChange={onEditingChange}
            />
          </section>
        </div>
      </main>
    </div>
  );
}
