import {createContext} from 'preact'
import {useContext} from 'preact/hooks'
import type {Room,Action} from '../../src/shared/room'
import type {Done} from './room-api'
export const screens=['Pond','Facts','Inbox','Announce','Plan','People','Channels','Chat','More','Change'] as const
export type Screen=typeof screens[number]
export type Work={
  r:Room;busy:boolean;run:(a:Action)=>Promise<Done|undefined>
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
