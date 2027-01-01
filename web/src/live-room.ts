import {useEffect,useRef,useState} from 'preact/hooks'
import type {Action,Card,Room,RoomEvent,Step} from '../../src/shared/room'
import {issue,path,readRoom,send} from './room-api'
import {nameOf} from './context'

type Verb=Action['do']
function lockKey(verb:Verb,id=''){
  const group=['answer','card','remove-message','accept'].includes(verb)?'card':
    ['edit-plan','approve-plan','drop-plan','retry-plan'].includes(verb)?'plan':
    ['remove-channel','check-channel'].includes(verb)?'channel':
    ['set-fact','remove-fact'].includes(verb)?'fact':verb
  return group+':'+id
}
function target(a:Action){
  if('stepId' in a)return a.stepId
  if('planId' in a)return a.planId
  if('cardId' in a)return a.cardId
  if('orderId' in a)return a.orderId
  if('voteId' in a)return a.voteId
  if('followId' in a)return a.followId
  if('messageId' in a)return a.messageId
  if('from' in a)return a.from
  if('channelId' in a&&a.do!=='ask-for'&&a.do!=='say')return a.channelId
  if(a.do==='set-fact'||a.do==='remove-fact')return a.factId
  if('taskId' in a)return a.taskId
  if('leadId' in a)return a.leadId
  if('noteId' in a)return a.noteId
  if('guestId' in a)return a.guestId
  if('reminderId' in a)return a.reminderId
  return ''
}
type Stream={cards:Map<string,Card>;steps:Map<string,Step>;plan?:string;line?:string}
export function useLiveRoom(id:string){
  const [room,render]=useState<Room>(),[error,fail]=useState(''),[notice,notify]=useState('')
  const [toast,show]=useState(''),[reading,read]=useState('')
  const [syncError,setSyncError]=useState('')
  const current=useRef<Room>(),streams=useRef(new Map<string,Stream>())
  const priorDue=useRef(new Map<string,string>()),toasts=useRef<string[]>([]),toastTimer=useRef<number>()
  const seen=useRef(new Set<string>()),alive=useRef(true)
  function cheer(text:string){toasts.current.push(text);if(toastTimer.current===undefined)nextToast()}
  function nextToast(){
    const text=toasts.current.shift()
    show(text||'')
    toastTimer.current=text?window.setTimeout(nextToast,2400):undefined
  }
  // Keep the server snapshot separate from partial events. A concurrent poll or
  // chat response must neither rewind that snapshot nor erase an active send.
  function publish(snapshot?:Room){
    if(!alive.current)return
    const old=current.current
    if(snapshot&&(!old||Date.parse(snapshot.updatedAt)>Date.parse(old.updatedAt))){
      if(old)for(const m of snapshot.reminders){
        const before=old.reminders.find(x=>x.id===m.id)?.due
        if(before&&m.due!==before)priorDue.current.set(m.id,before)
      }
      current.current=snapshot
      document.title=snapshot.title+' · Ducks in a Row'
    }
    if(!current.current)return
    const next={...current.current}
    for(const stream of streams.current.values()){
      if(stream.plan)next.plans=next.plans.map(p=>{
        if(p.id!==stream.plan||p.state==='done'||p.state==='dropped')return p
        return {...p,state:'running',steps:p.steps.map(s=>s.state==='done'?s:stream.steps.get(s.id)||s)}
      })
      if(stream.cards.size){
        const cards=new Map(next.cards.map(c=>[c.id,c]))
        for(const c of stream.cards.values()){
          const known=cards.get(c.id)
          if(!known||known.state==='open'&&c.state==='done')cards.set(c.id,c)
        }
        next.cards=[...cards.values()]
      }
    }
    render(next)
    read(streams.current.get('sync:')?.line||'')
    notify([...streams.current.entries()].filter(([key])=>key!=='sync:'&&key!=='say:').at(-1)?.[1].line||'')
  }
  const busy=(verb:Verb,subject?:string)=>streams.current.has(lockKey(verb,subject))
  async function execute(a:Action,background=false){
    const key=lockKey(a.do,target(a))
    if(streams.current.has(key))return
    const stream:Stream={cards:new Map(),steps:new Map()}
    if(a.do==='approve-plan'||a.do==='retry-plan')stream.plan=a.planId
    if(!background&&!stream.plan&&!['say','step-done','sync','answer','reply','accept','card','follow','ours','channel','settings','task','vote','come-in'].includes(a.do))stream.line='Working…'
    streams.current.set(key,stream)
    if(!background)fail('')
    publish()
    function event(e:RoomEvent){
      if(!alive.current)return
      if(e.type==='say'){
        if(a.do==='sync'&&!/^Reading \d+ new message/.test(e.text))return
        stream.line=e.text
      }else if(e.type==='step'){
        stream.plan=e.planId
        stream.steps.set(e.step.id,e.step)
      }else if(e.type==='card'){
        const c=e.card
        stream.cards.set(c.id,c)
        if(c.state==='done'&&c.by==='Ducks'&&current.current&&!seen.current.has(c.id)){
          seen.current.add(c.id)
          for(const m of c.messages)cheer('Answered '+m.who+' in '+nameOf(current.current,m.channelId))
        }
      }else if(e.type==='error'&&e.room)publish(e.room)
      else return
      publish()
    }
    try{
      const result=await send(a,event,id)
      publish(result.room)
      if(background&&alive.current)setSyncError('')
      return result
    }catch(e){
      if(alive.current){
        if(background)setSyncError('Could not read new posts. We’ll try again shortly.')
        else fail(issue(e))
      }
      if(stream.plan)try{publish((await readRoom(id)).room)}catch{/* Keep the latest server snapshot. */}
    }finally{
      streams.current.delete(key)
      publish()
    }
  }
  useEffect(()=>{
    alive.current=true
    let loading=false,lastRead=0,lastSync=0,syncedChat=''
    const latest=(r:Room)=>r.chat?.at(-1)?.id||''
    async function sync(){
      const r=current.current
      if(!r||document.hidden||busy('sync'))return
      const fast=r.channels.some(c=>c.mode==='live')||latest(r)!==syncedChat
      // Made-up people answer back a few seconds after they got help.
      const justNow=(at:string)=>Date.now()-Date.parse(at)<60_000
      const listening=r.practice&&(r.follows?.some(f=>f.state==='watching')||r.votes?.some(v=>v.state==='open'&&justNow(v.at))||r.posts.some(p=>p.replyTo&&p.text.startsWith('Update: ')&&justNow(p.at)))
      if(lastSync&&Date.now()-lastSync<(listening?7000:fast?20000:60000))return
      lastSync=Date.now()
      if(await execute({do:'sync'},true))syncedChat=latest(r)
    }
    async function load(){
      if(loading)return
      lastRead=Date.now()
      loading=true
      try{
        const data=await readRoom(id)
        if(!alive.current)return
        const first=!current.current
        publish(data.room)
        if(first){
          localStorage.setItem('last-room',path('desk',id))
          void sync()
        }
      }catch(e){if(!current.current&&alive.current)fail(issue(e))}
      finally{loading=false}
    }
    function tick(){
      if(document.hidden)return
      const pairing=current.current?.channels.some(c=>c.kind==='telegram'&&c.state==='pairing')
      if(Date.now()-lastRead>=(pairing?5000:15000))void load()
      void sync()
    }
    function resume(){if(!document.hidden){void load();void sync()}}
    void load()
    const timer=setInterval(tick,1000)
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('focus',resume)
    return()=>{
      alive.current=false;clearInterval(timer);clearTimeout(toastTimer.current)
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('focus',resume)
    }
  },[id])
  return {room,cheer,execute,busy,error,fail,notice,reading:reading||syncError,toast,priorDue:priorDue.current}
}
