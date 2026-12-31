import {useEffect,useMemo,useRef,useState} from 'preact/hooks'
import type {Room} from '../../src/shared/room'
import {Icon} from './art'
import {nameOf,useRoom} from './context'
import type {Screen} from './context'

type Hit={key:string;icon:Parameters<typeof Icon>[0]['name'];title:string;more?:string;open:()=>void}
const PLACES:[Screen,string,Hit['icon'],string][]=[
  ['Home','Home','home','start tell'],['Inbox','Inbox','inbox','questions open cards'],['Chats','Chats','chats','messages conversation'],['Plan','Plan','calendar','tasks reminders'],
  ['Facts','Facts','facts','dates rules documents answers'],['People','People','people','guests sponsors partners'],['Channels','Channels','plug','connect discord telegram whatsapp slack'],
  ['Announce','Write a post','pen','announce message vote poll sum up'],['More','Settings','gear','crew notifications welcome links']]
/** Every word has to be there, in any order. */
const has=(words:string[],...texts:(string|undefined)[])=>{const all=texts.join(' ').toLowerCase();return words.every(w=>all.includes(w))}

function search(r:Room,text:string,go:(s:Screen,id?:string)=>void):Hit[]{
  const words=text.toLowerCase().split(/\s+/).filter(Boolean)
  const places=PLACES.filter(([,name,,more])=>has(words,name,more)).map(([screen,title,icon]):Hit=>({key:screen,icon,title,open:()=>go(screen)}))
  if(!words.length)return places
  return [
    ...r.facts.filter(f=>has(words,f.topic,f.question,f.value)).slice(0,5).map((f):Hit=>({key:f.id,icon:'facts',title:f.topic,more:f.value||'Not decided',open:()=>go('Facts',f.id)})),
    ...r.cards.filter(c=>has(words,c.title,c.answer,...c.messages.map(m=>m.who))).sort((a,b)=>Number(b.state==='open')-Number(a.state==='open')||b.at.localeCompare(a.at)).slice(0,6).map((c):Hit=>({key:c.id,icon:c.kind==='shield'?'shield':c.kind==='care'?'heart':'inbox',title:c.title,more:c.state==='open'?'Waits for you':c.answer||c.why,open:()=>go('Inbox',c.id)})),
    ...r.notes.filter(n=>has(words,n.title,n.text)).slice(0,4).map((n):Hit=>({key:n.id,icon:'note',title:n.title,more:n.text,open:()=>go('Facts',n.id)})),
    ...(r.chat||[]).filter(m=>has(words,m.text,m.who)).slice(-6).reverse().map((m):Hit=>({key:m.id,icon:'chats',title:m.text,more:m.who+' in '+nameOf(r,m.channelId),open:()=>go('Chats',m.channelId)})),
    ...r.guests.filter(g=>has(words,g.name,g.team)).slice(0,4).map((g):Hit=>({key:g.id,icon:'people',title:g.name,more:g.team||'Guest',open:()=>go('People')})),
    ...places
  ]
}
/** Everything in the room behind one key. What is not found can be told to the desk. */
export function Find({close}:{close:()=>void}){
  const {r,go,run,busy}=useRoom()
  const box=useRef<HTMLDialogElement>(null),list=useRef<HTMLDivElement>(null)
  const [text,set]=useState(''),[at,move]=useState(0)
  useEffect(()=>{box.current?.showModal()},[])
  const hits=useMemo(()=>{
    const found=search(r,text.trim(),(s,id)=>{close();go(s,id)})
    if(text.trim().split(/\s+/).length>1)found.push({key:'tell',icon:'send',title:'Tell the desk: “'+text.trim()+'”',more:'You see what it would do first',open:async()=>{close();go('Home');await run({do:'tell',text:text.trim()})}})
    return found
  },[text,r.updatedAt])
  const pick=Math.min(at,hits.length-1)
  useEffect(()=>{list.current?.children[pick]?.scrollIntoView({block:'nearest'})},[pick])
  return <dialog ref={box} class="find" aria-label="Find" onClose={close} onClick={e=>{if(e.target===box.current)close()}}>
    <label class="findBox"><Icon name="find" size={20}/><span class="srOnly">Find anything, or say what should happen</span>
      <input autoFocus value={text} placeholder="Find anything, or say what should happen" role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={hits.length?'hit-'+pick:undefined}
        onInput={e=>{set(e.currentTarget.value);move(0)}} onKeyDown={e=>{
          if(e.isComposing)return
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();move((pick+(e.key==='ArrowDown'?1:hits.length-1))%Math.max(1,hits.length))}
          if(e.key==='Enter'){e.preventDefault();hits[pick]?.open()}
        }}/></label>
    <div class="hits" id="hits" role="listbox" ref={list}>{hits.map((h,i)=><button key={h.key} id={'hit-'+i} role="option" tabIndex={-1} aria-selected={i===pick} disabled={h.key==='tell'&&busy('tell')} onMouseMove={()=>move(i)} onClick={h.open}>
      <Icon name={h.icon} size={18}/><span><b>{h.title}</b>{h.more&&<small>{h.more}</small>}</span></button>)}</div>
    {!hits.length&&<p class="hint">Nothing with these words. Write a little more to tell the desk.</p>}
  </dialog>
}
