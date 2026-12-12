import {downloadImages,pauseImages,useImageDownload} from '../../services/imageDownload';
import {SealButton} from '../game';

export function AssetDownload(){
  const {phase,done,total,error}=useImageDownload();
  if(!total) return null;
  return <section className="game-update" aria-label="素材下载">
    <div className="game-update-copy">
      <strong>图片素材 · {done} / {total}</strong>
      <progress style={{display:'block',width:'100%',accentColor:'var(--accent-jade)'}} value={done} max={total}/>
      {error || (phase==='complete'?'已缓存到本机浏览器':phase==='paused'?'下载已暂停':'后台下载中，可继续游玩')}
    </div>
    {phase!=='complete' && <SealButton variant="ink" onClick={phase==='downloading'?pauseImages:()=>void downloadImages()}>
      {phase==='downloading'?'暂停':phase==='failed'?'重试':'继续下载'}
    </SealButton>}
  </section>;
}
