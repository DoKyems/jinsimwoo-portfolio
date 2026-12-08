'use client';
import Logo from '../../features/ui/logo';
import { PasswordInput } from '../../features/ui/input-controls';
import { useEffect, useState, type FormEvent } from 'react';

export default function RecoveryForm() {
  const [token, setToken] = useState(''),
    [ready, setReady] = useState(false);
  const [password, setPassword] = useState(''),
    [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [name, setName] = useState('');
  useEffect(() => {
    const incoming = new URLSearchParams(location.hash.slice(1)).get('token');
    if (incoming) setToken(incoming);
    history.replaceState(null, '', location.pathname);
    setReady(true);
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (password !== confirmation) {
      setError('입력한 비밀번호가 서로 다릅니다.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, confirmation }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        name?: string;
        error?: string;
      };
      if (!response.ok || !data.ok)
        throw Error(data.error || '비밀번호를 변경하지 못했습니다.');
      setName(data.name || '손CEO');
      setToken('');
      setPassword('');
      setConfirmation('');
    } catch (e) {
      setError(
        e instanceof Error ? e.message : '연결을 확인하고 다시 시도해 주세요.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <Logo />
        <h1>{name ? '비밀번호 변경 완료' : '손CEO 비밀번호 재설정'}</h1>
        {name ? (
          <>
            <p>
              이름 ‘{name}’과 새 비밀번호로 로그인하세요. 기존 손CEO 로그인은
              해제되었습니다.
            </p>
            <a className="primary wide" href="/">
              로그인하기
            </a>
          </>
        ) : (
          <>
            <p>
              새 비밀번호를 입력해 주세요. 링크는 한 번만 사용할 수 있습니다.
            </p>
            {ready && !token ? (
              <p className="error" role="alert">
                전달받은 재설정 링크를 다시 열어 주세요.
              </p>
            ) : (
              <form className="auth-form" onSubmit={submit}>
                <label className="field">
                  새 비밀번호
                  <PasswordInput
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="field">
                  새 비밀번호 확인
                  <PasswordInput
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <span className="muted-caption">8자 이상 입력해 주세요.</span>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="primary wide"
                  disabled={!ready || !token || busy}
                >
                  {busy ? '변경 중…' : '비밀번호 변경'}
                </button>
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
