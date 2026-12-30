import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir = 'shots/' + (process.argv[2] || 'final')
await mkdir(dir, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4197 } })
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true })
const errors = []
try {
  for (const width of [1440, 390, 360]) {
    const height = width === 1440 ? 900 : 844
    const context = await browser.newContext({ viewport: { width, height }, timezoneId: 'Asia/Kolkata', reducedMotion: width === 360 ? 'reduce' : 'no-preference' })
    const page = await context.newPage()
    await context.grantPermissions(['clipboard-read','clipboard-write'])
    page.setDefaultTimeout(6000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    const names = []
    const file = name => dir + '/' + width + '-' + name + '.png'
    async function shot(name) {
      await page.evaluate(() => document.fonts.ready)
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (extra > 0) errors.push(width + ' ' + name + ' overflow ' + extra)
      if (width !== 360) {
        names.push(name)
        await page.screenshot({ path: file(name) })
        if (['report','organiser','log','rechecked','watch','single','agreed'].includes(name)) await page.screenshot({ path: file(name + '-full'), fullPage: true })
      }
    }
    async function open(id) {
      await page.goto(url + 'r/' + id + '?mock=1')
      await page.locator('nav').waitFor()
    }
    const button = name => page.getByRole('button', {name, exact: true})
    await page.goto(url)
    await page.locator('.search').waitFor()
    await shot('home')
    await button('Paste an announcement').click()
    await page.getByPlaceholder('e.g. Discord announcement').fill('Discord')
    await page.locator('textarea').fill('Build for 24 hours starting at 6 pm.')
    await shot('announcement')
    await button('Add another announcement').click()
    assert.equal(await page.locator('textarea').count(), 2)
    await page.goto(url + '?mock=1')
    await page.clock.install()
    await page.getByLabel('Link to check').fill('https://quackathon.example.org')
    await button('Check link').click()
    await page.locator('.swimming button').first().waitFor()
    await page.clock.runFor(5500)
    await page.waitForTimeout(1100)
    await shot('working')
    await page.locator('.swimming button').first().click()
    await page.locator('dialog mark').first().waitFor()
    await page.keyboard.press('Escape')
    await page.clock.runFor(16000)
    await page.locator('nav').waitFor()
    await shot('report')
    const navTop = () => page.locator('nav').evaluate(el => el.getBoundingClientRect().top)
    const beforeCopy = await navTop()
    await button('Copy report link').click()
    await page.getByText('Copied', {exact:true}).waitFor()
    assert.equal(await navTop(),beforeCopy)
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),page.url())
    await page.clock.runFor(3500)
    await page.locator('.ask summary').first().click()
    await page.locator('.ask[open]').scrollIntoViewIfNeeded()
    await shot('ask')
    await button('Copy message').click()
    await page.locator('.ask[open]').getByText('Copied').waitFor()
    assert.match(await page.evaluate(() => navigator.clipboard.readText()),/48 hours/)
    await page.locator('.ask summary').first().click()
    await page.evaluate(() => window.scrollTo(0,0))
    await page.locator('.lane .queue button').nth(2).click()
    await page.locator('dialog mark').waitFor()
    await shot('evidence')
    await page.keyboard.press('Escape')
    await button('I run this page').click()
    await page.getByLabel('24 hours').check()
    await page.getByLabel('2 Jan, 6 pm IST').check()
    await button('Copy replacement').first().waitFor()
    await page.evaluate(() => window.scrollTo(0,0))
    await shot('organiser')
    await button('Copy replacement').first().click()
    await page.locator('.change').first().getByText('Copied').waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),'2 Jan, 6 pm IST')
    await button('Check all again').click()
    await page.locator('.swimming').waitFor()
    await page.clock.runFor(5300)
    await page.locator('.arrival').first().waitFor()
    await page.waitForTimeout(width === 360 ? 10 : 1250)
    await shot('reunion')
    await page.locator('.reunion').last().scrollIntoViewIfNeeded()
    await page.waitForTimeout(width === 360 ? 10 : 3900)
    await page.evaluate(() => window.scrollTo(0,0))
    await shot('rechecked')
    await button('Keep watch').click()
    await page.getByLabel('Daily').click()
    await page.getByText('Sample preference saved', {exact:false}).waitFor()
    assert.equal(await page.getByLabel('Daily').isChecked(),true)
    await shot('watch')
    await button('Check log').click()
    await shot('log')
    await open('agreed')
    await shot('agreed')
    await open('single')
    await shot('single')
    await context.setOffline(true)
    await page.locator('.offline').waitFor()
    await shot('offline')
    await context.setOffline(false)
    await page.goto(url + 'r/missing?mock=1')
    await page.getByRole('alert').waitFor()
    await shot('error')
    await open('quackathon')
    await button('I run this page').click()
    await page.locator('summary').click()
    await button('Kickoff slides').click()
    await page.locator('.swimming').waitFor()
    await page.clock.runFor(4300)
    await page.waitForURL('**/fixed-slides?mock=1')
    assert.equal(await page.locator('.arrival').count(), 1)
    await page.goBack()
    await page.locator('nav').waitFor()
    assert.equal(await page.locator('.pond').count(), 2)
    await checkContract(page, shot)
    console.log(width, names.length || 'Reduced motion', 'states, stream, evidence, watch, rechecks, history, API requests, unused sources, bounds and unsafe links checked')
    if (names.length) {
      const sheet = await context.newPage()
      const w = width === 390 ? 292 : 620
      const cols = width === 390 ? 4 : 2
      const rows = 2
      await sheet.setViewportSize({width: w * cols, height: Math.ceil(w * height / width) * rows})
      for (let i = 0; i < names.length; i += cols*rows) {
        const images = await Promise.all(names.slice(i,i+cols*rows).map(async name => '<img width="' + w + '" src="data:image/png;base64,' + (await readFile(file(name))).toString('base64') + '">'))
        await sheet.setContent('<body style="margin:0;font-size:0;background:#ddd">' + images.join(''))
        await sheet.screenshot({path:file('review-' + i)})
      }
    }
    await context.close()
  }
  console.log('Console, page and horizontal overflow errors:', errors)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}

// Keep this pass independent of a running engine. Exercise the production fetch paths.
async function checkContract(page, shot) {
  const at = '2026-12-30T08:30:00Z'
  const value = { kind: 'number', min: 1, max: 4, unit: 'members', bound: 'limit' }
  const display = 'Up to 4 members'
  const sources = [
    { id: 'one', kind: 'repo', title: 'Event repository', url: 'javascript:alert(1)', owner: 'organiser', status: 'read', readAt: at },
    { id: 'two', kind: 'pasted', title: 'Student announcement', url: '', owner: 'unknown', status: 'cached', reason: 'Only an older copy was available.' },
    { id: 'old', kind: 'site', title: 'Archived rules', url: 'https://example.org/archive', owner: 'organiser', status: 'unused', reason: 'These rules apply to the 2025 edition.' }
  ]
  const claims = sources.map((s,i) => ({ id: 'c' + i, sourceId: s.id, before: 'Team size: ', quote: i === 1 ? '3 members' : display,
    after: ' per team. <em>Register early.</em>', value, display, scope: [] }))
  const question = { id: 'size', label: 'How big can a team be?', state: 'unclear', confidence: 'unsettled',
    reasons: ['The announcement may apply only to students.'],
    rows: [{ value, display, claimIds: ['c0', 'c2'] }, { value: { ...value, min: 3, max: 3 }, display: '3 members', claimIds: ['c1'] }] }
  const report = { version: 1, id: 'test-case', status: 'done', checkedAt: at, createdAt: at, sources, claims,
    input: {url: 'https://example.org/'}, headline: 'One answer is unclear.', subject: { title: 'Build weekend', about: '' },
    questions: [question], calls: [], changes: [], stats: {ms: 100,modelCalls: 0,inputTokens: 0,outputTokens: 0,usd: 0} }
  const calls = []
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const body = request.postDataJSON()
    calls.push([path, body])
    if (path === '/api/check' || path === '/api/recheck') {
      const events = [{ type: 'start', report: { ...report, sources: [], claims: [], questions: [], status: 'running' } },
        ...sources.map(source => ({type:'source', source})), {type:'question', question}, {type:'done', report}]
      return route.fulfill({contentType:'application/x-ndjson',body:events.map(e => JSON.stringify(e)).join('\r\n')})
    }
    if (path === '/api/watch') return route.fulfill({json:{ ...report, watch:{every:body.every} }})
    if (path === '/api/fix') return route.fulfill({json:{fixes:[{ sourceId:'two',questionId:'size',claimId:'c1',from:'3 members',to:display }]}})
    if (path === '/api/report') return route.fulfill({json:{ ...report, questions: [], sources: [], claims: [], headline:'No answers found.' }})
    return route.abort()
  })
  await page.goto(url)
  await page.getByLabel('Link to check').fill('javascript:alert(1)')
  await page.locator('.search button').click()
  await page.getByRole('alert').waitFor()
  assert.equal(calls.length,0)
  await page.getByLabel('Link to check').fill('example.org')
  await page.locator('.search button').click()
  await page.waitForURL('**/r/test-case')
  await page.locator('.unused').waitFor()
  assert.deepEqual(calls[0], ['/api/check', report.input])
  assert.equal(await page.locator('.queue button').count(),2)
  assert.equal(await page.getByText('Archived rules').count(),1)
  assert.equal(await page.locator('.unused svg').count(),0)
  await page.getByText(sources[2].reason).waitFor()
  await page.getByText(display, {exact:true}).waitFor()
  await shot('unclear')
  await page.locator('.unused').scrollIntoViewIfNeeded()
  await shot('unused')
  await page.locator('.queue button').first().click()
  await page.locator('dialog[open] mark').waitFor()
  assert.match(await page.locator('blockquote').innerText(), /<em>Register early.<\/em>/)
  assert.equal(await page.locator('dialog a, dialog em').count(),0)
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({state:'detached'})
  await page.getByText('Keep watch').click()
  await page.getByLabel('Hourly').click()
  await page.getByText('Schedule saved.').waitFor()
  assert.deepEqual(calls.at(-1), ['/api/watch', {id: report.id, every:'hour'}])
  assert.equal(await page.locator('a[href^="webcal:"]').count(),1)
  assert.equal(await page.locator('a[href*="/api/feed"]').count(),1)
  await page.getByText('Check log').click()
  await page.getByText('Run again').click()
  await page.locator('.unused').waitFor()
  assert.deepEqual(calls.at(-1), ['/api/check', {...report.input,unplug:['firecrawl']}])
  question.state = 'disagree'
  await page.getByText('Check log').click()
  await page.getByText('Run again').click()
  await page.locator('.unused').waitFor()
  await page.getByText('I run this page').click()
  await page.getByLabel(display).check()
  await page.getByText('Copy replacement').waitFor()
  assert.deepEqual(calls.at(-1), ['/api/fix', {id:report.id, choices:{size:0}}])
  await page.getByText('Check this page again').click()
  await page.locator('.unused').waitFor()
  assert.deepEqual(calls.at(-1), ['/api/recheck', {id:report.id,sourceId:'two'}])
  await page.reload()
  await page.getByText('No answers to compare').waitFor()
  await shot('empty')
}
