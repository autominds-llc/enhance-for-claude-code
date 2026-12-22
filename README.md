# Enhance for Claude Code

Type a rough request, and Enhance rewrites it into a detailed prompt and sends that to Claude for you.

**You type:**

> /enhance write an email asking my landlord to fix the heat

**Enhance turns it into this** (a few lines from a real result, [full version here](EXAMPLE.md)):

> I need an email to my landlord asking them to fix the heat in my apartment. I want it to get the heat fixed, not just vent, and to leave a clear written record in case this goes further.
>
> - The first two sentences state the problem and the request: the heat isn't working, and I need it repaired. No long greeting or apology before that.
> - It asks for something specific: a repair visit within a set time (assume 24 to 48 hours unless I say otherwise, since heat loss in cold weather is urgent), and asks them to reply with a date and time.
> - The tone is firm, polite and matter-of-fact. I want to sound like a reasonable tenant who expects the repair, not angry and not pleading.

## Install it

Open Claude Code on your own computer (it's the **Code** tab in the Claude desktop app, set to **Local**) and paste this:

```
Install Enhance from https://github.com/autominds-llc/enhance-for-claude-code by following its INSTALL.md, and check that it works.
```

Claude tells you what it will add and waits for your yes. It takes a few minutes. Then open a new session and type `/enhance`.

## Is it safe?

- It adds two folders to Claude's `skills` folder. It changes no settings, and deleting the folders removes it.
- It has no tracking. About once a day it checks GitHub for a newer version. It sends nothing about you or your requests, though GitHub can see your internet address, as with any web visit. It never updates itself. Type `/enhance updates off` to stop the check.
- It runs with the same access to your computer that Claude Code has. You can read [every step Claude follows](INSTALL.md) and [the code](superprompt-bar/hooks/register.tsx) first.
- Its helper can search your saved Claude notes and the text files in the folder you're working in. What it finds becomes part of your Claude chat.

## Use it

- **`/enhance your request`** shows you the rewritten prompt and sends it right away. You can't edit it first.
- **Enhance draft**, a button above the message box, rewrites what you've typed so you can edit it before you send it.
- **Enhance on send** is off until you press its button or type `/enhance on`. While it's on, pressing send rewrites any message of three words or more and sends the new version. It leaves most scripts and automatic jobs alone, but not all of them. Once you press send, don't count on being able to stop the rewrite; type `/enhance off` to turn it off.

If you paste something long, like an error log or code, it goes along word for word under the rewrite.

Each rewrite uses some of your own Claude usage.

## Other ways

- **Install by hand:** download [Enhance-0.4.4.zip](Enhance-0.4.4.zip) and open the README inside. You need Claude Code 2.1.287 or later.
- **Update:** Enhance tells you once when there's a new version. Press **Get it**, then Enter, and Claude asks before it changes anything. Or paste the install line again any time. Your on or off choice is kept.
- **Remove:** tell Claude "Remove Enhance by following the INSTALL.md at https://github.com/autominds-llc/enhance-for-claude-code".

Made by AutoMinds LLC, free under the [MIT license](LICENSE).
