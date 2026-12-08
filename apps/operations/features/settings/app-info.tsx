'use client';
import { useEffect, useState } from 'react';
import { RotateCw, Smartphone } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';

export default function AppInfo({
  connected,
  lastSyncedAt,
  onInstall,
  onEditingChange,
}: {
  connected: boolean;
  lastSyncedAt: number;
  onInstall: () => void;
  onEditingChange: (editing: boolean) => void;
}) {
  const [reload, setReload] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [androidVersion, setAndroidVersion] = useState('');
  useEffect(() => {
    onEditingChange(reload);
    return () => onEditingChange(false);
  }, [reload, onEditingChange]);
  useEffect(() => {
    setAndroidVersion(navigator.userAgent.match(/\bJinsimwooAndroid\/([\d.]+)/)?.[1] || '');
    const display = window.matchMedia('(display-mode: standalone)');
    const sync = () =>
      setInstalled(
        display.matches ||
          !!(navigator as Navigator & { standalone?: boolean }).standalone,
      );
    sync();
    display.addEventListener('change', sync);
    return () => display.removeEventListener('change', sync);
  }, []);
  return (
    <section className="surface app-info">
      <div className="setting-row">
        <div>
          <h3>매장 연결</h3>
          {!connected && <p>인터넷 연결을 확인하세요.</p>}
        </div>
        <span className={'badge ' + (connected ? 'green' : '')}>
          {connected ? '연결됨' : '연결 끊김'}
        </span>
      </div>
      <div className="setting-row">
        <div>
          <h3>마지막 화면 갱신</h3>
          <p>
            {lastSyncedAt
              ? new Date(lastSyncedAt).toLocaleString('ko-KR', {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: false,
                  timeZone: 'Asia/Seoul',
                })
              : '확인 중'}
          </p>
        </div>
      </div>
      <div className="setting-row">
        <div>
          <h3>앱 실행 방식</h3>
          <p>
            {androidVersion
              ? `Android 설치 앱 · ${androidVersion}`
              : installed
                ? '홈 화면에 설치한 앱'
                : '브라우저에서 사용 중'}
          </p>
        </div>
      </div>
      <button className="secondary wide top-space" onClick={onInstall}>
        <Smartphone size={18} />
        {androidVersion ? '설치 앱 정보' : '앱 설치 방법'}
      </button>
      <button
        className="text-button wide top-space"
        onClick={() => setReload(true)}
      >
        <RotateCw size={17} />앱 새로고침
      </button>
      <AlertDialog open={reload} onOpenChange={setReload}>
        <AlertDialogContent className="product-dialog">
          <AlertDialogTitle>앱을 새로고침할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            저장된 예약·근무 기록·계정은 유지됩니다. 저장하지 않은 입력은
            사라집니다.
          </AlertDialogDescription>
          <div className="confirm-actions">
            <AlertDialogCancel className="secondary">취소</AlertDialogCancel>
            <AlertDialogAction
              className="primary"
              onClick={() => window.location.reload()}
            >
              새로고침
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
