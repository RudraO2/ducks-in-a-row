import {useLayoutEffect,useRef} from 'preact/hooks'
import {Boat} from './art'
import type {ChannelKind} from '../../src/shared/room'

export type Place={id:string;kind:ChannelKind;name:string;label:string;away?:boolean;failed?:boolean}

function Sail({p,arrive,open}:{p:Place;arrive:()=>number;open?:(id:string)=>void}){
  const node=useRef<HTMLDivElement>(null)
  const away=!!p.away,before=useRef(away)
  useLayoutEffect(()=>{
    if(before.current===away)return
    before.current=away
    const boat=node.current!.querySelector<HTMLElement>('.float')!
    if(away||matchMedia('(prefers-reduced-motion: reduce)').matches){boat.style.transitionDelay='';return}
    // Boats that come back at the same moment enter the row one after the other.
    const delay=arrive()
    boat.style.transitionDelay=delay+'ms'
    const wake=node.current!.querySelector('.wake')!.animate([
      {transform:'scale(.4)',opacity:0},{transform:'scale(.8)',opacity:1,offset:.3},{transform:'scale(1.5)',opacity:0}
    ],{duration:750,delay:delay+200,easing:'cubic-bezier(.23,1,.32,1)'})
    return ()=>wake.cancel()
  },[away])
  const body=<><span class="float"><span class="wake"/><Boat kind={p.kind}/></span>
    <strong class={/\s/.test(p.name)?'':'one'}>{p.name}</strong>{p.label&&<small key={p.label}>{p.label}</small>}</>
  return <div ref={node} class={'sail'+(away?' away':'')+(p.failed?' lost':'')}>
    {open?<button onClick={()=>open(p.id)} title={'Open '+p.name}>{body}</button>:<div>{body}</div>}
  </div>
}
/** One boat for each place where people read about the event. The ones that say something else lie outside the row. */
export function Row({boats,open,large=false}:{boats:Place[];open?:(id:string)=>void;large?:boolean}){
  const next=useRef(0)
  const arrive=()=>{
    const now=performance.now(),delay=Math.max(0,Math.min(600,next.current-now))
    next.current=now+delay+130
    return delay
  }
  const out=boats.filter(b=>b.away).length
  return <div class={'row'+(large?' large':'')+(boats.length>6?' many':'')} role="group" aria-label={boats.length-out+' of '+boats.length+' places in row'}>
    <div class="waves" aria-hidden="true"/>
    {boats.map(p=><Sail key={p.id} p={p} arrive={arrive} open={open}/>)}
  </div>
}
