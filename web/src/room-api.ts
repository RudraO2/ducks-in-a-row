import {endpoint, mock} from './api'
import type {Action, Card, EventPage, Phone, PhonePress, Room, RoomEvent} from '../../src/shared/room'
export type Start = {practice?:true; link?:string; title?:string; pasted?:{label:string;text:string}[]}
export type Done = Extract<RoomEvent,{type:'done'}>
export type Listener = (event:RoomEvent)=>void
export const path = (route:string,id?:string) => '/'+route+(id?'/'+encodeURIComponent(id):'')+(mock?'?mock=1':'')
export const issue = (e:unknown) => e instanceof TypeError ? 'Could not reach the event. Check your connection and try again.' :
  e instanceof SyntaxError ? 'The response was incomplete. Refresh and try again.' : (e as Error).message
async function request(url:string,body?:unknown,id?:string) {
  const headers = new Headers()
  if (id) headers.set('x-room-key',localStorage.getItem('room-key:'+id) || '')
  if (body) headers.set('Content-Type','application/json')
  const res = await fetch(url,{headers, method:body?'POST':'GET',body:JSON.stringify(body),cache:'no-store'})
  if (!res.ok) {
    const data = await res.json().catch(()=>null)
    throw new Error(res.status===403?'This room needs a crew key. Open your invite link on this device.':
      data?.error || data?.message || 'The event service did not respond. Try again in a moment.')
  }
  return res
}
async function* lines(res:Response):AsyncGenerator<RoomEvent> {
  const reader=res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let tail=''
  try {
    while(true){
      const {value,done}=await reader.read()
      const rows=(tail+(value||'')).split('\n')
      tail=rows.pop()!
      for(const row of rows) if(row.trim()) yield JSON.parse(row)
      if(done) break
    }
    if(tail.trim()) yield JSON.parse(tail)
  } finally {reader.releaseLock()}
}
export async function send(input:Action|Start,onEvent:Listener,id?:string):Promise<Done>{
  const events=mock?(await import('./mock/room')).act(input,id):
    lines(await request('/api/room/'+(id?'do':'new'),{id,...input},id))
  for await(const event of events){
    onEvent(event)
    if(event.type==='error') throw new Error(event.message)
    if(event.type==='done'){
      if(!id && event.key) localStorage.setItem('room-key:'+event.room.id,event.key)
      return event
    }
  }
  throw new Error('The connection closed early. Refresh to check what was saved.')
}
export async function readRoom(id:string):Promise<{room:Room;me:string}>{
  if(mock) return {room:(await import('./mock/room')).read(id),me:'owner'}
  return (await request(endpoint('room',id),undefined,id)).json()
}
/** Looks at the crew member's own WhatsApp, or presses something there. */
export async function phone(id:string,press?:PhonePress):Promise<Phone>{
  if(mock) return {state:'away',start:'npm start '+location.origin+'/w/your-key',waiting:[]}
  return (await request(press?'/api/room/phone':endpoint('room/phone',id),press&&{id,press},id)).json()
}
export async function page(id:string):Promise<EventPage>{
  if(mock) return (await import('./mock/room')).page(id)
  return (await request(endpoint('event',id))).json()
}
export async function ask(id:string,text:string):Promise<{answer?:string;basis?:Card['basis'];waiting:boolean}>{
  if(mock) return (await import('./mock/room')).ask(id,text)
  return (await request('/api/event/ask',{id,text})).json()
}
export async function join(id:string,data:{name:string;email:string;team:string}):Promise<{state:'in'|'waiting'}>{
  if(mock) return (await import('./mock/room')).join(id,data)
  return (await request('/api/event/join',{id,...data})).json()
}
/** A random word that only this browser knows. It lets somebody change their mind, and says nothing about them. */
function voter(){
  let word=localStorage.getItem('voter')
  if(!word)localStorage.setItem('voter',word=crypto.randomUUID())
  return word
}
export async function vote(id:string,voteId:string,option:number):Promise<EventPage>{
  if(mock) return page(id)
  const now=await (await request('/api/event/vote',{id,voteId,option,voter:voter()})).json()
  localStorage.setItem('vote:'+voteId,String(option))
  return now
}
export async function subscribe(id:string){
  if(mock) throw new Error('Notifications are available on the live site.')
  if(!('serviceWorker' in navigator && 'PushManager' in window) || !(await navigator.serviceWorker.getRegistration()))
    throw new Error('Open the installed app on a device that supports notifications.')
  if(await Notification.requestPermission()!=='granted') throw new Error('Allow notifications in browser settings and try again.')
  const {key}=await (await request('/api/push/key')).json()
  const manager=(await navigator.serviceWorker.ready).pushManager
  const subscription=await manager.getSubscription() || await manager.subscribe({userVisibleOnly:true,applicationServerKey:key})
  await request('/api/push/subscribe',{id,subscription},id)
}
