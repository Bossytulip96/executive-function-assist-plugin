'use strict';
// All checks, in a throwaway folder: USERPROFILE, HOME and CLAUDE_CONFIG_DIR point into a new temporary folder,
// so the real Claude settings and the real profile are never read or written. Run: node test/run-tests.js
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const H = require('../scripts/hook');

const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'efa-test-')));
const home = path.join(temp, 'home');
const claudeDir = path.join(temp, 'claude');
const settings = path.join(claudeDir, 'settings.json');
const efaHome = path.join(home, '.executive-function-assist');
const env = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: claudeDir };
delete env.EFA_HOME; delete env.CLAUDE_PLUGIN_ROOT;
let count = 0;
function step(name, fn) { fn(); count++; console.log('PASS ' + count + ': ' + name); }
function run(script, args, input, extra = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: temp, env: { ...env, ...extra }, input, encoding: 'utf8', timeout: 30000 });
  assert.ifError(r.error);
  return r;
}
const hook = (args, input, extra) => run(path.join(root, 'scripts', 'hook.js'), args, input, extra);
const setup = (args, answers) => run(path.join(root, 'scripts', 'setup.js'), args, answers);
const ctx = r => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
const ourEntries = data => Object.entries(data.hooks || {}).flatMap(([e, gs]) => gs.flatMap(g => g.hooks.map(h => ({ e, m: g.matcher, h }))))
  .filter(x => Array.isArray(x.h.args) && /scripts\/hook\.js$/.test(x.h.args[0]));
const read = () => JSON.parse(fs.readFileSync(settings, 'utf8'));
const rulesText = fs.readFileSync(H.RULES, 'utf8');

try {
  step('the rules file holds exactly rules 1 to 48, in order, each with a bold title, a When line and an Example line', () => {
    const nums = [...rulesText.matchAll(/^\*\*(\d+)\. [^*]+\*\*/gm)].map(m => Number(m[1]));
    assert.deepEqual(nums, Array.from({ length: 48 }, (_, i) => i + 1));
    const blocks = rulesText.split(/\n(?=\*\*\d+\. )/).slice(1);
    for (const b of blocks) { assert.match(b, /\n- When: .+/, b.slice(0, 40)); assert.match(b, /\n- Example: .+/, b.slice(0, 40)); }
  });
  step('the nine headings are there, in order', () => {
    const heads = [...rulesText.matchAll(/^## (.+)$/gm)].map(m => m[1]);
    assert.deepEqual(heads, ['How I reply to you', 'Before I do anything', 'Checking and testing', 'When you correct me', 'Who does the work',
      'What I may do on my own', 'Messages in your name', 'The absolutes', 'Teach as we go']);
  });
  step('the rules fit the hook lines: at most ' + H.PARTS + ' parts, each under 10,000 characters with its header, nothing lost', () => {
    const parts = H.parts();
    assert(parts.length <= H.PARTS, parts.length + ' parts');
    for (let i = 0; i < parts.length; i++) {
      const len = (H.header(i + 1, parts.length, false) + '\n\n' + parts[i]).length;
      const lenOff = (H.header(i + 1, parts.length, true) + '\n\n' + parts[i]).length;
      assert(len < 10000 && lenOff < 10000, 'part ' + (i + 1) + ': ' + len + '/' + lenOff);
      console.log('      part ' + (i + 1) + ': ' + len + ' characters');
    }
    assert.equal(parts.join('\n').replace(/\s+/g, ' '), rulesText.trim().replace(/\s+/g, ' '));
  });
  step('SessionStart: each part prints valid hook JSON; together they hold all 48 rules; part 4 prints nothing', () => {
    const input = JSON.stringify({ session_id: 's1', hook_event_name: 'SessionStart', source: 'startup' });
    let all = '';
    for (let n = 1; n <= H.PARTS; n++) {
      const r = hook(['session-start', String(n)], input);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
      const out = JSON.parse(r.stdout);
      assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
      assert.match(out.hookSpecificOutput.additionalContext, new RegExp('Working rules, part ' + n + ' of 3'));
      assert.match(out.hookSpecificOutput.additionalContext, /STATUS: ON/);
      all += out.hookSpecificOutput.additionalContext;
    }
    for (let i = 1; i <= 48; i++) assert(all.includes('**' + i + '. '), 'rule ' + i);
    assert.match(all, /stop executive function assist/);
    const r4 = hook(['session-start', '4'], input);
    assert.equal(r4.status, 0); assert.equal(r4.stdout, '');
  });
  step('the hook never blocks: broken input, no input and an unknown mode all exit 0', () => {
    for (const [args, input] of [[['session-start', '1'], 'not json'], [['session-start', '1'], ''], [['prompt'], '{{'], [['nonsense'], '{}'], [[], '']]) {
      const r = hook(args, input);
      assert.equal(r.status, 0, args.join(' ')); assert.equal(r.stderr, '');
    }
    assert.match(ctx(hook(['session-start', '1'], 'not json')), /part 1 of 3/, 'broken input still prints the rules');
  });
  step('the on and off phrases: the phrase alone, any case, with punctuation or "please"; longer sentences do not count', () => {
    for (const t of ['stop executive function assist', 'Stop Executive Function Assist.', 'please stop executive function assist!', 'executive function assist off', 'Turn off executive function assist please'])
      assert.equal(H.phrase(t), 'off', t);
    for (const t of ['start executive function assist', 'START executive function assist', 'executive function assist on', 'turn on executive function assist'])
      assert.equal(H.phrase(t), 'on', t);
    for (const t of ['how do I stop executive function assist?', 'stop', 'executive function assist', 'do not stop executive function assist', ''])
      assert.equal(H.phrase(t), null, t);
  });
  step('off for one session: the off file is written, every SessionStart part of that session says OFF, another session stays ON', () => {
    const extra = { EFA_HOME: efaHome };
    const r = hook(['prompt'], JSON.stringify({ session_id: 'abc-1', hook_event_name: 'UserPromptSubmit', prompt: 'Stop executive function assist.' }), extra);
    assert.equal(r.status, 0); assert.match(ctx(r), /turned the working rules OFF/);
    assert(fs.existsSync(path.join(efaHome, 'sessions', 'abc-1.off')));
    for (let n = 1; n <= 3; n++) assert.match(ctx(hook(['session-start', String(n)], JSON.stringify({ session_id: 'abc-1', source: 'compact' }), extra)), /STATUS: OFF/);
    assert.match(ctx(hook(['session-start', '1'], JSON.stringify({ session_id: 'other', source: 'startup' }), extra)), /STATUS: ON/);
  });
  step('on again: the off file is removed and the session is ON; an ordinary message prints nothing', () => {
    const extra = { EFA_HOME: efaHome };
    const r = hook(['prompt'], JSON.stringify({ session_id: 'abc-1', prompt: 'start executive function assist' }), extra);
    assert.match(ctx(r), /back ON/);
    assert(!fs.existsSync(path.join(efaHome, 'sessions', 'abc-1.off')));
    assert.match(ctx(hook(['session-start', '1'], JSON.stringify({ session_id: 'abc-1' }), extra)), /STATUS: ON/);
    const plain = hook(['prompt'], JSON.stringify({ session_id: 'abc-1', prompt: 'Help me sort my email.' }), extra);
    assert.equal(plain.status, 0); assert.equal(plain.stdout, '');
  });
  step('on again when the off file cannot be deleted: the reply says so in one plain sentence and never reports ON', () => {
    const extra = { EFA_HOME: efaHome };
    const stuck = path.join(efaHome, 'sessions', 'stuck-1.off');
    fs.mkdirSync(path.join(stuck, 'inside'), { recursive: true }); // a folder in its place cannot be deleted by the hook
    const r = hook(['prompt'], JSON.stringify({ session_id: 'stuck-1', prompt: 'start executive function assist' }), extra);
    assert.equal(r.status, 0, r.stderr);
    const said = ctx(r);
    assert.match(said, /could not be deleted, so the rules are still OFF/); assert.match(said, /one plain sentence/);
    assert(!/back ON/.test(said), 'must not report ON');
    assert(fs.existsSync(stuck));
    assert.match(ctx(hook(['session-start', '1'], JSON.stringify({ session_id: 'stuck-1' }), extra)), /STATUS: OFF/);
    fs.rmSync(stuck, { recursive: true, force: true });
  });
  step('off files are never deleted by age: an old one stays until that session says the on phrase', () => {
    const extra = { EFA_HOME: efaHome };
    const old = path.join(efaHome, 'sessions', 'old-1.off');
    fs.writeFileSync(old, 'x\n');
    const long = new Date(Date.now() - 400 * 864e5);
    fs.utimesSync(old, long, long);
    hook(['prompt'], JSON.stringify({ session_id: 'new-1', prompt: 'stop executive function assist' }), extra);
    assert(fs.existsSync(old), 'an old off file was deleted');
    assert.match(ctx(hook(['session-start', '1'], JSON.stringify({ session_id: 'old-1' }), extra)), /STATUS: OFF/);
    assert.match(ctx(hook(['prompt'], JSON.stringify({ session_id: 'old-1', prompt: 'start executive function assist' }), extra)), /back ON/);
    assert(!fs.existsSync(old));
    assert(!/30 \* 864e5|tidy\(/.test(fs.readFileSync(path.join(root, 'scripts', 'hook.js'), 'utf8')), 'no cleanup by age in hook.js');
  });
  step('a session id cannot reach outside the sessions folder', () => {
    const f = H.stateFile('..\\..\\evil/../x');
    assert.equal(path.basename(path.dirname(f)), 'sessions');
    assert.match(path.basename(f), /^[A-Za-z0-9._-]+\.off$/);
    assert.notEqual(path.basename(f), '..off');
  });
  step('Setup, "No": nothing is changed', () => {
    const r = setup([], 'n\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Nothing was changed/);
    assert(!fs.existsSync(settings)); assert(!fs.existsSync(path.join(efaHome, 'program')));
  });
  step('Setup, Enter: program copied, 4 hook lines written with the full node and script paths, the check passes', () => {
    const r = setup([], '\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Done\. Executive Function Assist is set up/);
    assert.match(r.stdout, /4 steps are left, in the Claude app/);
    const prog = path.join(efaHome, 'program');
    for (const f of ['scripts/hook.js', 'scripts/setup.js', 'rules/RULES.md', '.claude-plugin/plugin.json', 'LICENSE', 'Executive Function Assist Check for Claude.cmd'])
      assert(fs.existsSync(path.join(prog, f)), f);
    assert(!fs.existsSync(path.join(prog, 'test')) && !fs.existsSync(path.join(prog, '.git')));
    const data = read();
    const mine = ourEntries(data);
    assert.equal(mine.length, 4);
    assert.deepEqual(mine.map(x => x.e + ' ' + x.h.args.slice(1).join(' ')), ['SessionStart session-start 1', 'SessionStart session-start 2', 'SessionStart session-start 3', 'UserPromptSubmit prompt']);
    for (const { h } of mine) { assert.equal(h.command, process.execPath); assert(fs.existsSync(h.args[0]) && h.args[0].startsWith(prog.split(path.sep).join('/'))); }
    for (const x of mine) assert.equal(x.m, undefined, 'no matcher, so every kind of session start (a forked one too) gets the rules');
    assert.match(setup(['--check'], '').stdout, /Everything is in place/);
  });
  step('the hook line written to the settings file really runs and gives back part 1 of the rules', () => {
    const h = ourEntries(read())[0].h;
    const r = spawnSync(h.command, h.args, { input: JSON.stringify({ session_id: 'live', source: 'startup' }), env, encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0); assert.match(ctx(r), /Working rules, part 1 of 3/);
  });
  step('Setup a second time: the settings file is not rewritten and no copy is made', () => {
    const before = fs.readFileSync(settings);
    const r = setup([], '\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /already had the hook lines/);
    assert(fs.readFileSync(settings).equals(before));
    assert(!fs.existsSync(path.join(efaHome, 'claude-settings-copies')));
  });
  const foreign = { permissions: { allow: ['Bash(ls)'] }, model: 'sample', enabledPlugins: { 'x@y': true },
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo other-start' }] }], Stop: [{ hooks: [{ type: 'command', command: 'echo other-stop' }] }] } };
  step('Setup into a settings file with other settings and other hooks: all kept, ours added, a dated copy made', () => {
    fs.writeFileSync(settings, JSON.stringify(foreign, null, 4));
    const before = fs.readFileSync(settings, 'utf8');
    const r = setup([], '\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Copy of it as it was: .*settings-\d{8}-\d{6}\.json/);
    const data = read();
    for (const k of ['permissions', 'model', 'enabledPlugins']) assert.deepEqual(data[k], foreign[k]);
    assert.deepEqual(data.hooks.SessionStart[0], foreign.hooks.SessionStart[0]);
    assert.deepEqual(data.hooks.Stop, foreign.hooks.Stop);
    assert.equal(ourEntries(data).length, 4);
    const copies = fs.readdirSync(path.join(efaHome, 'claude-settings-copies'));
    assert.equal(copies.length, 1); assert.equal(fs.readFileSync(path.join(efaHome, 'claude-settings-copies', copies[0]), 'utf8'), before);
  });
  step('the dated copy is named with the computer\'s local date and time, not UTC', () => {
    const S = require('../scripts/setup');
    const d = new Date(2026, 0, 31, 23, 59, 58); // local time; in UTC this can already be the next day
    assert.equal(S.localStamp(d), '20260131-235958');
    const copy = fs.readdirSync(path.join(efaHome, 'claude-settings-copies'))[0];
    const today = S.localStamp().slice(0, 8);
    const yesterday = S.localStamp(new Date(Date.now() - 60000)).slice(0, 8);
    assert(copy.startsWith('settings-' + today) || copy.startsWith('settings-' + yesterday), copy + ' is not the local date');
  });
  step('Check names the problem when a hook line points at a script that is gone', () => {
    const script = path.join(efaHome, 'program', 'scripts', 'hook.js');
    fs.renameSync(script, script + '.away');
    const r = setup(['--check'], '');
    fs.renameSync(script + '.away', script);
    assert.match(r.stdout, /Not everything is in place yet:[\s\S]*no longer there/);
    assert.match(setup(['--check'], '').stdout, /Everything is in place/);
  });
  step('Remove, Enter only: nothing is changed', () => {
    const before = fs.readFileSync(settings);
    const r = setup(['--remove'], '\n');
    assert.match(r.stdout, /Nothing was changed/); assert(fs.readFileSync(settings).equals(before));
  });
  step('Remove, "yes" in small letters: only our 4 hook lines go, everything else stays, a copy is kept; Check then says what is missing', () => {
    const r = setup(['--remove'], 'yes\n');
    assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /Type yes to remove \(small or capital letters both work\)/);
    assert.match(r.stdout, /Done\. The Claude app will no longer use/);
    const data = read();
    assert.equal(ourEntries(data).length, 0);
    assert.deepEqual(data, foreign);
    assert.equal(fs.readdirSync(path.join(efaHome, 'claude-settings-copies')).length, 2);
    assert.match(setup(['--check'], '').stdout, /does not have the Executive Function Assist hook lines/);
    assert.match(setup(['--remove'], 'YES\n').stdout, /no Executive Function Assist hook lines to remove/);
  });
  step('a foreign hook whose path only contains the name survives Setup and Remove untouched', () => {
    const otherScript = path.join(temp, 'not-executive-function-assist', 'scripts', 'hook.js').split(path.sep).join('/');
    const other = { type: 'command', command: process.execPath, args: [otherScript, 'session-start', '1'], timeout: 10 };
    const otherCmd = { type: 'command', command: 'node "' + otherScript.replace('not-', 'my-') + '" prompt' };
    const start = { ...foreign, hooks: { ...foreign.hooks, SessionStart: [...foreign.hooks.SessionStart, { hooks: [other] }], UserPromptSubmit: [{ hooks: [otherCmd] }] } };
    fs.writeFileSync(settings, JSON.stringify(start));
    assert.equal(setup([], '\n').status, 0);
    const data = read();
    assert.deepEqual(data.hooks.SessionStart.slice(0, 2), start.hooks.SessionStart);
    assert.deepEqual(data.hooks.UserPromptSubmit[0], start.hooks.UserPromptSubmit[0]);
    assert.equal(ourEntries(data).filter(x => x.h.args[0].includes('/program/')).length, 4);
    assert.match(setup(['--remove'], 'YES\n').stdout, /Done\. The Claude app will no longer use/);
    assert.deepEqual(read(), start);
    assert.match(setup(['--check'], '').stdout, /does not have the Executive Function Assist hook lines/);
  });
  step('hook lines written by the earlier form (SessionStart with a matcher) are still recognized by Check, Setup and Remove', () => {
    const oldForm = () => {
      const d = read();
      for (const g of d.hooks.SessionStart) if (g.hooks.some(h => Array.isArray(h.args) && h.args[0].includes('/program/'))) g.matcher = 'startup|resume|clear|compact';
      fs.writeFileSync(settings, JSON.stringify(d));
    };
    fs.writeFileSync(settings, JSON.stringify(foreign));
    assert.equal(setup([], '\n').status, 0);
    oldForm();
    assert.match(setup(['--check'], '').stdout, /not complete or not current/);
    assert.match(setup([], '\n').stdout, /Done\. Executive Function Assist is set up/);
    const mine = ourEntries(read());
    assert.equal(mine.length, 4); for (const x of mine) assert.equal(x.m, undefined);
    assert.match(setup(['--check'], '').stdout, /Everything is in place/);
    oldForm();
    assert.match(setup(['--remove'], 'YES\n').stdout, /Done\. The Claude app will no longer use/);
    assert.deepEqual(read(), foreign);
  });
  step('a settings file that is not valid JSON is left alone, and the failure is one plain sentence', () => {
    fs.writeFileSync(settings, '{ not json');
    const r = setup([], '\n');
    assert.equal(r.status, 1); assert.equal(fs.readFileSync(settings, 'utf8'), '{ not json');
    assert.match(r.stdout, /Something did not work: Claude's settings file could not be read/);
    assert(!/at .*\.js:\d+/.test(r.stdout), 'no stack trace on screen');
    assert.match(setup(['--check'], '').stdout, /could not be read/);
  });
  step('the plugin manifest, the marketplace file and the plugin hooks file are valid and agree', () => {
    const m = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
    assert.equal(m.name, 'executive-function-assist'); assert.equal(m.version, '0.1.0'); assert.equal(m.description, 'for ADHD and executive dysfunction');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, '0.1.0');
    const mk = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
    assert.equal(mk.plugins[0].name, m.name);
    const hk = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
    assert.equal(hk.SessionStart[0].hooks.length, H.PARTS);
    assert.equal(hk.SessionStart.length, 1); assert(!('matcher' in hk.SessionStart[0]), 'no SessionStart matcher in hooks.json');
    assert.match(hk.UserPromptSubmit[0].hooks[0].command, /hook\.js" prompt$/);
  });
  step('the plugin route command line runs too (CLAUDE_PLUGIN_ROOT set, through a shell)', () => {
    const hk = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
    const cmd = hk.SessionStart[0].hooks[1].command.replace('${CLAUDE_PLUGIN_ROOT}', root.split(path.sep).join('/'));
    const r = spawnSync(cmd, { shell: true, input: '{}', env, encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stderr); assert.match(ctx(r), /part 2 of 3/);
  });
  step('the .cmd files have Windows line endings and start the right script', () => {
    for (const [kind, arg] of [['Setup', ''], ['Check', ' --check'], ['Remove', ' --remove']]) {
      const t = fs.readFileSync(path.join(root, 'Executive Function Assist ' + kind + ' for Claude.cmd'), 'utf8');
      assert(!/[^\r]\n/.test(t), kind + ' has a bare LF');
      assert(t.includes('node "%~dp0scripts\\setup.js"' + arg + '\r\n'), kind);
    }
  });
  step('the guide quotes the steps the setup window prints, and the HTML guide is current', () => {
    const g = fs.readFileSync(path.join(root, 'GUIDE-CLAUDE.md'), 'utf8');
    const S = require('../scripts/setup').STEPS;
    for (const bit of ['If the Claude app is open, close it fully', 'three lines at the very', 'click **File**, then click **Exit**', 'looks like `</>`', '**+ New** at the top of the list on the left', 'What are your working rules?'])
      assert(g.includes(bit), bit);
    for (const bit of ['If the Claude app is open, close it fully', 'three lines at the very', 'click File, then click Exit', 'looks like </>', '+ New at the top of the list on the left', 'What are your working rules?'])
      assert(S.join(' ').includes(bit), bit);
    assert(g.includes('Smart App Control blocked a file that may be unsafe') && g.includes('Windows protected your PC'), 'both warnings named');
    assert(g.indexOf('Unblock') < g.indexOf('Extract All'), 'Unblock comes before Extract All in Part 1');
    assert(g.includes('Type `yes`') && /small or capital letters/i.test(g), 'Remove says small letters work');    const html = path.join(root, 'Executive Function Assist Guide for Claude.html');
    assert.equal(fs.readFileSync(html, 'utf8'), require('../scripts/build-guide').render(g), 'run node scripts/build-guide.js');
  });
  step('privacy scan: no email addresses, no user folder paths and not this computer\'s user name in any file', () => {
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
  console.log('\nAll ' + count + ' checks passed.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
