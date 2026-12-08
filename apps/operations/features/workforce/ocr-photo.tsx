'use client';
import { useEffect, useRef, useState } from 'react';
import type { CropRegion } from './ocr-client';

export default function OcrPhoto({
  file,
  busy,
  onRead,
}: {
  file: File;
  busy: boolean;
  onRead: (region?: CropRegion) => void;
}) {
  const [url, setUrl] = useState('');
  const [region, setRegion] = useState<CropRegion | null>(null);
  const anchor = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const nextUrl = URL.createObjectURL(file);
    setUrl(nextUrl);
    setRegion(null);
    return () => URL.revokeObjectURL(nextUrl);
  }, [file]);
  return (
    <details className="ocr-photo">
      <summary>사진 확인 · 이름 영역만 다시 읽기</summary>
      <p className="muted-caption">
        사진에서 오늘 출근할 이름 영역을 손가락으로 드래그하세요.
      </p>
      <div
        className="ocr-photo-selection"
        onPointerDown={(event) => {
          if (busy || event.button !== 0) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - rect.left) / rect.width,
            y = (event.clientY - rect.top) / rect.height;
          anchor.current = { x, y };
          event.currentTarget.setPointerCapture(event.pointerId);
          setRegion({ x0: x, y0: y, x1: x, y1: y });
        }}
        onPointerMove={(event) => {
          if (!anchor.current || busy) return;
          const rect = event.currentTarget.getBoundingClientRect();
          setRegion({
            x0: anchor.current.x,
            y0: anchor.current.y,
            x1: Math.max(
              0,
              Math.min(1, (event.clientX - rect.left) / rect.width),
            ),
            y1: Math.max(
              0,
              Math.min(1, (event.clientY - rect.top) / rect.height),
            ),
          });
        }}
        onPointerUp={() => {
          anchor.current = null;
          setRegion((current) =>
            current &&
            Math.abs(current.x1 - current.x0) > 0.02 &&
            Math.abs(current.y1 - current.y0) > 0.02
              ? current
              : null,
          );
        }}
        onPointerCancel={() => {
          anchor.current = null;
          setRegion(null);
        }}
      >
        {url && <img src={url} alt="업로드한 출근표" draggable={false} />}
        {region && (
          <span
            className="ocr-crop-box"
            style={{
              left: Math.min(region.x0, region.x1) * 100 + '%',
              top: Math.min(region.y0, region.y1) * 100 + '%',
              width: Math.abs(region.x1 - region.x0) * 100 + '%',
              height: Math.abs(region.y1 - region.y0) * 100 + '%',
            }}
          />
        )}
      </div>
      <div className="row">
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            setRegion(null);
            onRead();
          }}
        >
          전체 다시 읽기
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || !region}
          onClick={() => onRead(region || undefined)}
        >
          선택 영역 읽기
        </button>
      </div>
    </details>
  );
}
