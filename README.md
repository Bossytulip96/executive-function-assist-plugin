# Executive Function Assist

Version 0.2.1. MIT license. A plugin for the Claude desktop app (its Code tab) on Windows 11,
**for ADHD and executive dysfunction**.

## What it is

You hand Claude the things you do not want to do, would put off, or that push you into executive
dysfunction. Claude then works with you in a way you can actually read and follow: one line answers,
one question at a time, one step at a time, plain words. Small, clear asks are just done, unless they
cannot be undone. Anything bigger starts with a short plan that you agree to once.

It has five parts. All of them are on from the moment it is set up, and you type nothing for them:

1. **Nine working rules** (`rules/RULES.md`). Claude gets them at the start of every session.
2. **What matters most to you, and when you work.** Setup asks a few short questions. You can skip each one.
3. **One list for each project.** Claude keeps it by itself: what is left, what is done, where you stopped.
4. **"Where were we".** Say it when you come back or lose your place, and you get a short numbered list.
5. **A weekly memory update.** Once a week, in the background, Claude corrects old facts in its own memory
   notes and merges repeats. A copy is kept first.

## Who it is for

- People with ADHD or executive dysfunction who use the Claude desktop app.
- People trying AI for the first time: setup is one file to double-click, with no commands to type.

## Which Claude model

Use Opus. The nine rules were tested on 2026-12-13 in a small test with made-up tasks: 32 checks, graded by a Claude
that did not see which model it was. Only the rules were handed over, not the whole plugin. Claude Opus 5.5 passed
94 percent of the checks on medium effort and 100 percent on extra effort (two rounds each). Claude Sonnet 5.5 on high
effort passed 78 percent (one round): it looked things up and added things nobody had asked for. Claude Fable 5.2 was
checked only with nearly the same rules in another setup, not with this plugin. Claude Haiku was not tested.

## Turn it off and on

Send one of these as a message on its own (upper or lower case, "please", "hey" and forms like "turn executive
function assist off" are fine):

| To | Send |
| --- | --- |
| Turn it off for this session | `stop executive function assist` (or `executive function assist off`) |
| Turn it back on | `start executive function assist` (or `executive function assist on`) |

Off lasts for that session only, and it silences all five parts. One thing goes on: a weekly memory update that a helper
is already doing in the background when you turn it off finishes by itself. Every new session starts with it on.

## Set it up

Open **Executive Function Assist Guide for Claude.html** and follow it. In short:

1. Unblock the zip file (right-click it, Properties, tick Unblock, OK), then Extract All.
2. Double-click **Executive Function Assist Setup for Claude** and answer the questions. Enter skips one.
3. If the Claude app is open, close it fully (File, Exit). Then open it again.
4. Start a new session in Code and send: `What are your working rules?` If the answer starts with
   "I follow the nine Executive Function Assist rules", it is working.

**Executive Function Assist Check for Claude** says whether everything is in place. **Executive
Function Assist Remove for Claude** takes the plugin's lines out of Claude's settings file again:
type `yes` and press Enter (small or capital letters both work).

**From 0.1.0:** run the new setup over it. It replaces the old program and the old lines, and it keeps your files.
An older setup over a newer version asks first.

The setup needs Node.js 18 or later (free, from nodejs.org). The plugin has no other dependencies.

How the release zip is built (no folder prefix, so after Extract All the files are directly in the
folder that opens): `git archive --format=zip -o executive-function-assist-<version>.zip HEAD`

## Your files

Everything is in `%USERPROFILE%\.executive-function-assist`, on your own computer:

| Place | What it is |
| --- | --- |
| `about-you.md` | Your answers. Change them any time. `Weekly memory update: no` turns part 5 off. |
| `projects\` | One small list per project. `projects\finished\` holds the ones that were done more than a month ago. |
| `memory-copies\<date>\` | Claude's memory folder as it was before each weekly update. The last eight per project stay. `memory-copies\merged\` holds each file that was merged away, word for word as it was before; nothing is ever removed there. |
| `memory-update\` | When each project had its last good update. |
| `claude-settings-copies\` | Claude's settings file as it was before each change by Setup or Remove. |
| `program\`, `sessions\`, `setup.log`, `added-lines.json` | The program, the sessions where you turned it off, what setup did, and which allow lines it added. |

## How it works

- `scripts/hook.js` is the only program that runs in a session. It never stops a session: when something goes
  wrong it prints nothing.
  - At every kind of session start (a new, resumed, cleared, compacted or forked session) it runs three times
    side by side: the rules with your answers, the project lists, and the weekly memory update when it is due.
    The Claude app shows a hook's text only as a short preview once one command prints more than 10,000
    characters, so each stays under 9,000. Of the lists, only the newest is given whole; the others are named
    with how many things are left.
  - On each message it looks for the on and off phrases and for "where were we". The off phrase writes a small
    file for that session in `sessions`. The file stays until the on phrase is sent in that session; nothing
    deletes it by age. If it cannot be removed, Claude says so in one plain sentence instead of saying the
    rules are on.
- **The lists** are written by Claude with its own file tools. The hook only reads them, and moves a finished one
  away after a month, so it can never damage a list. `rules/RULES.md` shows how a list looks, and tells Claude to
  read it again right before a change and to edit only the lines that are different, because another session can
  have the same list open.
- **The weekly memory update** is for the notes the Claude app keeps by itself for each project
  (`~/.claude/projects/<project>/memory/`). The first one comes a week after a project is first seen.
  1. When seven days have passed since the last good one, the session start copies the whole folder and checks
     every file of the copy. No copy (also when the folder is far too big for one), no update.
  2. Claude gets the steps and has a helper do them in the background. You are not asked and not told.
  3. At the end the helper writes a small file. The next message makes the hook look at the result (the index
     must match the files), put each merged file, as it was before, in `memory-copies\merged` for good, take what is
     left of it out of the memory folder and record the good run. A command does the same, but then the app could ask you for permission every week:
     `node scripts/hook.js memory-done <project> <run>`
  4. A run that was not finished is due again the next day. Only after more than three weeks with sessions and
     no good run do you get one line about it.
  - Two sessions at the same moment cannot both do it: the first one that makes the file of that day has it. Every run
    has its own number, so a helper that ends after a newer run has started cannot finish that one.
- **With Continuum** (its sister plugin, a notes folder) on the same computer: from 0.9.0 on, Continuum does its own
  weekly memory update, so this plugin leaves it to Continuum. With an older one, or when it is switched off
  there, this plugin does it. The rules are the same in both; your own notes win where they differ.
- `scripts/setup.js` is the guided setup, Check and Remove. It copies the program to `program` and adds to
  Claude's own settings file (`%USERPROFILE%\.claude\settings.json`):
  - four hook lines;
  - three lines that let Claude write without the app asking each time, in this folder only: the lists
    (`Edit(~/.executive-function-assist/projects/**)`), your answers (`.../about-you.md`) and the note that ends a
    memory update (`.../memory-update/*/done-*.md`). Nothing wider, and not the program folder.

  A dated copy of that file is kept first, and nothing else in it changes. It is read again right before it is replaced,
  and only one Setup or Remove runs at a time. Remove takes out only the allow lines that Setup added. Setup, Check and Remove treat a hook
  line as theirs only when it runs exactly the program copy's `scripts\hook.js`, so another program's hook lines
  are never touched.
- Plugin route: `.claude-plugin/` and `hooks/hooks.json` also make the folder a normal Claude Code plugin. A plugin
  cannot add the three allow lines, so the app may ask you when Claude writes a list. Use one route or the
  other, not both, or the rules load twice.

## What is ready today

- The five parts, the on and off phrases, the guided Setup, Check and Remove, the guide.
- `node test/run-tests.js` runs all the checks in a throwaway folder (it never touches your real settings).

## What has been tested

- On one Windows 11 laptop with Smart App Control on, in the Claude desktop app, with 0.1.0: setup, Check,
  the rules arriving in a new session, the off and on phrases, Remove, and the downloaded-zip path with
  Unblock. The button names in the guide were checked on that laptop.
- On a Windows 11 laptop, in the Claude desktop app (app mode Manual), with 0.2.0: setup with its questions, the
  update from 0.1.0, Check, Remove, the off and on phrases, Claude writing a project list without the app asking,
  "where were we", and a whole weekly memory update by a helper.
- With 0.2.1: the nine rules alone, with made-up tasks, on Claude Opus 5.5 and Claude Sonnet 5.5 (see Which
  Claude model).
- On a Windows 11 laptop, in the Claude desktop app with Claude Opus 5.5 on extra effort, with 0.2.1 and Continuum on
  the same laptop: the update from 0.2.0, Check, the nine rules in a new session, a small ask that was just done, and
  something about the person that was talked about without writing a note. Remove, the off and on phrases and the weekly
  memory update were not run again in the app; their program files are the same as in 0.2.0.

## What is not tested yet

- Windows 10.
- Other operating systems.
- Installing through a plugin marketplace.

## License

MIT, copyright Executive Function Assist contributors. See `LICENSE`.
