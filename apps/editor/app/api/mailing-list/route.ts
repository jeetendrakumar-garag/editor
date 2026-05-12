import { NextResponse } from 'next/server'
import { supabase } from '../../../lib/supabase'

const KEY = 'mailing-list'

async function read() {
  const { data } = await supabase.from('settings').select('value').eq('key', KEY).single()
  return data?.value ?? null
}

async function write(value: unknown) {
  await supabase.from('settings').upsert({ key: KEY, value })
}

export async function GET() {
  const data = await read()
  if (data?.smtp) {
    return NextResponse.json({ ...data, smtp: { ...data.smtp, pass: data.smtp.pass ? '••••••••' : '' } })
  }
  return NextResponse.json(data)
}

export async function PUT(request: Request) {
  try {
    const body = await request.json()
    const current = await read() ?? {}
    const newPass = body.smtp?.pass && body.smtp.pass !== '••••••••'
      ? body.smtp.pass
      : current?.smtp?.pass ?? ''
    const merged = {
      ...current,
      ...body,
      smtp: { ...current.smtp, ...body.smtp, pass: newPass },
    }
    await write(merged)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status: 500 })
  }
}
