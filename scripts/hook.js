'use strict';
// The one script the hook lines run. No dependencies. It never blocks a session: any failure prints nothing and exits 0.
//
//   node hook.js session-start rules    SessionStart: the nine rules, and what the person said about themselves.
//   node hook.js session-start lists    SessionStart: the saved project lists.
//   node hook.js session-start memory   SessionStart: the weekly memory update when it is due; also puts old finished lists away.
//   node hook.js prompt                 UserPromptSubmit: the on and off phrases, "where were we", and the end of a memory update.
//   node hook.js memory-done <project> <run>  records a finished memory update by hand (Claude writes a small file instead).
//
// Why three lines at session start: the Claude app shows a hook's text only as a short preview once one command prints
// more than 10,000 characters. Each line has its own 10,000, and the app runs them side by side.
// On and off: the off phrase writes a small file for that session; while it exists, the rules are marked off and every
// other part is silent. An off-file is never deleted by age: it stays until the on phrase is said in that session.
// The rules are still printed at every kind of session start (also after the app compacts a session, and in a
// forked session), so the on phrase can bring them back without printing them again.
const fs = require('fs');
const path = require('path');
const C = require('./common');
const about = require('./about');
const lists = require('./lists');
const memory = require('./memory');

const { NAME, home } = C;
const LIMIT = 9000;       // characters of one output, under the app's 10,000
const START = ['rules', 'lists', 'memory'];   // the hook lines for SessionStart (hooks/hooks.json and setup.js)
const OFF_PHRASE = 'stop executive function assist';
const ON_PHRASE = 'start executive function assist';
// The same in a person's own words, as a message on its own: "hey, turn executive function assist off please".
const PLUGIN = '(?:the )?executive function assist(?: plugin| rules)?';
const OFF = new RegExp('^(?:(?:stop|pause|disable|turn off|switch off) ' + PLUGIN + '|(?:turn|switch) ' + PLUGIN + ' off|' + PLUGIN + ' off)$');
const ON = new RegExp('^(?:(?:start|resume|enable|turn on|turn back on|switch on|switch back on) ' + PLUGIN + '|(?:turn|switch) ' + PLUGIN + ' (?:back )?on|' + PLUGIN + ' (?:back )?on)$');
const RUNNING = 'Start no weekly memory update; one that a helper is already doing in the background finishes by itself.';
const RULES = path.join(__dirname, '..', 'rules', 'RULES.md');

const stateFile = id => path.join(home(), 'sessions', String(id || 'unknown').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) + '.off');
const isOff = id => { try { return fs.existsSync(stateFile(id)); } catch (_) { return false; } };

// The message as plain words: letters only, lower case, small words of politeness at either end dropped.
function words(text) {
  let w = String(text || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  for (let again = true; again;) {
    const before = w;
    w = w.replace(/^(please|now|hey|hi|hello|ok|okay|so|and|claude|can you|could you|just)\s+/, '').replace(/\s+(please|now|again|for now|for this session|thanks|thank you|claude)$/, '');
    again = w !== before;
  }
  return w;
}
const phrase = text => { const w = words(text); return OFF.test(w) ? 'off' : ON.test(w) ? 'on' : null; };

// The rules as they are in rules/RULES.md, with the real folder in place of the general one.
const rules = () => fs.readFileSync(RULES, 'utf8').replace(/\r\n?/g, '\n').trim().split('%USERPROFILE%\\' + C.FOLDER).join(home());

// Only this plugin can switch, so Claude never says that a switch happened when the plugin did not say so.
const switching = (word, send) => 'The rules are ' + word + ' only when a status text of this plugin says so: it starts with "[' + NAME + '] The person turned the working rules ' +
  word + '" and comes with the person\'s message. Then confirm it in one line. When the person wants that and no such text came, nothing was switched: ' +
  'say so in one line, and that this has to be sent as a message on its own: ' + send;
function header(off) {
  if (off) {
    return '[' + NAME + '] Working rules.\nSTATUS: OFF for this session, because the person asked for that. Do not follow these rules now; ' +
      'answer in your normal way, and leave the project lists alone. ' + RUNNING + '\n' + switching('back ON', ON_PHRASE);
  }
  return '[' + NAME + '] Working rules.\nSTATUS: ON. Follow every rule in every reply of this session. "I" in the rules is you, the AI; "you" is the person.\n' +
    switching('OFF', OFF_PHRASE);
}
const withContinuum = input => attempt(() => memory.continuum(input)) ? 'Continuum is on this computer too. These are the same rules as in its notes folder; where the person\'s own notes say something different, the notes win.' : '';
// A part that fails leaves its text out; the others still go out.
const attempt = fn => { try { return fn() || ''; } catch (_) { return ''; } };
const said = (event, text) => text ? { hookSpecificOutput: { hookEventName: event, additionalContext: text.length > LIMIT ? text.slice(0, LIMIT - 20) + '\n(cut here)' : text } } : null;

function sessionStart(part, input) {
  // 0.1.0 wrote its three hook lines with numbers. A Claude app that still has those open gets the same three parts.
  const which = { 1: 'rules', 2: 'lists', 3: 'memory' }[part] || part;
  const off = isOff(input.session_id);
  if (which === 'rules') {
    return said('SessionStart', [header(off), off ? '' : withContinuum(input), rules(), off ? '' : attempt(about.forClaude)].filter(Boolean).join('\n\n'));
  }
  if (off) return null;
  if (which === 'lists') return said('SessionStart', attempt(() => '[' + NAME + '] ' + (lists.atStart() || '')).replace(/^\[[^\]]*\] $/, ''));
  if (which === 'memory') {
    attempt(() => { lists.tidy(); });
    const text = attempt(() => memory.atStart(input));
    return said('SessionStart', text && '[' + NAME + '] ' + text);
  }
  return null;
}

function prompt(input) {
  const turn = phrase(input.prompt);
  const file = stateFile(input.session_id);
  const say = text => said('UserPromptSubmit', text && '[' + NAME + '] ' + text);
  if (!turn) {
    if (isOff(input.session_id)) return null;
    return say([lists.asksPlace(input.prompt) ? attempt(() => lists.place(input.prompt)) : '', ...(attempt(() => memory.finishAll(input)) || [])].filter(Boolean).join('\n\n'));
  }
  if (turn === 'off') {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, new Date().toISOString() + '\n');
    } catch (_) { /* checked just below */ }
    if (!isOff(input.session_id)) {
      return say('The person asked to turn the working rules off, but the file that marks this session as off (' + file +
        ') could not be written, so the rules are still ON for this session. Tell the person so in one plain sentence. ' +
        'Do not say the rules are off, and keep following them.');
    }
    return say('The person turned the working rules OFF for this session. From now on answer in your normal way, ' +
      'not by the ' + NAME + ' rules, and leave the project lists alone. ' + RUNNING + ' ' +
      'Confirm in one line that they are off and that "' + ON_PHRASE + '" turns them back on.');
  }
  try { fs.rmSync(file, { force: true }); } catch (_) { /* checked just below */ }
  // Report ON only when the off-file is really gone; otherwise every later session start would still say OFF.
  if (isOff(input.session_id)) {
    return say('The person asked to turn the working rules back on, but the file that marks this session as off (' + file +
      ') could not be deleted, so the rules are still OFF for this session. Tell the person so in one plain sentence. ' +
      'Do not say the rules are on, and keep answering in your normal way.');
  }
  return say(['The person turned the working rules back ON for this session. Follow every rule given at the start of this ' +
    'session ("' + NAME + '] Working rules") again from this reply on, even where it said they were off. ' +
    'Confirm in one line that they are on.', withContinuum(input), attempt(about.forClaude), attempt(lists.atStart)].filter(Boolean).join('\n\n')); // a start while it was off left these out
}

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}') || {}; } catch (_) { return {}; }
}

if (require.main === module) {
  try {
    const [mode, part, run] = process.argv.slice(2);
    if (mode === 'memory-done') {
      const r = memory.doneByCommand(part, run);
      process.stdout.write(r.text + '\n');
    } else {
      const input = readStdin();
      const out = mode === 'session-start' ? sessionStart(part || 'rules', input) : mode === 'prompt' ? prompt(input) : null;
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    }
  } catch (_) { /* never block a session */ }
  process.exitCode = 0;
}
module.exports = { phrase, words, rules, sessionStart, prompt, header, stateFile, START, LIMIT, OFF_PHRASE, ON_PHRASE, RULES };
