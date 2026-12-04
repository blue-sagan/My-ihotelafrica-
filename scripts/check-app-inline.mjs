import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const executable = scripts.filter(([, attrs, body]) =>
  !/\bsrc\s*=/.test(attrs) &&
  !attrs.includes('application/ld+json') &&
  !attrs.includes('application/json') &&
  body.trim()
);
if (!executable.length) throw new Error('No inline JavaScript was found in app.html');
for (const [index, [, attrs, body]] of executable.entries()) {
  try {
    new vm.Script(body, { filename: 'app.html:inline-script-' + (index + 1) });
  } catch (error) {
    process.stderr.write(String(error.stack || error) + '\n');
    process.exitCode = 1;
  }
}
if (!process.exitCode) process.stdout.write('app.html inline JavaScript syntax: OK\n');
