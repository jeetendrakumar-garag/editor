import { createHmac } from 'crypto'
import { NextResponse } from 'next/server'

const PASSWORD = process.env.AUTH_PASSWORD ?? ''
const SECRET = process.env.AUTH_SECRET ?? 'change-me'
const COOKIE = 'auth_session'
const MAX_AGE = 60 * 60 * 24 * 7 // 7 days

function sign(value: string): string {
  const hmac = createHmac('sha256', SECRET)
  hmac.update(value)
  return `${value}.${hmac.digest('hex')}`
}

export async function POST(request: Request) {
  const { password } = await request.json() as { password?: string }

  if (!password || password !== PASSWORD) {
    return NextResponse.json({ error: 'Invalid password' }, { status: 401 })
  }

  const token = sign(`authenticated`)
  const response = NextResponse.json({ ok: true })
  response.cookies.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: MAX_AGE,
    path: '/',
  })
  return response
}
