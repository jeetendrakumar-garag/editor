'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { parseIsbRfqFile } from '../../lib/parse-rfq-excel'
import type {
  DesignRevision, DesignRevisionStatus,
  ManufacturedPart, PartStatus,
  Project, ProjectStatus,
  Shipment, ShipmentStatus,
  StageId, StageImage,
  Suggestion, SuggestionRole, SuggestionStatus,
} from '../../types/project'
import { STAGE_DEFINITIONS } from '../../types/project'

// ── Utilities ─────────────────────────────────────────────────────────────────

function nanoid() {
  return Math.random().toString(36).slice(2, 11)
}

function fmt(n: number) {
  if (n >= 1_00_00_000) return '₹' + (n / 1_00_00_000).toFixed(2) + ' Cr'
  if (n >= 1_00_000) return '₹' + (n / 1_00_000).toFixed(1) + ' L'
  return '₹' + n.toLocaleString('en-IN')
}

function fmtTon(kg: number) {
  if (kg <= 0) return '—'
  return (kg / 1000).toFixed(1) + ' T'
}

function fmtDate(iso: string) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function daysAgo(iso: string): number {
  if (!iso) return 0
  return Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24))
}

function daysInCurrentStage(project: Project): number {
  const progress = project.stageProgress[project.currentStage]
  const since = progress?.startedAt ?? project.createdAt
  return daysAgo(since)
}

function isStalled(project: Project): boolean {
  if (project.status !== 'active') return false
  const stageDef = STAGE_DEFINITIONS.find((s) => s.id === project.currentStage)!
  const progress = project.stageProgress[project.currentStage]
  const doneSteps = progress?.completedSteps?.length ?? 0
  if (doneSteps >= stageDef.steps.length) return false
  return daysInCurrentStage(project) > 30
}

function isUrgent(project: Project): boolean {
  if (!project.expectedDelivery) return false
  const daysLeft = Math.ceil((new Date(project.expectedDelivery).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  return daysLeft <= 14 && project.status === 'active'
}

function totalImages(project: Project): number {
  return STAGE_DEFINITIONS.reduce((sum, s) => {
    return sum + (project.stageProgress[s.id as StageId]?.images?.length ?? 0)
  }, 0)
}

function exportCSV(projects: Project[]) {
  const headers = [
    'Project No', 'Client', 'Phone', 'Email', 'Location', 'State',
    'Building Type', 'Status', 'Stage', 'Steel (T)', 'Value (₹)',
    'Built-up Area (m²)', 'RFQ Date', 'Expected Delivery', 'Priority', 'Notes',
  ]
  const rows = projects.map((p) => [
    p.projectNo, p.clientName, p.clientPhone ?? '', p.clientEmail ?? '',
    p.location, p.state, p.buildingType?.replace('STANDARD_', ''),
    p.status, `Stage ${p.currentStage} — ${STAGE_DEFINITIONS.find((s) => s.id === p.currentStage)?.name ?? ''}`,
    p.steelTonnageKg > 0 ? (p.steelTonnageKg / 1000).toFixed(1) : '',
    p.grandTotal > 0 ? p.grandTotal : '',
    p.builtUpArea > 0 ? p.builtUpArea.toFixed(1) : '',
    p.rfqDate, p.expectedDelivery ?? '',
    p.priorityFlag ? 'Yes' : '', p.notes ?? '',
  ])
  const csv = [headers, ...rows]
    .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `ISB_Projects_${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

const STATUS_CONFIG: Record<ProjectStatus, { label: string; cls: string }> = {
  active:    { label: 'Active',    cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  completed: { label: 'Completed', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  'on-hold': { label: 'On Hold',   cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  cancelled: { label: 'Cancelled', cls: 'bg-red-500/15 text-red-400 border-red-500/30' },
}

const STAGE_COLOR: Record<number, string> = {
  1: 'bg-blue-500',
  2: 'bg-violet-500',
  3: 'bg-amber-500',
  4: 'bg-emerald-500',
}

const STAGE_BORDER: Record<number, string> = {
  1: 'border-blue-500/40',
  2: 'border-violet-500/40',
  3: 'border-amber-500/40',
  4: 'border-emerald-500/40',
}

// ── Email notification helper ─────────────────────────────────────────────────

function notify(
  project: { projectNo: string; clientName: string },
  changeType: string,
  details: Record<string, string>,
) {
  // Fire-and-forget — never blocks the UI
  fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectNo: project.projectNo, clientName: project.clientName, changeType, details }),
  }).catch(() => { /* best-effort */ })
}

// ── API helpers ───────────────────────────────────────────────────────────────

async function apiGet(): Promise<Project[]> {
  const res = await fetch('/api/projects')
  return res.json()
}

async function apiPost(p: Project): Promise<Project> {
  const res = await fetch('/api/projects', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p),
  })
  return res.json()
}

async function apiPatch(id: string, patch: Partial<Project>): Promise<Project> {
  const res = await fetch(`/api/projects/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  })
  return res.json()
}

async function apiDelete(id: string): Promise<void> {
  await fetch(`/api/projects/${id}`, { method: 'DELETE' })
}

async function apiUploadImage(projectId: string, stageId: StageId, file: File): Promise<StageImage> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch(`/api/projects/${projectId}/stages/${stageId}/images`, {
    method: 'POST', body: fd,
  })
  return res.json()
}

async function apiDeleteImage(projectId: string, stageId: StageId, imageId: string): Promise<void> {
  await fetch(`/api/projects/${projectId}/stages/${stageId}/images/${imageId}`, { method: 'DELETE' })
}

// ── Lightbox ──────────────────────────────────────────────────────────────────

function Lightbox({ src, caption, onClose }: { src: string; caption?: string; onClose: () => void }) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      <button
        className="absolute top-4 right-4 text-white/70 hover:text-white text-3xl leading-none"
        onClick={onClose}
        type="button"
      >
        ×
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt={caption ?? 'Stage photo'}
        className="max-h-[85vh] max-w-full rounded-lg object-contain"
        onClick={(e) => e.stopPropagation()}
        src={src}
      />
      {caption && (
        <p className="mt-3 text-sm text-white/70 text-center max-w-lg">{caption}</p>
      )}
    </div>
  )
}

// ── Stage pipeline mini-view ──────────────────────────────────────────────────

function StagePipeline({ project }: { project: Project }) {
  return (
    <div className="flex items-center gap-0">
      {STAGE_DEFINITIONS.map((stage, i) => {
        const progress = project.stageProgress[stage.id as StageId]
        const isCurrentOrPast = stage.id <= project.currentStage
        const isCurrent = stage.id === project.currentStage
        const isDone = stage.id < project.currentStage ||
          (isCurrent && (progress?.completedSteps?.length ?? 0) >= stage.steps.length)
        const stepsComplete = progress?.completedSteps?.length ?? 0
        const totalSteps = stage.steps.length

        return (
          <div className="flex items-center" key={stage.id}>
            <div
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded text-[9px] font-medium transition-all ${
                isDone
                  ? `${STAGE_COLOR[stage.id]} text-white`
                  : isCurrent
                    ? `bg-transparent border ${STAGE_BORDER[stage.id]} text-foreground/70`
                    : 'bg-transparent text-muted-foreground/40'
              }`}
            >
              <span>{stage.short}</span>
              {isCurrent && !isDone && (
                <span className="text-[8px] opacity-70">{stepsComplete}/{totalSteps}</span>
              )}
            </div>
            {i < STAGE_DEFINITIONS.length - 1 && (
              <div className={`w-4 h-px ${isCurrentOrPast ? 'bg-border' : 'bg-border/30'}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Project card ──────────────────────────────────────────────────────────────

function ProjectCard({
  project,
  onClick,
  onTogglePriority,
}: {
  project: Project
  onClick: () => void
  onTogglePriority: (e: React.MouseEvent) => void
}) {
  const statusCfg = STATUS_CONFIG[project.status]
  const stageDef = STAGE_DEFINITIONS.find((s) => s.id === project.currentStage)!
  const stalled = isStalled(project)
  const urgent = isUrgent(project)
  const days = daysInCurrentStage(project)
  const imgCount = totalImages(project)

  // Most recent image across all stages for thumbnail
  const latestImage = STAGE_DEFINITIONS
    .slice()
    .reverse()
    .flatMap((s) => project.stageProgress[s.id as StageId]?.images ?? [])
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())[0]

  return (
    <div
      className={`w-full text-left rounded-xl border bg-card hover:bg-card/80 transition-all flex flex-col group relative overflow-hidden cursor-pointer ${
        project.priorityFlag
          ? 'border-amber-500/50 ring-1 ring-amber-500/20'
          : stalled
            ? 'border-red-500/40'
            : urgent
              ? 'border-orange-500/40'
              : 'border-border hover:border-border/80'
      }`}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick() }}
      role="button"
      tabIndex={0}
    >
      {/* Photo thumbnail strip */}
      {latestImage && (
        <div className="w-full h-28 overflow-hidden bg-muted relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt="Latest site photo"
            className="w-full h-full object-cover"
            src={latestImage.url}
          />
          {imgCount > 1 && (
            <span className="absolute bottom-1.5 right-2 text-[9px] font-medium text-white bg-black/50 rounded px-1.5 py-0.5">
              +{imgCount - 1} more
            </span>
          )}
        </div>
      )}

      <div className="p-4 flex flex-col gap-3 flex-1">
        {/* Priority star */}
        <span
          aria-label={project.priorityFlag ? 'Remove priority flag' : 'Mark as priority'}
          className={`absolute top-3 right-3 text-sm leading-none z-10 transition-colors cursor-pointer select-none ${
            project.priorityFlag ? 'text-amber-400' : 'text-muted-foreground/30 hover:text-amber-400/60'
          }`}
          onClick={onTogglePriority}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onTogglePriority(e as unknown as React.MouseEvent) }}
          role="button"
          tabIndex={0}
          title={project.priorityFlag ? 'Remove priority flag' : 'Mark as priority'}
        >
          ★
        </span>

        {/* Alert badges */}
        {(stalled || urgent) && (
          <div className="flex gap-1.5 flex-wrap">
            {stalled && (
              <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
                STALLED {days}d
              </span>
            )}
            {urgent && (
              <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-400 border border-orange-500/30">
                DUE SOON
              </span>
            )}
          </div>
        )}

        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0 pr-5">
            <p className="text-[10px] text-muted-foreground font-mono truncate">{project.projectNo}</p>
            <p className="text-sm font-semibold text-foreground truncate">{project.clientName || 'Unnamed Client'}</p>
            <p className="text-xs text-muted-foreground truncate">{[project.location, project.state].filter(Boolean).join(', ')}</p>
          </div>
          <span className={`shrink-0 text-[10px] font-medium px-2 py-0.5 rounded border ${statusCfg.cls}`}>
            {statusCfg.label}
          </span>
        </div>

        {/* Stage pipeline */}
        <StagePipeline project={project} />

        {/* Metrics */}
        <div className="flex gap-3 text-xs flex-wrap">
          <div>
            <span className="text-muted-foreground">Type </span>
            <span className="font-medium">{project.buildingType?.replace('STANDARD_', '')}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Steel </span>
            <span className="font-medium">{fmtTon(project.steelTonnageKg)}</span>
          </div>
          {project.grandTotal > 0 && (
            <div>
              <span className="text-muted-foreground">Value </span>
              <span className="font-medium">{fmt(project.grandTotal)}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-1 flex-wrap">
          <span className="text-[10px] text-muted-foreground flex items-center gap-2">
            {days > 0 ? `${days}d in Stage ${project.currentStage}` : `RFQ ${fmtDate(project.rfqDate)}`}
            {imgCount > 0 && (
              <span className="text-muted-foreground/60">📷 {imgCount}</span>
            )}
          </span>
          <span className={`text-[10px] font-medium ${STAGE_COLOR[project.currentStage]?.replace('bg-', 'text-').replace('-500', '-400')}`}>
            {stageDef.name}
          </span>
        </div>

        {/* Open Editor link — stops propagation so it doesn't also open the detail drawer */}
        <a
          className="mt-1 flex items-center justify-center gap-1.5 rounded-lg border border-border/60 py-1.5 text-[11px] font-medium text-muted-foreground hover:border-foreground/30 hover:bg-muted/40 hover:text-foreground transition-colors"
          href={`/editor/${project.id}`}
          onClick={(e) => e.stopPropagation()}
        >
          <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Open 3D Editor
        </a>
      </div>
    </div>
  )
}

// ── Project detail drawer ─────────────────────────────────────────────────────

function ProjectDetail({
  project,
  onUpdate,
  onDelete,
  onClose,
}: {
  project: Project
  onUpdate: (p: Project) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Project>(project)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'progress' | 'rfq' | 'details' | 'tracking'>('progress')
  const [uploadingStage, setUploadingStage] = useState<StageId | null>(null)
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null)
  const [rfqUploading, setRfqUploading] = useState(false)
  const [rfqDragOver, setRfqDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const rfqFileRef = useRef<HTMLInputElement>(null)
  const uploadTargetStage = useRef<StageId | null>(null)

  // Sync draft when project prop changes (from parent updates)
  useEffect(() => { setDraft(project) }, [project])

  // ── Stage step toggle ────────────────────────────────────────────────────
  const toggleStep = async (stageId: StageId, stepIdx: number) => {
    const prev = draft.stageProgress[stageId] ?? { completedSteps: [] }
    const completed = prev.completedSteps.includes(stepIdx)
      ? prev.completedSteps.filter((i) => i !== stepIdx)
      : [...prev.completedSteps, stepIdx].sort((a, b) => a - b)

    const stageDef = STAGE_DEFINITIONS.find((s) => s.id === stageId)!
    const newProgress = {
      ...prev,
      completedSteps: completed,
      startedAt: prev.startedAt ?? new Date().toISOString(),
      completedAt: completed.length >= stageDef.steps.length ? new Date().toISOString() : undefined,
    }

    let currentStage = draft.currentStage
    if (stageId === currentStage && newProgress.completedSteps.length >= stageDef.steps.length) {
      const nextStage = (currentStage + 1) as StageId
      if (nextStage <= 4) currentStage = nextStage
    }

    const updated: Project = {
      ...draft,
      currentStage,
      stageProgress: { ...draft.stageProgress, [stageId]: newProgress },
    }
    setDraft(updated)
    const saved = await apiPatch(project.id, { currentStage, stageProgress: updated.stageProgress })
    onUpdate({ ...updated, ...saved })

    const stepName = stageDef.steps[stepIdx] ?? `Step ${stepIdx + 1}`
    const isNowDone = completed.includes(stepIdx)
    notify(draft, isNowDone ? 'Step Completed' : 'Step Unchecked', {
      Stage: `${stageId} — ${stageDef.name}`,
      Step: stepName,
      Status: isNowDone ? '✅ Completed' : '↩ Unchecked',
      Progress: `${completed.length}/${stageDef.steps.length} steps done`,
      ...(currentStage !== draft.currentStage ? { 'Stage Advanced': `→ Stage ${currentStage}` } : {}),
    })
  }

  // ── Stage notes ──────────────────────────────────────────────────────────
  const saveStageNotes = async (stageId: StageId, notes: string) => {
    const prev = draft.stageProgress[stageId] ?? { completedSteps: [] }
    const updated: Project = {
      ...draft,
      stageProgress: { ...draft.stageProgress, [stageId]: { ...prev, notes } },
    }
    setDraft(updated)
    await apiPatch(project.id, { stageProgress: updated.stageProgress })
    onUpdate(updated)
  }

  // ── Image upload ─────────────────────────────────────────────────────────
  const handleImageFiles = async (files: FileList | null) => {
    const stageId = uploadTargetStage.current
    if (!files || files.length === 0 || !stageId) return

    setUploadingStage(stageId)
    const newImages: StageImage[] = []

    for (const file of Array.from(files)) {
      try {
        const img = await apiUploadImage(project.id, stageId, file)
        newImages.push(img)
      } catch {
        alert(`Failed to upload ${file.name}`)
      }
    }

    if (newImages.length > 0) {
      const prev = draft.stageProgress[stageId] ?? { completedSteps: [] }
      const updated: Project = {
        ...draft,
        stageProgress: {
          ...draft.stageProgress,
          [stageId]: { ...prev, images: [...(prev.images ?? []), ...newImages] },
        },
      }
      setDraft(updated)
      await apiPatch(project.id, { stageProgress: updated.stageProgress })
      onUpdate(updated)
    }
    setUploadingStage(null)
    // Reset input so same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const triggerUpload = (stageId: StageId) => {
    uploadTargetStage.current = stageId
    fileInputRef.current?.click()
  }

  // ── Image delete ─────────────────────────────────────────────────────────
  const deleteImage = async (stageId: StageId, imageId: string) => {
    await apiDeleteImage(project.id, stageId, imageId)
    const prev = draft.stageProgress[stageId] ?? { completedSteps: [] }
    const updated: Project = {
      ...draft,
      stageProgress: {
        ...draft.stageProgress,
        [stageId]: { ...prev, images: (prev.images ?? []).filter((img) => img.id !== imageId) },
      },
    }
    setDraft(updated)
    await apiPatch(project.id, { stageProgress: updated.stageProgress })
    onUpdate(updated)
  }

  // ── Caption edit (inline) ────────────────────────────────────────────────
  const updateCaption = async (stageId: StageId, imageId: string, caption: string) => {
    const prev = draft.stageProgress[stageId] ?? { completedSteps: [] }
    const updated: Project = {
      ...draft,
      stageProgress: {
        ...draft.stageProgress,
        [stageId]: {
          ...prev,
          images: (prev.images ?? []).map((img) =>
            img.id === imageId ? { ...img, caption } : img
          ),
        },
      },
    }
    setDraft(updated)
    await apiPatch(project.id, { stageProgress: updated.stageProgress })
    onUpdate(updated)
  }

  // ── Edit save ────────────────────────────────────────────────────────────
  const saveEdits = async () => {
    setSaving(true)
    const saved = await apiPatch(project.id, {
      clientName: draft.clientName,
      projectNo: draft.projectNo,
      location: draft.location,
      state: draft.state,
      status: draft.status,
      notes: draft.notes,
      currentStage: draft.currentStage,
      grandTotal: draft.grandTotal,
      steelTonnageKg: draft.steelTonnageKg,
      builtUpArea: draft.builtUpArea,
      clientPhone: draft.clientPhone,
      clientEmail: draft.clientEmail,
      expectedDelivery: draft.expectedDelivery,
      priorityFlag: draft.priorityFlag,
    })
    setSaving(false)
    setEditing(false)
    onUpdate({ ...draft, ...saved })

    const changes: Record<string, string> = {}
    if (draft.status !== project.status) changes['Status'] = `${project.status} → ${draft.status}`
    if (draft.currentStage !== project.currentStage) changes['Stage'] = `${project.currentStage} → ${draft.currentStage}`
    if (draft.clientName !== project.clientName) changes['Client'] = draft.clientName
    if (draft.expectedDelivery !== project.expectedDelivery) changes['Expected Delivery'] = draft.expectedDelivery ?? 'cleared'
    if (draft.priorityFlag !== project.priorityFlag) changes['Priority Flag'] = draft.priorityFlag ? 'Set' : 'Cleared'
    if (draft.grandTotal !== project.grandTotal) changes['Grand Total'] = `₹${draft.grandTotal.toLocaleString('en-IN')}`
    if (Object.keys(changes).length > 0) {
      notify(draft, 'Project Details Updated', changes)
    }
  }

  // ── RFQ file upload ──────────────────────────────────────────────────────
  const uploadRfq = async (file: File) => {
    if (!file.name.match(/\.(xlsx|xls)$/i)) {
      alert('Please upload an Excel file (.xlsx or .xls)')
      return
    }
    setRfqUploading(true)
    try {
      const data = await parseIsbRfqFile(file)
      const patch: Partial<Project> = {
        rfqFileName: data.rfqFileName,
        rfqSnapshot: data.rfqSnapshot,
        rfqDate: data.rfqDate ?? draft.rfqDate,
      }
      // Only overwrite blank fields — don't clobber existing data
      if (data.projectNo && !draft.projectNo) patch.projectNo = data.projectNo
      if (data.clientName && !draft.clientName) patch.clientName = data.clientName
      if (data.location && !draft.location) patch.location = data.location
      if (data.state && !draft.state) patch.state = data.state
      if (data.buildingType) patch.buildingType = data.buildingType
      if (data.buildingUsage) patch.buildingUsage = data.buildingUsage
      if (data.buildingLength) patch.buildingLength = data.buildingLength
      if (data.buildingWidth) patch.buildingWidth = data.buildingWidth
      if (data.clearHeight) patch.clearHeight = data.clearHeight
      if (data.noOfFloors) patch.noOfFloors = data.noOfFloors
      if (data.builtUpArea) patch.builtUpArea = data.builtUpArea
      if (data.steelTonnageKg) patch.steelTonnageKg = data.steelTonnageKg
      if (data.grandTotal) patch.grandTotal = data.grandTotal

      const saved = await apiPatch(project.id, patch)
      const updated = { ...draft, ...patch, ...saved }
      setDraft(updated)
      onUpdate(updated)
      notify(draft, 'RFQ Uploaded', {
        File: data.rfqFileName ?? file.name,
        ...(data.steelTonnageKg ? { 'Steel Tonnage': `${(data.steelTonnageKg / 1000).toFixed(1)} T` } : {}),
        ...(data.grandTotal ? { 'Grand Total': `₹${data.grandTotal.toLocaleString('en-IN')}` } : {}),
      })
    } catch (err) {
      alert(`Could not parse RFQ file: ${err instanceof Error ? err.message : 'Unknown error'}`)
    }
    setRfqUploading(false)
    if (rfqFileRef.current) rfqFileRef.current.value = ''
  }

  const handleDelete = async () => {
    if (!confirm(`Delete project "${project.projectNo}"? This cannot be undone.`)) return
    notify(project, 'Project Deleted', { Note: 'Project has been permanently removed from the system.' })
    await apiDelete(project.id)
    onDelete()
  }

  const overallProgress = (() => {
    const total = STAGE_DEFINITIONS.reduce((s, d) => s + d.steps.length, 0)
    const done = STAGE_DEFINITIONS.reduce((s, d) => {
      return s + (draft.stageProgress[d.id as StageId]?.completedSteps?.length ?? 0)
    }, 0)
    return Math.round((done / total) * 100)
  })()

  const days = daysInCurrentStage(project)
  const stalled = isStalled(project)
  const urgent = isUrgent(project)
  const daysUntilDelivery = project.expectedDelivery
    ? Math.ceil((new Date(project.expectedDelivery).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null

  return (
    <>
      {/* Lightbox */}
      {lightbox && (
        <Lightbox
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
          src={lightbox.src}
        />
      )}

      {/* Hidden file input for image uploads */}
      <input
        accept="image/*"
        className="hidden"
        multiple
        onChange={(e) => handleImageFiles(e.target.files)}
        ref={fileInputRef}
        type="file"
      />

      <div className="fixed inset-0 z-50 flex">
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

        <div className="relative ml-auto w-full max-w-xl h-full bg-background border-l border-border flex flex-col overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between p-5 border-b border-border">
            <div className="flex-1 min-w-0">
              {editing ? (
                <input
                  className="text-sm font-mono bg-muted rounded px-2 py-1 w-full mb-1"
                  onChange={(e) => setDraft((d) => ({ ...d, projectNo: e.target.value }))}
                  value={draft.projectNo}
                />
              ) : (
                <p className="text-xs font-mono text-muted-foreground">{project.projectNo}</p>
              )}
              {editing ? (
                <input
                  className="text-xl font-bold bg-muted rounded px-2 py-1 w-full"
                  onChange={(e) => setDraft((d) => ({ ...d, clientName: e.target.value }))}
                  value={draft.clientName}
                />
              ) : (
                <h2 className="text-xl font-bold">{project.clientName || 'Unnamed Client'}</h2>
              )}
              <p className="text-sm text-muted-foreground mt-0.5">
                {[project.location, project.state].filter(Boolean).join(', ')}
              </p>
              <div className="flex gap-2 mt-1.5 flex-wrap">
                {stalled && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
                    STALLED — {days} days in Stage {project.currentStage}
                  </span>
                )}
                {urgent && daysUntilDelivery !== null && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-orange-500/15 text-orange-400 border border-orange-500/30">
                    {daysUntilDelivery <= 0 ? 'OVERDUE' : `DUE IN ${daysUntilDelivery} DAYS`}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 ml-3">
              <a
                className="text-xs px-3 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
                href={`/editor/${project.id}`}
              >
                Open 3D Editor →
              </a>
              {editing ? (
                <>
                  <button
                    className="text-xs px-3 py-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                    disabled={saving}
                    onClick={saveEdits}
                    type="button"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    className="text-xs px-3 py-1.5 rounded border border-border hover:bg-muted"
                    onClick={() => { setDraft(project); setEditing(false) }}
                    type="button"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  className="text-xs px-3 py-1.5 rounded border border-border hover:bg-muted"
                  onClick={() => setEditing(true)}
                  type="button"
                >
                  Edit
                </button>
              )}
              <button
                className="text-muted-foreground hover:text-foreground text-xl leading-none px-1"
                onClick={onClose}
                type="button"
              >
                ×
              </button>
            </div>
          </div>

          {/* Overall progress bar */}
          <div className="px-5 py-3 border-b border-border">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-muted-foreground">Overall Progress</span>
              <span className="font-medium">{overallProgress}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 via-violet-500 to-emerald-500 transition-all"
                style={{ width: `${overallProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-2">
              <StagePipeline project={draft} />
              {editing ? (
                <select
                  className="text-xs bg-muted rounded px-2 py-1 border border-border"
                  onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value as ProjectStatus }))}
                  value={draft.status}
                >
                  {Object.entries(STATUS_CONFIG).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              ) : (
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${STATUS_CONFIG[draft.status].cls}`}>
                  {STATUS_CONFIG[draft.status].label}
                </span>
              )}
            </div>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-border overflow-x-auto">
            {(['progress', 'tracking', 'rfq', 'details'] as const).map((t) => (
              <button
                className={`px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === t
                    ? 'text-foreground border-b-2 border-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                key={t}
                onClick={() => setTab(t)}
                type="button"
              >
                {t === 'progress' ? 'Stage Progress' : t === 'rfq' ? 'RFQ Data' : t === 'details' ? 'Project Details' : 'Tracking'}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="flex-1 overflow-y-auto p-5">
            {tab === 'progress' && (
              <div className="space-y-5">
                {STAGE_DEFINITIONS.map((stage) => {
                  const stageId = stage.id as StageId
                  const progress = draft.stageProgress[stageId] ?? { completedSteps: [] }
                  const doneCount = progress.completedSteps.length
                  const isCurrent = draft.currentStage === stageId
                  const isPast = draft.currentStage > stageId
                  const isFuture = draft.currentStage < stageId
                  const stageDays = progress.startedAt ? daysAgo(progress.startedAt) : null
                  const stageImages = progress.images ?? []
                  const isUploading = uploadingStage === stageId

                  return (
                    <div
                      className={`rounded-lg border p-4 transition-all ${
                        isCurrent
                          ? `${STAGE_BORDER[stage.id]} bg-muted/30`
                          : isPast
                            ? 'border-border/50 opacity-80'
                            : 'border-border/30 opacity-40'
                      }`}
                      key={stage.id}
                    >
                      {/* Stage header */}
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white ${STAGE_COLOR[stage.id]}`}>
                            {stage.id}
                          </span>
                          <div>
                            <p className="text-sm font-semibold">{stage.name}</p>
                            {progress.startedAt && (
                              <p className="text-[10px] text-muted-foreground">
                                Started {fmtDate(progress.startedAt)}
                                {progress.completedAt
                                  ? ` · Done ${fmtDate(progress.completedAt)}`
                                  : stageDays !== null
                                    ? ` · ${stageDays}d elapsed`
                                    : ''}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {stageImages.length > 0 && (
                            <span className="text-[10px] text-muted-foreground">📷 {stageImages.length}</span>
                          )}
                          <span className="text-xs text-muted-foreground">{doneCount}/{stage.steps.length}</span>
                        </div>
                      </div>

                      {/* Step checklist */}
                      <div className="space-y-1.5 mb-4">
                        {stage.steps.map((step, idx) => {
                          const done = progress.completedSteps.includes(idx)
                          return (
                            <label
                              className={`flex items-center gap-2.5 cursor-pointer ${isFuture ? 'pointer-events-none' : ''}`}
                              key={idx}
                            >
                              <input
                                checked={done}
                                className="w-3.5 h-3.5 rounded accent-emerald-500"
                                onChange={() => toggleStep(stageId, idx)}
                                type="checkbox"
                              />
                              <span className={`text-xs ${done ? 'line-through text-muted-foreground' : 'text-foreground/80'}`}>
                                {step}
                              </span>
                            </label>
                          )
                        })}
                      </div>

                      {/* Stage notes */}
                      <div className="pt-3 border-t border-border/50">
                        <p className="text-[10px] text-muted-foreground mb-1.5 font-medium uppercase tracking-wide">
                          Stage Notes
                        </p>
                        <textarea
                          className={`w-full rounded border border-border/60 bg-muted/20 p-2.5 text-xs resize-none focus:outline-none focus:ring-1 focus:ring-ring transition-colors ${isFuture ? 'opacity-50 pointer-events-none' : ''}`}
                          defaultValue={progress.notes ?? ''}
                          key={`notes-${stageId}-${project.id}`}
                          onBlur={(e) => saveStageNotes(stageId, e.target.value)}
                          placeholder={isFuture ? 'Locked until this stage begins' : 'Add engineer notes, observations, issues…'}
                          rows={3}
                        />
                      </div>

                      {/* Photo gallery */}
                      <div className="pt-3 mt-1">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wide">
                            Photos{stageImages.length > 0 ? ` (${stageImages.length})` : ''}
                          </p>
                          {!isFuture && (
                            <button
                              className={`text-[10px] px-2 py-1 rounded border border-border hover:bg-muted transition-colors ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}
                              onClick={() => triggerUpload(stageId)}
                              type="button"
                            >
                              {isUploading ? 'Uploading…' : '+ Add Photos'}
                            </button>
                          )}
                        </div>

                        {stageImages.length > 0 ? (
                          <div className="grid grid-cols-3 gap-2">
                            {stageImages.map((img) => (
                              <div className="relative group/img" key={img.id}>
                                <button
                                  className="w-full aspect-square rounded overflow-hidden bg-muted block"
                                  onClick={() => setLightbox({ src: img.url, caption: img.caption })}
                                  type="button"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    alt={img.caption ?? 'Stage photo'}
                                    className="w-full h-full object-cover hover:scale-105 transition-transform"
                                    src={img.url}
                                  />
                                </button>

                                {/* Overlay: delete + caption edit */}
                                <div className="absolute inset-0 rounded bg-black/60 opacity-0 group-hover/img:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 p-1">
                                  <button
                                    className="text-[9px] text-red-400 hover:text-red-300 border border-red-500/40 rounded px-2 py-0.5"
                                    onClick={() => deleteImage(stageId, img.id)}
                                    type="button"
                                  >
                                    Delete
                                  </button>
                                </div>

                                {/* Caption */}
                                <input
                                  className="mt-1 w-full text-[9px] bg-transparent text-muted-foreground focus:outline-none focus:text-foreground border-b border-transparent focus:border-border truncate"
                                  defaultValue={img.caption ?? ''}
                                  key={`cap-${img.id}`}
                                  onBlur={(e) => updateCaption(stageId, img.id, e.target.value)}
                                  placeholder="Add caption…"
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          !isFuture && (
                            <button
                              className="w-full rounded border border-dashed border-border/50 py-4 text-[10px] text-muted-foreground/60 hover:border-border hover:text-muted-foreground transition-colors"
                              onClick={() => triggerUpload(stageId)}
                              type="button"
                            >
                              No photos yet — click to upload
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {tab === 'rfq' && (
              <div className="space-y-4">
                {/* Hidden file input */}
                <input
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadRfq(f) }}
                  ref={rfqFileRef}
                  type="file"
                />

                {/* Drop zone / upload button */}
                <div
                  className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                    rfqDragOver
                      ? 'border-blue-500/60 bg-blue-500/5'
                      : rfqUploading
                        ? 'border-border/40 opacity-60 pointer-events-none'
                        : 'border-border hover:border-foreground/30 hover:bg-muted/20'
                  }`}
                  onClick={() => rfqFileRef.current?.click()}
                  onDragLeave={(e) => { e.preventDefault(); setRfqDragOver(false) }}
                  onDragOver={(e) => { e.preventDefault(); setRfqDragOver(true) }}
                  onDrop={(e) => {
                    e.preventDefault()
                    setRfqDragOver(false)
                    const f = e.dataTransfer.files[0]
                    if (f) uploadRfq(f)
                  }}
                >
                  {rfqUploading ? (
                    <p className="text-sm text-muted-foreground">Parsing RFQ file…</p>
                  ) : (
                    <>
                      <p className="text-sm font-medium">
                        {draft.rfqFileName ? `📄 ${draft.rfqFileName}` : 'Upload RFQ Excel'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {draft.rfqFileName
                          ? 'Drop a new file or click to replace'
                          : 'Drag & drop or click to browse — .xlsx or .xls'}
                      </p>
                    </>
                  )}
                </div>

                {/* RFQ snapshot sections */}
                {draft.rfqSnapshot?.sections?.length ? (
                  draft.rfqSnapshot.sections.map((section) => (
                    <div key={section.title}>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                        {section.title}
                      </p>
                      <div className="rounded-lg border border-border overflow-hidden">
                        {section.rows.map((row, i) => (
                          <div
                            className={`flex text-xs px-3 py-2 ${i % 2 === 0 ? 'bg-muted/20' : ''}`}
                            key={i}
                          >
                            <span className="flex-1 text-muted-foreground">{row.label}</span>
                            <span className="font-medium">{row.value}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground text-center">
                    No RFQ data yet — upload the Excel file above to populate this tab.
                  </p>
                )}
              </div>
            )}

            {tab === 'details' && (
              <div className="space-y-4">
                {/* Contact info */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Client Contact</p>
                  <div className="grid grid-cols-2 gap-3">
                    {editing ? (
                      <>
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-1">Phone</p>
                          <input
                            className="w-full h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
                            onChange={(e) => setDraft((d) => ({ ...d, clientPhone: e.target.value }))}
                            placeholder="+91 98XXX XXXXX"
                            value={draft.clientPhone ?? ''}
                          />
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-1">Email</p>
                          <input
                            className="w-full h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
                            onChange={(e) => setDraft((d) => ({ ...d, clientEmail: e.target.value }))}
                            placeholder="client@example.com"
                            value={draft.clientEmail ?? ''}
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="rounded-lg border border-border bg-muted/20 p-3">
                          <p className="text-[10px] text-muted-foreground">Phone</p>
                          <p className="text-sm font-medium mt-0.5">
                            {project.clientPhone
                              ? <a className="hover:underline" href={`tel:${project.clientPhone}`}>{project.clientPhone}</a>
                              : '—'}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border bg-muted/20 p-3">
                          <p className="text-[10px] text-muted-foreground">Email</p>
                          <p className="text-sm font-medium mt-0.5 truncate">
                            {project.clientEmail
                              ? <a className="hover:underline" href={`mailto:${project.clientEmail}`}>{project.clientEmail}</a>
                              : '—'}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Key dates */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Dates</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <p className="text-[10px] text-muted-foreground">RFQ Date</p>
                      <p className="text-sm font-medium mt-0.5">{fmtDate(project.rfqDate)}</p>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <p className="text-[10px] text-muted-foreground">Days in Stage {project.currentStage}</p>
                      <p className={`text-sm font-medium mt-0.5 ${stalled ? 'text-red-400' : ''}`}>{days}d</p>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <p className="text-[10px] text-muted-foreground">Added</p>
                      <p className="text-sm font-medium mt-0.5">{fmtDate(project.createdAt)}</p>
                    </div>
                    {editing ? (
                      <div>
                        <p className="text-[10px] text-muted-foreground mb-1">Expected Delivery</p>
                        <input
                          className="w-full h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
                          onChange={(e) => setDraft((d) => ({ ...d, expectedDelivery: e.target.value }))}
                          type="date"
                          value={draft.expectedDelivery ?? ''}
                        />
                      </div>
                    ) : (
                      <div className={`rounded-lg border p-3 ${urgent ? 'border-orange-500/40 bg-orange-500/5' : 'border-border bg-muted/20'}`}>
                        <p className="text-[10px] text-muted-foreground">Expected Delivery</p>
                        <p className={`text-sm font-medium mt-0.5 ${urgent ? 'text-orange-400' : ''}`}>
                          {project.expectedDelivery ? fmtDate(project.expectedDelivery) : '—'}
                          {daysUntilDelivery !== null && (
                            <span className="text-[10px] ml-1 opacity-70">
                              ({daysUntilDelivery <= 0 ? 'overdue' : `${daysUntilDelivery}d left`})
                            </span>
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Building metrics */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Building Metrics</p>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: 'Building Type', value: project.buildingType?.replace('STANDARD_', '') },
                      { label: 'Building Usage', value: project.buildingUsage },
                      { label: 'Length (m)', value: project.buildingLength > 0 ? project.buildingLength.toFixed(2) : '—' },
                      { label: 'Width (m)', value: project.buildingWidth > 0 ? project.buildingWidth.toFixed(2) : '—' },
                      { label: 'Clear Height (m)', value: project.clearHeight > 0 ? project.clearHeight.toFixed(2) : '—' },
                      { label: 'No. of Floors', value: project.noOfFloors > 0 ? project.noOfFloors : '—' },
                      { label: 'Built-up Area (m²)', value: project.builtUpArea > 0 ? project.builtUpArea.toFixed(1) : '—' },
                      { label: 'Steel Tonnage', value: fmtTon(project.steelTonnageKg) },
                      { label: 'Grand Total', value: project.grandTotal > 0 ? fmt(project.grandTotal) : '—' },
                      { label: 'RFQ File', value: project.rfqFileName ?? '—' },
                    ].map((item) => (
                      <div className="rounded-lg border border-border bg-muted/20 p-3" key={item.label}>
                        <p className="text-[10px] text-muted-foreground">{item.label}</p>
                        <p className="text-sm font-medium mt-0.5">{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {editing && (
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      checked={draft.priorityFlag ?? false}
                      className="w-4 h-4 accent-amber-500"
                      onChange={(e) => setDraft((d) => ({ ...d, priorityFlag: e.target.checked }))}
                      type="checkbox"
                    />
                    <span className="text-sm">Mark as Priority Project</span>
                  </label>
                )}

                {/* Overall project notes */}
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Project Notes</p>
                  <textarea
                    className="w-full rounded-lg border border-border bg-muted/20 p-3 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                    defaultValue={project.notes}
                    onBlur={async (e) => {
                      const notes = e.target.value
                      await apiPatch(project.id, { notes })
                      onUpdate({ ...project, notes })
                    }}
                    placeholder="Add project-level notes…"
                    rows={4}
                  />
                </div>

                <button
                  className="w-full text-sm text-red-400 border border-red-500/30 rounded-lg py-2 hover:bg-red-500/10 transition-colors"
                  onClick={handleDelete}
                  type="button"
                >
                  Delete Project
                </button>
              </div>
            )}

            {tab === 'tracking' && (
              <TrackingTab
                project={draft}
                onUpdate={async (patch) => {
                  const saved = await apiPatch(project.id, patch)
                  const updated = { ...draft, ...patch, ...saved }
                  setDraft(updated)
                  onUpdate(updated)
                }}
              />
            )}
          </div>
        </div>
      </div>
    </>
  )
}

// ── Tracking tab ─────────────────────────────────────────────────────────────

const SHIPMENT_STATUS_CFG: Record<ShipmentStatus, { label: string; cls: string }> = {
  pending:    { label: 'Pending',    cls: 'bg-muted text-muted-foreground border-border' },
  dispatched: { label: 'Dispatched', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  'in-transit': { label: 'In Transit', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  delivered:  { label: 'Delivered',  cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  delayed:    { label: 'Delayed',    cls: 'bg-red-500/15 text-red-400 border-red-500/30' },
}

const PART_STATUS_CFG: Record<PartStatus, { label: string; cls: string }> = {
  'not-started': { label: 'Not Started', cls: 'bg-muted text-muted-foreground border-border' },
  cutting:       { label: 'Cutting',     cls: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
  fabrication:   { label: 'Fabrication', cls: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30' },
  painting:      { label: 'Painting',    cls: 'bg-violet-500/15 text-violet-400 border-violet-500/30' },
  'qc-hold':     { label: 'QC Hold',     cls: 'bg-red-500/15 text-red-400 border-red-500/30' },
  ready:         { label: 'Ready',       cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  dispatched:    { label: 'Dispatched',  cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
}

const REVISION_STATUS_CFG: Record<DesignRevisionStatus, { label: string; cls: string }> = {
  draft:       { label: 'Draft',      cls: 'bg-muted text-muted-foreground border-border' },
  review:      { label: 'In Review',  cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  approved:    { label: 'Approved',   cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  rejected:    { label: 'Rejected',   cls: 'bg-red-500/15 text-red-400 border-red-500/30' },
  superseded:  { label: 'Superseded', cls: 'bg-muted/60 text-muted-foreground border-border line-through' },
}

const SUGGESTION_ROLE_CFG: Record<SuggestionRole, { label: string; cls: string }> = {
  architect:          { label: 'Architect',         cls: 'bg-blue-500/15 text-blue-400' },
  'erection-engineer':{ label: 'Erection Eng.',     cls: 'bg-orange-500/15 text-orange-400' },
  qa:                 { label: 'QA',                cls: 'bg-violet-500/15 text-violet-400' },
  client:             { label: 'Client',            cls: 'bg-emerald-500/15 text-emerald-400' },
  internal:           { label: 'Internal',          cls: 'bg-muted text-muted-foreground' },
}

const SUGGESTION_STATUS_CFG: Record<SuggestionStatus, { label: string; cls: string }> = {
  open:          { label: 'Open',        cls: 'text-amber-400' },
  acknowledged:  { label: 'Noted',       cls: 'text-blue-400' },
  'in-progress': { label: 'In Progress', cls: 'text-violet-400' },
  resolved:      { label: 'Resolved',    cls: 'text-emerald-400' },
  rejected:      { label: 'Rejected',    cls: 'text-red-400' },
}

function StatusBadge({ label, cls }: { label: string; cls: string }) {
  return (
    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${cls}`}>{label}</span>
  )
}

function TrackingSection({ title, count, children, onAdd, addLabel }: {
  title: string; count: number; children: React.ReactNode; onAdd: () => void; addLabel: string
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {title} <span className="normal-case font-normal">({count})</span>
        </p>
        <button
          className="text-[10px] text-blue-400 hover:text-blue-300 transition-colors"
          onClick={onAdd}
          type="button"
        >
          + {addLabel}
        </button>
      </div>
      {count === 0 ? (
        <p className="text-xs text-muted-foreground/50 py-3 text-center border border-dashed border-border/40 rounded-lg">
          None yet
        </p>
      ) : (
        <div className="space-y-2">{children}</div>
      )}
    </div>
  )
}

function TrackingTab({ project, onUpdate }: {
  project: Project
  onUpdate: (patch: Partial<Project>) => Promise<void>
}) {
  const notifyProject = useCallback((changeType: string, details: Record<string, string>) => {
    notify(project, changeType, details)
  }, [project])
  const [shipments, setShipments] = useState<Shipment[]>(project.shipments ?? [])
  const [parts, setParts] = useState<ManufacturedPart[]>(project.parts ?? [])
  const [revisions, setRevisions] = useState<DesignRevision[]>(project.designRevisions ?? [])
  const [suggestions, setSuggestions] = useState<Suggestion[]>(project.suggestions ?? [])

  // Sync on project prop change
  useEffect(() => {
    setShipments(project.shipments ?? [])
    setParts(project.parts ?? [])
    setRevisions(project.designRevisions ?? [])
    setSuggestions(project.suggestions ?? [])
  }, [project])

  const save = useCallback(async (patch: Partial<Project>) => {
    await onUpdate(patch)
  }, [onUpdate])

  // ── Shipments ──────────────────────────────────────────────────────────────
  const addShipment = async () => {
    const s: Shipment = {
      id: Math.random().toString(36).slice(2),
      label: `Dispatch ${shipments.length + 1}`,
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    const next = [...shipments, s]
    setShipments(next)
    await save({ shipments: next })
    notifyProject('Shipment Added', { Shipment: s.label, Status: 'Pending' })
  }

  const updateShipment = async (id: string, patch: Partial<Shipment>) => {
    const existing = shipments.find((s) => s.id === id)
    const next = shipments.map((s) => s.id === id ? { ...s, ...patch } : s)
    setShipments(next)
    await save({ shipments: next })
    if (patch.status && existing && patch.status !== existing.status) {
      notifyProject('Shipment Status Changed', {
        Shipment: existing.label,
        'Old Status': SHIPMENT_STATUS_CFG[existing.status].label,
        'New Status': SHIPMENT_STATUS_CFG[patch.status].label,
        ...(patch.truckNo ? { 'Truck No.': patch.truckNo } : {}),
      })
    }
  }

  const deleteShipment = async (id: string) => {
    const next = shipments.filter((s) => s.id !== id)
    setShipments(next)
    await save({ shipments: next })
  }

  // ── Parts ──────────────────────────────────────────────────────────────────
  const addPart = async () => {
    const p: ManufacturedPart = {
      id: Math.random().toString(36).slice(2),
      partNo: `PART-${String(parts.length + 1).padStart(2, '0')}`,
      description: 'New part',
      qty: 1,
      status: 'not-started',
      createdAt: new Date().toISOString(),
    }
    const next = [...parts, p]
    setParts(next)
    await save({ parts: next })
  }

  const updatePart = async (id: string, patch: Partial<ManufacturedPart>) => {
    const existing = parts.find((p) => p.id === id)
    const next = parts.map((p) => p.id === id ? { ...p, ...patch } : p)
    setParts(next)
    await save({ parts: next })
    if (patch.status && existing && patch.status !== existing.status) {
      notifyProject('Part Status Changed', {
        Part: `${existing.partNo} — ${existing.description}`,
        'Old Status': PART_STATUS_CFG[existing.status].label,
        'New Status': PART_STATUS_CFG[patch.status].label,
      })
    }
  }

  const deletePart = async (id: string) => {
    const next = parts.filter((p) => p.id !== id)
    setParts(next)
    await save({ parts: next })
  }

  // ── Design revisions ───────────────────────────────────────────────────────
  const addRevision = async () => {
    const revLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    const r: DesignRevision = {
      id: Math.random().toString(36).slice(2),
      revNo: `Rev ${revLetters[revisions.length] ?? revisions.length + 1}`,
      title: 'New revision',
      status: 'draft',
      createdAt: new Date().toISOString(),
    }
    const next = [...revisions, r]
    setRevisions(next)
    await save({ designRevisions: next })
  }

  const updateRevision = async (id: string, patch: Partial<DesignRevision>) => {
    const existing = revisions.find((r) => r.id === id)
    const next = revisions.map((r) => r.id === id ? { ...r, ...patch } : r)
    setRevisions(next)
    await save({ designRevisions: next })
    if (patch.status && existing && patch.status !== existing.status) {
      notifyProject('Design Revision Status Changed', {
        Revision: `${existing.revNo} — ${existing.title}`,
        'Old Status': REVISION_STATUS_CFG[existing.status].label,
        'New Status': REVISION_STATUS_CFG[patch.status].label,
        ...(existing.preparedBy ? { 'Prepared by': existing.preparedBy } : {}),
        ...(patch.approvedBy ? { 'Approved by': patch.approvedBy } : {}),
      })
    }
  }

  const deleteRevision = async (id: string) => {
    const next = revisions.filter((r) => r.id !== id)
    setRevisions(next)
    await save({ designRevisions: next })
  }

  // ── Suggestions ───────────────────────────────────────────────────────────
  const addSuggestion = async () => {
    const s: Suggestion = {
      id: Math.random().toString(36).slice(2),
      role: 'architect',
      author: '',
      text: '',
      status: 'open',
      createdAt: new Date().toISOString(),
    }
    const next = [...suggestions, s]
    setSuggestions(next)
    await save({ suggestions: next })
  }

  const updateSuggestion = async (id: string, patch: Partial<Suggestion>) => {
    const existing = suggestions.find((s) => s.id === id)
    const next = suggestions.map((s) => s.id === id ? { ...s, ...patch } : s)
    setSuggestions(next)
    await save({ suggestions: next })
    if (patch.status && existing && patch.status !== existing.status) {
      notifyProject('Suggestion Status Changed', {
        From: `${SUGGESTION_ROLE_CFG[existing.role].label} — ${existing.author || 'Unknown'}`,
        Comment: existing.text.slice(0, 120) + (existing.text.length > 120 ? '…' : ''),
        'New Status': SUGGESTION_STATUS_CFG[patch.status].label,
      })
    } else if (patch.text !== undefined && existing && !existing.text && patch.text) {
      notifyProject('New Suggestion Added', {
        From: `${SUGGESTION_ROLE_CFG[existing.role].label} — ${existing.author || 'Unknown'}`,
        Comment: patch.text.slice(0, 200),
      })
    }
  }

  const deleteSuggestion = async (id: string) => {
    const next = suggestions.filter((s) => s.id !== id)
    setSuggestions(next)
    await save({ suggestions: next })
  }

  return (
    <div className="space-y-7">

      {/* ── Shipments ── */}
      <TrackingSection title="Shipments / Dispatches" count={shipments.length} onAdd={addShipment} addLabel="Add Shipment">
        {shipments.map((s) => (
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2" key={s.id}>
            <div className="flex items-start justify-between gap-2">
              <input
                className="text-sm font-medium bg-transparent border-b border-transparent hover:border-border focus:border-border focus:outline-none flex-1"
                onBlur={(e) => updateShipment(s.id, { label: e.target.value })}
                defaultValue={s.label}
              />
              <div className="flex items-center gap-2 shrink-0">
                <select
                  className="text-[10px] bg-muted border border-border rounded px-1.5 py-0.5"
                  onChange={(e) => updateShipment(s.id, { status: e.target.value as ShipmentStatus })}
                  value={s.status}
                >
                  {(Object.keys(SHIPMENT_STATUS_CFG) as ShipmentStatus[]).map((k) => (
                    <option key={k} value={k}>{SHIPMENT_STATUS_CFG[k].label}</option>
                  ))}
                </select>
                <button className="text-muted-foreground hover:text-red-400 text-xs" onClick={() => deleteShipment(s.id)} type="button">✕</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Dispatch Date</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={s.dispatchDate ?? ''}
                  onBlur={(e) => updateShipment(s.id, { dispatchDate: e.target.value || undefined })}
                  type="date"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Expected Arrival</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={s.expectedArrival ?? ''}
                  onBlur={(e) => updateShipment(s.id, { expectedArrival: e.target.value || undefined })}
                  type="date"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Truck No.</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={s.truckNo ?? ''}
                  onBlur={(e) => updateShipment(s.id, { truckNo: e.target.value || undefined })}
                  placeholder="MH01-AB-1234"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Weight (kg)</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={s.weightKg ?? ''}
                  onBlur={(e) => updateShipment(s.id, { weightKg: parseFloat(e.target.value) || undefined })}
                  placeholder="e.g. 5000"
                  type="number"
                />
              </label>
            </div>
            <input
              className="w-full text-xs bg-muted/40 border border-border rounded px-2 py-1"
              defaultValue={s.notes ?? ''}
              onBlur={(e) => updateShipment(s.id, { notes: e.target.value || undefined })}
              placeholder="Notes…"
            />
          </div>
        ))}
      </TrackingSection>

      {/* ── Manufactured parts ── */}
      <TrackingSection title="Manufactured Parts" count={parts.length} onAdd={addPart} addLabel="Add Part">
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="text-left px-3 py-2 text-[10px] font-semibold text-muted-foreground">Part No.</th>
                <th className="text-left px-3 py-2 text-[10px] font-semibold text-muted-foreground">Description</th>
                <th className="text-center px-2 py-2 text-[10px] font-semibold text-muted-foreground">Qty</th>
                <th className="text-center px-2 py-2 text-[10px] font-semibold text-muted-foreground">Status</th>
                <th className="px-2 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {parts.map((p) => (
                <tr className="border-b border-border/50 hover:bg-muted/20" key={p.id}>
                  <td className="px-3 py-2">
                    <input
                      className="bg-transparent border-b border-transparent hover:border-border focus:border-border focus:outline-none w-16 font-mono text-xs"
                      defaultValue={p.partNo}
                      onBlur={(e) => updatePart(p.id, { partNo: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      className="bg-transparent border-b border-transparent hover:border-border focus:border-border focus:outline-none w-full"
                      defaultValue={p.description}
                      onBlur={(e) => updatePart(p.id, { description: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <input
                      className="bg-transparent text-center w-10 border-b border-transparent hover:border-border focus:border-border focus:outline-none"
                      defaultValue={p.qty}
                      onBlur={(e) => updatePart(p.id, { qty: parseInt(e.target.value) || 1 })}
                      type="number"
                    />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <select
                      className="text-[10px] bg-muted border border-border rounded px-1.5 py-0.5"
                      onChange={(e) => updatePart(p.id, { status: e.target.value as PartStatus })}
                      value={p.status}
                    >
                      {(Object.keys(PART_STATUS_CFG) as PartStatus[]).map((k) => (
                        <option key={k} value={k}>{PART_STATUS_CFG[k].label}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <button className="text-muted-foreground hover:text-red-400" onClick={() => deletePart(p.id)} type="button">✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* Parts summary */}
        {parts.length > 0 && (
          <div className="flex gap-3 flex-wrap mt-2">
            {(Object.keys(PART_STATUS_CFG) as PartStatus[]).map((k) => {
              const count = parts.filter((p) => p.status === k).length
              if (count === 0) return null
              return (
                <span key={k} className={`text-[10px] px-2 py-0.5 rounded border font-medium ${PART_STATUS_CFG[k].cls}`}>
                  {PART_STATUS_CFG[k].label}: {count}
                </span>
              )
            })}
          </div>
        )}
      </TrackingSection>

      {/* ── Design revisions ── */}
      <TrackingSection title="Design Revisions" count={revisions.length} onAdd={addRevision} addLabel="Add Revision">
        {revisions.map((r) => (
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2" key={r.id}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-xs font-mono font-bold text-muted-foreground shrink-0">{r.revNo}</span>
                <input
                  className="text-sm font-medium bg-transparent border-b border-transparent hover:border-border focus:border-border focus:outline-none flex-1 min-w-0"
                  defaultValue={r.title}
                  onBlur={(e) => updateRevision(r.id, { title: e.target.value })}
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  className="text-[10px] bg-muted border border-border rounded px-1.5 py-0.5"
                  onChange={(e) => updateRevision(r.id, { status: e.target.value as DesignRevisionStatus })}
                  value={r.status}
                >
                  {(Object.keys(REVISION_STATUS_CFG) as DesignRevisionStatus[]).map((k) => (
                    <option key={k} value={k}>{REVISION_STATUS_CFG[k].label}</option>
                  ))}
                </select>
                <button className="text-muted-foreground hover:text-red-400 text-xs" onClick={() => deleteRevision(r.id)} type="button">✕</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Prepared by</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={r.preparedBy ?? ''}
                  onBlur={(e) => updateRevision(r.id, { preparedBy: e.target.value || undefined })}
                  placeholder="Name"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Reviewed by</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={r.reviewedBy ?? ''}
                  onBlur={(e) => updateRevision(r.id, { reviewedBy: e.target.value || undefined })}
                  placeholder="Name"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Approved by</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={r.approvedBy ?? ''}
                  onBlur={(e) => updateRevision(r.id, { approvedBy: e.target.value || undefined })}
                  placeholder="Name"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-muted-foreground">Submitted</span>
                <input
                  className="bg-muted/40 border border-border rounded px-2 py-1 text-xs"
                  defaultValue={r.submittedAt ?? ''}
                  onBlur={(e) => updateRevision(r.id, { submittedAt: e.target.value || undefined })}
                  type="date"
                />
              </label>
            </div>
            <textarea
              className="w-full text-xs bg-muted/40 border border-border rounded px-2 py-1.5 resize-none focus:outline-none"
              defaultValue={r.description ?? ''}
              onBlur={(e) => updateRevision(r.id, { description: e.target.value || undefined })}
              placeholder="Describe changes…"
              rows={2}
            />
          </div>
        ))}
      </TrackingSection>

      {/* ── Suggestions / comments ── */}
      <TrackingSection title="Suggestions & Comments" count={suggestions.length} onAdd={addSuggestion} addLabel="Add">
        {suggestions.map((s) => (
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2" key={s.id}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap flex-1">
                <select
                  className="text-[10px] bg-muted border border-border rounded px-1.5 py-0.5"
                  onChange={(e) => updateSuggestion(s.id, { role: e.target.value as SuggestionRole })}
                  value={s.role}
                >
                  {(Object.keys(SUGGESTION_ROLE_CFG) as SuggestionRole[]).map((k) => (
                    <option key={k} value={k}>{SUGGESTION_ROLE_CFG[k].label}</option>
                  ))}
                </select>
                <input
                  className="text-xs bg-transparent border-b border-transparent hover:border-border focus:border-border focus:outline-none"
                  defaultValue={s.author}
                  onBlur={(e) => updateSuggestion(s.id, { author: e.target.value })}
                  placeholder="Author name"
                />
                <span className={`text-[10px] font-medium ${SUGGESTION_STATUS_CFG[s.status].cls}`}>
                  {SUGGESTION_STATUS_CFG[s.status].label}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  className="text-[10px] bg-muted border border-border rounded px-1.5 py-0.5"
                  onChange={(e) => updateSuggestion(s.id, { status: e.target.value as SuggestionStatus })}
                  value={s.status}
                >
                  {(Object.keys(SUGGESTION_STATUS_CFG) as SuggestionStatus[]).map((k) => (
                    <option key={k} value={k}>{SUGGESTION_STATUS_CFG[k].label}</option>
                  ))}
                </select>
                <button className="text-muted-foreground hover:text-red-400 text-xs" onClick={() => deleteSuggestion(s.id)} type="button">✕</button>
              </div>
            </div>
            <textarea
              className="w-full text-xs bg-muted/40 border border-border rounded px-2 py-1.5 resize-none focus:outline-none"
              defaultValue={s.text}
              onBlur={(e) => updateSuggestion(s.id, { text: e.target.value })}
              placeholder="Write suggestion or comment…"
              rows={2}
            />
            <p className="text-[10px] text-muted-foreground/50">{fmtDate(s.createdAt)}</p>
          </div>
        ))}
      </TrackingSection>

    </div>
  )
}

// ── Add project dialog ────────────────────────────────────────────────────────

function AddProjectDialog({
  onAdd,
  onClose,
}: {
  onAdd: (p: Project) => void
  onClose: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [parsed, setParsed] = useState<Partial<Project> | null>(null)
  const [form, setForm] = useState({
    projectNo: '',
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    location: '',
    state: '',
    buildingType: 'CUSTOM_MSB' as Project['buildingType'],
    status: 'active' as ProjectStatus,
    currentStage: 1 as StageId,
    rfqDate: new Date().toISOString().slice(0, 10),
    expectedDelivery: '',
    priorityFlag: false,
  })

  const [parseError, setParseError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setLoading(true)
    setParseError(null)
    try {
      const data = await parseIsbRfqFile(file)
      setParsed(data)
      setForm((f) => ({
        ...f,
        projectNo: data.projectNo ?? f.projectNo,
        clientName: data.clientName ?? f.clientName,
        location: data.location ?? f.location,
        state: data.state ?? f.state,
        buildingType: data.buildingType ?? f.buildingType,
        rfqDate: data.rfqDate ?? f.rfqDate,
      }))
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not read the Excel file. Try saving it as .xlsx and re-uploading.')
    }
    setLoading(false)
  }

  const handleSubmit = async () => {
    if (!form.clientName && !form.projectNo) {
      setSubmitError('Enter at least a Project No. or Client Name.')
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const now = new Date().toISOString()
      const project: Project = {
        id: nanoid(),
        projectNo: form.projectNo || `ISB-${new Date().getFullYear()}-${nanoid().slice(0, 4).toUpperCase()}`,
        clientName: form.clientName,
        clientPhone: form.clientPhone || undefined,
        clientEmail: form.clientEmail || undefined,
        location: form.location,
        state: form.state,
        buildingType: form.buildingType,
        buildingUsage: parsed?.buildingUsage ?? '',
        buildingLength: parsed?.buildingLength ?? 0,
        buildingWidth: parsed?.buildingWidth ?? 0,
        clearHeight: parsed?.clearHeight ?? 0,
        noOfFloors: parsed?.noOfFloors ?? 1,
        builtUpArea: parsed?.builtUpArea ?? 0,
        steelTonnageKg: parsed?.steelTonnageKg ?? 0,
        grandTotal: parsed?.grandTotal ?? 0,
        rfqDate: form.rfqDate,
        expectedDelivery: form.expectedDelivery || undefined,
        currentStage: form.currentStage,
        status: form.status,
        priorityFlag: form.priorityFlag,
        stageProgress: {},
        notes: '',
        rfqFileName: parsed?.rfqFileName,
        rfqSnapshot: parsed?.rfqSnapshot,
        createdAt: now,
        updatedAt: now,
      }
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        // 409 = duplicate id, just regenerate
        if (res.status === 409) {
          project.id = nanoid()
          const retry = await fetch('/api/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(project),
          })
          if (!retry.ok) throw new Error('Failed to save project after retry')
          const saved = await retry.json()
          onAdd(saved)
          onClose()
          return
        }
        throw new Error(err.error ?? `Server error ${res.status}`)
      }
      const saved = await res.json()
      onAdd(saved)
      onClose()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save project. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-background border border-border rounded-xl w-full max-w-md p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">Add Project</h3>
          <button className="text-muted-foreground hover:text-foreground text-xl leading-none" onClick={onClose} type="button">×</button>
        </div>

        <div>
          <p className="text-xs text-muted-foreground mb-2">Upload an ISB RFQ Excel to auto-fill fields</p>
          <input accept=".xlsx,.xls" className="hidden" onChange={handleFile} ref={fileRef} type="file" />
          <button
            className={`w-full rounded-lg border border-dashed py-3 text-sm transition-colors ${
              parseError
                ? 'border-red-500/50 text-red-400 hover:border-red-400'
                : parsed
                  ? 'border-emerald-500/50 text-emerald-400 hover:border-emerald-400'
                  : 'border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground'
            }`}
            disabled={loading}
            onClick={() => { setParseError(null); fileRef.current?.click() }}
            type="button"
          >
            {loading ? 'Parsing…' : parsed ? `✓ ${parsed.rfqFileName}` : '+ Upload RFQ Excel (.xlsx)'}
          </button>

          {/* Parse error */}
          {parseError && (
            <div className="mt-2 rounded-lg bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-400">
              <p className="font-medium mb-1">Could not read file:</p>
              <p className="opacity-80">{parseError}</p>
              <p className="mt-1 opacity-60">You can still fill in the fields manually below.</p>
            </div>
          )}

          {/* Parse summary — show what was / wasn't found */}
          {parsed && !parseError && (
            <div className="mt-2 rounded-lg bg-muted/30 border border-border p-3 text-[10px] grid grid-cols-2 gap-x-4 gap-y-1">
              {[
                { label: 'Project No.', val: parsed.projectNo },
                { label: 'Client', val: parsed.clientName },
                { label: 'Location', val: parsed.location },
                { label: 'State', val: parsed.state },
                { label: 'Length', val: parsed.buildingLength ? `${parsed.buildingLength} m` : null },
                { label: 'Width', val: parsed.buildingWidth ? `${parsed.buildingWidth} m` : null },
                { label: 'Steel', val: parsed.steelTonnageKg ? fmtTon(parsed.steelTonnageKg) : null },
                { label: 'Value', val: parsed.grandTotal ? fmt(parsed.grandTotal) : null },
              ].map(({ label, val }) => (
                <div className="flex items-center gap-1" key={label}>
                  <span className={val ? 'text-emerald-400' : 'text-muted-foreground/40'}>
                    {val ? '✓' : '○'}
                  </span>
                  <span className="text-muted-foreground">{label}:</span>
                  <span className={val ? 'text-foreground font-medium truncate' : 'text-muted-foreground/40'}>
                    {val ?? 'not found'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-border" />

        {([
          { key: 'projectNo', label: 'Project No.', placeholder: 'ISB-2024-25-XXX' },
          { key: 'clientName', label: 'Client Name', placeholder: 'e.g. Akhrie Yhome' },
          { key: 'clientPhone', label: 'Client Phone', placeholder: '+91 98XXX XXXXX' },
          { key: 'clientEmail', label: 'Client Email', placeholder: 'client@example.com' },
          { key: 'location', label: 'City', placeholder: 'e.g. Kohima' },
          { key: 'state', label: 'State', placeholder: 'e.g. Nagaland' },
        ] as const).map(({ key, label, placeholder }) => (
          <div className="flex flex-col gap-1" key={key}>
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</label>
            <input
              className="h-8 rounded border border-border bg-muted/30 px-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              placeholder={placeholder}
              value={form[key]}
            />
          </div>
        ))}

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Building Type</label>
            <select
              className="h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
              onChange={(e) => setForm((f) => ({ ...f, buildingType: e.target.value as Project['buildingType'] }))}
              value={form.buildingType}
            >
              <option value="CUSTOM_MSB">MSB (Multi-Storey)</option>
              <option value="STANDARD_PEB">PEB (Standard)</option>
              <option value="HYBRID">Hybrid</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Current Stage</label>
            <select
              className="h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
              onChange={(e) => setForm((f) => ({ ...f, currentStage: parseInt(e.target.value) as StageId }))}
              value={form.currentStage}
            >
              {STAGE_DEFINITIONS.map((s) => (
                <option key={s.id} value={s.id}>Stage {s.id} — {s.short}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Status</label>
            <select
              className="h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as ProjectStatus }))}
              value={form.status}
            >
              {Object.entries(STATUS_CONFIG).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">RFQ Date</label>
            <input
              className="h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
              onChange={(e) => setForm((f) => ({ ...f, rfqDate: e.target.value }))}
              type="date"
              value={form.rfqDate}
            />
          </div>
          <div className="flex flex-col gap-1 col-span-2">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Expected Delivery Date</label>
            <input
              className="h-8 rounded border border-border bg-muted/30 px-2 text-sm focus:outline-none"
              onChange={(e) => setForm((f) => ({ ...f, expectedDelivery: e.target.value }))}
              type="date"
              value={form.expectedDelivery}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            checked={form.priorityFlag}
            className="w-4 h-4 accent-amber-500"
            onChange={(e) => setForm((f) => ({ ...f, priorityFlag: e.target.checked }))}
            type="checkbox"
          />
          <span className="text-sm text-muted-foreground">Mark as Priority Project ★</span>
        </label>

        {submitError && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-400">
            {submitError}
          </div>
        )}

        <button
          className="w-full rounded-lg bg-emerald-600 text-white py-2.5 text-sm font-medium hover:bg-emerald-500 transition-colors disabled:opacity-50 disabled:pointer-events-none"
          disabled={submitting}
          onClick={handleSubmit}
          type="button"
        >
          {submitting ? 'Saving…' : 'Add Project'}
        </button>
      </div>
    </div>
  )
}

// ── Mailing List Settings ─────────────────────────────────────────────────────

interface MailingListConfig {
  recipients: { name: string; email: string }[]
  smtp: { host: string; port: number; secure: boolean; user: string; pass: string }
  fromName: string
  fromEmail: string
}

function MailingListSettings({ onClose }: { onClose: () => void }) {
  const [config, setConfig] = useState<MailingListConfig | null>(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')

  useEffect(() => {
    fetch('/api/mailing-list').then((r) => r.json()).then(setConfig)
  }, [])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  if (!config) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
        <div className="bg-card border border-border rounded-xl p-8 text-sm text-muted-foreground">Loading…</div>
      </div>
    )
  }

  async function save() {
    setSaving(true)
    setTestResult(null)
    await fetch('/api/mailing-list', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    })
    setSaving(false)
    setTestResult('Settings saved.')
  }

  async function sendTest() {
    setTesting(true)
    setTestResult(null)
    // save first so latest settings are used
    await fetch('/api/mailing-list', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    })
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectNo: 'TEST-001',
        clientName: 'Test Client',
        changeType: 'Test Email',
        details: { Message: 'This is a test notification from ISB Project Tracker.' },
      }),
    })
    const data = await res.json()
    if (data.skipped) setTestResult(`Skipped: ${data.reason}`)
    else if (data.ok) setTestResult(`Test email sent to ${data.sent} recipient(s).`)
    else setTestResult(`Error: ${data.error ?? 'Unknown error'}`)
    setTesting(false)
  }

  function addRecipient() {
    if (!newEmail) return
    setConfig((c) => c ? { ...c, recipients: [...c.recipients, { name: newName || newEmail, email: newEmail }] } : c)
    setNewName('')
    setNewEmail('')
  }

  function removeRecipient(idx: number) {
    setConfig((c) => c ? { ...c, recipients: c.recipients.filter((_, i) => i !== idx) } : c)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div
        className="bg-card border border-border rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-sm font-semibold">Email Notification Settings</h2>
          <button className="text-muted-foreground hover:text-foreground text-xl leading-none" onClick={onClose} type="button">×</button>
        </div>

        <div className="p-5 space-y-5">
          {/* Recipients */}
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Recipients</p>
            <div className="space-y-1.5 mb-3">
              {config.recipients.length === 0 && (
                <p className="text-xs text-muted-foreground italic">No recipients added yet.</p>
              )}
              {config.recipients.map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-xs bg-muted/30 rounded px-3 py-1.5">
                  <span className="flex-1 font-medium">{r.name}</span>
                  <span className="text-muted-foreground">{r.email}</span>
                  <button
                    className="text-red-400 hover:text-red-300 ml-2"
                    onClick={() => removeRecipient(i)}
                    type="button"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="h-7 flex-1 rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name"
                value={newName}
              />
              <input
                className="h-7 flex-1 rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                onChange={(e) => setNewEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addRecipient() }}
                placeholder="email@example.com"
                type="email"
                value={newEmail}
              />
              <button
                className="h-7 px-3 text-xs bg-blue-600 text-white rounded hover:bg-blue-500"
                onClick={addRecipient}
                type="button"
              >
                Add
              </button>
            </div>
          </div>

          {/* From */}
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">From</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Display Name</label>
                <input
                  className="mt-1 h-7 w-full rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  onChange={(e) => setConfig((c) => c ? { ...c, fromName: e.target.value } : c)}
                  value={config.fromName}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">From Email</label>
                <input
                  className="mt-1 h-7 w-full rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  onChange={(e) => setConfig((c) => c ? { ...c, fromEmail: e.target.value } : c)}
                  type="email"
                  value={config.fromEmail}
                />
              </div>
            </div>
          </div>

          {/* SMTP */}
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">SMTP Server</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="text-xs text-muted-foreground">Host</label>
                <input
                  className="mt-1 h-7 w-full rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  onChange={(e) => setConfig((c) => c ? { ...c, smtp: { ...c.smtp, host: e.target.value } } : c)}
                  placeholder="smtp.gmail.com"
                  value={config.smtp.host}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Port</label>
                <input
                  className="mt-1 h-7 w-full rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  onChange={(e) => setConfig((c) => c ? { ...c, smtp: { ...c.smtp, port: parseInt(e.target.value) || 587 } } : c)}
                  type="number"
                  value={config.smtp.port}
                />
              </div>
              <div className="flex items-end pb-0.5">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    checked={config.smtp.secure}
                    className="rounded"
                    onChange={(e) => setConfig((c) => c ? { ...c, smtp: { ...c.smtp, secure: e.target.checked } } : c)}
                    type="checkbox"
                  />
                  Use SSL (port 465)
                </label>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Username</label>
                <input
                  className="mt-1 h-7 w-full rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  onChange={(e) => setConfig((c) => c ? { ...c, smtp: { ...c.smtp, user: e.target.value } } : c)}
                  placeholder="user@gmail.com"
                  value={config.smtp.user}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Password / App Password</label>
                <input
                  className="mt-1 h-7 w-full rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  onChange={(e) => setConfig((c) => c ? { ...c, smtp: { ...c.smtp, pass: e.target.value } } : c)}
                  placeholder="••••••••"
                  type="password"
                  value={config.smtp.pass}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">For Gmail, use an App Password (not your account password). Enable 2FA then generate one at myaccount.google.com/apppasswords.</p>
          </div>

          {testResult && (
            <p className={`text-xs px-3 py-2 rounded ${testResult.startsWith('Error') ? 'bg-red-500/15 text-red-400' : 'bg-emerald-500/15 text-emerald-400'}`}>
              {testResult}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              className="flex-1 h-8 text-xs bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50"
              disabled={saving}
              onClick={save}
              type="button"
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
            <button
              className="h-8 px-4 text-xs border border-border rounded hover:bg-muted/40 disabled:opacity-50"
              disabled={testing}
              onClick={sendTest}
              type="button"
            >
              {testing ? 'Sending…' : 'Send Test Email'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main dashboard page ───────────────────────────────────────────────────────

type SortKey = 'newest' | 'value-desc' | 'stage' | 'stalled' | 'priority'

export default function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Project | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [showMailingList, setShowMailingList] = useState(false)
  const [filterStatus, setFilterStatus] = useState<ProjectStatus | 'all'>('all')
  const [filterStage, setFilterStage] = useState<StageId | 0>(0)
  const [filterFlag, setFilterFlag] = useState<'all' | 'stalled' | 'priority' | 'urgent'>('all')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('newest')

  useEffect(() => {
    apiGet().then((data) => { setProjects(data); setLoading(false) })
  }, [])

  const filtered = projects
    .filter((p) => {
      if (filterStatus !== 'all' && p.status !== filterStatus) return false
      if (filterStage !== 0 && p.currentStage !== filterStage) return false
      if (filterFlag === 'stalled' && !isStalled(p)) return false
      if (filterFlag === 'priority' && !p.priorityFlag) return false
      if (filterFlag === 'urgent' && !isUrgent(p)) return false
      if (search) {
        const q = search.toLowerCase()
        return (
          p.projectNo.toLowerCase().includes(q) ||
          p.clientName.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q) ||
          p.state.toLowerCase().includes(q)
        )
      }
      return true
    })
    .sort((a, b) => {
      if (sortBy === 'value-desc') return (b.grandTotal ?? 0) - (a.grandTotal ?? 0)
      if (sortBy === 'stage') return a.currentStage - b.currentStage
      if (sortBy === 'stalled') return (isStalled(b) ? 1 : 0) - (isStalled(a) ? 1 : 0)
      if (sortBy === 'priority') return (b.priorityFlag ? 1 : 0) - (a.priorityFlag ? 1 : 0)
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })

  const stats = {
    total: projects.length,
    active: projects.filter((p) => p.status === 'active').length,
    completed: projects.filter((p) => p.status === 'completed').length,
    onHold: projects.filter((p) => p.status === 'on-hold').length,
    stalled: projects.filter(isStalled).length,
    priority: projects.filter((p) => p.priorityFlag).length,
    totalValue: projects.reduce((s, p) => s + (p.grandTotal ?? 0), 0),
    totalTonnage: projects.reduce((s, p) => s + (p.steelTonnageKg ?? 0), 0),
    byStage: STAGE_DEFINITIONS.map((s) => ({
      ...s,
      count: projects.filter((p) => p.currentStage === s.id && p.status === 'active').length,
    })),
  }

  const handleAdd = (p: Project) => setProjects((prev) => [p, ...prev])
  const handleUpdate = useCallback((p: Project) => {
    setProjects((prev) => prev.map((x) => (x.id === p.id ? p : x)))
    setSelected(p)
  }, [])
  const handleDelete = useCallback(() => {
    if (selected) setProjects((prev) => prev.filter((x) => x.id !== selected.id))
    setSelected(null)
  }, [selected])

  const togglePriority = useCallback(async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation()
    const updated = { ...project, priorityFlag: !project.priorityFlag }
    setProjects((prev) => prev.map((x) => (x.id === project.id ? updated : x)))
    if (selected?.id === project.id) setSelected(updated)
    await apiPatch(project.id, { priorityFlag: updated.priorityFlag })
  }, [selected])

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Top nav */}
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center text-white font-bold text-sm">
            ISB
          </div>
          <div>
            <h1 className="text-base font-semibold leading-none">ISB Infrastructure</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Project Management Dashboard</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5 rounded border border-border"
            onClick={() => exportCSV(projects)}
            type="button"
          >
            ↓ Export CSV
          </button>
          <button
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5 rounded border border-border"
            onClick={() => setShowMailingList(true)}
            title="Configure email notifications"
            type="button"
          >
            ✉ Notifications
          </button>
          <a
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5 rounded border border-border"
            href="/"
          >
            ← Editor
          </a>
          <button
            className="text-xs text-muted-foreground hover:text-red-400 px-3 py-1.5 rounded border border-border transition-colors"
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' })
              window.location.href = '/login'
            }}
            type="button"
          >
            Sign out
          </button>
          <button
            className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded hover:bg-emerald-500 transition-colors"
            onClick={() => setShowAdd(true)}
            type="button"
          >
            + Add Project
          </button>
        </div>
      </header>

      {/* Stats bar */}
      <div className="border-b border-border px-6 py-4">
        <div className="flex gap-6 flex-wrap items-start">
          <div>
            <p className="text-2xl font-bold">{stats.total}</p>
            <p className="text-xs text-muted-foreground">Total Projects</p>
          </div>
          <div className="w-px bg-border self-stretch" />
          {stats.byStage.map((s) => (
            <div key={s.id}>
              <p className="text-2xl font-bold">{s.count}</p>
              <p className="text-xs text-muted-foreground">Stage {s.id} · {s.short}</p>
            </div>
          ))}
          <div className="w-px bg-border self-stretch" />
          <div>
            <p className="text-2xl font-bold">{stats.completed}</p>
            <p className="text-xs text-muted-foreground">Completed</p>
          </div>
          <div>
            <p className="text-2xl font-bold">{stats.onHold}</p>
            <p className="text-xs text-muted-foreground">On Hold</p>
          </div>
          <div>
            <p className={`text-2xl font-bold ${stats.stalled > 0 ? 'text-red-400' : ''}`}>{stats.stalled}</p>
            <p className="text-xs text-muted-foreground">Stalled (&gt;30d)</p>
          </div>
          {stats.priority > 0 && (
            <div>
              <p className="text-2xl font-bold text-amber-400">{stats.priority}</p>
              <p className="text-xs text-muted-foreground">Priority ★</p>
            </div>
          )}
          <div className="w-px bg-border self-stretch" />
          <div>
            <p className="text-2xl font-bold">{fmt(stats.totalValue)}</p>
            <p className="text-xs text-muted-foreground">Portfolio Value</p>
          </div>
          <div>
            <p className="text-2xl font-bold">{fmtTon(stats.totalTonnage)}</p>
            <p className="text-xs text-muted-foreground">Total Steel</p>
          </div>
        </div>
      </div>

      {/* Filters + sort */}
      <div className="px-6 py-3 border-b border-border flex items-center gap-3 flex-wrap">
        <input
          className="h-8 rounded border border-border bg-muted/30 px-3 text-xs w-48 focus:outline-none focus:ring-1 focus:ring-ring"
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search projects…"
          value={search}
        />
        <select
          className="h-8 rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none"
          onChange={(e) => setFilterStatus(e.target.value as ProjectStatus | 'all')}
          value={filterStatus}
        >
          <option value="all">All Statuses</option>
          {Object.entries(STATUS_CONFIG).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <select
          className="h-8 rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none"
          onChange={(e) => setFilterStage(parseInt(e.target.value) as StageId | 0)}
          value={filterStage}
        >
          <option value={0}>All Stages</option>
          {STAGE_DEFINITIONS.map((s) => (
            <option key={s.id} value={s.id}>Stage {s.id} — {s.name}</option>
          ))}
        </select>
        <select
          className="h-8 rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none"
          onChange={(e) => setFilterFlag(e.target.value as typeof filterFlag)}
          value={filterFlag}
        >
          <option value="all">All Flags</option>
          <option value="stalled">Stalled only</option>
          <option value="priority">Priority only ★</option>
          <option value="urgent">Due soon</option>
        </select>
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-xs text-muted-foreground">Sort:</span>
          <select
            className="h-8 rounded border border-border bg-muted/30 px-2 text-xs focus:outline-none"
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            value={sortBy}
          >
            <option value="newest">Newest first</option>
            <option value="value-desc">Highest value</option>
            <option value="stage">By stage</option>
            <option value="stalled">Stalled first</option>
            <option value="priority">Priority first</option>
          </select>
          <span className="text-xs text-muted-foreground">{filtered.length} / {projects.length}</span>
        </div>
      </div>

      {/* Project grid */}
      <main className="p-6">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-center">
            <p className="text-muted-foreground">
              {projects.length === 0 ? 'No projects yet.' : 'No projects match your filters.'}
            </p>
            {projects.length === 0 && (
              <button
                className="text-sm bg-emerald-600 text-white px-4 py-2 rounded-lg hover:bg-emerald-500"
                onClick={() => setShowAdd(true)}
                type="button"
              >
                Add your first project
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map((p) => (
              <ProjectCard
                key={p.id}
                onClick={() => setSelected(p)}
                onTogglePriority={(e) => togglePriority(e, p)}
                project={p}
              />
            ))}
          </div>
        )}
      </main>

      {selected && (
        <ProjectDetail
          onClose={() => setSelected(null)}
          onDelete={handleDelete}
          onUpdate={handleUpdate}
          project={selected}
        />
      )}

      {showAdd && (
        <AddProjectDialog
          onAdd={handleAdd}
          onClose={() => setShowAdd(false)}
        />
      )}

      {showMailingList && (
        <MailingListSettings onClose={() => setShowMailingList(false)} />
      )}
    </div>
  )
}
