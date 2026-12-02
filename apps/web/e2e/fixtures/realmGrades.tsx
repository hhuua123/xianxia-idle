import { createRoot } from 'react-dom/client';
import { REALM_GRADES } from '@xianxia/shared';
import { GradeBadge, RealmLabel } from '../../src/components/game/RealmGrade';
import '../../src/index.css';

if (new URLSearchParams(location.search).get('theme') === 'dark')
  document.documentElement.classList.add('dark');

createRoot(document.getElementById('root')!).render(
  <main style={{padding:24, maxWidth:780, margin:'auto'}}>
    <h1 style={{font:'600 26px var(--font-realm)', marginBottom:14}}>境界与品级 · 展示校验</h1>
    <p style={{marginBottom:12}}>五至九品为展示样例。</p>
    <ol style={{display:'grid', gap:8}}>
      {REALM_GRADES.map((token) => (
        <li key={token.grade} data-grade-sample={token.grade} style={{
          padding:'9px 14px', display:'grid', gridTemplateColumns:'5.2em 1fr max-content',
          alignItems:'center', gap:10, background:'var(--bg-card)', border:'1px solid var(--border-subtle)',
        }}>
          <GradeBadge grade={token.grade} />
          <span>{token.realmIds.map((id,index) => <span key={id}>{index > 0 && ' / '}<RealmLabel realmId={id} /></span>)}</span>
          <span>{token.colorName}</span>
        </li>
      ))}
    </ol>
  </main>,
);
