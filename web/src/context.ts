import {createContext} from 'preact'
import {useContext} from 'preact/hooks'
import type {Room,Action,Card,Fact} from '../../src/shared/room'
import type {Done} from './room-api'
export const screens=['Pond','Facts','Inbox','Announce','Plan','People','Channels','Chat','More','Change'] as const
export type Screen=typeof screens[number]
export type Work={
  r:Room;busy:(verb:Action["do"],subject?:string)=>boolean;run:(a:Action)=>Promise<Done|undefined>
  go:(s:Screen,id?:string)=>void;focusId:string;shared:string;priorDue:Map<string,string>
}
export const RoomContext=createContext<Work>(null!)
export const useRoom=()=>useContext(RoomContext)
export const nameOf=(r:Room,id:string)=>r.channels.find(c=>c.id===id)?.name||({forward:'Forwarded',public:'Event page'}[id]||id)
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
