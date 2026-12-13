'use strict';
// The weekly memory update: which folder, when it is due, the copy, one session only, the end of a run, the one line.
const { assert, fs, path, temp, home, claudeDir, settings, efaHome, step, hook, run, script, together, ctx, write, age, daysAgo } = require('./kit');
const M = require('../scripts/memory');
const about = require('../scripts/about');

const work = path.join(temp, 'my project (1)');
const projects = path.join(claudeDir, 'projects');
const mem = path.join(projects, M.slug(work), 'memory');
const input = { session_id: 'one', cwd: work };
const start = (i = input, extra) => hook(['session-start', 'memory'], i, extra);
const state = (dir = mem) => path.join(M.root(), M.keyOf(fs.realpathSync(dir)));
const tree = d => Object.fromEntries(fs.readdirSync(d, { recursive: true }).filter(n => fs.statSync(path.join(d, n)).isFile()).map(n => [n, fs.readFileSync(path.join(d, n), 'utf8')]));
function fill() {
  fs.rmSync(mem, { recursive: true, force: true });
  fs.rmSync(path.join(M.copies(), 'merged'), { recursive: true, force: true });
  write(path.join(mem, 'MEMORY.md'), '- [Work hours](work-hours.md) - nine to five\n- [Hours at work](hours%20at%20work.md) - the same thing\n- [Dog](dog.md) - Bo\n');
  write(path.join(mem, 'work-hours.md'), 'Works nine to five.\n');
  write(path.join(mem, 'hours at work.md'), 'Works nine to five, not on Friday.\n');
  write(path.join(mem, 'dog.md'), '---\ntype: user\n---\nThe dog is called Bo.\n');
  write(path.join(mem, 'more', 'deep.md'), 'In a folder of its own.\n');
}
// As if the last good run was so many days ago.
function since(days, dir = mem) {
  fs.rmSync(state(dir), { recursive: true, force: true });
  write(path.join(state(dir), 'first-seen'), daysAgo(days + 30)); write(path.join(state(dir), 'last-good'), daysAgo(days));
}
const sinceGood = () => Date.now() - Date.parse(fs.readFileSync(path.join(state(), 'last-good'), 'utf8').trim());
// The run that is waiting: its number, its folder and copy, and the file that ends it.
const waiting = () => fs.existsSync(state()) ? fs.readdirSync(state()).filter(n => /^run-/.test(n)) : [];
const current = () => {
  const names = waiting(); assert.equal(names.length, 1, names.join(' '));
  const id = names[0].slice(4, -5);
  return { id, ...JSON.parse(fs.readFileSync(path.join(state(), names[0]), 'utf8')), done: path.join(state(), 'done-' + id + '.md') };
};
const away = id => path.join(M.copies(), 'merged', id.slice(0, 10) + '-' + path.basename(state()));
// What a helper does when it merges "hours at work" into "work-hours".
const merge = (mark = 'MERGED into work-hours.md\n') => { write(path.join(mem, 'MEMORY.md'), '- [Work hours](work-hours.md)\n- [Dog](dog.md)\n'); write(path.join(mem, 'hours at work.md'), mark); };
const finishNow = () => write(current().done, 'done');
const nextDay = () => { for (const n of fs.readdirSync(state()).filter(x => x.startsWith('started-'))) { fs.rmSync(path.join(state(), n)); age(write(path.join(state(), 'started-2020-01-01'), 'one'), 1); } };
const say = (prompt = 'hi', id = 'x') => hook(['prompt'], { session_id: id, prompt });
const copiesOf = () => fs.existsSync(M.copies()) ? fs.readdirSync(M.copies()).filter(n => n !== 'merged').sort() : [];

module.exports = async () => {
  fs.mkdirSync(work, { recursive: true });
  await step('no memory folder, an empty one, or one without MEMORY.md: nothing is printed and nothing is made', () => {
    assert.equal(start().stdout, '');
    fs.mkdirSync(mem, { recursive: true }); assert.equal(start().stdout, '');
    write(path.join(mem, 'a.md'), 'x'); assert.equal(start().stdout, '');
    assert(!fs.existsSync(M.root()));
  });
  await step('the memory folder is found from the session folder, from a folder inside a git repository, from a worktree, and from the transcript path', () => {
    fill();
    const real = fs.realpathSync(mem);
    assert.equal(M.memoryFolder({ cwd: work }), real);
    const inside = path.join(work, 'deep', 'er'); fs.mkdirSync(inside, { recursive: true });
    assert.equal(M.memoryFolder({ cwd: inside }), null);
    fs.mkdirSync(path.join(work, '.git')); assert.equal(M.memoryFolder({ cwd: inside }), real);
    const tree2 = path.join(temp, 'elsewhere', 'tree'); write(path.join(tree2, '.git'), 'gitdir: ' + path.join(work, '.git', 'worktrees', 'tree').split(path.sep).join('/') + '\n');
    assert.equal(M.memoryFolder({ cwd: tree2 }), real);
    fs.rmSync(path.join(work, '.git'), { recursive: true });
    assert.equal(M.memoryFolder({ cwd: temp, transcript_path: path.join(projects, M.slug(work), 'abc.jsonl') }), real);
  });
  await step('autoMemoryDirectory counts from the person\'s own settings, never from a project folder; memory switched off means nothing to do', () => {
    const other = path.join(home, 'my notes'); write(path.join(other, 'MEMORY.md'), '- x\n');
    write(settings, JSON.stringify({ autoMemoryDirectory: '~/my notes' }));
    assert.equal(M.memoryFolder({ cwd: work }), fs.realpathSync(other));
    fs.rmSync(settings);
    write(path.join(work, '.claude', 'settings.json'), JSON.stringify({ autoMemoryDirectory: other }));
    assert.equal(M.memoryFolder({ cwd: work }), fs.realpathSync(mem));
    write(path.join(work, '.claude', 'settings.json'), JSON.stringify({ autoMemoryEnabled: false }));
    assert.equal(M.memoryFolder({ cwd: work }), null);
    fs.rmSync(path.join(work, '.claude'), { recursive: true });
    process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'; assert.equal(M.memoryFolder({ cwd: work }), null); delete process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY;
    // The app's documentation: 0 forces memory on even when the setting says off. Any other word leaves it to the setting.
    write(settings, JSON.stringify({ autoMemoryEnabled: false }));
    for (const [v, on] of [['0', true], ['false', false], ['', false], ['no', false], ['1', false]]) { process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = v; assert.equal(M.memoryFolder({ cwd: work }) !== null, on, v); }
    delete process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY; fs.rmSync(settings);
  });
  await step('the first week is quiet: the clock starts the first time the project is seen, and six days after a good run nothing happens', () => {
    assert.equal(start().stdout, ''); assert(fs.existsSync(path.join(state(), 'first-seen')));
    since(6.9); assert.equal(start().stdout, ''); assert.deepEqual(copiesOf(), []);
  });
  let copy;
  await step('seven days after the last good run: a checked copy of the whole folder first, then one short block with the steps', () => {
    since(7.1);
    const before = tree(mem);
    const t = ctx(start());
    assert(t.length < 4000, String(t.length)); assert.match(t, /weekly memory update is due/); assert.match(t, /not asked about it, and it is not mentioned in a reply/);
    assert(t.includes(fs.realpathSync(mem))); assert(t.includes(current().done)); assert.match(path.basename(current().done), /^done-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.md$/); assert(!/one line at the end/.test(t));
    copy = current().copy;
    assert(t.includes(path.join(copy, 'memory')));
    assert.match(path.relative(M.copies(), copy), /^\d{4}-\d\d-\d\d[\\/]/);
    assert.deepEqual(tree(path.join(copy, 'memory')), before); assert(M.isWhole(copy));
    assert.deepEqual(tree(mem), before, 'the hook changed nothing in the memory folder');
  });
  await step('the same day it is not handed out again, whatever session starts; not finished means due again the next day, with what was wrong', () => {
    assert.equal(start().stdout, ''); assert.equal(start({ ...input, session_id: 'two' }).stdout, '');
    nextDay();
    write(path.join(state(), 'not-finished.txt'), 'MEMORY.md has no link to dog.md\n');
    const t = ctx(start({ ...input, session_id: 'two' }));
    assert.match(t, /The last try was not finished\. Still wrong then: MEMORY\.md has no link to dog\.md/);
  });
  await step('a run that started an hour ago, on the other side of midnight, still counts', () => {
    since(8); age(write(path.join(state(), 'started-2020-01-01'), 'one'), 1 / 24);
    assert.equal(start().stdout, '');
  });
  await step('the end of a run: a wrong index is not a good run, and only Claude hears what is wrong', () => {
    since(8); ctx(start());
    write(path.join(mem, 'hours at work.md'), 'MERGED into work-hours.md\n');
    write(path.join(mem, 'new.md'), 'A new one.\n');
    const done = finishNow();
    const t = ctx(say('thanks', 'one')); assert(t.includes(done));
    assert.match(t, /not finished yet/); assert.match(t, /MEMORY\.md links to hours at work\.md, which was merged/); assert.match(t, /MEMORY\.md has no link to new\.md/); assert.match(t, /the person hears nothing/);
    assert(!fs.existsSync(done)); assert(fs.existsSync(path.join(mem, 'hours at work.md')));
    assert.equal(hook(['prompt'], { session_id: 'one', prompt: 'thanks' }).stdout, '', 'said once');
  });
  await step('the end of a run: when all is right it is recorded, the text the merged file had is kept for good, the file leaves the memory folder, and the next week starts', () => {
    write(path.join(mem, 'MEMORY.md'), '- [Work hours](work-hours.md) - nine to five, not on Friday\n- [Dog](dog.md#name) - Bo\n- [New](<new.md>)\n');
    const { copy: here } = current(); const { id } = current(); finishNow();
    assert.equal(say('hello', 'two').stdout, '');
    assert.equal(fs.readFileSync(path.join(away(id), 'hours at work.md'), 'utf8'), 'Works nine to five, not on Friday.\n'); assert(M.isWhole(here));
    assert.deepEqual(fs.readdirSync(away(id)), ['hours at work.md'], 'the line that only says it was merged is not kept next to it');
    assert(!fs.existsSync(path.join(mem, 'hours at work.md'))); assert(fs.existsSync(path.join(mem, 'new.md')));
    const run1 = path.join(M.copies(), copiesOf().pop());
    assert(Object.values(tree(run1)).includes('Works nine to five, not on Friday.\n'));
    assert(sinceGood() < 60000);
    assert.deepEqual(waiting(), []);
    assert.equal(start().stdout, '');
  });
  await step('a memory file is never deleted: one the app writes in at the last moment goes back, and the run is not finished', () => {
    since(8); fill(); ctx(start());
    const run1 = current();
    write(path.join(mem, 'MEMORY.md'), '- [Work hours](work-hours.md)\n- [Dog](dog.md)\n'); write(path.join(mem, 'hours at work.md'), 'MERGED into work-hours.md\n'); finishNow();
    const rename = fs.renameSync; // the app writes right between the look and the move
    fs.renameSync = (from, to) => { if (path.basename(from) === 'hours at work.md') fs.writeFileSync(from, 'Just written by the app.\n'); return rename(from, to); };
    let r; try { r = M.finish(state(), run1.id); } finally { fs.renameSync = rename; }
    assert.equal(r.ok, false); assert.match(r.wrong.join(), /hours at work\.md was written in again/);
    assert.equal(fs.readFileSync(path.join(mem, 'hours at work.md'), 'utf8'), 'Just written by the app.\n');
    assert.equal(fs.readFileSync(path.join(away(run1.id), 'hours at work.md'), 'utf8'), 'Works nine to five, not on Friday.\n');
    assert.equal(fs.readFileSync(path.join(away(run1.id), 'hours at work-2.md'), 'utf8'), 'Just written by the app.\n');
    assert(sinceGood() > 7 * 864e5);
  });
  await step('a merged file that cannot be moved (another drive, or open in a program) stays where it is, the text it had is kept, and the run is not finished', () => {
    since(8); fill(); ctx(start());
    const run1 = current();
    write(path.join(mem, 'MEMORY.md'), '- [Work hours](work-hours.md)\n- [Dog](dog.md)\n'); write(path.join(mem, 'hours at work.md'), 'MERGED into work-hours.md\n'); finishNow();
    const before = tree(mem); const rename = fs.renameSync; const folder = away(run1.id);
    fs.renameSync = (from, to) => { if (to.includes(path.sep + 'merged' + path.sep)) throw Object.assign(new Error('another drive'), { code: 'EXDEV' }); return rename(from, to); };
    let r; try { r = M.finish(state(), run1.id); } finally { fs.renameSync = rename; }
    assert.equal(r.ok, false); assert.match(r.wrong.join(), /hours at work\.md was merged but could not be put away/);
    assert.deepEqual(tree(mem), before); assert.deepEqual(tree(folder), { 'hours at work.md': 'Works nine to five, not on Friday.\n' }); assert(sinceGood() > 7 * 864e5); assert.equal(current().id, run1.id);
  });
  await step('a memory folder on another drive than the copies: the helper is told to merge nothing, so the run can still be finished', () => {
    const other = process.platform === 'win32' ? ['D:\\notes\\memory', 'C:\\copies\\x'] : null;
    if (other) { assert.match(M.steps(...other, 'done'), /merge none\. This folder is on another drive/); assert(!/MERGED into/.test(M.steps(...other, 'done'))); }
    assert.match(M.steps(mem, M.copies(), 'done'), /MERGED into/);
  });
  await step('a newer run that starts while an older one is being ended: the older one records nothing and leaves the bookkeeping of the newer one alone', () => {
    since(8); fill(); ctx(start());
    const run1 = current(); write(path.join(state(), 'used-5'), ''); write(path.join(state(), 'told-1'), '');
    write(path.join(mem, 'MEMORY.md'), '- [Work hours](work-hours.md)\n- [Dog](dog.md)\n'); write(path.join(mem, 'hours at work.md'), 'MERGED into work-hours.md\n'); finishNow();
    const rename = fs.renameSync; const good = fs.readFileSync(path.join(state(), 'last-good'), 'utf8');
    fs.renameSync = (from, to) => { rename(from, to); if (to.includes(path.sep + 'merged' + path.sep)) { fs.rmSync(path.join(state(), 'run-' + run1.id + '.json')); write(path.join(state(), 'run-2030-01-01-aaaaaaaa.json'), JSON.stringify({ dir: mem, copy: run1.copy })); } };
    let r; try { r = M.finish(state(), run1.id); } finally { fs.renameSync = rename; }
    assert.equal(r, null); assert.equal(fs.readFileSync(path.join(state(), 'last-good'), 'utf8'), good);
    for (const n of ['run-2030-01-01-aaaaaaaa.json', 'used-5', 'told-1']) assert(fs.existsSync(path.join(state(), n)), n);
  });
  await step('a helper that ends after a newer run has started cannot finish that one: its file is thrown away, the newer run still waits', () => {
    since(8); fill(); ctx(start()); const first = current();
    nextDay(); ctx(start()); const second = current();
    assert.notEqual(first.id, second.id);
    write(first.done, 'done'); assert.equal(say().stdout, '');
    assert(!fs.existsSync(first.done)); assert(sinceGood() > 7 * 864e5); assert.equal(current().id, second.id);
    write(second.done, 'done'); assert.equal(say().stdout, ''); assert(sinceGood() < 60000);
  });
  await step('a check that fails is left to the session whose helper is still at it: no other session or start takes it; a good one is recorded by any', () => {
    since(8); fill(); ctx(start()); const run1 = current();
    write(path.join(mem, 'new.md'), 'x'); finishNow();
    assert.equal(start({ ...input, session_id: 'two' }).stdout, ''); assert.equal(say('hello', 'two').stdout, ''); assert.equal(start().stdout, '');
    assert(fs.existsSync(run1.done)); assert(!fs.existsSync(path.join(state(), 'not-finished.txt')));
    assert.match(ctx(say('hello', 'one')), /MEMORY\.md has no link to new\.md/); assert(!fs.existsSync(run1.done));
    write(path.join(mem, 'MEMORY.md'), fs.readFileSync(path.join(mem, 'MEMORY.md'), 'utf8') + '- [New](new.md)\n'); finishNow();
    assert.equal(start({ ...input, session_id: 'two' }).stdout, ''); assert(sinceGood() < 60000);
    // Nobody came back to it: the next day it is taken up with what was wrong.
    since(8); fill(); ctx(start()); write(path.join(mem, 'new.md'), 'x'); const run2 = current(); finishNow(); nextDay();
    const name = path.join(state(), 'run-' + run2.id + '.json'); fs.writeFileSync(name, fs.readFileSync(name, 'utf8').replace(/"started": "[^"]+"/, '"started": "' + new Date(Date.now() - 864e5).toISOString() + '"'));
    assert.match(ctx(start({ ...input, session_id: 'two' })), /Still wrong then: MEMORY\.md has no link to new\.md/);
  });
  await step('a done file without a run, with another number or with a strange name records nothing', () => {
    since(8);
    for (const n of ['done.md', 'done-.md', 'done-2026-01-01-00000000.md']) write(path.join(state(), n), 'done');
    say(); assert(sinceGood() > 7 * 864e5); assert(!fs.existsSync(path.join(state(), 'done-2026-01-01-00000000.md')));
  });
  await step('the same by command: memory-done with the project and the number of the run records it, or says that nothing waits', () => {
    since(8); fill(); ctx(start());
    const key = path.basename(state()); const { id } = current();
    const by = (...a) => run(script('hook.js'), ['memory-done', ...a], '');
    for (const a of [[key], [key, '2026-01-01-00000000'], ['..\\..', id]]) { const r = by(...a); assert.equal(r.status, 0); assert.match(r.stdout, /No weekly memory update with that name and number is waiting/); }
    assert.match(by(key, id).stdout, /^The good run is recorded\./); assert.match(by(key, id).stdout, /is waiting/);
  });
  await step('the index: only real links count, by whole names; a name in a sentence is no link; a [[name]] without its file is wrong', () => {
    const d = path.join(temp, 'names'); const names = ['tax.md', 'taxes.md', 'sales tax.md', 'm\u00fcnchen.md', 'plan (1).md'];
    for (const n of names) write(path.join(d, n), 'x');
    const wrong = index => { write(path.join(d, 'MEMORY.md'), index); return M.check(d).wrong; };
    const rest = '- [Taxes](taxes.md) about tax\n- [S](sales%20tax.md "Sales")\n- [[m\u00fcnchen|the city]]\n- [P](plan (1).md)\n';
    assert.deepEqual(wrong(rest + '- see sales tax.md and tax.md for more\n'), ['MEMORY.md has no link to tax.md']);
    assert.deepEqual(wrong(rest + '- [T](./Tax.md#top)\n- [web](https://example.org/a.md) [up](../x.md) [MEMORY](MEMORY.md)\n'), []);
    assert.deepEqual(wrong('- [[tax]] [[taxes.md]] [[sales tax#a]] [M](m%C3%BCnchen.md)\n- [P](<plan (1).md>)\n'), []);
    assert.deepEqual(wrong(rest + '- [[tax]]\n- [[old house]]\n- [G](gone.md)\n'), ['MEMORY.md links to gone.md, which is not there', 'MEMORY.md links to old house.md, which is not there']);
  });
  await step('a memory folder that cannot be read is a failed check, never an empty one', () => {
    const open = fs.opendirSync; fs.opendirSync = () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); };
    let r; try { r = M.check(mem); } finally { fs.opendirSync = open; }
    assert.deepEqual(r.wrong, ['the memory folder could not be read']);
    assert.deepEqual(M.check(path.join(temp, 'not there')).wrong, ['the memory folder could not be read']);
  });
  await step('a file that is bigger when it is opened than when it was counted: no more is read than the limit leaves, and there is no copy', () => {
    const d = path.join(temp, 'grows'); write(path.join(d, 'MEMORY.md'), '- x\n'); const f = write(path.join(d, 'a.md'), 'small');
    const attempt = change => {
      const open = fs.openSync; const read = fs.readSync; let bytes = 0;
      fs.openSync = (p, ...a) => { if (p === f) { fs.openSync = open; change(); } return open(p, ...a); }; fs.readSync = (...a) => { const n = read(...a); bytes += n; return n; };
      try { assert.throws(() => M.copyFolder(d, 'grows'), /too big|being written in/); } finally { fs.openSync = open; fs.readSync = read; }
      return bytes;
    };
    assert(attempt(() => fs.truncateSync(f, 31 * 1024 * 1024)) < 1000);
    fs.writeFileSync(f, 'small'); const stat = fs.fstatSync; // it grows after it was measured
    fs.fstatSync = (...a) => { const s = stat(...a); if (s.size === 5) { fs.fstatSync = stat; fs.appendFileSync(f, ' and more'); } return s; };
    try { assert(attempt(() => {}) < 1000); } finally { fs.fstatSync = stat; }
    fs.rmSync(d, { recursive: true });
  });
  await step('eight sessions at the same second: one copy, one block', async () => {
    for (let round = 0; round < 3; round++) {
      since(8); fs.rmSync(M.copies(), { recursive: true, force: true });
      const out = await together(Array.from({ length: 8 }, (_, i) => [['session-start', 'memory'], { session_id: 'r' + i, cwd: work }]));
      assert(out.every(r => r.status === 0)); assert.equal(out.filter(r => r.stdout).length, 1);
      assert.equal(copiesOf().length, 1); assert.equal(fs.readdirSync(path.join(M.copies(), copiesOf()[0])).length, 1);
    }
    finishNow();
    await together(Array.from({ length: 6 }, (_, i) => [['prompt'], { session_id: 'r' + i, prompt: 'hi' }]));
    assert.deepEqual(waiting(), []); assert(!fs.readdirSync(state()).some(n => /^(done|taken)/.test(n)));
  });
  await step('the last eight copies of a project stay; an older one goes only when it is ours and eight whole newer ones are there', () => {
    fs.rmSync(M.copies(), { recursive: true, force: true });
    const key = path.basename(state()); const real = fs.realpathSync(mem);
    const at = d => new Date(2026, 0, d, 12);
    for (let d = 1; d <= 10; d++) M.copyFolder(real, key, at(d));
    M.copyFolder(real, 'another-project-12345678', at(1));
    write(path.join(M.copies(), '2026-01-01', key + '-not-ours', 'keep.txt'), 'x'); write(path.join(M.copies(), 'my own folder', 'keep.txt'), 'x');
    // The same size, another text: only the stored hash shows that it is not whole, so it does not count as one of the eight.
    const dog = path.join(M.copies(), '2026-01-10', key, 'memory', 'dog.md'); fs.writeFileSync(dog, fs.readFileSync(dog, 'utf8').replace('Bo', 'Bu'));
    const left = () => copiesOf().filter(d => fs.existsSync(path.join(M.copies(), d, key)));
    M.prune(key, Date.now() - 1); assert.equal(left().length, 10, 'no time to check means nothing goes');
    M.prune(key);
    const days = left();
    assert.deepEqual(days, ['2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10']);
    assert(fs.existsSync(path.join(M.copies(), '2026-01-01', 'another-project-12345678'))); assert(fs.existsSync(path.join(M.copies(), '2026-01-01', key + '-not-ours', 'keep.txt'))); assert(fs.existsSync(path.join(M.copies(), 'my own folder', 'keep.txt')));
    fs.rmSync(M.copies(), { recursive: true, force: true });
  });
  await step('the text a merged file had stays for good, word for word: nine more weekly copies later the copy of that run is gone and the text is there', () => {
    since(8); fill(); ctx(start()); const run1 = current();
    const text = fs.readFileSync(path.join(mem, 'hours at work.md')); merge(); finishNow(); say(); assert(!fs.existsSync(path.join(mem, 'hours at work.md')));
    const key = path.basename(state()); const kept = path.join(away(run1.id), 'hours at work.md'); assert(fs.existsSync(kept));
    for (let d = 1; d <= 9; d++) M.copyFolder(fs.realpathSync(mem), key, new Date(2040, 0, d, 12));
    M.prune(key); assert(!fs.existsSync(run1.copy)); assert(fs.readFileSync(kept).equals(text));
    fs.rmSync(M.copies(), { recursive: true, force: true }); fill();
  });
  await step('a file that was merged in a run that was not finished: ten days later its text is still found, kept for good, and only then do old copies go', () => {
    since(8); fill(); const text = fs.readFileSync(path.join(mem, 'hours at work.md')); const key = path.basename(state()); const real = fs.realpathSync(mem);
    ctx(start()); merge(); const first = current().copy;
    // The copies of the ten days after it hold only the merged file.
    for (let d = 1; d <= 10; d++) M.copyFolder(real, key, new Date(2040, 0, d, 12));
    nextDay(); fs.renameSync(first, first + '-x'); fs.renameSync(first + '-x', first);
    for (const [i, d] of fs.readdirSync(M.copies()).filter(n => n.startsWith('2040')).entries()) { const c = path.join(M.copies(), d, key, 'copy.json'); fs.writeFileSync(c, fs.readFileSync(c, 'utf8').replace(/"made": "[^"]+"/, '"made": "' + new Date(Date.parse(JSON.parse(fs.readFileSync(path.join(first, 'copy.json'), 'utf8')).made) + (i + 1)).toISOString() + '"')); }
    ctx(start()); assert(fs.existsSync(first), 'a copy that holds the text was removed'); assert.equal(copiesOf().length, 11);
    const { id } = current(); finishNow(); say(); assert(sinceGood() < 60000);
    assert(fs.readFileSync(path.join(away(id), 'hours at work.md')).equals(text)); assert(!fs.existsSync(path.join(mem, 'hours at work.md')));
    M.prune(key); assert(!fs.existsSync(first)); fs.rmSync(M.copies(), { recursive: true, force: true }); fill();
  });
  await step('a merged file the copy does not have is kept as it is; one with more in it than the line is kept next to the text it had', () => {
    since(8); fill(); ctx(start()); const { id } = current(); merge('---\ntype: user\n---\nMERGED into work-hours.md\n'); write(path.join(mem, 'late.md'), 'MERGED into dog.md\n'); finishNow(); say();
    assert.deepEqual(tree(away(id)), { 'hours at work.md': 'Works nine to five, not on Friday.\n', 'hours at work-2.md': '---\ntype: user\n---\nMERGED into work-hours.md\n', 'late.md': 'MERGED into dog.md\n' });
    assert(sinceGood() < 60000); assert.deepEqual(fs.readdirSync(mem).filter(n => /late|hours at/.test(n)), []);
  });
  await step('text behind the line in any alphabet is text: it is kept next to the text the file had', () => {
    const more = 'MERGED into work-hours.md\n\u661f\u671f\u4e94\u4e0d\u4e0a\u73ed\n';
    since(8); fill(); ctx(start()); const { id } = current(); merge(more); finishNow(); say();
    assert.deepEqual(tree(away(id)), { 'hours at work.md': 'Works nine to five, not on Friday.\n', 'hours at work-2.md': more });
  });
  await step('the text it had cannot be kept (the copy is damaged, or the folder refuses): the run is not finished and the file stays', () => {
    since(8); fill(); ctx(start()); const run1 = current(); merge(); const before = tree(mem);
    const file = path.join(run1.copy, 'memory', 'hours at work.md'); const good = fs.readFileSync(file); fs.writeFileSync(file, 'another text'); finishNow();
    assert.match(M.finish(state(), run1.id).wrong.join(), /hours at work\.md was merged but could not be put away/); assert.deepEqual(tree(mem), before); assert(sinceGood() > 7 * 864e5);
    fs.writeFileSync(file, good); write(path.join(M.copies(), 'merged'), 'a file where the folder should be'); finishNow();
    assert.equal(M.finish(state(), run1.id).ok, false); assert.deepEqual(tree(mem), before); fs.rmSync(path.join(M.copies(), 'merged'));
    finishNow(); assert.equal(M.finish(state(), run1.id).ok, true); assert(fs.readFileSync(path.join(away(run1.id), 'hours at work.md')).equals(good));
  });
  await step('a newer run that starts right when an older one is recorded keeps its own bookkeeping', () => {
    since(8); fill(); ctx(start()); const run1 = current(); write(path.join(state(), 'used-0'), ''); age(write(path.join(state(), 'not-finished.txt'), 'old'), 1); finishNow();
    const rename = fs.renameSync; const theirs = { 'run-2030-01-01-aaaaaaaa.json': '{}', 'used-7': '', 'not-finished.txt': 'of the newer run' };
    fs.renameSync = (from, to) => { rename(from, to); if (path.basename(to) === 'taken-' + run1.id) for (const [n, t] of Object.entries(theirs)) write(path.join(state(), n), t); };
    let r; try { r = M.finish(state(), run1.id); } finally { fs.renameSync = rename; }
    assert.equal(r.ok, true); for (const [n, t] of Object.entries(theirs)) assert.equal(fs.readFileSync(path.join(state(), n), 'utf8'), t, n); assert(!fs.existsSync(path.join(state(), 'used-0')));
  });
  await step('the person hears nothing in the first three weeks of use; after that one line, once, and again only three weeks later', () => {
    since(20); for (const n of [0, 1]) write(path.join(state(), 'used-' + n), '');
    assert(!/one line at the end/.test(ctx(start())), 'three weeks with sessions in them: still quiet');
    since(25); for (const n of [0, 1]) write(path.join(state(), 'used-' + n), '');
    assert(!/one line at the end/.test(ctx(start())), 'a holiday does not count as use');
    since(25); for (const n of [0, 1, 2]) write(path.join(state(), 'used-' + n), '');
    const t = ctx(start());
    assert.match(t, /"My weekly memory update has not worked for more than three weeks \(it was not finished\)\. Nothing is lost\."/); assert.match(t, /The steps for the helper/);
    for (const n of fs.readdirSync(state()).filter(x => x.startsWith('started-'))) fs.rmSync(path.join(state(), n));
    assert(!/one line at the end/.test(ctx(start())));
  });
  await step('the copy cannot be made: no block, the memory folder is left alone, nothing half-made stays, and after three weeks the one line says why', () => {
    since(25); for (const n of [0, 1, 2]) write(path.join(state(), 'used-' + n), '');
    fs.rmSync(M.copies(), { recursive: true, force: true }); write(M.copies(), 'a file where the folder should be');
    const before = tree(mem);
    const t = ctx(start());
    assert.match(t, /the copy that is made first did not succeed/); assert(!/The steps for the helper/.test(t)); assert.deepEqual(tree(mem), before);
    assert.match(fs.readFileSync(path.join(state(), 'not-finished.txt'), 'utf8'), /the copy could not be made/);
    fs.rmSync(M.copies());
  });
  await step('a folder that is far too big or has too many files and folders: not one file is read, no copy, no update, and the failure counts', () => {
    since(25); for (const n of [0, 1, 2]) write(path.join(state(), 'used-' + n), '');
    const big = path.join(mem, 'film.bin'); fs.writeFileSync(big, ''); fs.truncateSync(big, 40 * 1024 * 1024);
    const t = ctx(start());
    assert.match(t, /the copy that is made first did not succeed/); assert(!/The steps for the helper/.test(t)); assert.match(fs.readFileSync(path.join(state(), 'not-finished.txt'), 'utf8'), /the folder is too big/);
    assert.deepEqual(waiting(), []); assert.deepEqual(copiesOf().flatMap(d => fs.readdirSync(path.join(M.copies(), d))).filter(n => n.includes('.part-')), []);
    const open = fs.readFileSync; const seen = []; fs.readFileSync = (f, ...a) => { if (String(f).startsWith(fs.realpathSync(mem))) seen.push(f); return open(f, ...a); };
    try { assert.throws(() => M.copyFolder(fs.realpathSync(mem), 'big'), /too big/); } finally { fs.readFileSync = open; }
    assert.deepEqual(seen, []); fs.rmSync(big);
    for (let i = 0; i < 2001; i++) fs.mkdirSync(path.join(mem, 'many', String(i)), { recursive: true });
    assert.throws(() => M.copyFolder(fs.realpathSync(mem), 'big'), /too many files/); fs.rmSync(path.join(mem, 'many'), { recursive: true });
  });
  await step('the person said no to it: nothing happens, and the rules say that line is not in force', () => {
    since(8); about.save({ weekly: 'no' });
    assert.equal(start().stdout, ''); assert.match(ctx(hook(['session-start', 'rules'], input)), /turned the weekly memory update off/);
    about.save({ weekly: 'yes' }); assert.match(ctx(start()), /is due/);
    fs.rmSync(about.file());
  });
  const hookLine = (folder, name = 'session-start.js') => ({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: process.execPath, args: [folder + '/scripts/' + name], timeout: 8 }] }] } });
  const config = path.join(home, '.continuum', 'config.json');
  await step('with Continuum that does its own weekly memory update, this plugin leaves it alone and the rules name both', () => {
    since(8); write(config, JSON.stringify({ version: 1, jobs: { memory: true } }));
    for (const s of [hookLine('D:/tools/Continuum 0.9'), { enabledPlugins: { 'continuum@somewhere': true } },
      { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "D:\\tools\\continuum\\scripts\\session-start.js"' }] }] } }]) {
      write(settings, JSON.stringify(s));
      assert.deepEqual(M.continuum(input), { there: true, does: true }, JSON.stringify(s)); assert.equal(start().stdout, '');
      hook(['prompt'], { ...input, session_id: 'both', prompt: 'stop executive function assist' }); assert(!/Continuum is on/.test(ctx(hook(['session-start', 'rules'], { ...input, session_id: 'both' }))));
      assert.match(ctx(hook(['prompt'], { ...input, session_id: 'both', prompt: 'start executive function assist' })), /back ON[\s\S]*Continuum is on this computer too/);
      assert.match(ctx(hook(['session-start', 'rules'], input)), /Continuum is on this computer too\. These are the same rules as in its notes folder; .* the notes win\./);
    }
  });
  await step('with a Continuum that does not do it (older, switched off there, not set up), this plugin does it', () => {
    write(settings, JSON.stringify(hookLine('D:/tools/continuum')));
    for (const c of [{ version: 1 }, { version: 1, jobs: { nightly: true, memory: false } }, null]) {
      since(8); if (c) write(config, JSON.stringify(c)); else fs.rmSync(config);
      assert.deepEqual(M.continuum(input), { there: true, does: false }); assert.match(ctx(start()), /is due/);
    }
    write(config, JSON.stringify({ version: 1 }));
    const prog = path.join(temp, 'my continuum'); const plug = path.join(claudeDir, 'plugins', 'installed_plugins.json');
    for (const [v, does] of [['0.8.2', false], ['0.9.0', true], ['0.10.1', true]]) {
      write(path.join(prog, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'continuum', version: v }));
      write(settings, JSON.stringify(hookLine(prog.split(path.sep).join('/')))); assert.deepEqual(M.continuum(input), { there: true, does }, v + ' by its hook lines');
      write(plug, JSON.stringify({ version: 2, plugins: { 'continuum@x': [{ scope: 'user', version: v }], 'other@x': [{ version: '9.9.9' }] } }));
      write(settings, JSON.stringify({ enabledPlugins: { 'continuum@x': true } })); assert.deepEqual(M.continuum(input), { there: true, does }, v + ' as a plugin');
    }
    // Switched off in the project's own settings, it is off there; switched on only there, it is on there.
    const own = path.join(work, '.claude', 'settings.json'); const ownLocal = path.join(work, '.claude', 'settings.local.json');
    write(own, JSON.stringify({ enabledPlugins: { 'continuum@x': false } })); assert.equal(M.continuum(input), null); assert.deepEqual(M.continuum({ cwd: temp }), { there: true, does: true });
    write(ownLocal, JSON.stringify({ enabledPlugins: { 'continuum@x': true } })); assert.deepEqual(M.continuum(input), { there: true, does: true });
    fs.rmSync(path.join(work, '.claude'), { recursive: true });
    fs.rmSync(plug);
    write(config, JSON.stringify({ version: 1, jobs: { memory: true } }));
    for (const s of [{}, { enabledPlugins: { 'continuum@x': false } }, hookLine('D:/tools/other'), hookLine(path.join(temp, 'continuum', '.executive-function-assist', 'program').split(path.sep).join('/'), 'hook.js')]) {
      write(settings, JSON.stringify(s)); assert.equal(M.continuum(input), null, JSON.stringify(s));
    }
    assert(!/Continuum/.test(ctx(hook(['session-start', 'rules'], input))));
    fs.rmSync(path.dirname(config), { recursive: true }); fs.rmSync(settings);
  });
  await step('a large memory folder: 400 files copied and checked within the time of a hook line', () => {
    for (let i = 0; i < 400; i++) write(path.join(mem, 'big-' + i + '.md'), 'A line of memory number ' + i + '.\n'.repeat(250));
    since(8);
    let t0 = Date.now(); ctx(start()); const due = Date.now() - t0;
    t0 = Date.now(); assert.equal(start().stdout, ''); const quiet = Date.now() - t0;
    console.log('      with the copy: ' + due + ' ms; every other start: ' + quiet + ' ms');
    assert(due < 8000, due + ' ms'); assert(quiet < 3000, quiet + ' ms');
    assert.equal(Object.keys(tree(path.join(current().copy, 'memory'))).length, 405);
  });
  fs.rmSync(projects, { recursive: true }); fs.rmSync(M.root(), { recursive: true }); fs.rmSync(M.copies(), { recursive: true });
};
