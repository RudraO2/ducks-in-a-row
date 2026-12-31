import {useEffect,useRef} from 'preact/hooks'
import {Bank,Duck,Lily} from './art'
import type {ChannelKind} from '../../src/shared/room'
import type {SourceKind} from './api'
const kinds:Record<ChannelKind,SourceKind>={discord:'site',telegram:'slides',whatsapp:'listing',page:'pasted',slack:'video',email:'docs'}
export type Bird={id:string;kind:ChannelKind;name:string;label:string;away?:boolean;failed?:boolean}

function Shore(){return <>
  <svg class="horizon" viewBox="0 0 800 200" preserveAspectRatio="none" aria-hidden="true">
    <path fill="#b3ddad" d="M0 52Q90 14 185 89T410 97Q565 17 690 83T800 29V200H0"/>
    <path fill="#76c89c" d="M0 92Q87 74 221 125T518 121Q638 77 800 103V200H0"/>
    <path fill="#43a67e" d="M0 100Q28 65 49 116Q75 99 97 137Q145 128 167 165Q410 180 599 154Q638 110 670 132Q699 76 741 109Q770 70 800 90V200H0"/>
    <path fill="#a6e6e4" d="M0 177Q290 148 800 171V200H0"/>
    <path stroke="#e6fcf3" stroke-width="5" stroke-linecap="round" d="M48 183h102m501-3h74m-345-6h49m-170 13h34"/>
  </svg>
  <svg class="weather" viewBox="0 0 800 210" aria-hidden="true">
    <circle cx="615" cy="82" r="55" fill="#ffda6b"/>
    <path fill="#fffef6" d="M37 92q4-19 36-22q16-57 71-24q19 8 21 27q38-9 51 20ZM492 91q8-16 33-16q11-32 40-24q23 4 26 25q30-4 38 15ZM285 53q8-12 25-11q22-33 40 0q21-2 25 11Z"/>
    <path d="M401 78q15-2 20 9q6-17 20-16m12-14q9-2 13 6q5-12 13-11" stroke="#336d71" fill="none" stroke-linecap="round" stroke-width="4"/>
    <g transform="translate(650 61) rotate(5)">
      <path fill="#2f926c" d="M-43 121q0-14 25-15 12-18 31-4 26-8 42 3 20 0 27 16Z"/>
      <path fill="#fbfff2" d="M8 23h30l9 93H0Z"/><path fill="#ef6447" d="M6 48h35l2 24H4ZM1 94h44l2 21H0ZM-3 11 22-6l26 17Z"/>
      <path fill="#173e43" d="M4 11h38v19H4ZM0 28h46v5H0ZM19 77h8v10h-8Z"/><path fill="#ffcf4c" d="M11 15h8v10h-8Zm15 0h9v10h-9Z"/>
    </g>
  </svg>
  <div class="glints"/><Bank/><Bank right/><Lily/><Lily right/>
</>}
function Swimmer({bird}:{bird:Bird}){
  const node=useRef<HTMLDivElement>(null)
  const waiting=!!bird.away
  const previous=useRef(waiting)
  useEffect(()=>{
    if(previous.current===waiting)return
    previous.current=waiting
    const el=node.current!
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){
      el.animate([{opacity:.4},{opacity:1}],{duration:200});return
    }
    if(!waiting)el.querySelector('.wake')!.animate([{transform:'scale(.55)',opacity:1},{transform:'scale(1.45)',opacity:0}],{duration:650,easing:'cubic-bezier(0.23,1,0.32,1)'})
  },[waiting])
  return <div ref={node} class={'swimmer'+(waiting?' away':'')+(bird.failed?' lost':'')}>
    <div class="bird"><div class="wake"/><Duck kind={kinds[bird.kind]}/></div>
    <div class="tag"><strong>{bird.name}</strong><span key={bird.label}>{bird.label}</span></div>
  </div>
}
export function Water({birds,large=false}:{birds:Bird[];large?:boolean}){
  return <div class={'water'+(large?' large':'')}><Shore/>
    <div class="flock">{birds.map(b=><Swimmer key={b.id} bird={b}/>)}</div>
  </div>
}
