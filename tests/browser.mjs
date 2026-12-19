// Finding Chrome. The suites drive a real browser through puppeteer-core, which
// ships no browser of its own, so the executable has to be located rather than
// assumed: Jordan's machine keeps it under Program Files, a CI runner keeps it
// somewhere else entirely. CHROME_PATH wins when set (that is how CI points at
// the runner's own copy), otherwise the usual places for this platform are tried.
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const CANDIDATES = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ],
};

export function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv) {
    if (!existsSync(fromEnv)) throw new Error(`CHROME_PATH points at ${fromEnv}, which does not exist.`);
    return fromEnv;
  }
  const found = (CANDIDATES[process.platform] ?? []).find((p) => existsSync(p));
  if (!found) {
    throw new Error(
      `No Chrome found on this ${process.platform} machine. Install Chrome, or set CHROME_PATH to its executable.`,
    );
  }
  return found;
}

export function launch(options = {}) {
  // A CI runner executes as root, where Chrome's sandbox refuses to start, and
  // its /dev/shm is too small for the default shared-memory use. Neither flag
  // belongs on a real machine, so both are limited to Linux.
  const args = process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
  return puppeteer.launch({
    executablePath: chromePath(),
    headless: 'new',
    ...options,
    args: [...args, ...(options.args ?? [])],
  });
}
