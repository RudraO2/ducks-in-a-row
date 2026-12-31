import {createContext} from 'preact'
import {useContext} from 'preact/hooks'
import type {Room,Action,Card,Channel,Fact} from '../../src/shared/room'
import type {Done} from './room-api'
export const screens=['Home','Inbox','Chats','Plan','Facts','People','Channels','More','Announce','Change'] as const
export type Screen=typeof screens[number]
export type Work={
  r:Room;busy:(verb:Action["do"],subject?:string)=>boolean;run:(a:Action)=>Promise<Done|undefined>
  go:(s:Screen,id?:string)=>void;find:()=>void;cheer:(text:string)=>void;focusId:string;shared:string;priorDue:Map<string,string>
}
export const RoomContext=createContext<Work>(null!)
export const useRoom=()=>useContext(RoomContext)
export const nameOf=(r:Room,id:string)=>r.channels.find(c=>c.id===id)?.name||({forward:'Forwarded',hand:'Forwarded',public:'Event page',site:'Event page'}[id]||id)
export function outstanding(r:Room){
  const ids=new Set<string>()
  for(const c of r.channels)if(c.state!=='on')ids.add(c.id)
  for(const card of r.cards)if(card.state==='open'&&card.fix)ids.add(card.fix.channelId)
  for(const plan of r.plans)if(['partly','running','done'].includes(plan.state))
    for(const s of plan.steps)if(s.state!=='done'&&s.state!=='skipped')ids.add(s.channelId)
  return ids
}
const priority={care:0,shield:1,broken:2,question:3,page:4}
export function cardOrder(a:Card,b:Card){
  return priority[a.kind]-priority[b.kind]||b.at.localeCompare(a.at)
}
export function deadline(r:Room){
  return r.facts.find(f=>f.id==='closes')||r.facts.find((f:Fact)=>/entries close|submit by|submission deadline|deadline|closes? at|ends?$/i.test(f.topic))||r.facts.find(f=>f.typed?.kind==='instant')
}
export const teamQuestion=(c:Card)=>c.kind==='question'&&/team|members|people in|group size/i.test([c.title,...c.messages.map(m=>m.text)].join(' '))
/** A WhatsApp group that was switched off is not one of the places any more. */
export const isOff=(c:Channel)=>c.kind==='whatsapp'&&c.mode==='live'&&c.state==='pairing'
export const byUs=(by?:string)=>by==='Ducks'
/** "40 min", "3 h". Never "0 min" while there is time. */
export const left=(iso:string)=>{const m=Math.max(1,Math.round((Date.parse(iso)-Date.now())/60_000));return m<90?m+' min':m<2880?Math.round(m/60)+' h':Math.round(m/1440)+' days'}
/** "12 min", "3 h". Short, because it stands next to a name. */
export function ago(iso:string,now=Date.now()){
  const m=Math.max(0,Math.round((now-Date.parse(iso))/60_000))
  return m<1?'now':m<60?m+' min':m<2880?Math.round(m/60)+' h':Math.round(m/1440)+' d'
}
