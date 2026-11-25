'use strict';
// Double-click setup for the Claude desktop app on Windows 11, and its Check and Remove.
//   "Executive Function Assist Setup for Claude.cmd"  -> node setup.js
//   "Executive Function Assist Check for Claude.cmd"  -> node setup.js --check
//   "Executive Function Assist Remove for Claude.cmd" -> node setup.js --remove
// Setup copies the program to %USERPROFILE%\.executive-function-assist\program and adds the hook lines to the
// "hooks" part of Claude's own settings file (CLAUDE_CONFIG_DIR\settings.json, else %USERPROFILE%\.claude\settings.json),
// with the full path of node.exe and of the hook script. Every other line in that file stays as it was, and a
// dated copy of the file is kept first. Remove takes out only those hook lines. Check changes nothing.
// Any failure is one plain sentence plus where the log file is; never a stack trace.
// Tests point USERPROFILE, CLAUDE_CONFIG_DIR and EFA_HOME at a temporary folder (test/run-tests.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const NAME = 'Executive Function Assist';
const SOURCE = path.resolve(__dirname, '..');
const profile = () => process.env.USERPROFILE || os.homedir();
const home = () => process.env.EFA_HOME || path.join(profile(), '.executive-function-assist');
const program = () => path.join(home(), 'program');
const logFile = () => path.join(home(), 'setup.log');
const settingsFile = () => path.join(path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(profile(), '.claude')), 'settings.json');
const slash = p => String(p).split(path.sep).join('/');
const plain = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const say = (...lines) => lines.forEach(l => process.stdout.write(l + '\n'));
// What the program copy needs at run time; never .git or the tests.
const KEEP = ['.claude-plugin', 'hooks', 'rules', 'scripts', 'README.md', 'LICENSE', 'Executive Function Assist Guide for Claude.html', 'GUIDE-CLAUDE.md'];
const PARTS = require('./hook').PARTS;

// The steps left after setup, in the words of the Claude desktop app on Windows 11. GUIDE-CLAUDE.md quotes them.
const STEPS = [
  'If the Claude app is open, close it fully: click the button with three lines at the very top left corner of the Claude window, click File, then click Exit. (Use Exit, not the X in the corner.) Then open the Claude app again. If it was not open, just open it.',
  'At the top left of the Claude window there are two small pictures side by side. Click the one that looks like </> . That one is Code.',
  'Click + New at the top of the list on the left to start a new session.',
  'Type this and send it: What are your working rules? If the answer talks about the Executive Function Assist rules, it is working.'
];

function log(text) {
  try {
    fs.mkdirSync(home(), { recursive: true });
    fs.appendFileSync(logFile(), new Date().toISOString() + ' ' + String(text).replace(/\r?\n/g, '\n    ') + '\n', 'utf8');
  } catch (_) { /* the log is a help, never a reason to fail */ }
}
class Plain extends Error {}
const fail = (text, detail) => { throw Object.assign(new Plain(text), { detail }); };

// ---- Claude's settings file ----
function read(file) {
  if (!fs.existsSync(file)) return {};
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '').trim() || '{}'); } catch (_) { data = null; }
  if (!plain(data) || (data.hooks !== undefined && !plain(data.hooks))) {
    fail('Claude\'s settings file could not be read (it is not in the form Claude uses), so it was left alone', file);
  }
  return data;
}
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  fs.renameSync(tmp, file);
}
// The computer's own local date and time, YYYYMMDD-HHMMSS, so the copy's name shows the date the person sees.
function localStamp(d = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
}
function keepCopy(file) {
  const dir = path.join(home(), 'claude-settings-copies');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = localStamp();
  let copy = path.join(dir, 'settings-' + stamp + '.json');
  for (let n = 2; fs.existsSync(copy); n++) copy = path.join(dir, 'settings-' + stamp + '-' + n + '.json');
  fs.copyFileSync(file, copy);
  return copy;
}
// A hook line is ours only when it runs exactly the managed hook script, program()/scripts/hook.js. The full paths are
// compared after normalizing (case-insensitive on Windows); a path that only contains the name is someone else's.
function target(h) {
  if (!plain(h)) return '';
  if (Array.isArray(h.args) && typeof h.args[0] === 'string') return slash(h.args[0]);
  const m = typeof h.command === 'string' && h.command.match(/"([^"]+\.js)"|(\S+\.js)/);
  return m ? slash(m[1] || m[2]) : '';
}
const norm = p => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
const managed = () => [norm(path.join(program(), 'scripts', 'hook.js'))];
const ours = h => {
  const t = target(h);
  return Boolean(t) && managed().includes(norm(t));
};
// The hook lines for this computer: full path of node.exe and of the program copy's hook script.
function generated(root = program(), nodePath = process.execPath) {
  const script = slash(path.join(root, 'scripts', 'hook.js'));
  const line = args => ({ type: 'command', command: nodePath, args: [script, ...args], timeout: 10 });
  return {
    // No matcher: the rules go out at every kind of session start, a forked session included. Lines written by the
    // earlier form (with a matcher) are still ours: Check calls them not current, Setup replaces them, Remove takes them out.
    SessionStart: [{ hooks: Array.from({ length: PARTS }, (_, i) => line(['session-start', String(i + 1)])) }],
    UserPromptSubmit: [{ hooks: [line(['prompt'])] }]
  };
}
function without(hooks) {
  const out = {};
  for (const [event, groups] of Object.entries(hooks || {})) {
    if (!Array.isArray(groups)) { out[event] = groups; continue; }
    const kept = groups.map(g => plain(g) && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter(h => !ours(h)) } : g)
      .filter(g => !plain(g) || !Array.isArray(g.hooks) || g.hooks.length);
    if (kept.length) out[event] = kept;
  }
  return out;
}
const handlers = hooks => Object.entries(hooks || {}).flatMap(([event, gs]) => (Array.isArray(gs) ? gs : [])
  .flatMap(g => plain(g) && Array.isArray(g.hooks) ? g.hooks.map(h => ({ event, matcher: g.matcher || '', h })) : []));
const mine = hooks => handlers(hooks).filter(x => ours(x.h)).map(x => JSON.stringify([x.event, x.matcher, x.h])).sort();

function install(file = settingsFile()) {
  const data = read(file);
  const fresh = generated();
  if (JSON.stringify(mine(data.hooks)) === JSON.stringify(mine(fresh))) return { changed: false, copy: null };
  const hooks = without(data.hooks);
  for (const [event, groups] of Object.entries(fresh)) hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...groups];
  const copy = fs.existsSync(file) ? keepCopy(file) : null;
  write(file, { ...data, hooks });
  return { changed: true, copy };
}
function uninstall(file = settingsFile()) {
  if (!fs.existsSync(file)) return { removed: false, copy: null };
  const data = read(file);
  if (!mine(data.hooks).length) return { removed: false, copy: null };
  const copy = keepCopy(file);
  const hooks = without(data.hooks);
  const next = { ...data, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  write(file, next);
  return { removed: true, copy };
}

// ---- the program copy ----
function copyProgram() {
  const dest = program();
  if (path.resolve(dest).toLowerCase() === SOURCE.toLowerCase()) return false;
  if (fs.existsSync(dest) && fs.readdirSync(dest).length && !fs.existsSync(path.join(dest, 'scripts', 'hook.js'))) {
    fail('The folder ' + dest + ' already holds other files, so the program was not copied there');
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(SOURCE).filter(n => KEEP.includes(n) || /\.cmd$/i.test(n))) {
    fs.cpSync(path.join(SOURCE, name), path.join(dest, name), { recursive: true, force: true });
  }
  return true;
}

// ---- the check: what is missing, each with the one thing to do ----
function problems() {
  const todo = [];
  const again = 'Double-click "' + NAME + ' Setup for Claude" again.';
  if (Number(process.versions.node.split('.')[0]) < 18) todo.push('Node.js is too old. Install the version marked LTS from nodejs.org, then run setup again.');
  let data;
  try { data = read(settingsFile()); } catch (e) {
    todo.push('Claude\'s settings file could not be read, so the hook lines could not be checked. Send the file setup.log from ' + home() + ' to whoever gave you ' + NAME + '.');
    return todo;
  }
  const found = handlers(data.hooks).filter(x => ours(x.h));
  const want = mine(generated());
  if (!found.length) { todo.push('Claude\'s settings file does not have the ' + NAME + ' hook lines. ' + again); return todo; }
  const broken = found.filter(x => !fs.existsSync(x.h.command) || !fs.existsSync(target(x.h)));
  if (broken.length) todo.push('Some ' + NAME + ' hook lines point at a program or a folder that is no longer there. ' + again);
  else if (JSON.stringify(found.map(x => JSON.stringify([x.event, x.matcher, x.h])).sort()) !== JSON.stringify(want)) {
    todo.push('The ' + NAME + ' hook lines in Claude\'s settings file are not complete or not current. ' + again);
  }
  if (!broken.length) {
    const h = found.find(x => x.event === 'SessionStart');
    const r = h && spawnSync(h.h.command, h.h.args, { input: JSON.stringify({ session_id: 'check', hook_event_name: 'SessionStart', source: 'startup' }),
      encoding: 'utf8', timeout: 15000, windowsHide: true, env: { ...process.env, EFA_HOME: path.join(os.tmpdir(), 'efa-check-' + process.pid) } });
    let ok = false;
    try { ok = /Working rules, part 1 of/.test(JSON.parse(r.stdout).hookSpecificOutput.additionalContext); } catch (_) { ok = false; }
    log('check ran the hook: exit ' + (r && r.status) + ' ok ' + ok);
    if (!ok) todo.push('The hook script did not give back the rules when it was tried. ' + again);
  }
  return todo;
}

// ---- answers from the keyboard, or line by line from a pipe (tests) ----
function reader() {
  const queue = []; const waiting = []; let ended = false;
  const tty = Boolean(process.stdin.isTTY);
  const rl = require('readline').createInterface({ input: process.stdin, terminal: false });
  rl.on('line', line => { if (waiting.length) waiting.shift()(line); else queue.push(line); });
  rl.on('close', () => { ended = true; while (waiting.length) waiting.shift()(null); });
  async function ask(question) {
    process.stdout.write('\n' + question + ' ');
    let line = queue.length ? queue.shift() : ended ? null : await new Promise(resolve => waiting.push(resolve));
    if (line === null) { process.stdout.write('\n'); throw Object.assign(new Error('no more answers'), { plain: 'The window was closed before the question was answered' }); }
    line = line.trim();
    if (!tty) process.stdout.write(line + '\n');
    return line;
  }
  return { ask, close: () => rl.close() };
}
const yes = (answer, byDefault) => answer === '' ? byDefault : /^y(es)?$/i.test(answer);

async function setupFlow(ask) {
  say('This sets up ' + NAME + ' for the Claude app (its Code tab): 48 working rules that Claude reads at the start of every session.',
    'It changes two places only:',
    '  1. It copies the program to ' + program(),
    '  2. It adds ' + NAME + '\'s hook lines to Claude\'s own settings file, ' + settingsFile(),
    '     Nothing else in that file changes, and a copy of the file as it was is kept first.',
    'It is on in every session from then on. In a session, say "stop executive function assist" to turn it off, and "start executive function assist" to turn it back on.');
  if (!yes(await ask('Go ahead? (Y/n)'), true)) { say('Nothing was changed.'); return; }
  say('');
  say(copyProgram() ? 'Copying the program to ' + program() + ' ...' : 'The program is already in ' + program() + '.');
  say('Adding the hook lines to Claude\'s settings file ...');
  const result = install();
  log('install: changed ' + result.changed + ', copy ' + result.copy);
  say('Checking the result ...');
  const todo = problems();
  if (todo.length) fail('The check after setup found a problem: ' + todo[0], todo.join('\n'));
  say('', 'Done. ' + NAME + ' is set up:', '  Program folder: ' + program(), '  Claude\'s settings file: ' + settingsFile() + (result.changed ? '' : ' (it already had the hook lines)'),
    ...(result.copy ? ['  Copy of it as it was: ' + result.copy] : []),
    '', STEPS.length + ' steps are left, in the Claude app:', ...STEPS.map((s, i) => '  ' + (i + 1) + '. ' + s),
    '', 'The guide is here: ' + path.join(program(), NAME + ' Guide for Claude.html'));
}
async function checkFlow() {
  const todo = problems();
  if (!todo.length) { say('Everything is in place.'); return; }
  say('Not everything is in place yet:', ...todo.map(t => '  - ' + t));
}
async function removeFlow(ask) {
  say('This removes only ' + NAME + '\'s hook lines from Claude\'s settings file, so the Claude app stops using the rules.',
    'Everything else in that file stays as it is, and a copy of the file is kept first.',
    'The program folder ' + program() + ' stays; you can delete it yourself afterwards.');
  if (!/^yes$/i.test(await ask('Type yes to remove (small or capital letters both work), or just press Enter to stop:'))) { say('Nothing was changed.'); return; }
  const result = uninstall();
  log('uninstall: removed ' + result.removed + ', copy ' + result.copy);
  say(result.removed ? 'Done. The Claude app will no longer use ' + NAME + '. Quit the Claude app and open it again. Copy of the settings file as it was: ' + result.copy
    : 'There were no ' + NAME + ' hook lines to remove. Nothing was changed.');
}
async function main() {
  const args = process.argv.slice(2);
  const input = reader();
  try {
    if (args.includes('--check')) await checkFlow();
    else if (args.includes('--remove')) await removeFlow(input.ask);
    else await setupFlow(input.ask);
  } catch (e) {
    log('failure: ' + (e.plain || e.message) + '\n' + (e.detail || '') + '\n' + (e.stack || ''));
    say('', 'Something did not work: ' + (e instanceof Plain ? e.message : e.plain || 'an unexpected error') + '.',
      'Nothing else was changed after that point. The technical details are in ' + logFile());
    process.exitCode = 1;
  } finally { input.close(); }
}
if (require.main === module) main();
module.exports = { install, uninstall, problems, generated, ours, settingsFile, program, home, localStamp, STEPS, KEEP };
