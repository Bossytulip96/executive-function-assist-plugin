'use strict';
// The project lists: one small Markdown file per project in <home>\projects\. Claude writes them with its own file
// tools, the way rules/RULES.md shows. This file only reads them, and moves a list to projects\finished\ when nothing
// on it has been left for a month. It never writes into a list, so two sessions can never damage one from here.
const fs = require('fs');
const path = require('path');
const C = require('./common');

const MONTH = 31 * 864e5;
const MAX_FILES = 200;          // at a session start only the newest ones are read
const MAX_TIME = 4000;          // milliseconds for reading all of them; a hook line gets 10 seconds
const MAX_BYTES = 64 * 1024;    // of one file
const WHOLE = 3000;             // characters of a list that is shown whole
const OTHERS = 12;              // lists named with how many are left; the rest is only counted
const dir = () => path.join(C.home(), 'projects');

// Title, where it stopped, the items left and the finished ones. Takes small differences in how a list was written.
function parse(text) {
  const list = { title: '', stopped: '', left: [], done: [] };
  let inDone = false;
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    let m;
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) {
      inDone = /^##\s+done:?$/i.test(line); // only this heading; "# Done by Friday" is the title of a list
      if (!inDone && !list.title) list.title = m[1].trim();
    } else if ((m = line.match(/^[-*_\s]*where we stopped[*_\s]*:[*_\s]*(.*)$/i))) list.stopped = m[1];
    else if ((m = line.match(/^(?:\d+[.)]|[-*+])\s+(.*)$/))) (inDone ? list.done : list.left).push(m[1]);
  }
  return list;
}
function readStart(file, size) {
  if (size <= MAX_BYTES) return fs.readFileSync(file, 'utf8');
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(MAX_BYTES); return b.toString('utf8', 0, fs.readSync(fd, b, 0, MAX_BYTES, 0)); } finally { fs.closeSync(fd); }
}
// The lists, the one changed last first. Says with them what it could not do: `failed` when the folder is there but could
// not be read, `missed` for how many lists at least were not read (over the limit, no time left, or the file refused).
function all({ limit = Infinity, before = Infinity } = {}) {
  const out = { lists: [], missed: 0, failed: false };
  const until = Date.now() + MAX_TIME;
  let names;
  try {
    const r = C.entries(dir(), { until });
    names = r.found.filter(e => e.isFile() && /^[^.].*\.md$/i.test(e.name)).map(e => e.name);
    if (r.cut) out.missed++;
  } catch (e) { return { ...out, failed: e.code !== 'ENOENT' }; }
  const found = [];
  for (const name of names) {
    if (Date.now() > until) { out.missed++; continue; }
    try { const s = fs.statSync(path.join(dir(), name)); found.push({ name, size: s.size, time: s.mtimeMs }); } catch (e) { if (e.code !== 'ENOENT') out.missed++; }
  }
  for (const [i, f] of found.filter(x => x.time < before).sort((a, b) => b.time - a.time).entries()) {
    if (i >= limit || Date.now() > until) { out.missed++; continue; }
    try {
      const text = readStart(path.join(dir(), f.name), f.size).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
      const list = parse(text);
      if (text) out.lists.push({ ...f, text, ...list, partial: f.size > MAX_BYTES, title: C.oneLine(list.title || f.name.replace(/\.md$/i, ''), 80) });
    } catch (e) { if (e.code !== 'ENOENT') out.missed++; }
  }
  return out;
}
// Finished means: the whole file was read, something is under Done and nothing is left. A file in another shape is never
// called finished.
const finished = l => !l.partial && !l.left.length && l.done.length > 0;
const count = l => (l.partial ? 'at least ' : '') + l.left.length + ' left';

// A list as it stands in its file; a very long one without what does not fit, the items left first.
function whole(l) {
  if (!l.partial && l.text.length <= WHOLE) return l.text;
  const out = ['# ' + l.title, '', 'Where we stopped: ' + C.oneLine(l.stopped || 'not written down', 300), ''];
  let size = out.join('\n').length;
  let n = 0;
  for (; n < l.left.length; n++) {
    const item = (n + 1) + '. ' + C.oneLine(l.left[n], 200);
    if (size + item.length + 1 > WHOLE - 200) break;
    out.push(item); size += item.length + 1;
  }
  out.push('', l.partial ? '(Cut here: the file is too long to read whole; ' + count(l) + '. The whole list is in the file.)'
    : '(Cut here: ' + l.left.length + ' left in all, ' + l.done.length + ' under Done. The whole list is in the file.)');
  return out.join('\n');
}
const named = l => l.name + ', changed ' + C.localDay(new Date(l.time));
function others(rest, missed) {
  if (!rest.length && !missed) return [];
  return ['', 'Other open lists in that folder:', ...rest.slice(0, OTHERS).map(l => '- ' + l.title + ': ' + count(l) + ' (' + C.oneLine(l.name, 80) + ')'),
    ...(rest.length > OTHERS ? ['- and ' + (rest.length - OTHERS) + ' more'] : []), ...(missed ? ['- ' + missed + ' or more other files there were not read, so this is not every list'] : [])];
}

// For the session start: the newest open list whole, the others by name and number left. null when there is none.
function atStart() {
  const { lists, missed } = all({ limit: MAX_FILES });
  const open = lists.filter(l => !finished(l));
  if (!open.length) {
    return missed ? 'None of the ' + lists.length + ' project lists read just now, in ' + dir() + ', has anything left. ' + missed + ' or more others there were not read, so an open one can be among them. ' +
      'Nothing has to be said about this until the person comes back to a project; then look for its list in that folder.' : null;
  }
  return ['The saved project lists (rule 6), as they are now in ' + dir() + '. Nothing has to be said about them until the person comes back to one or asks.',
    '', 'The newest one, ' + named(open[0]) + ':', '', whole(open[0]), ...others(open.slice(1), missed)].join('\n');
}

// "Where were we": the person asks for their place. They can be as short as "I lost my place" and as long as
// "hey, sorry, I was away, where did we leave off with the photos yesterday?". A question that only starts the same
// way ("where were we going to put the desk?") does not count.
const PLACE = new RegExp('\\b(?:' + [
  'where (?:were|are|was|am) (?:we|i)', 'where (?:we|i) (?:were|was|are|am)(?: at)?',
  'where did (?:we|i) (?:leave|stop|end|get)(?: off| it| up| to)*', 'where (?:we|i) (?:left|stopped|ended)(?: off| it| up)*',
  'what (?:was i|were we) (?:just )?(?:doing|working on|up to|in the middle of)', 'what (?:i was|we were) (?:just )?(?:doing|working on|up to)',
  '(?:i|i have|i ve|i just|i think i) lost (?:my|the|our) (?:place|thread|spot)', 'lost my place'
].join('|') + ')(?: (?:at|again|now|today|yesterday|before|earlier|last (?:time|night|week)|(?:on|with|in|about|for) .*))*$');
function asksPlace(prompt) {
  const text = String(prompt || '');
  if (text.length > 300 || /^\s*[<[]/.test(text)) return false; // a helper's report or a notice of the app starts with a tag
  // Sentence by sentence: the question can stand before or after another short sentence.
  const parts = text.toLowerCase().split(/[.!?;,\n]+/).map(s => s.replace(/[^a-z]+/g, ' ').trim().replace(/(?: (?:please|claude|thanks|thank you|ok|okay))+$/, '')).filter(Boolean);
  return parts.some(s => s.split(' ').length <= 16 && PLACE.test(s));
}
// The words of the question itself, and the small ones, never name a project.
const COMMON = new Set(('the and with for our your from about where were are what was did does get got getting left leave leaving off list project working doing middle ' +
  'stop stopped stopping end ended ending lost place thread spot think just have back again now today yesterday before earlier last time night week ' +
  'pick remind tell forgot know hey sorry okay please claude thanks ' +
  'am an as at be by do go he hi if in is it ll me my no of oh ok on or re so to up us ve we').split(' '));
const wordsOf = t => new Set(String(t).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1 && !COMMON.has(w)));

// The answer to "where were we": the list they name, else the newest one or two, read from disk at this moment.
function place(prompt) {
  const { lists, missed, failed } = all();
  const open = lists.filter(l => !finished(l));
  const start = 'The person asks where they were. If their message also asks for something else, do that, and use what is here only to know where it stood. If it is the whole message, answer it like this. ';
  const here = 'If this conversation itself holds the place, answer with a short numbered list: where it stopped, then what is left. If it does not, ';
  if (failed || (!open.length && missed)) {
    return start + (failed ? 'The folder with the saved project lists, ' + dir() + ', could not be read.' : missed + ' or more of the saved project lists in ' + dir() + ' could not be read, and the others have nothing left.') +
      ' That does not mean that nothing is saved. ' + here + 'say in one line that the lists could not be read just now, and ask what they were working on.';
  }
  if (!open.length) {
    return start + (lists.length ? 'No saved list has anything left; the newest one, ' + lists[0].title + ', is finished. ' : 'No project list is saved yet. ') +
      here + 'say in one line that nothing is open, and ask what they were working on.';
  }
  const said = wordsOf(prompt);
  const hit = open.filter(l => [...wordsOf(l.title + ' ' + l.name.replace(/\.md$/i, ''))].some(w => said.has(w)));
  const show = hit.length ? hit.slice(0, 2) : open.slice(0, open[1] && open[0].time - open[1].time < 864e5 ? 2 : 1);
  return [start + 'This was read from their saved lists just now, so nothing has to be read again. The answer is a short numbered list and nothing else: first where it stopped, then what is left, one short line each. ' +
    (show.length > 1 ? 'Two lists are here: use the one this conversation is about, else the first, and name the other in one line. ' : '') +
    'If this conversation already went further than the list, use the newer place.',
  ...show.flatMap(l => ['', 'List ' + named(l) + ':', '', whole(l)]), ...others(open.filter(l => !show.includes(l)), missed)].join('\n');
}

// Moves lists with nothing left, not touched for a month, to projects\finished\. Never over another file. After the move
// the file is read once more: when somebody wrote in it at the same moment, or something is left, it gets its old name
// back. Nothing is copied: the same file gets the old name first, which Windows refuses when there is a new file with
// that name, and only then loses the new one. So no text can be lost; at worst there is a file in both places.
function tidy(now = Date.now()) {
  const moved = [];
  for (const l of all({ before: now - MONTH }).lists.filter(finished)) {
    try {
      const from = path.join(dir(), l.name);
      const target = C.moveInto(from, path.join(dir(), 'finished'), l.name);
      const s = fs.statSync(target);
      if (s.mtimeMs === l.time && s.size === l.size && finished({ ...l, ...parse(fs.readFileSync(target, 'utf8')) })) moved.push(target);
      else { fs.linkSync(target, from); fs.unlinkSync(target); }
    } catch (_) { /* another session moved it, or it is open: next time */ }
  }
  return moved;
}
module.exports = { dir, parse, all, finished, atStart, asksPlace, place, tidy, MONTH };
