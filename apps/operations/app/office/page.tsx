import type { Metadata } from 'next';
import OfficeApp from './office-app';
export const metadata: Metadata = {
  title: '진심우 근태',
  description: '근태표 누락 확인·수정·일괄인쇄',
};
export default function OfficePage() {
  return <OfficeApp />;
}
