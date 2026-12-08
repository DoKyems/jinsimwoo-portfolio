'use client';
import { useEffect, useState } from 'react';
import {
  Ticket,
  Info,
  MapPin,
  Share2,
  Copy,
  Check,
  Phone,
  Navigation,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import Logo from '../ui/logo';
import BrandLoading from '../ui/brand-loading';
import { formatPhone } from '@/domain/accounts/accounts.mjs';
import {
  fullReservationDate,
  shopDetails,
} from '@/domain/reservations/reservation-details.mjs';

export type GuestDetails = {
  name: string;
  date: string;
  time: string;
  guests: number;
  phone: string;
  shop: typeof shopDetails;
};
export default function GuestReservation({ token }: { token: string }) {
  const [details, setDetails] = useState<GuestDetails | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [url, setUrl] = useState('');
  useEffect(() => {
    let controller: AbortController | undefined;
    let lastRefresh = 0;
    const refresh = async () => {
      if (
        document.visibilityState === 'hidden' ||
        Date.now() - lastRefresh < 2000
      )
        return;
      lastRefresh = Date.now();
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch(
          '/api/reservation-info/' + encodeURIComponent(token),
          {
            cache: 'no-store',
            signal: request.signal,
          },
        );
        if (request.signal.aborted) return;
        if (!response.ok) {
          setDetails(null);
          setError('예약 정보를 확인할 수 없습니다. 매장으로 문의해주세요.');
          return;
        }
        const data = (await response.json()) as GuestDetails;
        if (request.signal.aborted) return;
        setDetails(data);
        setError('');
        setUrl(window.location.href);
      } catch {
        if (!request.signal.aborted)
          setError('연결을 확인한 후 다시 시도해주세요.');
      }
    };
    void refresh();
    const onVisible = () => {
      void refresh();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(onVisible, 30000);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token]);
  const shop = details?.shop || shopDetails;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setCopyError('');
    } catch {
      setCopyError('아래 주소를 길게 눌러 복사해주세요.');
    }
  };
  return (
    <main className="guest-page">
      <div className="guest-shell">
        <header className="guest-hero">
          <Logo />
          <h1>진심우</h1>
        </header>
        <section className="guest-section guest-booking">
          <h2>
            <Ticket />
            예약내용
          </h2>
          {error ? (
            <p className="guest-error" role="alert">
              {error}
            </p>
          ) : !details ? (
            <BrandLoading label="예약 정보 로딩 중" />
          ) : (
            <dl className="guest-booking-fields">
              <div>
                <dt>예약자</dt>
                <dd>{details.name}님</dd>
              </div>
              <div>
                <dt>날짜</dt>
                <dd>{fullReservationDate(details.date)}</dd>
              </div>
              <div>
                <dt>시간</dt>
                <dd>
                  {new Date(
                    `${details.date}T${details.time}:00+09:00`,
                  ).toLocaleTimeString('ko-KR', {
                    timeZone: 'Asia/Seoul',
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true,
                  })}
                </dd>
              </div>
              <div>
                <dt>인원</dt>
                <dd>{details.guests}명</dd>
              </div>
              <div>
                <dt>예약자 전화번호</dt>
                <dd>
                  {details.phone ? (
                    <a href={`tel:${details.phone}`}>
                      {formatPhone(details.phone)}
                    </a>
                  ) : (
                    '미등록'
                  )}
                </dd>
              </div>
            </dl>
          )}
        </section>
        <section className="guest-section">
          <h2>
            <Info />
            매장안내
          </h2>
          <p className="guest-hours">
            오픈 <strong>{shop.hours}</strong>
          </p>
        </section>
        <section className="guest-section guest-location">
          <h2>
            <MapPin />
            매장 위치 보기
          </h2>
          <iframe
            className="guest-map"
            title="진심우 매장 위치 카카오맵"
            loading="lazy"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
            src="/store-map.html"
          />
          <div className="guest-address">
            <div>
              <strong>진심우</strong>
              <a href={shop.mapUrl} target="_blank" rel="noreferrer">
                네이버 지도
              </a>
            </div>
            <p>{shop.address}</p>
            <p>{shop.parking}</p>
          </div>
          <div className="guest-location-actions">
            <a
              href={`tel:${shop.phone}`}
              data-slot="button"
              className={buttonVariants({ variant: 'outline' })}
            >
              <Phone />
              매장 전화
            </a>
            <a
              href={shop.mapUrl}
              target="_blank"
              rel="noreferrer"
              data-slot="button"
              className={buttonVariants({ variant: 'outline' })}
            >
              <Navigation />
              네이버 길찾기
            </a>
          </div>
        </section>
        {details && (
          <section className="guest-section">
            <h2>
              <Share2 />
              공유하기
            </h2>
            <div className="guest-share">
              <input
                aria-label="예약 안내 주소"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
              />
              <Button onClick={copy}>
                {copied ? <Check /> : <Copy />}
                {copied ? '복사 완료' : 'URL 복사'}
              </Button>
            </div>
            {copyError && (
              <output className="muted-caption">{copyError}</output>
            )}
          </section>
        )}
        <footer className="guest-footer">진심우</footer>
      </div>
    </main>
  );
}
