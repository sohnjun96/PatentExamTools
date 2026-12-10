import { NextRequest, NextResponse } from 'next/server';
import { createWorkspaceSession, isWorkspaceLoginConfigured, PRIVATE_WORKSPACE_COOKIE, SESSION_SECONDS, verifyWorkspacePassword } from '@/app/lib/private-workspace';
import { bindings } from '@/app/lib/runtime-env';

const headers = { 'Cache-Control': 'private, no-store' };

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin || request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return NextResponse.json({ error: '로그인 요청을 확인해 주세요.' }, { status: 403, headers });
  }
  const limiter = bindings().EVALUATION_LOGIN_LIMIT;
  if (!limiter || !isWorkspaceLoginConfigured()) return NextResponse.json({ error: '평가 업무 공간의 로그인 설정이 필요합니다. 관리자에게 문의해 주세요.' }, { status: 503, headers });
  const { success } = await limiter.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return NextResponse.json({ error: '시도 횟수가 많습니다. 1분 후 다시 시도해 주세요.' }, { status: 429, headers: { ...headers, 'Retry-After': '60' } });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('password' in body) || typeof body.password !== 'string' || !await verifyWorkspacePassword(body.password)) {
    return NextResponse.json({ error: '비밀번호를 확인해 주세요.' }, { status: 401, headers });
  }
  const response = NextResponse.json({ ok: true }, { headers });
  response.cookies.set(PRIVATE_WORKSPACE_COOKIE, await createWorkspaceSession(), {
    httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: SESSION_SECONDS,
  });
  return response;
}
