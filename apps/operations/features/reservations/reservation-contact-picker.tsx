'use client';
import BrandLoading from '../ui/brand-loading';
import { useEffect, useRef, useState } from 'react';
import { ContactRound, FileUp } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  contactChoices,
  parseContactFile,
  pickNativeContact,
  supportsNativeContactPicker,
} from '@/domain/platform/contact-import.mjs';
import { formatPhone } from '@/domain/accounts/accounts.mjs';
type Contact = { name: string; phone: string };
export default function ReservationContactPicker({
  disabled,
  onSelect,
}: {
  disabled: boolean;
  onSelect: (contact: Contact) => void;
}) {
  const [busy, setBusy] = useState(false),
    [open, setOpen] = useState(false),
    [fallback, setFallback] = useState(false);
  const [error, setError] = useState(''),
    [choices, setChoices] = useState<Contact[]>([]),
    [query, setQuery] = useState('');
  const controller = useRef<AbortController | null>(null),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  const choose = (items: Contact[]) => {
    if (!active.current) return;
    setError('');
    if (!items.length) {
      setError('불러올 전화번호가 없습니다.');
      setOpen(true);
      return;
    }
    if (items.length === 1) {
      onSelect(items[0]);
      setOpen(false);
      setChoices([]);
    } else {
      setChoices(items);
      setQuery('');
      setOpen(true);
    }
  };
  const load = async () => {
    setError('');
    setChoices([]);
    setFallback(false);
    const browser = window as any;
    if (
      !supportsNativeContactPicker(browser) &&
      !browser.navigator.contacts?.select
    ) {
      setFallback(true);
      setOpen(true);
      return;
    }
    if (busy) return;
    setBusy(true);
    controller.current = new AbortController();
    try {
      const contacts: any = supportsNativeContactPicker(browser)
        ? await pickNativeContact(browser, controller.current.signal)
        : await browser.navigator.contacts.select(['name', 'tel'], {
            multiple: false,
          });
      if (contacts.length) choose(contactChoices(contacts));
    } catch (e: any) {
      if (active.current && e.name !== 'AbortError') {
        setError(e.message || '연락처를 불러오지 못했습니다.');
        setFallback(true);
        setOpen(true);
      }
    } finally {
      if (active.current) setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="secondary contact-import-button"
        disabled={disabled || busy}
        onClick={load}
      >
        {busy ? <BrandLoading size="inline" label="연락처 로딩 중" /> : <><ContactRound size={17} />연락처 불러오기</>}
      </button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) {
            setChoices([]);
            setError('');
          }
        }}
      >
        <DialogContent className="product-dialog reservation-contact-dialog">
          <DialogTitle>
            {choices.length ? '전화번호 선택' : '연락처 불러오기'}
          </DialogTitle>
          {fallback && (
            <>
              <DialogDescription>
                이 기기에서는 연락처 파일(.vcf)을 선택해 가져올 수 있습니다.
                연락처 앱에서 원하는 연락처를 공유·저장한 뒤 선택하세요.
              </DialogDescription>
              <label className="secondary wide contact-file-button">
                <FileUp size={18} /> 연락처 파일 선택
                <input
                  type="file"
                  accept=".vcf,text/vcard,text/x-vcard"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      if (file.size > 1024 * 1024)
                        throw Error('연락처 파일은 1MB 이하로 선택하세요.');
                      choose(parseContactFile(await file.text()));
                    } catch (e: any) {
                      if (active.current) setError(e.message);
                    }
                  }}
                />
              </label>
              {typeof navigator !== 'undefined' &&
                /JinsimwooAndroid\//.test(navigator.userAgent) && (
                  <a
                    className="text-button"
                    href="/android-source.html"
                  >
                    연락처 선택을 지원하는 앱으로 업데이트
                  </a>
                )}
            </>
          )}
          {choices.length > 1 && (
            <>
              <input
                className="input"
                type="search"
                value={query}
                aria-label="불러온 연락처 검색"
                placeholder="이름 또는 전화번호"
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="contact-choice-list">
                {choices
                  .filter((c) => (c.name + c.phone).includes(query.trim()))
                  .map((c) => (
                    <button
                      type="button"
                      className="secondary"
                      key={c.name + '|' + c.phone}
                      disabled={disabled}
                      onClick={() => {
                        onSelect(c);
                        setOpen(false);
                        setChoices([]);
                      }}
                    >
                      <strong>{c.name || '이름 없음'}</strong>
                      <span>{formatPhone(c.phone)}</span>
                    </button>
                  ))}
              </div>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
