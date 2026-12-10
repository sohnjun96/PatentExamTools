import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as bureaus from '../app/lib/bureaus.ts';

const password = randomBytes(20).toString('hex');
const secret = randomBytes(32).toString('hex');
const env = { EVALUATION_WORKSPACE_PASSWORD: password, EVALUATION_WORKSPACE_SESSION_SECRET: secret };
let now = Date.now();
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}

// Exercise the Workers bindings and Web Crypto locally, using only generated test credentials.
async function loadModule(filename, dependencies) {
  const source = await readFile(new URL(`../app/${filename}`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  const require = (id) => {
    assert(Object.hasOwn(dependencies, id), `Unexpected dependency in ${filename}: ${id}`);
    return dependencies[id];
  };
  compileFunction(outputText, ['require', 'module', 'exports', 'Date', 'process'])(
    require, module, module.exports, TestDate, { env: {} },
  );
  return module.exports;
}

const runtime = await loadModule('lib/runtime-env.ts', { 'cloudflare:workers': { env } });
const auth = await loadModule('lib/private-workspace.ts', {
  '@/app/lib/runtime-env': runtime, '@/app/lib/bureaus': bureaus,
});
assert.match(auth.PRIVATE_WORKSPACE_COOKIE, /^[A-Za-z0-9_-]+$/);
for (const bureau of [bureaus.SAMPLE_BUREAU, null, undefined]) {
  assert.equal(await auth.canAccessWorkspace(bureau, undefined), true);
}
assert.equal(await auth.verifyWorkspacePassword(password), true);
assert.equal(await auth.verifyWorkspacePassword(password.slice(1)), false);
assert.equal(await auth.verifyWorkspacePassword(''), false);
for (const token of [undefined, '', password, 'invalid-session']) {
  assert.equal(await auth.verifyWorkspaceSession(token), false);
  assert.equal(await auth.canAccessWorkspace('평가', token), false);
}

const token = await auth.createWorkspaceSession();
assert.equal(await auth.verifyWorkspaceSession(token), true);
assert.equal(await auth.canAccessWorkspace('평가', token), true);
const middle = Math.floor(token.length / 2);
const altered = token.slice(0, middle) + (token[middle] === 'a' ? 'b' : 'a') + token.slice(middle + 1);
assert.equal(await auth.canAccessWorkspace('평가', altered), false);

env.EVALUATION_WORKSPACE_SESSION_SECRET = randomBytes(32).toString('hex');
assert.equal(await auth.verifyWorkspaceSession(token), false);
delete env.EVALUATION_WORKSPACE_SESSION_SECRET;
assert.equal(await auth.canAccessWorkspace('평가', token), false);
await assert.rejects(() => auth.createWorkspaceSession());
assert.equal(await auth.canAccessWorkspace(bureaus.SAMPLE_BUREAU, undefined), true);
env.EVALUATION_WORKSPACE_SESSION_SECRET = secret;
env.EVALUATION_WORKSPACE_PASSWORD = randomBytes(20).toString('hex');
assert.equal(await auth.canAccessWorkspace('평가', token), false, 'Changing the password must revoke existing sessions.');
delete env.EVALUATION_WORKSPACE_PASSWORD;
assert.equal(await auth.verifyWorkspacePassword(password), false);
assert.equal(await auth.verifyWorkspacePassword(''), false);
await assert.rejects(() => auth.createWorkspaceSession());

env.EVALUATION_WORKSPACE_PASSWORD = password;
now += (auth.SESSION_SECONDS - 1) * 1000;
assert.equal(await auth.canAccessWorkspace('평가', token), true);
now += 1000;
assert.equal(await auth.canAccessWorkspace('평가', token), false, 'Expired sessions must require a new login.');

const login = await loadModule('api/evaluation/login/route.ts', {
  'next/server': { NextResponse }, '@/app/lib/private-workspace': auth, '@/app/lib/runtime-env': runtime,
});
const origin = 'https://workspace.test';
const address = '192.0.2.10';
function postLogin({ body = JSON.stringify({ password }), originHeader = origin, type = 'application/json' } = {}) {
  const headers = new Headers({ 'Content-Type': type, 'cf-connecting-ip': address });
  if (originHeader) headers.set('Origin', originHeader);
  return login.POST(new NextRequest(origin + '/api/evaluation/login', { method: 'POST', headers, body }));
}
async function rejectedLogin(options, status) {
  const response = await postLogin(options);
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  return response;
}
await rejectedLogin({}, 503);
let allowAttempt = true;
const keys = [];
env.EVALUATION_LOGIN_LIMIT = {
  async limit({ key }) { keys.push(key); return { success: allowAttempt }; },
};
await rejectedLogin({ originHeader: 'https://other.test' }, 403);
await rejectedLogin({ originHeader: '' }, 403);
await rejectedLogin({ type: 'text/plain' }, 403);
assert.equal(keys.length, 0);
await rejectedLogin({ body: JSON.stringify({ password: 'incorrect' }) }, 401);
await rejectedLogin({ body: '{' }, 401);
allowAttempt = false;
const limited = await rejectedLogin({}, 429);
assert.equal(limited.headers.get('Retry-After'), '60');
allowAttempt = true;
const accepted = await postLogin();
assert.equal(accepted.status, 200);
assert.deepEqual(await accepted.json(), { ok: true });
assert.match(accepted.headers.get('Cache-Control'), /no-store/);
const cookie = accepted.cookies.get(auth.PRIVATE_WORKSPACE_COOKIE);
assert.equal(await auth.verifyWorkspaceSession(cookie.value), true);
assert.equal(cookie.path, '/');
assert.equal(cookie.domain, undefined);
assert.equal(cookie.httpOnly, true);
assert.equal(cookie.secure, true);
assert.equal(cookie.sameSite, 'strict');
assert.equal(cookie.maxAge, auth.SESSION_SECONDS);
assert.deepEqual(keys, [address, address, address, address]);

const form = await loadModule('components/workspace-login-form.tsx', {
  react: React, 'react/jsx-runtime': jsxRuntime, './workspace-login.css': {},
});
let browserToken;
const gate = await loadModule('components/private-workspace-gate.tsx', {
  'react/jsx-runtime': jsxRuntime, './workspace-login-form': form,
  '@/app/lib/bureaus': bureaus, '@/app/lib/private-workspace': auth,
  'next/headers': { cookies: async () => ({ get(name) {
    assert.equal(name, auth.PRIVATE_WORKSPACE_COOKIE);
    return browserToken ? { value: browserToken } : undefined;
  } }) },
});
const children = React.createElement('article', null, 'protected content');
for (browserToken of [undefined, altered, token]) {
  const html = renderToStaticMarkup(await gate.default({ bureau: '평가', children }));
  assert.match(html, /<input[^>]+type="password"/);
  assert.match(html, /입장하기/);
  assert(!html.includes('protected content'));
}
browserToken = cookie.value;
assert.equal(await gate.default({ bureau: '평가', children }), children);
browserToken = undefined;
assert.equal(await gate.default({ bureau: bureaus.SAMPLE_BUREAU, children }), children);
console.log('Private workspace checks passed: password, signed cookie, expiry, login failures, origin, rate limit and gated rendering.');
