'use strict';
// Shared by the test files: one throwaway folder (with a space in its name) that USERPROFILE, HOME and CLAUDE_CONFIG_DIR
// point into, so the real Claude settings and the real profile are never read or written.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'efa test ')));
const home = path.join(temp, 'home folder');
const claudeDir = path.join(temp, 'claude');
const settings = path.join(claudeDir, 'settings.json');
const efaHome = path.join(home, '.executive-function-assist');
for (const name of Object.keys(process.env)) if (/^(EFA_HOME|CONTINUUM_|CLAUDE_PLUGIN_ROOT|CLAUDE_CODE_)/i.test(name)) delete process.env[name];
// This process too, so the parts the tests call directly look at the same throwaway folder.
Object.assign(process.env, { USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: claudeDir });
fs.mkdirSync(home, { recursive: true });

let count = 0;
async function step(name, fn) { await fn(); count++; console.log('PASS ' + count + ': ' + name); }
const script = name => path.join(root, 'scripts', name);
function run(file, args, input, extra = {}) {
  const r = spawnSync(process.execPath, [file, ...args], { cwd: temp, env: { ...process.env, ...extra }, input, encoding: 'utf8', timeout: 30000 });
  assert.ifError(r.error);
  return r;
}
const hook = (args, input, extra) => run(script('hook.js'), args, typeof input === 'string' ? input : JSON.stringify(input), extra);
const setup = (args, answers) => run(script('setup.js'), args, answers);
// Several hooks started at the same moment, the way two sessions do it.
const together = jobs => Promise.all(jobs.map(([args, input]) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [script('hook.js'), ...args], { cwd: temp, env: process.env });
  let stdout = '';
  p.stdout.on('data', d => { stdout += d; });
  p.on('error', reject);
  p.on('close', status => resolve({ status, stdout }));
  p.stdin.end(JSON.stringify(input));
})));
const ctx = r => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const age = (file, days) => { const t = new Date(Date.now() - days * 864e5); fs.utimesSync(file, t, t); return file; };
const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString() + '\n';
const clean = () => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
module.exports = { assert, fs, os, path, root, temp, home, claudeDir, settings, efaHome, step, run, script, hook, setup, together, ctx, write, age, daysAgo, clean, total: () => count };
