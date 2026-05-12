import { NextResponse } from 'next/server'
import { supabase } from '../../../../../../../lib/supabase'

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'])
const BUCKET = 'stage-images'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; stageId: string }> },
) {
  const { id, stageId } = await params

  const formData = await request.formData()
  const file = formData.get('file') as File | null
  const caption = (formData.get('caption') as string | null) ?? ''

  if (!file) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json({ error: 'Only JPEG, PNG, WebP, and GIF images are allowed' }, { status: 400 })
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const imageId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  const filename = `${id}-s${stageId}-${imageId}.${ext}`

  const buffer = Buffer.from(await file.arrayBuffer())

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filename, buffer, { contentType: file.type, upsert: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(filename)

  return NextResponse.json({
    id: imageId,
    filename,
    url: publicUrl,
    caption: caption || undefined,
    uploadedAt: new Date().toISOString(),
  })
}
