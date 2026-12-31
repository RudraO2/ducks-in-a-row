import {useLayoutEffect,useRef,useState} from 'preact/hooks'
import type {ComponentChildren} from 'preact'
import type {Card} from '../../src/shared/room'
import {Icon,Mark} from './art'
import {path} from './room-api'
import {safeUrl} from './api'
import './room.css'

export function Brand(){return <a class="wordmark" href={path('')}><Mark/><span>Ducks in a Row</span></a>}
export function Out({url,children}:{url?:string;children:ComponentChildren}){
  const href=url&&safeUrl(url)
  return href?<a class="out" href={href} target="_blank" rel="noopener noreferrer">{children} <Icon name="external" size={15}/></a>:<>{children}</>
}
export function CopyText({text,share=false,label='Copy'}:{text:string;share?:boolean;label?:string}){
  const [message,set]=useState('')
  const native=share&&!!navigator.share
  return <><button type="button" class="sub" onClick={async()=>{
    try{
      if(native)await navigator.share({text})
      else{await navigator.clipboard.writeText(text);set('Copied');setTimeout(()=>set(''),1800)}
    }catch(e){if((e as Error).name!=='AbortError')set('Select and copy the text by hand.')}
  }}><Icon name="copy" size={17}/>{message|| (native?'Share answer':label)}</button></>
}
export function Source({basis,by}:{basis?:Card['basis'];by?:string}){
  return <div class="basis">{basis?.length?basis.map(b=><div key={b.label+b.quote}><Out url={b.url}>{b.label}</Out> · “{b.quote}”</div>):'From '+(by||'the organiser')}</div>
}
/** A text field as tall as its text, so that a message looks like the message. */
export function Grow({label,value,set,hidden=false,placeholder}:{label:string;value:string;set:(v:string)=>void;hidden?:boolean;placeholder?:string}){
  const box=useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(()=>{const el=box.current!;el.style.height='0';el.style.height=el.scrollHeight+3+'px'},[value])
  return <label class="grow"><span class={hidden?'srOnly':''}>{label}</span><textarea ref={box} rows={1} value={value} placeholder={placeholder} onInput={e=>set(e.currentTarget.value)}/></label>
}
export const date=(iso?:string,zone?:string)=>iso?new Date(iso).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:zone}):'Time to be set'
export function Roll({value}:{value:string|number}){return <span class="roll" key={value}>{value}</span>}
export const val=(data:FormData,name:string)=>String(data.get(name)||'').trim()
export function Form({submit,children,className='stack'}:{submit:(data:FormData,form:HTMLFormElement)=>void;children:ComponentChildren;className?:string}){
  return <form class={className} onSubmit={e=>{e.preventDefault();submit(new FormData(e.currentTarget),e.currentTarget)}}>{children}</form>
}
export function ErrorLine({text}:{text:string}){return text?<p role="alert" class="error">{text}</p>:null}

/** Only the words that differ are marked, so a long post can be checked at a glance. */
export function Diff({from,to}:{from:string;to:string}){
  const a=from.match(/\s+|[^\s]+/g)||[],b=to.match(/\s+|[^\s]+/g)||[]
  if(a.length*b.length>250_000)return <><del>{from}</del><p>{to}</p></>
  const same=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1))
  for(let i=a.length;i--;)for(let j=b.length;j--;)same[i]![j]=a[i]===b[j]?same[i+1]![j+1]!+1:Math.max(same[i+1]![j]!,same[i]![j+1]!)
  // Two different texts would only make confetti.
  if(same[0]![0]!<Math.max(a.length,b.length)*.45)return <><del>{from}</del><p>{to}</p></>
  const parts:{kind:'same'|'out'|'in';text:string}[]=[]
  const add=(kind:'same'|'out'|'in',text:string)=>{const last=parts.at(-1);if(last?.kind===kind)last.text+=text;else parts.push({kind,text})}
  let i=0,j=0
  while(i<a.length||j<b.length){
    if(i<a.length&&j<b.length&&a[i]===b[j]){
      // A lone space between two changed words belongs to the change.
      const lone=/^\s+$/.test(a[i]!)&&a[i+1]!==b[j+1]&&parts.length>0&&parts.at(-1)!.kind!=='same'
      if(lone){const text=a[i]!;const out=parts.filter(p=>p.kind==='out').at(-1);parts.at(-1)!.text+=text;if(out&&out!==parts.at(-1)&&parts.at(-2)===out)out.text+=text}
      else add('same',a[i]!)
      i++;j++
    }else if(j>=b.length||(i<a.length&&same[i+1]![j]!>=same[i]![j+1]!)){
      const gone=a[i++]!
      if(parts.at(-1)?.kind==='in'&&parts.at(-2)?.kind==='out')parts.at(-2)!.text+=gone
      else add('out',gone)
    }else add('in',b[j++]!)
  }
  return <p class="diff">{parts.map((p,n)=>p.kind==='same'?p.text:p.kind==='out'?<del key={n}>{p.text.trim()}</del>:<ins key={n}>{(parts[n-1]?.kind==='out'?' ':'')+p.text}</ins>)}</p>
}
