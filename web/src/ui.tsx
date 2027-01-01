import {useLayoutEffect,useRef,useState} from 'preact/hooks'
import {Fragment} from 'preact'
import type {ComponentChildren} from 'preact'
import {compareWords} from '../../src/shared/diff'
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

/** Only the words that differ are marked. Two texts with little in common stand one below the other. */
export function Diff({from,to}:{from:string;to:string}){
  const parts=compareWords(from,to)
  if(!parts)return <><del>{from}</del><p>{to}</p></>
  return <p class="diff">{parts.map((p,n)=>{
    if('same' in p)return p.same
    const out=p.out.trim(),fresh=p.in.trim()
    return <Fragment key={n}>{out&&<del>{out}</del>}{out&&fresh&&' '}{fresh&&<ins>{fresh}</ins>}{/\s*$/.exec(p.in||p.out)![0]}</Fragment>
  })}</p>
}
