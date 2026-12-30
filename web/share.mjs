import { chromium } from 'playwright-core'
import { writeFile } from 'node:fs/promises'

const browser = await chromium.launch()
try {
  const p = await browser.newPage({ viewport:{width:1200,height:630}, reducedMotion:'reduce' })
  await p.goto('http://localhost:8787/')
  await p.locator('.parade').waitFor()
  const icon = await p.evaluate(() => {
    const captain = document.querySelector('.parade .duck').cloneNode(true)
    captain.setAttribute('xmlns','http://www.w3.org/2000/svg')
    const home = document.querySelector('.home')
    const title = document.querySelector('h1')
    const intro = document.querySelector('.intro')
    const row = document.querySelector('.demo')
    home.replaceChildren(home.querySelector('.scenery'),title,intro,row)
    row.querySelectorAll('b').forEach(x=>x.remove())
    document.body.replaceChildren(home)
    return captain.outerHTML
  })
  await p.addStyleTag({content:`
    .home{height:630px;padding:0;display:block}
    .home h1{position:relative;padding-top:104px;font-size:106px;letter-spacing:-.025em}
    .home p{position:relative;font-size:30px;margin-top:17px}
    .sky{top:-32px}
    .sky circle{transform:translate(155px,-15px)}
    .sky>path{transform:translate(-93px,-16px) scale(1.15,1)}
    .shore{bottom:249px;height:120px}
    .lake{height:251px}
    .demo{position:relative;margin:88px auto 0;gap:120px}
    .demo>div{padding:0}
    .demo .duck{width:160px}
    .bank{width:300px}
    .lily{bottom:2%;left:12%}
    .right.lily{right:12%;bottom:11%}
  `})
  await p.evaluate(()=>document.fonts.ready)
  await p.screenshot({path:'public/og.png'})
  await writeFile('public/duck.svg',icon+'\n')
} finally {await browser.close()}
