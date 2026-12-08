export default function BrandLoading({
  size = 'panel',
  label = '진심우 로딩 중',
}: {
  size?: 'screen' | 'panel' | 'inline';
  label?: string;
}) {
  return (
    <span className={`brand-loading brand-loading--${size}`} role="status" aria-label={label}>
      <span className="brand-loading-paper" aria-hidden="true">
        <span className="brand-loading-ink" />
      </span>
    </span>
  );
}
