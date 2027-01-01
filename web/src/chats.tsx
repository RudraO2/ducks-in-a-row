import {useEffect,useRef,useState} from 'preact/hooks'
import type {Card,Post,Room,Said} from '../../src/shared/room'
import {Icon,Keeper,Sign} from './art'
import {byUs,deadline,isOff,teamQuestion,useRoom} from './context'
import {Grow,Out,Source} from './ui'
import {Answer} from './inbox'

const clock=(iso:string,zone:string)=>new Date(iso).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:zone})
const day=(iso:string,zone:string)=>new Date(iso).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short',timeZone:zone})
const seconds=(ms:number)=>ms<90_000?Math.max(1,Math.round(ms/1000))+' s':ms<5_400_000?Math.round(ms/60_000)+' min':Math.round(ms/3_600_000)+' h'

/** Every message gets a verdict. That is how you know that nothing was missed and nobody was bothered. */
function verdict(r:Room,m:Said,reading:boolean):[string,string]|undefined{
  if(m.crew||r.ours?.some(o=>o.from===m.from))return ['Your crew','']
  const happy=r.follows?.some(f=>f.state==='solved'&&f.who===m.who&&f.path.findLast(p=>p.kind==='said')?.text===m.text&&f.path.length>1)
  if(happy)return ['Solved','leaf']
  const c=r.cards.find(c=>c.id===m.cardId)||r.cards.find(c=>c.messages.some(x=>x.id===m.id))
  if(!c)return m.who==='You'&&reading||reading&&!r.chat?.some(x=>x.cardId)?['Reading…','']:['Left alone','quiet']
  if(c.state==='dismissed')return ['You discarded it','quiet']
  if(c.state==='open')return c.kind==='care'?['Needs a person','coral']:c.kind==='shield'?['Not safe','coral']:['Waits for you','gold']
  if(c.kind==='shield')return ['Handled','leaf']
  const sent=r.posts.find(p=>p.replyTo===m.id)
  if(!byUs(c.by))return ['Answered by '+(c.by||'you'),'leaf']
  return [sent?'Answered in '+seconds(Date.parse(sent.at)-Date.parse(m.at)):'Answered','leaf']
}
const NEW=['Asha','Noor','Vikram','Lena','Farhan','Priya','Joel','Tara']
type Line={at:string;said:Said}|{at:string;post:Post}
export function Chats({side=false}:{side?:boolean}){
  const {r,busy,run,go,focusId}=useRoom()
  const places=r.channels.filter(c=>c.kind!=='page'&&c.kind!=='email'&&!isOff(c))
  const latest=r.chat?.at(-1)?.channelId
  const [selected,select]=useState(side?'':focusId),[text,edit]=useState(''),[pending,wait]=useState<{id:string;text:string}>()
  const [quiet,hide]=useState(false),[to,answerTo]=useState<Said>(),[who,ask]=useState('')
  const active=places.find(c=>c.id===selected)||places.find(c=>c.id===latest)||places[0]
  const list=useRef<HTMLDivElement>(null),tabs=useRef<HTMLDivElement>(null)
  const lines:Line[]=[...(r.chat||[]).filter(m=>m.channelId===active?.id).map(said=>({at:said.at,said})),
    ...r.posts.filter(p=>p.channelId===active?.id&&p.state!=='failed').map(post=>({at:post.at,post}))].sort((a,b)=>a.at.localeCompare(b.at))
  const reading=busy('sync')||busy('say')
  const waiting=(id:string)=>r.cards.filter(c=>c.state==='open'&&c.messages.some(m=>m.channelId===id)).length
  useEffect(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight},[active?.id,lines.length,pending])
  useEffect(()=>{
    const tab=tabs.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if(tab)tabs.current!.scrollLeft=tab.offsetLeft-(tabs.current!.clientWidth-tab.offsetWidth)/2
  },[active?.id])
  if(!active)return <div class="calm"><Keeper pose="bridge" size={170}/><p><b>No chats yet.</b><br/>Connect a server or a group and you see every message here, and what became of it.</p><button class="cta" onClick={()=>go('Channels')}><Icon name="plug" size={18}/>Connect a chat</button></div>
  const practice=active.mode==='practice'
  const end=deadline(r)
  const five=r.cards.find(c=>c.state==='open'&&teamQuestion(c))||r.facts.find(f=>/team/i.test(f.topic))
  const ideas=[end?.question||'When do entries close?',five?'Can we be five in a team?':'What does it cost?','entry kab tak hai?']
  async function speak(value:string){
    if(!value.trim()||busy('say'))return
    wait({id:active!.id,text:value.trim()});edit('')
    if(!await run({do:'say',channelId:active!.id,who:'You',text:value.trim()}))edit(value)
    wait(undefined)
  }
  async function reply(){
    if(!to||!text.trim())return
    if(await run({do:'reply',messageId:to.id,text:text.trim(),keep:false})){edit('');answerTo(undefined)}
  }
  const cards=new Map<string,Card>()
  for(const l of lines)if('said' in l&&l.said.cardId){
    const c=r.cards.find(c=>c.id===l.said.cardId)
    if(c?.state==='open'&&(c.kind==='question'||c.kind==='care'))cards.set(l.said.id,c)
  }
  // One draft for each question, under the last person who asked it here.
  const draft=new Map([...cards].map(([id,c])=>[c.id,{id,c}]))
  const shown=quiet?lines.filter(l=>'post' in l||l.said.cardId||l.said.crew||l.said.who==='You'):lines
  let date=''
  return <div class={'chats'+(side?' slim':'')}>
    <div class="places" ref={tabs} role="group" aria-label="Chats">{places.map(c=>{const n=waiting(c.id)
      return <button key={c.id} aria-pressed={active.id===c.id} onClick={()=>{select(c.id);answerTo(undefined)}}><Sign kind={c.kind} size={side?16:20}/><span>{c.name}</span>{!!n&&<b aria-label={n+' waiting'}>{n}</b>}</button>})}
      {!side&&!r.practice&&<button class="add" onClick={()=>go('Channels')}><Icon name="plus" size={18}/><span>Connect</span></button>}</div>
    <section class="thread">
      <header><div><h2>{active.name}</h2><small>{active.mode==='hand'?'You run it by hand':practice?'Made up, and it reacts':active.state==='broken'?active.note||'Lost contact':active.ask?'Every answer waits for you':r.settings.auto?'Proven answers go out alone':'Every answer waits for you'}</small></div>
        {!side&&<div class="actions">{active.mode==='live'&&<label class="switch"><input type="checkbox" checked={!!active.ask} disabled={busy('channel',active.id)} onChange={()=>run({do:'channel',channelId:active.id,ask:!active.ask})}/><span>Ask me first</span></label>}
          <label class="switch"><input type="checkbox" checked={quiet} onChange={()=>hide(!quiet)}/><span>Hide small talk</span></label></div>}</header>
      <div ref={list} class="messages" aria-live="polite">
        {!shown.length&&<div class="calm"><Keeper pose="read" size={130}/><p>{active.state==='pairing'?'Waiting for the code in this chat.':'Nothing was said since we listen here.'}</p></div>}
        {shown.map(l=>{
          const heading=day(l.at,r.zone),fresh=heading!==date;date=heading
          if('post' in l){
            const p=l.post,q=r.chat?.find(m=>m.id===p.replyTo),card=r.cards.find(c=>c.messages.some(m=>m.id===p.replyTo))
            return <>{fresh&&<p class="day" key={heading}>{heading}</p>}<div class="bubble mine" key={p.id}>
              {q&&<small class="to">To {q.who}</small>}
              <p class="lines" key={p.text}>{p.text}</p>
              {!!p.before?.length&&<details open={p.kind==='answer'&&p.before.at(-1)!.text.length<160}><summary>Corrected</summary><del>{p.before.at(-1)!.text}</del></details>}
              {p.kind==='answer'&&!!card?.basis?.length&&byUs(card.by)&&<Source basis={card.basis.slice(0,1).map(b=>p.before?.length?{...b,quote:r.facts.find(f=>f.id===b.factId)?.value||b.quote}:b)}/>}
              <small class="when">{p.kind==='announcement'?'Announcement · ':p.kind==='reminder'?'Reminder · ':p.kind==='vote'?'Vote · ':p.kind==='welcome'?'Welcome · ':''}{clock(p.at,r.zone)}{p.url&&<> · <Out url={p.url}>Open</Out></>}</small></div></>
          }
          const m=l.said,v=verdict(r,m,reading),d=[...draft.values()].find(x=>x.id===m.id)?.c
          const ours=r.ours?.some(o=>o.from===m.from)
          return <>{fresh&&<p class="day" key={heading}>{heading}</p>}<div class={'bubble'+(v?.[1]==='quiet'?' faint':'')} key={m.id}>
            <div class="name">{m.from&&!side?<button onClick={()=>ask(who===m.id?'':m.id)} aria-expanded={who===m.id}>{m.who}</button>:<b>{m.who}</b>}<small>{clock(m.at,r.zone)}</small>
              {!side&&!m.crew&&!practice&&!d&&<button class="reply" onClick={()=>{answerTo(m);document.getElementById('compose')?.focus()}}>Reply</button>}</div>
            {who===m.id&&<div class="ask"><p>{ours?`${m.who} is one of your crew. We never answer them.`:`Is ${m.who} one of your crew? Then we never answer them, and what they say counts as an answer.`}</p>
              <button class="sub" disabled={busy('ours',m.from)} onClick={async()=>{if(await run({do:'ours',from:m.from!,who:m.who,yes:!ours}))ask('')}}>{ours?'Not any more':'Yes, one of us'}</button></div>}
            <p class="lines">{m.text}</p>
            {v&&<span class={'chip '+v[1]}>{v[0]}</span>}
            {d&&(side?<button class="sub small" onClick={()=>go('Inbox',d.id)}>Answer</button>:<Answer card={d} short/>)}
          </div></>
        })}
        {pending?.id===active.id&&!lines.some(l=>'said' in l&&l.said.who==='You'&&l.said.text===pending.text)&&<div class="bubble"><b>You</b><p>{pending.text}</p><span class="chip">Reading…</span></div>}
      </div>
      {active.mode==='hand'?<div class="foot"><p class="hint">We can not read this group. When somebody asks there, bring the question here and you get the answer to paste.</p><button class="sub" onClick={()=>go('Inbox','forward')}>Bring a question</button></div>:
      practice?<form class="foot" onSubmit={e=>{e.preventDefault();void speak(text)}}>
        <div class="ideas">{r.settings.welcome&&<button type="button" disabled={busy('come-in')} onClick={()=>run({do:'come-in',channelId:active.id,who:NEW[Math.floor(Math.random()*NEW.length)]!})}><Icon name="plus" size={14}/> Somebody new comes in</button>}{ideas.map(q=><button key={q} type="button" disabled={busy('say')} onClick={()=>speak(q)}>{q}</button>)}</div>
        <div class="compose"><input required value={text} aria-label="Speak as a participant" placeholder="Write as a participant" onInput={e=>edit(e.currentTarget.value)}/><button class="round go" disabled={busy('say')||!text.trim()} aria-label="Send"><Icon name="send" size={20}/></button></div>
      </form>:to?<form class="foot" onSubmit={e=>{e.preventDefault();void reply()}}>
        <div class="between"><small>To {to.who}: “{to.text.slice(0,80)}”</small><button type="button" class="reply" onClick={()=>answerTo(undefined)}>Cancel</button></div>
        <div class="compose"><Grow hidden label={'Answer '+to.who} value={text} set={edit} placeholder={'Answer '+to.who}/><button class="round go" disabled={busy('reply',to.id)||!text.trim()} aria-label="Send"><Icon name="send" size={20}/></button></div>
      </form>:null}
    </section>
  </div>
}
