import { SECRET_REALM_IDS, type MapNode } from '@xianxia/shared';

export function AtlasSeal({ node, locked = false }: { node: MapNode; locked?: boolean }) {
  const landmark = SECRET_REALM_IDS.findIndex(id => id === node.id);
  if (landmark >= 0) return <span className={`atlas-landmark${locked ? ' is-locked' : ''}`} aria-hidden="true"
    style={{ backgroundPosition: `${(landmark % 4) * 100 / 3}% ${Math.floor(landmark / 4) * 50}%` }}>
    {locked && <span className="atlas-landmark-lock">锁</span>}
  </span>;
  if (node.badge)
    return <img className="atlas-seal-image" src={node.badge} alt="" draggable={false} />;

  let mark: React.ReactNode;
  if (locked) {
    mark = (
      <>
        <rect x="6" y="10" width="12" height="10" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2" />
      </>
    );
  } else if (node.kind === 'city') {
    mark = <path d="M2 10l10-6 10 6M5 10v9m14-9v9M2 20h20M8 10h8v10m-5 0v-5h2v5M9 8h6" />;
  } else if (node.kind === 'leisure') {
    mark = <path d="M4 3l11 4M15 7v7a3 3 0 0 1-6 0v-2l-2 2M3 19c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0" />;
  } else if (node.id === 'xuanlu') {
    mark = <path d="M7 7h10v11H7zM4 6v7h3m13-7v7h-3M9 3h6M9 21v-3m6 3v-3M10 10h4m-4 4h4" />;
  } else if (node.id === 'wending') {
    mark = <path d="M5 20h14M7 20V6l5-3 5 3v14M10 8h4m-4 4h4m-4 4h4" />;
  } else if (['lunjian', 'youhuangjianzhong', 'zixiaodi'].includes(node.id)) {
    mark = <path d="M6 15l-3 5 5-3M6 15l9-10 5-2-2 5L8 17m-4-4 7 7M14 16l6 4m-4-9 4 3" />;
  } else if (['jieyuan', 'tianqueyixu', 'chenxingguze'].includes(node.id)) {
    mark = (
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z" />
      </>
    );
  } else {
    mark = <path d="M2 19l7-12 5 8 3-5 5 9H2Zm5-8 2 2 2-2M17 4v4m-2-2h4" />;
  }
  return (
    <span className="atlas-seal" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {mark}
      </svg>
    </span>
  );
}
