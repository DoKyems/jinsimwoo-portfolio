import type { Metadata } from 'next';
import RecoveryForm from './recovery-form';
export const metadata: Metadata = {
  title: '손CEO 비밀번호 재설정 · 진심우',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default function RecoveryPage() {
  return <RecoveryForm />;
}
