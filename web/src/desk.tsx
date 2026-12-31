import {useRef,useState} from 'preact/hooks'
import type {Action} from '../../src/shared/room'
import {Brand,CopyText,ErrorLine,Form,val} from './ui'
import {issue,path,subscribe} from './room-api'
import {useLiveRoom} from './live-room'
import {RoomContext,screens,useRoom} from './context'
import type {Screen} from './context'
import {Icon} from './art'
import {Pond,Facts,Change,Announce} from './change'
import {Chat,Inbox} from './inbox'
import {Timeline,People,Channels} from './manage'
import './desk.css'

const symbols={
  Pond:'M2 9q2 3 5 0t5 0t5 0t5 0M2 15q2 3 5 0t5 0t5 0t5 0',
  Facts:'M5 4h14v17H5zM9 9h6m-6 4h6m-6 4h3M9 2v3m6-3v3',
  Inbox:'M3 13 6 4h12l3 9v7H3ZM3 13h5l2 3h4l2-3h5',
  Announce:'M4 9h5l11-5v16L9 15H4ZM7 15l2 6h3l-2-5M9 9v6',
  Plan:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 15l3 2 5-4',
  People:'M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q6 3 0 7m0 3q5 1 5 7',
  Channels:'M8 3v6m8-6v6M5 9h14v2a7 7 0 0 1-14 0ZM12 18v4',
  Chat:'M3 4h18v13H10l-6 4v-4H3ZM8 9h8m-8 4h5',More:'M4 12h1m6 0h1m6 0h1',Change:'M3 12h18'
}
function Menu({screen,more=false}:{screen:Screen;more?:boolean}){
  const {r,go}=useRoom()
  const count=r.cards.filter(c=>c.state==='open').length
  return <nav class={more?'extras':'rail'} aria-label={more?'More tools':'Room views'}>
    {screens.filter(s=>s!=='Change'&&(s!=='Chat'||r.practice)&&(!more||['Announce','Plan','People','Channels'].includes(s))).map(s=>
      <button key={s} class={'nav'+s} onClick={()=>go(s)} aria-current={s===screen?'page':undefined}>
        <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" stroke-width={s==='More'?4:1.9} stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d={symbols[s]}/></svg>
        {s}{s==='Inbox'&&!!count&&<b>{count}</b>}</button>)}
  </nav>
}
function More(){
  const {r,run,busy}=useRoom()
  const [link,set]=useState(''),[note,say]=useState('')
  return <div class="stack"><Menu screen="More" more/>
    <h2>Event details</h2><Form submit={d=>run({do:'settings',title:val(d,'title'),about:val(d,'about')})}>
      <label>Title<input required name="title" defaultValue={r.title}/></label>
      <label>About<textarea name="about" defaultValue={r.about}/></label>
      <button class="dark" disabled={busy('settings')}>Save details</button>
    </Form>
    <h2>Crew</h2>{r.crew.map(c=><p key={c.id}>{c.name} · {c.role}</p>)}
    <Form submit={async d=>{const done=await run({do:'add-crew',name:val(d,'name')});if(done)set(done.link||location.origin+path('desk',r.id)+'#key='+encodeURIComponent(done.key||''))}}>
      <label>Crew member’s name<input required name="name"/></label><button class="sub" disabled={busy('add-crew')}>Create invite</button>
      {link&&<div class="stack"><strong>Only share this private link with your crew member.</strong><code>{link}</code><CopyText text={link} label="Copy invite"/></div>}
    </Form>
    <button class="sub" onClick={async()=>{try{await subscribe(r.id);say('Notifications are on.')}catch(e){say(issue(e))}}}>Turn on notifications</button>
    <p role="status">{note}</p><a href={path('check')}>Just check a link</a>
  </div>
}
export function Desk({id,shared}:{id:string;shared:string}){
  const {room,execute,busy,error,fail,notice,reading,toast,priorDue}=useLiveRoom(id)
  const [screen,select]=useState<Screen>(shared?'Inbox':'Pond')
  const [focusId,focus]=useState('')
  const title=useRef<HTMLHeadingElement>(null)
  const navigation=useRef(0)
  function go(view:Screen,target=''){
    navigation.current++
    if(view==='Chat'&&matchMedia('(min-width:981px)').matches){
      document.querySelector<HTMLInputElement>('.side .compose input')?.focus()
      if(document.querySelector('.side .compose input'))return
    }
    select(view);focus(target);fail('')
    requestAnimationFrame(()=>{
      const el=document.getElementById('focus-'+target)
      if(el&&target){el.focus();el.scrollIntoView({block:'center'})}
      else{window.scrollTo(0,0);title.current?.focus({preventScroll:true})}
    })
  }
  async function run(a:Action){
    const from=navigation.current
    const done=await execute(a)
    if(!done||from!==navigation.current)return done
    if(a.do==='announce'||a.do==='set-fact'||a.do==='read-docs'&&done.planId){
      const draft=done.planId||done.room.plans.find(p=>p.state==='draft'&&!room?.plans.some(old=>old.id===p.id))?.id
      if(draft)go('Change',draft)
    }
    if(a.do==='ask-for'&&done.cardId)go('Inbox',done.cardId)
    return done
  }
  if(!room)return <main class="mast stack"><Brand/>{error?<><ErrorLine text={error}/><button class="sub" onClick={()=>location.reload()}>Try again</button></>:<p role="status">Opening room…</p>}</main>
  const View={Pond,Facts,Change,Inbox,Announce,Plan:Timeline,People,Channels,More,Chat}[screen]
  const currentPlan=room.plans.find(p=>p.id===focusId)
  const heading=currentPlan?.state==='draft'?'Review change':currentPlan?.state==='running'?'Updating places':currentPlan?.state==='done'?'Change complete':'Change progress'
  return <RoomContext.Provider value={{r:room,go,run,busy,focusId,shared,priorDue}}>
    <header class="top"><Brand/><span class="reading" role="status">{reading}</span><div class="actions">{room.practice&&<strong>Practice event</strong>}<a href={path('e',id)}>Event page <Icon name="external" size={16}/></a></div></header>
    <div role="status" class={toast?'toast visible':'toast'}>{toast}</div>
    <div class={'desk'+(room.practice?' practice':'')}>
      <Menu screen={screen}/>
      <main class="work stack">
        <div class="between"><h1 tabIndex={-1} ref={title}>{screen==='Pond'?room.title:screen==='Change'?heading:screen==='Chat'?'Practice chat':screen}</h1>
        {screen==='Pond'&&<button class="dark" onClick={()=>go('Announce')}><Icon name="plus" size={17}/>Announce</button>}</div>
        {screen!=='Pond'&&<button class="back" onClick={()=>go('Pond')}>← {room.title}</button>}
        <div class="feedback" aria-live="polite">{notice}<ErrorLine text={error}/></div>
        <View key={screen+focusId}/>
      </main>
      {room.practice&&screen!=='Chat'&&<aside class="side"><Chat/></aside>}
    </div>
  </RoomContext.Provider>
}
