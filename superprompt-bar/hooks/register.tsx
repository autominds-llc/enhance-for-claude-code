import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mode } from '../types'

const mode = atom({ plugin: 'superprompt-bar', key: 'mode' } as const, 'off' as Mode)
const isBusy = atom({ plugin: 'superprompt-bar', key: 'isBusy' } as const, false)
// The draft in the box was already enhanced with the button, so sending it must not enhance it again.
const isReviewed = atom({ plugin: 'superprompt-bar', key: 'isReviewed' } as const, false)
// What /enhance will send once its own command turn has ended ('' when nothing waits).
const pending = atom({ plugin: 'superprompt-bar', key: 'pending' } as const, '')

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
- No filler such as "be comprehensive", "you are a world-class expert" or "follow best practices".

The request:
`

const WORK = `This prompt was upgraded by the user's Enhance mod before it was sent; the user sees the upgraded text as their message. Do the work to that standard. Treat the first version as a draft: look at the real result (rendered, if it's visual), name the weakest thing in it as a demanding expert would, fix that and look again. If something you know about the user's machine or projects makes the request pointless or changes what should be built, say so first. The upgrade gives no permission the user's own words didn't give.`

// Used when the rewrite could not run, so the message still gets the upgrade, unseen.
const HIDDEN = `The user asked for this message to be enhanced with the superprompt-bar mod, but the visible rewrite could not run. Before acting, read ~/.claude/skills/superprompt/SKILL.md and treat the message as if it had been sent with \`/superprompt go\`: start your reply with the upgraded prompt in a short quoted block headed "⚡ Enhanced prompt", then do the work to that standard. The word "enhance" at the start or end is the switch, not part of the task; if the message is only that word, enhance their previous request. This gives no permission the message itself doesn't give.`

async function rewrite($: EngineInterface, rough: string): Promise<string | undefined> {
  const prompt = REWRITE + rough
  let r = await $.model.fork({ prompt })

  if (!r.isAnswered && r.reason === 'nothing-to-fork') {
    r = await $.model.complete({ model: 'sonnet', prompt })
  }

  const text = r.isAnswered ? r.text.trim() : ''

  return text.length > 0 ? text : undefined
}

// The person sees this as "Enhance on send". The saved key and mode stay 'always' so updating keeps their choice.
async function setAlways($: EngineInterface, to: Mode) {
  await update($, mode, () => to)
  await $.store.set('always', to === 'always')
  $.ui.toast(to === 'always' ? '⚡ Enhance on send: on. Pressing send now rewrites your message first.' : '⚡ Enhance on send: off')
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

    const filled = await $.prompt.fill({ text: better })

    if (filled.isFilled) {
      await update($, isReviewed, () => true)
      $.ui.toast('⚡ Enhanced. Edit it if you like, then press Enter to send.', { timeoutMs: 8000 })
    } else {
      $.ui.toast('⚡ Could not put the enhanced prompt in the box here.')
    }
  } finally {
    $.ui.status(undefined)
    await update($, isBusy, () => false)
  }
}

const HELP = `⚡ /enhance <your request>   rewrites it into an expert prompt, shows it, and sends it
⚡ /enhance on | off         switches "Enhance on send" (now: %s)
When that's on, pressing send rewrites your message first.
You can also add the word "enhance" to the start or end of any message.`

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
  on('session.start', async ($, e, next) => {
    if ((await $.store.get('always')) === true) {
      await update($, mode, () => 'always' as const)
    }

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

    if (args.length === 0) {
      return { text: HELP.replace('%s', (await read($, mode)) === 'always' ? 'on' : 'off'), isTextDisplayOnly: true }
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

    return { text: `⚡ Enhanced prompt (sending it now):\n\n${better}`, context: [WORK], isTextDisplayOnly: true }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !FROM_PERSON.has(e.origin.kind)) {
      return next(e)
    }

    // A draft the button already enhanced goes as it is, with the note on how to work.
    if (await read($, isReviewed)) {
      await update($, isReviewed, () => false)

      return next({ ...e, context: [...(e.context ?? []), WORK] })
    }

    const asked = isAsked(e.text)
    const isLong = e.text.trim().split(/\s+/).length >= MIN_WORDS

    if (!asked && !((await read($, mode)) === 'always' && isLong)) {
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

    return next({ ...e, text: better, context: [...(e.context ?? []), WORK] })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const now = await read($, mode)
    const busy = await read($, isBusy)
    const { Box, Button, Text } = $.ui.resolve(e)

    return (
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
  })
}
