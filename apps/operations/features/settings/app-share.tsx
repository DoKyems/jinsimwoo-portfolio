'use client';
import { useEffect, useState } from 'react';
import { Copy, Download, Share2 } from 'lucide-react';
import appLink from '@/domain/platform/app-link.json';
import './app-share.css';

export default function AppShare() {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void fetch(appLink.qrImage, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error('QR');
        return r.blob();
      })
      .then((blob) => {
        if (!controller.signal.aborted)
          setFile(new File([blob], '진심우-앱-QR.png', { type: 'image/png' }));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(appLink.url);
      setStatus('링크를 복사했습니다.');
    } catch {
      setStatus('아래 주소를 길게 눌러 복사하세요.');
    }
  }
  async function share() {
    setStatus('');
    if (!navigator.share) {
      await copy();
      return;
    }
    try {
      if (file && navigator.canShare?.({ files: [file] }))
        await navigator.share({
          title: '진심우',
          text: appLink.url,
          files: [file],
        });
      else await navigator.share({ title: '진심우', url: appLink.url });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError'))
        setStatus(
          '공유하지 못했습니다. 링크 복사나 QR 이미지 저장을 이용하세요.',
        );
    }
  }
  return (
    <section className="app-share" aria-label="진심우 앱 공유">
      <figure className="app-share-qr">
        <img
          src={appLink.qrImage}
          width={492}
          height={492}
          alt="진심우 앱 접속 QR코드"
          draggable={false}
        />
        <figcaption>진심우 앱</figcaption>
      </figure>
      <div className="app-share-actions">
        <button type="button" className="primary" onClick={() => void share()}>
          <Share2 size={18} />
          공유하기
        </button>
        <a
          className="secondary"
          href={appLink.qrImage}
          download="진심우-앱-QR.png"
        >
          <Download size={18} />
          QR 저장
        </a>
        <button type="button" className="secondary" onClick={() => void copy()}>
          <Copy size={18} />
          링크 복사
        </button>
      </div>
      <a className="app-share-url" href={appLink.url}>
        {appLink.url}
      </a>
      {status && (
        <p className="muted-caption" role="status">
          {status}
        </p>
      )}
    </section>
  );
}
