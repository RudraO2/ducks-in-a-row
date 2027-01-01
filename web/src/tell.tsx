import {useEffect,useRef,useState} from 'preact/hooks'
import type {Order,Part,Plan} from '../../src/shared/room'
import {Icon,Keeper} from './art'
import {deadline,useRoom} from './context'
import {Corrections,isNews,Progress,Readers} from './change'
import {Grow} from './ui'

type Speech={lang:string;interimResults:boolean;start():void;stop():void;onresult:((e:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null;onend:(()=>void)|null;onerror:(()=>void)|null}
const Listener=(window as unknown as Record<string,new()=>Speech>).SpeechRecognition||(window as unknown as Record<string,new()=>Speech>).webkitSpeechRecognition

type Draft={text:string;skip:string[]}
function PlanPart({p,draft,set}:{p:Plan;draft:Draft;set:(d:Draft)=>void}){
  if(p.state!=='draft')return <Progress p={p}/>
  return <div class="peek">
    {p.changes.length>0&&!p.steps.some(s=>isNews(s,p)&&!draft.skip.includes(s.id))?<p class="hint">Nobody is told. Only the old posts below are corrected.</p>:
      <Grow label="The message" value={draft.text} set={text=>set({...draft,text})}/>}
    <Readers p={p} skip={draft.skip} set={skip=>set({...draft,skip})}/>
    {p.pin&&<p class="hint"><Icon name="pin" size={15}/> It is pinned where we are allowed to</p>}
    <Corrections p={p} skip={draft.skip} set={skip=>set({...draft,skip})}/>
    {p.notes.map(n=><p class="hint" key={n}>{n}</p>)}
  </div>
}
function PartLine({part,on,toggle,working}:{part:Part;on:boolean;toggle:()=>void;working:boolean}){
  const text=<span class="grow"><b>{part.what}</b>{part.detail&&<small>{part.detail}</small>}{part.note&&<small class="warn">{part.note}</small>}</span>
  if(part.state==='ready'&&!working)return <label class="part"><input type="checkbox" checked={on} onChange={toggle}/>{text}</label>
  return <div class={'part '+part.state}><span class="tick">{part.state==='done'?<Icon name="check" size={15}/>:part.state==='failed'?<Icon name="close" size={15}/>:part.state==='skipped'?<Icon name="quiet" size={15}/>:<span class="spin"/>}</span>{text}</div>
}
function OrderCard({o,close,again}:{o:Order;close:()=>void;again:()=>void}){
  const {r,run,busy,cheer}=useRoom()
  const [off,skip]=useState<string[]>([])
  const planOf=(p:Part)=>r.plans.find(x=>x.id===p.planId)
  const [drafts,edit]=useState<Record<string,Draft>>({})
  // Somebody can write the same change again while this is open. What was typed for the old words does not fit the new ones.
  const keyOf=(p:Plan)=>p.id+(p.rev||'')
  const draftOf=(p:Plan):Draft=>drafts[keyOf(p)]||{text:p.text,skip:p.steps.filter(s=>s.state==='skipped').map(s=>s.id)}
  const [sending,send]=useState(false)
  const working=sending||busy('order',o.id)
  const going=o.parts.filter(p=>p.state==='ready'&&!off.includes(p.id))
  async function go(){
    send(true)
    for(const part of going){
      const p=planOf(part),d=p&&drafts[keyOf(p)]
      if(p&&d&&p.state==='draft'&&!await run({do:'edit-plan',planId:p.id,...(p.rev&&{rev:p.rev}),text:d.text,skip:d.skip}))return send(false)
    }
    const rev=going.map(part=>planOf(part)?.rev).find(Boolean)
    const done=await run({do:'order',orderId:o.id,to:'go',skip:off,...(rev&&{rev})})
    send(false)
    if(done&&done.room.orders?.find(x=>x.id===o.id)?.parts.every(p=>p.state!=='failed'))cheer('Done')
  }
  if(o.reply||o.ask)return <section class="order said"><Keeper pose={o.reply?'read':'think'} size={76}/><div class="grow"><small>“{o.text}”</small><p class="lines">{o.reply||o.ask}</p>
    <div class="actions">{o.ask&&<button class="sub" onClick={again}>Say it again</button>}<button onClick={close}>{o.reply?'Thanks':'Never mind'}</button></div></div></section>
  const ready=o.state==='ready'
  return <section class="order" aria-label="What we understood">
    <small>“{o.text}”</small>
    {o.parts.map(part=>{
      const plan=planOf(part),on=!off.includes(part.id)
      return <div key={part.id} class={'piece'+(on?'':' off')}>
        <PartLine part={part} on={on} working={working} toggle={()=>skip(on?[...off,part.id]:off.filter(x=>x!==part.id))}/>
        {plan&&on&&part.state!=='skipped'&&<PlanPart p={plan} draft={draftOf(plan)} set={d=>edit({...drafts,[keyOf(plan)]:d})}/>}
      </div>})}
    <div class="actions">{ready||working?<><button class="cta" disabled={working||!going.length} onClick={go}>{working?'On it…':going.length>1?`Do these ${going.length} things`:'Do it'}{!working&&<Icon name="check" size={18}/>}</button>
      {!working&&<button onClick={async()=>{await run({do:'order',orderId:o.id,to:'drop'});close()}}>Not now</button>}</>:<button class="sub" onClick={close}>Close</button>}</div>
  </section>
}
/** The first thing to try in the practice event. */
export const RULE='Teams can have up to 5 people now. Tell everyone'
/** Puts words into the box. Sending them stays with the person. */
export function write(words:string){
  const box=document.querySelector<HTMLTextAreaElement>('.tell textarea')
  if(!box||box.disabled)return
  box.value=words;box.dispatchEvent(new Event('input',{bubbles:true}));box.focus()
}
/** One box for everything. It shows what it understood, and does nothing before the yes. */
export function Tell(){
  const {r,run,busy,go}=useRoom()
  const [text,set]=useState(''),[shown,show]=useState(()=>r.orders?.findLast(o=>o.state==='ready')?.id||'')
  const [listening,listen]=useState(false),speech=useRef<Speech>()
  const box=useRef<HTMLTextAreaElement>(null)
  const order=r.orders?.find(o=>o.id===shown)
  const thinking=busy('tell')
  const end=deadline(r)
  const ideas=[r.practice&&!r.facts.find(f=>f.id==='team')?.history.length?RULE:end&&'Move the deadline one hour later. Tell everyone and pin it','Ask everyone: pizza or biryani for dinner?','Who is still waiting?','Sum up today for people who missed it'].filter((x):x is string=>!!x)
  useEffect(()=>()=>speech.current?.stop(),[])
  async function send(words=text){
    if(!words.trim()||thinking)return
    set(words)
    const done=await run({do:'tell',text:words.trim()})
    if(done?.orderId){show(done.orderId);set('')}
  }
  function hear(){
    if(listening)return speech.current?.stop()
    const s=speech.current=new Listener!()
    const before=text?text.trim()+' ':''
    s.lang=navigator.language;s.interimResults=true
    s.onresult=e=>set(before+Array.from(e.results,x=>x[0]!.transcript).join(' '))
    s.onend=s.onerror=()=>listen(false)
    s.start();listen(true)
  }
  return <section class="tell">
    <Keeper pose={thinking?'think':order?.state==='done'&&!order.reply&&!order.ask?'party':listening?'announce':'main'} size={112} className="peeks"/>
    <form onSubmit={e=>{e.preventDefault();void send()}}>
      <label for="tell">What should happen?</label>
      <textarea id="tell" ref={box} rows={2} value={text} disabled={thinking} placeholder="Lunch is at 1:30 now. Tell everyone and pin it." onInput={e=>set(e.currentTarget.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();void send()}}}/>
      <div class="tellRow">{!text&&!order?<div class="ideas">{ideas.map(i=><button type="button" key={i} disabled={thinking} onClick={()=>{set(i);void send(i)}}>{i}</button>)}</div>:<button type="button" class="ideas" onClick={()=>go('Announce')}>Write a post myself</button>}
        {!!Listener&&<button type="button" class={'round'+(listening?' live':'')} aria-label={listening?'Stop listening':'Speak'} aria-pressed={listening} onClick={hear}><Icon name="mic" size={20}/></button>}
        <button class="round go" aria-label="Send" disabled={!text.trim()||thinking}>{thinking?<span class="spin"/>:<Icon name="send" size={20}/>}</button></div>
    </form>
    {order&&<OrderCard key={order.id} o={order} close={()=>show('')} again={()=>{set(order.text);show('');box.current?.focus()}}/>}
  </section>
}
