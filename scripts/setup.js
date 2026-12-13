'use strict';
// Double-click setup for the Claude desktop app on Windows 11, and its Check and Remove.
//   "Executive Function Assist Setup for Claude.cmd"  -> node setup.js
//   "Executive Function Assist Check for Claude.cmd"  -> node setup.js --check
//   "Executive Function Assist Remove for Claude.cmd" -> node setup.js --remove
// Setup asks a few questions (every one can be skipped with Enter; the answers go to about-you.md), copies the program
// to %USERPROFILE%\.executive-function-assist\program and adds to Claude's own settings file (CLAUDE_CONFIG_DIR\settings.json,
// else %USERPROFILE%\.claude\settings.json) the hook lines, with the full path of node.exe and of the hook script, and the
// allow lines: Claude may write the project lists, the answers and the note that ends a memory update, in this plugin's
// folder, without the app asking each time. Every other line in that file stays as it was, and a dated copy of the file is kept first.
// Remove takes out only those lines. Check changes nothing.
// Any failure is one plain sentence plus where the log file is; never a stack trace.
// Tests point USERPROFILE, CLAUDE_CONFIG_DIR and EFA_HOME at a temporary folder (test/run-tests.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const C = require('./common');
const about = require('./about');
const { dir: listsFolder } = require('./lists');
const { continuum } = require('./memory');
const { START } = require('./hook');

const { NAME, home, settingsFile, plain, two, versionIn, older } = C;
const SOURCE = path.resolve(__dirname, '..');
const program = () => path.join(home(), 'program');
const logFile = () => path.join(home(), 'setup.log');
const slash = p => String(p).split(path.sep).join('/');
const say = (...lines) => lines.forEach(l => process.stdout.write(l + '\n'));
// What the program copy needs at run time; never .git or the tests.
const KEEP = ['.claude-plugin', 'hooks', 'rules', 'scripts', 'README.md', 'LICENSE', 'Executive Function Assist Guide for Claude.html', 'GUIDE-CLAUDE.md'];

// The steps left after setup, in the words of the Claude desktop app on Windows 11. GUIDE-CLAUDE.md quotes them.
const STEPS = [
  'If the Claude app is open, close it fully: click the button with three lines at the very top left corner of the Claude window, click File, then click Exit. (Use Exit, not the X in the corner.) Then open the Claude app again. If it was not open, just open it.',
  'At the top left of the Claude window there are two small pictures side by side. Click the one that looks like </> . That one is Code.',
  'Click + New at the top of the list on the left to start a new session.',
  'Type this and send it: What are your working rules? If the answer starts with "I follow the nine Executive Function Assist rules", it is working.'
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
// Why the settings file cannot be used, for setup.log, or ''. Never a piece of the file itself: it can hold keys.
function unusable(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return ('it is not valid JSON ' + (String(e.message).match(/at position \d+(?: \(line \d+ column \d+\))?/) || [''])[0]).trim(); }
  return !plain(data) ? 'it does not hold a list of settings' : data.hooks !== undefined && !plain(data.hooks) ? 'its hooks part has another form'
    : data.permissions !== undefined && !plain(data.permissions) ? 'its permissions part has another form'
      : data.permissions && data.permissions.allow !== undefined && !Array.isArray(data.permissions.allow) ? 'its allow lines are not a list' : '';
}
function parse(text, file) {
  if (text === null) return {};
  const clean = text.replace(/^\uFEFF/, '').trim() || '{}';
  const why = unusable(clean);
  if (why) fail('Claude\'s settings file could not be read (it is not in the form Claude uses), so it was left alone', file + ': ' + why);
  return JSON.parse(clean);
}
const raw = file => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const read = file => parse(raw(file), file);
// Changes the settings file: `make` gets what is in it and gives back what has to be in it, or null for no change. The
// file is read again right before it is replaced. When the app or another program changed it in between, this starts
// over once, from what is in it then; the second time it stops and leaves the file alone.
function change(file, make) {
  for (let n = 0; n < 2; n++) {
    const before = raw(file);
    const next = make(parse(before, file));
    if (!next) return { changed: false, copy: null };
    const copy = before === null ? null : keepCopy(file);
    if (C.writeWhole(file, JSON.stringify(next, null, 2) + '\n', () => raw(file) === before)) return { changed: true, copy };
    if (copy) fs.rmSync(copy, { force: true });
  }
  return fail('Claude\'s settings file was being changed by another program at the same moment, so it was left alone. Close the Claude app and double-click this file again', file);
}
// The computer's own local date and time, YYYYMMDD-HHMMSS, so the copy's name shows the date the person sees.
function localStamp(d = new Date()) {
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
    SessionStart: [{ hooks: START.map(part => line(['session-start', part])) }],
    UserPromptSubmit: [{ hooks: [line(['prompt'])] }]
  };
}
// The allow lines, in the form of the app's own permission rules for its file tools ("Edit(path)": "~/" is the person's
// own folder, "//c/..." a full path; an Edit line covers reading the same place too). Only what Claude has to write: the
// lists, the answers, and the file that ends a memory update. The program folder is left out on purpose, because the app
// runs the script in it.
function allowed() {
  const full = path.resolve(home());
  const base = full === path.resolve(C.profile(), C.FOLDER) ? '~/' + C.FOLDER
    : '/' + (process.platform === 'win32' ? '/' + slash(full).replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase()) : full);
  return ['projects/**', 'about-you.md', 'memory-update/*/done-*.md'].map(p => 'Edit(' + base + '/' + p + ')');
}
const allowList = data => (data.permissions && data.permissions.allow) || [];
const hasAllowed = data => allowed().every(a => allowList(data).includes(a));
// Which allow lines setup itself put in the settings file. A line that was there before is the person's: Remove leaves it.
const addedFile = () => path.join(home(), 'added-lines.json');
const added = () => { const r = C.readJson(addedFile()); return r && Array.isArray(r.allow) ? r.allow : []; };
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
  let ourLines = null;
  const result = change(file, data => {
    const fresh = generated();
    const stale = added().filter(a => !allowed().includes(a));   // lines an earlier version added and this one does not need
    const had = allowList(data).filter(a => !stale.includes(a));
    if (JSON.stringify(mine(data.hooks)) === JSON.stringify(mine(fresh)) && hasAllowed(data) && had.length === allowList(data).length) return null;
    const hooks = without(data.hooks);
    for (const [event, groups] of Object.entries(fresh)) hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...groups];
    const more = allowed().filter(a => !had.includes(a));
    ourLines = allowed().filter(a => more.includes(a) || added().includes(a));
    return { ...data, permissions: { ...data.permissions, allow: [...had, ...more] }, hooks };
  });
  if (result.changed) C.writeWhole(addedFile(), JSON.stringify({ allow: ourLines }, null, 2) + '\n');
  return result;
}
function uninstall(file = settingsFile()) {
  const result = change(file, data => {
    const allow = allowList(data).filter(a => !added().includes(a));
    if (!mine(data.hooks).length && allow.length === allowList(data).length) return null;
    const hooks = without(data.hooks);
    const next = { ...data, hooks };
    if (!Object.keys(hooks).length) delete next.hooks;
    if (allow.length !== allowList(data).length) {
      next.permissions = { ...data.permissions, allow };
      if (!allow.length) delete next.permissions.allow;
      if (!Object.keys(next.permissions).length) delete next.permissions;
    }
    return next;
  });
  if (result.changed) fs.rmSync(addedFile(), { force: true });
  return { removed: result.changed, copy: result.copy };
}
// One Setup or Remove at a time. The lock is a name that Windows itself holds for this program and frees when the program
// ends, also after a crash or when the window is closed, so it can never stay behind. (Only Windows has such names.)
function lock() {
  if (process.platform !== 'win32') return Promise.resolve(() => {});
  const name = '\\\\.\\pipe\\executive-function-assist-' + require('crypto').createHash('sha256').update(norm(settingsFile())).digest('hex').slice(0, 16);
  return new Promise((resolve, reject) => {
    const server = require('net').createServer(c => c.destroy());
    server.on('error', e => e.code === 'EADDRINUSE'
      ? reject(new Plain('Another ' + NAME + ' window is still open, so nothing was changed here. Finish that one first, or close it, and double-click this file again')) : resolve(() => {}));
    server.listen(name, () => resolve(() => server.close()));
  });
}

// ---- the program copy ----
function checkProgramFolder() {
  const dest = program();
  if (fs.existsSync(dest) && fs.readdirSync(dest).length && !fs.existsSync(path.join(dest, 'scripts', 'hook.js'))) {
    fail('The folder ' + dest + ' already holds other files, so the program was not copied there');
  }
}
function copyProgram() {
  const dest = program();
  if (path.resolve(dest).toLowerCase() === SOURCE.toLowerCase()) return false;
  checkProgramFolder();
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(SOURCE).filter(n => KEEP.includes(n) || /\.cmd$/i.test(n))) {
    fs.cpSync(path.join(SOURCE, name), path.join(dest, name), { recursive: true, force: true });
  }
  takeOutOld(dest);
  return true;
}
// Program files of the version before that this one no longer has: everything in the program's own folders, and the
// double-click files and the guide next to them. Any other file that stands there is left alone.
function takeOutOld(dest) {
  const gone = rel => !fs.existsSync(path.join(SOURCE, rel));
  const sweep = folder => {
    for (const e of fs.readdirSync(path.join(dest, folder), { withFileTypes: true })) {
      const rel = path.join(folder, e.name);
      if (gone(rel)) fs.rmSync(path.join(dest, rel), { recursive: true, force: true }); else if (e.isDirectory()) sweep(rel);
    }
  };
  for (const folder of KEEP.filter(n => fs.existsSync(path.join(SOURCE, n)) && fs.statSync(path.join(SOURCE, n)).isDirectory())) {
    sweep(folder);
  }
  for (const e of fs.readdirSync(dest)) if (e.startsWith(NAME) && /\.(cmd|html)$/i.test(e) && gone(e)) fs.rmSync(path.join(dest, e), { force: true });
}

const nodeTooOld = () => Number(process.versions.node.split('.')[0]) < 18;
const NODE_OLD = 'Node.js is too old. Install the version marked LTS from nodejs.org, then run setup again';

// ---- the check: what is missing, each with the one thing to do ----
function problems() {
  const todo = [];
  const again = 'Double-click "' + NAME + ' Setup for Claude" again.';
  if (nodeTooOld()) todo.push(NODE_OLD + '.');
  let data;
  try { data = read(settingsFile()); } catch (e) {
    log('check: the settings file could not be read: ' + (e.detail || e.code || e.message));
    todo.push('Claude\'s settings file could not be read, so the hook lines could not be checked. Send the file setup.log from ' + home() + ' to whoever gave you ' + NAME + '.');
    return todo;
  }
  const found = handlers(data.hooks).filter(x => ours(x.h));
  const want = mine(generated());
  if (!found.length) { todo.push('Claude\'s settings file does not have the ' + NAME + ' hook lines. ' + again); return todo; }
  const now = versionIn(program());
  if (now && older(now, versionIn(SOURCE))) { // the one thing to say: everything else follows from it
    todo.push('Version ' + now + ' is on this computer, which is not current. This folder holds version ' + versionIn(SOURCE) + '. ' + again);
    return todo;
  }
  const broken = found.filter(x => !fs.existsSync(x.h.command) || !fs.existsSync(target(x.h)));
  if (broken.length) todo.push('Some ' + NAME + ' hook lines point at a program or a folder that is no longer there. ' + again);
  else if (JSON.stringify(found.map(x => JSON.stringify([x.event, x.matcher, x.h])).sort()) !== JSON.stringify(want)) {
    todo.push('The ' + NAME + ' hook lines in Claude\'s settings file are not complete or not current. ' + again);
  }
  if (!hasAllowed(data)) todo.push('The lines that let Claude write your project lists without asking each time are not in Claude\'s settings file. ' + again);
  // Without the line that gives the rules there is nothing to try, and the sentence above says what is missing.
  const h = found.find(x => x.event === 'SessionStart' && /^(rules|1)$/.test((x.h.args || [])[2]));
  if (!broken.length && h) {
    const away = path.join(os.tmpdir(), 'efa-check-' + process.pid);
    const r = spawnSync(h.h.command, h.h.args, { input: JSON.stringify({ session_id: 'check', hook_event_name: 'SessionStart', source: 'startup' }),
      encoding: 'utf8', timeout: 15000, windowsHide: true, env: { ...process.env, EFA_HOME: away } });
    fs.rmSync(away, { recursive: true, force: true });
    let ok = false;
    try { ok = /\] Working rules\./.test(JSON.parse(r.stdout).hookSpecificOutput.additionalContext); } catch (_) { ok = false; }
    log('check ran the hook: exit ' + r.status + ' ok ' + ok);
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

// The questions, one at a time. Nothing is changed before the last one is answered. Returns only what was answered.
async function questions(ask) {
  const old = about.read();
  const other = continuum();
  const total = about.FIELDS.length + (other && other.does ? 0 : 1);
  const had = about.FIELDS.some(f => old[f.key]);
  say('', had ? 'A few short questions. Your answers from last time are kept when you press Enter.' : 'A few short questions, so Claude knows what comes first and when to leave work alone. Press Enter to skip one.');
  const answers = {};
  for (const [i, f] of about.FIELDS.entries()) {
    if (old[f.key]) say('', 'Your answer now: ' + old[f.key]);
    const text = await ask('(' + (i + 1) + ' of ' + total + ') ' + f.ask);
    if (text) answers[f.key] = text;
  }
  if (other && other.does) {
    say('', 'Continuum on this computer already looks after Claude\'s memory once a week, so this plugin leaves that to Continuum.');
    return answers;
  }
  const on = about.weeklyOn();
  say('', 'Once a week Claude tidies its own memory notes by itself, in the background: old facts are corrected and repeats are merged, and a copy is kept first.');
  if (old.weekly) say('', 'Your answer now: ' + old.weekly);
  answers.weekly = yes(await ask('(' + total + ' of ' + total + ') Keep this on? ' + (on ? '(Y/n)' : '(y/N)')), on) ? 'yes' : 'no';
  return answers;
}

let changing = false; // whether anything was changed yet, for the sentence after a failure
async function setupFlow(ask) {
  // What would stop it later is looked at first, so nobody answers questions for nothing.
  if (nodeTooOld()) fail(NODE_OLD);
  read(settingsFile());
  checkProgramFolder();
  const before = versionIn(program());
  if (older(versionIn(SOURCE), before) &&
    !yes(await ask('Version ' + before + ' is on this computer, which is newer than this one (' + versionIn(SOURCE) + '). Put the older one in its place? (y/N)'), false)) { say('Nothing was changed.'); return; }
  say('This sets up ' + NAME + ' ' + versionIn(SOURCE) + ' for the Claude app (its Code tab).',
    'Claude then reads nine working rules at the start of every session, keeps one list for each of your projects, and tells you where you were when you ask.',
    ...(older(before, versionIn(SOURCE)) ? ['Version ' + before + ' is on this computer now. It is replaced; your own files stay.'] : []),
    'It changes two places only:',
    '  1. Its own folder, ' + home() + ': the program, your answers and your project lists.',
    '  2. Claude\'s own settings file, ' + settingsFile() + ': the lines that start ' + NAME + ',',
    '     and lines that let Claude write in that one folder without asking you each time: your lists, your answers, and the note that a memory update is done.',
    '     Nothing else in that file changes, and a copy of the file as it was is kept first.',
    'It is on in every session from then on. In a session, say "stop executive function assist" to turn it off, and "start executive function assist" to turn it back on.');
  if (!yes(await ask('Go ahead? (Y/n)'), true)) { say('Nothing was changed.'); return; }
  const answers = await questions(ask);
  changing = true;
  say('');
  say(copyProgram() ? 'Copying the program to ' + program() + ' ...' : 'The program is already in ' + program() + '.');
  fs.mkdirSync(listsFolder(), { recursive: true });
  about.save(answers);
  say('Adding the lines to Claude\'s settings file ...');
  const result = install();
  log('install: version ' + versionIn(SOURCE) + (before ? ' over ' + before : '') + ', changed ' + result.changed + ', copy ' + result.copy);
  say('Checking the result ...');
  const todo = problems();
  if (todo.length) fail('The check after setup found a problem: ' + todo[0], todo.join('\n'));
  say('', 'Done. ' + NAME + ' is set up:', '  Program folder: ' + program(), '  Your answers: ' + about.file() + ' (you can change them there any time)',
    '  Your project lists: ' + listsFolder(), '  Claude\'s settings file: ' + settingsFile() + (result.changed ? '' : ' (it already had the lines)'),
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
  say('This removes only ' + NAME + '\'s own lines from Claude\'s settings file, so the Claude app stops using the rules.',
    'Everything else in that file stays as it is, and a copy of the file is kept first.',
    'The folder ' + home() + ' stays, with the program, your answers, your project lists and the copies of Claude\'s memory. You can delete it yourself afterwards.');
  if (!/^yes$/i.test(await ask('Type yes to remove (small or capital letters both work), or just press Enter to stop:'))) { say('Nothing was changed.'); return; }
  changing = true;
  const result = uninstall();
  log('uninstall: removed ' + result.removed + ', copy ' + result.copy);
  say(result.removed ? 'Done. The Claude app will no longer use ' + NAME + '. Copy of the settings file as it was: ' + result.copy +
    '\nOne step is left. If the Claude app is open, close it fully: click the button with three lines at the very top left corner of the Claude window, click File, then click Exit. (Use Exit, not the X in the corner.) Then open the Claude app again.'
    : 'There were no ' + NAME + ' lines to remove. Nothing was changed.');
  const left = allowed().filter(a => allowList(read(settingsFile())).includes(a));
  if (left.length) say('These lines were in the file before Setup, so they stay: ' + left.join(', '));
}
async function main() {
  const args = process.argv.slice(2);
  const input = reader();
  let free = () => {};
  try {
    if (!args.includes('--check')) free = await lock();
    if (args.includes('--check')) await checkFlow();
    else if (args.includes('--remove')) await removeFlow(input.ask);
    else await setupFlow(input.ask);
  } catch (e) {
    log('failure: ' + (e.plain || e.message) + '\n' + (e.detail || '') + '\n' + (e.stack || ''));
    say('', 'Something did not work: ' + (e instanceof Plain ? e.message : e.plain || 'an unexpected error') + '.',
      (changing ? 'Nothing else was changed after that point.' : 'Nothing was changed.') + ' The technical details are in ' + logFile());
    process.exitCode = 1;
  } finally { input.close(); free(); }
}
if (require.main === module) main();
module.exports = { install, uninstall, lock, problems, generated, allowed, added, ours, settingsFile, program, home, localStamp, STEPS, KEEP };
