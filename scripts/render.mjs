// Read a page the way a browser shows it.   node scripts/render.mjs <url> [--max 20000]
// For the site-reading agent, when a plain fetch returns a page whose dates are drawn by JavaScript.
// Prints the status, the final address, the title and the visible text. Exit codes:
//   0 read   2 the site refused or asked to prove we are not a robot (treat as unreadable)   1 anything else
// Setup, once per run:  npm i --no-save playwright-core
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? ''
const at = process.argv.indexOf('--max')
const max = Math.min(Number(at > 0 ? process.argv[at + 1] : 20000) || 20000, 60000)
if (!/^https?:\/\/[^\s]+$/i.test(url)) {
  console.error('usage: node scripts/render.mjs <http(s) url> [--max 20000]')
  process.exit(1)
}

// Which browser: RENDER_CHANNEL=msedge or chrome uses one already on the machine, RENDER_EXECUTABLE names a
// binary. Without either it needs the one `npx playwright-core install chromium` downloads.
const browser = await chromium.launch({
  headless: true,
  ...(process.env.RENDER_CHANNEL ? { channel: process.env.RENDER_CHANNEL } : {}),
  ...(process.env.RENDER_EXECUTABLE ? { executablePath: process.env.RENDER_EXECUTABLE } : {}),
})
let code = 0
try {
  const context = await browser.newContext({ acceptDownloads: false, locale: 'en-US' })
  const page = await context.newPage()
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  // Give scripts time to draw; a page that never goes quiet is read as it stands.
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
  await page.waitForTimeout(1500)
  const status = res?.status() ?? 0
  const title = (await page.title()).slice(0, 200)
  const text = (await page.evaluate(() => document.body?.innerText ?? '')).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  console.log(`[${status} ${page.url()}]`)
  console.log(`title: ${title}`)
  const robot = /just a moment|attention required|verify (that )?you are (a )?human|are you a robot|captcha|access denied|checking your browser/i
  if (status === 401 || status === 403 || status === 429 || (text.length < 1500 && robot.test(title + ' ' + text))) {
    console.log('UNREADABLE: the site refused this request or asked for a robot check. Do not try to get around it.')
    code = 2
  } else {
    console.log(text.slice(0, max))
    if (text.length > max) console.log(`\n[cut: ${text.length - max} more characters; pass --max to see more]`)
  }
} catch (e) {
  console.error('render failed:', String(e?.message ?? e).split('\n')[0])
  code = 1
} finally {
  await browser.close()
}
process.exit(code)
