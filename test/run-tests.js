'use strict';
// All checks, in a throwaway folder (test/kit.js), so the real Claude settings and the real profile are never read or
// written. The parts have their own files: lists-and-place.js and memory-update.js. Run: node test/run-tests.js
const { assert, fs, os, path, root, temp, settings, efaHome, step, run, hook, setup, ctx, write, clean, total } = require('./kit');
const { spawnSync } = require('child_process');
const env = process.env;
const H = require('../scripts/hook');
const S = require('../scripts/setup');
const { older } = require('../scripts/common');
const VERSION = '0.2.1';

const ourEntries = data => Object.entries(data.hooks || {}).flatMap(([e, gs]) => gs.flatMap(g => g.hooks.map(h => ({ e, m: g.matcher, h }))))
  .filter(x => Array.isArray(x.h.args) && /scripts\/hook\.js$/.test(x.h.args[0]));
const read = () => JSON.parse(fs.readFileSync(settings, 'utf8'));
const rulesText = fs.readFileSync(H.RULES, 'utf8');
const ENTER = '\n'.repeat(5);      // Go ahead, the three questions, the weekly memory update
const ALLOW = ['Edit(~/.executive-function-assist/projects/**)', 'Edit(~/.executive-function-assist/about-you.md)', 'Edit(~/.executive-function-assist/memory-update/*/done-*.md)'];
const LINES = ['SessionStart session-start rules', 'SessionStart session-start lists', 'SessionStart session-start memory', 'UserPromptSubmit prompt'];

(async () => { try {
  await step('the rules file holds exactly rules 1 to 9, in order, each with a bold title and numbered lines, then how the lists are kept', () => {
    const titles = [...rulesText.matchAll(/^\*\*(\d+)\. ([^*]+)\*\*$/gm)];
    assert.deepEqual(titles.map(m => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(titles.map(m => m[2]), ['How I answer you', 'How we start', 'What I never do, even if you say yes', 'When I get something wrong',
      'What matters most, and when', 'I keep your place', 'I check before I say it', 'I run the work', 'Nothing gets lost']);
    assert(rulesText.includes('After each finished item you see how many things are left, like "2 things left to do", with the real number, and the list.')); assert(!/4 things left/.test(rulesText));
    // 0.2.1: a small, clear ask is just done; telling is not asking; a question stands out. No line asks for a plan for everything again.
    for (const kept of ['When you ask for something small and clear, I just do it: exactly what you asked, in your words, and nothing more. I look nothing up and add nothing that you did not ask for.', 'But when it can\'t be undone or could do harm, I always ask first.', 'From that alone I write no note and change nothing, and I don\'t bring up saving.', 'stands on its own line at the very end and starts with "Question:".']) assert(rulesText.includes(kept), kept);
    assert(!/even a small draft|I name each part/.test(rulesText));
    const blocks = rulesText.split(/\n(?=\*\*\d+\. |## Where)/).slice(1);
    assert.equal(blocks.length, 10);
    for (const b of blocks.slice(0, 9)) assert.match(b, /\*\*\n1\. .+\n2\. .+/, b.slice(0, 40));
    assert.match(blocks[9], /^## Where your project lists are kept/); assert.match(blocks[9], /"where were we"/); assert.match(blocks[9], /I write it by myself/);
  });
  await step('SessionStart: the rules part holds all nine rules, the on and off phrases and the real folder, under 9,000 characters', () => {
    const r = hook(['session-start', 'rules'], { session_id: 's1', hook_event_name: 'SessionStart', source: 'startup' });
    assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.hookEventName, 'SessionStart');
    const t = ctx(r);
    assert.match(t, /^\[Executive Function Assist\] Working rules\.\nSTATUS: ON/); assert.match(t, /stop executive function assist/);
    for (let i = 1; i <= 9; i++) assert(t.includes('**' + i + '. '), 'rule ' + i);
    assert(t.includes(path.join(efaHome, 'projects'))); assert(!t.includes('%USERPROFILE%'));
    assert(t.length < 9000, String(t.length)); console.log('      rules part: ' + t.length + ' characters');
  });
  await step('the hook lines of 0.1.0 (parts 1, 2 and 3) still work with the new program, until setup has replaced them', () => {
    assert.match(ctx(hook(['session-start', '1'], {})), /Working rules\./);
    for (const n of ['2', '3', '4']) { const r = hook(['session-start', n], {}); assert.equal(r.status, 0); assert.equal(r.stdout, ''); }
  });
  await step('the hook never blocks: broken input, no input, an unknown mode and a home folder that is a file all exit 0 without a word of error', () => {
    const broken = write(path.join(temp, 'a file'), 'x');
    for (const extra of [{}, { EFA_HOME: broken }]) for (const [args, input] of [[['session-start', 'rules'], 'not json'], [['session-start', 'lists'], ''], [['session-start', 'memory'], '[1]'], [['prompt'], '{{'], [['prompt'], '{"prompt":"where were we"}'], [['nonsense'], '{}'], [['memory-done'], ''], [[], '']]) {
      const r = hook(args, input, extra);
      assert.equal(r.status, 0, args.join(' ')); assert.equal(r.stderr, '');
    }
    assert.match(ctx(hook(['session-start', 'rules'], 'not json')), /Working rules/, 'broken input still prints the rules');
  });
  await step('the on and off phrases: the phrase alone, any case, with punctuation or "please"; longer sentences do not count', () => {
    for (const t of ['stop executive function assist', 'Stop Executive Function Assist.', 'please stop executive function assist!', 'executive function assist off', 'Turn off executive function assist please'])
      assert.equal(H.phrase(t), 'off', t);
    for (const t of ['start executive function assist', 'START executive function assist', 'executive function assist on', 'turn on executive function assist'])
      assert.equal(H.phrase(t), 'on', t);
    for (const t of ['how do I stop executive function assist?', 'stop', 'executive function assist', 'do not stop executive function assist', ''])
      assert.equal(H.phrase(t), null, t);
  });
  await step('the phrases in a person\'s own words, as a message on their own; a question or a sentence about it does not switch', () => {
    for (const t of ['turn executive function assist off', 'hey, stop executive function assist', 'Hey Claude, can you turn off the executive function assist plugin for now, please?', 'switch executive function assist off', 'pause executive function assist', 'Stop the Executive Function Assist rules again'])
      assert.equal(H.phrase(t), 'off', t);
    for (const t of ['start executive function assist again', 'turn executive function assist back on', 'ok, turn executive function assist on now', 'executive function assist back on', 'resume executive function assist'])
      assert.equal(H.phrase(t), 'on', t);
    for (const t of ['don\'t stop executive function assist', 'what happens when I turn executive function assist off?', 'turn off executive function assist and the lights', 'stop', 'turn it off', 'I like executive function assist', 'is executive function assist on?', 'write a page about executive function assist'])
      assert.equal(H.phrase(t), null, t);
  });
  await step('off when its file cannot be written: the reply says the rules are still on and never reports OFF', () => {
    const t = ctx(hook(['prompt'], { session_id: 'x', prompt: 'stop executive function assist' }, { EFA_HOME: path.join(temp, 'a file') }));
    assert.match(t, /could not be written, so the rules are still ON for this session/); assert(!/turned the working rules OFF/.test(t)); assert.match(t, /Do not say the rules are off/);
  });
  await step('at session start Claude is told to confirm a switch only when the plugin\'s own status text came, else to name the exact phrase', () => {
    const on = H.header(false); const off = H.header(true);
    for (const t of [on, off]) { assert.match(t, /no such text came, nothing was switched/); assert.match(t, /as a message on its own/); }
    assert(on.endsWith(H.OFF_PHRASE)); assert(off.endsWith(H.ON_PHRASE));
    // The text it waits for is the text the hook really gives.
    for (const [head, say] of [[on, 'stop executive function assist'], [off, 'start executive function assist']]) {
      const wanted = head.match(/starts with "([^"]+)"/)[1]; const t = ctx(hook(['prompt'], { session_id: 'status', prompt: say })); assert(t.startsWith(wanted), wanted + ' / ' + t.slice(0, 90));
    }
  });
  await step('off for one session: the off file is written, the rules of that session say OFF, another session stays ON', () => {
    const extra = { EFA_HOME: efaHome };
    const r = hook(['prompt'], JSON.stringify({ session_id: 'abc-1', hook_event_name: 'UserPromptSubmit', prompt: 'Stop executive function assist.' }), extra);
    assert.equal(r.status, 0); assert.match(ctx(r), /turned the working rules OFF/);
    assert(fs.existsSync(path.join(efaHome, 'sessions', 'abc-1.off')));
    assert.match(ctx(hook(['session-start', 'rules'], { session_id: 'abc-1', source: 'compact' }, extra)), /STATUS: OFF/);
    assert.match(ctx(hook(['session-start', 'rules'], JSON.stringify({ session_id: 'other', source: 'startup' }), extra)), /STATUS: ON/);
  });
  await step('on again: the off file is removed and the session is ON; an ordinary message prints nothing', () => {
    const extra = { EFA_HOME: efaHome };
    const r = hook(['prompt'], JSON.stringify({ session_id: 'abc-1', prompt: 'start executive function assist' }), extra);
    assert.match(ctx(r), /back ON/);
    assert(!fs.existsSync(path.join(efaHome, 'sessions', 'abc-1.off')));
    assert.match(ctx(hook(['session-start', 'rules'], JSON.stringify({ session_id: 'abc-1' }), extra)), /STATUS: ON/);
    const plain = hook(['prompt'], JSON.stringify({ session_id: 'abc-1', prompt: 'Help me sort my email.' }), extra);
    assert.equal(plain.status, 0); assert.equal(plain.stdout, '');
  });
  await step('on again when the off file cannot be deleted: the reply says so in one plain sentence and never reports ON', () => {
    const extra = { EFA_HOME: efaHome };
    const stuck = path.join(efaHome, 'sessions', 'stuck-1.off');
    fs.mkdirSync(path.join(stuck, 'inside'), { recursive: true }); // a folder in its place cannot be deleted by the hook
    const r = hook(['prompt'], JSON.stringify({ session_id: 'stuck-1', prompt: 'start executive function assist' }), extra);
    assert.equal(r.status, 0, r.stderr);
    const said = ctx(r);
    assert.match(said, /could not be deleted, so the rules are still OFF/); assert.match(said, /one plain sentence/);
    assert(!/back ON/.test(said), 'must not report ON');
    assert(fs.existsSync(stuck));
    assert.match(ctx(hook(['session-start', 'rules'], JSON.stringify({ session_id: 'stuck-1' }), extra)), /STATUS: OFF/);
    fs.rmSync(stuck, { recursive: true, force: true });
  });
  await step('off files are never deleted by age: an old one stays until that session says the on phrase', () => {
    const extra = { EFA_HOME: efaHome };
    const old = path.join(efaHome, 'sessions', 'old-1.off');
    fs.writeFileSync(old, 'x\n');
    const long = new Date(Date.now() - 400 * 864e5);
    fs.utimesSync(old, long, long);
    hook(['prompt'], JSON.stringify({ session_id: 'new-1', prompt: 'stop executive function assist' }), extra);
    assert(fs.existsSync(old), 'an old off file was deleted');
    assert.match(ctx(hook(['session-start', 'rules'], JSON.stringify({ session_id: 'old-1' }), extra)), /STATUS: OFF/);
    assert.match(ctx(hook(['prompt'], JSON.stringify({ session_id: 'old-1', prompt: 'start executive function assist' }), extra)), /back ON/);
    assert(!fs.existsSync(old));
    assert(!/864e5|readdir/.test(fs.readFileSync(path.join(root, 'scripts', 'hook.js'), 'utf8')), 'no cleanup by age in hook.js');
  });
  await step('a session id cannot reach outside the sessions folder', () => {
    const f = H.stateFile('..\\..\\evil/../x');
    assert.equal(path.basename(path.dirname(f)), 'sessions');
    assert.match(path.basename(f), /^[A-Za-z0-9._-]+\.off$/);
    assert.notEqual(path.basename(f), '..off');
  });
  await step('Setup, "No": nothing is changed', () => {
    const r = setup([], 'n\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Nothing was changed/);
    assert(!fs.existsSync(settings)); assert(!fs.existsSync(path.join(efaHome, 'program')));
  });
  await step('Setup, the window closed before the last question: nothing is changed', () => {
    const r = setup([], '\nfinding a job\n');
    assert.equal(r.status, 1); assert.match(r.stdout, /The window was closed before the question was answered/);
    assert(!fs.existsSync(settings)); assert(!fs.existsSync(path.join(efaHome, 'about-you.md')) && !fs.existsSync(path.join(efaHome, 'program')));
  });
  await step('Setup, Enter at everything: program copied, 4 hook lines and 3 allow lines written, the questions left open, the check passes', () => {
    const r = setup([], ENTER);
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Done\. Executive Function Assist is set up/);
    assert.match(r.stdout, /4 steps are left, in the Claude app/);
    for (const q of ['(1 of 4) What matters most to you right now?', '(2 of 4) Which days do you work?', '(3 of 4) From when to when do you work?', '(4 of 4) Keep this on? (Y/n)']) assert(r.stdout.includes(q), q);
    assert.match(fs.readFileSync(path.join(efaHome, 'about-you.md'), 'utf8'), /- What matters most right now:\n- Work days:\n- Work hours:\n- Weekly memory update: yes\n/);
    assert(fs.statSync(path.join(efaHome, 'projects')).isDirectory());
    const prog = path.join(efaHome, 'program');
    for (const f of ['scripts/hook.js', 'scripts/setup.js', 'scripts/lists.js', 'scripts/memory.js', 'rules/RULES.md', '.claude-plugin/plugin.json', 'LICENSE', 'Executive Function Assist Check for Claude.cmd'])
      assert(fs.existsSync(path.join(prog, f)), f);
    assert(!fs.existsSync(path.join(prog, 'test')) && !fs.existsSync(path.join(prog, '.git')));
    const data = read();
    const mine = ourEntries(data);
    assert.equal(mine.length, 4);
    assert.deepEqual(mine.map(x => x.e + ' ' + x.h.args.slice(1).join(' ')), LINES);
    assert.deepEqual(data.permissions, { allow: ALLOW });
    for (const { h } of mine) { assert.equal(h.command, process.execPath); assert(fs.existsSync(h.args[0]) && h.args[0].startsWith(prog.split(path.sep).join('/'))); }
    for (const x of mine) assert.equal(x.m, undefined, 'no matcher, so every kind of session start (a forked one too) gets the rules');
    assert.match(setup(['--check'], '').stdout, /Everything is in place/);
  });
  await step('the hook lines written to the settings file really run, from a path with a space, and the first gives back the rules', () => {
    const out = ourEntries(read()).map(({ h }) => spawnSync(h.command, h.args, { input: JSON.stringify({ session_id: 'live', source: 'startup' }), env, encoding: 'utf8', timeout: 15000 }));
    for (const r of out) { assert.equal(r.status, 0); assert.equal(r.stderr, ''); }
    assert.match(ctx(out[0]), /Working rules\./);
  });
  await step('the allow lines are only for the lists, the answers and the note that ends a memory update: never the program folder, never anything wider', () => {
    assert.deepEqual(S.allowed(), ALLOW);
    for (const a of S.allowed()) { assert(!/program|sessions|memory-copies/.test(a)); assert.match(a, /^Edit\(~\/\.executive-function-assist\/(projects\/\*\*|about-you\.md|memory-update\/\*\/done-\*\.md)\)$/); }
    env.EFA_HOME = path.join(temp, 'Other Place'); const other = S.allowed(); delete env.EFA_HOME;
    assert.equal(other[0], 'Edit(/' + (process.platform === 'win32' ? '/' + temp[0].toLowerCase() + temp.slice(2).split('\\').join('/') : temp) + '/Other Place/projects/**)');
  });
  await step('Setup a second time: the settings file is not rewritten and no copy is made', () => {
    const before = fs.readFileSync(settings);
    const r = setup([], ENTER);
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /already had the lines/);
    assert(fs.readFileSync(settings).equals(before));
    assert(!fs.existsSync(path.join(efaHome, 'claude-settings-copies')));
  });
  await step('Setup with answers: they are written; run again it shows them and Enter keeps them; a new one replaces only its own line', () => {
    const file = path.join(efaHome, 'about-you.md');
    assert.equal(setup([], '\nfinding a job\nMonday to Friday\n9 to 5\nn\n').status, 0);
    const first = fs.readFileSync(file, 'utf8');
    assert.match(first, /- What matters most right now: finding a job\n- Work days: Monday to Friday\n- Work hours: 9 to 5\n- Weekly memory update: no\n/);
    const r = setup([], ENTER);
    for (const t of ['Your answer now: finding a job', 'Your answer now: Monday to Friday', 'Your answer now: 9 to 5', 'Your answer now: no\n\n(4 of 4) Keep this on? (y/N)']) assert(r.stdout.includes(t), t);
    assert.equal(fs.readFileSync(file, 'utf8'), first);
    setup([], '\n\nThursday to Monday\n\ny\n');
    assert.equal(fs.readFileSync(file, 'utf8'), first.replace('Monday to Friday', 'Thursday to Monday').replace('update: no', 'update: yes'));
    assert.match(ctx(hook(['session-start', 'rules'], {})), /- Work days: Thursday to Monday/);
    assert(!/finding a job/.test(fs.readFileSync(path.join(efaHome, 'setup.log'), 'utf8')), 'the answers are not in the log');
    fs.rmSync(file);
  });
  await step('Setup with a Continuum that does the weekly memory update: that question is not asked, and the window says who does it', () => {
    const config = write(path.join(env.USERPROFILE, '.continuum', 'config.json'), JSON.stringify({ version: 1, jobs: { memory: true } }));
    const data = read(); fs.writeFileSync(settings, JSON.stringify({ ...data, enabledPlugins: { 'continuum@x': true } }));
    const r = setup([], '\n'.repeat(4));
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /\(3 of 3\)/); assert.match(r.stdout, /leaves that to Continuum/); assert(!/Keep this on/.test(r.stdout));
    fs.writeFileSync(settings, JSON.stringify(data)); fs.rmSync(path.dirname(config), { recursive: true });
  });
  const foreign = { permissions: { allow: ['Bash(ls)'], deny: ['Read(./.env)'] }, model: 'sample', enabledPlugins: { 'x@y': true },
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo other-start' }] }], Stop: [{ hooks: [{ type: 'command', command: 'echo other-stop' }] }] } };
  await step('Setup into a settings file with other settings and other hooks: all kept, ours added, a dated copy made', () => {
    fs.writeFileSync(settings, JSON.stringify(foreign, null, 4));
    const before = fs.readFileSync(settings, 'utf8');
    const r = setup([], ENTER);
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Copy of it as it was: .*settings-\d{8}-\d{6}\.json/);
    const data = read();
    for (const k of ['model', 'enabledPlugins']) assert.deepEqual(data[k], foreign[k]);
    assert.deepEqual(data.permissions, { ...foreign.permissions, allow: [...foreign.permissions.allow, ...ALLOW] });
    assert.deepEqual(data.hooks.SessionStart[0], foreign.hooks.SessionStart[0]);
    assert.deepEqual(data.hooks.Stop, foreign.hooks.Stop);
    assert.equal(ourEntries(data).length, 4);
    const copies = fs.readdirSync(path.join(efaHome, 'claude-settings-copies'));
    assert.equal(copies.length, 1); assert.equal(fs.readFileSync(path.join(efaHome, 'claude-settings-copies', copies[0]), 'utf8'), before);
  });
  await step('the dated copy is named with the computer\'s local date and time, not UTC', () => {
    const d = new Date(2026, 0, 31, 23, 59, 58); // local time; in UTC this can already be the next day
    assert.equal(S.localStamp(d), '20260131-235958');
    const copy = fs.readdirSync(path.join(efaHome, 'claude-settings-copies'))[0];
    const today = S.localStamp().slice(0, 8);
    const yesterday = S.localStamp(new Date(Date.now() - 60000)).slice(0, 8);
    assert(copy.startsWith('settings-' + today) || copy.startsWith('settings-' + yesterday), copy + ' is not the local date');
  });
  await step('Check names it when the allow lines are missing, and Setup puts them back', () => {
    const data = read(); fs.writeFileSync(settings, JSON.stringify({ ...data, permissions: foreign.permissions }));
    assert.match(setup(['--check'], '').stdout, /write your project lists without asking each time are not in/);
    assert.equal(setup([], ENTER).status, 0); assert.deepEqual(read(), data);
    fs.rmSync(path.join(efaHome, 'claude-settings-copies', fs.readdirSync(path.join(efaHome, 'claude-settings-copies')).sort().pop()));
  });
  await step('Check names the problem when a hook line points at a script that is gone', () => {
    const script = path.join(efaHome, 'program', 'scripts', 'hook.js');
    fs.renameSync(script, script + '.away');
    const r = setup(['--check'], '');
    fs.renameSync(script + '.away', script);
    assert.match(r.stdout, /Not everything is in place yet:[\s\S]*no longer there/);
    assert.match(setup(['--check'], '').stdout, /Everything is in place/);
  });
  await step('Remove, Enter only: nothing is changed', () => {
    const before = fs.readFileSync(settings);
    const r = setup(['--remove'], '\n');
    assert.match(r.stdout, /Nothing was changed/); assert(fs.readFileSync(settings).equals(before));
  });
  await step('Remove, "yes" in small letters: only our 4 hook lines and 3 allow lines go, everything else stays, a copy is kept; Check then says what is missing', () => {
    const r = setup(['--remove'], 'yes\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Type yes to remove \(small or capital letters both work\)/);
    assert.match(r.stdout, /Done\. The Claude app will no longer use/); assert.match(r.stdout, /click File, then click Exit\. \(Use Exit, not the X in the corner\.\) Then open the Claude app again\./);
    const data = read();
    assert.equal(ourEntries(data).length, 0);
    assert.deepEqual(data, foreign);
    assert.equal(fs.readdirSync(path.join(efaHome, 'claude-settings-copies')).length, 2);
    assert.match(setup(['--check'], '').stdout, /does not have the Executive Function Assist hook lines/);
    assert.match(setup(['--remove'], 'YES\n').stdout, /no Executive Function Assist lines to remove/);
  });
  await step('a foreign hook whose path only contains the name survives Setup and Remove untouched', () => {
    const otherScript = path.join(temp, 'not-executive-function-assist', 'scripts', 'hook.js').split(path.sep).join('/');
    const other = { type: 'command', command: process.execPath, args: [otherScript, 'session-start', '1'], timeout: 10 };
    const otherCmd = { type: 'command', command: 'node "' + otherScript.replace('not-', 'my-') + '" prompt' };
    const start = { ...foreign, hooks: { ...foreign.hooks, SessionStart: [...foreign.hooks.SessionStart, { hooks: [other] }], UserPromptSubmit: [{ hooks: [otherCmd] }] } };
    fs.writeFileSync(settings, JSON.stringify(start));
    assert.equal(setup([], ENTER).status, 0);
    const data = read();
    assert.deepEqual(data.hooks.SessionStart.slice(0, 2), start.hooks.SessionStart);
    assert.deepEqual(data.hooks.UserPromptSubmit[0], start.hooks.UserPromptSubmit[0]);
    assert.equal(ourEntries(data).filter(x => x.h.args[0].includes('/program/')).length, 4);
    assert.match(setup(['--remove'], 'YES\n').stdout, /Done\. The Claude app will no longer use/);
    assert.deepEqual(read(), start);
    assert.match(setup(['--check'], '').stdout, /does not have the Executive Function Assist hook lines/);
  });
  await step('hook lines written by the earlier form (SessionStart with a matcher) are still recognized by Check, Setup and Remove', () => {
    const oldForm = () => {
      const d = read();
      for (const g of d.hooks.SessionStart) if (g.hooks.some(h => Array.isArray(h.args) && h.args[0].includes('/program/'))) g.matcher = 'startup|resume|clear|compact';
      fs.writeFileSync(settings, JSON.stringify(d));
    };
    fs.writeFileSync(settings, JSON.stringify(foreign));
    assert.equal(setup([], ENTER).status, 0);
    oldForm();
    assert.match(setup(['--check'], '').stdout, /not complete or not current/);
    assert.match(setup([], ENTER).stdout, /Done\. Executive Function Assist is set up/);
    const mine = ourEntries(read());
    assert.equal(mine.length, 4); for (const x of mine) assert.equal(x.m, undefined);
    assert.match(setup(['--check'], '').stdout, /Everything is in place/);
    oldForm();
    assert.match(setup(['--remove'], 'YES\n').stdout, /Done\. The Claude app will no longer use/);
    assert.deepEqual(read(), foreign);
  });
  await step('an upgrade from 0.1.0: Check names the old version, Setup replaces the program and the old hook lines and keeps the person\'s files', () => {
    const prog = path.join(efaHome, 'program');
    const old = { type: 'command', command: process.execPath, timeout: 10 };
    const at = path.join(prog, 'scripts', 'hook.js').split(path.sep).join('/');
    const was = { ...foreign, hooks: { ...foreign.hooks, SessionStart: [...foreign.hooks.SessionStart, { hooks: [1, 2, 3].map(n => ({ ...old, args: [at, 'session-start', String(n)] })) }], UserPromptSubmit: [{ hooks: [{ ...old, args: [at, 'prompt'] }] }] } };
    fs.writeFileSync(settings, JSON.stringify(was));
    write(path.join(prog, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'executive-function-assist', version: '0.1.0' }));
    write(path.join(prog, 'rules', 'RULES.md'), 'the old rules');
    const mark = write(path.join(efaHome, 'sessions', 'kept.off'), 'x'); const list = write(path.join(efaHome, 'projects', 'mine.md'), '# Mine\n\n1. One\n');
    const c = setup(['--check'], '').stdout;
    assert.match(c, /- Version 0\.1\.0 is on this computer, which is not current\. This folder holds version 0\.2\.1\./); assert.equal(c.match(/^ {2}- /gm).length, 1, 'one thing to do, said once');
    const r = setup([], ENTER);
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Version 0\.1\.0 is on this computer now\. It is replaced; your own files stay\./);
    assert.deepEqual(ourEntries(read()).map(x => x.e + ' ' + x.h.args.slice(1).join(' ')), LINES);
    assert.equal(fs.readFileSync(path.join(prog, 'rules', 'RULES.md'), 'utf8'), rulesText);
    assert(fs.existsSync(mark) && fs.existsSync(list)); assert.match(setup(['--check'], '').stdout, /Everything is in place/);
    assert.match(setup(['--remove'], 'yes\n').stdout, /Done\./); assert.deepEqual(read(), foreign);
    fs.rmSync(mark); fs.rmSync(list);
  });
  await step('Remove takes out only the allow lines that Setup added: one that was there before stays, and the window says so', () => {
    fs.writeFileSync(settings, JSON.stringify({ ...foreign, permissions: { allow: ['Bash(ls)', ALLOW[1]] } }));
    assert.equal(setup([], ENTER).status, 0); assert.deepEqual(read().permissions.allow, ['Bash(ls)', ALLOW[1], ALLOW[0], ALLOW[2]]);
    assert.deepEqual(S.added(), [ALLOW[0], ALLOW[2]]);
    assert.equal(setup([], ENTER).status, 0); assert.deepEqual(S.added(), [ALLOW[0], ALLOW[2]], 'a second setup does not forget it');
    const r = setup(['--remove'], 'yes\n');
    assert(r.stdout.includes('These lines were in the file before Setup, so they stay: ' + ALLOW[1])); assert.deepEqual(read().permissions.allow, ['Bash(ls)', ALLOW[1]]); assert.deepEqual(S.added(), []);
  });
  await step('an allow line that an earlier version added and this one does not need goes at the next Setup', () => {
    const was = 'Edit(~/.executive-function-assist/earlier/**)';
    fs.writeFileSync(settings, JSON.stringify(foreign)); assert.equal(setup([], ENTER).status, 0);
    const d = read(); d.permissions.allow.push(was); fs.writeFileSync(settings, JSON.stringify(d)); write(path.join(efaHome, 'added-lines.json'), JSON.stringify({ allow: [...ALLOW, was] }));
    assert.equal(setup([], ENTER).status, 0); assert(!read().permissions.allow.includes(was)); assert.deepEqual(S.added(), ALLOW);
    setup(['--remove'], 'yes\n'); assert.deepEqual(read(), foreign);
  });
  await step('the settings file changed by another program in the middle: Setup and Remove start over once with the new text, the second time they stop and leave it alone', () => {
    const copy = fs.copyFileSync; let n = 0;
    const during = (times, fn) => { n = 0; fs.copyFileSync = (a, b, ...c) => { copy(a, b, ...c); if (a === settings && n < times) fs.writeFileSync(settings, JSON.stringify({ ...read(), model: 'new ' + (++n) })); }; try { return fn(); } finally { fs.copyFileSync = copy; } };
    const kept = () => fs.readdirSync(path.join(efaHome, 'claude-settings-copies')).length;
    fs.writeFileSync(settings, JSON.stringify(foreign)); const before = kept();
    assert.equal(during(1, () => S.install()).changed, true); assert.equal(read().model, 'new 1', 'the other program\'s change is kept'); assert.equal(ourEntries(read()).length, 4); assert.equal(kept(), before + 1);
    assert.equal(during(1, () => S.uninstall()).removed, true); assert.deepEqual(read(), { ...foreign, model: 'new 1' });
    for (const fn of [() => S.install(), () => { during(0, () => S.install()); return during(2, () => S.uninstall()); }]) assert.throws(() => during(2, fn), /was being changed by another program at the same moment, so it was left alone/);
    assert.equal(read().model, 'new 2'); assert(!fs.readdirSync(path.dirname(settings)).some(f => f.endsWith('.tmp')));
    S.uninstall();
  });
  await step('the settings file changed while Windows refuses the first try to replace it: seen before the second try, and nothing is lost', () => {
    fs.writeFileSync(settings, JSON.stringify(foreign)); const rename = fs.renameSync; let n = 0;
    fs.renameSync = (a, b) => { if (b === settings && ++n === 1) { fs.writeFileSync(settings, JSON.stringify({ ...foreign, model: 'meanwhile' })); throw Object.assign(new Error('busy'), { code: 'EPERM' }); } return rename(a, b); };
    let r; try { r = S.install(); } finally { fs.renameSync = rename; }
    assert.equal(r.changed, true); assert.equal(n, 2); assert.equal(read().model, 'meanwhile'); assert.equal(ourEntries(read()).length, 4);
    S.uninstall(); assert.deepEqual(read(), { ...foreign, model: 'meanwhile' });
  });
  await step('one Setup or Remove at a time: a second window says so and changes nothing; the lock is gone when the first one ends, also by a crash', async () => {
    if (process.platform !== 'win32') return;
    const text = fs.readFileSync(settings, 'utf8');
    const first = require('child_process').spawn(process.execPath, [path.join(root, 'scripts', 'setup.js')], { env, cwd: temp });
    await new Promise(resolve => first.stdout.on('data', d => { if (/Go ahead/.test(d)) resolve(); }));
    for (const r of [setup([], ENTER), setup(['--remove'], 'yes\n')]) { assert.equal(r.status, 1); assert.match(r.stdout, /Another Executive Function Assist window is still open, so nothing was changed here/); }
    assert.equal(fs.readFileSync(settings, 'utf8'), text); assert(!/window is still open/.test(setup(['--check'], '').stdout));
    const gone = new Promise(resolve => first.on('close', resolve)); first.kill('SIGKILL'); await gone;
    assert.match(setup([], 'n\n').stdout, /Nothing was changed/);
  });
  await step('Setup looks at the settings file and at Node before the first question: with a problem there it asks nothing and changes nothing', () => {
    fs.writeFileSync(settings, '{ "env": { "KEY": "secret-value" }, oops }'); const log = path.join(efaHome, 'setup.log'); fs.rmSync(log, { force: true });
    let r = setup([], ENTER);
    assert.equal(r.status, 1); assert(!/Go ahead|\(1 of/.test(r.stdout)); assert.match(r.stdout, /could not be read[\s\S]*Nothing was changed\. The technical details are in/);
    assert.match(fs.readFileSync(log, 'utf8'), /it is not valid JSON at position \d+/);
    // Check: the reason is in the log before the person is told to send it, and nothing of the file itself is.
    fs.rmSync(log); r = setup(['--check'], ''); assert.match(r.stdout, /Send the file setup\.log/); assert.match(fs.readFileSync(log, 'utf8'), /check: the settings file could not be read: .*it is not valid JSON at position \d+/);
    fs.writeFileSync(settings, '{"hooks":[]}'); setup(['--check'], ''); assert.match(fs.readFileSync(log, 'utf8'), /its hooks part has another form/);
    assert(!/secret-value|oops/.test(fs.readFileSync(log, 'utf8')));
    fs.writeFileSync(settings, JSON.stringify(foreign)); const before = fs.readFileSync(settings, 'utf8');
    const old = write(path.join(temp, 'old-node.js'), "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '16.20.0' } });");
    r = spawnSync(process.execPath, ['-r', old, path.join(root, 'scripts', 'setup.js')], { env, cwd: temp, input: ENTER, encoding: 'utf8' });
    assert.equal(r.status, 1); assert.match(r.stdout, /Node\.js is too old/); assert(!/Go ahead/.test(r.stdout)); assert.equal(fs.readFileSync(settings, 'utf8'), before);
  });
  await step('Check without the line that gives the rules says that one thing only, and leaves no folder behind', () => {
    fs.writeFileSync(settings, JSON.stringify(foreign)); assert.equal(setup([], ENTER).status, 0);
    const left = () => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('efa-check-')).length; const before = left();
    const d = read(); d.hooks.SessionStart = foreign.hooks.SessionStart; fs.writeFileSync(settings, JSON.stringify(d));
    const c = setup(['--check'], '').stdout; assert.match(c, /not complete or not current/); assert(!/did not give back the rules/.test(c)); assert.equal(c.match(/^ {2}- /gm).length, 1);
    assert.equal(setup([], ENTER).status, 0); assert.match(setup(['--check'], '').stdout, /Everything is in place/); assert.equal(left(), before);
    setup(['--remove'], 'yes\n');
  });
  await step('other files in the program folder: Setup says so before the first question and changes nothing', () => {
    const prog = path.join(efaHome, 'program'); const aside = prog + ' aside'; fs.renameSync(prog, aside); write(path.join(prog, 'my thing.txt'), 'x');
    const before = fs.readFileSync(settings, 'utf8'); const r = setup([], ENTER);
    assert.equal(r.status, 1); assert.match(r.stdout, /already holds other files[\s\S]*Nothing was changed\./); assert(!/Go ahead|\(1 of/.test(r.stdout));
    assert.equal(fs.readFileSync(settings, 'utf8'), before); assert.deepEqual(fs.readdirSync(prog), ['my thing.txt']);
    fs.rmSync(prog, { recursive: true }); fs.renameSync(aside, prog);
  });
  await step('nothing in the program lists folders in a way that an early Node 18 does not have', () => {
    for (const f of fs.readdirSync(path.join(root, 'scripts'))) assert(!/(?:readdir|opendir)(?:Sync)?\([^;\n]*recursive/.test(fs.readFileSync(path.join(root, 'scripts', f), 'utf8')), f);
  });
  await step('an older Setup over a newer version says so and asks, no as the default; an update takes out program files that are no longer used', () => {
    const prog = path.join(efaHome, 'program'); const manifest = path.join(prog, '.claude-plugin', 'plugin.json');
    fs.writeFileSync(settings, JSON.stringify(foreign)); assert.equal(setup([], ENTER).status, 0);
    const set = version => fs.writeFileSync(manifest, JSON.stringify({ name: 'executive-function-assist', version }));
    set('0.3.0'); const text = fs.readFileSync(settings, 'utf8');
    for (const a of ['\n', 'n\n']) { const r = setup([], a); assert.equal(r.status, 0); assert.match(r.stdout, /Version 0\.3\.0 is on this computer, which is newer than this one \(0\.2\.1\)\. Put the older one in its place\? \(y\/N\)/); assert.match(r.stdout, /Nothing was changed/); }
    assert.equal(JSON.parse(fs.readFileSync(manifest, 'utf8')).version, '0.3.0'); assert.equal(fs.readFileSync(settings, 'utf8'), text);
    const old = ['scripts/old-part.js', 'scripts/lib/deep.js', 'rules/OLD.md', 'Executive Function Assist Old Thing for Claude.cmd'].map(n => write(path.join(prog, n), 'x'));
    const mine = write(path.join(prog, 'my note.txt'), 'x');
    assert.equal(setup([], 'y\n' + ENTER).status, 0); assert.equal(JSON.parse(fs.readFileSync(manifest, 'utf8')).version, VERSION);
    for (const f of old) assert(!fs.existsSync(f), f); assert(!fs.existsSync(path.join(prog, 'scripts', 'lib'))); assert(fs.existsSync(mine)); fs.rmSync(mine);
    assert.match(setup(['--check'], '').stdout, /Everything is in place/); setup(['--remove'], 'yes\n');
  });
  await step('which version is older: numbers are compared, not letters', () => {
    for (const [a, b] of [['0.1.0', '0.2.0'], ['0.9.0', '0.10.0'], ['', '0.2.0'], ['0.2.0', '1.0.0']]) { assert(older(a, b), a + ' ' + b); assert(!older(b, a)); }
    assert(!older('0.2.0', '0.2.0'));
  });
  await step('a settings file with a permissions part in another form is left alone', () => {
    for (const p of [[], { allow: 'x' }]) {
      const text = JSON.stringify({ permissions: p }); fs.writeFileSync(settings, text);
      assert.equal(setup([], ENTER).status, 1); assert.equal(fs.readFileSync(settings, 'utf8'), text);
    }
  });
  await step('a settings file that is not valid JSON is left alone, and the failure is one plain sentence', () => {
    fs.writeFileSync(settings, '{ not json');
    const r = setup([], ENTER);
    assert.equal(r.status, 1); assert.equal(fs.readFileSync(settings, 'utf8'), '{ not json');
    assert.match(r.stdout, /Something did not work: Claude's settings file could not be read/);
    assert(!/at .*\.js:\d+/.test(r.stdout), 'no stack trace on screen');
    assert.match(setup(['--check'], '').stdout, /could not be read/);
  });
  await step('the plugin manifest, the marketplace file and the plugin hooks file are valid and agree', () => {
    const m = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
    assert.equal(m.name, 'executive-function-assist'); assert.equal(m.version, VERSION); assert.equal(m.description, 'for ADHD and executive dysfunction');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, VERSION);
    assert(fs.readFileSync(path.join(root, 'README.md'), 'utf8').includes('\nVersion ' + VERSION + '. '));
    const mk = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
    assert.equal(mk.plugins[0].name, m.name);
    const hk = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
    assert.deepEqual(hk.SessionStart[0].hooks.map(h => h.command.match(/hook\.js" session-start (\w+)$/)[1]), H.START);
    assert.equal(hk.SessionStart.length, 1); assert(!('matcher' in hk.SessionStart[0]), 'no SessionStart matcher in hooks.json');
    assert.match(hk.UserPromptSubmit[0].hooks[0].command, /hook\.js" prompt$/);
  });
  await step('the plugin route command line runs too (CLAUDE_PLUGIN_ROOT set, through a shell)', () => {
    const hk = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
    const cmd = hk.SessionStart[0].hooks[0].command.replace('${CLAUDE_PLUGIN_ROOT}', root.split(path.sep).join('/'));
    const r = spawnSync(cmd, { shell: true, input: '{}', env, encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stderr); assert.match(ctx(r), /Working rules\./);
  });
  await step('the .cmd files have Windows line endings and start the right script', () => {
    for (const [kind, arg] of [['Setup', ''], ['Check', ' --check'], ['Remove', ' --remove']]) {
      const t = fs.readFileSync(path.join(root, 'Executive Function Assist ' + kind + ' for Claude.cmd'), 'utf8');
      assert(!/[^\r]\n/.test(t), kind + ' has a bare LF');
      assert(t.includes('node "%~dp0scripts\\setup.js"' + arg + '\r\n'), kind);
    }
  });
  await step('the guide quotes the steps the setup window prints, and the HTML guide is current', () => {
    const g = fs.readFileSync(path.join(root, 'GUIDE-CLAUDE.md'), 'utf8');
    for (const bit of ['If the Claude app is open, close it fully', 'three lines at the very', 'click **File**, then click **Exit**', 'looks like `</>`', '**+ New** at the top of the list on the left', 'What are your working rules?'])
      assert(g.includes(bit), bit);
    for (const bit of ['If the Claude app is open, close it fully', 'three lines at the very', 'click File, then click Exit', 'looks like </>', '+ New at the top of the list on the left', 'What are your working rules?'])
      assert(S.STEPS.join(' ').includes(bit), bit);
    assert(g.includes('Smart App Control blocked a file that may be unsafe') && g.includes('Windows protected your PC'), 'both warnings named');
    assert(g.indexOf('Unblock') < g.indexOf('Extract All'), 'Unblock comes before Extract All in Part 1');
    assert(g.includes('Type `yes`') && /small or capital letters/i.test(g), 'Remove says small letters work');
    const setupText = fs.readFileSync(path.join(root, 'scripts', 'setup.js'), 'utf8') + fs.readFileSync(path.join(root, 'scripts', 'about.js'), 'utf8');
    for (const bit of ['What matters most to you right now?', 'Which days do you work?', 'From when to when do you work?', 'Keep this on?']) assert(g.includes(bit) && setupText.includes(bit), bit);
    const html = path.join(root, 'Executive Function Assist Guide for Claude.html');
    assert.equal(fs.readFileSync(html, 'utf8'), require('../scripts/build-guide').render(g), 'run node scripts/build-guide.js');
  });
  await step('the rules of 0.1.0 are gone everywhere: their number and their parts stand in no shipped text', () => {
    for (const f of ['README.md', 'GUIDE-CLAUDE.md', 'Executive Function Assist Guide for Claude.html', 'rules/RULES.md', 'scripts/hook.js', 'scripts/setup.js', 'package.json', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'hooks/hooks.json'])
      assert(!/\b48\b|forty-eight|part \d of \d/i.test(fs.readFileSync(path.join(root, f), 'utf8')), f);
  });
  await step('the test question: the rules, the setup window, the guide and the README name the same first words of the answer', () => {
    const first = 'I follow the nine Executive Function Assist rules';
    assert(rulesText.includes('I answer in one line that starts with "' + first + ':"'));
    for (const t of [S.STEPS[3], ...['GUIDE-CLAUDE.md', 'README.md'].map(f => fs.readFileSync(path.join(root, f), 'utf8'))]) assert(t.replace(/\s+/g, ' ').includes('If the answer starts with "' + first + '", it is working.'));
  });
  await step('the guide says when the last question is not asked, and what Enter does the next time', () => {
    const g = fs.readFileSync(path.join(root, 'GUIDE-CLAUDE.md'), 'utf8').replace(/\s+/g, ' '); const part = g.slice(g.indexOf('## Part 3.'), g.indexOf('## Part 4.'));
    assert.match(part, /last question is not asked when Continuum is on your computer and does this already, and when you run Setup again, \*\*Enter\*\* keeps your answer of last time\./);
  });
  await step('the guide, when the zip is extracted a second time: what to choose when Windows asks, and which folder', () => {
    const g = fs.readFileSync(path.join(root, 'GUIDE-CLAUDE.md'), 'utf8');
    assert.match(g, /When Windows asks, choose\s+\*\*Replace the files in the destination\*\*\.\r?\n4\. In that folder, double-click/); assert(!/the new folder/.test(g));
  });
  await step('the guide says, before the step that types the question, that the app can ask to sign in again', () => {
    const g = fs.readFileSync(path.join(root, 'GUIDE-CLAUDE.md'), 'utf8'); const part = g.slice(g.indexOf('## Part 4.'), g.indexOf('## Part 5.'));
    assert.match(part, /\*\*Sign in again\*\* at the top of the\s+window/); assert(part.indexOf('Sign in again') < part.indexOf('What are your working rules?'));
  });
  await step('the README and the guide say that a weekly update that is already running finishes by itself after off', () => {
    for (const f of ['README.md', 'GUIDE-CLAUDE.md']) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /already\s+(running|doing)[\s\S]{0,80}finishes by itself/, f);
  });
  await step('privacy scan: no email addresses, no user folder paths and not this computer\'s user name in any file', () => {
    // Generic checks only: this file holds no private words. The user name is read from the environment at run time.
    const user = String(process.env.USERNAME || process.env.USER || (() => { try { return os.userInfo().username; } catch (_) { return ''; } })()).trim();
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const files = [];
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
      if (e.name === '.git') return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else files.push(p);
    });
    walk(root);
    for (const f of files) {
      const t = fs.readFileSync(f, 'utf8');
      assert(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(t), path.relative(root, f) + ' holds an email address');
      assert(!/[A-Z]:[\\/]+Users[\\/]+[^\\/\s"'<>]+/i.test(t), path.relative(root, f) + ' holds a user folder path');
      if (user.length >= 3) assert(!new RegExp('(^|[^A-Za-z0-9])' + esc(user) + '($|[^A-Za-z0-9])', 'i').test(t), path.relative(root, f) + ' holds this computer\'s user name');
    }
    console.log('      scanned ' + files.length + ' files');
  });
  fs.rmSync(efaHome, { recursive: true, force: true }); fs.rmSync(settings, { force: true });
  await require('./lists-and-place')();
  await require('./memory-update')();
  console.log('\nAll ' + total() + ' checks passed.');
} finally { clean(); } })().catch(e => { console.error(e); process.exit(1); });
