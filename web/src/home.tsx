import {useState} from 'preact/hooks'
import type {Follow} from '../../src/shared/room'
import {Icon,Keeper} from './art'
import {ago,cardOrder,deadline,isOff,outstanding,teamQuestion,useRoom} from './context'
import {Roll} from './ui'
import {Row} from './water'
import {CardView} from './inbox'
import {Tell} from './tell'
import {needsDecision,VoteCard} from './vote'

const NEXT='tour-dismissed:'
/** Three things to try, so that the practice event explains itself. */
function FirstRun(){
  const {r,go}=useRoom()
  const [hidden,dismiss]=useState(localStorage.getItem(NEXT+r.id)==='yes')
  const end=deadline(r)
  const steps=[
    {title:'Tell the desk to move the deadline',done:!!end?.history.length,open:()=>document.querySelector<HTMLTextAreaElement>('.tell textarea')?.focus()},
    {title:'Answer Meera, then watch the chat',done:!!r.follows?.some(f=>f.path.some(p=>p.kind==='sent')),open:()=>{const c=r.cards.find(c=>c.state==='open'&&c.kind==='care');go('Inbox',c?.id)}},
    {title:'Ask something as a participant',done:!!r.chat?.some(m=>m.who==='You'),open:()=>{const input=document.querySelector<HTMLInputElement>('.side .compose input');if(input?.offsetParent)input.focus();else go('Chats')}}
  ]
  const n=steps.filter(s=>s.done).length
  if(hidden||n===3)return null
  return <section class="tour" aria-label="Try three things">
    {steps.map((s,i)=><button key={s.title} class={s.done?'achieved':''} onClick={s.open}><span>{s.done?<Icon name="check" size={15}/>:i+1}</span>{s.done&&<span class="srOnly">Done: </span>}{s.title}</button>)}
    <button class="close" aria-label="Hide these tips" onClick={()=>{dismiss(true);localStorage.setItem(NEXT+r.id,'yes')}}><Icon name="close" size={16}/></button>
  </section>
}
const FATE={open:['Needs you','coral'],watching:['Did it help?','gold'],solved:['Solved','leaf'],closed:['Went quiet','']} as const
function Person({f}:{f:Follow}){
  const {r,run,busy,go}=useRoom()
  const live=f.state==='open'||f.state==='watching'
  const card=r.cards.find(c=>c.state==='open'&&f.cardIds.includes(c.id))
  return <details class="person"><summary><span class="initial" aria-hidden="true">{f.who[0]}</span>
      <span class="grow"><b>{f.who}</b><small>{f.about}</small></span><span class={'chip '+FATE[f.state][1]}>{FATE[f.state][0]}</span></summary>
    <div class="stack"><p>{f.why}</p>
      <ol class="path">{f.path.map((p,i)=><li key={i} class={p.kind}><small>{p.kind==='said'?f.who:p.kind==='sent'?(p.by==='Ducks'?'Answered from your facts':(p.by||'You')+' answered'):p.by||'Noticed'} · {ago(p.at)}</small><p>{p.text}</p></li>)}</ol>
      <div class="actions">{card&&<button class="dark" onClick={()=>go('Inbox',card.id)}>Answer {f.who}</button>}
        <button class="sub" disabled={busy('follow',f.id)} onClick={()=>run({do:'follow',followId:f.id,to:live?'solved':'open'})}>{live?'It is solved':'Open again'}</button>
        <button onClick={()=>go('Chats',f.channelId)}>See the chat</button></div></div>
  </details>
}
export function Home(){
  const {r,go}=useRoom()
  const open=r.cards.filter(c=>c.state==='open').sort(cardOrder)
  const away=outstanding(r)
  const orders=new Set((r.orders||[]).filter(o=>o.state==='ready').flatMap(o=>o.parts.map(p=>p.planId)))
  const pending=r.plans.filter(p=>p.state!=='dropped'&&p.state!=='done'&&!orders.has(p.id))
  const choose=r.facts.filter(f=>f.state==='open')
  const going=new Set(r.plans.filter(p=>p.state==='running').flatMap(p=>p.steps.filter(s=>s.state==='ready'||s.state==='running').map(s=>s.channelId)))
  const boats=r.channels.filter(c=>!isOff(c)).map(c=>{
    const failed=c.state==='broken'
    const other=r.facts.find(f=>f.state==='open'&&f.options?.some(o=>o.from.toLowerCase()===c.name.toLowerCase()))
    return {...c,failed,away:failed||away.has(c.id)||!!other,label:failed?'Lost contact':c.state==='pairing'?'Waiting for the code':going.has(c.id)?'On its way':away.has(c.id)?'Needs a hand':other?'Says something else':'In row'}
  })
  const people=(r.follows||[]).filter(f=>f.state==='open'||f.state==='watching'||Date.now()-Date.parse(f.doneAt||f.lastAt)<86_400_000)
    .sort((a,b)=>['open','watching','solved','closed'].indexOf(a.state)-['open','watching','solved','closed'].indexOf(b.state)||b.lastAt.localeCompare(a.lastAt))
  const learned=r.notes.filter(n=>n.learned),again=learned.reduce((n,x)=>n+(x.used||0),0)
  const votes=(r.votes||[]).filter(v=>v.picked===undefined).sort((a,b)=>Number(needsDecision(b))-Number(needsDecision(a))||b.at.localeCompare(a.at))
  const calm=!open.length&&!pending.length&&!choose.length&&!votes.some(needsDecision)
  const team=choose.length>0&&open.some(teamQuestion)
  const left=open.length-3
  return <>
    <Tell/>
    {r.practice&&<FirstRun/>}
    {boats.length?<Row boats={boats} open={id=>r.channels.find(c=>c.id===id)?.kind==='page'?go('Channels',id):go('Chats',id)}/>:
      <button class="empty" onClick={()=>go('Channels')}><Keeper pose="carry" size={104}/><span><b>Put your first boat on the water</b>Connect Discord, Telegram, Slack or WhatsApp</span><Icon name="arrow"/></button>}
    {votes.map(v=><VoteCard v={v} key={v.id}/>)}
    <section><div class="between"><h2>Needs you</h2>{open.length>3&&<button onClick={()=>go('Inbox')}>All {open.length}<Icon name="arrow" size={16}/></button>}</div>
      {pending.map(p=><button key={p.id} class="line" onClick={()=>go('Change',p.id)}><Icon name={p.docId?'note':'send'} size={18}/><b>{p.title}</b><span class="chip gold">{p.state==='draft'?'Waits for your yes':p.steps.filter(s=>s.kind==='hand'&&s.state==='ready').length+' to paste'}</span></button>)}
      {choose.filter(f=>f.options?.length||!team).slice(0,4).map(f=><button class="line" key={f.id} onClick={()=>go('Facts',f.id)}><Icon name="facts" size={18}/><b>{f.topic}</b><span class="chip gold">{f.options?.length?'Pages disagree':'Not decided'}</span></button>)}
      {open.slice(0,3).map(c=><CardView card={c} key={c.id}/>)}
      {left>0&&<button class="line more" onClick={()=>go('Inbox')}>{left} more in the inbox<Icon name="arrow" size={16}/></button>}
      {calm&&<div class="calm"><Keeper pose="sleep" size={132}/><p><b>Nothing needs you.</b><br/>We wake you when somebody does.</p></div>}
    </section>
    {!!people.length&&<section><h2>Staying with</h2><p class="hint">People who had trouble. They leave this list when they say that it works, not when a message was sent.</p>
      <div class="sheet flush">{people.slice(0,8).map(f=><Person f={f} key={f.id}/>)}</div></section>}
    <section class="numbers" aria-label="What was handled">
      <p><b><Roll value={r.counts.alone}/></b>answered without you</p>
      {!!again&&<p><b><Roll value={again}/></b>helped by an answer you gave once</p>}
      <p><b><Roll value={r.counts.corrected}/></b>old {r.counts.corrected===1?'post':'posts'} corrected</p>
      {!!r.counts.quiet&&<p><b><Roll value={r.counts.quiet}/></b>small talk skipped without using AI</p>}
    </section>
  </>
}
