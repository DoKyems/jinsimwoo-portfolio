'use client';

export default function AppError() {
  return (
    <main className="auth-wrap">
      <section className="auth-card" role="alert">
        <h1>앱을 다시 열어 주세요</h1>
        <p className="muted-caption">
          화면을 불러오지 못했습니다. 저장된 기록은 유지됩니다.
        </p>
        <button
          className="primary wide top-space"
          onClick={() => window.location.reload()}
        >
          다시 열기
        </button>
      </section>
    </main>
  );
}
