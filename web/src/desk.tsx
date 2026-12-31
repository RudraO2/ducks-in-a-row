import {useEffect,useRef,useState} from 'preact/hooks'
import type {Action} from '../../src/shared/room'
import {Brand,CopyText,ErrorLine,Form,val} from './ui'
import {issue,path,subscribe} from './room-api'
import {useLiveRoom} from './live-room'
import {RoomContext,useRoom} from './context'
import type {Screen} from './context'
import {Icon,Keeper} from './art'
import {Home} from './home'
import {Facts,Change,Announce} from './change'
import {Inbox} from './inbox'
import {Chats} from './chats'
import {Timeline,People,Channels} from './manage'
import {Find} from './find'
import './desk.css'

const NAV=[['Home','home'],['Inbox','inbox'],['Chats','chats'],['Plan','calendar'],['Facts','facts'],['People','people'],['Channels','plug'],['More','gear']] as const
/** On a phone the bar has room for five. The others wait under More. */
const LATER=new Set<Screen>(['Plan','People','Channels'])
function Menu({screen,find}:{screen:Screen;find:()=>void}){
  const {r,go}=useRoom()
  const count=r.cards.filter(c=>c.state==='open').length
  return <nav class="rail" aria-label="Room views">
    <Brand/>
    <button class="findButton" onClick={find}><Icon name="find" size={18}/><span>Find</span><kbd>{/Mac|iPhone/.test(navigator.platform)?'⌘':'Ctrl'} K</kbd></button>
    {NAV.map(([name,icon])=><button key={name} class={LATER.has(name)?'later':name==='More'?'last':''} onClick={()=>go(name)} aria-current={name===screen||name==='Home'&&screen==='Announce'?'page':undefined}>
      <Icon name={icon} size={20}/><span>{name}</span>{name==='Inbox'&&!!count&&<b aria-label={count+' open'}>{count}</b>}</button>)}
    <a class="pageLink" href={path('e',r.id)} target="_blank" rel="noopener"><Icon name="external" size={18}/>Event page</a>
  </nav>
}
function More(){
  const {r,run,busy,go,find}=useRoom()
  const [link,set]=useState(''),[note,say]=useState('')
  return <>
    <div class="extras">{NAV.filter(([name])=>LATER.has(name)).map(([name,icon])=><button class="tile" key={name} onClick={()=>go(name)}><Icon name={icon}/>{name}</button>)}
      <button class="tile" onClick={find}><Icon name="find"/>Find</button>
      <a class="tile" href={path('e',r.id)}><Icon name="external"/>Event page</a></div>
    <section class="sheet stack"><h2>Answers</h2>
      <label class="switch"><input type="checkbox" disabled={busy('settings')} checked={r.settings.auto} onChange={()=>run({do:'settings',auto:!r.settings.auto})}/><span>Answer at once when your facts prove it<small>Off means that every answer waits for you</small></span></label>
      <label class="switch"><input type="checkbox" disabled={busy('settings')} checked={r.settings.links!==false} onChange={()=>run({do:'settings',links:r.settings.links===false})}/><span>Put the source link under each answer</span></label>
      <label class="switch"><input type="checkbox" disabled={busy('settings')} checked={!!r.settings.welcome} onChange={()=>run({do:'settings',welcome:!r.settings.welcome})}/><span>Welcome new people<small>One message for all who came in, with the next dates and the rules. It replaces the one before, and it is corrected when a fact changes. Channels that ask you first stay quiet</small></span></label>
    </section>
    <section class="sheet stack"><h2>Notifications</h2><p>Your phone hears about people in trouble, scams and open questions. Never about what was answered already.</p>
      <button class="sub" onClick={async()=>{try{await subscribe(r.id);say('Notifications are on.')}catch(e){say(issue(e))}}}><Icon name="bell" size={18}/>Turn on for this device</button><p role="status">{note}</p>
      <label>The day in two lines, every evening<select disabled={busy('settings')} value={r.settings.digest??''} onChange={e=>run({do:'settings',digest:e.currentTarget.value===''?null:Number(e.currentTarget.value)})}><option value="">Off</option>{[17,18,19,20,21,22,23].map(h=><option value={h} key={h}>{h-12} pm</option>)}</select></label></section>
    <section class="sheet stack"><h2>Event details</h2><Form submit={d=>run({do:'settings',title:val(d,'title'),about:val(d,'about')})}>
      <label>Title<input required name="title" defaultValue={r.title}/></label>
      <label>About<textarea name="about" defaultValue={r.about}/></label>
      <button class="sub" disabled={busy('settings')}>Save details</button>
    </Form></section>
    <section class="sheet stack"><h2>Crew</h2><p>{r.crew.map(c=>c.name).join(', ')}</p>
      <Form submit={async d=>{const done=await run({do:'add-crew',name:val(d,'name')});if(done)set(done.link||location.origin+path('desk',r.id)+'#key='+encodeURIComponent(done.key||''))}}>
        <label>Name of the next crew member<input required name="name"/></label><button class="sub" disabled={busy('add-crew')}>Create invite</button>
        {link&&<div class="stack"><strong>Whoever has this link is in. Only share it with them.</strong><code>{link}</code><CopyText text={link} label="Copy invite"/></div>}
      </Form></section>
    <a href={path('check')}>Compare any public pages</a>
  </>
}
export function Desk({id,shared}:{id:string;shared:string}){
  const {room,cheer,execute,busy,error,fail,notice,reading,toast,priorDue}=useLiveRoom(id)
  const asked=useRef(new URLSearchParams(location.search).get('card')||'')
  const [screen,select]=useState<Screen>(shared||asked.current?'Inbox':'Home')
  const [focusId,focus]=useState(asked.current),[finding,look]=useState(false)
  useEffect(()=>{
    const press=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();look(on=>!on)}}
    addEventListener('keydown',press)
    return()=>removeEventListener('keydown',press)
  },[])
  const title=useRef<HTMLHeadingElement>(null)
  const navigation=useRef(0)
  function go(view:Screen,target=''){
    navigation.current++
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
    if(a.do==='announce'||a.do==='recap'||a.do==='vote'&&a.to==='settle'||a.do==='set-fact'||a.do==='read-docs'&&done.planId){
      const draft=done.planId||done.room.plans.find(p=>p.state==='draft'&&!room?.plans.some(old=>old.id===p.id))?.id
      if(draft)go('Change',draft)
    }
    if(a.do==='ask-for'&&done.cardId)go('Inbox',done.cardId)
    return done
  }
  if(!room)return <main class="opening"><Keeper pose={error?'oops':'bridge'} size={180}/>{error?<><ErrorLine text={error}/><button class="sub" onClick={()=>location.reload()}>Try again</button></>:<p role="status">Opening your desk</p>}</main>
  const View={Home,Facts,Change,Inbox,Announce,Plan:Timeline,People,Channels,More,Chats}[screen]
  const plan=room.plans.find(p=>p.id===focusId)
  const heading=screen==='Change'?(plan?.state==='draft'?'Look before it goes out':plan?.state==='running'?'On its way':plan?.state==='done'?'All in a row':'Almost there'):screen==='Announce'?'Write a post':screen==='Home'?room.title:screen
  const side=room.practice&&screen!=='Chats'
  return <RoomContext.Provider value={{r:room,go,run,busy,cheer,focusId,shared,priorDue,find:()=>look(true)}}>
    {finding&&<Find close={()=>look(false)}/>}
    <div role="status" class={toast?'toast visible':'toast'}>{toast}</div>
    <div class={'desk'+(side?' practice':'')+(screen==='Chats'?' wide':'')}>
      <Menu screen={screen} find={()=>look(true)}/>
      <main class="work">
        <header class="head"><div><h1 tabIndex={-1} ref={title}>{heading}</h1>
          {room.practice&&screen==='Home'&&<span class="chip gold">Practice event</span>}</div>
          <span class="reading" role="status">{reading}</span></header>
        <div class="feedback" aria-live="polite">{notice}<ErrorLine text={error}/></div>
        <div class="screen" key={screen+focusId}><View/></div>
      </main>
      {side&&<aside class="side"><Chats side/></aside>}
    </div>
  </RoomContext.Provider>
}
