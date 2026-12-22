import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'superprompt-bar',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 }, view: {},
  },
} as const
const USAGE = { input_tokens: 0, output_tokens: 0 } as any

function harness(on: any, answer: 'fork' | 'complete' | 'fail' = 'fork') {
  mock.store(on)
  const sent: { text: string; context: number }[] = []
  const asked: string[] = []
  on('prompt.submit', (_: unknown, e: any) => {
    sent.push({ text: e.text, context: e.context?.length ?? 0 })
    return { text: e.text, context: e.context }
  })
  on('model.fork', (_: unknown, e: any) => {
    asked.push(e.prompt)
    return {
      value: answer === 'fork'
        ? { isAnswered: true, text: ' BETTER ', usage: USAGE }
        : answer === 'complete'
          ? { isAnswered: false, reason: 'nothing-to-fork' }
          : { isAnswered: false, reason: 'api-error', usage: USAGE },
    }
  })
  on('model.complete', () => ({
    value: answer === 'fail' ? { isAnswered: false, reason: 'api-error', usage: USAGE } : { isAnswered: true, text: 'BETTER2', usage: USAGE },
  }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  return { sent, asked }
}
const send = ($: any, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

test('the word enhance rewrites the message the person sees, and only then', async ($, on) => {
  const { sent, asked } = harness(on)
  const yes = ['draw a tree, enhance', 'draw a tree. Enhance.', 'draw a tree enhance this', 'Enhance: draw a tree',
    'enhance this, draw a tree', 'draw a tree (enhance)', 'draw a tree\nenhance', 'enhance prompt draw a tree',
    'draw a tree enhance prompt', 'Enhance this prompt: draw a tree']
  const no = ['draw a tree', 'enhance the photo of my dog', 'how do I enhance a photo', 'make it enhanced',
    'what does the enhance button do']
  for (const text of [...yes, ...no]) {
    await send($, text)
  }
  expect(sent.slice(0, yes.length)).toEqual(yes.map(() => ({ text: 'BETTER', context: 1 })))
  expect(sent.slice(yes.length)).toEqual(no.map(text => ({ text, context: 0 })))
  expect(asked.map(p => p.slice(p.lastIndexOf('\n') + 1).replace(/\.$/, ''))).toEqual(yes.map(() => 'draw a tree'))
})

test('Enhance on send rewrites real requests, not short replies; a bare enhance and a failed rewrite fall back', async ($, on) => {
  const { sent } = harness(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'always' })
  expect((await ui.find({ key: 'always' }))?.text).toBe('Enhance on send: on')
  await send($, 'draw a tree')
  await send($, 'yes')
  await send($, 'enhance')
  await ui.press({ key: 'always' })
  await send($, 'draw a tree')
  expect(sent).toEqual([
    { text: 'BETTER', context: 1 }, { text: 'yes', context: 0 }, { text: 'enhance', context: 1 },
    { text: 'draw a tree', context: 0 },
  ])
  await ui.unmount()
})

test('first message of a session uses a plain model call; a failure keeps the text and enhances unseen', async ($, on) => {
  const a = harness(on, 'complete')
  await send($, 'draw a tree, enhance')
  expect(a.sent).toEqual([{ text: 'BETTER2', context: 1 }])
})

test('a failed rewrite keeps the text and enhances unseen', async ($, on) => {
  const a = harness(on, 'fail')
  await send($, 'draw a tree, enhance')
  expect(a.sent).toEqual([{ text: 'draw a tree, enhance', context: 1 }])
})

for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
  test(`the button rewrites the draft in the box, and sending it does not enhance twice: ${surface}`, async ($, on) => {
    const { sent, asked } = harness(on)
    let box = 'draw a tree'
    const fills: string[] = []
    on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
    on('prompt.fill', (_: unknown, e: any) => {
      fills.push(e.text)
      box = e.text
      return { isFilled: true, text: box, cursor: box.length }
    })
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'always' })
    await ui.press({ key: 'draft' })
    expect(fills).toEqual(['BETTER'])
    expect(asked.length).toBe(1)
    await send($, box)
    expect(sent).toEqual([{ text: 'BETTER', context: 1 }])
    expect(asked.length).toBe(1)
    await ui.unmount()
  })
}

test('/enhance rewrites the request, shows it and sends it; on and off switch Enhance on send; bare shows help', async ($, on) => {
  const { asked } = harness(on)
  const r = await $.command.run({ command: 'enhance', args: 'draw a tree' })
  expect(asked.length).toBe(1)
  expect(asked[0].endsWith('draw a tree')).toBe(true)
  expect(r.text).toContain('BETTER')
  expect(r.context?.length).toBe(1)
  const help = await $.command.run({ command: 'enhance', args: '' })
  expect(help.text).toContain('/enhance')
  const onR = await $.command.run({ command: 'enhance', args: 'on' })
  expect(onR.text).toContain('Enhance on send: on')
  const offR = await $.command.run({ command: 'enhance', args: 'OFF' })
  expect(offR.text).toContain('Enhance on send: off')
  expect(asked.length).toBe(1)
})

const LINE = 'Install Enhance from https://github.com/autominds-llc/enhance-for-claude-code by following its INSTALL.md, and check that it works.'
const DAY = 24 * 60 * 60 * 1000
const NEXT = { version: '0.4.3', note: 'rewrites are shorter.' }

// A copy at 0.4.2 whose web file answers `web` (a string is sent as is; undefined is no internet).
function updates(on: any, web: unknown, start: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  const clock = mock.clock(on, { now: 100 * DAY })
  mock.env(on, env)
  const saved = new Map<string, unknown>(Object.entries(start))
  const urls: string[] = []
  const toasts: string[] = []
  const box = { text: '' }
  on('store.get', (_: unknown, e: any) => ({ value: saved.get(e.key) }))
  on('store.set', (_: unknown, e: any) => {
    saved.set(e.key, e.value)
    return { value: undefined }
  })
  on('fs.read', () => ({ value: '{ "version": "0.4.2" }' }))
  on('http.fetch', (_: unknown, e: any) => {
    urls.push(e.url)
    return web === undefined
      ? { deny: 'no internet' }
      : { value: { status: 200, ok: true, headers: {}, text: typeof web === 'string' ? web : JSON.stringify(web) } }
  })
  on('ui.toast', (_: unknown, e: any) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('prompt.read', () => ({ value: { text: box.text, cursor: 0 } }))
  on('prompt.fill', (_: unknown, e: any) => {
    box.text = e.text
    return { isFilled: true, text: e.text, cursor: 0 }
  })
  return { clock, saved, urls, toasts, box }
}

for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
  test(`a newer version shows one line; Get it fills the box and sends nothing: ${surface}`, async ($, on) => {
    const u = updates(on, NEXT)
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ key: 'update' })).toBeUndefined()
    await u.clock.advance(1000)
    expect(await ui.find({ type: 'Text', text: /Enhance 0\.4\.3 is out: rewrites are shorter\./ })).toBeDefined()
    expect(await ui.find({ key: 'always' })).toBeDefined()
    expect(u.urls).toEqual(['https://raw.githubusercontent.com/autominds-llc/enhance-for-claude-code/main/latest.json'])
    await ui.press({ key: 'update' })
    expect(u.box.text).toBe(LINE)
    expect(await ui.find({ key: 'update' })).toBeUndefined()
    await ui.unmount()
  })
}

test('Get it never writes over a draft', async ($, on) => {
  const u = updates(on, NEXT)
  u.box.text = 'my draft'
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await u.clock.advance(1000)
  await ui.press({ key: 'update' })
  expect(u.box.text).toBe('my draft')
  expect(await ui.find({ key: 'update' })).toBeDefined()
  await ui.unmount()
})

test('Skip hides that version everywhere', async ($, on) => {
  const u = updates(on, NEXT)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await u.clock.advance(1000)
  await ui.press({ key: 'skip' })
  expect(await ui.find({ key: 'skip' })).toBeUndefined()
  expect(u.saved.get('skipped')).toBe('0.4.3')
  expect((await $.command.run({ command: 'enhance', args: '' }) as any).text).not.toContain('is out')
  await ui.unmount()
})

// [what, web answer, saved before, environment, web requests, line shown]
const QUIET: [string, unknown, Record<string, unknown>, Record<string, string>, number, boolean][] = [
  ['the version they already heard about', NEXT, { told: '0.4.3' }, {}, 1, false],
  ['a skipped version', NEXT, { skipped: '0.4.3' }, {}, 1, false],
  ['a version after the skipped one', { version: '0.5.0', note: '' }, { skipped: '0.4.3', told: '0.4.3' }, {}, 1, true],
  ['the same version', { version: '0.4.2', note: 'x' }, {}, {}, 1, false],
  ['an older version', { version: '0.3.9', note: 'x' }, {}, {}, 1, false],
  ['0.4.10, newer than 0.4.2', { version: '0.4.10', note: 'x' }, {}, {}, 1, true],
  ['no internet', undefined, {}, {}, 1, false],
  ['a broken file', '<html>not json', {}, {}, 1, false],
  ['a file with no real version', { version: 'run this now', note: 'x' }, {}, {}, 1, false],
  ['updates off', NEXT, { updates: false }, {}, 0, false],
  ['a check earlier today', NEXT, { checkedAt: 100 * DAY - 60000 }, {}, 0, false],
  ['a check yesterday', NEXT, { checkedAt: 99 * DAY }, {}, 1, true],
  ['Claude told to skip extra web traffic', NEXT, {}, { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }, 0, false],
]
for (const [what, web, start, env, requests, isShown] of QUIET) {
  test(`update check, ${what}: ${requests} web request(s), ${isShown ? 'one line' : 'quiet'}`, async ($, on) => {
    const u = updates(on, web, start, env)
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    await u.clock.advance(1000)
    expect(u.urls.length).toBe(requests)
    expect((await ui.find({ key: 'update' })) !== undefined).toBe(isShown)
    expect(await ui.find({ key: 'draft' })).toBeDefined()
    expect(u.toasts).toEqual([])
    await ui.unmount()
  })
}

test('/enhance still mentions a version they ignored, and updates on and off switch the check', async ($, on) => {
  const u = updates(on, NEXT, { latest: NEXT, told: '0.4.3' })
  const run = async (args: string) => (await $.command.run({ command: 'enhance', args }) as any).text
  expect(await run('')).toContain('Enhance 0.4.3 is out')
  expect(await run('')).toContain(LINE)
  expect(await run('updates off')).toContain('Update check: off')
  expect(await run('')).not.toContain('is out')
  expect(await run('')).toContain('new version (now: off)')
  expect(await run('updates on')).toContain('Update check: on')
  expect(u.urls).toEqual([])
})

test('a long or odd note is cut to one plain line', async ($, on) => {
  const u = updates(on, { version: '0.4.3', note: `a\n\u001b[31mb ${'x'.repeat(300)}` })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await u.clock.advance(1000)
  const { note } = u.saved.get('latest') as { note: string }
  expect(note.length).toBe(120)
  expect(/^[\x20-\x7e]+$/.test(note)).toBe(true)
  await ui.unmount()
})

test('with Enhance on send on, the install line goes as it is', async ($, on) => {
  const { sent, asked } = harness(on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'always' })
  await send($, LINE)
  await send($, 'draw a tree')
  expect(sent).toEqual([{ text: LINE, context: 0 }, { text: 'BETTER', context: 1 }])
  expect(asked.length).toBe(1)
  await ui.unmount()
})

// One chat whose saved settings other chats can change, the way they do on a real computer.
function chat(on: any, start: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  const u = updates(on, { version: '0.0.1', note: '' }, start, env)
  const sent: string[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('model.fork', () => ({ value: { isAnswered: false, reason: 'nothing-to-fork' } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: 'BETTER', usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: any) => {
    sent.push(e.text)
    return { text: e.text, context: e.context }
  })
  return { ...u, sent }
}
const START = { cwd: '/', surface: null, isInteractive: false } as const

// The desktop app can start a chat well before the person types in it.
test('Enhance on send, switched in another chat, reaches the first message of a chat that was already open', async ($, on) => {
  const c = chat(on, { always: false })
  await $.session.start(START)
  c.saved.set('always', true)
  await send($, 'draw a tree')
  c.saved.set('always', false)
  await send($, 'draw a house')
  expect(c.sent).toEqual(['BETTER', 'draw a house'])
})

test('the button follows a switch made in another chat', async ($, on) => {
  const c = chat(on, { always: false })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'always' }))?.text).toBe('Enhance on send: off')
  c.saved.set('always', true)
  await c.clock.advance(5000)
  expect((await ui.find({ key: 'always' }))?.text).toBe('Enhance on send: on')
  await ui.unmount()
})

test('Enhance on send leaves background programs alone; the word enhance still works there', async ($, on) => {
  const c = chat(on, { always: true }, { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' })
  await $.session.start(START)
  const script = (text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'sdk' } } as any)
  await script('condense the tool payload below')
  await script('draw a tree, enhance')
  expect(c.sent).toEqual(['condense the tool payload below', 'BETTER'])
})

test('Enhance on send works in the desktop app, whose messages also arrive as sdk', async ($, on) => {
  const c = chat(on, { always: true }, { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' })
  await $.session.start(START)
  await $.prompt.submit({ text: 'draw a tree', wait: false, origin: { kind: 'sdk' } } as any)
  expect(c.sent).toEqual(['BETTER'])
})

test('one failed try on the first message is tried again before giving up', async ($, on) => {
  mock.store(on)
  const sent: string[] = []
  let tries = 0
  on('prompt.submit', (_: unknown, e: any) => {
    sent.push(e.text)
    return { text: e.text, context: e.context }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('model.fork', () => ({ value: { isAnswered: false, reason: 'nothing-to-fork' } }))
  on('model.complete', () => ({
    value: ++tries === 1 ? { isAnswered: false, reason: 'api-error', usage: USAGE } : { isAnswered: true, text: 'BETTER', usage: USAGE },
  }))
  await send($, 'draw a tree, enhance')
  expect(sent).toEqual(['BETTER'])
  expect(tries).toBe(2)
})

// 0.4.4: nothing the person typed or pasted may be lost on the way to Claude.
const LOG = ['why does this fail', 'Traceback (most recent call last):', '  File "sync.py", line 61', 'SyncError: 409 {"id":"ord_7731"}', 'giving up pending=1204'].join('\n')

function watched(on: any, answer: string | (() => string) = 'BETTER') {
  mock.store(on)
  const sent: { text: string; context: string }[] = []
  const toasts: string[] = []
  const box = { text: '' }
  on('prompt.submit', (_: unknown, e: any) => {
    sent.push({ text: e.text, context: (e.context ?? []).join('\n') })
    return { text: e.text, context: e.context }
  })
  on('model.fork', () => ({ value: { isAnswered: true, text: typeof answer === 'string' ? answer : answer(), usage: USAGE } }))
  on('ui.toast', (_: unknown, e: any) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('prompt.read', () => ({ value: { text: box.text, cursor: 0 } }))
  on('prompt.fill', (_: unknown, e: any) => {
    box.text = e.text
    return { isFilled: true, text: e.text, cursor: 0 }
  })
  return { sent, toasts, box }
}

test('a pasted log goes along word for word under the rewrite: send, /enhance and Enhance draft', async ($, on) => {
  const w = watched(on)
  await send($, `enhance: ${LOG}`)
  expect(w.sent[0]?.text.startsWith('BETTER\n\n')).toBe(true)
  expect(w.sent[0]?.text.endsWith(LOG)).toBe(true)
  expect((await $.command.run({ command: 'enhance', args: LOG })).text).toContain(LOG)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  w.box.text = LOG
  await ui.press({ key: 'draft' })
  expect(w.box.text.endsWith(LOG)).toBe(true)
  // Pressing it again must not stack a second copy.
  await ui.press({ key: 'draft' })
  expect(w.box.text.split('ord_7731').length).toBe(2)
  await ui.unmount()
})

test('a link, @file or [Image #1] the rewrite dropped comes along; one it kept adds nothing', async ($, on) => {
  let better = 'BETTER'
  const w = watched(on, () => better)
  for (const text of ['sum up https://a.co/x?id=7', 'explain @src/main.ts to me', 'what is wrong in [Image #1]', 'fix [Pasted text #2 +40 lines] now']) {
    await send($, `enhance: ${text}`)
    expect(w.sent.at(-1)?.text).toContain(text)
  }
  better = 'Explain @src/main.ts step by step'
  await send($, 'enhance: explain @src/main.ts to me')
  expect(w.sent.at(-1)?.text).toBe(better)
})

test('Claude is told the original words, so the rewrite can not widen them unseen', async ($, on) => {
  const w = watched(on)
  await send($, 'draw a purple tree, enhance')
  expect(w.sent[0]?.text).toBe('BETTER')
  expect(w.sent[0]?.context).toContain('draw a purple tree')
  const r = await $.command.run({ command: 'enhance', args: 'draw a purple tree' })
  expect(r.context?.join('\n')).toContain('draw a purple tree')
})

test('typing while Enhance draft works is never overwritten', async ($, on) => {
  const w = watched(on, () => {
    w.box.text = 'draw a tree and a river'
    return 'BETTER'
  })
  w.box.text = 'draw a tree'
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'draft' })
  expect(w.box.text).toBe('draw a tree and a river')
  expect(w.toasts.at(-1)).toContain('kept what you typed')
  await ui.unmount()
})

test('an enhanced draft counts as reviewed when edited, not when replaced by another message', async ($, on) => {
  const draft = 'Draw one bare winter oak with charcoal, heavy trunk, thin branches, and no leaves'
  const w = watched(on, draft)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  w.box.text = 'draw a tree'
  await ui.press({ key: 'draft' })
  await send($, `${draft.replace('oak', 'elm')}. Make it large, enhance`)
  expect(w.sent.at(-1)?.text).toContain('winter elm')
  w.box.text = 'draw a tree'
  await ui.press({ key: 'draft' })
  await send($, 'plan a dinner for six with charcoal grilling, enhance')
  expect(w.sent.at(-1)?.text).toBe(draft)
  expect(w.sent.at(-1)?.context).toContain('plan a dinner')
  await ui.unmount()
})
