import {useEffect,useState} from 'preact/hooks'
import type {EventPage} from '../../src/shared/room'
import {endpoint,mock} from './api'
import {ask,issue,join,page} from './room-api'
import {Brand,date,ErrorLine,Form,Out,Roll,Source,val} from './ui'
import {Icon,Keeper} from './art'
import {Row} from './water'
import './public.css'

function Countdown({event}:{event:EventPage}){
  const [time,tick]=useState(Date.now())
  useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),1000);return()=>clearInterval(timer)},[])
  const next=event.facts.flatMap(f=>f.state==='set'&&f.typed?.kind==='instant'?[{topic:f.topic,ms:Date.parse(f.typed.iso)-time}]:[]).filter(f=>f.ms>0).sort((a,b)=>a.ms-b.ms)[0]
  if(!next)return null
  const s=Math.ceil(next.ms/1000)
  return <div class="countdown"><Icon name="clock"/>{next.topic} in {[[Math.floor(s/86400),'d'],[Math.floor(s/3600)%24,'h'],[Math.floor(s/60)%60,'m'],[s%60,'s']].map(([n,u])=><b key={u}><Roll value={n}/>{u}</b>)}</div>
}
function calendar(event:EventPage){
  if(!mock)return endpoint('event/calendar',event.id)
  const dates=event.facts.flatMap(f=>f.typed?.kind==='instant'?['BEGIN:VEVENT','UID:'+f.id+'@'+event.id,'DTSTART:'+new Date(f.typed.iso).toISOString().replace(/[-:]/g,'').replace('.000',''),'SUMMARY:'+f.topic,'END:VEVENT']:[])
  return 'data:text/calendar;charset=utf-8,'+encodeURIComponent(['BEGIN:VCALENDAR','VERSION:2.0',...dates,'END:VCALENDAR'].join('\r\n'))
}
export function PublicEvent({id}:{id:string}){
  const [event,set]=useState<EventPage>(),[problem,fail]=useState(''),[waiting,busy]=useState('')
  const [response,answer]=useState<Awaited<ReturnType<typeof ask>>>(),[joined,confirm]=useState('')
  useEffect(()=>{
    async function load(){try{
      const info=await page(id)
      set(info);fail('');document.title=info.title+' · Ducks in a Row'
      const meta=document.querySelector<HTMLMetaElement>('meta[property="og:image"]')
      if(meta)meta.content=endpoint('event/card',id)
    }catch(e){fail(issue(e))}}
    load()
    const loop=setInterval(()=>{if(!document.hidden)load()},20000)
    window.addEventListener('focus',load)
    return()=>{clearInterval(loop);window.removeEventListener('focus',load)}
  },[id])
  const [error,setError]=useState('')
  return <><header class="mast"><Brand/>{event?.practice&&<strong>Practice event</strong>}</header>
    <main class="public stack"><ErrorLine text={problem}/>
      {!event?!problem&&<p role="status">Opening event…</p>:<>
      <div class="publicGrid">
        <section class="stack">
          <h1>{event.title}</h1><p>{event.about}</p>
          <Countdown event={event}/>
          <div class="sheet flush">{event.facts.map(f=><div class="factLine" key={f.id}><span>{f.topic}</span><strong><Roll value={f.state==='set'?f.value:'To be confirmed'}/></strong></div>)}</div>
          <div class="actions"><a class="sub" download="event.ics" href={calendar(event)}><Icon name="calendar"/>Add to calendar</a>
          {event.link&&<Out url={event.link}>Event site</Out>}</div>
          {!!event.changes.length&&<><h2>What changed</h2>{event.changes.map(c=><p key={c.at+c.topic}><strong>{c.topic}</strong> <del>{c.from||'Open'}</del> → {c.to}<br/><small>{date(c.at,event.zone)} · {event.zone}</small></p>)}</>}
          {!!event.answers?.length&&<><h2>Questions people asked</h2>{event.answers.map(a=><details key={a.title}><summary>{a.title}</summary><p>{a.text}</p><Source by="the organisers"/></details>)}</>}
          {!!event.channels.length&&<><h2>Where to find us</h2><Row boats={event.channels.map((c,i)=>({...c,id:String(i),label:''}))} open={i=>window.open(event.channels[+i]!.url,'_blank','noopener')}/></>}
        </section>
        <aside class="stack">
          <div class="asks"><Keeper pose={waiting==='ask'?'think':response?.waiting?'carry':response?'party':'wave'} size={104}/><Form className="sheet stack" submit={async d=>{
            busy('ask');setError('');answer(undefined)
            try{answer(await ask(id,val(d,'text')))}catch(e){setError(issue(e))}finally{busy('')}
          }}>
            <label>Ask a question<input name="text" required pattern=".*\S.*" placeholder="When do we submit?"/></label>
            <button class="dark" disabled={!!waiting}>{waiting==='ask'?'Checking…':'Ask'} <Icon name="arrow"/></button>
            <div role="status">{response&&(response.waiting?'The organisers have your question. Ask again on this page later to check for an answer.':<div class="stack"><b>{response.answer}</b><Source basis={response.basis}/></div>)}</div>
          </Form></div>
          <ErrorLine text={error}/>
          {joined?<h2 role="status">{joined==='in'?'You’re on the guest list.':'You’re on the waiting list.'}</h2>:event.join.open&&
          <Form className="sheet stack" submit={async d=>{
            busy('join');setError('')
            try{confirm((await join(id,{name:val(d,'name'),email:val(d,'email'),team:val(d,'team')})).state)}catch(e){setError(issue(e))}finally{busy('')}
          }}>
            <h2>{event.join.seats!=null&&event.join.taken>=event.join.seats?'Join the waiting list':'Join the event'}</h2>
            <label>Name<input required name="name" autoComplete="name"/></label><label>Email<input name="email" required type="email" autoComplete="email"/></label><label>Team (optional)<input name="team"/></label>
            <button class="cta" disabled={!!waiting}>{waiting==='join'?'Joining…':'Join'}</button>
          </Form>}
        </aside>
      </div></>}
    </main></>
}
