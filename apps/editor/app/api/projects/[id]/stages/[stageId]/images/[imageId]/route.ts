import { NextResponse } from 'next/server'
import { supabase } from '../../../../../../../../lib/supabase'

const BUCKET = 'stage-images'

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; stageId: string; imageId: string }> },
) {
  const { id, stageId, imageId } = await params

  // List files matching the imageId prefix to find the exact filename with extension
  const prefix = `${id}-s${stageId}-${imageId}`
  const { data: files } = await supabase.storage.from(BUCKET).list('', { search: prefix })

  if (files && files.length > 0) {
    await supabase.storage.from(BUCKET).remove(files.map((f) => f.name))
  }

  return NextResponse.json({ ok: true })
}
