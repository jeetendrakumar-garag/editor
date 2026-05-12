import { NextResponse } from 'next/server'
import { supabase } from '../../../lib/supabase'
import type { Project } from '../../../types/project'

export async function GET() {
  const { data, error } = await supabase
    .from('projects')
    .select('data')
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json((data ?? []).map((r) => r.data as Project))
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Project
    const { error } = await supabase
      .from('projects')
      .insert({ id: body.id, data: body })

    if (error) {
      const status = error.code === '23505' ? 409 : 500
      return NextResponse.json({ error: error.message }, { status })
    }

    return NextResponse.json(body, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save project' },
      { status: 500 },
    )
  }
}
