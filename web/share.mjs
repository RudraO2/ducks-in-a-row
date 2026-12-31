// Draws og.png from the front page, and the boats for the preview cards from the same art as the app.
// Start the server first, then: node share.mjs [http://localhost:8787/]
import { chromium } from 'playwright-core'
import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'

const kinds = ['site','listing','slides','docs','repo','video','social','pdf','pasted','other','visitor','discord','telegram','whatsapp','slack','email','page']
const art = await build({
  stdin:{contents:`import {render,h} from 'preact';import {Boat} from './src/art';
    window.boats=Object.fromEntries(${JSON.stringify(kinds)}.map(k=>{const d=document.createElement('div');render(h(Boat,{kind:k==='other'||k==='visitor'?'site':k,visitor:k==='visitor'}),d);const s=d.firstChild;s.setAttribute('xmlns','http://www.w3.org/2000/svg');s.setAttribute('width','300');s.setAttribute('height','232');return [k,s.outerHTML]}))`,resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,write:false,format:'iife',jsx:'automatic',jsxImportSource:'preact'
})
const browser = await chromium.launch()
try {
  const p = await browser.newPage({ viewport:{width:1200,height:630}, reducedMotion:'reduce' })
  await p.goto(process.argv[2] || 'http://localhost:8787/')
  await p.locator('.stage .keeper').waitFor()
  await p.addStyleTag({content:`
    .mast,.doors,.scenes,.closing,.order.demo{display:none!important}
    .pitch{width:1080px;height:630px;padding:0!important;grid-template-columns:1fr 1.08fr!important;gap:50px!important}
    .invitation h1{font-size:66px!important}.invitation>p{font-size:25px!important;line-height:1.4}
    .stage .bridge{width:300px!important;margin-bottom:-30px!important}
  `})
  await p.evaluate(()=>{
    document.querySelector('.invitation').prepend(document.querySelector('.wordmark'))
    document.querySelector('.invitation>p').textContent='For people who run a hackathon or a meetup in four chats at once.'
    document.querySelectorAll('.sail').forEach(s=>s.classList.remove('away'))
    document.querySelectorAll('.sail small').forEach(s=>s.textContent='9 pm')
    return document.fonts.ready
  })
  await p.screenshot({path:'public/og.png'})
  await p.evaluate(art.outputFiles[0].text)
  await writeFile('../card/boats.json',JSON.stringify(await p.evaluate(()=>window.boats)))
} finally {await browser.close()}
