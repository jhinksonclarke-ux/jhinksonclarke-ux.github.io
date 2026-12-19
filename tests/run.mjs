// Runs the whole check suite against a local copy of the site.
// Usage: npm test            (serves the site itself, then checks it)
//        npm test -- <url>   (checks a copy that is already running)
//
// Serving, checking and tearing down live here rather than in the CI workflow
// so that an automated run and a run on Jordan's machine are the same command,
// and a failure can be reproduced locally exactly as CI saw it.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const PORT = Number(process.env.PORT ?? 4173);
const given = process.argv[2];
const site = given ?? `http://localhost:${PORT}/`;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function answering(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

function run(script, args = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, script), ...args], {
      cwd: root,
      stdio: 'inherit',
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

let server;
if (!given) {
  // Reuse a copy that is already up. Jordan often has the dev server running,
  // and starting a second one on the same port would fail for no good reason.
  if (await answering(site)) {
    console.log(`Using the server already answering on ${site}\n`);
  } else {
    console.log(`Starting a server on ${site}`);
    server = spawn(process.execPath, [join(root, 'node_modules/serve/build/main.js'), '-l', String(PORT), '--no-clipboard', '.'], {
      cwd: root,
      stdio: 'ignore',
    });
    let up = false;
    for (let i = 0; i < 40 && !up; i++) {
      await wait(250);
      up = await answering(site);
    }
    if (!up) {
      server.kill();
      console.error(`The server never answered on ${site}. Is the port in use?`);
      process.exit(1);
    }
    console.log('Server is up.\n');
  }
}

const codes = {};
try {
  console.log('=== Interaction checks ===');
  codes.interact = await run('interact.mjs', [site]);
  console.log('\n=== Site audit ===');
  codes.audit = await run('audit.mjs', [site]);
} finally {
  server?.kill();
}

const failed = Object.entries(codes).filter(([, code]) => code !== 0);
console.log('\n================================');
if (failed.length === 0) {
  console.log('All checks passed.');
} else {
  console.log(`FAILED: ${failed.map(([name]) => name).join(', ')}`);
  console.log('Scroll up for the detail - a FAIL line, or a line beginning with "!".');
}
process.exitCode = failed.length ? 1 : 0;
