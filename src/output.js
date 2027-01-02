import PptxGenJS from 'pptxgenjs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { zipSync, strToU8 } from 'fflate'
import { writePsd } from 'ag-psd'
import {
  esc,
  formatTargetKDaList,
  parseRichText,
  richTextPlain,
  hasRichMarkup,
  applyLinearAdjust,
  isDisplayAdjusted,
  describeDisplayAdjust,
} from './core.js'
import {
  cropLeveledPixels,
  resampleLeveled,
  isLeveled,
  cropBoxToOrigPolygon,
  projectMarkersToCrop,
  resolveTickLabelPositions,
  formatKDa,
  forwardPoint,
} from './geometry.js'

export function raster(
  img,
  box = null,
  limit = Infinity,
  leveling = null,
  fill = 255,
  adjust = null,
) {
  let w, h, p
  if (box) {
    w = box.w
    h = box.h
    p = cropLeveledPixels(img, box, leveling, fill)
  } else if (isLeveled(leveling)) {
    const res = resampleLeveled(img, leveling, fill)
    w = res.w
    h = res.h
    p = res.pixels
  } else {
    w = img.w
    h = img.h
    p = img.pixels
  }
  if (isDisplayAdjusted(adjust)) {
    p = applyLinearAdjust(p, adjust)
  }
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d')
  const d = ctx.createImageData(w, h)
  for (let i = 0; i < p.length; i++) {
    const j = i * 4
    d.data[j] = d.data[j + 1] = d.data[j + 2] = p[i]
    d.data[j + 3] = 255
  }
  ctx.putImageData(d, 0, 0)
  if (limit < cv.width) {
    const thumb = document.createElement('canvas')
    thumb.width = limit
    thumb.height = Math.max(1, Math.round((limit * cv.height) / cv.width))
    thumb.getContext('2d').drawImage(cv, 0, 0, thumb.width, thumb.height)
    const url = thumb.toDataURL('image/png')
    thumb.width = 0
    cv.width = 0
    return url
  }
  const src = cv.toDataURL('image/png')
  cv.width = 0
  return src
}

// Extract projected ticks for a row: confirmed measured markers first; legacy GelFig/1 only if unreplaced.
export function getRowVisibleTicks(r) {
  const proj = projectMarkersToCrop(r.markers || [], r.box, r.leveling, r.markerRefSide || 'all')
  if (proj.visible.length) return proj.visible
  if (r.legacyUnverified && r.legacyMw) {
    const t = Math.max(0, Math.min(1, Number(r.legacyTick ?? 50) / 100))
    return [{ id: 'legacy', label: String(r.legacyMw), t, legacy: true }]
  }
  return []
}

function applyLabelPrefix(name, prefix) {
  const s = String(name || '')
  if (!prefix || !s.trim()) return s
  if (/^(α-|anti-|IB:\s*)/i.test(s.trim())) return s
  return prefix + s
}

function getNamedBands(r) {
  if (!Array.isArray(r.bands)) return []
  return r.bands
    .filter((b) => b && typeof b.name === 'string' && b.name.trim() && (Number.isFinite(Number(b.t)) || (Number.isFinite(Number(b.t1)) && Number.isFinite(Number(b.t2)))))
    .map((b, idx) => {
      const marker = b.marker || 'tick'
      const rawT = Number.isFinite(Number(b.t)) ? Number(b.t) : (Number(b.t1) + Number(b.t2)) / 2
      const t = Math.max(0.02, Math.min(0.98, rawT))
      let t1 = Number.isFinite(Number(b.t1)) ? Math.max(0.02, Math.min(0.96, Number(b.t1))) : Math.max(0.02, t - 0.14)
      let t2 = Number.isFinite(Number(b.t2)) ? Math.max(0.04, Math.min(0.98, Number(b.t2))) : Math.min(0.98, t + 0.14)
      if (t2 < t1 + 0.03) {
        const mid = (t1 + t2) / 2
        t1 = Math.max(0.02, mid - 0.03)
        t2 = Math.min(0.98, mid + 0.03)
      }
      return {
        id: b.id || 'b-' + idx,
        name: b.name.trim(),
        kda: b.kda ?? null,
        marker,
        t: marker === 'bracket' ? (t1 + t2) / 2 : t,
        t1,
        t2,
      }
    })
    .sort((a, b) => a.t - b.t)
}

function normCond(c, count) {
  const title = c?.name ?? c?.title ?? ''
  const titleColor = String(c?.titleColor ?? '')
  const cells = Array.from({ length: count }, (_, i) => String(c?.values?.[i] ?? c?.cells?.[i] ?? ''))
  const colors = Array.from({ length: count }, (_, i) => String(c?.colors?.[i] ?? ''))
  const noLineCells = Array.from({ length: count }, (_, i) => Boolean(c?.noLineCells?.[i]))
  const legacySpan = Boolean(c?.span || c?.group)
  const merge = c?.merge !== undefined ? Boolean(c.merge) : legacySpan
  const line = c?.line || (legacySpan ? 'rule' : 'none')
  const angle = c?.angle === 90 ? 90 : c?.angle === 45 ? 45 : 0
  const kind = ['text', 'dots', 'wedge-inc', 'wedge-dec', 'scale'].includes(c?.kind) ? c.kind : 'text'
  return { title, titleColor, cells, colors, noLineCells, merge, line, angle, kind }
}

function hexToRgb01(hex) {
  const h = String(hex || '#000000').replace('#', '')
  if (h.length !== 6) return [0, 0, 0]
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ]
}

const pt = 72 / 25.4
export function scene(s, cache) {
  const ops = []
  const rowBounds = []
  const groupBounds = []
  const bandHandles = []
  const m =
    typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  const f = s.size || 7
  const len = (v, sizeOverride = f, bold = false) => {
    const plain = richTextPlain(v)
    if (!plain) return 0
    if (!m) return plain.length * sizeOverride * (bold ? 0.6 : 0.56)
    m.font = (bold ? 'bold ' : '') + sizeOverride + 'pt ' + s.font
    return m.measureText(plain).width * 0.75
  }
  function text(str, x, y, align = 'center', max = Infinity, opts = {}) {
    if (!str) return
    const baseSize = opts.size || f
    const bold = !!opts.bold
    const rawW = len(str, baseSize, bold)
    const size = baseSize * Math.min(1, max / Math.max(1, rawW))
    ops.push({
      type: 'text',
      str: String(str),
      plain: richTextPlain(str),
      runs: parseRichText(str),
      x,
      y,
      size,
      align,
      w: Math.min(max, rawW) + 0.5,
      color: opts.color || '#000000',
      bold,
      italic: !!opts.italic,
      angle: opts.angle || 0,
      rowIdx: opts.rowIdx ?? -1,
      bandId: opts.bandId || '',
      editableLabel: !!opts.editableLabel,
      cellLineTitle: !!opts.cellLineTitle,
      groupLabel: !!opts.groupLabel,
      condRow: opts.condRow ?? -1,
      condCol: opts.condCol ?? -1,
      kdaTick: !!opts.kdaTick,
      annId: opts.annId || '',
      noteRow: opts.noteRow ?? -1,
      noteIdx: opts.noteIdx ?? -1,
      font: opts.font || '',
    })
  }
  function rectBox(rx, ry, rw, rh, opts = {}) {
    ops.push({
      type: 'rect',
      x: rx,
      y: ry,
      w: rw,
      h: rh,
      fill: opts.fill || '#ffffff',
      stroke: opts.stroke || '#cbd5e1',
      weight: opts.weight ?? 0.5,
      rx: opts.rx || 1.5,
      annId: opts.annId || '',
    })
  }
  function line(x, y, X, Y, weight = 0.5, opts = {}) {
    ops.push({
      type: 'line',
      x,
      y,
      X,
      Y,
      weight,
      color: opts.color || '#000000',
      rowIdx: opts.rowIdx ?? -1,
      groupBlockIdx: opts.groupBlockIdx ?? -1,
    })
  }
  function circle(cx, cy, r, fill = '#000000', stroke = '#000000', weight = 0.6) {
    ops.push({ type: 'circle', cx, cy, r, fill, stroke, weight })
  }
  function polygon(points, fill = '#000000', stroke = '#000000', weight = 0.5, rowIdx = -1) {
    ops.push({ type: 'polygon', points, fill, stroke, weight, rowIdx })
  }

  const conds = (s.conditions || []).map((c) => normCond(c, s.count))
  const rowTickLists = (s.rows || []).map((r) => (s.kda ? getRowVisibleTicks(r) : []))
  const labelPrefix = s.labelPrefix || ''
  const mirror = !!s.mirrorLayout
  const groupVertical = !!s.groupVertical
  const rowBandLists = (s.rows || []).map(getNamedBands)
  const allTickLabels = rowTickLists.flat().map((tk) => tk.label)
  const hasMultiBand = rowBandLists.some((bs) => bs.length >= 2 || bs.some((b) => b.marker === 'bracket'))
  const allProtLabels = (s.rows || []).flatMap((r, i) =>
    rowBandLists[i].length
      ? rowBandLists[i].map((b) => applyLabelPrefix(b.name, labelPrefix))
      : [applyLabelPrefix(r.label, labelPrefix)],
  )
  const condTitleW = Math.max(0, ...conds.map((a) => (a.title ? len(a.title) + 6 : 0)))
  const groupOnLeft = mirror ? s.side !== '左侧' : s.side === '左侧'
  const labelW =
    Math.max(36, ...allProtLabels.map((v) => len(v)), mirror ? 0 : condTitleW) +
    (hasMultiBand ? 11 : 5)
  const hasGroup = (s.rows || []).some((r) => r.group)
  const outerGroup = String(s.outerGroup || '').trim()
  const outerGroupW = outerGroup ? Math.max(18, f * 2.1 + 8) : 0
  const groups = hasGroup
    ? groupVertical
      ? Math.max(18, f * 2.1 + 8)
      : Math.max(8, ...s.rows.map((r) => len(r.group))) + 9
    : 0
  const allLeftNotes = (s.rows || []).flatMap((r) =>
    Array.isArray(r.notes)
      ? r.notes.filter((nt) => nt && String(nt.text || '').trim() && nt.side === 'left').map((nt) => String(nt.text).trim())
      : [],
  )
  const allRightNotes = (s.rows || []).flatMap((r) =>
    Array.isArray(r.notes)
      ? r.notes.filter((nt) => nt && String(nt.text || '').trim() && nt.side !== 'left').map((nt) => String(nt.text).trim())
      : [],
  )
  const notesLeftW = allLeftNotes.length ? Math.max(...allLeftNotes.map((t) => len(t, f * 0.9))) + 4.5 : 0
  const notesRightW = allRightNotes.length ? Math.max(...allRightNotes.map((t) => len(t, f * 0.9))) + 4.5 : 0
  const kda =
    s.kda && allTickLabels.length ? Math.max(17, ...allTickLabels.map((l) => len(l) + 7)) : 0
  const w = (s.width || 48) * pt
  const leftColW = mirror
    ? Math.max(notesLeftW + kda + (groupOnLeft ? groups + outerGroupW : 0), condTitleW, 10)
    : labelW + notesLeftW + (groupOnLeft ? groups + outerGroupW : 0)
  const x = 10 + leftColW
  const lane = w / Math.max(1, s.count || 6)
  // Extra right margin if 45-degree tilted headers overhang past the last lane
  const tiltedOverhang = conds.some((c) => c.angle === 45)
    ? Math.max(
        0,
        ...conds
          .filter((c) => c.angle === 45)
          .flatMap((c) => c.cells.map((v) => len(v) * 0.72 - lane / 2)),
      )
    : 0
  const rightColW = mirror
    ? Math.max(notesRightW + labelW + (!groupOnLeft ? groups + outerGroupW : 0), tiltedOverhang)
    : Math.max(notesRightW + kda, tiltedOverhang) + (!groupOnLeft ? groups + outerGroupW : 0)
  const width = 20 + w + leftColW + rightColW
  let y = 11

  // Optional Panel Letter (top-left) and Cell Line header (top or bottom, custom size/style)
  const cellLine = String(s.cellLine || '').trim()
  const clPos = s.cellLinePos || 'top'
  const clIsBottom = clPos === 'bottom-center' || clPos === 'bottom-left'
  const clSize = Number(s.cellLineSize) > 0 ? Number(s.cellLineSize) : clPos === 'bar' ? f * 1.08 : f * 1.25
  const clBold = s.cellLineBold !== undefined ? !!s.cellLineBold : clPos !== 'bar'
  const clItalic = !!s.cellLineItalic
  const showLetter = Boolean(s.showLetter && String(s.letter || '').trim())
  if (showLetter || (cellLine && !clIsBottom)) {
    const headSize = Math.max(f * 1.25, clSize)
    y += headSize * 0.55
    if (showLetter) {
      const rawL = String(s.letter).trim()
      const dispL = s.letterCase === 'lower' ? rawL.toLowerCase() : rawL.toUpperCase()
      text(dispL, 10, y, 'left', Infinity, { size: f * 1.44, bold: true })
    }
    if (cellLine && !clIsBottom) {
      if (clPos === 'bar') {
        text(cellLine, x + w / 2, y, 'center', w, {
          size: clSize,
          bold: clBold,
          italic: clItalic,
          cellLineTitle: true,
        })
        line(x + 1, y + clSize * 0.72, x + w - 1, y + clSize * 0.72, 0.55)
        y += clSize * 1.2
      } else {
        text(cellLine, x + w / 2, y, 'center', w, {
          size: clSize,
          bold: clBold,
          italic: clItalic,
          cellLineTitle: true,
        })
        y += clSize * 0.85
      }
    } else {
      y += headSize * 0.7
    }
  }

  // Unified lane header rows (keep original index for double-click sync)
  const splitHeaderLines = (raw) =>
    String(raw || '')
      .split(/\r?\n|\\n|\\\\/)
      .map((part) => part.trim())
      .filter(Boolean)
  const shown = conds
    .map((c, origIdx) => ({ ...c, origIdx }))
    .filter((c) => c.cells.some(Boolean) || c.title)
  shown.forEach((c, j) => {
    const is45 = c.angle === 45 && c.kind === 'text'
    const is90 = c.angle === 90 && c.kind === 'text'
    const isHorizText = c.kind === 'text' && !is45 && !is90
    let horizSpans = null
    let rowFontSize = f
    let maxLines = 1
    let lineStep = f * 1.18
    if (isHorizText) {
      horizSpans = []
      let minScale = 1
      for (let i = 0; i < s.count; i++) {
        let end = i
        const val = c.cells[i] || ''
        if (c.merge && val) {
          while (end < s.count - 1 && c.cells[end + 1] === val) end++
        }
        const cw = lane * (end - i + 1)
        const lines = val ? splitHeaderLines(val) : []
        if (lines.length > maxLines) maxLines = lines.length
        for (const ln of lines) {
          const rawW = len(ln, f, false)
          if (rawW > 0) {
            minScale = Math.min(minScale, Math.max(1, cw - 1) / rawW)
          }
        }
        horizSpans.push({
          i,
          end,
          val,
          lines,
          cw,
          cx: x + lane * i + cw / 2,
          col: c.colors[i] || '#000000',
        })
        i = end
      }
      rowFontSize = Math.floor(f * Math.min(1, Math.max(0.45, minScale)) * 1000) / 1000
      lineStep = rowFontSize * 1.18
    }
    if (is90) {
      const maxVertH = Math.max(f * 1.6, ...c.cells.map((v) => len(v) + f * 0.05))
      y += maxVertH
    } else if (is45) {
      const maxTiltedH = Math.max(f * 1.6, ...c.cells.map((v) => len(v) * 0.72 + f * 0.5))
      y += maxTiltedH
    } else if (c.kind === 'wedge-inc' || c.kind === 'wedge-dec') {
      y += f * 0.75
    } else if (isHorizText) {
      y += f * 0.62 + (maxLines - 1) * lineStep
    } else {
      y += f * 0.62
    }

    if (c.title) {
      text(c.title, x - 4, y, 'right', Infinity, { color: c.titleColor || '#000000', condRow: c.origIdx, condCol: -1 })
    }

    if (c.kind === 'scale') {
      // 2D Native / BN-PAGE horizontal molecular-weight axis with downward ticks
      const axisY = y + f * 0.56
      line(x, axisY, x + w, axisY, 0.55)
      for (let i = 0; i < s.count; i++) {
        const val = (c.cells[i] || '').trim()
        if (!val) continue
        const cx = x + lane * (i + 0.5)
        text(val, cx, y, 'center', lane * 1.4, { color: c.colors[i] || '#000000', condRow: c.origIdx, condCol: i })
        line(cx, axisY, cx, axisY + 2.6, 0.55)
      }
    } else if (c.kind === 'dots') {
      const rDot = Math.max(1.1, Math.min(lane * 0.17, f * 0.23))
      const dotStroke = Number(Math.max(0.42, rDot * 0.28).toFixed(2))
      for (let i = 0; i < s.count; i++) {
        const val = (c.cells[i] || '').trim()
        if (!val) continue
        const cx = x + lane * (i + 0.5)
        const col = c.colors[i] || '#000000'
        if (val === '+' || val === '1' || val === '●' || val.toLowerCase() === 'y') {
          circle(cx, y, rDot, col, col, dotStroke)
        } else if (val === '-' || val === '0' || val === '○' || val.toLowerCase() === 'n') {
          circle(cx, y, rDot, 'none', col, dotStroke)
        } else {
          text(val, cx, y, 'center', lane - 1, { color: col })
        }
      }
    } else if (c.kind === 'wedge-inc' || c.kind === 'wedge-dec') {
      // Draw vector right-triangle wedges across contiguous identical non-empty runs.
      // Pure digits or 1-char group tokens (e.g. "1", "2", "a", "+") separate wedges without printing stray numbers.
      const wh = Math.max(4, f * 0.75)
      for (let i = 0; i < s.count; i++) {
        const val = (c.cells[i] || '').trim()
        if (!val) continue
        let end = i
        while (end < s.count - 1 && (c.cells[end + 1] || '').trim() === val) end++
        const x1 = x + lane * i + 2
        const x2 = x + lane * (end + 1) - 2
        const yBot = y + wh * 0.42
        const yTop = y - wh * 0.52
        const col = c.colors[i] || '#000000'
        const pts =
          c.kind === 'wedge-inc'
            ? [
                [x1, yBot],
                [x2, yBot],
                [x2, yTop],
              ]
            : [
                [x1, yBot],
                [x2, yBot],
                [x1, yTop],
              ]
        polygon(pts, col, col, 0.4)
        if (!/^[+\-\d◢◣^v]+$/i.test(val) && val.length > 1) {
          text(val, (x1 + x2) / 2, yTop - f * 0.45, 'center', x2 - x1, {
            size: f * 0.85,
            color: col,
          })
        }
        i = end
      }
    } else {
      const spans =
        isHorizText && horizSpans
          ? horizSpans
          : (() => {
              const list = []
              for (let i = 0; i < s.count; i++) {
                let end = i
                const val = c.cells[i] || ''
                if (c.merge && val) {
                  while (end < s.count - 1 && c.cells[end + 1] === val) end++
                }
                const cw = lane * (end - i + 1)
                list.push({ i, end, val, lines: val ? [val] : [], cw, cx: x + lane * i + cw / 2, col: c.colors[i] || '#000000' })
                i = end
              }
              return list
            })()
      for (const sp of spans) {
        const { i, end, val, lines, cw, cx, col } = sp
        if (val) {
          if (is90) {
            text(val, cx, y + f * 0.28, 'left', Infinity, { color: col, angle: -90, condRow: c.origIdx, condCol: i })
          } else if (is45) {
            text(val, cx - f * 0.25, y - f * 0.2, 'left', Infinity, { color: col, angle: -45, condRow: c.origIdx, condCol: i })
          } else {
            for (let li = 0; li < lines.length; li++) {
              const ly = y - (lines.length - 1 - li) * lineStep
              text(lines[li], cx, ly, 'center', cw - 1, {
                size: rowFontSize,
                color: col,
                condRow: c.origIdx,
                condCol: i,
              })
            }
          }
        }
        if (val && (c.line === 'rule' || c.line === 'bracket')) {
          let segStart = -1
          for (let k = i; k <= end + 1; k++) {
            const hasLine = k <= end && !(c.noLineCells && c.noLineCells[k])
            if (hasLine && segStart < 0) {
              segStart = k
            } else if (!hasLine && segStart >= 0) {
              const segEnd = k - 1
              if (c.line === 'rule') {
                const ly = y + f * (is45 ? 0.32 : 0.68)
                line(x + lane * segStart + 1.2, ly, x + lane * (segEnd + 1) - 1.2, ly, 0.5)
              } else {
                const ly = y + f * (is45 ? 0.3 : 0.62)
                const bx1 = x + lane * segStart + 1.5
                const bx2 = x + lane * (segEnd + 1) - 1.5
                line(bx1, ly, bx2, ly, 0.5)
                line(bx1, ly, bx1, ly + 2.4, 0.5)
                line(bx2, ly, bx2, ly + 2.4, 0.5)
              }
              segStart = -1
            }
          }
        }
      }
    }

    if (kda && j === shown.length - 1 && !mirror) {
      text('kDa', x + w + notesRightW + 3, y, 'left')
    }
    y += f * (c.kind === 'scale' ? 1.15 : c.line !== 'none' ? 1.22 : 0.96)
  })
  if (kda && !shown.length) {
    if (mirror) text('kDa', x - notesLeftW - 3, y, 'right')
    else text('kDa', x + w + 3, y, 'left')
    y += f * 0.92
  } else if (kda && mirror && shown.length) {
    // Check if the first row has enough top headroom above its highest kDa tick to tuck "kDa" right inside row 0's top-left
    const r0 = (s.rows || [])[0]
    const h0 = r0 ? (w * r0.box.h) / r0.box.w : 0
    const ticks0 = rowTickLists[0] || []
    const minTickT = ticks0.length ? Math.min(...ticks0.map((t) => t.t)) : 1
    const headroom = h0 * minTickT
    if (headroom >= f * 1.15) {
      // Zero wasted gap under condition headers: tuck "kDa" cleanly just below the top edge, directly above the highest tick
      text('kDa', x - 3, y + f * 0.52, 'right')
    } else {
      y += f * 0.18
      text('kDa', x - 3, y, 'right')
      y += f * 0.82
    }
  }

  let top = y
  let groupBlockIdx = 0
  let groupStartRow = 0
  ;(s.rows || []).forEach((r, i) => {
    const h = (w * r.box.h) / r.box.w
    rowBounds.push({ i, x, y, w, h, id: r.id, group: r.group || '' })
    ops.push({ type: 'image', x, y, w, h, data: cache.get(r.id), border: s.border ? s.frame : 0, i })

    // Compliant vertical splice dividers (Nature/Cell/Science policy for non-contiguous lanes)
    if (Array.isArray(r.splices) && r.splices.length) {
      for (const sp of r.splices) {
        const idx = Number(sp)
        if (!Number.isInteger(idx) || idx < 1 || idx >= s.count) continue
        const sx = x + lane * idx
        line(sx, y, sx, y + h, 1.5, { color: '#ffffff', rowIdx: i })
        line(sx, y, sx, y + h, 0.55, { color: '#000000', rowIdx: i })
      }
    }

    // Protein / multi-band labels (supports left default or right mirrored, plus vector range brackets [ / ])
    const bands = rowBandLists[i]
    const drawBandItem = (pb) => {
      const ty = pb.tickY
      const ly = pb.labelY
      const dispName = applyLabelPrefix(pb.label, labelPrefix)
      if (mirror) {
        if (pb.marker === 'bracket') {
          const by1 = y + h * pb.t1
          const by2 = y + h * pb.t2
          const bx = x + w + 4.4
          bandHandles.push({ rowIdx: i, bandId: pb.id, part: 't1', x: x + w + 1.4, y: by1, tickY: by1, rowY: y, rowH: h })
          bandHandles.push({ rowIdx: i, bandId: pb.id, part: 't2', x: x + w + 1.4, y: by2, tickY: by2, rowY: y, rowH: h })
          line(x + w + 1.4, by1, bx, by1, 0.65, { rowIdx: i })
          line(bx, by1, bx, by2, 0.65, { rowIdx: i })
          line(x + w + 1.4, by2, bx, by2, 0.65, { rowIdx: i })
          text(dispName, bx + 2.8, (by1 + by2) / 2, 'left', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
        } else {
          bandHandles.push({ rowIdx: i, bandId: pb.id, part: 't', x: x + w + 1.6, y: ly, tickY: ty, rowY: y, rowH: h })
          if (pb.marker === 'arrow') {
            polygon(
              [
                [x + w + 0.6, ty],
                [x + w + 3.6, ty - 1.7],
                [x + w + 3.6, ty + 1.7],
              ],
              '#000000',
              '#000000',
              0.2,
              i,
            )
            text(dispName, x + w + 5.2, ly, 'left', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          } else if (pb.marker === 'none') {
            text(dispName, x + w + 4.6, ly, 'left', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          } else if (Math.abs(ly - ty) > 0.35) {
            line(x + w, ty, x + w + 1.8, ty, 0.5, { rowIdx: i })
            line(x + w + 1.8, ty, x + w + 3.6, ly, 0.5, { rowIdx: i })
            text(dispName, x + w + 5.2, ly, 'left', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          } else {
            line(x + w, ty, x + w + 3, ty, 0.5, { rowIdx: i })
            text(dispName, x + w + 4.8, ty, 'left', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          }
        }
      } else {
        if (pb.marker === 'bracket') {
          const by1 = y + h * pb.t1
          const by2 = y + h * pb.t2
          const bx = x - 4.4
          bandHandles.push({ rowIdx: i, bandId: pb.id, part: 't1', x: x - 1.4, y: by1, tickY: by1, rowY: y, rowH: h })
          bandHandles.push({ rowIdx: i, bandId: pb.id, part: 't2', x: x - 1.4, y: by2, tickY: by2, rowY: y, rowH: h })
          line(x - 1.4, by1, bx, by1, 0.65, { rowIdx: i })
          line(bx, by1, bx, by2, 0.65, { rowIdx: i })
          line(x - 1.4, by2, bx, by2, 0.65, { rowIdx: i })
          text(dispName, bx - 2.8, (by1 + by2) / 2, 'right', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
        } else {
          bandHandles.push({ rowIdx: i, bandId: pb.id, part: 't', x: x - 1.6, y: ly, tickY: ty, rowY: y, rowH: h })
          if (pb.marker === 'arrow') {
            polygon(
              [
                [x - 0.6, ty],
                [x - 3.6, ty - 1.7],
                [x - 3.6, ty + 1.7],
              ],
              '#000000',
              '#000000',
              0.2,
              i,
            )
            text(dispName, x - 5.2, ly, 'right', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          } else if (pb.marker === 'none') {
            text(dispName, x - 4.6, ly, 'right', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          } else if (Math.abs(ly - ty) > 0.35) {
            line(x - 3.6, ly, x - 1.8, ty, 0.5, { rowIdx: i })
            line(x - 1.8, ty, x, ty, 0.5, { rowIdx: i })
            text(dispName, x - 5.2, ly, 'right', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          } else {
            line(x - 3, ty, x, ty, 0.5, { rowIdx: i })
            text(dispName, x - 4.8, ty, 'right', Infinity, { rowIdx: i, bandId: pb.id, editableLabel: true })
          }
        }
      }
    }

    if (bands.length >= 2) {
      const placedBands = resolveTickLabelPositions(
        bands.map((b) => ({ label: b.name, t: b.t, t1: b.t1, t2: b.t2, id: b.id, marker: b.marker })),
        y,
        h,
        f * 1.05,
      )
      for (const pb of placedBands) drawBandItem(pb)
    } else if (bands.length === 1) {
      const b0 = bands[0]
      const ty = y + h * b0.t
      drawBandItem({ label: b0.name, t: b0.t, t1: b0.t1, t2: b0.t2, id: b0.id, marker: b0.marker === 'tick' ? 'none' : b0.marker, tickY: ty, labelY: ty })
    } else {
      const dispLabel = applyLabelPrefix(r.label, labelPrefix)
      if (mirror) {
        text(dispLabel, x + w + notesRightW + 4, y + h / 2, 'left', Infinity, {
          rowIdx: i,
          editableLabel: true,
          bold: !!r.labelBold,
          italic: !!r.labelItalic,
          color: r.labelColor || '#000000',
        })
      } else {
        const lblAlign = s.labelAlign === 'left' ? 'left' : 'right'
        const lblX = lblAlign === 'left' ? 10 + (groupOnLeft ? groups + outerGroupW : 0) : x - notesLeftW - 4
        text(dispLabel, lblX, y + h / 2, lblAlign, Infinity, {
          rowIdx: i,
          editableLabel: true,
          bold: !!r.labelBold,
          italic: !!r.labelItalic,
          color: r.labelColor || '#000000',
        })
      }
    }

    // Optional quick row markers (e.g. "*" non-specific band, "IgG H")
    if (Array.isArray(r.notes)) {
      for (let ntIdx = 0; ntIdx < r.notes.length; ntIdx++) {
        const nt = r.notes[ntIdx]
        if (!nt || !String(nt.text || '').trim()) continue
        const ntY = y + h * Math.max(0.02, Math.min(0.98, Number(nt.t ?? 0.5)))
        if (nt.side === 'left') {
          text(nt.text, x - 2, ntY, 'right', Infinity, {
            size: f * 0.9,
            color: nt.color || '#000000',
            rowIdx: i,
            noteRow: i,
            noteIdx: ntIdx,
          })
        } else {
          text(nt.text, x + w + 2.5, ntY, 'left', Infinity, {
            size: f * 0.9,
            color: nt.color || '#000000',
            rowIdx: i,
            noteRow: i,
            noteIdx: ntIdx,
          })
        }
      }
    }

    const ticks = rowTickLists[i]
    if (kda && ticks.length) {
      const placed = resolveTickLabelPositions(ticks, y, h, f * 0.96)
      const kdaBaseL = x - notesLeftW
      const kdaBaseR = x + w + notesRightW
      for (const tk of placed) {
        const ty = tk.tickY
        const ly = tk.labelY
        if (mirror) {
          if (Math.abs(ly - ty) > 0.35) {
            line(kdaBaseL, ty, kdaBaseL - 1.6, ty, 0.5, { rowIdx: i })
            line(kdaBaseL - 1.6, ty, kdaBaseL - 3.4, ly, 0.5, { rowIdx: i })
            text(tk.label, kdaBaseL - 4.5, ly, 'right', Infinity, { rowIdx: i, kdaTick: true })
          } else {
            line(kdaBaseL, ty, kdaBaseL - 3, ty, 0.5, { rowIdx: i })
            text(tk.label, kdaBaseL - 4, ty, 'right', Infinity, { rowIdx: i, kdaTick: true })
          }
        } else {
          if (Math.abs(ly - ty) > 0.35) {
            line(kdaBaseR, ty, kdaBaseR + 1.6, ty, 0.5, { rowIdx: i })
            line(kdaBaseR + 1.6, ty, kdaBaseR + 3.4, ly, 0.5, { rowIdx: i })
            text(tk.label, kdaBaseR + 4.5, ly, 'left', Infinity, { rowIdx: i, kdaTick: true })
          } else {
            line(kdaBaseR, ty, kdaBaseR + 3, ty, 0.5, { rowIdx: i })
            text(tk.label, kdaBaseR + 4, ty, 'left', Infinity, { rowIdx: i, kdaTick: true })
          }
        }
      }
    }

    y += h

    // Optional normalized densitometry numbers directly underneath the blot (respects per-row toggle)
    if (s.showQuant && r.showQuant !== false && Array.isArray(r.quantValues) && r.quantValues.length) {
      const qy = y + f * 0.62
      for (let q = 0; q < Math.min(s.count, r.quantValues.length); q++) {
        const qv = r.quantValues[q]
        if (qv == null || qv === '') continue
        text(String(qv), x + lane * (q + 0.5), qy, 'center', lane - 0.5, {
          size: f * 0.78,
          color: '#334155',
          rowIdx: i,
        })
      }
      y += f * 1.05
    }

    const end = i === s.rows.length - 1 || s.rows[i + 1].group !== r.group
    if (end) {
      if (r.group) {
        const a = groupOnLeft
          ? mirror
            ? x - notesLeftW - kda - 4
            : 10 + outerGroupW + groups - 4
          : mirror
            ? x + w + notesRightW + labelW + 4
            : x + w + notesRightW + kda + 4
        line(a, top, a, y, 0.5, { groupBlockIdx })
        if (groupVertical) {
          const vOff = f * 1.18 + 2.5
          text(r.group, a + (groupOnLeft ? -vOff : vOff), (top + y) / 2, 'center', Infinity, {
            angle: -90,
            groupLabel: true,
            rowIdx: groupStartRow,
          })
        } else {
          text(r.group, a + (groupOnLeft ? -4 : 4), (top + y) / 2, groupOnLeft ? 'right' : 'left', Infinity, {
            groupLabel: true,
            rowIdx: groupStartRow,
          })
        }
        groupBounds.push({
          blockIdx: groupBlockIdx,
          group: r.group,
          start: groupStartRow,
          end: i,
          x: a,
          y1: top,
          y2: y,
        })
      }
      groupBlockIdx++
      groupStartRow = i + 1
    }
    if (i < s.rows.length - 1) y += (end ? s.groupgap : s.gap) * pt
    if (end) top = y
  })

  // Optional outer nesting group bar (e.g. "2D SDS-PAGE" spanning all inner groups)
  if (outerGroup && rowBounds.length) {
    const oy1 = rowBounds[0].y
    const oy2 = rowBounds[rowBounds.length - 1].y + rowBounds[rowBounds.length - 1].h
    const oa = groupOnLeft
      ? mirror
        ? x - notesLeftW - kda - groups - 4
        : 10 + outerGroupW - 4
      : mirror
        ? x + w + notesRightW + labelW + groups + 4
        : x + w + notesRightW + kda + groups + 4
    line(oa, oy1, oa, oy2, 0.6)
    const ovOff = f * 1.18 + 2.5
    text(outerGroup, oa + (groupOnLeft ? -ovOff : ovOff), (oy1 + oy2) / 2, 'center', Infinity, {
      angle: -90,
    })
  }

  // Optional bottom lane numbers (1, 2, ..., count)
  if (s.laneNumbers && (s.rows || []).length) {
    y += f * 0.78
    for (let i = 0; i < s.count; i++) {
      text(String(i + 1), x + lane * (i + 0.5), y, 'center', lane, { size: f * 0.88 })
    }
    y += f * 0.4
  }

  // Optional bottom Cell Line title
  if (cellLine && clIsBottom) {
    y += clSize * 0.95
    if (clPos === 'bottom-left') {
      text(cellLine, x, y, 'left', w, {
        size: clSize,
        bold: clBold,
        italic: clItalic,
        cellLineTitle: true,
      })
    } else {
      text(cellLine, x + w / 2, y, 'center', w, {
        size: clSize,
        bold: clBold,
        italic: clItalic,
        cellLineTitle: true,
      })
    }
    y += clSize * 0.35
  }

  let totalH = y + 11
  const annBounds = []
  // Optional free-form user text annotations (vector editable in SVG/PDF/PPTX)
  if (Array.isArray(s.annotations) && s.annotations.length) {
    for (const ann of s.annotations) {
      if (!ann || !String(ann.text || '').trim()) continue
      const asz = Math.max(4, Math.min(24, Number(ann.fontSize) || f))
      const ax = Number.isFinite(Number(ann.x)) ? Number(ann.x) : x + w / 2
      const ay = Number.isFinite(Number(ann.y)) ? Number(ann.y) : totalH - 6
      const lines = String(ann.text).split(/\r?\n/)
      const lineH = asz * 1.25
      const maxW = Math.max(...lines.map((ln) => len(ln, asz, !!ann.bold)), asz * 2)
      const boxH = lines.length * lineH
      const padX = 3.2
      const padY = 2.0
      annBounds.push({
        id: ann.id,
        x: ax - maxW / 2 - padX,
        y: ay - boxH / 2 - padY,
        w: maxW + padX * 2,
        h: boxH + padY * 2,
        cx: ax,
        cy: ay,
        fontSize: asz,
      })
      if (ann.bg) {
        rectBox(ax - maxW / 2 - padX, ay - boxH / 2 - padY, maxW + padX * 2, boxH + padY * 2, {
          fill: ann.bg === true ? '#f8fafc' : String(ann.bg),
          stroke: '#cbd5e1',
          weight: 0.45,
          rx: 1.5,
          annId: ann.id,
        })
      }
      lines.forEach((ln, li) => {
        const ly = ay - ((lines.length - 1) * lineH) / 2 + li * lineH
        text(ln, ax, ly, 'center', Infinity, {
          size: asz,
          color: ann.color || '#000000',
          bold: !!ann.bold,
          italic: !!ann.italic,
          font: ann.font || '',
          annId: ann.id,
        })
      })
      if (ay + boxH / 2 + 6 > totalH) totalH = ay + boxH / 2 + 6
    }
  }

  return { width, height: totalH, font: s.font, ops, rowBounds, groupBounds, bandHandles, annBounds }
}

function renderSvgRuns(runs, baseSize) {
  if (!Array.isArray(runs) || !runs.length) return ''
  return runs
    .map((r) => {
      const txt = esc(r.text)
      if (!r.italic && !r.sup && !r.sub) return txt
      let attrs = ''
      if (r.italic) attrs += ' font-style="italic"'
      if (r.sup) attrs += ' baseline-shift="super" font-size="' + (baseSize * 0.72).toFixed(2) + '"'
      if (r.sub) attrs += ' baseline-shift="sub" font-size="' + (baseSize * 0.72).toFixed(2) + '"'
      return '<tspan' + attrs + '>' + txt + '</tspan>'
    })
    .join('')
}

// Adobe Illustrator-safe SVG 1.1 export:
// Uses xmlns:xlink + xlink:href="data:image/png;base64,..." (NOT bare SVG2 href) so Illustrator
// embeds raster blots instead of throwing "无法找到链接的文件 '文稿'".
export function svg(sc, selected = -1, opts = {}) {
  const { width: w, height: h, font, ops } = sc
  const bgRect = opts && opts.transparent ? '' : '<rect width="100%" height="100%" fill="white"/>'
  let out =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
    w +
    'pt" height="' +
    h +
    'pt" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" font-family="' +
    esc(font) +
    ', sans-serif" fill="black">' +
    bgRect
  for (const o of ops) {
    const pos = ' x="' + o.x + '" y="' + o.y + '"'
    const rect = pos + ' width="' + o.w + '" height="' + o.h + '"'
    if (o.type === 'text') {
      const tx = o.angle === -90 ? o.x + o.size * 0.36 : o.x
      const ty = o.angle === -90 ? (o.align === 'left' ? o.y + o.size * 0.06 : o.y) : o.y + o.size * 0.34
      const anchor = { left: 'start', center: 'middle', right: 'end' }[o.align]
      const tf = o.angle ? ' transform="rotate(' + o.angle + ' ' + tx + ' ' + ty + ')"' : ''
      const fillAttr = o.color && o.color !== '#000000' ? ' fill="' + esc(o.color) + '"' : ''
      const boldAttr = o.bold ? ' font-weight="bold"' : ''
      const italicAttr = o.italic ? ' font-style="italic"' : ''
      const fontAttr = o.font ? ' font-family="' + esc(o.font) + ', sans-serif"' : ''
      const rowAttr = selected >= 0 && o.rowIdx >= 0 ? ' data-row="' + o.rowIdx + '"' : ''
      const bandAttr = selected >= 0 && o.bandId ? ' data-band-label="' + esc(o.bandId) + '"' : ''
      const editAttr = selected >= 0 && o.editableLabel ? ' data-edit-label="1"' : ''
      const clAttr = selected >= 0 && o.cellLineTitle ? ' data-cellline="1"' : ''
      const grpAttr = selected >= 0 && o.groupLabel ? ' data-group-label="' + esc(o.str) + '"' : ''
      const condAttr =
        selected >= 0 && o.condRow >= 0
          ? ' data-cond-row="' + o.condRow + '" data-cond-col="' + o.condCol + '"'
          : ''
      const kdaAttr = selected >= 0 && o.kdaTick && o.rowIdx >= 0 ? ' data-kda-row="' + o.rowIdx + '"' : ''
      const annAttr = selected >= 0 && o.annId ? ' data-ann-id="' + esc(o.annId) + '" class="ann-text"' : ''
      const noteAttr =
        selected >= 0 && o.noteRow >= 0 && o.noteIdx >= 0
          ? ' data-note-row="' + o.noteRow + '" data-note-idx="' + o.noteIdx + '" class="note-drag"'
          : ''
      const inner =
        Array.isArray(o.runs) && o.runs.some((r) => r.italic || r.sup || r.sub)
          ? renderSvgRuns(o.runs, o.size)
          : esc(o.str)
      out +=
        '<text x="' +
        tx +
        '" y="' +
        ty +
        '" text-anchor="' +
        anchor +
        '" font-size="' +
        o.size +
        '"' +
        fontAttr +
        fillAttr +
        boldAttr +
        italicAttr +
        tf +
        rowAttr +
        bandAttr +
        editAttr +
        clAttr +
        grpAttr +
        condAttr +
        kdaAttr +
        annAttr +
        noteAttr +
        '>' +
        inner +
        '</text>'
    }
    if (o.type === 'rect')
      out +=
        '<rect x="' +
        o.x +
        '" y="' +
        o.y +
        '" width="' +
        o.w +
        '" height="' +
        o.h +
        '" rx="' +
        (o.rx || 0) +
        '" fill="' +
        esc(o.fill || '#ffffff') +
        '" stroke="' +
        esc(o.stroke || '#cbd5e1') +
        '" stroke-width="' +
        (o.weight || 0.5) +
        '"' +
        (selected >= 0 && o.annId ? ' data-ann-id="' + esc(o.annId) + '" class="ann-box"' : '') +
        '/>'
    if (o.type === 'line')
      out +=
        '<path stroke="' +
        esc(o.color || 'black') +
        '" stroke-width="' +
        o.weight +
        '" d="M' +
        o.x +
        ' ' +
        o.y +
        ' L' +
        o.X +
        ' ' +
        o.Y +
        '"' +
        (selected >= 0 && o.rowIdx >= 0 ? ' data-row="' + o.rowIdx + '"' : '') +
        '/>'
    if (o.type === 'circle')
      out +=
        '<circle cx="' +
        o.cx +
        '" cy="' +
        o.cy +
        '" r="' +
        o.r +
        '" fill="' +
        esc(o.fill || 'none') +
        '" stroke="' +
        esc(o.stroke || 'black') +
        '" stroke-width="' +
        (o.weight || 0.6) +
        '"/>'
    if (o.type === 'polygon')
      out +=
        '<polygon points="' +
        o.points.map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ') +
        '" fill="' +
        esc(o.fill || 'black') +
        '" stroke="' +
        esc(o.stroke || 'black') +
        '" stroke-width="' +
        (o.weight || 0.4) +
        '"' +
        (selected >= 0 && o.rowIdx >= 0 ? ' data-row="' + o.rowIdx + '"' : '') +
        '/>'
    if (o.type === 'image') {
      if (selected >= 0) {
        out +=
          '<g data-row="' +
          o.i +
          '" data-blot-img="1"><image' +
          rect +
          ' preserveAspectRatio="none" xlink:href="' +
          o.data +
          '"/>'
        if (o.border)
          out += '<rect' + rect + ' stroke="black" stroke-width="' + o.border + '" fill="none"/>'
        if (o.i === selected)
          out += '<rect class="spot"' + rect + ' stroke="#3873ff" stroke-width="0.7" fill="none"/>'
        out += '</g>'
      } else {
        // Export mode: emit image and vector border as flat sibling elements so Illustrator opens them ungrouped
        out += '<image' + rect + ' preserveAspectRatio="none" xlink:href="' + o.data + '"/>'
        if (o.border)
          out += '<rect' + rect + ' stroke="black" stroke-width="' + o.border + '" fill="none"/>'
      }
    }
  }
  // Interactive band drag handles on selected row in Compose preview
  if (selected >= 0 && Array.isArray(sc.bandHandles)) {
    for (const bh of sc.bandHandles) {
      if (bh.rowIdx !== selected) continue
      out +=
        '<circle class="band-handle" style="cursor:ns-resize" data-compose-band="' +
        esc(bh.bandId) +
        '" data-band-part="' +
        (bh.part || 't') +
        '" data-row="' +
        bh.rowIdx +
        '" cx="' +
        bh.x +
        '" cy="' +
        bh.tickY +
        '" r="2.4" fill="#d81b60" stroke="white" stroke-width="0.7"><title>上下拖动调节位置（导出成图时自动隐藏）</title></circle>'
    }
  }
  return out + '</svg>'
}

function addSceneToSlide(ppt, slide, sc, offsetX = 0, offsetY = 0, scaleK = null) {
  const k = scaleK ?? Math.min(1, 3900 / Math.max(sc.width, sc.height))
  const inch = (t) => (k * t) / 72
  for (const o of sc.ops) {
    const x = offsetX + inch(o.x)
    const y = offsetY + inch(o.y)
    if (o.type === 'image') {
      const box = { x, y, w: inch(o.w), h: inch(o.h) }
      slide.addImage({ ...box, data: o.data, objectName: 'Blot ' + (o.i + 1) })
      if (o.border)
        slide.addShape(ppt.ShapeType.rect, {
          ...box,
          fill: { transparency: 100 },
          line: { color: '000000', width: o.border * k },
        })
    }
    if (o.type === 'rect') {
      slide.addShape(ppt.ShapeType.rect, {
        x,
        y,
        w: inch(o.w),
        h: inch(o.h),
        fill: { color: String(o.fill || '#ffffff').replace('#', '') },
        line: { color: String(o.stroke || '#cbd5e1').replace('#', ''), width: (o.weight || 0.5) * k },
      })
    }
    if (o.type === 'line') {
      const x1 = offsetX + inch(o.x)
      const y1 = offsetY + inch(o.y)
      const x2 = offsetX + inch(o.X)
      const y2 = offsetY + inch(o.Y)
      const dx = x2 - x1
      const dy = y2 - y1
      slide.addShape(ppt.ShapeType.line, {
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        w: Math.abs(dx),
        h: Math.abs(dy),
        flipV: (dx >= 0 && dy < 0) || (dx < 0 && dy >= 0),
        line: { color: String(o.color || '#000000').replace('#', ''), width: o.weight * k },
      })
    }
    if (o.type === 'circle') {
      const r = inch(o.r)
      const col = String(o.stroke || '#000000').replace('#', '')
      const fillObj =
        o.fill && o.fill !== 'none'
          ? { color: String(o.fill).replace('#', '') }
          : { transparency: 100 }
      slide.addShape(ppt.ShapeType.ellipse, {
        x: offsetX + inch(o.cx) - r,
        y: offsetY + inch(o.cy) - r,
        w: r * 2,
        h: r * 2,
        fill: fillObj,
        line: { color: col, width: (o.weight || 0.6) * k },
      })
    }
    if (o.type === 'polygon' && o.points.length === 3) {
      const xs = o.points.map((p) => p[0])
      const ys = o.points.map((p) => p[1])
      const minX = Math.min(...xs)
      const maxX = Math.max(...xs)
      const minY = Math.min(...ys)
      const maxY = Math.max(...ys)
      const col = String(o.fill || '#000000').replace('#', '')
      const topPt = o.points.reduce((a, b) => (b[1] < a[1] ? b : a), o.points[0])
      const flipH = Math.abs(topPt[0] - maxX) < Math.abs(topPt[0] - minX)
      slide.addShape(ppt.ShapeType.rtTriangle, {
        x: offsetX + inch(minX),
        y: offsetY + inch(minY),
        w: Math.max(0.02, inch(maxX - minX)),
        h: Math.max(0.02, inch(maxY - minY)),
        flipH,
        fill: { color: col },
        line: { color: col, width: 0.3 },
      })
    }
    if (o.type === 'text') {
      const w = inch(o.w + 4)
      const h = inch(o.size * 1.6)
      const col = String(o.color || '#000000').replace('#', '')
      const runs =
        Array.isArray(o.runs) && o.runs.length
          ? o.runs.map((r) => ({
              text: r.text,
              options: {
                fontFace: sc.font,
                fontSize: o.size * k,
                color: col,
                bold: !!o.bold,
                italic: !!r.italic,
                superscript: !!r.sup,
                subscript: !!r.sub,
              },
            }))
          : o.str
      slide.addText(runs, {
        x: x - w * { center: 0.5, left: 0, right: 1 }[o.align],
        y: y - h / 2,
        w,
        h,
        fontFace: sc.font,
        fontSize: o.size * k,
        align: o.align,
        valign: 'middle',
        margin: 0,
        wrap: false,
        color: col,
        bold: !!o.bold,
        rotate: o.angle ? (360 + o.angle) % 360 : 0,
        objectName: o.plain || o.str,
      })
    }
  }
}

export async function powerpoint(sc) {
  const ppt = new PptxGenJS()
  const k = Math.min(1, 3900 / Math.max(sc.width, sc.height))
  const inch = (t) => (k * t) / 72
  ppt.defineLayout({
    name: 'Panel',
    width: Math.max(1, inch(sc.width)),
    height: Math.max(1, inch(sc.height)),
  })
  ppt.layout = 'Panel'
  ppt.author = 'GelFig'
  const slide = ppt.addSlide()
  addSceneToSlide(ppt, slide, sc, 0, 0, k)
  return ppt.write({ outputType: 'blob', compression: true })
}

export async function powerpointMulti(items) {
  const ppt = new PptxGenJS()
  ppt.layout = 'LAYOUT_16x9'
  ppt.author = 'GelFig'
  const slideW = 10
  const slideH = 5.625
  for (const { name, sc } of items) {
    const slide = ppt.addSlide()
    slide.addText(name || 'Panel', {
      x: 0.3,
      y: 0.15,
      w: 9.4,
      h: 0.35,
      fontSize: 13,
      bold: true,
      color: '192238',
    })
    const availW = slideW - 0.6
    const availH = slideH - 0.8
    const k = Math.min((availW * 72) / sc.width, (availH * 72) / sc.height, 1.5)
    const drawW = (sc.width * k) / 72
    const drawH = (sc.height * k) / 72
    addSceneToSlide(ppt, slide, sc, (slideW - drawW) / 2, 0.55 + (availH - drawH) / 2, k)
  }
  return ppt.write({ outputType: 'blob', compression: true })
}

function isWinAnsi(str) {
  return /^[\x20-\x7e]+$/.test(str)
}

function asciiFallback(str) {
  return String(str)
    .replaceAll('β', 'beta-')
    .replaceAll('α', 'alpha-')
    .replaceAll('γ', 'gamma-')
    .replaceAll('κ', 'kappa')
    .replace(/[^\x20-\x7e]/g, '?')
}

function drawCanvasRichText(ctx, o, fontName, scale = 1) {
  const runs = Array.isArray(o.runs) && o.runs.length ? o.runs : [{ text: o.str }]
  const basePx = o.size * scale
  const makeFont = (r) =>
    (r.italic ? 'italic ' : '') +
    (o.bold ? 'bold ' : '') +
    (r.sup || r.sub ? basePx * 0.72 : basePx) +
    'px ' +
    fontName +
    ', Arial, sans-serif'
  let totalW = 0
  const widths = runs.map((r) => {
    ctx.font = makeFont(r)
    const w = ctx.measureText(r.text).width
    totalW += w
    return w
  })
  let curX = o.align === 'right' ? -totalW : o.align === 'center' ? -totalW / 2 : 0
  ctx.fillStyle = o.color || '#000000'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  runs.forEach((r, idx) => {
    ctx.font = makeFont(r)
    const dy = r.sup ? -basePx * 0.28 : r.sub ? basePx * 0.24 : 0
    ctx.fillText(r.text, curX, dy)
    curX += widths[idx]
  })
}

async function drawRichPdfText(doc, page, o, yCenterPdf, fontName) {
  const scale = 6 * (4 / 3)
  const cv = document.createElement('canvas')
  const ctx = cv.getContext('2d')
  const runs = Array.isArray(o.runs) && o.runs.length ? o.runs : [{ text: o.str }]
  let textW = 0
  for (const r of runs) {
    const px = o.size * scale * (r.sup || r.sub ? 0.72 : 1)
    ctx.font =
      (r.italic ? 'italic ' : '') +
      (o.bold ? 'bold ' : '') +
      px +
      'px ' +
      fontName +
      ', Arial, sans-serif'
    textW += ctx.measureText(r.text).width
  }
  const pad = Math.ceil(o.size * scale * 0.45)
  const rad = ((o.angle || 0) * Math.PI) / 180
  const is90 = Math.abs(o.angle || 0) === 90
  const boxW = is90
    ? Math.ceil(o.size * scale * 2.2)
    : Math.ceil((textW + pad * 2) * (o.angle ? 1.05 : 1))
  const boxH = is90
    ? Math.ceil(textW + pad * 2)
    : o.angle
      ? Math.ceil(textW * Math.abs(Math.sin(rad)) + o.size * scale * 2.2)
      : Math.ceil(o.size * scale * 2.0)
  cv.width = Math.max(8, boxW)
  cv.height = Math.max(8, boxH)
  ctx.save()
  if (is90) {
    ctx.translate(boxW / 2, boxH - pad)
    ctx.rotate(rad)
    drawCanvasRichText(ctx, { ...o, align: 'left' }, fontName, scale)
  } else if (o.angle) {
    ctx.translate(pad, boxH - o.size * scale * 0.85)
    ctx.rotate(rad)
    drawCanvasRichText(ctx, { ...o, align: 'left' }, fontName, scale)
  } else {
    const anchorX = o.align === 'right' ? boxW - pad : o.align === 'center' ? boxW / 2 : pad
    ctx.translate(anchorX, boxH / 2)
    drawCanvasRichText(ctx, o, fontName, scale)
  }
  ctx.restore()
  const png = await doc.embedPng(cv.toDataURL('image/png'))
  const wPt = cv.width / scale
  const hPt = cv.height / scale
  let drawX
  let drawY
  if (is90) {
    drawX = o.x - wPt / 2
    drawY = yCenterPdf - pad / scale
  } else if (o.angle) {
    drawX = o.x - pad / scale
    drawY = yCenterPdf - o.size * 0.85
  } else {
    drawX =
      o.align === 'right'
        ? o.x - wPt + pad / scale
        : o.align === 'center'
          ? o.x - wPt / 2
          : o.x - pad / scale
    drawY = yCenterPdf - hPt / 2
  }
  page.drawImage(png, { x: drawX, y: drawY, width: wPt, height: hPt })
  cv.width = 0
}

async function drawSceneOnPdfPage(doc, page, sc, offsetX = 0, offsetY = 0, scale = 1) {
  const stdFont = await doc.embedFont(
    sc.font === 'Times New Roman' ? StandardFonts.TimesRoman : StandardFonts.Helvetica,
  )
  const boldFont = await doc.embedFont(
    sc.font === 'Times New Roman' ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold,
  )
  const H = sc.height * scale
  const px = (v) => offsetX + v * scale
  const py = (v) => offsetY + (H - v * scale)

  for (const o of sc.ops) {
    if (o.type === 'image') {
      if (o.data) {
        const png = await doc.embedPng(o.data)
        page.drawImage(png, {
          x: px(o.x),
          y: py(o.y + o.h),
          width: o.w * scale,
          height: o.h * scale,
        })
      }
      if (o.border) {
        page.drawRectangle({
          x: px(o.x),
          y: py(o.y + o.h),
          width: o.w * scale,
          height: o.h * scale,
          borderColor: rgb(0, 0, 0),
          borderWidth: o.border * scale,
        })
      }
    } else if (o.type === 'rect') {
      const [fr, fg, fb] = hexToRgb01(o.fill || '#ffffff')
      const [sr, sg, sb] = hexToRgb01(o.stroke || '#cbd5e1')
      page.drawRectangle({
        x: px(o.x),
        y: py(o.y + o.h),
        width: o.w * scale,
        height: o.h * scale,
        color: rgb(fr, fg, fb),
        borderColor: rgb(sr, sg, sb),
        borderWidth: (o.weight || 0.5) * scale,
      })
    } else if (o.type === 'line') {
      const [r, g, b] = hexToRgb01(o.color)
      page.drawLine({
        start: { x: px(o.x), y: py(o.y) },
        end: { x: px(o.X), y: py(o.Y) },
        thickness: o.weight * scale,
        color: rgb(r, g, b),
      })
    } else if (o.type === 'circle') {
      const [sr, sg, sb] = hexToRgb01(o.stroke)
      const opts = {
        x: px(o.cx),
        y: py(o.cy),
        size: o.r * scale,
        borderColor: rgb(sr, sg, sb),
        borderWidth: (o.weight || 0.6) * scale,
      }
      if (o.fill && o.fill !== 'none') {
        const [fr, fg, fb] = hexToRgb01(o.fill)
        opts.color = rgb(fr, fg, fb)
      }
      page.drawCircle(opts)
    } else if (o.type === 'polygon' && o.points.length >= 3) {
      const [fr, fg, fb] = hexToRgb01(o.fill)
      const pts = o.points.map((p) => [px(p[0]), py(p[1])])
      const minX = Math.min(...pts.map((p) => p[0]))
      const maxY = Math.max(...pts.map((p) => p[1]))
      const d =
        'M ' +
        pts.map((p) => (p[0] - minX).toFixed(2) + ' ' + (maxY - p[1]).toFixed(2)).join(' L ') +
        ' Z'
      page.drawSvgPath(d, {
        x: minX,
        y: maxY,
        color: rgb(fr, fg, fb),
        borderColor: rgb(fr, fg, fb),
        borderWidth: (o.weight || 0.4) * scale,
      })
    } else if (o.type === 'text') {
      const yCenter = py(o.y)
      const needsRich = hasRichMarkup(o.str) || !isWinAnsi(o.str) || Boolean(o.angle)
      if (!needsRich) {
        const [r, g, b] = hexToRgb01(o.color)
        const fnt = o.bold ? boldFont : stdFont
        const sz = o.size * scale
        const tw = fnt.widthOfTextAtSize(o.str, sz)
        const tx =
          o.align === 'right'
            ? px(o.x) - tw
            : o.align === 'center'
              ? px(o.x) - tw / 2
              : px(o.x)
        page.drawText(o.str, {
          x: tx,
          y: yCenter - sz * 0.34,
          size: sz,
          font: fnt,
          color: rgb(r, g, b),
        })
      } else if (typeof document !== 'undefined') {
        await drawRichPdfText(
          doc,
          page,
          { ...o, x: px(o.x), size: o.size * scale },
          yCenter,
          sc.font,
        )
      } else {
        const safe = asciiFallback(o.plain || o.str)
        const fnt = o.bold ? boldFont : stdFont
        const sz = o.size * scale
        const tw = fnt.widthOfTextAtSize(safe, sz)
        const tx =
          o.align === 'right'
            ? px(o.x) - tw
            : o.align === 'center'
              ? px(o.x) - tw / 2
              : px(o.x)
        page.drawText(safe, {
          x: tx,
          y: yCenter - sz * 0.34,
          size: sz,
          font: fnt,
          color: rgb(0, 0, 0),
        })
      }
    }
  }
}

export async function panelPdf(sc) {
  const doc = await PDFDocument.create()
  doc.setTitle('GelFig Panel')
  doc.setCreator('GelFig')
  const page = doc.addPage([sc.width, sc.height])
  page.drawRectangle({
    x: 0,
    y: 0,
    width: sc.width,
    height: sc.height,
    color: rgb(1, 1, 1),
  })
  await drawSceneOnPdfPage(doc, page, sc, 0, 0, 1)
  return new Blob([await doc.save()], { type: 'application/pdf' })
}

async function renderSceneCanvas(sc, dpi = 600, transparent = false) {
  const maxDim = 8192
  const rawScale = dpi / 72
  const scale = Math.min(rawScale, maxDim / Math.max(sc.width, sc.height))
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(sc.width * scale))
  cv.height = Math.max(1, Math.round(sc.height * scale))
  const ctx = cv.getContext('2d')
  ctx.scale(scale, scale)
  if (!transparent) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, sc.width, sc.height)
  }

  const loadImg = (src) =>
    new Promise((ok, no) => {
      const im = new Image()
      im.onload = () => ok(im)
      im.onerror = () => no(Error('导出位图时加载条带失败'))
      im.src = src
    })

  for (const o of sc.ops) {
    if (o.type === 'image') {
      if (o.data) {
        const im = await loadImg(o.data)
        ctx.drawImage(im, o.x, o.y, o.w, o.h)
      }
      if (o.border) {
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = o.border
        ctx.strokeRect(o.x, o.y, o.w, o.h)
      }
    } else if (o.type === 'rect') {
      ctx.fillStyle = o.fill || '#ffffff'
      ctx.fillRect(o.x, o.y, o.w, o.h)
      ctx.strokeStyle = o.stroke || '#cbd5e1'
      ctx.lineWidth = o.weight || 0.5
      ctx.strokeRect(o.x, o.y, o.w, o.h)
    } else if (o.type === 'line') {
      ctx.strokeStyle = o.color || '#000000'
      ctx.lineWidth = o.weight
      ctx.beginPath()
      ctx.moveTo(o.x, o.y)
      ctx.lineTo(o.X, o.Y)
      ctx.stroke()
    } else if (o.type === 'circle') {
      ctx.beginPath()
      ctx.arc(o.cx, o.cy, o.r, 0, Math.PI * 2)
      if (o.fill && o.fill !== 'none') {
        ctx.fillStyle = o.fill
        ctx.fill()
      }
      ctx.strokeStyle = o.stroke || '#000000'
      ctx.lineWidth = o.weight || 0.6
      ctx.stroke()
    } else if (o.type === 'polygon' && o.points.length >= 3) {
      ctx.beginPath()
      ctx.moveTo(o.points[0][0], o.points[0][1])
      for (let i = 1; i < o.points.length; i++) ctx.lineTo(o.points[i][0], o.points[i][1])
      ctx.closePath()
      ctx.fillStyle = o.fill || '#000000'
      ctx.fill()
    } else if (o.type === 'text') {
      ctx.save()
      ctx.translate(o.x, o.y)
      if (o.angle) ctx.rotate((o.angle * Math.PI) / 180)
      drawCanvasRichText(ctx, o, sc.font, 1)
      ctx.restore()
    }
  }
  return cv
}

export async function panelPng(sc, dpi = 600, opts = {}) {
  const cv = await renderSceneCanvas(sc, dpi, !!opts?.transparent)
  return await new Promise((ok) => cv.toBlob((b) => ok(b), 'image/png'))
}

// Baseline uncompressed 8-bit RGB TIFF encoder with exact DPI metadata (Cell / PNAS / Science compatible)
export function encodeTiffRgb(rgba, w, h, dpi = 600) {
  const pixelBytes = w * h * 3
  const numEntries = 12
  const ifdOffset = 8
  const ifdSize = 2 + numEntries * 12 + 4
  const extraOffset = ifdOffset + ifdSize
  // Extra data: BitsPerSample (6 bytes: 8,8,8), XResolution (8 bytes), YResolution (8 bytes)
  const bpsOffset = extraOffset
  const xresOffset = bpsOffset + 6
  const yresOffset = xresOffset + 8
  const dataOffset = yresOffset + 8
  const buf = new ArrayBuffer(dataOffset + pixelBytes)
  const dv = new DataView(buf)
  const u8 = new Uint8Array(buf)

  // Header: little-endian 'II', magic 42, IFD offset
  dv.setUint16(0, 0x4949, true)
  dv.setUint16(2, 42, true)
  dv.setUint32(4, ifdOffset, true)

  let pos = ifdOffset
  dv.setUint16(pos, numEntries, true)
  pos += 2
  const entry = (tag, type, count, val) => {
    dv.setUint16(pos, tag, true)
    dv.setUint16(pos + 2, type, true)
    dv.setUint32(pos + 4, count, true)
    if (type === 3 && count === 1) {
      dv.setUint16(pos + 8, val, true)
      dv.setUint16(pos + 10, 0, true)
    } else {
      dv.setUint32(pos + 8, val, true)
    }
    pos += 12
  }
  entry(256, 4, 1, w) // ImageWidth
  entry(257, 4, 1, h) // ImageLength
  entry(258, 3, 3, bpsOffset) // BitsPerSample = 8,8,8
  entry(259, 3, 1, 1) // Compression = None
  entry(262, 3, 1, 2) // PhotometricInterpretation = RGB
  entry(273, 4, 1, dataOffset) // StripOffsets
  entry(277, 3, 1, 3) // SamplesPerPixel = 3
  entry(278, 4, 1, h) // RowsPerStrip
  entry(279, 4, 1, pixelBytes) // StripByteCounts
  entry(282, 5, 1, xresOffset) // XResolution
  entry(283, 5, 1, yresOffset) // YResolution
  entry(296, 3, 1, 2) // ResolutionUnit = inch
  dv.setUint32(pos, 0, true) // Next IFD = 0

  // BitsPerSample
  dv.setUint16(bpsOffset, 8, true)
  dv.setUint16(bpsOffset + 2, 8, true)
  dv.setUint16(bpsOffset + 4, 8, true)
  // X/Y Resolution (rational: dpi / 1)
  const d = Math.max(72, Math.round(dpi || 600))
  dv.setUint32(xresOffset, d, true)
  dv.setUint32(xresOffset + 4, 1, true)
  dv.setUint32(yresOffset, d, true)
  dv.setUint32(yresOffset + 4, 1, true)

  // RGB pixel payload
  let dst = dataOffset
  for (let i = 0; i < w * h * 4; i += 4) {
    u8[dst++] = rgba[i]
    u8[dst++] = rgba[i + 1]
    u8[dst++] = rgba[i + 2]
  }
  return u8
}

// Baseline uncompressed 8-bit grayscale TIFF encoder (lossless, ImageJ/Photoshop/GelFig compatible)
export function encodeTiffGray8(pixels, w, h, dpi = 300) {
  const pixelBytes = w * h
  const numEntries = 12
  const ifdOffset = 8
  const ifdSize = 2 + numEntries * 12 + 4
  const xresOffset = ifdOffset + ifdSize
  const yresOffset = xresOffset + 8
  const dataOffset = yresOffset + 8
  const buf = new ArrayBuffer(dataOffset + pixelBytes)
  const dv = new DataView(buf)
  const u8 = new Uint8Array(buf)

  dv.setUint16(0, 0x4949, true)
  dv.setUint16(2, 42, true)
  dv.setUint32(4, ifdOffset, true)

  let pos = ifdOffset
  dv.setUint16(pos, numEntries, true)
  pos += 2
  const entry = (tag, type, count, val) => {
    dv.setUint16(pos, tag, true)
    dv.setUint16(pos + 2, type, true)
    dv.setUint32(pos + 4, count, true)
    if (type === 3 && count === 1) {
      dv.setUint16(pos + 8, val, true)
      dv.setUint16(pos + 10, 0, true)
    } else {
      dv.setUint32(pos + 8, val, true)
    }
    pos += 12
  }
  entry(256, 4, 1, w) // ImageWidth
  entry(257, 4, 1, h) // ImageLength
  entry(258, 3, 1, 8) // BitsPerSample = 8
  entry(259, 3, 1, 1) // Compression = None
  entry(262, 3, 1, 1) // PhotometricInterpretation = BlackIsZero
  entry(273, 4, 1, dataOffset) // StripOffsets
  entry(277, 3, 1, 1) // SamplesPerPixel = 1
  entry(278, 4, 1, h) // RowsPerStrip
  entry(279, 4, 1, pixelBytes) // StripByteCounts
  entry(282, 5, 1, xresOffset) // XResolution
  entry(283, 5, 1, yresOffset) // YResolution
  entry(296, 3, 1, 2) // ResolutionUnit = inch
  dv.setUint32(pos, 0, true)

  const d = Math.max(72, Math.round(dpi || 300))
  dv.setUint32(xresOffset, d, true)
  dv.setUint32(xresOffset + 4, 1, true)
  dv.setUint32(yresOffset, d, true)
  dv.setUint32(yresOffset + 4, 1, true)

  u8.set(pixels.subarray ? pixels.subarray(0, pixelBytes) : pixels, dataOffset)
  return u8
}

export async function panelTiff(sc, dpi = 600) {
  const cv = await renderSceneCanvas(sc, dpi, false)
  const ctx = cv.getContext('2d')
  const imgData = ctx.getImageData(0, 0, cv.width, cv.height)
  const bytes = encodeTiffRgb(imgData.data, cv.width, cv.height, dpi)
  return new Blob([bytes], { type: 'image/tiff' })
}

async function caption(doc, page, text, y, max = 540, bold = false, sizePx = 10, x = 28) {
  if (typeof document === 'undefined') {
    page.drawText(asciiFallback(text), { x, y, size: sizePx * 0.9 })
    return
  }
  const cv = document.createElement('canvas')
  cv.width = Math.ceil(max * 4)
  cv.height = Math.ceil(sizePx * 6.4)
  const ctx = cv.getContext('2d')
  ctx.scale(4, 4)
  ctx.font = (bold ? 'bold ' : '') + sizePx + 'px -apple-system, Arial, sans-serif'
  ctx.fillStyle = '#192238'
  ctx.fillText(text, 0, sizePx * 1.15, max)
  page.drawImage(await doc.embedPng(cv.toDataURL()), {
    x,
    y,
    width: max,
    height: (cv.height / 4) * 1,
  })
  cv.width = 0
}

// Wrap a paragraph (supporting explicit \n, CJK characters, and ASCII words) into lines that fit maxW
export function wrapTextLines(text, maxW, measureFn, firstLineMaxW = maxW) {
  const limit0 = Math.max(10, firstLineMaxW)
  const limitN = Math.max(10, maxW)
  const paras = String(text || '').split(/\r?\n/)
  const out = []
  for (const para of paras) {
    if (!para) {
      out.push('')
      continue
    }
    const tokens = para.match(/[A-Za-z0-9._/%+\-]+|\s+|./g) || [para]
    let cur = ''
    const curLimit = () => (out.length === 0 ? limit0 : limitN)
    for (const tok of tokens) {
      const lim = curLimit()
      if (!cur) {
        const trimmed = tok.trimStart()
        if (!trimmed) continue
        if (measureFn(trimmed) <= lim) {
          cur = trimmed
        } else {
          // Single token wider than maxW: split by character
          let chunk = ''
          for (const ch of trimmed) {
            if (chunk && measureFn(chunk + ch) > curLimit()) {
              out.push(chunk)
              chunk = ch
            } else {
              chunk += ch
            }
          }
          cur = chunk
        }
      } else if (measureFn(cur + tok) <= lim) {
        cur += tok
      } else {
        out.push(cur.trimEnd())
        const nextTok = tok.trimStart()
        if (!nextTok) {
          cur = ''
        } else if (measureFn(nextTok) <= curLimit()) {
          cur = nextTok
        } else {
          let chunk = ''
          for (const ch of nextTok) {
            if (chunk && measureFn(chunk + ch) > curLimit()) {
              out.push(chunk)
              chunk = ch
            } else {
              chunk += ch
            }
          }
          cur = chunk
        }
      }
    }
    if (cur) out.push(cur.trimEnd())
  }
  return out.length ? out : ['']
}

async function captionWrapped(
  doc,
  page,
  text,
  topY,
  max = 540,
  bold = false,
  sizePx = 9.5,
  x = 28,
  prefixBold = '',
) {
  const lineH = sizePx * 1.48
  if (typeof document === 'undefined') {
    const estMeasure = (s) => {
      let w = 0
      for (const ch of String(s || '')) w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? sizePx : sizePx * 0.56
      return w
    }
    const prefixW = prefixBold ? estMeasure(prefixBold) : 0
    const lines = wrapTextLines(text, max, estMeasure, Math.max(40, max - prefixW))
    const blockH = lines.length * lineH + sizePx * 0.25
    lines.forEach((ln, li) => {
      const full = li === 0 && prefixBold ? prefixBold + ln : ln
      page.drawText(asciiFallback(full), { x, y: topY - (li + 1) * lineH + sizePx * 0.3, size: sizePx * 0.9 })
    })
    return blockH
  }
  const fontFamily = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif'
  const regularFont = (bold ? 'bold ' : '') + sizePx + 'px ' + fontFamily
  const boldFont = 'bold ' + sizePx + 'px ' + fontFamily
  const mCv = document.createElement('canvas')
  const mCtx = mCv.getContext('2d')
  let prefixW = 0
  if (prefixBold) {
    mCtx.font = boldFont
    prefixW = mCtx.measureText(prefixBold).width
  }
  mCtx.font = regularFont
  const measureFn = (s) => mCtx.measureText(s).width
  const firstMax = prefixBold ? Math.max(40, max - prefixW) : max
  const lines = wrapTextLines(text, max, measureFn, firstMax)
  mCv.width = 0

  const blockH = lines.length * lineH + sizePx * 0.25
  const cv = document.createElement('canvas')
  cv.width = Math.ceil(max * 4)
  cv.height = Math.ceil(blockH * 4)
  const ctx = cv.getContext('2d')
  ctx.scale(4, 4)
  ctx.fillStyle = '#192238'
  lines.forEach((ln, li) => {
    const by = li * lineH + sizePx * 1.08
    if (li === 0 && prefixBold) {
      ctx.font = boldFont
      ctx.fillText(prefixBold, 0, by)
      ctx.font = regularFont
      ctx.fillText(ln, prefixW, by)
    } else {
      ctx.font = regularFont
      ctx.fillText(ln, 0, by)
    }
  })
  page.drawImage(await doc.embedPng(cv.toDataURL()), {
    x,
    y: topY - blockH,
    width: max,
    height: blockH,
  })
  cv.width = 0
  return blockH
}

// Compute membrane-focused view box (keeps all 4 membrane edges + Marker ladder + crop box + padding,
// trimming only the vast black empty camera background around the membrane).
export function computeMembraneViewBox(r, imgW, imgH) {
  const b = r.box || { x: 0, y: 0, w: imgW, h: imgH }
  const mb = r.membraneBounds
  let x1, y1, x2, y2
  if (mb && Number.isFinite(mb.x1) && Number.isFinite(mb.x2) && mb.x2 > mb.x1) {
    x1 = Math.min(mb.x1, b.x)
    x2 = Math.max(mb.x2, b.x + b.w)
    y1 = Math.min(mb.y1, b.y)
    y2 = Math.max(mb.y2, b.y + b.h)
  } else {
    x1 = Math.max(0, b.x - b.w * 0.35)
    x2 = Math.min(imgW, b.x + b.w * 1.35)
    y1 = Math.max(0, b.y - b.h * 0.8)
    y2 = Math.min(imgH, b.y + b.h * 1.8)
  }
  // Include all confirmed markers (in leveled coords)
  for (const mk of r.markers || []) {
    if (!mk.confirmed) continue
    const lp = forwardPoint({ x: mk.x, y: mk.y }, r.leveling)
    x1 = Math.min(x1, lp.x - 30)
    x2 = Math.max(x2, lp.x + 30)
    y1 = Math.min(y1, lp.y - 24)
    y2 = Math.max(y2, lp.y + 24)
  }
  const padX = Math.max(16, Math.round((x2 - x1) * 0.035))
  const padY = Math.max(20, Math.round((y2 - y1) * 0.09))
  const rx = Math.max(0, Math.round(x1 - padX))
  const ry = Math.max(0, Math.round(y1 - padY))
  const rx2 = Math.min(imgW, Math.round(x2 + padX))
  const ry2 = Math.min(imgH, Math.round(y2 + padY))
  return {
    x: rx,
    y: ry,
    w: Math.max(40, rx2 - rx),
    h: Math.max(40, ry2 - ry),
  }
}

export function methodsAntibodyText(panels, antibodies = []) {
  return methodsSummaryText(panels, antibodies)
}

// Publication-ready English Methods & Figure Legend summary
export function methodsSummaryText(panels, antibodies = []) {
  const abById = new Map((antibodies || []).map((a) => [a.id, a]))
  const usedAbs = new Map()
  const procNotes = []
  let hasRotation = false
  let hasLinearAdjust = false
  let hasSplice = false
  let hasQuant = false

  for (const p of panels || []) {
    for (const r of p.rows || []) {
      if (r.antibodyId && abById.has(r.antibodyId)) usedAbs.set(r.antibodyId, abById.get(r.antibodyId))
      if (isLeveled(r.leveling)) hasRotation = true
      if (isDisplayAdjusted(r.adjust)) hasLinearAdjust = true
      if (Array.isArray(r.splices) && r.splices.length) hasSplice = true
      if (Array.isArray(r.quantValues) && r.quantValues.length) hasQuant = true
    }
  }

  const lines = ['=== Immunoblotting Methods & Image Integrity Summary (GelFig) ===', '']

  const p0 = (panels || []).find((p) => p.labNotes && Object.values(p.labNotes).some(Boolean))
  if (p0 && p0.labNotes) {
    const ln = p0.labNotes
    const parts = []
    if (ln.cellLine || p0.cellLine)
      parts.push(
        'Cells: ' +
          (ln.cellLine || richTextPlain(p0.cellLine)) +
          (ln.genotype ? ' (' + ln.genotype + ')' : '') +
          '.',
      )
    if (ln.plating) parts.push('Seeding: ' + ln.plating + '.')
    if (ln.stimulation) parts.push('Treatment: ' + ln.stimulation + '.')
    if (ln.harvesting) parts.push('Sample preparation: ' + ln.harvesting + '.')
    if (ln.gelSpec || ln.loading)
      parts.push('SDS-PAGE: ' + [ln.gelSpec, ln.loading].filter(Boolean).join(', ') + '.')
    if (ln.transfer || ln.incubation)
      parts.push(
        'Transfer & immunoblotting: ' + [ln.transfer, ln.incubation].filter(Boolean).join('; ') + '.',
      )
    if (parts.length) {
      lines.push('Experimental Procedure:')
      lines.push(parts.join(' '))
      lines.push('')
    }
  }

  lines.push('Antibodies Used:')
  if (!usedAbs.size) {
    lines.push(
      '- (No antibody entries linked yet. Link antibodies in the Antibody Library to auto-populate.)',
    )
  } else {
    for (const ab of usedAbs.values()) {
      const bits = [
        ab.protein,
        ab.brand || '',
        ab.catalog ? 'Cat# ' + ab.catalog : '',
        ab.host ? ab.host + ' host' : '',
        ab.reactivity ? 'reactivity: ' + ab.reactivity : '',
        ab.clone ? 'clone ' + ab.clone : '',
        ab.dilution ? 'dilution ' + ab.dilution : '',
        ab.diluent ? 'in ' + ab.diluent : '',
        ab.mw ? '~' + ab.mw + ' kDa' : '',
      ].filter(Boolean)
      lines.push('- ' + bits.join(', '))
    }
  }
  lines.push('')

  lines.push('Image Processing & Integrity Statement:')
  procNotes.push(
    'Raw 8-bit chemiluminescence (ECL) and colorimetric/merged marker TIFF images were assembled locally in GelFig without local retouching, cloning, or AI modification.',
  )
  if (hasRotation) {
    procNotes.push(
      'Slight membrane tilt was corrected by uniform rigid bilinear rotation applied identically to paired ECL and Merge frames.',
    )
  }
  if (hasLinearAdjust) {
    procNotes.push(
      'Uniform linear brightness/contrast adjustment (and/or grayscale inversion) was applied equally across the entire image including all lanes and controls without obscuring background.',
    )
  }
  if (hasSplice) {
    procNotes.push(
      'Non-contiguous lanes from the same membrane are explicitly demarcated by vertical dividing lines.',
    )
  }
  if (hasQuant) {
    procNotes.push(
      'Densitometry was performed strictly on raw unadjusted pixel intensities with local top/bottom background subtraction.',
    )
  }
  procNotes.push(
    'Uncropped original membranes with molecular weight markers and crop boundaries are provided in Source Data.',
  )
  lines.push(procNotes.join(' '))
  return lines.join('\n')
}

export async function labReportPdf(panel, sc, antibodies = []) {
  const doc = await PDFDocument.create()
  doc.setTitle((panel.name || 'Panel') + ' - Lab Report')
  doc.setCreator('GelFig')
  const page = doc.addPage([596, 842])
  page.drawRectangle({ x: 0, y: 0, width: 596, height: 842, color: rgb(1, 1, 1) })

  const ln = panel.labNotes || {}
  const title =
    (panel.name || 'Panel A') +
    (panel.cellLine ? '  ·  ' + richTextPlain(panel.cellLine) : '') +
    (ln.date ? '  (' + ln.date + ')' : '')
  let curPage = page
  let curY = 816
  const titleH = await captionWrapped(doc, curPage, title, curY, 540, true, 13, 28)
  curY -= titleH + 5
  curPage.drawLine({
    start: { x: 28, y: curY },
    end: { x: 568, y: curY },
    thickness: 0.8,
    color: rgb(0.2, 0.38, 0.92),
  })
  curY -= 12

  const ensureSpace = (minY = 85) => {
    if (curY < minY) {
      curPage = doc.addPage([596, 842])
      curPage.drawRectangle({ x: 0, y: 0, width: 596, height: 842, color: rgb(1, 1, 1) })
      curY = 812
    }
  }

  let fields = []
  if (Array.isArray(ln._schema) && ln._schema.length) {
    for (const sec of ln._schema) {
      if (!sec || !Array.isArray(sec.fields)) continue
      if (sec.layout === 'grid4') {
        const parts = sec.fields
          .map((f) => {
            const v = f.id === 'cellLine' ? ln.cellLine || richTextPlain(panel.cellLine) : ln[f.id]
            return v && String(v).trim() ? f.label + ' ' + String(v).trim() : ''
          })
          .filter(Boolean)
        if (parts.length) {
          const secName = String(sec.title || '基本信息').replace(/^[①②③④⑤⑥⑦⑧⑨⑩\d\.\s]+/, '').trim()
          fields.push([secName || '基本信息', parts.join(' · ')])
        }
      } else {
        for (const f of sec.fields) {
          const v = f.id === 'cellLine' ? ln.cellLine || richTextPlain(panel.cellLine) : ln[f.id]
          if (v && String(v).trim()) fields.push([f.label, String(v).trim()])
        }
      }
    }
  } else {
    fields = [
      ['实验日期 / 实验人', [ln.date, ln.operator].filter(Boolean).join(' · ')],
      [
        '细胞系 / 基因型',
        [ln.cellLine || richTextPlain(panel.cellLine), ln.genotype].filter(Boolean).join(' · '),
      ],
      ['铺板 / 铺皿情况', ln.plating],
      ['刺激与处理条件', ln.stimulation],
      ['收样 / 裂解与浓缩', ln.harvesting],
      ['凝胶与上样', [ln.gelSpec, ln.loading].filter(Boolean).join(' · ')],
      ['转膜与抗体孵育', [ln.transfer, ln.incubation].filter(Boolean).join(' · ')],
      ['实验备注', ln.notes],
    ].filter(([, v]) => v && String(v).trim())
  }

  if (!fields.length) {
    const h = await captionWrapped(
      doc,
      curPage,
      '（未填写实验详情，可在组图工具栏「实验详情」中补充）',
      curY,
      540,
      false,
      9.5,
      28,
    )
    curY -= h + 4
  } else {
    for (const [k, v] of fields) {
      ensureSpace(90)
      const h = await captionWrapped(doc, curPage, v, curY, 540, false, 9.5, 28, k + '：')
      curY -= h + 3.5
    }
  }

  const abById = new Map((antibodies || []).map((a) => [a.id, a]))
  const usedAbs = []
  const seen = new Set()
  for (const r of panel.rows || []) {
    if (r.antibodyId && abById.has(r.antibodyId) && !seen.has(r.antibodyId)) {
      seen.add(r.antibodyId)
      usedAbs.push(abById.get(r.antibodyId))
    }
  }
  if (usedAbs.length) {
    curY -= 4
    ensureSpace(80)
    const abHeadH = await captionWrapped(doc, curPage, '本次实验所用抗体：', curY, 540, true, 9.5, 28)
    curY -= abHeadH + 2
    for (const ab of usedAbs.slice(0, 12)) {
      ensureSpace(65)
      const desc = [
        ab.protein,
        ab.brand,
        ab.catalog ? 'Cat#' + ab.catalog : '',
        ab.host,
        ab.dilution,
      ]
        .filter(Boolean)
        .join(' · ')
      const h = await captionWrapped(doc, curPage, '• ' + desc, curY, 540, false, 9, 28)
      curY -= h + 1.5
    }
  }

  if (curY < 240) {
    curPage = doc.addPage([596, 842])
    curPage.drawRectangle({ x: 0, y: 0, width: 596, height: 842, color: rgb(1, 1, 1) })
    curY = 812
  } else {
    curY -= 6
    curPage.drawLine({
      start: { x: 28, y: curY },
      end: { x: 568, y: curY },
      thickness: 0.5,
      color: rgb(0.84, 0.87, 0.91),
    })
  }
  const availH = Math.max(120, curY - 40)
  const availW = 540
  const scale = Math.min(availW / sc.width, availH / sc.height, 1.8)
  const drawW = sc.width * scale
  const drawH = sc.height * scale
  const ox = 28 + (availW - drawW) / 2
  const oy = curY - 12 - drawH
  await drawSceneOnPdfPage(doc, curPage, sc, ox, oy, scale)

  return new Blob([await doc.save()], { type: 'application/pdf' })
}

// Nature Portfolio Recommended Source Data PDF:
// Landscape overview page: Left = final Panel, Right = uncropped membrane strips (Merge preferred)
// in exact top-to-bottom row order with "IB: <protein>", kDa markers on the left, and red crop box.
// Optional full-frame SHA-256 appendix pages follow.
export async function sourcesNature(panel, sc, lookup, load, progress, opts = false) {
  const includeAppendix = typeof opts === 'boolean' ? opts : !!opts?.includeAppendix
  const showExposure = typeof opts === 'object' && opts ? !!opts.showExposure : false
  const figLabel = (typeof opts === 'object' && opts && String(opts.figureLabel || '').trim()) || panel.name || 'Panel A'
  const doc = await PDFDocument.create()
  doc.setTitle(figLabel + ' - Source Data (Nature Style)')
  doc.setCreator('GelFig')
  const stdFont = await doc.embedFont(StandardFonts.Helvetica)
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold)

  const rows = panel.rows || []
  const maxPerPage = 6
  const totalOverviewPages = Math.max(1, Math.ceil(rows.length / maxPerPage))

  for (let pg = 0; pg < totalOverviewPages; pg++) {
    const page = doc.addPage([842, 596])
    page.drawRectangle({ x: 0, y: 0, width: 842, height: 596, color: rgb(1, 1, 1) })

    const headerTitle =
      'Source Data  —  ' +
      figLabel +
      (panel.cellLine ? '  (' + richTextPlain(panel.cellLine) + ')' : '') +
      (totalOverviewPages > 1 ? '   [' + (pg + 1) + '/' + totalOverviewPages + ']' : '')
    await caption(doc, page, headerTitle, 562, 780, true, 12, 26)
    page.drawLine({
      start: { x: 26, y: 556 },
      end: { x: 816, y: 556 },
      thickness: 0.7,
      color: rgb(0.82, 0.85, 0.9),
    })

    // Left column: Final composed Panel
    const leftX = 26
    const leftW = 338
    const availH = 492
    const pScale = Math.min(leftW / sc.width, availH / sc.height, 1.45)
    const pDrawW = sc.width * pScale
    const pDrawH = sc.height * pScale
    await drawSceneOnPdfPage(
      doc,
      page,
      sc,
      leftX + (leftW - pDrawW) / 2,
      54 + (availH - pDrawH) / 2,
      pScale,
    )
    page.drawText('Final Figure Panel', {
      x: leftX,
      y: 542,
      size: 8.5,
      font: boldFont,
      color: rgb(0.35, 0.4, 0.48),
    })

    // Vertical divider
    page.drawLine({
      start: { x: 376, y: 42 },
      end: { x: 376, y: 548 },
      thickness: 0.5,
      color: rgb(0.88, 0.9, 0.94),
    })

    // Right column: Uncropped membranes in exact Panel order
    const rightX = 390
    const labelColW = 104
    const rightKdaPad = 34
    const imgX = rightX + labelColW
    const imgMaxW = 816 - imgX - rightKdaPad
    page.drawText('Uncropped Source Membranes (same order as figure; red box = cropped region)', {
      x: rightX,
      y: 542,
      size: 8.5,
      font: boldFont,
      color: rgb(0.35, 0.4, 0.48),
    })

    const slice = rows.slice(pg * maxPerPage, (pg + 1) * maxPerPage)
    const slotH = Math.min(110, (availH - 12) / Math.max(1, slice.length))
    let curTop = 532

    for (let idx = 0; idx < slice.length; idx++) {
      const r = slice[idx]
      const globalIdx = pg * maxPerPage + idx
      progress('生成 Nature 对照页条带 ' + (globalIdx + 1) + ' / ' + rows.length)
      const f = lookup(r.merge || r.raw)
      if (!f) {
        curTop -= slotH
        continue
      }
      const img = await load(f)
      const viewBox = computeMembraneViewBox(r, f.w, f.h)
      const pngUrl = raster(img, viewBox, 1400, r.leveling, f.merge ? 28 : 255, r.adjust)
      const embedded = await doc.embedPng(pngUrl)

      const maxStripH = slotH - 12
      const sScale = Math.min(imgMaxW / viewBox.w, maxStripH / viewBox.h)
      const drawW = viewBox.w * sScale
      const drawH = viewBox.h * sScale
      const stripY = curTop - drawH - (maxStripH - drawH) / 2

      page.drawImage(embedded, { x: imgX, y: stripY, width: drawW, height: drawH })
      page.drawRectangle({
        x: imgX,
        y: stripY,
        width: drawW,
        height: drawH,
        borderColor: rgb(0.75, 0.78, 0.84),
        borderWidth: 0.4,
      })

      // Draw red crop box inside membrane strip
      const rx = imgX + (r.box.x - viewBox.x) * sScale
      const ry = stripY + drawH - (r.box.y + r.box.h - viewBox.y) * sScale
      const rw = r.box.w * sScale
      const rh = r.box.h * sScale
      page.drawRectangle({
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        borderColor: rgb(0.9, 0.14, 0.14),
        borderWidth: 1.0,
      })

      // Left label: "IB: <protein>" (or multi-band names) + group + exposure
      const bandNames =
        Array.isArray(r.bands) && r.bands.length >= 2
          ? r.bands.map((b) => richTextPlain(b.name)).join(' / ')
          : richTextPlain(r.label)
      const ibTitle = 'IB: ' + bandNames
      await caption(doc, page, ibTitle, stripY + drawH / 2 + 2, labelColW - 24, true, 8.5, rightX)
      const metaSub = showExposure
        ? [
            r.group || '',
            f.exposure || '',
            isLeveled(r.leveling)
              ? r.leveling.rot180
                ? Math.abs(r.leveling.angleDeg || 0) < 1e-4
                  ? '180°'
                  : '180° + ' + r.leveling.angleDeg.toFixed(1) + '°'
                : r.leveling.angleDeg.toFixed(1) + '°'
              : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : r.group || ''
      if (metaSub) {
        await caption(doc, page, metaSub, stripY + drawH / 2 - 11, labelColW - 24, false, 7, rightX)
      }

      // Draw measured kDa labels aligned horizontally right beside the marker side (left or right)
      const confirmedMks = (r.markers || [])
        .filter((mk) => mk.confirmed)
        .map((mk) => {
          const lp = forwardPoint({ x: mk.x, y: mk.y }, r.leveling)
          const t = (lp.y - viewBox.y) / viewBox.h
          return { kda: mk.kda, t, lx: lp.x, label: '~' + formatKDa(mk.kda) }
        })
        .filter((mk) => mk.t >= -0.05 && mk.t <= 1.05)
      if (confirmedMks.length) {
        const uniq = []
        const seenK = new Set()
        for (const mk of confirmedMks) {
          if (!seenK.has(mk.kda)) {
            seenK.add(mk.kda)
            uniq.push(mk)
          }
        }
        const avgLx = uniq.reduce((acc, m) => acc + m.lx, 0) / uniq.length
        const onRight = avgLx > viewBox.x + viewBox.w * 0.5
        const placed = resolveTickLabelPositions(uniq, 0, drawH, 7.5)
        if (onRight) {
          const edgeX = imgX + drawW
          if (idx === 0) {
            page.drawText('kDa', {
              x: edgeX + 4.5,
              y: stripY + drawH + 2,
              size: 6.5,
              font: boldFont,
              color: rgb(0.2, 0.24, 0.3),
            })
          }
          for (const pm of placed) {
            const py = stripY + drawH - pm.labelY
            const ty = stripY + drawH - pm.tickY
            page.drawLine({
              start: { x: edgeX, y: ty },
              end: { x: edgeX + 3.5, y: ty },
              thickness: 0.7,
              color: rgb(0.85, 0.11, 0.38),
            })
            page.drawText(pm.label, {
              x: edgeX + 5,
              y: py - 2.2,
              size: 6.5,
              font: stdFont,
              color: rgb(0.15, 0.18, 0.24),
            })
          }
        } else {
          if (idx === 0) {
            page.drawText('kDa', {
              x: imgX - 22,
              y: stripY + drawH + 2,
              size: 6.5,
              font: boldFont,
              color: rgb(0.2, 0.24, 0.3),
            })
          }
          for (const pm of placed) {
            const py = stripY + drawH - pm.labelY
            const ty = stripY + drawH - pm.tickY
            page.drawLine({
              start: { x: imgX - 3.5, y: ty },
              end: { x: imgX, y: ty },
              thickness: 0.7,
              color: rgb(0.85, 0.11, 0.38),
            })
            const tw = stdFont.widthOfTextAtSize(pm.label, 6.5)
            page.drawText(pm.label, {
              x: imgX - 5 - tw,
              y: py - 2.2,
              size: 6.5,
              font: stdFont,
              color: rgb(0.15, 0.18, 0.24),
            })
          }
        }
      }

      curTop -= slotH
    }

  }

  if (includeAppendix) {
    const appendixBlob = await sources(panel, lookup, load, progress)
    const appendixDoc = await PDFDocument.load(await appendixBlob.arrayBuffer())
    const copied = await doc.copyPages(appendixDoc, appendixDoc.getPageIndices())
    copied.forEach((p) => doc.addPage(p))
  }

  return new Blob([await doc.save()], { type: 'application/pdf' })
}

export async function sources(s, lookup, load, progress) {
  const doc = await PDFDocument.create()
  const used = new Map()
  s.rows.forEach((r, i) => {
    for (const id of [r.raw, r.merge].filter(Boolean)) {
      if (!used.has(id)) used.set(id, [])
      used.get(id).push({ r, i })
    }
  })
  let pageNum = 0
  for (const [id, items] of used) {
    progress('生成原始全画幅审计页 ' + ++pageNum + ' / ' + used.size)
    const f = lookup(id)
    if (!f) continue
    const image = await doc.embedPng(raster(await load(f)))
    for (let batch = 0; batch < items.length; batch += 6) {
      const page = doc.addPage([596, 842])
      page.drawText(
        'GelFig   /   ' + (f.merge ? 'Merge' : 'ECL') + '    ' + pageNum + ' of ' + used.size,
        { x: 28, y: 802, size: 15 },
      )
      await caption(doc, page, f.path + f.file.name, 772)
      page.drawText('SHA-256  ' + f.hash, { x: 28, y: 760, size: 8 })
      const scale = Math.min(540 / f.w, 480 / f.h)
      const width = f.w * scale
      const height = f.h * scale
      const x = (596 - width) / 2
      const y = 510 - height / 2
      page.drawImage(image, { x, y, width, height })

      const toPdf = (pt) => ({
        x: x + pt.x * scale,
        y: y + (f.h - pt.y) * scale,
      })

      let lineY = 236
      for (const { r, i } of items.slice(batch, batch + 6)) {
        const b = r.box
        const poly = cropBoxToOrigPolygon(b, r.leveling).map(toPdf)
        for (let e = 0; e < 4; e++) {
          const p0 = poly[e]
          const p1 = poly[(e + 1) % 4]
          page.drawLine({
            start: p0,
            end: p1,
            thickness: 0.9,
            color: rgb(0.88, 0.14, 0.12),
          })
        }
        if (f.merge && Array.isArray(r.markers)) {
          for (const mk of r.markers) {
            if (!mk.confirmed) continue
            const mp = toPdf({ x: mk.x, y: mk.y })
            page.drawCircle({
              x: mp.x,
              y: mp.y,
              size: 2.3,
              borderColor: rgb(0.85, 0.11, 0.38),
              borderWidth: 0.9,
            })
            page.drawText(formatKDa(mk.kda) + 'k', {
              x: mp.x + 3.8,
              y: mp.y - 2.5,
              size: 6.5,
              color: rgb(0.85, 0.11, 0.38),
            })
          }
        }

        const levNote = isLeveled(r.leveling)
          ? r.leveling.rot180
            ? Math.abs(r.leveling.angleDeg || 0) < 1e-4
              ? 'rot 180° (exact)'
              : 'rot 180° + ' + r.leveling.angleDeg.toFixed(2) + '° (bilinear)'
            : 'rot ' + r.leveling.angleDeg.toFixed(2) + '° (bilinear)'
          : 'rot 0° (exact)'
        const adjNote = isDisplayAdjusted(r.adjust) ? ' · ' + describeDisplayAdjust(r.adjust) : ''
        const confirmedKdas = (r.markers || [])
          .filter((mk) => mk.confirmed)
          .map((mk) => formatKDa(mk.kda))
          .join('/')
        const mkText = confirmedKdas
          ? 'Markers: ' + confirmedKdas + ' kDa'
          : r.legacyUnverified && r.legacyMw
            ? 'Legacy: ' + r.legacyMw + ' kDa (unverified)'
            : ''
        const mwSummary = formatTargetKDaList(r)
        const bandText =
          Array.isArray(r.bands) && r.bands.length >= 2
            ? r.bands
                .map((bd) => richTextPlain(bd.name) + (bd.kda ? ' ' + bd.kda + 'k' : ''))
                .join(' / ')
            : richTextPlain(r.label) + (mwSummary ? ' (' + mwSummary + ' kDa)' : '')
        await caption(
          doc,
          page,
          'Row ' +
            (i + 1) +
            '  ' +
            (r.group ? r.group + ' / ' : '') +
            bandText +
            '  ' +
            f.exposure +
            '  ' +
            levNote +
            adjNote +
            '  ' +
            mkText,
          lineY,
        )
        await caption(
          doc,
          page,
          '    crop(x,y,w,h)=' +
            [b.x, b.y, b.w, b.h].join(',') +
            ' px   source=' +
            (r.boxSource === 'auto' ? 'auto-verified' : 'manual') +
            (Array.isArray(r.splices) && r.splices.length
              ? '   spliced-after-lane=' + r.splices.join(',')
              : ''),
          lineY - 13,
        )
        lineY -= 30
      }
      page.drawText(
        'Unrotated full frame from imported TIFF. Red outlines show inverse-mapped panel crops. Magenta dots show confirmed Markers.',
        { x: 28, y: 28, size: 8.2 },
      )
    }
  }
  const page = doc.addPage([596, 842])
  page.drawText('Lane annotations   /   left to right', { x: 28, y: 802, size: 15 })
  const conds = (s.conditions || []).map((c) => normCond(c, s.count))
  conds.length || page.drawText('No annotations entered.', { x: 28, y: 770, size: 11 })
  for (let i = 0; i < s.count; i++)
    await caption(
      doc,
      page,
      i +
        1 +
        '   ' +
        conds
          .map((c) => richTextPlain(c.title) + '  ' + (richTextPlain(c.cells[i]) || '-'))
          .join('     |     '),
      770 - i * 23,
    )
  return new Blob([await doc.save()], { type: 'application/pdf' })
}

// One-click submission ZIP package: SVG + Panel PDF + Nature-style Source Data PDF + Methods/Antibodies TXT
export async function submissionZip(panel, sc, lookup, load, antibodies, progress) {
  const base = (panel.name || 'Panel').replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
  progress('打包 SVG 与矢量 Panel PDF…')
  const svgBytes = strToU8(svg(sc))
  const pdfBlob = await panelPdf(sc)
  const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer())
  const srcBlob = await sourcesNature(panel, sc, lookup, load, progress, {
    includeAppendix: true,
    showExposure: false,
  })
  const srcBytes = new Uint8Array(await srcBlob.arrayBuffer())
  const abTxt = strToU8(methodsSummaryText([panel], antibodies))
  progress('压缩投稿 ZIP 包…')
  const zipped = zipSync({
    [base + '.svg']: svgBytes,
    [base + '_Panel.pdf']: pdfBytes,
    [base + '_SourceData_Nature.pdf']: srcBytes,
    [base + '_Methods_Antibodies.txt']: abTxt,
  })
  return new Blob([zipped], { type: 'application/zip' })
}


// Multi-page Lab-Meeting Progress Report PDF from selected Archive Library entries
export async function archiveReportPdf(entries, reportTitle = 'WB Progress Report') {
  const doc = await PDFDocument.create()
  doc.setTitle(reportTitle)
  doc.setCreator('GelFig')

  const list = Array.isArray(entries) ? entries : []
  const perPage = 2
  const totalPages = Math.max(1, Math.ceil(list.length / perPage))

  for (let pg = 0; pg < totalPages; pg++) {
    const page = doc.addPage([595.28, 841.89])
    page.drawRectangle({ x: 0, y: 0, width: 595.28, height: 841.89, color: rgb(1, 1, 1) })
    const slice = list.slice(pg * perPage, (pg + 1) * perPage)

    await caption(
      doc,
      page,
      reportTitle + '   (' + (pg + 1) + ' / ' + totalPages + ')',
      802,
      531,
      true,
      14,
      32,
    )
    page.drawLine({
      start: { x: 32, y: 794 },
      end: { x: 563, y: 794 },
      thickness: 0.7,
      color: rgb(0.84, 0.87, 0.91),
    })

    for (let i = 0; i < slice.length; i++) {
      const e = slice[i]
      const slotTop = i === 0 ? 780 : 395
      const cardH = 365
      page.drawRectangle({
        x: 32,
        y: slotTop - cardH,
        width: 531,
        height: cardH,
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.6,
      })
      const metaLine =
        '[' +
        (e.project || '默认课题') +
        ' / ' +
        (e.section || '未分类') +
        ']  ' +
        (e.title || '未命名') +
        '   ·   ' +
        (e.status || '候选') +
        (e.date ? '   ·   ' + e.date : '')
      await caption(doc, page, metaLine, slotTop - 24, 510, true, 10, 42)
      const subLine =
        '蛋白: ' +
        ((e.proteins || []).join(', ') || '—') +
        (e.cellLine ? '   |   细胞系: ' + e.cellLine : '') +
        (e.conclusion ? '   |   结论: ' + e.conclusion : '')
      await caption(doc, page, subLine, slotTop - 42, 510, false, 8.8, 42)
      if (e.thumbDataUrl && e.thumbDataUrl.startsWith('data:image/png')) {
        try {
          const thumbEmb = await doc.embedPng(e.thumbDataUrl)
          const availW = 505
          const availH = 295
          const sc = Math.min(availW / thumbEmb.width, availH / thumbEmb.height, 1)
          const dw = thumbEmb.width * sc
          const dh = thumbEmb.height * sc
          page.drawImage(thumbEmb, {
            x: 32 + (531 - dw) / 2,
            y: slotTop - 50 - dh - (availH - dh) / 2,
            width: dw,
            height: dh,
          })
        } catch {
          // ignore broken thumb
        }
      }
    }
  }
  return new Blob([await doc.save()], { type: 'application/pdf' })
}

// Vector-first A4 Print / Save-as-PDF Progress Report HTML from Archive Library entries
export function buildArchiveReportHtml(entries, reportTitle = 'WB Progress Report') {
  const escHtml = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  const list = Array.isArray(entries) ? entries : []
  const today = new Date().toISOString().slice(0, 10)
  const legacyCount = list.filter((e) => !(e && typeof e.figureSvg === 'string' && e.figureSvg.includes('<svg'))).length
  const statusClass = (st) => {
    const s = st || '候选'
    if (s === '已定稿') return 'st-final'
    if (s === '预实验') return 'st-pre'
    if (s === '阴性/失败') return 'st-neg'
    return 'st-cand'
  }
  const sanitizeSvg = (raw) =>
    String(raw || '')
      .replace(/<\?xml[\s\S]*?\?>/gi, '')
      .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
      .trim()

  const cardsHtml = list
    .map((e, idx) => {
      const hasSvg = typeof e?.figureSvg === 'string' && e.figureSvg.includes('<svg')
      const figHtml = hasSvg
        ? '<div class="fig-box fig-svg">' + sanitizeSvg(e.figureSvg) + '</div>'
        : e?.thumbDataUrl && String(e.thumbDataUrl).startsWith('data:image/')
          ? '<div class="fig-box fig-img"><img src="' + escHtml(e.thumbDataUrl) + '" alt="' + escHtml(e.title || '') + '"></div>'
          : '<div class="fig-box fig-empty">暂无组图预览</div>'
      const metaItems = [
        e?.proteins?.length ? '<span><b>蛋白：</b>' + escHtml(e.proteins.join(' · ')) + '</span>' : '',
        e?.cellLine ? '<span><b>细胞系：</b>' + escHtml(e.cellLine) + '</span>' : '',
        e?.genotype ? '<span><b>基因型：</b>' + escHtml(e.genotype) + '</span>' : '',
        e?.laneCount ? '<span><b>泳道：</b>' + escHtml(String(e.laneCount)) + ' lanes</span>' : '',
      ]
        .filter(Boolean)
        .join('')
      const srcLine = [e?.sourceFolder, e?.projectFileName].filter(Boolean).join(' / ')
      return (
        '<article class="card">' +
        '<header class="card-head">' +
        '<div class="card-head-left">' +
        '<span class="idx">#' +
        (idx + 1) +
        '</span>' +
        '<span class="pill-proj">' +
        escHtml((e?.project || '默认课题') + ' / ' + (e?.section || '未分类')) +
        '</span>' +
        '<h2 class="card-title">' +
        escHtml(e?.title || '未命名') +
        '</h2>' +
        '</div>' +
        '<div class="card-head-right">' +
        '<span class="badge ' +
        statusClass(e?.status) +
        '">' +
        escHtml(e?.status || '候选') +
        '</span>' +
        (e?.date ? '<span class="date">' + escHtml(e.date) + '</span>' : '') +
        '</div>' +
        '</header>' +
        (metaItems ? '<div class="meta-row">' + metaItems + '</div>' : '') +
        (e?.conclusion
          ? '<div class="conclusion"><b>核心结论：</b>' + escHtml(e.conclusion) + '</div>'
          : '') +
        (e?.notes ? '<div class="notes"><b>备注：</b>' + escHtml(e.notes) + '</div>' : '') +
        figHtml +
        (srcLine ? '<footer class="card-src">来源：' + escHtml(srcLine) + '</footer>' : '') +
        '</article>'
      )
    })
    .join('\n')

  const safeFileBase =
    String(reportTitle || 'WB-Progress-Report')
      .replace(/[<>:"/\\|?*\x00-\x1f\s]+/g, '_')
      .slice(0, 60) +
    '_' +
    today

  return (
    '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<title>' +
    escHtml(reportTitle) +
    '</title>\n<style>\n' +
    '@page { size: A4 portrait; margin: 11mm 13mm; }\n' +
    '* { box-sizing: border-box; }\n' +
    'body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif; color: #111827; background: #f3f4f6; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
    '.toolbar { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 20px; background: #ffffff; border-bottom: 1px solid #e5e7eb; box-shadow: 0 2px 8px rgba(15,23,42,.06); }\n' +
    '.tb-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }\n' +
    '.tb-title-input { font-size: 14px; font-weight: 600; color: #111827; border: 1px solid #d1d5db; border-radius: 6px; padding: 4px 9px; min-width: 220px; width: 280px; max-width: 48vw; background: #f9fafb; }\n' +
    '.tb-title-input:focus { outline: none; border-color: #2563eb; background: #fff; box-shadow: 0 0 0 2px rgba(37,99,235,.15); }\n' +
    '.tb-sub { font-size: 12px; color: #6b7280; font-weight: 400; }\n' +
    '.tb-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }\n' +
    '.tb-btn { appearance: none; border: 1px solid #d1d5db; background: #fff; color: #1f2937; font-size: 12.5px; font-weight: 500; padding: 6px 12px; border-radius: 7px; cursor: pointer; }\n' +
    '.tb-btn:hover { background: #f9fafb; }\n' +
    '.tb-btn.primary { background: #2563eb; border-color: #2563eb; color: #fff; }\n' +
    '.tb-btn.primary:hover { background: #1d4ed8; }\n' +
    '.tb-btn.active { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }\n' +
    '.legacy-tip { max-width: 210mm; margin: 10px auto 0; padding: 8px 14px; border-radius: 8px; background: #fffbeb; border: 1px solid #fde68a; color: #92400e; font-size: 12px; line-height: 1.5; }\n' +
    '.sheet { width: 210mm; min-height: 297mm; margin: 16px auto 32px; padding: 12mm 13mm; background: #fff; box-shadow: 0 4px 24px rgba(15,23,42,.08); border-radius: 6px; }\n' +
    '.doc-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 8px; margin-bottom: 12px; border-bottom: 1.5px solid #1e293b; }\n' +
    '.doc-head h1 { margin: 0; font-size: 16pt; font-weight: 700; letter-spacing: -0.01em; color: #0f172a; border-radius: 4px; padding: 1px 4px; margin-left: -4px; cursor: text; }\n' +
    '.doc-head h1:hover { background: #f1f5f9; }\n' +
    '.doc-head h1:focus { outline: 2px solid #93c5fd; background: #eff6ff; }\n' +
    '.doc-meta { font-size: 9pt; color: #64748b; white-space: nowrap; }\n' +
    '.cards { display: flex; flex-direction: column; gap: 10px; }\n' +
    '.card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 9px 11px; background: #fff; break-inside: avoid; page-break-inside: avoid; }\n' +
    '.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 5px; }\n' +
    '.card-head-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }\n' +
    '.card-head-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }\n' +
    '.idx { font-size: 8.5pt; font-weight: 700; color: #64748b; }\n' +
    '.pill-proj { font-size: 8pt; font-weight: 600; color: #1d4ed8; background: #eff6ff; border: 1px solid #bfdbfe; padding: 1px 6px; border-radius: 4px; }\n' +
    '.card-title { margin: 0; font-size: 10.5pt; font-weight: 700; color: #0f172a; word-break: break-word; }\n' +
    '.badge { font-size: 8pt; font-weight: 600; padding: 1px 6px; border-radius: 4px; }\n' +
    '.st-final { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }\n' +
    '.st-cand { background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; }\n' +
    '.st-pre { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }\n' +
    '.st-neg { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }\n' +
    '.date { font-size: 8.5pt; color: #64748b; font-variant-numeric: tabular-nums; }\n' +
    '.meta-row { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 8.5pt; color: #334155; margin-bottom: 5px; line-height: 1.45; }\n' +
    '.conclusion { font-size: 9pt; line-height: 1.5; color: #0f172a; background: #f8fafc; border-left: 3px solid #2563eb; padding: 4px 8px; border-radius: 0 4px 4px 0; margin-bottom: 5px; white-space: pre-wrap; word-break: break-word; }\n' +
    '.notes { font-size: 8.5pt; line-height: 1.45; color: #475569; margin-bottom: 6px; white-space: pre-wrap; word-break: break-word; }\n' +
    '.fig-box { display: flex; justify-content: center; align-items: center; padding: 4px 0 2px; overflow: hidden; }\n' +
    '.fig-svg svg { width: 100%; height: auto; max-height: 92mm; display: block; }\n' +
    '.fig-img img { max-width: 100%; max-height: 92mm; width: auto; height: auto; display: block; }\n' +
    'body.one-per-page .card { break-after: page; page-break-after: always; }\n' +
    'body.one-per-page .card:last-child { break-after: auto; page-break-after: auto; }\n' +
    'body.one-per-page .fig-svg svg, body.one-per-page .fig-img img { max-height: 205mm; }\n' +
    '.fig-empty { color: #94a3b8; font-size: 9pt; padding: 24px 0; }\n' +
    '.card-src { margin-top: 4px; font-size: 7.5pt; color: #94a3b8; word-break: break-all; }\n' +
    '@media print {\n' +
    '  body { background: #fff; }\n' +
    '  .no-print { display: none !important; }\n' +
    '  .sheet { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; border-radius: 0; }\n' +
    '  .doc-head h1, .doc-head h1:hover, .doc-head h1:focus { background: transparent; outline: none; padding: 0; margin-left: 0; }\n' +
    '}\n' +
    '</style>\n</head>\n<body>\n' +
    '<div class="toolbar no-print">' +
    '<div class="tb-left"><input id="tb-title-input" class="tb-title-input" type="text" value="' +
    escHtml(reportTitle) +
    '" title="修改简报标题（同步更新 PDF 默认文件名）" aria-label="简报标题"><span class="tb-sub">共 ' +
    list.length +
    ' 条记录 · 100% 矢量文字与标注</span></div>' +
    '<div class="tb-actions">' +
    '<button type="button" class="tb-btn active" id="btn-2up" onclick="setLayout(false)">每页 2 张</button>' +
    '<button type="button" class="tb-btn" id="btn-1up" onclick="setLayout(true)">每页 1 张大图</button>' +
    '<button type="button" class="tb-btn" onclick="downloadSelf()">下载 HTML</button>' +
    '<button type="button" class="tb-btn primary" onclick="window.print()">打印 / 存储为矢量 PDF</button>' +
    '</div></div>\n' +
    (legacyCount > 0
      ? '<div class="legacy-tip no-print">提示：其中 ' +
        legacyCount +
        ' 条记录是在本次升级前归档的，暂用旧缩略图展示；重新归档一次即可升级为 100% 矢量组图（当前文字与结论已全部为可复制矢量字）。</div>\n'
      : '') +
    '<main class="sheet">\n' +
    '<header class="doc-head"><h1 id="doc-title" contenteditable="true" spellcheck="false" title="点击可直接修改标题">' +
    escHtml(reportTitle) +
    '</h1><div class="doc-meta">' +
    escHtml(today) +
    ' · 共 ' +
    list.length +
    ' 项</div></header>\n' +
    '<section class="cards">\n' +
    cardsHtml +
    '\n</section>\n</main>\n' +
    '<script>\n' +
    'const REPORT_DATE = ' +
    JSON.stringify(today) +
    ';\n' +
    'const tbInput = document.getElementById("tb-title-input");\n' +
    'const docH1 = document.getElementById("doc-title");\n' +
    'function syncTitle(val, from){\n' +
    '  const clean = String(val || "").replace(/[\\r\\n]+/g, " ");\n' +
    '  if (from !== "input" && tbInput && tbInput.value !== clean) tbInput.value = clean;\n' +
    '  if (from !== "h1" && docH1 && docH1.textContent !== clean) docH1.textContent = clean;\n' +
    '  if (tbInput) tbInput.setAttribute("value", clean);\n' +
    '  document.title = clean.trim() || "WB 进展简报";\n' +
    '}\n' +
    'if (tbInput) tbInput.addEventListener("input", () => syncTitle(tbInput.value, "input"));\n' +
    'if (docH1) {\n' +
    '  docH1.addEventListener("input", () => syncTitle(docH1.textContent, "h1"));\n' +
    '  docH1.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); docH1.blur(); } });\n' +
    '}\n' +
    'function setLayout(onePerPage){\n' +
    '  document.body.classList.toggle("one-per-page", !!onePerPage);\n' +
    '  document.getElementById("btn-1up").classList.toggle("active", !!onePerPage);\n' +
    '  document.getElementById("btn-2up").classList.toggle("active", !onePerPage);\n' +
    '}\n' +
    'function downloadSelf(){\n' +
    '  const curTitle = (tbInput ? tbInput.value : document.title).trim() || "WB_Progress_Report";\n' +
    '  const safeBase = curTitle.replace(/[<>:"/\\\\|?*\\x00-\\x1f\\s]+/g, "_").slice(0, 60) + "_" + REPORT_DATE;\n' +
    '  const html = "<!DOCTYPE html>\\n" + document.documentElement.outerHTML;\n' +
    '  const a = document.createElement("a");\n' +
    '  a.href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));\n' +
    '  a.download = safeBase + ".html";\n' +
    '  a.click();\n' +
    '  setTimeout(() => URL.revokeObjectURL(a.href), 5000);\n' +
    '}\n' +
    '</script>\n</body>\n</html>'
  )
}

function parseHexRgb255(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#000000').trim())
  if (!m) return { r: 0, g: 0, b: 0 }
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

function mapPsFontName(fontName, bold, italic) {
  const f = String(fontName || 'Arial').toLowerCase()
  if (f.includes('helvetica')) {
    if (bold && italic) return 'Helvetica-BoldOblique'
    if (bold) return 'Helvetica-Bold'
    if (italic) return 'Helvetica-Oblique'
    return 'Helvetica'
  }
  if (f.includes('times')) {
    if (bold && italic) return 'TimesNewRomanPS-BoldItalicMT'
    if (bold) return 'TimesNewRomanPS-BoldMT'
    if (italic) return 'TimesNewRomanPS-ItalicMT'
    return 'TimesNewRomanPSMT'
  }
  if (bold && italic) return 'Arial-BoldItalicMT'
  if (bold) return 'Arial-BoldMT'
  if (italic) return 'Arial-ItalicMT'
  return 'ArialMT'
}

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(w))
  cv.height = Math.max(1, Math.round(h))
  return cv
}

function loadImgEl(src) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || !src) return resolve(null)
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => resolve(null)
    im.src = src
  })
}

// Export layered, editable Photoshop (.psd) file at 300 DPI:
// - Independent white background layer (hidden if transparent)
// - Independent raster layers per cropped blot strip (named by protein)
// - Independent vector-rendered line/border/bracket/tick layers
// - Native editable Photoshop TySh text layers (with 300 DPI preview pixels)
export async function panelPsd(sc, opts = {}) {
  const dpi = Math.max(72, Math.min(600, Number(opts.dpi) || 300))
  const scale = dpi / 72
  const W = Math.max(8, Math.round(sc.width * scale))
  const H = Math.max(8, Math.round(sc.height * scale))

  const makeSolidLayer = (name, r, g, b, a, hidden = false) => {
    const cv = makeCanvas(W, H)
    if (cv) {
      const ctx = cv.getContext('2d')
      ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`
      ctx.fillRect(0, 0, W, H)
      return { name, left: 0, top: 0, hidden, canvas: cv }
    }
    const data = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = a
    }
    return { name, left: 0, top: 0, hidden, imageData: { width: W, height: H, data } }
  }

  const bgLayer = makeSolidLayer('背景', 255, 255, 255, 255, !!opts.transparent)

  // 1. Cropped blot strips & their borders as separate flat sibling layers:
  //    each strip image ('条带 · ...') and its tight-bounded border ('边框 · ...') can be edited independently.
  const blotLayers = []
  const borderLayers = []
  let imgIdx = 0
  for (const o of sc.ops || []) {
    if (o.type !== 'image') continue
    imgIdx++
    const xPx = Math.max(0, Math.round(o.x * scale))
    const yPx = Math.max(0, Math.round(o.y * scale))
    const lw = Math.max(1, Math.round(o.w * scale))
    const lh = Math.max(1, Math.round(o.h * scale))
    const rIdx = Number.isInteger(o.i) ? o.i : o.rowIdx
    const rowInfo = rIdx >= 0 ? sc.rows?.[rIdx] : null
    const grpPre = rowInfo?.group ? String(rowInfo.group).trim() + ' · ' : ''
    const baseTag = grpPre + String(rowInfo?.label || imgIdx).trim()
    const layerName = ('条带 · ' + baseTag) || '条带 ' + imgIdx
    const srcUrl = o.data || o.src
    const cv = makeCanvas(lw, lh)
    if (cv) {
      const ctx = cv.getContext('2d')
      const im = await loadImgEl(srcUrl)
      if (im) ctx.drawImage(im, 0, 0, lw, lh)
      blotLayers.push({ name: layerName, left: xPx, top: yPx, canvas: cv })
    } else {
      const data = new Uint8ClampedArray(lw * lh * 4)
      data.fill(255)
      blotLayers.push({ name: layerName, left: xPx, top: yPx, imageData: { width: lw, height: lh, data } })
    }
    const bwPx = o.border > 0 ? Math.max(1, Math.round(o.border * scale)) : 0
    if (bwPx > 0) {
      const pad = Math.ceil(bwPx / 2) + 1
      const bLeft = Math.max(0, xPx - pad)
      const bTop = Math.max(0, yPx - pad)
      const bW = lw + (xPx - bLeft) + pad
      const bH = lh + (yPx - bTop) + pad
      const bcv = makeCanvas(bW, bH)
      if (bcv) {
        const bctx = bcv.getContext('2d')
        bctx.strokeStyle = '#000000'
        bctx.lineWidth = bwPx
        bctx.lineJoin = 'miter'
        bctx.strokeRect(xPx - bLeft, yPx - bTop, lw, lh)
        borderLayers.push({ name: '边框 · ' + baseTag, left: bLeft, top: bTop, canvas: bcv })
      }
    }
  }

  // 2. Lines, ticks, rects, circles, polygons — each element gets its own tight-bounded layer
  // so Photoshop's default Auto-Select never drags unrelated borders/lines together.
  const vectorLayers = []
  let hdrLineIdx = 0
  let grpLineIdx = 0
  let tickLineIdx = 0
  let shapeIdx = 0
  for (const o of sc.ops || []) {
    if (o.type === 'line') {
      const lw = Math.max(1, (o.weight || 0.5) * scale)
      const pad = Math.ceil(lw) + 2
      const x1 = o.x * scale
      const y1 = o.y * scale
      const x2 = o.X * scale
      const y2 = o.Y * scale
      const minX = Math.max(0, Math.floor(Math.min(x1, x2) - pad))
      const minY = Math.max(0, Math.floor(Math.min(y1, y2) - pad))
      const maxX = Math.min(W, Math.ceil(Math.max(x1, x2) + pad))
      const maxY = Math.min(H, Math.ceil(Math.max(y1, y2) + pad))
      const bw = Math.max(2, maxX - minX)
      const bh = Math.max(2, maxY - minY)
      const cv = makeCanvas(bw, bh)
      if (!cv) continue
      const ctx = cv.getContext('2d')
      ctx.lineCap = 'square'
      ctx.strokeStyle = o.color || '#000000'
      ctx.lineWidth = lw
      ctx.beginPath()
      ctx.moveTo(x1 - minX, y1 - minY)
      ctx.lineTo(x2 - minX, y2 - minY)
      ctx.stroke()
      const lname =
        o.groupBlockIdx >= 0
          ? '分组线 ' + ++grpLineIdx
          : o.rowIdx >= 0
            ? '刻度线 ' + ++tickLineIdx
            : '表头横线 ' + ++hdrLineIdx
      vectorLayers.push({ name: lname, left: minX, top: minY, canvas: cv })
    } else if (o.type === 'rect') {
      const lw = Math.max(1, (o.weight || 0.5) * scale)
      const pad = Math.ceil(lw) + 2
      const minX = Math.max(0, Math.floor(o.x * scale - pad))
      const minY = Math.max(0, Math.floor(o.y * scale - pad))
      const maxX = Math.min(W, Math.ceil((o.x + o.w) * scale + pad))
      const maxY = Math.min(H, Math.ceil((o.y + o.h) * scale + pad))
      const cv = makeCanvas(Math.max(2, maxX - minX), Math.max(2, maxY - minY))
      if (!cv) continue
      const ctx = cv.getContext('2d')
      ctx.lineWidth = lw
      if (o.fill && o.fill !== 'none') {
        ctx.fillStyle = o.fill
        ctx.fillRect(o.x * scale - minX, o.y * scale - minY, o.w * scale, o.h * scale)
      }
      if (o.stroke && o.stroke !== 'none') {
        ctx.strokeStyle = o.stroke
        ctx.strokeRect(o.x * scale - minX, o.y * scale - minY, o.w * scale, o.h * scale)
      }
      vectorLayers.push({ name: '标注框 ' + ++shapeIdx, left: minX, top: minY, canvas: cv })
    } else if (o.type === 'circle') {
      const lw = Math.max(1, (o.weight || 0.6) * scale)
      const rPx = o.r * scale
      const pad = Math.ceil(lw) + 2
      const minX = Math.max(0, Math.floor(o.cx * scale - rPx - pad))
      const minY = Math.max(0, Math.floor(o.cy * scale - rPx - pad))
      const maxX = Math.min(W, Math.ceil(o.cx * scale + rPx + pad))
      const maxY = Math.min(H, Math.ceil(o.cy * scale + rPx + pad))
      const cv = makeCanvas(Math.max(2, maxX - minX), Math.max(2, maxY - minY))
      if (!cv) continue
      const ctx = cv.getContext('2d')
      ctx.beginPath()
      ctx.arc(o.cx * scale - minX, o.cy * scale - minY, rPx, 0, Math.PI * 2)
      if (o.fill && o.fill !== 'none') {
        ctx.fillStyle = o.fill
        ctx.fill()
      }
      if (o.stroke && o.stroke !== 'none') {
        ctx.strokeStyle = o.stroke
        ctx.lineWidth = lw
        ctx.stroke()
      }
      vectorLayers.push({ name: '圆点符号 ' + ++shapeIdx, left: minX, top: minY, canvas: cv })
    } else if (o.type === 'polygon' && Array.isArray(o.points) && o.points.length >= 2) {
      const lw = Math.max(1, (o.weight || 0.5) * scale)
      const pad = Math.ceil(lw) + 2
      const xs = o.points.map(([px]) => px * scale)
      const ys = o.points.map(([, py]) => py * scale)
      const minX = Math.max(0, Math.floor(Math.min(...xs) - pad))
      const minY = Math.max(0, Math.floor(Math.min(...ys) - pad))
      const maxX = Math.min(W, Math.ceil(Math.max(...xs) + pad))
      const maxY = Math.min(H, Math.ceil(Math.max(...ys) + pad))
      const cv = makeCanvas(Math.max(2, maxX - minX), Math.max(2, maxY - minY))
      if (!cv) continue
      const ctx = cv.getContext('2d')
      ctx.beginPath()
      o.points.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(px * scale - minX, py * scale - minY)
        else ctx.lineTo(px * scale - minX, py * scale - minY)
      })
      ctx.closePath()
      if (o.fill && o.fill !== 'none') {
        ctx.fillStyle = o.fill
        ctx.fill()
      }
      if (o.stroke && o.stroke !== 'none') {
        ctx.strokeStyle = o.stroke
        ctx.lineWidth = lw
        ctx.stroke()
      }
      vectorLayers.push({ name: '梯度符号 ' + ++shapeIdx, left: minX, top: minY, canvas: cv })
    }
  }

  // 3. Editable Photoshop TySh Text Layers (with crisp 300 DPI raster preview)
  // Note: ag-psd stores TySh style.fontSize in document pixels (scaled by dpi / 72),
  // so using o.size * scale guarantees clicking "更新" in Photoshop preserves exact size.
  const textLayers = []
  const alignToPs = { left: 'left', center: 'center', right: 'right' }
  for (const o of sc.ops || []) {
    if (o.type !== 'text' || !String(o.str || '').trim()) continue
    const plain = richTextPlain(o.str)
    const fontFamily = o.font || sc.font || 'Arial'
    const psFont = mapPsFontName(fontFamily, !!o.bold, !!o.italic)
    const rgbCol = parseHexRgb255(o.color || '#000000')
    const rad = ((o.angle || 0) * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const tx = (o.angle === -90 ? o.x + o.size * 0.36 : o.x) * scale
    const ty = (o.angle === -90 ? (o.align === 'left' ? o.y + o.size * 0.06 : o.y) : o.y + o.size * 0.35) * scale
    const psFontSize = Number((o.size * scale).toFixed(2))

    const layer = {
      name: plain.slice(0, 48),
      text: {
        text: plain,
        transform: [cos, sin, -sin, cos, tx, ty],
        antiAlias: 'smooth',
        style: {
          font: { name: psFont },
          fontSize: psFontSize,
          fillColor: rgbCol,
          fauxBold: !!o.bold,
          fauxItalic: !!o.italic,
        },
        paragraphStyle: {
          justification: alignToPs[o.align] || 'left',
        },
      },
    }

    // Render matching 300 DPI tight-bounded raster preview (never full-canvas W x H)
    // so text layers have crisp, snug bounding boxes even before PS font refresh.
    const fontPx = o.size * scale
    const fontCss = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${fontPx.toFixed(2)}px ${fontFamily}, sans-serif`
    const measCv = makeCanvas(16, 16)
    if (measCv) {
      const mctx = measCv.getContext('2d')
      mctx.font = fontCss
      const met = mctx.measureText(plain)
      const tw = Math.max(4, Math.ceil(met.width || plain.length * fontPx * 0.6))
      const th = Math.max(4, Math.ceil((met.actualBoundingBoxAscent || fontPx * 0.8) + (met.actualBoundingBoxDescent || fontPx * 0.3)))
      const pad = Math.ceil(fontPx * 0.35) + 4
      const localX1 = o.align === 'right' ? -tw : o.align === 'center' ? -tw / 2 : 0
      const localX2 = localX1 + tw
      const localY1 = -th / 2
      const localY2 = th / 2
      const ox = o.x * scale
      const oy = o.y * scale
      const corners = [
        [localX1, localY1],
        [localX2, localY1],
        [localX2, localY2],
        [localX1, localY2],
      ].map(([lx, ly]) => [ox + lx * cos - ly * sin, oy + lx * sin + ly * cos])
      const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0])) - pad))
      const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1])) - pad))
      const maxX = Math.min(W, Math.ceil(Math.max(...corners.map((c) => c[0])) + pad))
      const maxY = Math.min(H, Math.ceil(Math.max(...corners.map((c) => c[1])) + pad))
      const bw = Math.max(2, maxX - minX)
      const bh = Math.max(2, maxY - minY)
      const cv = makeCanvas(bw, bh)
      if (cv) {
        const ctx = cv.getContext('2d')
        ctx.save()
        ctx.translate(ox - minX, oy - minY)
        if (o.angle) ctx.rotate(rad)
        ctx.font = fontCss
        ctx.fillStyle = o.color || '#000000'
        ctx.textAlign = o.align === 'right' ? 'right' : o.align === 'center' ? 'center' : 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(plain, 0, 0)
        ctx.restore()
        layer.left = minX
        layer.top = minY
        layer.canvas = cv
      }
    }
    textLayers.push(layer)
  }

  // Flat top-level layer stack so Photoshop's default "Auto-Select: Group" always selects
  // the exact clicked strip, border, line, or text layer instead of dragging a whole folder together.
  const children = [bgLayer, ...blotLayers, ...borderLayers, ...vectorLayers, ...textLayers]

  const psd = {
    width: W,
    height: H,
    channels: 3,
    bitsPerChannel: 8,
    colorMode: 3,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
    children,
  }

  const buf = writePsd(psd, { generateThumbnail: false })
  return new Blob([buf], { type: 'image/vnd.adobe.photoshop' })
}
