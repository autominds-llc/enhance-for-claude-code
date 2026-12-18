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
  on('model.complete', () => ({ value: { isAnswered: true, text: 'BETTER2', usage: USAGE } }))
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
