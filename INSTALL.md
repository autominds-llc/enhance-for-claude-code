# Installing Enhance: steps for Claude

You are helping someone install Enhance, a small add-on for Claude Code. They may not be technical, so use plain words and do the work for them. Let them answer every permission prompt themselves. Don't change any settings, and don't touch anything outside the two folders named here.

In these steps, `~` is the home folder this session reports (`$HOME`). Use that one, and don't ask them to pick a folder. It's normal for the Claude program itself to be stored somewhere else. Don't look for other copies of Enhance, and never change or delete one outside `~/.claude/skills/`.

Enhance is two folders that belong in `~/.claude/skills/`. Claude Code loads them by itself when a session starts.

- `superprompt-bar`: the `/enhance` command and the buttons
- `superprompt`: a helper skill that `superprompt-bar` uses when a rewrite fails

## 1. Check first

Change nothing yet.

- Find out if this is Windows or Mac. If this is a cloud session, stop: Enhance has to be installed from a Local session on their own computer.
- Run `claude --version`. If that command isn't found, try the program at the path in the `CLAUDE_CODE_EXECPATH` environment variable. Enhance needs 2.1.287 or later. If it's older, ask them to update and come back (desktop app: **Help > Check for Updates** on Windows, **Claude > Check for Updates** on Mac).
- See if `superprompt` or `superprompt-bar` is already in `~/.claude/skills/`. Also look for a copy under another folder name there: any folder in `skills` whose `.claude-plugin/plugin.json` has the name `superprompt-bar`. Each one counts as an older copy.

## 2. Ask

Tell them, in a few lines:

- you'll get the files (from GitHub, unless they gave you a folder) and add those two folders to `~/.claude/skills/`, with the full path written out. No settings will change
- Claude Code may ask for their permission when you add the files to `.claude/skills`. That's its normal safety check, and they can approve it if they're happy to go ahead
- each rewrite uses some of their own Claude usage
- `/enhance` sends the rewritten prompt without a chance to edit it
- about once a day, Enhance checks GitHub for a newer version and tells them once if there is one. It sends nothing about them and never updates itself. They can type `/enhance updates off` to stop the check
- if an older copy is already there, which version it is (see its `.claude-plugin/plugin.json`), and that the new one replaces it: you'd move the old one out to a backup folder first, so only one is left

Then ask one yes-or-no question and stop until they answer. If they say no, change nothing.

## 3. Install

1. Get the files. If you were given a folder on this computer, use that. Otherwise download https://github.com/autominds-llc/enhance-for-claude-code/archive/refs/heads/main.zip and unzip it. Use this zip even if Git is installed or you already made a Git copy to read these steps. Put it in a new folder inside this session's temporary folder (`$env:TEMP` in PowerShell, `$TMPDIR` on Mac), not in `/tmp`. In section 4, tell them the full path of that folder.
2. If an older copy is there and they said yes to replacing it, move every older copy you found in section 1 to a new folder named `~/enhance-backup-` plus today's date. If that name is taken, add a number. Don't leave the backup inside `skills`, because Claude Code would load it too.
3. Copy both folders in, using these commands so each one lands under its own name. Run them only when the two folders aren't in `skills` (step 2 moves old ones out). Replace `FILES` with the folder that holds the new copies. If Claude Code asks for permission here or in step 2, let them answer it: their yes in section 2 doesn't count as the answer. If permission is refused, or you're blocked and they never saw a prompt, stop and don't go on to section 4. Tell them Enhance isn't installed, what stopped it, and anything you already moved or copied. Don't try another way, and don't give them commands to run themselves.

   Windows (PowerShell):

   ```powershell
   $skills = "$HOME\.claude\skills"
   New-Item -ItemType Directory -Force $skills
   Copy-Item -Recurse "FILES\superprompt" "$skills\superprompt"
   Copy-Item -Recurse "FILES\superprompt-bar" "$skills\superprompt-bar"
   ```

   Mac:

   ```bash
   mkdir -p ~/.claude/skills
   cp -R "FILES/superprompt" ~/.claude/skills/superprompt
   cp -R "FILES/superprompt-bar" ~/.claude/skills/superprompt-bar
   ```

## 4. Confirm

- `~/.claude/skills/superprompt/SKILL.md` and `~/.claude/skills/superprompt-bar/.claude-plugin/plugin.json` both exist.
- `claude plugin list` shows `superprompt-bar@skills-dir` as loaded, once, with the same version as the files you downloaded.
- No other folder in `~/.claude/skills/` is a copy of Enhance. If one is, tell them its full path and ask before you move it to the backup folder.

Tell them what you saw. If something failed, say so plainly. Then finish with this:

> **Enhance is installed. Open a new session first: it doesn't work in this one.** Typing `/enhance` here would say "Unknown command".
>
> In the new session, type `/enhance`. You should see a short help message. Then try it on something real, like `/enhance plan a birthday dinner for six`.

If this was an update, finish with this instead:

> Enhance is updated, and the old version is out of the way in your backup folder. Open a new session to use it. Chats that are already open may keep the old version until you close and reopen them.

## If something goes wrong

- **`/enhance` isn't there:** they may still be in the old session, or in a Cloud one. Quit Claude completely, open it, and start a new Local session.
- **The folders are one level too deep:** it must be `skills/superprompt-bar/.claude-plugin`, not `skills/enhance-for-claude-code-main/superprompt-bar`.
- **Claude asked if they trust the folder they opened:** they need to say yes, or add-ons won't load there.
- **It's a work computer:** the company may block add-ons. Their IT team can tell them. Don't try to get around it.

## Update

Follow the same steps. The new version replaces the old one: the old copy goes to the backup folder, and only one is left in `skills`. Their "Enhance on send" choice is saved somewhere else, so it's kept.

## Remove

1. If "Enhance on send" is on, ask them to type `/enhance off` first.
2. Show the full paths of `superprompt` and `superprompt-bar` in `~/.claude/skills/` and ask if you can delete those two folders. After a yes, delete only those.
3. Leave `~/.claude/superprompt/` alone if it exists, and tell them it's there. It holds preferences Enhance saved for them. Delete it only if they ask you to in a separate message.
