'use strict';
// The one hook script. No dependencies. It never blocks a session: any failure prints nothing and exits 0.
//
//   node hook.js session-start <part>   SessionStart: prints one part of the rules (part 1, 2 or 3).
//   node hook.js prompt                 UserPromptSubmit: notices the on and off phrases.
//
// Why parts: the Claude app shows a hook's text only as a short preview once it passes 10,000 characters,
// so the rules are cut at rule boundaries into parts of at most LIMIT characters, one hook line per part.
// On and off: the off phrase writes a small file for that session; while it exists, every part says the
// rules are off. An off-file is never deleted by age: it stays until the on phrase is said in that session.
// The rules are still printed at every kind of session start (also after the app compacts a session, and in a
// forked session), so the on phrase can bring them back without printing them again.
const fs = require('fs');
const os = require('os');
const path = require('path');

const PARTS = 3;          // hook lines registered for SessionStart (hooks/hooks.json and setup.js)
const LIMIT = 9000;       // characters per part, under the app's 10,000
const NAME = 'Executive Function Assist';
const OFF_PHRASE = 'stop executive function assist';
const ON_PHRASE = 'start executive function assist';
const OFF = ['stop executive function assist', 'executive function assist off', 'turn off executive function assist'];
const ON = ['start executive function assist', 'executive function assist on', 'turn on executive function assist'];
const RULES = path.join(__dirname, '..', 'rules', 'RULES.md');

const home = () => process.env.EFA_HOME || path.join(process.env.USERPROFILE || os.homedir(), '.executive-function-assist');
const stateFile = id => path.join(home(), 'sessions', String(id || 'unknown').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) + '.off');
const isOff = id => { try { return fs.existsSync(stateFile(id)); } catch (_) { return false; } };

// The message as plain words: letters only, lower case, "please" and "now" at either end dropped.
function words(text) {
  let w = String(text || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  for (let again = true; again;) {
    const before = w;
    w = w.replace(/^(please|now)\s+/, '').replace(/\s+(please|now)$/, '');
    again = w !== before;
  }
  return w;
}
const phrase = text => { const w = words(text); return OFF.includes(w) ? 'off' : ON.includes(w) ? 'on' : null; };

// Cut the rules into parts at blank lines, never inside a rule.
function parts(text = fs.readFileSync(RULES, 'utf8').replace(/\r\n?/g, '\n').trim()) {
  const blocks = text.split(/\n(?=\*\*\d+\. |## )/);
  const out = [];
  let cur = '';
  for (const b of blocks) {
    if (cur && (cur.length + 1 + b.length) > LIMIT) { out.push(cur.trim()); cur = ''; }
    cur += (cur ? '\n' : '') + b;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function header(n, total, off) {
  const lines = ['[' + NAME + '] Working rules, part ' + n + ' of ' + total + '.'];
  if (off) {
    lines.push('STATUS: OFF for this session. The person said "' + OFF_PHRASE + '". Do not follow these rules now; ' +
      'answer in your normal way. They apply again when the person says "' + ON_PHRASE + '".');
  } else if (n === 1) {
    lines.push('STATUS: ON. Follow every rule in all ' + total + ' parts in every reply of this session. "I" in the rules is you, the AI; "you" is the person.',
      'If the person says "' + OFF_PHRASE + '" (or "' + OFF[1] + '"), stop following the rules for this session and confirm in one line. ' +
      'If they say "' + ON_PHRASE + '" (or "' + ON[1] + '"), follow them again and confirm in one line.');
  } else {
    lines.push('STATUS: ON. This part continues the rules from part 1.');
  }
  return lines.join('\n');
}

function sessionStart(n, input) {
  const all = parts();
  if (!(n >= 1 && n <= PARTS)) return null;
  // More parts than hook lines would be lost, so the last hook line carries what is left (a test keeps this from happening).
  const mine = n < PARTS ? all[n - 1] : all.slice(PARTS - 1).join('\n\n');
  if (!mine) return null;
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: header(n, all.length, isOff(input.session_id)) + '\n\n' + mine } };
}

function prompt(input) {
  const said = phrase(input.prompt);
  if (!said) return null;
  const file = stateFile(input.session_id);
  if (said === 'off') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, new Date().toISOString() + '\n');
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext:
      '[' + NAME + '] The person turned the working rules OFF for this session. From now on answer in your normal way, ' +
      'not by the ' + NAME + ' rules. Confirm in one line that they are off and that "' + ON_PHRASE + '" turns them back on.' } };
  }
  try { fs.rmSync(file, { force: true }); } catch (_) { /* checked just below */ }
  // Report ON only when the off-file is really gone; otherwise every later session start would still say OFF.
  if (isOff(input.session_id)) {
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext:
      '[' + NAME + '] The person asked to turn the working rules back on, but the file that marks this session as off (' + file +
      ') could not be deleted, so the rules are still OFF for this session. Tell the person so in one plain sentence. ' +
      'Do not say the rules are on, and keep answering in your normal way.' } };
  }
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext:
    '[' + NAME + '] The person turned the working rules back ON for this session. Follow every rule given at the start of this ' +
    'session (all parts of "' + NAME + '] Working rules") again from this reply on, even where a part said they were off. ' +
    'Confirm in one line that they are on.' } };
}

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}') || {}; } catch (_) { return {}; }
}

if (require.main === module) {
  try {
    const [mode, part] = process.argv.slice(2);
    const input = readStdin();
    const out = mode === 'session-start' ? sessionStart(Number(part || 1), input) : mode === 'prompt' ? prompt(input) : null;
    if (out) process.stdout.write(JSON.stringify(out) + '\n');
  } catch (_) { /* never block a session */ }
  process.exitCode = 0;
}
module.exports = { parts, phrase, words, sessionStart, prompt, header, stateFile, PARTS, LIMIT, OFF, ON, OFF_PHRASE, ON_PHRASE, RULES };
