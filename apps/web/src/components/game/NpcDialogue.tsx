import {useEffect,useId,useRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import './npc-dialogue.css';

/** Read-only RPG conversation shell. Choices delegate all game actions to the caller. */
export function NpcDialogue({title,name,portrait,identity,location,line,choices,onClose,onBiography,recognition}:{
  title:string;name:string;portrait:string;identity:ReactNode;location:string;line:string;
  choices:ReactNode;onClose:()=>void;onBiography:()=>void;recognition?:ReactNode;
}) {
  const ref=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),lineId=useId();
  useEffect(()=>{
    const dialog=ref.current,trigger=document.activeElement;
    if(!dialog)return;
    dialog.showModal();heading.current?.focus({preventScroll:true});
    return()=>{dialog.close();if(trigger instanceof HTMLElement&&trigger.isConnected)trigger.focus({preventScroll:true});};
  },[]);
  return createPortal(<dialog ref={ref} className="npc-dialogue" aria-label={title} aria-describedby={lineId}
    onCancel={event=>{event.preventDefault();event.stopPropagation();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget)onClose();}}
    onKeyDown={event=>{if(event.key==='Escape'&&(event.repeat||event.nativeEvent.isComposing))event.preventDefault();}}>
    <div className="npc-dialogue-layout">
      <nav className="npc-dialogue-choices" aria-label="对话选项">{choices}</nav>
      <section className="npc-dialogue-panel">
        <div className="npc-dialogue-portrait"><img src={portrait} alt={name}/><span aria-hidden="true"/></div>
        <div className="npc-dialogue-content">
          <header className="npc-dialogue-speaker"><div><h2 ref={heading} tabIndex={-1}>{name}</h2><p>{identity}</p></div><button type="button" className="npc-dialogue-biography" onClick={onBiography}>人物小记</button></header>
          <blockquote id={lineId} className="npc-dialogue-line" tabIndex={0} aria-live="polite">{line}</blockquote>
          <footer className="npc-dialogue-context"><span>{location}</span>{recognition&&<span>{recognition}</span>}</footer>
        </div>
        <button type="button" className="npc-dialogue-close" aria-label="结束会面" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg><span>离开</span></button>
      </section>
      <span className="npc-dialogue-keyhint">Esc 结束会面</span>
    </div>
  </dialog>,document.body);
}
