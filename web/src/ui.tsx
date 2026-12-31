import {useState} from 'preact/hooks'
import type {ComponentChildren} from 'preact'
import type {Card} from '../../src/shared/room'
import {Duck,Icon} from './art'
import {path} from './room-api'
import {safeUrl} from './api'
import './room.css'

export function Brand(){return <a class="wordmark" href={path('')}><Duck/>Ducks in a Row</a>}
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
export const date=(iso?:string,zone?:string)=>iso?new Date(iso).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:zone}):'Time to be set'
export function Roll({value}:{value:string|number}){return <span class="roll" key={value}>{value}</span>}
export const val=(data:FormData,name:string)=>String(data.get(name)||'').trim()
export function Form({submit,children,className='stack'}:{submit:(data:FormData,form:HTMLFormElement)=>void;children:ComponentChildren;className?:string}){
  return <form class={className} onSubmit={e=>{e.preventDefault();submit(new FormData(e.currentTarget),e.currentTarget)}}>{children}</form>
}
export function ErrorLine({text}:{text:string}){return text?<p role="alert" class="error">{text}</p>:null}
