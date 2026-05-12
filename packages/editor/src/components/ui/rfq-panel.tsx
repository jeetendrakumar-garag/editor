'use client'

import { computeTonnageSummary, useScene } from '@pascal-app/core'
import { Download, FileSpreadsheet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { generateRfqXlsx, RFQ_DEFAULTS, type RfqProjectInfo } from '../../lib/rfq-export'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './primitives/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip'

// ── Toolbar button ────────────────────────────────────────────────────────────

const TOOLBAR_BTN =
  'flex items-center justify-center w-8 text-muted-foreground/80 transition-colors hover:bg-white/8 hover:text-foreground/90'

// ── Small form field ──────────────────────────────────────────────────────────

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
}: {
  label: string
  value: string | number
  onChange: (v: string) => void
  type?: 'text' | 'number'
  placeholder?: string
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-[10px] text-muted-foreground/70 uppercase tracking-wide">
        {label}
      </label>
      <input
        className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        type={type}
        value={value}
      />
    </div>
  )
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-[10px] text-muted-foreground/70 uppercase tracking-wide">
        {label}
      </label>
      <select
        className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        onChange={(e) => onChange(e.target.value)}
        value={value}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────

function RfqPanelContent() {
  const nodes = useScene((s) => s.nodes)
  const summary = useMemo(() => computeTonnageSummary(nodes), [nodes])

  const [info, setInfo] = useState<RfqProjectInfo>({ ...RFQ_DEFAULTS })

  function set<K extends keyof RfqProjectInfo>(key: K, raw: string) {
    const schema = RFQ_DEFAULTS[key]
    const value = typeof schema === 'number' ? (parseFloat(raw) || 0) : raw
    setInfo((prev) => ({ ...prev, [key]: value }))
  }

  const footprint = info.buildingLength * info.buildingWidth || 0
  const steelPerSqm = footprint > 0 ? summary.totalKg / footprint : 0
  const sanityOk = steelPerSqm >= 40 && steelPerSqm <= 150
  const hasBeams = summary.rows.length > 0

  return (
    <div className="flex flex-col gap-4 text-sm">
      {/* ── Tonnage summary ── */}
      <div className="rounded-lg border border-border bg-muted/30 p-3">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Model Steel Tonnage
        </p>
        {!hasBeams ? (
          <p className="text-xs text-muted-foreground">No steel beams in scene.</p>
        ) : (
          <>
            <div className="flex items-end justify-between">
              <span className="text-2xl font-bold tabular-nums">
                {summary.totalTonnes.toFixed(3)}
              </span>
              <span className="mb-1 text-xs text-muted-foreground">Tonnes</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {summary.totalKg.toFixed(1)} kg &nbsp;·&nbsp; {summary.rows.length} members
            </p>
            {/* Per-type breakdown */}
            <div className="mt-2 space-y-1">
              {Object.entries(summary.byType).map(([type, data]) => (
                <div className="flex justify-between text-xs" key={type}>
                  <span className="text-muted-foreground">{type}</span>
                  <span className="tabular-nums">
                    {data.count} × &nbsp;{data.weightKg.toFixed(1)} kg
                  </span>
                </div>
              ))}
            </div>
            {footprint > 0 && (
              <div
                className={`mt-2 rounded px-2 py-1 text-xs ${
                  sanityOk
                    ? 'bg-emerald-500/10 text-emerald-400'
                    : 'bg-amber-500/10 text-amber-400'
                }`}
              >
                {steelPerSqm.toFixed(1)} kg/m²&nbsp;
                {sanityOk ? '✓ within 40–150 range' : '⚠ outside 40–150 range — check inputs'}
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Project info ── */}
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Project Details
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            <Field
              label="Project No."
              onChange={(v) => set('projectNo', v)}
              placeholder="ISB-2024-25-XXX-MSB-Client"
              value={info.projectNo}
            />
          </div>
          <div className="col-span-2">
            <Field
              label="Client Name"
              onChange={(v) => set('clientName', v)}
              value={info.clientName}
            />
          </div>
          <div className="col-span-2">
            <Field
              label="Site Address"
              onChange={(v) => set('siteAddress', v)}
              value={info.siteAddress}
            />
          </div>
          <Field label="State" onChange={(v) => set('state', v)} value={info.state} />
          <SelectField
            label="Building Type"
            onChange={(v) => set('buildingType', v)}
            options={[
              { value: 'CUSTOM_MSB', label: 'MSB (Multi-Storey)' },
              { value: 'STANDARD_PEB', label: 'PEB (Standard)' },
              { value: 'HYBRID', label: 'Hybrid' },
            ]}
            value={info.buildingType}
          />
        </div>
      </div>

      {/* ── Building dimensions ── */}
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Building Dimensions
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Length (m)" onChange={(v) => set('buildingLength', v)} type="number" value={info.buildingLength} />
          <Field label="Width (m)"  onChange={(v) => set('buildingWidth', v)}  type="number" value={info.buildingWidth} />
          <Field label="Clear Height (m)" onChange={(v) => set('clearHeight', v)} type="number" value={info.clearHeight} />
          <Field label="No. of Floors"    onChange={(v) => set('noOfFloors', v)}  type="number" value={info.noOfFloors} />
          <Field label="Built-up Area (m²)" onChange={(v) => set('builtUpArea', v)}      type="number" value={info.builtUpArea} />
          <Field label="Ground Floor (m²)"  onChange={(v) => set('groundFloorArea', v)}  type="number" value={info.groundFloorArea} />
        </div>
      </div>

      {/* ── Cost rates ── */}
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Unit Rates (₹)
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Supply ₹/Kg"   onChange={(v) => set('supplyRateKg', v)}   type="number" value={info.supplyRateKg} />
          <Field label="Erection ₹/Kg" onChange={(v) => set('erectionRateKg', v)} type="number" value={info.erectionRateKg} />
          <Field label="GST %"          onChange={(v) => set('gstPercent', v)}      type="number" value={info.gstPercent} />
          <Field label="Transport ₹"    onChange={(v) => set('transportLumpSum', v)}type="number" value={info.transportLumpSum} />
        </div>
      </div>

      {/* ── Quick cost preview ── */}
      {hasBeams && (
        <div className="rounded-lg border border-border bg-muted/30 p-3">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Cost Preview
          </p>
          {(() => {
            const supplyAmt = summary.totalKg * info.supplyRateKg
            const erAmt = summary.totalKg * info.erectionRateKg
            const subtotal = supplyAmt + erAmt + info.transportLumpSum
            const gst = subtotal * (info.gstPercent / 100)
            const grand = subtotal + gst
            const fmt = (n: number) =>
              '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 })
            return (
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Supply</span>
                  <span className="tabular-nums">{fmt(supplyAmt)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Erection</span>
                  <span className="tabular-nums">{fmt(erAmt)}</span>
                </div>
                {info.transportLumpSum > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Transport</span>
                    <span className="tabular-nums">{fmt(info.transportLumpSum)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-1">
                  <span className="text-muted-foreground">Total excl. GST</span>
                  <span className="tabular-nums">{fmt(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">GST @{info.gstPercent}%</span>
                  <span className="tabular-nums">{fmt(gst)}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>Grand Total</span>
                  <span className="tabular-nums">{fmt(grand)}</span>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* ── Export button ── */}
      <button
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!hasBeams}
        onClick={() => generateRfqXlsx(info, summary)}
        type="button"
      >
        <Download className="h-4 w-4" />
        Export RFQ (.xlsx)
      </button>
      {!hasBeams && (
        <p className="text-center text-xs text-muted-foreground">
          Import a STAAD file or draw beams first.
        </p>
      )}
    </div>
  )
}

// ── Dialog wrapper ────────────────────────────────────────────────────────────

export function RfqButton() {
  return (
    <Dialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <button className={TOOLBAR_BTN} title="Steel Tonnage & RFQ" type="button">
              <FileSpreadsheet className="h-3.5 w-3.5" />
            </button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">Steel Tonnage & RFQ Export</TooltipContent>
      </Tooltip>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Steel Tonnage &amp; RFQ</DialogTitle>
        </DialogHeader>
        <RfqPanelContent />
      </DialogContent>
    </Dialog>
  )
}
