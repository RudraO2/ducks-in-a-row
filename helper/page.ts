/** The window of the helper, on http://localhost only. Everything typed by people is put in as text, never as HTML. */
export const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>WhatsApp helper · Ducks in a Row</title>
<style>
:root{--ink:#123f40;--paper:#fffdf5;--mint:#dcf4e9;--green:#116b56;--rule:#c6d8cd;--yellow:#ffcf47;--rust:#9c381e;background:var(--paper);color:var(--ink);font:17px/1.5 "DM Sans",system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0 auto;max-width:720px;padding:40px 22px 60px}
h1{font:600 2.2rem/1.1 Fredoka,system-ui,sans-serif;margin:0 0 6px;letter-spacing:-.02em}h2{font:600 1.35rem/1.2 Fredoka,system-ui,sans-serif;margin:0 0 6px}
p{margin:0 0 12px}section{border-top:1.5px solid var(--rule);padding:24px 0}
button,select,input{font:inherit;color:inherit;min-height:46px;border-radius:12px;border:1.5px solid var(--ink);background:#fffefa;padding:9px 15px;max-width:100%}
button{font-weight:700;cursor:pointer;background:var(--yellow);box-shadow:0 3px var(--ink);transition:transform .15s}button:active{transform:translateY(2px)}
button.plain{background:none;box-shadow:none;border-color:transparent;color:var(--rust);padding-inline:6px}
:focus-visible{outline:3px solid #a23b10;outline-offset:3px}
label{display:block;font-weight:700;margin-bottom:14px}label>*{display:block;width:100%;margin-top:5px;font-weight:400}
.qr{display:flex;gap:26px;align-items:center;flex-wrap:wrap}.qr img{width:270px;height:270px;border:1.5px solid var(--ink);border-radius:16px;background:#fff;image-rendering:pixelated}
ol{margin:0;padding-left:22px;flex:1;min-width:230px}li{margin-bottom:8px}
.pill{display:inline-block;background:var(--mint);color:var(--green);border-radius:99px;padding:3px 13px;font-weight:700}.pill.bad{background:#fde6dc;color:var(--rust)}
.row{display:flex;justify-content:space-between;gap:14px;align-items:center;flex-wrap:wrap}
ul{list-style:none;margin:0;padding:0}ul li{border-bottom:1px solid var(--rule);padding:7px 0;margin:0;overflow-wrap:anywhere}time{color:#4e6e6a;margin-right:10px;font-variant-numeric:tabular-nums}
.wrong{color:var(--rust);font-weight:700}
</style>
<main><div class="row"><h1>WhatsApp helper</h1><span id="state" class="pill" role="status"></span></div>
<p>This window connects your group to your desk. It has to stay open. Your WhatsApp login stays on this computer.</p>
<section id="link" hidden><h2>Link your WhatsApp</h2><div class="qr"><img id="qr" alt="QR code to scan with WhatsApp"><ol><li>Open WhatsApp on your phone.</li><li>Go to Settings, then Linked devices.</li><li>Tap Link a device and scan this.</li></ol></div></section>
<div id="links"></div>
<section><h2>Add a group</h2><form id="add"><label>Code from your desk<input name="code" required autocomplete="off" placeholder="Desk, Channels, Connect a place, WhatsApp"></label><button>Add</button><p class="wrong" role="alert"></p></form></section>
<section><h2>What happened</h2><ul id="lines"></ul></section></main>
<script>
const $=id=>document.getElementById(id),el=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e}
const post=async(url,body)=>{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw new Error((await r.json()).error)}
$('add').onsubmit=async e=>{e.preventDefault();const w=e.target.querySelector('.wrong');w.textContent='';try{await post('/add',{code:e.target.code.value});e.target.reset();draw()}catch(x){w.textContent=x.message}}
let shown=''
async function draw(){
  let s;try{s=await(await fetch('/state')).json()}catch{$('state').textContent='The program was closed';$('state').className='pill bad';return}
  $('state').textContent={on:'Connected',qr:'Waiting for your phone',starting:'Connecting',off:'Stopped'}[s.state];$('state').className='pill'+(s.state==='off'?' bad':'')
  $('link').hidden=s.state!=='qr'||!s.qr;if(s.qr)$('qr').src=s.qr
  const key=JSON.stringify([s.links,s.state,s.groups.map(g=>[g.id,g.name])])
  if(key!==shown&&!$('links').contains(document.activeElement)){shown=key;$('links').replaceChildren(...s.links.map(l=>{
    const box=el('section'),wrong=el('p',{className:'wrong'});wrong.setAttribute('role','alert')
    const stop=el('button',{className:'plain',textContent:'Stop reading',onclick:async()=>{await post('/stop',{link:l.code});draw()}})
    if(l.trouble){box.append(el('h2',{textContent:l.name||'A group'}),el('p',{className:'wrong',textContent:l.trouble}),stop);return box}
    if(l.chosen){box.append(el('div',{className:'row'},el('h2',{textContent:l.name}),el('span',{className:'pill',textContent:s.state==='on'?'Connected to your desk':'Waiting'})),el('p',{textContent:'Only this group is read. Answers wait for your yes on the desk.'}),stop);return box}
    if(s.state!=='on'){box.append(el('h2',{textContent:'Your code is saved'}),el('p',{textContent:'Link WhatsApp first. Then choose the group here.'}));return box}
    const group=el('select',{},...s.groups.map(g=>el('option',{value:g.id,textContent:g.name+' ('+g.size+')'})))
    const back=el('select',{},...[['0','Only new messages'],['1','The last day as well'],['2','The last two days as well'],['7','The last week as well']].map(([value,textContent])=>el('option',{value,textContent})))
    box.append(el('h2',{textContent:'Choose the group'}),el('label',{},'Group',group),el('label',{},'What to read',back),el('button',{textContent:'Read this group',onclick:async()=>{try{await post('/choose',{link:l.code,group:group.value,back:+back.value});shown='';group.blur();back.blur();document.activeElement.blur();draw()}catch(x){wrong.textContent=x.message}}}),wrong)
    return box}))}
  $('lines').replaceChildren(...(s.lines.length?s.lines.map(l=>el('li',{},el('time',{textContent:new Date(l.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}),l.text)):[el('li',{textContent:'Nothing yet.'})]))
}
draw();setInterval(draw,1500)
</script></html>`;
