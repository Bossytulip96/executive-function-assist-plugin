'use strict';
// Builds "Executive Function Assist Guide for Claude.html" from GUIDE-CLAUDE.md, so the guide opens in the browser
// with a double-click. Only what the guide uses: # and ## headings, paragraphs, 1. and - lists, a - list nested
// three spaces under a numbered item, indented continuation lines, ``` code blocks, **bold**, `code`, --- and
// <!-- comments --> (dropped). No dependencies. Run: node scripts/build-guide.js
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'GUIDE-CLAUDE.md');
const TARGET = path.join(ROOT, 'Executive Function Assist Guide for Claude.html');
const TITLE = 'Executive Function Assist setup guide';
const STYLE = [
  ':root{--bg:#fdfdfb;--fg:#1d1d1f;--rule:#d9d9de;--code:#eeeef2}',
  '@media (prefers-color-scheme:dark){:root{--bg:#18181b;--fg:#ececf0;--rule:#3a3a42;--code:#2a2a31}}',
  'body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.6 system-ui,sans-serif}',
  'main{max-width:46em;margin:0 auto;padding:1.5em 16px 3em;overflow-wrap:break-word}',
  'h1{font-size:1.7em;line-height:1.25}h2{font-size:1.3em;margin-top:1.8em}',
  'li{margin:0.35em 0}hr{border:0;border-top:1px solid var(--rule);margin:2em 0}',
  'code{background:var(--code);border-radius:4px;padding:0.1em 0.3em}',
  'pre{background:var(--code);border-radius:6px;padding:0.8em 1em;overflow-x:auto;font-size:1.05em}pre code{padding:0}'
].join('\n');
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = t => t.split(/(`[^`]+`)/).map(p => /^`[^`]+`$/.test(p) ? '<code>' + esc(p.slice(1, -1)) + '</code>'
  : esc(p).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')).join('');

function render(md) {
  const out = [];
  let open = null;
  const close = () => {
    if (!open) return;
    if (open.kind === 'p') out.push('<p>' + inline(open.lines.join(' ')) + '</p>');
    else out.push('<' + open.kind + '>\n' + open.items.map(i => '<li>' + inline(i.text) +
      (i.sub.length ? '\n<ul>\n' + i.sub.map(s => '<li>' + inline(s) + '</li>').join('\n') + '\n</ul>\n' : '') + '</li>').join('\n') + '\n</' + open.kind + '>');
    open = null;
  };
  const text = md.replace(/\r\n?/g, '\n').replace(/^<!--[\s\S]*?-->[^\n]*(\n|$)/gm, '');
  let code = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    let m;
    if (code) { if (/^```$/.test(line)) { out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>'); code = null; } else code.push(raw); continue; }
    if (/^```/.test(line)) { close(); code = []; }
    else if (!line) close();
    else if (line === '---') { close(); out.push('<hr>'); }
    else if ((m = line.match(/^(#{1,2}) (.*)$/))) { close(); out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); }
    else if ((m = line.match(/^(\d+)\. (.*)$/)) || (m = line.match(/^()- (.*)$/))) {
      const kind = m[1] ? 'ol' : 'ul';
      if (!open || open.kind !== kind) { close(); open = { kind, items: [] }; }
      open.items.push({ text: m[2], sub: [] });
    } else if (open && open.kind === 'ol' && (m = line.match(/^ {3}- (.*)$/))) open.items[open.items.length - 1].sub.push(m[1]);
    else if (open && open.kind !== 'p' && /^ /.test(line)) {
      const it = open.items[open.items.length - 1];
      if (it.sub.length) it.sub[it.sub.length - 1] += ' ' + line.trim(); else it.text += ' ' + line.trim();
    } else if (open && open.kind === 'p') open.lines.push(line.trim());
    else { close(); open = { kind: 'p', lines: [line.trim()] }; }
  }
  close();
  return ['<!doctype html>', '<html lang="en">', '<head>', '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">', '<title>' + TITLE + '</title>',
    '<style>', STYLE, '</style>', '</head>', '<body>', '<main>', ...out, '</main>', '</body>', '</html>', ''].join('\n');
}
if (require.main === module) {
  fs.writeFileSync(TARGET, render(fs.readFileSync(SOURCE, 'utf8')), 'utf8');
  console.log('Wrote ' + TARGET);
}
module.exports = { render, SOURCE, TARGET };
