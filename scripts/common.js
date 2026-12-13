'use strict';
// Small things every part uses: where the folders are, reading and writing a file whole, the local date.
// Tests point USERPROFILE, CLAUDE_CONFIG_DIR and EFA_HOME at a throwaway folder.
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME = 'Executive Function Assist';
const FOLDER = '.executive-function-assist';
const profile = () => process.env.USERPROFILE || os.homedir();
const home = () => process.env.EFA_HOME || path.join(profile(), FOLDER);
const claudeDir = () => path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(profile(), '.claude'));
const settingsFile = () => path.join(claudeDir(), 'settings.json');
const plain = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// The text of a file, or null when it is not there or cannot be read.
function readText(file) { try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (_) { return null; } }
function readJson(file) {
  try { const v = JSON.parse(readText(file)); return plain(v) ? v : null; } catch (_) { return null; }
}
// Windows refuses a rename for a moment while another program (a virus scanner, the other session) has the file open.
function retry(fn) {
  for (let n = 1; ; n++) {
    try { return fn(); } catch (e) {
      if (n >= 10 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * n);
    }
  }
}
// Writes next to the file and then puts it in place, so nobody ever reads half a file. With `still`, that is asked right
// before every try to replace the file; when it says no, nothing is replaced and the answer is false.
function writeWhole(file, text, still) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  let done = false;
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', flag: 'wx' });
    done = retry(() => { if (still && !still()) return false; fs.renameSync(tmp, file); return true; });
  } finally { if (!done) fs.rmSync(tmp, { force: true }); }
  return done;
}
// What is in a folder, one name at a time, so a huge folder is never read whole. `cut` is true when it stopped early.
const MAX_NAMES = 5000;
function entries(dir, { max = MAX_NAMES, until = Date.now() + 2000 } = {}) {
  const found = [];
  const d = fs.opendirSync(dir);
  try {
    for (let e = d.readSync(); e; e = d.readSync()) {
      if (found.length >= max || Date.now() > until) return { found, cut: true };
      found.push(e);
    }
  } finally { d.closeSync(); }
  return { found, cut: false };
}
// Makes the file only when it is not there yet. True for the one that made it, also when two try at the same moment.
function writeOnce(file, text) {
  try { fs.writeFileSync(file, text, { encoding: 'utf8', flag: 'wx' }); return true; } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
}
// Puts something in a folder under its own name, else name-2, name-3... `take` gets a name and has to fail with EEXIST when
// it is taken already, so two sessions at the same moment never get the same one.
function freeName(folder, name, take) {
  fs.mkdirSync(folder, { recursive: true });
  const { name: base, ext } = path.parse(name);
  for (let n = 1; ; n++) {
    const to = path.join(folder, n === 1 ? name : base + '-' + n + ext);
    try { take(to); return to; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}
// Moves a file into a folder. The name is taken with an empty file first; the move then replaces only that empty file.
function moveInto(from, folder, name) {
  const to = freeName(folder, name, p => fs.writeFileSync(p, '', { flag: 'wx' }));
  try { retry(() => fs.renameSync(from, to)); return to; } catch (e) { fs.rmSync(to, { force: true }); throw e; }
}
const two = n => String(n).padStart(2, '0');
// The computer's own local date, so a name shows the date the person sees: 2026-01-31.
const localDay = (d = new Date()) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
// Text from a file on one line, cut to a length, so it cannot start a new line in what Claude reads.
const oneLine = (text, max) => { const t = String(text).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 3) + '...' : t; };
// The version a program folder says it is, and which of two versions is the older one.
const versionIn = root => String((readJson(path.join(root, '.claude-plugin', 'plugin.json')) || {}).version || '');
function older(a, b) {
  const [x, y] = [a, b].map(v => String(v || '0').split('.').map(n => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
}

module.exports = { versionIn, older, NAME, FOLDER, profile, home, claudeDir, settingsFile, plain, readText, readJson, retry, writeWhole, writeOnce, freeName, moveInto, entries, MAX_NAMES, two, localDay, oneLine };
