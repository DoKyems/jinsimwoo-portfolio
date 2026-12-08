export default function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? 'brand-wordmark' : 'brand-wordmark logo'}>
      <img
        src="/logo-transparent.png"
        alt="진심우"
        width={1536}
        height={1024}
        draggable={false}
      />
    </span>
  );
}
