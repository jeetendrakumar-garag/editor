import { createHmac } from 'crypto'
import { type NextRequest, NextResponse } from 'next/server'

const SECRET = process.env.AUTH_SECRET ?? 'change-me'
const COOKIE = 'auth_session'

function verify(token: string): boolean {
  const lastDot = token.lastIndexOf('.')
  if (lastDot === -1) return false
  const value = token.slice(0, lastDot)
  const hmac = createHmac('sha256', SECRET)
  hmac.update(value)
  const expected = hmac.digest('hex')
  return token.slice(lastDot + 1) === expected
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Allow login page and auth API through
  if (
    pathname === '/login' ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/fonts/') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next()
  }

  const token = request.cookies.get(COOKIE)?.value
  if (token && verify(token)) {
    return NextResponse.next()
  }

  const loginUrl = new URL('/login', request.url)
  loginUrl.searchParams.set('from', pathname)
  return NextResponse.redirect(loginUrl)
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
