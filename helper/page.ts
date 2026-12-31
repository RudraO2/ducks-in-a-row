/** The window of the helper, on http://localhost only. Everything typed by people is put in as text, never as HTML. */
export const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>WhatsApp helper · Ducks in a Row</title>
<style>
:root{--ink:#123f40;--paper:#fffdf6;--mint:#e4f5ec;--green:#0f6b52;--rule:#e3e8df;--yellow:#ffcf45;--rust:#a63a20;background:var(--paper);color:var(--ink);font:17px/1.5 "DM Sans",system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0 auto;max-width:720px;padding:40px 22px 60px}
h1{font:600 2.2rem/1.1 Fredoka,system-ui,sans-serif;margin:0 0 6px;letter-spacing:-.02em}h2{font:600 1.35rem/1.2 Fredoka,system-ui,sans-serif;margin:0 0 6px}
p{margin:0 0 12px}section{padding:22px 0}#groups,#lines,#link{background:#fff;border-radius:18px;box-shadow:0 1px 2px #123f400d,0 6px 20px -8px #123f401f;padding:4px 18px}#link{padding:20px}
button,select,input{font:inherit;color:inherit;min-height:46px;border-radius:12px;border:1.5px solid #cfd9d0;background:#fff;padding:9px 15px;max-width:100%}
button{font-weight:640;cursor:pointer;background:var(--ink);border-color:var(--ink);color:#fff;transition:transform .15s}button:active{transform:scale(.97)}
button.plain{background:none;box-shadow:none;border-color:transparent;color:var(--rust);padding-inline:6px}
:focus-visible{outline:3px solid #a23b10;outline-offset:3px}
label{display:block;font-weight:700;margin-bottom:14px}label>*{display:block;width:100%;margin-top:5px;font-weight:400}
.qr{display:flex;gap:26px;align-items:center;flex-wrap:wrap}.qr img{width:270px;height:270px;border-radius:12px;background:#fff;image-rendering:pixelated}
ol{margin:0;padding-left:22px;flex:1;min-width:230px}li{margin-bottom:8px}
.pill{display:inline-block;background:var(--mint);color:var(--green);border-radius:99px;padding:3px 13px;font-weight:700}.pill.bad{background:#fde6dc;color:var(--rust)}
.row{display:flex;justify-content:space-between;gap:14px;align-items:center;flex-wrap:wrap}
ul{list-style:none;margin:0;padding:0}ul li{border-top:1px solid var(--rule);padding:9px 0;margin:0;overflow-wrap:anywhere}time{color:#4e6e6a;margin-right:10px;font-variant-numeric:tabular-nums}
.wrong{color:var(--rust);font-weight:700}.wrong:empty{display:none}
[hidden]{display:none!important}
.group:first-child,#lines li:first-child{border-top:0}.switch{position:relative;flex:none;width:50px;min-height:30px;height:30px;padding:0;border:0;border-radius:99px;background:#c3cfc6;box-shadow:none;transition:background .18s}
.switch::after{content:"";position:absolute;top:4px;left:4px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .18s cubic-bezier(.2,.9,.3,1.3)}
.switch[aria-checked=true]{background:#3fb28a}.switch[aria-checked=true]::after{transform:translateX(20px)}.switch:active{transform:none}.switch:disabled{opacity:.5}
.main{border-radius:18px;padding:16px 18px;background:var(--mint);margin-top:18px}.main.paused{background:#fff3cf}.main p{margin:0}
.main b,.group b{display:block;overflow-wrap:anywhere}.grow{flex:1;min-width:0}
.mark{width:46px;height:46px;border-radius:12px;margin-right:4px}.tools{display:flex;gap:10px;margin:22px 0 4px}.tools input{flex:1;min-width:0}
.group{display:flex;align-items:center;gap:14px;padding:13px 2px}.group small{color:#4e6e6a}
.modes{display:flex;flex:none;background:#edf1e8;border-radius:11px;padding:3px}.modes button{color:var(--ink);min-height:32px;border:0;box-shadow:none;background:none;padding:2px 11px;border-radius:8px;font-size:15px;font-weight:500}.modes button[aria-pressed=true]{background:#fff;box-shadow:0 1px 3px #123f4021}
.ask{border-radius:18px;padding:20px;background:#fff3cf;margin-top:18px}
@media(max-width:520px){.group{flex-wrap:wrap}.group .grow{flex-basis:calc(100% - 75px)}.modes{order:3}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
<main><div class="row"><svg class="mark" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">  <rect width="64" height="64" rx="14" fill="#123F40"/>  <path fill="#FFFDF6" transform="translate(14 49.5) rotate(27) scale(.68)" d="M -3.5 7.5 C -4.3 4.5 -5.7 1 -9 -1.3 C -13.6 -4.5 -9 -10.1 -5.7 -6.6 C -4.1 -4.9 -4.4 -2.4 -2.9 -2.6 C -1.5 -2.8 -2.1 -5.5 -2.7 -7.9 C -4 -13.9 4.1 -14 2.9 -8 C 2.4 -5.7 1.6 -3.2 3 -2.9 C 4.7 -2.5 4.7 -5.6 6.3 -7.5 C 9.6 -11.2 14 -5.7 10 -2.6 C 6 0.5 5.1 3.1 4.1 7.2 C 3.2 11.1 -2.5 11.4 -3.5 7.5 Z"/>  <path fill="#FFFDF6" transform="translate(27.5 33.2) rotate(52) scale(.80)" d="M -3.5 7.5 C -4.3 4.5 -5.7 1 -9 -1.3 C -13.6 -4.5 -9 -10.1 -5.7 -6.6 C -4.1 -4.9 -4.4 -2.4 -2.9 -2.6 C -1.5 -2.8 -2.1 -5.5 -2.7 -7.9 C -4 -13.9 4.1 -14 2.9 -8 C 2.4 -5.7 1.6 -3.2 3 -2.9 C 4.7 -2.5 4.7 -5.6 6.3 -7.5 C 9.6 -11.2 14 -5.7 10 -2.6 C 6 0.5 5.1 3.1 4.1 7.2 C 3.2 11.1 -2.5 11.4 -3.5 7.5 Z"/>  <path fill="#FFCF45" transform="translate(45.5 17.2) rotate(31) scale(1.0)" d="M -3.5 7.5 C -4.3 4.5 -5.7 1 -9 -1.3 C -13.6 -4.5 -9 -10.1 -5.7 -6.6 C -4.1 -4.9 -4.4 -2.4 -2.9 -2.6 C -1.5 -2.8 -2.1 -5.5 -2.7 -7.9 C -4 -13.9 4.1 -14 2.9 -8 C 2.4 -5.7 1.6 -3.2 3 -2.9 C 4.7 -2.5 4.7 -5.6 6.3 -7.5 C 9.6 -11.2 14 -5.7 10 -2.6 C 6 0.5 5.1 3.1 4.1 7.2 C 3.2 11.1 -2.5 11.4 -3.5 7.5 Z"/></svg><h1 class="grow">WhatsApp groups</h1><span id="state" class="pill" role="status"></span></div>
<p id="desk"></p>
<div id="ask" class="ask" hidden><h2 id="askTitle"></h2><p id="askText"></p><button id="yes">Yes, use this desk</button> <button id="no" class="plain">No</button></div>
<p id="wrong" class="wrong" role="alert"></p>
<section id="link" hidden><h2>Link your WhatsApp</h2><div class="qr"><img id="qr" alt="QR code to scan with WhatsApp"><ol><li>Open WhatsApp on your phone.</li><li>Go to Settings, then Linked devices.</li><li>Tap Link a device and scan this.</li><li>Your groups appear here, all switched off.</li></ol></div></section>
<div id="on" hidden>
<div id="main" class="main row"><div class="grow"><b id="mainTitle"></b><p id="mainText"></p></div><button id="paused" class="switch" role="switch" aria-label="Write in the groups that are on"></button></div>
<div class="tools"><input id="find" type="search" placeholder="Find a group" aria-label="Find a group"><button id="refresh">Refresh</button></div>
<div class="row"><p id="count"></p><label style="margin:0;font-weight:400">When I switch one on, read <select id="back" style="display:inline-block;width:auto;margin:0"><option value="0">only new messages</option><option value="1">the last day too</option><option value="2">the last two days too</option><option value="7">the last week too</option></select></label></div>
<ul id="groups"></ul>
</div>
<section style="margin-top:26px"><h2>What happened</h2><ul id="lines"></ul></section>
<section class="row"><p class="grow">Your login stays on this computer. Groups that are off are not read by the desk, and private chats never are. This window can be closed, the program has to stay open.</p>
<button id="leave" class="plain" hidden>Disconnect the desk</button><button id="unlink" class="plain" hidden>Unlink WhatsApp</button></section></main>
<script>
const $=id=>document.getElementById(id),el=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e}
const post=async(url,body={})=>{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw new Error(b.error);return b}
// One thing at a time for each button. What went wrong stays on the page until the next try.
const act=async(button,url,body)=>{$('wrong').textContent='';button.disabled=true;try{await post(url,body);await draw(true)}catch(x){$('wrong').textContent=x.message}finally{button.disabled=false}}
let s,shown='',from
async function draw(force){
  try{s=await(await fetch('/state')).json()}catch{$('state').textContent='The program was closed';$('state').className='pill bad';return}
  $('state').textContent={on:'Connected',qr:'Waiting for your phone',starting:'Connecting',off:'Stopped'}[s.state];$('state').className='pill'+(s.state==='off'?' bad':'')
  $('desk').textContent=s.desk?'Works for '+s.desk.title+' at '+new URL(s.desk.site).host+'.':'Not connected to a desk yet. At your desk, open Channels, choose WhatsApp and press “Open my WhatsApp groups”.'
  $('link').hidden=s.state!=='qr'||!s.qr;if(s.qr)$('qr').src=s.qr
  $('on').hidden=s.state!=='on';$('leave').hidden=!s.desk;$('unlink').hidden=s.state!=='on'
  $('paused').setAttribute('aria-checked',String(!s.paused));$('main').className='main row'+(s.paused?' paused':'')
  $('mainTitle').textContent=s.paused?'Paused':'Ready to write'
  $('mainText').textContent=s.paused?'Groups that are on are read. Nothing is written in any of them.':'Only in groups that are on. With Approve, every answer waits for your yes.'
  const on=s.groups.filter(g=>g.on);$('count').textContent=on.length+' of '+s.groups.length+' groups on'
  rows(force)
  $('lines').replaceChildren(...(s.lines.length?s.lines.map(l=>el('li',{},el('time',{textContent:new Date(l.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}),l.text)):[el('li',{textContent:'Nothing yet.'})]))
}
function rows(force){
  const find=$('find').value.trim().toLowerCase(),key=JSON.stringify([s.groups,find,!!s.desk])
  if(key===shown&&!force)return
  shown=key
  const held=document.activeElement?.dataset?.key
  const list=s.groups.filter(g=>g.name.toLowerCase().includes(find)).sort((a,b)=>Number(b.on)-Number(a.on))
  $('groups').replaceChildren(...(list.length?list.map(g=>{
    const sw=el('button',{className:'switch',disabled:!s.desk});sw.setAttribute('role','switch');sw.setAttribute('aria-checked',String(g.on));sw.setAttribute('aria-label',g.name);sw.dataset.key=g.id
    sw.onclick=()=>act(sw,'/group',{group:g.id,on:!g.on,back:$('back').value})
    const mode=(auto,text,title)=>{const b=el('button',{textContent:text,title});b.setAttribute('aria-pressed',String(g.auto===auto));b.dataset.key=g.id+text;b.onclick=()=>g.auto!==auto&&act(b,'/group',{group:g.id,auto});return b}
    const modes=el('div',{className:'modes'},mode(true,'Auto','Answers that your facts prove go out by themselves'),mode(false,'Approve','Every answer waits for your yes'));modes.setAttribute('role','group');modes.setAttribute('aria-label','Answers in '+g.name)
    return el('li',{className:'group'},el('div',{className:'grow'},el('b',{textContent:g.name}),el('small',{textContent:g.size+(g.size===1?' member':' members')})),...(g.on?[modes]:[]),sw)
  }):[el('li',{textContent:s.groups.length?'No group with that name.':'Loading your groups.'})]))
  if(held)document.querySelector('[data-key="'+CSS.escape(held)+'"]')?.focus()
}
$('find').oninput=()=>rows()
$('refresh').onclick=e=>act(e.target,'/refresh')
$('paused').onclick=e=>act(e.target,'/pause',{paused:!s.paused})
$('leave').onclick=e=>confirm('Switch all groups off and disconnect this desk?')&&act(e.target,'/leave')
$('unlink').onclick=e=>confirm('Unlink WhatsApp from this computer? You would have to scan a new code.')&&act(e.target,'/unlink')
$('yes').onclick=async e=>{await act(e.target,'/desk',from);$('ask').hidden=true}
$('no').onclick=()=>{$('ask').hidden=true}
async function arrive(){
  const h=new URLSearchParams(location.hash.slice(1));if(!h.get('key'))return
  from={desk:h.get('desk'),key:h.get('key')};history.replaceState(null,'','/')
  try{const d=await post('/look',from);if(d.same)return
    $('askTitle').textContent='Use WhatsApp for '+d.title+'?';$('askText').textContent='This desk is at '+new URL(d.site).host+'. Say yes only if you just came from there. All groups start switched off.';$('ask').hidden=false;$('yes').focus()
  }catch(x){$('wrong').textContent=x.message}
}
addEventListener('hashchange',arrive);arrive();draw().then(()=>s?.state==='on'&&post('/refresh').then(()=>draw(true)).catch(()=>{}));setInterval(draw,1500)
</script></html>`;
