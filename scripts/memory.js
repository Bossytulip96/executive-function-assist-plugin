'use strict';
// The weekly memory update. The Claude app keeps memory notes for each project by itself (a folder with MEMORY.md,
// the index, and one file per memory). Once a week they are looked after: this file says when, makes a checked copy
// first, hands Claude the steps, and records the good run. Claude does the reading and the correcting.
//
// Everything it remembers is in <home>\memory-update\<project>\, one small file per fact, each made in one go, so two
// sessions at the same moment cannot undo each other's:
//   first-seen            when this project was first seen here; the first week counts from then
//   last-good             when the last good run ended
//   started-2026-01-31    the one session that took the run that day (a second one finds it there and stays quiet)
//   run-<id>.json         that run: the memory folder and the copy that was made. Every run has an id of its own
//   done-<id>.md          Claude writes it at the end; the next hook checks the result and records the run with that id.
//                         One with the id of an earlier run is thrown away: a newer run has taken its place
//   not-finished.txt      what was still wrong, for the next try
//   used-<n>, told-<n>    weeks with a session since the last good run; when the person was told
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./common');
const about = require('./about');

const DAY = 864e5;
const WEEK = 7 * DAY;
const KEEP = 8;                     // copies per project
const MAX_FILES = 2000;             // files and folders together; a memory folder bigger than this is not one
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_TIME = 5000;              // milliseconds for the copy, and
const CHECK_TIME = 2500;            // for looking at older copies; a hook line gets 10 seconds in all
const root = () => path.join(C.home(), 'memory-update');
const copies = () => path.join(C.home(), 'memory-copies');
const isFile = p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } };
const list = (d, limits) => { try { return C.entries(d, limits).found.map(e => e.name); } catch (_) { return []; } };

// ---- the memory folder of the project this session is in ----
// The app names the project folder after the folder of the git repository (shared by its worktrees and subfolders),
// else after the folder the session is in, every sign that is not a letter or a number turned into "-".
function projectRoot(cwd) {
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
    const git = path.join(d, '.git');
    if (fs.existsSync(git)) {
      const m = (C.readText(git) || '').match(/^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m);
      return m ? path.resolve(d, m[1]) : d;
    }
    if (path.dirname(d) === d) return path.resolve(cwd);
  }
}
const slug = p => String(p).replace(/[^A-Za-z0-9]/g, '-');
function settingsOf(cwd) {
  return [C.settingsFile(), path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json')].map(f => C.readJson(f) || {});
}
function memoryFolder(input) {
  const cwd = input.cwd || process.cwd();
  const layers = settingsOf(cwd);
  // The app's own order: the variable at 1 switches memory off, at 0 it forces memory on whatever the settings say; with any
  // other value, or none, the settings decide, the project's own over the person's.
  const off = process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY;
  if (/^(1|true)$/i.test(off) || (off !== '0' && layers.map(s => s.autoMemoryEnabled).filter(v => typeof v === 'boolean').pop() === false)) return null;
  let found;
  // Only the person's own settings can name another place. A folder somebody else made must not point this at their files.
  const own = layers[0].autoMemoryDirectory;
  if (typeof own === 'string' && own) found = [/^~[\\/]/.test(own) ? path.join(C.profile(), own.slice(2)) : own];
  else {
    const projects = path.join(C.claudeDir(), 'projects');
    found = [process.env.CLAUDE_CONFIG_DIR && process.env.CLAUDE_CODE_PROJECT_DIR_NAME, slug(projectRoot(cwd)),
      input.transcript_path && path.basename(path.dirname(String(input.transcript_path)))].filter(Boolean).map(n => path.join(projects, n, 'memory'));
  }
  const dir = found.find(d => path.isAbsolute(d) && isFile(path.join(d, 'MEMORY.md')));
  return dir ? fs.realpathSync(dir) : null;
}
function keyOf(dir) {
  const name = path.basename(dir).toLowerCase() === 'memory' ? path.basename(path.dirname(dir)) : path.basename(dir);
  const same = process.platform === 'win32' ? dir.toLowerCase() : dir;
  return slug(name).slice(-50).replace(/^-+/, '') + '-' + crypto.createHash('sha256').update(same).digest('hex').slice(0, 8);
}

// ---- Continuum, the sister plugin, does its own weekly memory update from 0.9.0 on ----
// Its hook lines run a script in a scripts folder inside a path that names continuum; as a plugin it is in enabledPlugins.
// Its config.json switches its jobs on and off ("jobs": { "memory": false }); a job that is not named there is on. A config
// without jobs can belong to 0.9.0 (on) or to an older one that has no such job, so then the version of its program decides.
function continuum(input = {}) {
  const roots = [];
  const layers = settingsOf(input.cwd || process.cwd());
  // The project's own settings count over the person's: a plugin that is switched off there is off here.
  const plugins = Object.assign({}, ...layers.map(s => C.plain(s.enabledPlugins) ? s.enabledPlugins : {}));
  const there = Object.entries(plugins).some(([k, v]) => v === true && /^continuum(@|$)/i.test(k));
  const installed = C.readJson(path.join(C.claudeDir(), 'plugins', 'installed_plugins.json'));
  for (const s of layers) {
    for (const h of Object.values(C.plain(s.hooks) ? s.hooks : {}).flat().flatMap(g => C.plain(g) && Array.isArray(g.hooks) ? g.hooks : [])) {
      const text = C.plain(h) ? [h.command, ...(Array.isArray(h.args) ? h.args : [])].filter(x => typeof x === 'string').join('\n') : '';
      for (const m of text.replace(/\\/g, '/').matchAll(/(?:^|["\n ])([^"\n]*continuum[^"\n]*)\/scripts\/[a-z-]+\.js/gi)) {
        if (!m[1].toLowerCase().includes(C.FOLDER)) roots.push(m[1]);
      }
    }
  }
  if (!there && !roots.length) return null;
  const config = C.readJson(process.env.CONTINUUM_CONFIG || path.join(C.profile(), '.continuum', 'config.json'));
  if (!config) return { there: true, does: false }; // not set up: its hooks stay silent
  if (C.plain(config.jobs)) return { there: true, does: config.jobs.memory !== false };
  const versions = [...roots.map(C.versionIn), ...Object.entries(there && installed && C.plain(installed.plugins) ? installed.plugins : {})
    .filter(([k]) => /^continuum@/i.test(k)).flatMap(([, v]) => v).map(v => String((v && v.version) || ''))];
  return { there: true, does: versions.some(v => v && !C.older(v, '0.9.0')) };
}

// ---- the copy ----
// Every file in the folder, after a look at the sizes and counts only. Too much or too slow stops it before one file is read.
function survey(dir, until) {
  const files = [];
  const folders = [''];
  let count = 0;
  let size = 0;
  while (folders.length) {
    const base = folders.pop();
    const d = fs.opendirSync(path.join(dir, base)); // one name at a time, so a huge folder is never read whole
    try {
      for (let e = d.readSync(); e; e = d.readSync()) {
        const rel = path.join(base, e.name);
        if (++count > MAX_FILES) throw new Error('the folder holds too many files');
        if (Date.now() > until) throw new Error('it took too long');
        if (e.isDirectory()) { folders.push(rel); continue; }
        const s = fs.statSync(path.join(dir, rel));
        if (!s.isFile()) continue;
        if ((size += s.size) > MAX_BYTES) throw new Error('the folder is too big');
        files.push(rel);
      }
    } finally { d.closeSync(); }
  }
  return files;
}
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
// A file, opened and measured again: never more of it is read than `left`, and one that grows meanwhile is not a copy.
function readFile(file, left) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    if (size > left) throw new Error('the folder is too big');
    const data = Buffer.alloc(size + 1);
    let n = 0;
    for (let got = -1; got !== 0 && n <= size; n += got) got = fs.readSync(fd, data, n, size + 1 - n, null);
    if (n > size) throw new Error('a file was being written in');
    return data.subarray(0, n);
  } finally { fs.closeSync(fd); }
}
// The whole folder to memory-copies\<date>\<project>\memory, every file read back and compared. copy.json is written
// last and the folder gets its name last, so a folder with that name and that file is a whole copy of ours.
function copyFolder(dir, key, now = new Date()) {
  const until = Date.now() + MAX_TIME;
  const day = path.join(copies(), C.localDay(now));
  const tmp = path.join(day, key + '.part-' + process.pid);
  const files = [];
  let size = 0;
  try {
    for (const rel of survey(dir, until)) {
      if (Date.now() > until) throw new Error('it took too long');
      const data = readFile(path.join(dir, rel), MAX_BYTES - size);
      const to = path.join(tmp, 'memory', rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, data);
      if (!fs.readFileSync(to).equals(data)) throw new Error(rel + ' did not arrive whole');
      files.push({ name: rel.split(path.sep).join('/'), size: data.length, sha256: hash(data) });
      size += data.length;
    }
    fs.writeFileSync(path.join(tmp, 'copy.json'), JSON.stringify({ by: C.NAME, project: key, from: dir, made: now.toISOString(), files }, null, 1) + '\n');
    let to = path.join(day, key);
    for (let n = 2; fs.existsSync(to); n++) to = path.join(day, key + '-' + n);
    C.retry(() => fs.renameSync(tmp, to));
    return to;
  } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
}
const ourCopy = d => { const c = C.readJson(path.join(d, 'copy.json')); return c && c.by === C.NAME && Array.isArray(c.files) ? c : null; };
// Whole means: every file of the copy was read again just now and is what was written down when it was made.
function isWhole(d, until = Infinity) {
  const c = ourCopy(d);
  return Boolean(c) && c.files.every(f => { try { return Date.now() < until && hash(fs.readFileSync(path.join(d, 'memory', f.name))) === f.sha256; } catch (_) { return false; } });
}
// The copies of one project, the newest first.
const copiesOf = (key, until) => list(copies(), { until }).filter(d => /^\d{4}-\d\d-\d\d$/.test(d)).sort().reverse()
  .flatMap(d => list(path.join(copies(), d), { until }).filter(n => n.startsWith(key)).map(n => path.join(copies(), d, n)))
  .map(p => ({ p, c: ourCopy(p) })).filter(x => x.c && x.c.project === key).sort((a, b) => String(b.c.made).localeCompare(String(a.c.made)));
// The last eight copies of this project stay. An older one goes only when it is ours and eight newer ones were checked and
// are whole. A check that fails, or that there was no time for, means the older ones stay. The text of merged files is not
// in here: that is in memory-copies\merged, which nothing ever removes.
function prune(key, until = Date.now() + CHECK_TIME) {
  const mine = copiesOf(key, until);
  if (mine.length <= KEEP) return;
  let newer = 0;
  for (const { p } of mine) {
    if (newer >= KEEP) {
      fs.rmSync(p, { recursive: true, force: true });
      try { fs.rmdirSync(path.dirname(p)); } catch (_) { /* another project's copy is still in that date */ }
    } else if (isWhole(p, until)) newer++;
  }
}

// ---- when it is due, and the block for Claude ----
const timeIn = (file, now) => { const t = Date.parse((C.readText(file) || '').trim()); return t > 0 && t <= now + DAY ? t : 0; };
const countOf = (state, start) => list(state).filter(n => n.startsWith(start)).length;

function steps(dir, copy, done, before) {
  return ['The weekly memory update is due for this project. It is a part of ' + C.NAME + ', which the person set up: once a week Claude looks after its own memory notes (rule 8).',
    '',
    'How it runs: quietly, in this session, by one helper (subagent) in the background, while the person gets their answers as usual. The person is not asked about it, and it is not mentioned in a reply. Without a helper, do it yourself after the person\'s first request is done.',
    'The folder: ' + dir,
    'A checked copy of it, as it is now: ' + path.join(copy, 'memory'),
    ...(before ? ['The last try was not finished. Still wrong then: ' + before] : []),
    '',
    'The steps for the helper (give it all of these):',
    '1. Read MEMORY.md (the index) and every file in that folder.',
    '2. Correct what is no longer true: look at the real thing, or at the newer dated note, and replace the old fact in its file. What cannot be checked stays as it is.',
    path.parse(dir).root.toLowerCase() !== path.parse(copy).root.toLowerCase()
      ? '3. Where files say the same thing: correct each of them, and merge none. This folder is on another drive, so a merged file could not be put away safely.'
      : '3. Where files say the same thing, at most five times a week: bring everything that is still true into one of them, then replace the whole text of the other with the one line "MERGED into <name of the file that stays>.md". This plugin keeps the text it had before for good and takes the file away at the end; delete nothing yourself.',
    '4. Make MEMORY.md match the files: one short line with a link for each file that stays, like "- [Title](file-name.md) - what it is about", no line for a merged one, under 200 lines and 25 KB (the app reads no more than that).',
    '5. Only read and edit files, with the file tools; run no commands, so the app never has to ask the person. Change nothing outside that folder. Keep every rule and wish of the person as it is. Write no password or key.',
    '6. At the very end, when all of that is done, write the file ' + done + ' (also with the file tool) with the one word: done. That records the good run; the name holds the number of this run, so write it exactly like that. If it could not be finished, do not write that file; it comes back tomorrow.'
  ].join('\n');
}
// One line for the person, only when there has been no good run in more than three weeks with sessions in them.
function notice(state, base, now, why) {
  if (countOf(state, 'used-') <= 3 || !C.writeOnce(path.join(state, 'told-' + Math.floor((now - base) / (3 * WEEK))), '')) return [];
  const line = 'My weekly memory update has not worked for more than three weeks (' + why + '). Nothing is lost.';
  return ['The person gets this one line at the end of the next reply, word for word, and nothing more about it: "' + line + '"'];
}
// The text for this session start, or null when there is nothing to do.
function atStart(input = {}, now = Date.now()) {
  if (!about.weeklyOn()) return null;
  const dir = memoryFolder(input);
  if (!dir) return null;
  const other = continuum(input);
  if (other && other.does) return null;
  const state = path.join(root(), keyOf(dir));
  fs.mkdirSync(state, { recursive: true });
  // One session a day takes a run: the one that makes today's file. Around midnight the one of yesterday still counts.
  const fresh = () => list(state).filter(n => n.startsWith('started-')).filter(n => { try { return now - fs.statSync(path.join(state, n)).mtimeMs < DAY / 4; } catch (_) { return false; } });
  const today = 'started-' + C.localDay(new Date(now));
  finishIn(state, () => true);
  C.writeOnce(path.join(state, 'first-seen'), new Date(now).toISOString() + '\n');
  const base = timeIn(path.join(state, 'last-good'), now) || timeIn(path.join(state, 'first-seen'), now);
  C.writeOnce(path.join(state, 'used-' + Math.floor((now - base) / WEEK)), '');
  if (now - base < WEEK) return null;
  if (fresh().length || !C.writeOnce(path.join(state, today), String(input.session_id || '') + '\n') || fresh().some(n => n !== today)) return null;
  const wrong = path.join(state, 'not-finished.txt');
  const before = C.oneLine(C.readText(wrong) || '', 600);
  let copy;
  try { copy = copyFolder(dir, path.basename(state), new Date(now)); } catch (e) {
    C.writeWhole(wrong, 'the copy could not be made: ' + e.message + '\n');
    return notice(state, base, now, 'the copy that is made first did not succeed').join('\n') || null;
  }
  const id = C.localDay(new Date(now)) + '-' + crypto.randomBytes(4).toString('hex');
  for (const n of list(state)) if (/^run-.*\.json$/.test(n)) fs.rmSync(path.join(state, n), { force: true }); // an earlier run that never ended
  C.writeWhole(path.join(state, 'run-' + id + '.json'), JSON.stringify({ dir, copy, started: new Date(now).toISOString(), session: String(input.session_id || '') }, null, 1) + '\n');
  // A merged file that still waits for a run to end has its text only in an older copy, so then no copy goes.
  try { if (!check(dir).merged.length) prune(path.basename(state)); } catch (_) { /* an old copy that stays longer does no harm */ }
  return [...notice(state, base, now, 'it was not finished'), steps(dir, copy, path.join(state, 'done-' + id + '.md'), before)].join('\n\n');
}

// ---- the end of a run ----
const MERGED = /^\s*(?:---\r?\n[\s\S]*?\r?\n---\s*)?MERGED into ([^\\/\r\n]+?\.md)\W*$/i;
// What is still wrong: the folder cannot be read, the index links to a file that is not there, or a file has no link in
// the index. Only real links count, [text](name.md) and [[name]], by the whole name.
function check(dir) {
  let names;
  try {
    const r = C.entries(dir);
    if (r.cut) throw new Error('too many files');
    names = r.found.filter(e => !e.isDirectory()).map(e => e.name);
  } catch (_) { return { wrong: ['the memory folder could not be read'], merged: [] }; }
  const index = C.readText(path.join(dir, 'MEMORY.md'));
  if (!index || !index.trim()) return { wrong: ['MEMORY.md is empty or gone'], merged: [] };
  const files = names.filter(n => /\.md$/i.test(n) && n.toLowerCase() !== 'memory.md');
  const into = new Map(files.map(n => [n, ((C.readText(path.join(dir, n)) || '').match(MERGED) || [])[1]]).filter(([, t]) => t));
  const gone = new Set([...into.keys()].map(n => n.toLowerCase()));
  const stays = files.filter(n => !into.has(n));
  const has = new Set(stays.map(n => n.toLowerCase()));
  const links = [...index.matchAll(/\]\(\s*(?:<([^>\r\n]+)>|((?:[^()<>\r\n]|\([^()\r\n]*\))+?))(?:\s+"[^"\r\n]*")?\s*\)/g)].map(m => {
    const name = (m[1] || m[2]).split('#')[0].trim().replace(/^\.\//, '');
    try { return decodeURIComponent(name); } catch (_) { return name; }
  }).filter(n => /\.md$/i.test(n));
  const wiki = [...index.matchAll(/\[\[([^\]|#\r\n]+)/g)].map(m => m[1].trim().replace(/(\.md)?$/i, '.md'));
  const named = [...links, ...wiki].filter(n => !/[\\/]/.test(n) && n.toLowerCase() !== 'memory.md');
  const linked = new Set(named.map(n => n.toLowerCase()));
  const wrong = [];
  for (const [n, t] of into) if (!has.has(t.toLowerCase())) wrong.push(n + ' says it was merged into ' + t + ', which is not there');
  for (const n of named) if (!has.has(n.toLowerCase())) wrong.push('MEMORY.md links to ' + n + (gone.has(n.toLowerCase()) ? ', which was merged' : ', which is not there'));
  for (const n of stays) if (!linked.has(n.toLowerCase())) wrong.push('MEMORY.md has no link to ' + n);
  return { wrong: [...new Set(wrong)], merged: [...into.keys()] };
}
// The text a merged file had before: from the copy made before this run, or, when it was merged in an earlier run that was
// not finished, from the newest copy in which it is not a merged file yet. null when no copy has it: it was made during the
// run. A copy that is not what it was when it was made throws: then nobody can say what the text was.
function textBefore(key, copy, name) {
  const all = copiesOf(key);
  const at = all.findIndex(x => x.p === copy);
  if (at < 0) throw new Error('the copy of this run is gone');
  for (const { p, c } of all.slice(at)) {
    const f = c.files.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!f) break;
    const data = fs.readFileSync(path.join(p, 'memory', f.name));
    if (hash(data) !== f.sha256) throw new Error('the copy is not whole');
    if (!MERGED.test(data.toString('utf8'))) return data;
  }
  return null;
}
// Takes a merged file out of the memory folder. First the text it had before goes to memory-copies\merged\<date>-<project>,
// word for word, where it stays for good. Then the file itself moves there, as it is at that moment, and is kept as well
// unless it holds only the line that says it was merged. When one of these is refused (another drive, a program has it
// open) it stays where it is. When the app wrote something else in it just before, its text goes back as well.
// Answers what is wrong, or nothing.
// Behind the name only blanks and closing signs: text in any other alphabet is text.
const ONLY_MARK = /^\s*MERGED into [^\\/\r\n]+?\.md[\s.)\]*_`"']*$/i;
function putAway(run, key, name, folder) {
  const from = path.join(run.dir, name);
  let before; let to;
  try {
    before = textBefore(key, run.copy, name);
    if (before) {
      const kept = C.freeName(folder, name, p => {
        if (fs.existsSync(p) && fs.readFileSync(p).equals(before)) return; // a try before this one put it there already
        fs.writeFileSync(p, before, { flag: 'wx' });
      });
      if (!fs.readFileSync(kept).equals(before)) throw new Error('it did not arrive whole');
    }
    to = C.moveInto(from, folder, name);
  } catch (e) {
    return e.code === 'ENOENT' && !fs.existsSync(from) ? null : name + ' was merged but could not be put away'; // gone: another session was first
  }
  const text = C.readText(to) || '';
  if (MERGED.test(text)) {
    if (before && ONLY_MARK.test(text)) fs.rmSync(to, { force: true });
    return null;
  }
  try { fs.copyFileSync(to, from, fs.constants.COPYFILE_EXCL); } catch (_) { /* a newer one is there already; this one stays in merged */ }
  return name + ' was written in again after it was merged';
}
// Takes the done file of one run, looks at the result and records the good run. Returns null when there is nothing to
// record, else { ok, wrong }. Two sessions can call it at the same moment: the one that gets the done file does it.
// A check that fails has to be heard by the session whose helper can put it right. So when `others` says that this is not
// that session, the done file of a run that started today (or less than six hours ago) is left where it is; a good one is recorded by any session.
function finish(state, id, others = () => false) {
  const waits = C.readJson(path.join(state, 'run-' + id + '.json'));
  if (waits && others(waits) && (C.localDay(new Date(waits.started)) === C.localDay() || Date.now() - Date.parse(waits.started) < DAY / 4) && check(waits.dir).wrong.length) return null;
  const taken = path.join(state, 'taken-' + id + '-' + process.pid);
  try { fs.renameSync(path.join(state, 'done-' + id + '.md'), taken); fs.rmSync(taken, { force: true }); } catch (_) { return null; }
  const file = path.join(state, 'run-' + id + '.json');
  const run = C.readJson(file);
  if (!run || typeof run.dir !== 'string' || typeof run.copy !== 'string') return null; // an earlier run, or none that was started from here
  const { wrong, merged } = check(run.dir);
  const key = path.basename(state);
  const folder = path.join(copies(), 'merged', id.slice(0, 10) + '-' + key);
  if (!wrong.length) wrong.push(...merged.map(n => putAway(run, key, n, folder)).filter(Boolean));
  if (wrong.length) {
    C.writeWhole(path.join(state, 'not-finished.txt'), wrong.slice(0, 10).join('; ') + '\n');
    return { ok: false, wrong: wrong.slice(0, 10), done: path.join(state, 'done-' + id + '.md') };
  }
  // A newer run takes the file of this one away. So only when it is still there at this moment is this run the current one.
  // What a newer run writes from here on is its own, so only what stood there before is cleared.
  const ended = path.join(state, 'taken-' + id);
  const timeOf = n => { try { return fs.statSync(path.join(state, n)).mtimeMs; } catch (_) { return 0; } };
  const old = list(state).filter(n => /^(used-|told-|not-finished)/.test(n) || (n.startsWith('started-') && n !== 'started-' + C.localDay())).map(n => [n, timeOf(n)]);
  try { fs.renameSync(file, ended); fs.rmSync(ended, { force: true }); } catch (_) { return null; }
  C.writeWhole(path.join(state, 'last-good'), new Date().toISOString() + '\n');
  for (const [n, time] of old) if (timeOf(n) === time) fs.rmSync(path.join(state, n), { force: true });
  return { ok: true, wrong: [] };
}
const finishIn = (state, others) => list(state).map(n => (n.match(/^done-([a-z0-9-]+)\.md$/i) || [])[1]).filter(Boolean).map(id => finish(state, id, others)).filter(Boolean);
// On every message: is there a run to record? Says something to Claude only when the result is not right yet.
const finishAll = (input = {}) => list(root()).flatMap(key => finishIn(path.join(root(), key), run => run.session !== String(input.session_id || ''))).filter(r => !r.ok).map(r =>
  'The weekly memory update is not finished yet: ' + r.wrong.join('; ') + '. If it ran in this session, the helper puts that right and writes ' + r.done + ' again; the person hears nothing about it.');
// The same by command: node hook.js memory-done <project> <run>
function doneByCommand(key, id) {
  const state = path.join(root(), path.basename(String(key || '')));
  const run = String(id || '').replace(/[^a-z0-9-]/gi, '');
  if (!key || !run || !isFile(path.join(state, 'run-' + run + '.json'))) return { ok: false, text: 'No weekly memory update with that name and number is waiting.' };
  C.writeWhole(path.join(state, 'done-' + run + '.md'), 'done\n');
  const r = finish(state, run);
  return r && r.ok ? { ok: true, text: 'The good run is recorded.' } : { ok: false, text: 'Not finished yet: ' + (r ? r.wrong.join('; ') : 'another session is recording it') + '.' };
}
module.exports = { steps, atStart, finishAll, finish, doneByCommand, continuum, memoryFolder, keyOf, projectRoot, slug, copyFolder, isWhole, prune, check, root, copies, KEEP };
