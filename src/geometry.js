// Rigid 2D leveling geometry, inverse mapping, single-pass resampling, and real Marker projection.
// Zero-angle leveling preserves original pixels bit-for-bit without interpolation.

export function identityLeveling(w, h) {
  return {
    enabled: false,
    rot180: false,
    p1: null,
    p2: null,
    angleDeg: 0,
    center: { x: w / 2, y: h / 2 },
    canvasW: w,
    canvasH: h,
    offsetX: 0,
    offsetY: 0,
    interpolation: 'none',
  }
}

export function normalizeLevelingAngle(p1, p2) {
  let dx = p2.x - p1.x
  let dy = p2.y - p1.y
  if (Math.hypot(dx, dy) < 1e-6) return 0
  // Keep image upright: orient reference vector left-to-right.
  if (dx < 0) {
    dx = -dx
    dy = -dy
  }
  const deg = (-Math.atan2(dy, dx) * 180) / Math.PI
  return Math.max(-45, Math.min(45, deg))
}

export function computeLeveling(w, h, p1 = null, p2 = null, angleOverrideDeg = null, rot180 = false) {
  const isRot180 = Boolean(rot180)
  let angleDeg =
    angleOverrideDeg !== null && Number.isFinite(angleOverrideDeg)
      ? Math.max(-45, Math.min(45, angleOverrideDeg))
      : p1 && p2
        ? normalizeLevelingAngle(p1, p2)
        : 0
  const cleanP1 = p1 ? { x: Number(p1.x), y: Number(p1.y) } : null
  const cleanP2 = p2 ? { x: Number(p2.x), y: Number(p2.y) } : null
  if (Math.abs(angleDeg) < 1e-4) {
    return {
      ...identityLeveling(w, h),
      enabled: isRot180,
      rot180: isRot180,
      p1: cleanP1,
      p2: cleanP2,
    }
  }
  const totalDeg = (isRot180 ? 180 : 0) + angleDeg
  const rad = (totalDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const cx = w / 2
  const cy = h / 2
  const corners = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([x, y]) => [cos * (x - cx) - sin * (y - cy) + cx, sin * (x - cx) + cos * (y - cy) + cy])
  const minX = Math.min(...corners.map((c) => c[0]))
  const maxX = Math.max(...corners.map((c) => c[0]))
  const minY = Math.min(...corners.map((c) => c[1]))
  const maxY = Math.max(...corners.map((c) => c[1]))
  const offsetX = -minX
  const offsetY = -minY
  const canvasW = Math.max(2, Math.ceil(maxX - minX))
  const canvasH = Math.max(2, Math.ceil(maxY - minY))
  return {
    enabled: true,
    rot180: isRot180,
    p1: cleanP1,
    p2: cleanP2,
    angleDeg,
    center: { x: cx, y: cy },
    canvasW,
    canvasH,
    offsetX,
    offsetY,
    interpolation: 'bilinear',
  }
}

export function isLeveled(lev) {
  return !!(lev && (lev.rot180 || (lev.enabled && Math.abs(lev.angleDeg) >= 1e-4)))
}

function isExactRot180(lev) {
  return !!(lev && lev.rot180 && Math.abs(lev.angleDeg || 0) < 1e-4)
}

function effectiveAngleDeg(lev) {
  return (lev?.rot180 ? 180 : 0) + (lev?.angleDeg || 0)
}

export function rotateImage180(img) {
  const { w, h, pixels } = img
  const n = w * h
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = pixels[n - 1 - i]
  return { w, h, pixels: out }
}

export function forwardPoint(pt, lev) {
  if (!isLeveled(lev)) return { x: pt.x, y: pt.y }
  if (isExactRot180(lev)) return { x: lev.canvasW - pt.x, y: lev.canvasH - pt.y }
  const rad = (effectiveAngleDeg(lev) * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const dx = pt.x - lev.center.x
  const dy = pt.y - lev.center.y
  return {
    x: cos * dx - sin * dy + lev.center.x + lev.offsetX,
    y: sin * dx + cos * dy + lev.center.y + lev.offsetY,
  }
}

export function inversePoint(pt, lev) {
  if (!isLeveled(lev)) return { x: pt.x, y: pt.y }
  if (isExactRot180(lev)) return { x: lev.canvasW - pt.x, y: lev.canvasH - pt.y }
  const rad = (effectiveAngleDeg(lev) * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const dx = pt.x - lev.center.x - lev.offsetX
  const dy = pt.y - lev.center.y - lev.offsetY
  return {
    x: cos * dx + sin * dy + lev.center.x,
    y: -sin * dx + cos * dy + lev.center.y,
  }
}

export function cropBoxToOrigPolygon(box, lev) {
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
    { x: box.x + box.w, y: box.y + box.h },
    { x: box.x, y: box.y + box.h },
  ]
  return corners.map((c) => inversePoint(c, lev))
}

export function cropBoxInOrigBounds(box, lev, origW, origH, eps = 0.5) {
  const poly = cropBoxToOrigPolygon(box, lev)
  return poly.every((p) => p.x >= -eps && p.y >= -eps && p.x <= origW + eps && p.y <= origH + eps)
}

function sampleBilinear(pixels, w, h, x, y, fill = 255) {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) {
    if (x < -0.5 || y < -0.5 || x > w - 0.5 || y > h - 0.5) return fill
    x = Math.max(0, Math.min(w - 1, x))
    y = Math.max(0, Math.min(h - 1, y))
  }
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const fx = x - x0
  const fy = y - y0
  const i00 = pixels[y0 * w + x0]
  const i10 = pixels[y0 * w + x1]
  const i01 = pixels[y1 * w + x0]
  const i11 = pixels[y1 * w + x1]
  const top = i00 + (i10 - i00) * fx
  const bot = i01 + (i11 - i01) * fx
  return Math.round(top + (bot - top) * fy)
}

// Single-pass resampling directly from original TIFF pixels.
export function resampleLeveled(img, lev, fill = 255) {
  if (!isLeveled(lev)) return { w: img.w, h: img.h, pixels: img.pixels }
  if (isExactRot180(lev)) return rotateImage180(img)
  const cw = lev.canvasW
  const ch = lev.canvasH
  const out = new Uint8Array(cw * ch)
  const rad = (effectiveAngleDeg(lev) * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const cx = lev.center.x
  const cy = lev.center.y
  const ox = lev.offsetX
  const oy = lev.offsetY
  const { w, h, pixels } = img
  for (let y = 0; y < ch; y++) {
    const dy = y + 0.5 - cy - oy
    const rowOff = y * cw
    for (let x = 0; x < cw; x++) {
      const dx = x + 0.5 - cx - ox
      const sx = cos * dx + sin * dy + cx - 0.5
      const sy = -sin * dx + cos * dy + cy - 0.5
      out[rowOff + x] = sampleBilinear(pixels, w, h, sx, sy, fill)
    }
  }
  return { w: cw, h: ch, pixels: out }
}

// Crop pixels in leveled coordinates, sampling once directly from original TIFF pixels.
// At zero angle (or exact 180°), copies original bytes verbatim with zero interpolation.
export function cropLeveledPixels(img, box, lev, fill = 255) {
  if (!isLeveled(lev)) {
    const out = new Uint8Array(box.w * box.h)
    for (let y = 0; y < box.h; y++) {
      const start = (box.y + y) * img.w + box.x
      out.set(img.pixels.subarray(start, start + box.w), y * box.w)
    }
    return out
  }
  if (isExactRot180(lev)) {
    const out = new Uint8Array(box.w * box.h)
    const { w, h, pixels } = img
    for (let y = 0; y < box.h; y++) {
      const sy = h - 1 - (box.y + y)
      const srcRow = sy * w
      const dstRow = y * box.w
      for (let x = 0; x < box.w; x++) {
        out[dstRow + x] = pixels[srcRow + (w - 1 - (box.x + x))]
      }
    }
    return out
  }
  const out = new Uint8Array(box.w * box.h)
  const rad = (effectiveAngleDeg(lev) * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const cx = lev.center.x
  const cy = lev.center.y
  const ox = lev.offsetX
  const oy = lev.offsetY
  const { w, h, pixels } = img
  for (let y = 0; y < box.h; y++) {
    const dy = box.y + y + 0.5 - cy - oy
    const rowOff = y * box.w
    for (let x = 0; x < box.w; x++) {
      const dx = box.x + x + 0.5 - cx - ox
      const sx = cos * dx + sin * dy + cx - 0.5
      const sy = -sin * dx + cos * dy + cy - 0.5
      out[rowOff + x] = sampleBilinear(pixels, w, h, sx, sy, fill)
    }
  }
  return out
}

// Project confirmed original-coordinate Marker points onto the leveled crop box height.
// Points outside [0, 1] are kept in `hidden` (never clamped to edges or defaulted to 0.5).
export function projectMarkersToCrop(markers, box, lev, refSide = 'all') {
  const visible = []
  const hidden = []
  if (!Array.isArray(markers) || !box || box.h <= 0) return { visible, hidden }
  for (const m of markers) {
    if (!m || !m.confirmed) continue
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y) || !Number.isFinite(m.kda) || m.kda <= 0) continue
    if (refSide && refSide !== 'all' && m.ladderSide && m.ladderSide !== refSide) continue
    const p = forwardPoint({ x: m.x, y: m.y }, lev)
    const t = (p.y - box.y) / box.h
    const item = {
      id: m.id,
      kda: m.kda,
      label: formatKDa(m.kda),
      ladderSide: m.ladderSide || 'other',
      origX: m.x,
      origY: m.y,
      leveledX: p.x,
      leveledY: p.y,
      t,
    }
    if (t >= 0 && t <= 1) visible.push(item)
    else hidden.push(item)
  }
  visible.sort((a, b) => a.t - b.t || b.kda - a.kda)
  hidden.sort((a, b) => a.t - b.t || b.kda - a.kda)
  return { visible, hidden }
}

export function formatKDa(v) {
  if (!Number.isFinite(v)) return ''
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10)
}

// Resolve text label vertical collision without ever moving the exact tick anchor `tickY`.
export function resolveTickLabelPositions(visibleTicks, rowY, rowH, minGapPt) {
  const items = visibleTicks
    .map((tk) => ({
      ...tk,
      tickY: rowY + rowH * tk.t,
      labelY: rowY + rowH * tk.t,
    }))
    .sort((a, b) => a.tickY - b.tickY)
  if (items.length <= 1) return items
  // Forward pass: push overlapping lower labels down.
  for (let i = 1; i < items.length; i++) {
    const minAllowed = items[i - 1].labelY + minGapPt
    if (items[i].labelY < minAllowed) items[i].labelY = minAllowed
  }
  // Center shift gently so labels stay as close as possible to their true tickY.
  const maxBot = rowY + rowH + minGapPt * 0.35
  const overflow = items[items.length - 1].labelY - maxBot
  if (overflow > 0) {
    for (let i = items.length - 1; i >= 0; i--) {
      items[i].labelY -= overflow
    }
    for (let i = 1; i < items.length; i++) {
      const minAllowed = items[i - 1].labelY + minGapPt
      if (items[i].labelY < minAllowed) items[i].labelY = minAllowed
    }
  }
  return items
}
