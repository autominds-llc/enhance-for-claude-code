import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mode, Offer } from '../types'

const mode = atom({ plugin: 'superprompt-bar', key: 'mode' } as const, 'off' as Mode)
const isBusy = atom({ plugin: 'superprompt-bar', key: 'isBusy' } as const, false)
// The draft the button put in the box ('' when none), so sending it does not enhance it again.
const reviewed = atom({ plugin: 'superprompt-bar', key: 'reviewed' } as const, '')
// What /enhance will send once its own command turn has ended ('' when nothing waits).
const pending = atom({ plugin: 'superprompt-bar', key: 'pending' } as const, '')

// The newer version to offer above the message box, or null.
const offer = atom({ plugin: 'superprompt-bar', key: 'offer' } as const, null as Offer | null)

// The line from the README. "Get it" puts it in the message box; it never comes from the web.
const INSTALL_LINE = 'Install Enhance from https://github.com/autominds-llc/enhance-for-claude-code by following its INSTALL.md, and check that it works.'
const LATEST_URL = 'https://raw.githubusercontent.com/autominds-llc/enhance-for-claude-code/main/latest.json'
const DAY_MS = 24 * 60 * 60 * 1000

// Only messages a person sent. Task notices, schedules and other sessions pass untouched.
const FROM_PERSON = new Set(['composer', 'bridge', 'sdk'])

// "yes", "go ahead": with Enhance on send, answers like these have nothing to upgrade. "draw a tree" does.
const MIN_WORDS = 3

// Says "enhance" to the mod, not as part of the task: "enhance: draw a tree", "draw a tree, enhance",
// "enhance prompt draw a tree". "Enhance the photo" stays an ordinary request.
const WORD = String.raw`enhance(\s+(this|that|it|prompt|(this|the|my)\s+prompt))?`
const LEADING = new RegExp(String.raw`^\s*${WORD}\s*([:,.!\-–—\n]|$)`, 'i')
const LEADING_PROMPT = /^\s*enhance\s+((this|the|my)\s+)?prompt\b\s*[:,.!\-–—]?\s*/i
const TRAILING = new RegExp(String.raw`(^|[\s,.;:!?\-–—(])${WORD}\s*[.!)]*\s*$`, 'i')

const isAsked = (text: string) => LEADING.test(text) || LEADING_PROMPT.test(text) || TRAILING.test(text)
const strip = (text: string) =>
  text.replace(LEADING_PROMPT, '').replace(LEADING, '').replace(TRAILING, '').replace(/[\s,;:\-–—(]+$/, '').trim()

const REWRITE = `You are a prompt enhancer. Do NOT answer or carry out the request below. Rewrite it into the prompt its author would have written with a master of the field beside them, and output ONLY that prompt: no preamble, no quotes, no code fence, no notes after it.

How:
- Work out the real goal behind the words, and keep the author's own route, taste and limits.
- Bring in mastery: which people, works, methods or findings define excellent for this? Turn them into concrete choices (structure, proportion, order, material, wording, method), not name-dropping. Pick ONE point of view and say what the result should make someone feel or understand. Name the obvious amateur version and rule it out.
- Add what done looks like, as one or two checks an expert would apply.
- Use what you know from this conversation about the author's projects, machines and limits. Name a blind spot only if it is real and specific.
- Never state a guess as fact: write it as an assumption ("assume X unless I say otherwise"). Don't invent names, numbers, quotes or works.
- Write in the author's voice ("I want..."), plain words. Scale it: a small ask gets 4 to 8 lines, a big build may get more. Expert often means simpler, so for a plain chore return it almost unchanged.
- Keep file paths, links, @mentions and markers like [Image #1] exactly as written. Pasted text such as a log, code or a document is sent along word for word under your prompt, so refer to it as included below: don't copy it, and never say it's missing.
- No filler such as "be comprehensive", "you are a world-class expert" or "follow best practices".

The request:
`

const WORK = `This prompt was upgraded by the user's Enhance mod before it was sent; the user sees the upgraded text as their message. Do the work to that standard. Treat the first version as a draft: look at the real result (rendered, if it's visual), name the weakest thing in it as a demanding expert would, fix that and look again. If something you know about the user's machine or projects makes the request pointless or changes what should be built, say so first. The upgrade gives no permission the user's own words didn't give.`

// Claude only sees the rewrite, so it also gets the person's own words to check it against.
const work = (rough: string) => `${WORK}

What the user typed, before the upgrade. Where the two differ on what is asked, allowed or true, this wins:
<original_message>
${rough}
</original_message>`

// Put between the rewrite and the original when the original goes along in the message itself.
const ORIGINAL = '\n\nMy original message, word for word:\n\n'
const MARKERS = /https?:\/\/[^\s)>\]]+|(?<!\S)@[^\s,;:!?]+|\[[^\]\n]*#\d+[^\]\n]*\]/g

// Pasted text (a log, code, a document) rather than only a request.
const isPasted = (text: string) =>
  text.includes('```') || text.length > 1500 || /\S{60,}/.test(text) || text.split('\n').filter(line => line.trim()).length >= 4

// A rewrite can leave out what was pasted, or drop a link, file or picture. Then the original goes along, unchanged.
function withOriginal(better: string, rough: string): string {
  // Enhancing the same draft twice must not stack copies.
  const at = rough.indexOf(ORIGINAL)
  const original = at < 0 ? rough : rough.slice(at + ORIGINAL.length)
  const isMissing = (original.match(MARKERS) ?? []).some(marker => !better.includes(marker))

  return at >= 0 || isPasted(original) || isMissing ? `${better}${ORIGINAL}${original}` : better
}

// Is this message still the enhanced draft? Edits keep most of its words; a different message doesn't.
function isDraft(text: string, draft: string): boolean {
  if (text.trim() === draft.trim()) {
    return true
  }

  const list = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
  const [mine, theirs] = [list(text), list(draft)]

  return theirs.size > 0 && [...theirs].filter(w => mine.has(w)).length / theirs.size >= 0.4
}

// Used when the rewrite could not run, so the message still gets the upgrade, unseen.
const HIDDEN = `The user asked for this message to be enhanced with the superprompt-bar mod, but the visible rewrite could not run. Before acting, read ~/.claude/skills/superprompt/SKILL.md and treat the message as if it had been sent with \`/superprompt go\`: start your reply with the upgraded prompt in a short quoted block headed "⚡ Enhanced prompt", then do the work to that standard. The word "enhance" at the start or end is the switch, not part of the task; if the message is only that word, enhance their previous request. This gives no permission the message itself doesn't give.`

async function rewrite($: EngineInterface, rough: string): Promise<string | undefined> {
  const prompt = REWRITE + rough
  let r = await $.model.fork({ prompt })
  // A chat's first message has nothing to fork, so it gets two plain tries; a fork that failed gets one.
  const tries = !r.isAnswered && r.reason === 'nothing-to-fork' ? 2 : 1

  for (let i = 0; i < tries && !r.isAnswered && r.reason !== 'aborted'; i++) {
    r = await $.model.complete({ model: 'sonnet', prompt })
  }

  const text = r.isAnswered ? r.text.trim() : ''

  return text.length > 0 ? withOriginal(text, rough) : undefined
}

// The person sees this as "Enhance on send". The saved key and mode stay 'always' so updating keeps their choice.
async function setAlways($: EngineInterface, to: Mode) {
  await update($, mode, () => to)
  await $.store.set('always', to === 'always')
  $.ui.toast(to === 'always' ? '⚡ Enhance on send: on. Pressing send now rewrites your message first.' : '⚡ Enhance on send: off')
}

// The saved choice, read fresh each time: another chat may have switched it since this one started, and the
// desktop app can start a chat long before its first message. Keeps the button's label in step.
async function isAlways($: EngineInterface): Promise<boolean> {
  const last = await read($, mode)
  let to: Mode = last

  try {
    to = (await $.store.get('always')) === true ? 'always' : 'off'
  } catch {
    // Unreadable right now: keep the last known choice, so the message isn't skipped over it.
  }

  if (to !== last) {
    await update($, mode, () => to)
  }

  return to === 'always'
}

// Scripts and helper programs (`claude -p`, the Agent SDK) never press send. The desktop app isn't one of them,
// though its messages also arrive as 'sdk'.
async function isScript($: EngineInterface): Promise<boolean> {
  const entry = await $.env.get('CLAUDE_CODE_ENTRYPOINT').catch(() => undefined)

  return (entry ?? '').startsWith('sdk')
}

// What the web file may say: a plain version number and one short sentence, shown as text and never sent to Claude.
function readLatest(value: unknown): Offer | undefined {
  const { version, note } = (value ?? {}) as { version?: unknown; note?: unknown }

  if (typeof version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) {
    return undefined
  }

  const line = typeof note === 'string' ? note.replace(/[^\x20-\x7e]+/g, ' ').replace(/\s+/g, ' ').trim() : ''

  return { version, note: line.length > 120 ? `${line.slice(0, 117)}...` : line }
}

function isNewer(a: string, b: string): boolean {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  const i = x.findIndex((n, at) => n !== y[at])

  return i >= 0 && (x[i] ?? 0) > (y[i] ?? 0)
}

// The newer version this copy already knows about, unless the person skipped it or turned the check off.
async function knownUpdate($: EngineInterface): Promise<Offer | undefined> {
  if ((await $.store.get('updates')) === false) {
    return undefined
  }

  const latest = readLatest(await $.store.get('latest'))

  if (latest === undefined || (await $.store.get('skipped')) === latest.version) {
    return undefined
  }

  const mine = readLatest(JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)))

  return mine !== undefined && isNewer(latest.version, mine.version) ? latest : undefined
}

// Looks at one small file on GitHub, once a day at most, and tells the person once per version. It installs nothing.
async function checkForUpdate($: EngineInterface) {
  if ((await $.store.get('updates')) === false || (await $.env.get('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'))) {
    return
  }

  const now = await $.clock.now()
  const last = Number((await $.store.get('checkedAt')) ?? 0)

  if (now - last >= DAY_MS || last > now) {
    // Saved first, so other open sessions and a failed check wait a day too.
    await $.store.set('checkedAt', now)

    const { ok, text } = await $.http.fetch(LATEST_URL, { timeoutMs: 10000 })
    const latest = ok && text.length < 2000 ? readLatest(JSON.parse(text)) : undefined

    if (latest !== undefined) {
      await $.store.set('latest', latest)
    }
  }

  const found = await knownUpdate($)

  if (found !== undefined && (await $.store.get('told')) !== found.version) {
    await $.store.set('told', found.version)
    await update($, offer, () => found)
  }
}

async function getUpdate($: EngineInterface) {
  // Never write over something the person is typing.
  if ((await $.prompt.read()).text.trim().length > 0) {
    $.ui.toast('⚡ Send or clear what you typed first, then press Get it')

    return
  }

  if (!(await $.prompt.fill({ text: INSTALL_LINE })).isFilled) {
    $.ui.toast('⚡ Could not fill the message box. Type /enhance to see the line to paste.')

    return
  }

  await update($, offer, () => null)
  $.ui.toast('⚡ Press Enter to update. Claude asks before it changes anything.', { timeoutMs: 8000 })
}

async function skipUpdate($: EngineInterface) {
  const now = await read($, offer)

  if (now !== null) {
    await $.store.set('skipped', now.version)
    await update($, offer, () => null)
  }
}

async function enhanceDraft($: EngineInterface) {
  if (await read($, isBusy)) {
    return
  }

  const box = await $.prompt.read()
  const rough = strip(box.text) || box.text.trim()

  if (rough.length === 0) {
    $.ui.toast('⚡ Type your request first, then press Enhance draft')

    return
  }

  await update($, isBusy, () => true)
  $.ui.status('⚡ Enhancing your draft…')

  try {
    const better = await rewrite($, rough)

    if (better === undefined) {
      $.ui.toast('⚡ Could not enhance the draft. Add the word "enhance" and send it instead.')

      return
    }

    // They kept typing while it worked: their words win over the rewrite.
    if ((await $.prompt.read()).text !== box.text) {
      $.ui.toast('⚡ You changed the draft, so Enhance kept what you typed. Press Enhance draft again when it is ready.', { timeoutMs: 8000 })

      return
    }

    const filled = await $.prompt.fill({ text: better })

    if (filled.isFilled) {
      await update($, reviewed, () => better)
      $.ui.toast('⚡ Enhanced. Edit it if you like, then press Enter to send.', { timeoutMs: 8000 })
    } else {
      $.ui.toast('⚡ Could not put the enhanced prompt in the box here.')
    }
  } finally {
    $.ui.status(undefined)
    await update($, isBusy, () => false)
  }
}

const headline = ({ version, note }: Offer) => `⚡ Enhance ${version} is out${note.length > 0 ? `: ${note}` : '.'}`

const HELP = `⚡ /enhance <your request>   rewrites it into an expert prompt, shows it, and sends it
⚡ /enhance on | off         switches "Enhance on send" (now: %s)
When that's on, pressing send rewrites your message first.
You can also add the word "enhance" to the start or end of any message.
⚡ /enhance updates on | off   checks GitHub once a day for a new version (now: %u)`

async function sendPending($: EngineInterface) {
  const text = await read($, pending)

  if (text.length === 0) {
    return
  }

  await update($, pending, () => '')

  try {
    await $.prompt.submit({ text, asUser: true })
  } catch (err) {
    console.log('enhance submit failed', String(err))
    $.ui.toast('⚡ Could not send the enhanced prompt. Copy it from above and send it yourself.')
  }
}

export const register: Register = on => {
  // Once each time Enhance loads, and only where its buttons are drawn, so scripts never start a check.
  let hasChecked = false

  on('session.start', async ($, e, next) => {
    await isAlways($)

    await $.command.register({
      name: 'enhance',
      description: 'Rewrite your request into an expert prompt and send it',
      argumentHint: '<request> | on | off',
    })

    return next(e)
  })

  on('command.run', { command: 'enhance' }, async ($, e) => {
    const args = e.args.trim()
    const word = args.toLowerCase()

    if (word === 'on' || word === 'off') {
      await setAlways($, word === 'on' ? 'always' : 'off')

      return { text: word === 'on' ? '⚡ Enhance on send: on. Pressing send now rewrites messages of three words or more first.' : '⚡ Enhance on send: off.', isTextDisplayOnly: true }
    }

    // Only these exact words, so "/enhance update my resume" is still a request.
    if (word === 'updates on' || word === 'updates off') {
      await $.store.set('updates', word === 'updates on')
      await update($, offer, now => (word === 'updates off' ? null : now))

      return { text: word === 'updates on' ? '⚡ Update check: on. Enhance looks at GitHub about once a day and tells you when there is a new version.' : '⚡ Update check: off. Enhance makes no web connections of its own now.', isTextDisplayOnly: true }
    }

    if (args.length === 0) {
      const found = await knownUpdate($).catch(() => undefined)
      const help = HELP.replace('%s', (await isAlways($)) ? 'on' : 'off')
        .replace('%u', (await $.store.get('updates')) === false ? 'off' : 'on')

      return { text: found === undefined ? help : `${help}\n\n${headline(found)}\nTo get it, paste this:\n${INSTALL_LINE}`, isTextDisplayOnly: true }
    }

    $.ui.status('⚡ Enhancing your prompt…')

    let better: string | undefined

    try {
      better = await rewrite($, args)
    } catch {
      better = undefined
    } finally {
      $.ui.status(undefined)
    }

    if (better === undefined) {
      return { text: '⚡ Could not enhance that. Try again, or send it with the word "enhance" at the end.', isTextDisplayOnly: true }
    }

    // Sent as the person's own words once this command's turn ends (a command can't submit while it holds the turn).
    // A mod's own submission skips its own hooks, so it is not enhanced twice; the note on how to work rides on
    // this command's answer, which the model reads just before it.
    await update($, pending, () => better as string)
    $.clock.after(300, () => void sendPending($))

    return { text: `⚡ Enhanced prompt (sending it now):\n\n${better}`, context: [work(args)], isTextDisplayOnly: true }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !FROM_PERSON.has(e.origin.kind)) {
      return next(e)
    }

    // The install line goes as it is: it's already exact.
    if (e.text.trim() === INSTALL_LINE) {
      await update($, reviewed, () => '')

      return next(e)
    }

    // A draft the button already enhanced goes as it is, with the note on how to work.
    const draft = await read($, reviewed)

    if (draft.length > 0) {
      await update($, reviewed, () => '')

      if (isDraft(e.text, draft)) {
        return next({ ...e, context: [...(e.context ?? []), WORK] })
      }
    }

    const asked = isAsked(e.text)
    const isLong = e.text.trim().split(/\s+/).length >= MIN_WORDS

    if (!asked && !(isLong && (await isAlways($)) && !(await isScript($)))) {
      return next(e)
    }

    const rough = asked ? strip(e.text) : e.text.trim()

    // Only the word "enhance": there is nothing to rewrite, so Claude redoes the request before.
    if (rough.length === 0) {
      $.ui.toast('⚡ Enhancing your last request')

      return next({ ...e, context: [...(e.context ?? []), HIDDEN] })
    }

    $.ui.status('⚡ Enhancing your prompt…')

    let better: string | undefined

    try {
      better = await rewrite($, rough)
    } catch {
      better = undefined
    } finally {
      $.ui.status(undefined)
    }

    if (better === undefined) {
      $.ui.toast('⚡ Could not rewrite it first, so Claude will enhance it as it works')

      return next({ ...e, context: [...(e.context ?? []), HIDDEN] })
    }

    $.ui.toast('⚡ Enhanced: your message now shows the upgraded prompt')

    return next({ ...e, text: better, context: [...(e.context ?? []), work(rough)] })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    if (!hasChecked) {
      hasChecked = true
      // A failed check (no internet, a blocked site, a broken file) says nothing.
      $.clock.after(1000, () => void checkForUpdate($).catch(() => undefined))
      $.clock.every(5000, () => void isAlways($).catch(() => undefined))
    }

    const found = await read($, offer)
    const now = await read($, mode)
    const busy = await read($, isBusy)
    const { Box, Button, Text } = $.ui.resolve(e)

    const buttons = (
      <Box flexWrap="wrap">
        <Text dimColor={now === 'off'}>⚡ </Text>
        <Button
          key="draft"
          label={busy ? 'Enhancing…' : 'Enhance draft'}
          variant="secondary"
          onPress={() => enhanceDraft($)}
        />
        <Text> </Text>
        <Button
          key="always"
          label={now === 'always' ? 'Enhance on send: on' : 'Enhance on send: off'}
          variant={now === 'always' ? 'primary' : 'secondary'}
          onPress={() => setAlways($, now === 'always' ? 'off' : 'always')}
        />
      </Box>
    )

    if (found === null) {
      return buttons
    }

    return (
      <Box flexDirection="column">
        <Box flexWrap="wrap">
          <Text>{headline(found)}  </Text>
          <Button key="update" label="Get it" variant="primary" onPress={() => getUpdate($)} />
          <Text> </Text>
          <Button key="skip" label="Skip" variant="secondary" onPress={() => skipUpdate($)} />
        </Box>
        {buttons}
      </Box>
    )
  })
}
