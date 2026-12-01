export function InventoryLock({ decorative = false }: { decorative?: boolean }) {
  return (
    <span className="inventory-lock" title="已锁定" aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : '已锁定'}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.4" y="7.1" width="9.2" height="6.5" rx="1.3" />
        <path d="M5.4 7V5a2.6 2.6 0 0 1 5.2 0v2M8 9.7v1.3" />
      </svg>
    </span>
  );
}
