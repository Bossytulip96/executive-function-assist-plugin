'use strict';
// about-you.md, the project lists at session start, and "where were we".
const { assert, fs, path, efaHome, step, hook, together, ctx, write, age } = require('./kit');
const about = require('../scripts/about');
const L = require('../scripts/lists');
const C = require('../scripts/common');
const projects = path.join(efaHome, 'projects');
const file = name => path.join(projects, name);
const rules = (id = 's') => ctx(hook(['session-start', 'rules'], { session_id: id }));
const LIST = ['# Sort the photos', '', 'Where we stopped: the 2023 folder is done, 2024 is open.', '', '1. Pick the best 50 photos of 2024', '2. Make an album for Grandma',
  '3. Order the prints', '4. Tell the family', '', '## Done', '- 2026-01-10: Copied everything off the old phone', ''].join('\n');

module.exports = async () => {
  await step('no about-you.md: the rules say which answers are open, to ask each once, and where to write them', () => {
    const t = rules();
    assert.match(t, /Not answered yet: What matters most right now, Work days, Work hours\./);
    assert(t.includes(path.join(efaHome, 'about-you.md')));
    assert.match(t, /"not said"/);
    assert(!/About the person/.test(t));
  });
  await step('about-you.md: the answers go to Claude; only the empty one is still open; "not said" counts as an answer', () => {
    about.save({ matters: 'finding a job', days: 'not said' });
    const t = rules();
    assert.match(t, /About the person, for rule 5/); assert.match(t, /- What matters most right now: finding a job/);
    assert.match(t, /Not answered yet: Work hours\. Ask for it once/);
    about.save({ hours: '9 to 5' });
    assert(!/Not answered yet/.test(rules()));
  });
  await step('about-you.md: a change touches only its own line; other lines and Windows line endings stay', () => {
    fs.writeFileSync(about.file(), '\uFEFF# About you\r\n\r\n- What matters most right now: old\r\n* work days : Monday\r\nMy own line\r\n');
    about.save({ matters: 'new $& one', hours: '10 to 4' });
    const t = fs.readFileSync(about.file(), 'utf8');
    assert.equal(t, '# About you\r\n\r\n- What matters most right now: new $& one\r\n* work days : Monday\r\nMy own line\r\n- Work hours: 10 to 4\r\n');
    assert.equal(about.read().days, 'Monday');
    const before = fs.statSync(about.file()).mtimeMs; about.save({}); assert.equal(fs.statSync(about.file()).mtimeMs, before);
  });
  await step('about-you.md: a line that stands twice counts by its last answer; Setup changes that one; Claude is told to fill in the line that is there', () => {
    fs.writeFileSync(about.file(), '# About you\n\n- What matters most right now: one\n- Work days:\n- Work hours:\n- Work days: Monday\n- Work days:\n- Weekly memory update: yes\n- Weekly memory update: no\n');
    assert.deepEqual(about.read(), { matters: 'one', days: 'Monday', hours: '', weekly: 'no' }); assert.equal(about.weeklyOn(), false);
    const t = rules(); assert.match(t, /Not answered yet: Work hours\./); assert.match(t, /fill in its line in .*"- Work hours: \.\.\.": the line that is there already, not a second one/);
    about.save({ days: 'Friday', hours: '9 to 5' }); assert.equal(about.read().days, 'Friday'); assert.equal(about.read().hours, '9 to 5');
    assert.equal(fs.readFileSync(about.file(), 'utf8').match(/Work days/g).length, 3); assert.equal(fs.readFileSync(about.file(), 'utf8').match(/Work hours/g).length, 1);
  });
  await step('about-you.md: a very long file cannot push the rules over the limit', () => {
    fs.writeFileSync(about.file(), '# About you\n' + 'x'.repeat(20000));
    let t = rules();
    assert(t.length < 9000, String(t.length)); assert.match(t, /\*\*9\. Nothing gets lost\*\*/);
    // The answers stand at the very end of a long file: they still go out whole, and Claude hears that the rest was cut.
    const long = 'a'.repeat(290) + ' end';
    fs.writeFileSync(about.file(), '# About you\r\n\r\n' + 'My own words here.\r\n'.repeat(500) + '- What matters most right now: ' + long + '\r\n- Work days: ' + long + '\r\n- Work hours: ' + long + '\r\n- Weekly memory update: no\r\n');
    t = rules(); assert(t.length < 9000, String(t.length)); for (const f of ['What matters most right now', 'Work days', 'Work hours']) assert(t.includes('- ' + f + ': ' + long + '\n'), f);
    assert.match(t, /My own words here\./); assert.match(t, /\(Cut here: the file is longer\. The whole text is in .*about-you\.md\.\)/); assert.match(t, /turned the weekly memory update off/);
    fs.rmSync(about.file());
  });
  await step('no project lists: the lists part prints nothing', () => {
    const r = hook(['session-start', 'lists'], { session_id: 's' });
    assert.equal(r.status, 0); assert.equal(r.stdout, '');
  });
  await step('the project list in the rules file is read the way the hook reads lists', () => {
    const example = require('../scripts/hook').rules().match(/```\n([\s\S]*?)\n```/)[1];
    const l = L.parse(example);
    assert.equal(l.title, 'Sort the photos'); assert.match(l.stopped, /2024 is open/); assert.equal(l.left.length, 3); assert.equal(l.done.length, 1);
  });
  await step('session start: the newest list whole, the others by name and number left, a finished one not at all', () => {
    write(file('sort-the-photos.md'), LIST);
    age(write(file('garage.md'), '# Garage\n\nWhere we stopped: nothing yet\n\n1. Buy boxes\n\n## Done\n'), 3);
    age(write(file('taxes.md'), '# Taxes\r\n\r\n1) Find the letters\r\n2) Call the office\r\n\r\n## Done\r\n- 2026-01-02: Asked for help\r\n'), 5);
    age(write(file('old.md'), '# Old thing\n\n## Done\n- 2025-11-01: All of it\n'), 6);
    const t = ctx(hook(['session-start', 'lists'], { session_id: 's' }));
    assert(t.includes(LIST.trim()), 'the newest list, whole');
    assert.match(t, /- Garage: 1 left \(garage\.md\)/); assert.match(t, /- Taxes: 2 left \(taxes\.md\)/);
    assert(t.indexOf('Garage') < t.indexOf('Taxes')); assert(!/Buy boxes|Old thing/.test(t));
  });
  await step('"where were we" and what is close to it count; a question that only starts the same way does not', () => {
    for (const t of ['Where were we?', 'where are we', 'hey, sorry, I was away. Where did we leave off?', 'where did I leave off with the photos yesterday', 'What was I doing?', 'what were we working on last time?',
      'I lost my place', 'I’ve lost my place!', 'remind me where we left off please', 'ok I\'m back, where did we stop', 'I forgot what I was doing', 'Where was I?', 'WHERE WERE WE ON THE TAXES'])
      assert(L.asksPlace(t), t);
    for (const t of ['where were we going to put the desk?', 'what was I doing wrong?', 'where is my file', 'where did we put the receipts', 'write a story about a man who asks where he was', 'I am lost in this chapter', '',
      '<task-notification>where were we</task-notification>', '[helper] where were we', 'where were we ' + 'x'.repeat(400)])
      assert(!L.asksPlace(t), t);
  });
  await step('"where were we": the newest list fresh from disk, with the way to answer; an ordinary message prints nothing', () => {
    const t = ctx(hook(['prompt'], { session_id: 's', prompt: 'Where were we?' }));
    assert.match(t, /short numbered list and nothing else/); assert(t.includes(LIST.trim())); assert.match(t, /- Garage: 1 left/); assert(!/Two lists are here/.test(t));
    fs.writeFileSync(file('sort-the-photos.md'), LIST.replace('1. Pick the best 50 photos of 2024\n', ''));
    assert(!/Pick the best 50/.test(ctx(hook(['prompt'], { session_id: 's', prompt: 'i lost my place' }))), 'read again from disk');
    assert.equal(hook(['prompt'], { session_id: 's', prompt: 'Help me sort my email.' }).stdout, '');
  });
  await step('"where were we" with a project named: that list comes first, also when it is not the newest', () => {
    const t = ctx(hook(['prompt'], { session_id: 's', prompt: 'where did we leave off on the taxes?' }));
    assert.match(t, /Find the letters/); assert(!/Make an album/.test(t)); assert.match(t, /- Sort the photos: 3 left/);
  });
  await step('"where were we" with two lists from the same day: both, and Claude is told how to pick', () => {
    age(file('garage.md'), 0.01);
    const t = ctx(hook(['prompt'], { session_id: 's', prompt: 'where were we' }));
    assert.match(t, /Two lists are here/); assert.match(t, /Make an album/); assert.match(t, /Buy boxes/);
  });
  await step('"where were we" inside a longer request: the list is handed over, and Claude is told to do the request', () => {
    assert(L.asksPlace('pick up where we left off on the photos, make it warmer'));
    const t = ctx(hook(['prompt'], { session_id: 's', prompt: 'Pick up where we left off on the photos, make it warmer.' }));
    assert.match(t, /If their message also asks for something else, do that, and use what is here only to know where it stood\. If it is the whole message, answer it like this/); assert.match(t, /Make an album/);
  });
  await step('the words of the question never name a project; a real name still does', () => {
    age(write(file('working-week.md'), '# Working week, stop and start time, lost place\n\n1. Plan it\n'), 200);
    for (const q of ['What were we working on last time?', 'I lost my place', 'where did we stop last week?', 'hey, where did we leave off before?']) assert(!/Plan it/.test(L.place(q)), q);
    age(write(file('lamp.md'), '# Fix the lamp\n\n1. Buy a bulb\n'), 201); assert.match(L.place('where did we stop with the lamp last week?'), /Buy a bulb/);
    age(write(file('cv.md'), '# CV\n\n1. New photo\n'), 202); age(write(file('ai-course.md'), '# AI\n\n1. Lesson two\n'), 203); age(write(file('to-do-at-my.md'), '# To do, if it is up to me\n\n1. Never this\n'), 204);
    assert.match(L.place('where were we with the CV?'), /New photo/); assert.match(L.place('where did I leave off on AI'), /Lesson two/);
    for (const q of ['where were we', "ok so I'm back, where did we get up to", "I've lost my place", 'where are we at']) assert(!/Never this|New photo|Lesson two/.test(L.place(q)), q);
    for (const n of ['working-week', 'lamp', 'cv', 'ai-course', 'to-do-at-my']) fs.rmSync(file(n + '.md'));
  });
  await step('a title that starts with Done is a title, only "## Done" is the Done part, and a byte order mark is taken off', () => {
    let l = L.parse('# Done by Friday\n\n1. Call the office\n2. Send the form\n\n## Done\n- 2026-01-02: Found the number\n');
    assert.deepEqual([l.title, l.left.length, l.done.length], ['Done by Friday', 2, 1]);
    l = L.parse('# A\n\n## Done soon\n1. Not done yet\n'); assert.deepEqual([l.left.length, l.done.length], [1, 0]);
    age(write(file('mark.md'), '\uFEFF# With a mark\r\n\r\n1. One\r\n'), -0.01);
    const t = ctx(hook(['session-start', 'lists'], {})); assert.match(t, /\n# With a mark\n\n1\. One/); assert(!t.includes('\uFEFF')); fs.rmSync(file('mark.md'));
    for (const f of ['common', 'about', 'lists', 'memory', 'hook', 'setup']) assert(!fs.readFileSync(path.join(__dirname, '..', 'scripts', f + '.js'), 'utf8').includes('\uFEFF'), f + '.js holds the invisible sign itself');
  });
  await step('off silences the lists, "where were we" and what the person said; on brings the rules and the lists back', () => {
    const off = ctx(hook(['prompt'], { session_id: 'quiet', prompt: 'stop executive function assist' }));
    assert.match(off, /leave the project lists alone\. Start no weekly memory update; one that a helper is already doing in the background finishes by itself/);
    assert.match(rules('quiet'), /one that a helper is already doing in the background finishes by itself/);
    assert.equal(hook(['session-start', 'lists'], { session_id: 'quiet' }).stdout, '');
    assert.equal(hook(['session-start', 'memory'], { session_id: 'quiet' }).stdout, '');
    assert.equal(hook(['prompt'], { session_id: 'quiet', prompt: 'where were we' }).stdout, '');
    assert(!/Not answered yet/.test(rules('quiet'))); assert.match(rules('quiet'), /STATUS: OFF/);
    const on = ctx(hook(['prompt'], { session_id: 'quiet', prompt: 'start executive function assist' }));
    assert.match(on, /back ON/); assert.match(on, /Make an album/); assert.match(on, /Not answered yet: What matters most right now/); assert(!/Continuum/.test(on));
    assert.match(ctx(hook(['session-start', 'lists'], { session_id: 'quiet' })), /Make an album/);
  });
  await step('a finished list that was not touched for a month moves to projects\\finished, never over another file; an open or newer one stays', () => {
    age(file('old.md'), 40); age(file('taxes.md'), 400); age(write(file('new.md'), '# New\n\n## Done\n- today: x\n'), 20); age(write(file('odd.md'), 'just some words\n'), 400);
    write(path.join(projects, 'finished', 'old.md'), 'an earlier project with the same name');
    hook(['session-start', 'memory'], { session_id: 's' });
    assert.equal(fs.readFileSync(path.join(projects, 'finished', 'old.md'), 'utf8'), 'an earlier project with the same name');
    assert.match(fs.readFileSync(path.join(projects, 'finished', 'old-2.md'), 'utf8'), /All of it/);
    assert(!fs.existsSync(file('old.md')));
    for (const n of ['taxes.md', 'new.md', 'odd.md', 'garage.md']) assert(fs.existsSync(file(n)), n);
  });
  await step('eight programs that move a file of the same name into the same folder at the same moment: all eight texts are there', async () => {
    const at = path.join(efaHome, 'same'); const until = Date.now() + 700; const { spawn } = require('child_process');
    await Promise.all(Array.from({ length: 8 }, (_, i) => { const from = write(path.join(at, 'from-' + i, 'x.md'), 'text ' + i);
      return new Promise((resolve, reject) => spawn(process.execPath, ['-e', 'const C = require(process.argv[1]); while (Date.now() < Number(process.argv[2])); C.moveInto(process.argv[3], process.argv[4], "x.md")',
        require.resolve('../scripts/common'), String(until), from, path.join(at, 'to')]).on('error', reject).on('close', code => code ? reject(new Error('exit ' + code)) : resolve())); }));
    const got = fs.readdirSync(path.join(at, 'to')); assert.equal(got.length, 8); assert.deepEqual(got.map(n => fs.readFileSync(path.join(at, 'to', n), 'utf8')).sort(), Array.from({ length: 8 }, (_, i) => 'text ' + i));
    assert(got.includes('x.md') && got.includes('x-8.md')); fs.rmSync(at, { recursive: true });
    // The move is refused: the name that was taken is free again.
    write(path.join(at, 'a.md'), 'a'); assert.throws(() => C.moveInto(path.join(at, 'not there.md'), path.join(at, 'to'), 'a.md')); assert.deepEqual(fs.readdirSync(path.join(at, 'to')), []); fs.rmSync(at, { recursive: true });
  });
  await step('two sessions at the same moment: no list changes by a single sign, and a finished one is moved once', async () => {
    age(write(file('gone.md'), '# Gone\n\n## Done\n- 2025-01-01: x\n'), 50);
    const before = Object.fromEntries(['sort-the-photos.md', 'garage.md', 'taxes.md'].map(n => [n, fs.readFileSync(file(n), 'utf8')]));
    const jobs = [];
    for (let i = 0; i < 4; i++) for (const a of [['session-start', 'rules'], ['session-start', 'lists'], ['session-start', 'memory'], ['prompt']]) jobs.push([a, { session_id: 'm' + i, prompt: 'where were we' }]);
    for (const r of await together(jobs)) assert.equal(r.status, 0);
    for (const [n, t] of Object.entries(before)) assert.equal(fs.readFileSync(file(n), 'utf8'), t, n);
    assert.deepEqual(fs.readdirSync(path.join(projects, 'finished')).filter(n => n.startsWith('gone')), ['gone.md']);
  });
  await step('no list yet, or only finished ones: "where were we" says what to do in one line', () => {
    fs.rmSync(projects, { recursive: true });
    assert.match(ctx(hook(['prompt'], { session_id: 's', prompt: 'where were we' })), /No project list is saved yet/);
    write(file('done.md'), '# The move\n\n## Done\n- 2026-01-02: moved\n');
    assert.match(ctx(hook(['prompt'], { session_id: 's', prompt: 'where were we' })), /the newest one, The move, is finished/);
    fs.rmSync(projects, { recursive: true });
  });
  await step('a finished list that somebody writes in while it is being moved, or that has something left after all, comes back', () => {
    const name = file('late.md'); const rename = fs.renameSync;
    const during = change => { fs.renameSync = (a, b) => { if (path.basename(a) === 'late.md') change(a); return rename(a, b); }; try { return L.tidy(); } finally { fs.renameSync = rename; } };
    const text = '# Late\n\n## Done\n- 2025-01-01: x\n';
    age(write(name, text), 50); const t = fs.statSync(name);
    assert.deepEqual(during(a => fs.writeFileSync(a, text.replace('## Done', '1. One more thing\n\n## Done'))), []);
    assert.match(fs.readFileSync(name, 'utf8'), /One more thing/); assert(!fs.existsSync(path.join(projects, 'finished', 'late.md')));
    age(write(name, text), 50); // the same size and time, another text
    assert.deepEqual(during(a => { fs.writeFileSync(a, '# Late\n\n1. Open\n\n' + 'x'.repeat(t.size - 18) + '\n'); age(a, 50); }), []); assert.match(fs.readFileSync(name, 'utf8'), /1\. Open/);
    // It changed, and there is a new file with the old name already: both stay, and nothing was copied.
    age(write(name, text), 50); const link = fs.linkSync; const copy = fs.copyFileSync; let copied = 0;
    fs.linkSync = (a, b) => { fs.writeFileSync(b, '# Late\n\n1. A new one\n'); return link(a, b); }; fs.copyFileSync = (...a) => { copied++; return copy(...a); };
    try { assert.deepEqual(during(a => fs.writeFileSync(a, '# Late\n\n1. Written meanwhile\n')), []); } finally { fs.linkSync = link; fs.copyFileSync = copy; }
    assert.match(fs.readFileSync(name, 'utf8'), /A new one/); assert.match(fs.readFileSync(path.join(projects, 'finished', 'late.md'), 'utf8'), /Written meanwhile/); assert.equal(copied, 0);
    fs.rmSync(path.join(projects, 'finished'), { recursive: true });
    age(write(name, text), 50); assert.equal(during(() => {}).length, 1); assert(!fs.existsSync(name));
    fs.rmSync(projects, { recursive: true });
  });
  await step('a list too long to read whole: never called finished, never put away, and its count says "at least"', () => {
    age(write(file('long.md'), '# Long\n\n## Done\n- 2025-01-01: ' + 'x'.repeat(70000) + '\n\n## More\n1. Still open\n'), 50);
    assert.deepEqual(L.tidy(), []); assert(fs.existsSync(file('long.md')));
    assert.match(ctx(hook(['prompt'], { prompt: 'where were we' })), /at least 0 left\. The whole list is in the file/);
    write(file('short.md'), '# Short\n\n1. A\n');
    assert.match(ctx(hook(['session-start', 'lists'], {})), /- Long: at least 0 left \(long\.md\)/);
    fs.rmSync(projects, { recursive: true });
  });
  await step('a lists folder that cannot be read is not "nothing saved": Claude says it could not be read; the same when a list could not be read', () => {
    write(projects, 'a file where the folder should be');
    const t = ctx(hook(['prompt'], { prompt: 'where were we' }));
    assert.match(t, /could not be read\. That does not mean that nothing is saved/); assert(!/No project list is saved yet/.test(t)); fs.rmSync(projects);
    write(file('done.md'), '# The move\n\n## Done\n- 2026-01-02: moved\n'); write(file('shut.md'), '# Shut\n\n1. A\n');
    const open = fs.readFileSync; fs.readFileSync = (f, ...a) => { if (path.basename(String(f)) === 'shut.md') throw Object.assign(new Error('no'), { code: 'EACCES' }); return open(f, ...a); };
    let u; try { u = L.place('where were we'); } finally { fs.readFileSync = open; }
    assert.match(u, /1 or more of the saved project lists in .* could not be read, and the others have nothing left/); assert(!/No saved list has anything left/.test(u));
    fs.rmSync(projects, { recursive: true });
  });
  await step('260 lists: one that is named is found although 200 are newer, the start says what it did not read, and an old finished one is still put away', () => {
    for (let i = 0; i < 258; i++) age(write(file('thing-' + i + '.md'), '# Thing ' + i + '\n\n1. A\n'), i / 1000);
    age(write(file('zebra.md'), '# The zebra crossing\n\n1. Paint it\n'), 300); age(write(file('over.md'), '# Over\n\n## Done\n- 2025-01-01: x\n'), 301);
    const t0 = Date.now(); const t = ctx(hook(['prompt'], { prompt: 'where were we with the zebra?' })); const ms = Date.now() - t0;
    assert.match(t, /Paint it/); assert(ms < 5000, ms + ' ms');
    assert.match(ctx(hook(['session-start', 'lists'], {})), /60 or more other files there were not read, so this is not every list/);
    hook(['session-start', 'memory'], {}); assert(fs.existsSync(path.join(projects, 'finished', 'over.md')));
    fs.rmSync(projects, { recursive: true });
  });
  await step('no open list among the newest 200, and older ones were not read: the start says so; with everything read it says nothing', () => {
    for (let i = 0; i < 201; i++) age(write(file('over-' + i + '.md'), '# Over ' + i + '\n\n## Done\n- today: x\n'), i / 1000);
    const t = ctx(hook(['session-start', 'lists'], {})); assert.match(t, /None of the 200 project lists read just now, .* has anything left\. 1 or more others there were not read, so an open one can be among them/);
    fs.rmSync(file('over-0.md')); assert.equal(hook(['session-start', 'lists'], {}).stdout, '');
    fs.rmSync(projects, { recursive: true });
  });
  await step('looking into a folder stops at a count and at a time, and says that it stopped', () => {
    for (let i = 0; i < 30; i++) write(file('n' + i + '.md'), '# N\n\n1. A\n');
    assert.deepEqual([C.entries(projects, { max: 10 }).found.length, C.entries(projects, { max: 10 }).cut], [10, true]);
    assert.deepEqual([C.entries(projects, { until: Date.now() - 1 }).found.length, C.entries(projects, { until: Date.now() - 1 }).cut], [0, true]);
    assert.deepEqual([C.entries(projects).found.length, C.entries(projects).cut], [30, false]);
    const entries = C.entries; C.entries = (d, o) => entries(d, { ...o, max: 5 });
    try { assert.equal(L.all().missed, 1); assert.match(L.atStart(), /1 or more other files there were not read/); } finally { C.entries = entries; }
    fs.rmSync(projects, { recursive: true });
  });
  await step('50 lists with one of them very long: every output stays under 9,000 characters and is quick', () => {
    for (let i = 0; i < 50; i++) {
      const items = Array.from({ length: i === 0 ? 900 : 12 }, (_, n) => (n + 1) + '. Step ' + n + ' of something with a few more words in it').join('\n');
      age(write(file('project-' + i + '.md'), '# Project ' + i + ' with a rather long name that goes on ' + 'and on '.repeat(i === 1 ? 60 : 1) + '\n\nWhere we stopped: here\n\n' + items + '\n\n## Done\n'), i / 100);
    }
    for (const [args, input] of [[['session-start', 'lists'], {}], [['prompt'], { prompt: 'where were we' }]]) {
      const t0 = Date.now();
      const t = ctx(hook(args, { session_id: 's', ...input }));
      const ms = Date.now() - t0;
      assert(t.length < 9000, String(t.length)); assert.match(t, /Project 0/); assert.match(t, /900 left in all/); assert.match(t, /- and \d+ more/); assert(ms < 5000, ms + ' ms');
      console.log('      ' + args.join(' ') + ': ' + t.length + ' characters, ' + ms + ' ms with 50 lists');
    }
    fs.rmSync(projects, { recursive: true });
  });
};
