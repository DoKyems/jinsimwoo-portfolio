'use client';
import { useEffect, useState } from 'react';
import { Moon, Check } from 'lucide-react';
import { Switch } from '../reservations/store-switch';
import { accents, validAccent } from '@/domain/platform/theme.mjs';

function paintTheme(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#000000' : '#ffffff');
}

export default function ThemeSettings({
  showHeading = true,
}: {
  showHeading?: boolean;
}) {
  const [dark, setDark] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'),
  );
  const [accent, setAccent] = useState(() =>
    validAccent(
      typeof document === 'undefined'
        ? null
        : document.documentElement.dataset.accent,
    ),
  );
  const chooseAccent = (value: string) => {
    const next = validAccent(value);
    document.documentElement.dataset.accent = next;
    setAccent(next);
    try {
      localStorage.setItem('jw-accent', next);
    } catch {}
  };
  useEffect(() => {
    const sync = () => {
      setDark(document.documentElement.classList.contains('dark'));
      setAccent(validAccent(document.documentElement.dataset.accent));
    };
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return (
    <section className="surface">
      {showHeading && (
        <div className="row">
          <div className="icon-box">
            <Moon />
          </div>
          <h2>화면</h2>
        </div>
      )}
      <div className="setting-row">
        <div>
          <h3>다크모드</h3>
          <p>이 기기에 저장</p>
        </div>
        <Switch
          aria-label="다크모드"
          checked={dark}
          onCheckedChange={(enabled) => {
            paintTheme(enabled);
            setDark(enabled);
            try {
              localStorage.setItem('jw-theme', enabled ? 'dark' : 'light');
            } catch {}
          }}
        />
      </div>
      <fieldset className="accent-setting">
        <legend>강조색</legend>
        <div className="accent-options">
          {Object.entries(accents).map(([id, color]) => (
            <label
              key={id}
              className={'accent-option ' + (accent === id ? 'selected' : '')}
            >
              <input
                type="radio"
                name="theme-accent"
                value={id}
                checked={accent === id}
                onChange={() => chooseAccent(id)}
              />
              <span
                className="accent-swatch"
                style={{ background: color.swatch }}
              >
                {accent === id && <Check size={18} strokeWidth={3} />}
              </span>
              <span>{color.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
