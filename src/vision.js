// Merge-guided membrane segmentation, physics-based Merge-vs-ECL Marker detection,
// ECL signal localization, and full-resolution safety verification.
// Pure geometry and intensity analysis — never alters or synthesizes experimental pixels.

import { clip } from './core.js'
import { isLeveled, resampleLeveled, cropLeveledPixels, forwardPoint } from './geometry.js'

export function downsampleGray(img, maxDim = 320) {
  const { w, h, pixels } = img
  const scale = Math.min(1, maxDim / Math.max(w, h))
  const dw = Math.max(2, Math.round(w * scale))
  const dh = Math.max(2, Math.round(h * scale))
  const out = new Uint8Array(dw * dh)
  const sx = w / dw
  const sy = h / dh
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.min(h, Math.max(y0 + 1, Math.ceil((y + 1) * sy)))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.min(w, Math.max(x0 + 1, Math.ceil((x + 1) * sx)))
      let sum = 0
      let cnt = 0
      for (let yy = y0; yy < y1; yy++) {
        const off = yy * w
        for (let xx = x0; xx < x1; xx++) {
          sum += pixels[off + xx]
          cnt++
        }
      }
      out[y * dw + x] = Math.round(sum / cnt)
    }
  }
  return { w: dw, h: dh, pixels: out, scaleX: sx, scaleY: sy }
}

export function otsuThreshold(pixels) {
  const hist = new Uint32Array(256)
  for (let i = 0; i < pixels.length; i++) hist[pixels[i]]++
  const total = pixels.length
  let sumAll = 0
  for (let i = 0; i < 256; i++) sumAll += i * hist[i]
  let sumB = 0
  let wB = 0
  let bestT = 128
  let bestVar = -1
  let bestMu0 = 0
  let bestMu1 = 0
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mu0 = sumB / wB
    const mu1 = (sumAll - sumB) / wF
    const diff = mu0 - mu1
    const v = wB * wF * diff * diff
    if (v > bestVar) {
      bestVar = v
      bestT = t
      bestMu0 = mu0
      bestMu1 = mu1
    }
  }
  return { threshold: bestT, bgMean: bestMu0, fgMean: bestMu1, contrast: bestMu1 - bestMu0 }
}

function morphDilate(mask, w, h, r) {
  const tmp = new Uint8Array(w * h)
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const off = y * w
    for (let x = 0; x < w; x++) {
      let on = 0
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w - 1, x + r)
      for (let xx = x0; xx <= x1; xx++) {
        if (mask[off + xx]) {
          on = 1
          break
        }
      }
      tmp[off + x] = on
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h - 1, y + r)
    for (let x = 0; x < w; x++) {
      let on = 0
      for (let yy = y0; yy <= y1; yy++) {
        if (tmp[yy * w + x]) {
          on = 1
          break
        }
      }
      out[y * w + x] = on
    }
  }
  return out
}

function morphErode(mask, w, h, r) {
  const tmp = new Uint8Array(w * h)
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const off = y * w
    for (let x = 0; x < w; x++) {
      let on = 1
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w - 1, x + r)
      for (let xx = x0; xx <= x1; xx++) {
        if (!mask[off + xx]) {
          on = 0
          break
        }
      }
      tmp[off + x] = on
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h - 1, y + r)
    for (let x = 0; x < w; x++) {
      let on = 1
      for (let yy = y0; yy <= y1; yy++) {
        if (!tmp[yy * w + x]) {
          on = 0
          break
        }
      }
      out[y * w + x] = on
    }
  }
  return out
}

function fillInteriorHoles(compMask, w, h) {
  const bg = new Uint8Array(w * h)
  const stack = []
  for (let x = 0; x < w; x++) {
    if (!compMask[x]) {
      bg[x] = 1
      stack.push(x)
    }
    const b = (h - 1) * w + x
    if (!compMask[b]) {
      bg[b] = 1
      stack.push(b)
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const l = y * w
    const r = l + w - 1
    if (!compMask[l]) {
      bg[l] = 1
      stack.push(l)
    }
    if (!compMask[r]) {
      bg[r] = 1
      stack.push(r)
    }
  }
  while (stack.length) {
    const idx = stack.pop()
    const x = idx % w
    const y = (idx - x) / w
    if (x > 0 && !compMask[idx - 1] && !bg[idx - 1]) {
      bg[idx - 1] = 1
      stack.push(idx - 1)
    }
    if (x < w - 1 && !compMask[idx + 1] && !bg[idx + 1]) {
      bg[idx + 1] = 1
      stack.push(idx + 1)
    }
    if (y > 0 && !compMask[idx - w] && !bg[idx - w]) {
      bg[idx - w] = 1
      stack.push(idx - w)
    }
    if (y < h - 1 && !compMask[idx + w] && !bg[idx + w]) {
      bg[idx + w] = 1
      stack.push(idx + w)
    }
  }
  const filled = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) filled[i] = bg[i] ? 0 : 1
  return filled
}

function percentileFromSorted(arr, p) {
  if (!arr.length) return 0
  const idx = Math.max(0, Math.min(arr.length - 1, Math.floor((arr.length - 1) * p)))
  return arr[idx]
}

function refineVerticalEdge(pixels, w, h, x, yEst, threshold, direction, searchR) {
  const yStart = Math.max(0, Math.min(h - 1, Math.round(yEst)))
  const y0 = Math.max(0, yStart - searchR)
  const y1 = Math.min(h - 1, yStart + searchR)
  if (direction === 'top') {
    for (let y = y0; y <= y1; y++) {
      if (pixels[y * w + x] >= threshold) return y
    }
  } else {
    for (let y = y1; y >= y0; y--) {
      if (pixels[y * w + x] >= threshold) return y
    }
  }
  return yStart
}

// Segment bright membrane(s) on dark background in Merge image.
export function segmentMembranes(mergeImg) {
  const ds = downsampleGray(mergeImg, 320)
  const { w: dw, h: dh, pixels: dp, scaleX, scaleY } = ds
  const otsu = otsuThreshold(dp)
  if (otsu.contrast < 18) {
    return {
      ok: false,
      reason: 'Merge 图像与背景对比度不足，无法可靠分割膜边界',
      membranes: [],
      threshold: otsu.threshold,
    }
  }
  const thresh = Math.round(otsu.bgMean + (otsu.fgMean - otsu.bgMean) * 0.48)
  const rawMask = new Uint8Array(dw * dh)
  for (let i = 0; i < dp.length; i++) rawMask[i] = dp[i] >= thresh ? 1 : 0

  const closeR = Math.max(2, Math.round(Math.min(dw, dh) * 0.014))
  const openR = Math.max(1, Math.round(Math.min(dw, dh) * 0.006))
  let cleaned = morphErode(morphDilate(rawMask, dw, dh, closeR), dw, dh, closeR)
  cleaned = morphDilate(morphErode(cleaned, dw, dh, openR), dw, dh, openR)

  const labels = new Int32Array(dw * dh)
  const comps = []
  let nextLabel = 1
  const minArea = Math.max(36, Math.round(dw * dh * 0.025))

  for (let i = 0; i < dw * dh; i++) {
    if (!cleaned[i] || labels[i]) continue
    const label = nextLabel++
    const stack = [i]
    labels[i] = label
    const pts = []
    let minX = dw
    let maxX = 0
    let minY = dh
    let maxY = 0
    while (stack.length) {
      const idx = stack.pop()
      const x = idx % dw
      const y = (idx - x) / dw
      pts.push(idx)
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (x > 0 && cleaned[idx - 1] && !labels[idx - 1]) {
        labels[idx - 1] = label
        stack.push(idx - 1)
      }
      if (x < dw - 1 && cleaned[idx + 1] && !labels[idx + 1]) {
        labels[idx + 1] = label
        stack.push(idx + 1)
      }
      if (y > 0 && cleaned[idx - dw] && !labels[idx - dw]) {
        labels[idx - dw] = label
        stack.push(idx - dw)
      }
      if (y < dh - 1 && cleaned[idx + dw] && !labels[idx + dw]) {
        labels[idx + dw] = label
        stack.push(idx + dw)
      }
    }
    if (pts.length < minArea) continue
    const compMask = new Uint8Array(dw * dh)
    for (const idx of pts) compMask[idx] = 1
    const filled = fillInteriorHoles(compMask, dw, dh)
    comps.push({ label, filled, minX, maxX, minY, maxY })
  }

  if (!comps.length) {
    return {
      ok: false,
      reason: '未在 Merge 图中检测到有效膜区域',
      membranes: [],
      threshold: thresh,
    }
  }

  const membranes = comps.map((c, idx) => {
    const mask = c.filled
    let area = 0
    let sx = 0
    let sy = 0
    const interiorVals = []
    for (let y = c.minY; y <= c.maxY; y++) {
      const off = y * dw
      for (let x = c.minX; x <= c.maxX; x++) {
        if (!mask[off + x]) continue
        area++
        sx += x
        sy += y
        if ((x + y) % 2 === 0) interiorVals.push(dp[off + x])
      }
    }
    const cx = sx / area
    const cy = sy / area
    interiorVals.sort((a, b) => a - b)
    const memBg = percentileFromSorted(interiorVals, 0.78)

    const topPts = []
    const botPts = []
    const topCol = new Int32Array(dw).fill(-1)
    const botCol = new Int32Array(dw).fill(-1)
    for (let x = c.minX; x <= c.maxX; x++) {
      let ty = -1
      let by = -1
      for (let y = c.minY; y <= c.maxY; y++) {
        if (mask[y * dw + x]) {
          if (ty < 0) ty = y
          by = y
        }
      }
      topCol[x] = ty
      botCol[x] = by
    }
    const spanX = c.maxX - c.minX
    const trimL = Math.round(c.minX + spanX * 0.15)
    const trimR = Math.round(c.maxX - spanX * 0.15)
    for (let x = trimL; x <= trimR; x++) {
      if (topCol[x] >= 0) topPts.push([x * scaleX, topCol[x] * scaleY])
      if (botCol[x] >= 0) botPts.push([x * scaleX, botCol[x] * scaleY])
    }
    const fitSlope = (arr) => {
      if (arr.length < 6) return 0
      let mx = 0
      let my = 0
      for (const [x, y] of arr) {
        mx += x
        my += y
      }
      mx /= arr.length
      my /= arr.length
      let num = 0
      let den = 0
      for (const [x, y] of arr) {
        num += (x - mx) * (y - my)
        den += (x - mx) * (x - mx)
      }
      return den > 1e-6 ? num / den : 0
    }
    const slope = (fitSlope(topPts) + fitSlope(botPts)) / 2
    const tiltDeg = Math.round(((Math.atan(slope) * 180) / Math.PI) * 100) / 100

    const x0Full = Math.max(0, Math.round(c.minX * scaleX))
    const x1Full = Math.min(mergeImg.w - 1, Math.round((c.maxX + 1) * scaleX) - 1)
    const y0Full = Math.max(0, Math.round(c.minY * scaleY))
    const y1Full = Math.min(mergeImg.h - 1, Math.round((c.maxY + 1) * scaleY) - 1)
    const searchR = Math.max(4, Math.ceil(scaleY * 2.5))
    const contourStep = Math.max(1, Math.round((x1Full - x0Full) / 160))
    const topContour = []
    const botContour = []
    for (let fx = x0Full; fx <= x1Full; fx += contourStep) {
      const dx = Math.max(c.minX, Math.min(c.maxX, Math.floor(fx / scaleX)))
      if (topCol[dx] < 0) continue
      const ty = refineVerticalEdge(
        mergeImg.pixels,
        mergeImg.w,
        mergeImg.h,
        fx,
        topCol[dx] * scaleY,
        thresh,
        'top',
        searchR,
      )
      const by = refineVerticalEdge(
        mergeImg.pixels,
        mergeImg.w,
        mergeImg.h,
        fx,
        (botCol[dx] + 1) * scaleY - 1,
        thresh,
        'bottom',
        searchR,
      )
      if (by - ty >= 6) {
        topContour.push({ x: fx, y: ty })
        botContour.push({ x: fx, y: by })
      }
    }

    const outline = [...topContour, ...botContour.slice().reverse()]
    return {
      id: 'mem-' + (idx + 1),
      bbox: { x: x0Full, y: y0Full, w: x1Full - x0Full + 1, h: y1Full - y0Full + 1 },
      areaRatio: area / (dw * dh),
      centroid: { x: cx * scaleX, y: cy * scaleY },
      tiltDeg,
      tiltWarning: Math.abs(tiltDeg) > 1.2,
      memBg,
      threshold: thresh,
      topContour,
      botContour,
      outline,
      mask,
      maskW: dw,
      maskH: dh,
      scaleX,
      scaleY,
    }
  })

  const imgCx = mergeImg.w / 2
  const imgCy = mergeImg.h / 2
  membranes.sort((a, b) => {
    const diff = b.areaRatio - a.areaRatio
    if (Math.abs(diff) > 0.04) return diff
    const da = Math.hypot(a.centroid.x - imgCx, a.centroid.y - imgCy)
    const db = Math.hypot(b.centroid.x - imgCx, b.centroid.y - imgCy)
    return da - db
  })

  return { ok: true, reason: '', membranes, threshold: thresh }
}

export function membraneVerticalSpanAtX(membrane, x) {
  const dx = Math.floor(x / membrane.scaleX)
  if (dx < 0 || dx >= membrane.maskW) return null
  const { mask, maskW, maskH, scaleY } = membrane
  let top = -1
  let bot = -1
  for (let y = 0; y < maskH; y++) {
    if (mask[y * maskW + dx]) {
      if (top < 0) top = y
      bot = y
    }
  }
  if (top < 0 || bot <= top) return null
  return { top: Math.round(top * scaleY), bot: Math.round((bot + 1) * scaleY) - 1 }
}

export function isPointInMembrane(x, y, membrane, marginPx = 2) {
  const { mask, maskW, maskH, scaleX, scaleY } = membrane
  const mx = Math.max(0, Math.round(marginPx / scaleX))
  const my = Math.max(0, Math.round(marginPx / scaleY))
  const dx = Math.floor(x / scaleX)
  const dy = Math.floor(y / scaleY)
  if (dx < mx || dy < my || dx >= maskW - mx || dy >= maskH - my) return false
  if (!mask[dy * maskW + dx]) return false
  if (mx > 0 && (!mask[dy * maskW + (dx - mx)] || !mask[dy * maskW + (dx + mx)])) return false
  if (my > 0 && (!mask[(dy - my) * maskW + dx] || !mask[(dy + my) * maskW + dx])) return false
  return true
}

// Physics-based Marker & non-sample (pen/edge) column detection inside the membrane.
// Prestained Marker bands & pen marks are dark on Merge and absent on ECL,
// whereas sample chemiluminescent bands are dark on BOTH Merge and ECL.
// Uses local column background (resists edge vignetting/shading) + ECL sample-column shield
// (never lets Marker exclusion invade real ECL sample lanes) + dust-resistant smoothing.
export function detectMarkerColumns(mergeImg, eclImg, membrane) {
  const { w, h, pixels: mp } = mergeImg
  const ep = eclImg ? eclImg.pixels : null
  const { bbox, memBg } = membrane
  const stepX = Math.max(1, Math.round(bbox.w / 240))
  const stepY = Math.max(1, Math.round(bbox.h / 200))

  // Estimate global ECL background & noise floor (MAD) inside membrane
  let eclBg = 240
  let eclMad = 2
  if (ep) {
    const sample = []
    for (let y = bbox.y; y < bbox.y + bbox.h; y += Math.max(2, stepY * 3)) {
      for (let x = bbox.x; x < bbox.x + bbox.w; x += Math.max(2, stepX * 3)) {
        if (isPointInMembrane(x, y, membrane, 4)) sample.push(ep[y * w + x])
      }
    }
    sample.sort((a, b) => a - b)
    if (sample.length) {
      eclBg = percentileFromSorted(sample, 0.85)
      const med = percentileFromSorted(sample, 0.5)
      const devs = sample.map((v) => Math.abs(v - med)).sort((a, b) => a - b)
      eclMad = Math.max(1.5, percentileFromSorted(devs, 0.5))
    }
  }

  const mDarkCut = Math.max(24, Math.min(50, (memBg - membrane.threshold) * 0.38))
  const diffCut = 18
  const eclBandCut = Math.max(22, Math.min(55, eclMad * 5.5))
  const eclHaloCut = Math.max(14, Math.min(32, eclMad * 3.5))

  // Sample columns across membrane width
  const cols = []
  for (let x = bbox.x + 2; x < bbox.x + bbox.w - 2; x += stepX) {
    const span = membraneVerticalSpanAtX(membrane, x)
    if (!span || span.bot - span.top < 20) continue
    // 8% top/bottom margin clears dark cut-edge shadows on thin PVDF/NC strips
    const yMargin = Math.max(6, Math.round((span.bot - span.top) * 0.08))
    const yTop = span.top + yMargin
    const yBot = span.bot - yMargin
    if (yBot - yTop < 12) continue

    // Local column baselines (85th percentile along Y) absorb gradual edge vignetting/shading
    // while clamping against solid-ink columns (which drop far below global memBg).
    const mColVals = []
    const eColVals = []
    for (let y = yTop; y <= yBot; y += stepY) {
      mColVals.push((mp[y * w + x - 1] + mp[y * w + x] + mp[y * w + x + 1]) / 3)
      if (ep) eColVals.push(ep[y * w + x])
    }
    mColVals.sort((a, b) => a - b)
    const colMemP85 = percentileFromSorted(mColVals, 0.85)
    // Allow up to 24 gray-levels of smooth edge vignetting, but never lower baseline into solid ink
    const localMemBg = Math.max(memBg - 24, Math.min(memBg + 12, colMemP85))

    let localEclBg = eclBg
    if (eColVals.length) {
      eColVals.sort((a, b) => a - b)
      const colEclP85 = percentileFromSorted(eColVals, 0.85)
      localEclBg = Math.max(eclBg - 20, Math.min(eclBg + 12, colEclP85))
    }

    // Check coherent ECL sample band presence in this column (7x5 box average rejects 1-3px dust specks)
    let hasEclBand = false
    let eclBandRows = 0
    let eclPeak = 0
    const rowEclDark = ep ? new Float32Array(Math.ceil((yBot - yTop) / stepY) + 1) : null
    if (ep) {
      const rx = Math.min(3, Math.max(1, Math.floor(bbox.w * 0.0025)))
      const ry = Math.min(2, Math.max(1, Math.floor((yBot - yTop) * 0.012)))
      let ri = 0
      for (let y = yTop; y <= yBot; y += stepY, ri++) {
        let sum = 0
        let cnt = 0
        const yy0 = Math.max(0, y - ry)
        const yy1 = Math.min(h - 1, y + ry)
        const xx0 = Math.max(0, x - rx)
        const xx1 = Math.min(w - 1, x + rx)
        for (let yy = yy0; yy <= yy1; yy++) {
          const off = yy * w
          for (let xx = xx0; xx <= xx1; xx++) {
            sum += ep[off + xx]
            cnt++
          }
        }
        const eAvg = cnt ? sum / cnt : localEclBg
        const eDark = Math.max(0, localEclBg - eAvg)
        rowEclDark[ri] = eDark
        if (eDark > eclPeak) eclPeak = eDark
        if (eDark >= eclBandCut) eclBandRows++
      }
      const minBandRows = Math.max(2, Math.round(((yBot - yTop) / stepY) * 0.03))
      hasEclBand = eclPeak >= eclBandCut * 1.2 && eclBandRows >= minBandRows
    }

    let totalRows = 0
    let mergeOnlyRows = 0
    let inBand = false
    let runStart = 0
    let runLen = 0
    let runPeak = 0
    const bands = []

    const nRowSamples = rowEclDark ? rowEclDark.length : 0
    for (let y = yTop, ri = 0; y <= yBot; y += stepY, ri++) {
      totalRows++
      const mVal = (mp[y * w + x - 1] + mp[y * w + x] + mp[y * w + x + 1]) / 3
      const mDark = Math.max(0, localMemBg - mVal)

      // Check local vertical neighborhood (+/- 2 sampled rows) for ECL signal to suppress band-halo jitter
      let nearEcl = false
      let eDark = 0
      if (rowEclDark) {
        const r0 = Math.max(0, ri - 2)
        const r1 = Math.min(nRowSamples - 1, ri + 2)
        for (let k = r0; k <= r1; k++) {
          if (rowEclDark[k] > eDark) eDark = rowEclDark[k]
        }
        if (eDark >= eclHaloCut) nearEcl = true
      }

      const mergeOnly = ep
        ? !nearEcl && mDark >= mDarkCut && mDark - eDark >= diffCut
        : mDark >= mDarkCut

      if (mergeOnly) {
        mergeOnlyRows++
        if (!inBand) {
          inBand = true
          runStart = y
          runLen = 1
          runPeak = mDark
        } else {
          runLen++
          if (mDark > runPeak) runPeak = mDark
        }
      } else if (inBand) {
        // Ignore single-row dust specks unless clearly strong
        if (runLen >= 2 || runPeak >= mDarkCut * 1.35) {
          bands.push({ x, y: Math.round((runStart + y) / 2), strength: runPeak })
        }
        inBand = false
      }
    }
    if (inBand && (runLen >= 2 || runPeak >= mDarkCut * 1.35)) {
      bands.push({ x, y: Math.round((runStart + yBot) / 2), strength: runPeak })
    }

    const ratio = mergeOnlyRows / Math.max(1, totalRows)
    const relX = (x - bbox.x) / bbox.w
    const isNearEdge = relX < 0.16 || relX > 0.84

    // Merge close band detections vertically
    const minSep = Math.max(6, Math.round((yBot - yTop) * 0.04))
    const mergedBands = []
    for (const b of bands) {
      const prev = mergedBands[mergedBands.length - 1]
      if (prev && b.y - prev.y < minSep) {
        if (b.strength > prev.strength) mergedBands[mergedBands.length - 1] = b
      } else {
        mergedBands.push(b)
      }
    }

    // Raw Merge-only trigger (ECL sample-column shield applied after 2-column continuity filter)
    const rawMarkerCol = isNearEdge
      ? (ratio >= 0.08 && mergedBands.length >= 2) || ratio >= 0.13
      : (ratio >= 0.08 && mergedBands.length >= 2) || ratio >= 0.16

    cols.push({ x, bands: mergedBands, ratio, eclPeak, hasEclBandRaw: hasEclBand, hasEclBand: false, rawMarkerCol, isMarkerCol: false })
  }

  // Filter ECL sample-column shield: require >= 2 adjacent columns AND >= 20% of global ECL peak
  // so stray 2-3px dust specks over a Marker/margin never disable Marker exclusion.
  let globalEclPeak = 0
  for (const c of cols) {
    if (c.eclPeak > globalEclPeak) globalEclPeak = c.eclPeak
  }
  const relEclCut = globalEclPeak * 0.2
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i]
    const strong = c.hasEclBandRaw && c.eclPeak >= relEclCut
    const leftOk = i > 0 && cols[i - 1].hasEclBandRaw && cols[i - 1].eclPeak >= relEclCut
    const rightOk = i + 1 < cols.length && cols[i + 1].hasEclBandRaw && cols[i + 1].eclPeak >= relEclCut
    c.hasEclBand = strong && (leftOk || rightOk)
    c.isMarkerCol = c.rawMarkerCol && !c.hasEclBand
  }

  const colHits = cols.filter((c) => c.isMarkerCol)
  if (!colHits.length) return []

  // Helper: check if any coherent ECL sample column lies strictly between xA and xB
  const hasEclBetween = (xA, xB) => {
    const lo = Math.min(xA, xB)
    const hi = Math.max(xA, xB)
    for (const c of cols) {
      if (c.x >= lo && c.x <= hi && c.hasEclBand) return true
    }
    return false
  }

  // Group adjacent hit columns into contiguous exclusion zones, NEVER bridging across an ECL sample lane
  const maxGap = Math.max(stepX * 3, Math.round(bbox.w * 0.022))
  const clusters = []
  let cur = null
  for (const col of colHits) {
    if (!cur || col.x - cur.x2 > maxGap || hasEclBetween(cur.x2, col.x)) {
      cur = { x1: col.x, x2: col.x, cols: [col] }
      clusters.push(cur)
    } else {
      cur.x2 = col.x
      cur.cols.push(col)
    }
  }

  // Tight inner padding (0.4% of membrane width, ~3-5px) prevents creeping onto adjacent sample bands
  const pad = Math.max(2, Math.round(bbox.w * 0.004))
  const rawZones = []
  for (const cl of clusters) {
    const rawW = cl.x2 - cl.x1 + stepX
    // Reject single-pixel specks and impossibly wide smudges (> 24% of membrane width)
    if (rawW > bbox.w * 0.24) continue
    if (cl.cols.length < 2 && rawW < Math.max(5, bbox.w * 0.009)) continue
    const center = (cl.x1 + cl.x2) / 2
    const rel = (center - bbox.x) / bbox.w
    const side = rel < 0.24 ? 'left' : rel > 0.76 ? 'right' : 'middle'
    let x1 = Math.max(bbox.x, cl.x1 - pad)
    let x2 = Math.min(bbox.x + bbox.w, cl.x2 + stepX + pad)
    // CRITICAL: Any left/right Marker near the membrane edge MUST swallow the outer margin
    // (including handwritten pen marks) ONLY if no ECL sample lane sits outside it!
    if (side === 'left' && x1 - bbox.x < bbox.w * 0.18 && !hasEclBetween(bbox.x, x1)) x1 = bbox.x
    if (side === 'right' && bbox.x + bbox.w - x2 < bbox.w * 0.18 && !hasEclBetween(x2, bbox.x + bbox.w)) {
      x2 = bbox.x + bbox.w
    }

    // Final ECL guardrail: trim inner edges so an exclusion zone NEVER overlaps an ECL sample column
    const eclClearance = Math.max(2, stepX)
    if (side === 'left' || side === 'middle') {
      for (const c of cols) {
        if (c.hasEclBand && c.x >= cl.x1 && c.x <= x2) {
          x2 = Math.min(x2, c.x - eclClearance)
          break
        }
      }
    }
    if (side === 'right' || side === 'middle') {
      for (let i = cols.length - 1; i >= 0; i--) {
        const c = cols[i]
        if (c.hasEclBand && c.x >= x1 && c.x <= cl.x2 + stepX) {
          x1 = Math.max(x1, c.x + eclClearance)
          break
        }
      }
    }
    if (x2 - x1 < Math.max(5, stepX * 2)) continue

    const midCol = cl.cols[Math.floor(cl.cols.length / 2)]
    rawZones.push({
      x1: Math.round(x1),
      x2: Math.round(x2),
      side,
      source: 'auto',
      bands: midCol.bands.map((b) => ({ x: Math.round(center), y: b.y })),
    })
  }

  // Merge overlapping/adjacent zones (e.g. pen mark + edge Marker), NEVER merging across an ECL sample lane
  rawZones.sort((a, b) => a.x1 - b.x1)
  const zones = []
  for (const z of rawZones) {
    const prev = zones[zones.length - 1]
    if (prev && z.x1 <= prev.x2 + Math.round(bbox.w * 0.015) && !hasEclBetween(prev.x2, z.x1)) {
      prev.x2 = Math.max(prev.x2, z.x2)
      if (z.bands.length > prev.bands.length) prev.bands = z.bands
    } else {
      zones.push({ ...z, id: 'ex-' + (zones.length + 1) })
    }
  }
  return zones
}

// Compute contiguous valid sample intervals inside membrane, split by Marker exclusion zones.
// Never bridges across a middle Marker zone!
export function computeValidIntervals(membrane, exclusions = []) {
  const { bbox } = membrane
  const edgeMargin = Math.max(3, Math.round(bbox.w * 0.008))
  const minH = bbox.h * 0.45
  let memL = bbox.x + edgeMargin
  let memR = bbox.x + bbox.w - edgeMargin
  for (let x = bbox.x; x < bbox.x + bbox.w; x++) {
    const sp = membraneVerticalSpanAtX(membrane, x)
    if (sp && sp.bot - sp.top >= minH) {
      memL = x + edgeMargin
      break
    }
  }
  for (let x = bbox.x + bbox.w - 1; x >= bbox.x; x--) {
    const sp = membraneVerticalSpanAtX(membrane, x)
    if (sp && sp.bot - sp.top >= minH) {
      memR = x - edgeMargin
      break
    }
  }
  if (memR - memL < 16) return []

  const sortedEx = (exclusions || [])
    .filter((e) => Number.isFinite(e.x1) && Number.isFinite(e.x2) && e.x2 > e.x1)
    .map((e) => ({ x1: Math.max(memL, e.x1), x2: Math.min(memR, e.x2) }))
    .filter((e) => e.x2 > e.x1)
    .sort((a, b) => a.x1 - b.x1)

  const mergedEx = []
  for (const e of sortedEx) {
    const prev = mergedEx[mergedEx.length - 1]
    if (prev && e.x1 <= prev.x2) prev.x2 = Math.max(prev.x2, e.x2)
    else mergedEx.push({ ...e })
  }

  const rawIntervals = []
  let cursor = memL
  for (const e of mergedEx) {
    if (e.x1 - cursor >= 20) {
      rawIntervals.push({ x1: Math.round(cursor), x2: Math.round(e.x1) })
    }
    cursor = Math.max(cursor, e.x2)
  }
  if (memR - cursor >= 20) {
    rawIntervals.push({ x1: Math.round(cursor), x2: Math.round(memR) })
  }

  // Filter out narrow edge slivers (< 15% of membrane width) when real wide sample intervals exist.
  const wide = rawIntervals.filter((iv) => iv.x2 - iv.x1 >= bbox.w * 0.15)
  const chosen = wide.length ? wide : rawIntervals
  return chosen.map((iv, idx) => ({ id: 'iv-' + (idx + 1), ...iv }))
}

export function safeVerticalBounds(membrane, x1, x2, marginPx = 4) {
  let maxTop = 0
  let minBot = Infinity
  const step = Math.max(1, Math.round((x2 - x1) / 80))
  let validCols = 0
  for (let x = x1; x <= x2; x += step) {
    const sp = membraneVerticalSpanAtX(membrane, x)
    if (!sp) return null
    if (sp.top > maxTop) maxTop = sp.top
    if (sp.bot < minBot) minBot = sp.bot
    validCols++
  }
  if (!validCols || minBot - maxTop <= marginPx * 2 + 8) return null
  return { top: Math.round(maxTop + marginPx), bot: Math.round(minBot - marginPx) }
}

export function verifyCropBox(box, imgW, imgH, membrane = null, exclusions = []) {
  const reasons = []
  if (!box || box.w < 2 || box.h < 2) {
    return { valid: false, outsideMembraneRatio: 1, overlappingExclusions: [], reasons: ['选区尺寸无效'] }
  }
  if (box.x < 0 || box.y < 0 || box.x + box.w > imgW || box.y + box.h > imgH) {
    reasons.push('选区超出图像画幅范围')
  }
  let outsideMembraneRatio = 0
  if (membrane) {
    const nx = Math.min(48, Math.max(12, Math.round(box.w / 10)))
    const ny = Math.min(24, Math.max(8, Math.round(box.h / 6)))
    let outside = 0
    let total = 0
    for (let iy = 0; iy <= ny; iy++) {
      const y = box.y + (box.h * iy) / ny
      for (let ix = 0; ix <= nx; ix++) {
        const x = box.x + (box.w * ix) / nx
        total++
        if (!isPointInMembrane(x, y, membrane, 1)) outside++
      }
    }
    outsideMembraneRatio = outside / total
    if (outsideMembraneRatio > 0.005) {
      reasons.push('选区越过真实膜边界（约 ' + Math.round(outsideMembraneRatio * 100) + '% 位于膜外）')
    }
  }
  const overlappingExclusions = []
  for (const ex of exclusions || []) {
    // Allow 4px edge-grazing tolerance so snug manual crop boxes next to dashed Marker guides don't falsely turn red
    const overlapPx = Math.min(box.x + box.w, ex.x2) - Math.max(box.x, ex.x1)
    if (overlapPx > 4) {
      overlappingExclusions.push(ex)
    }
  }
  if (overlappingExclusions.length) {
    reasons.push('选区与 Marker 禁选区重叠')
  }
  return {
    valid: reasons.length === 0,
    outsideMembraneRatio,
    overlappingExclusions,
    reasons,
  }
}

// Detect ECL target band strictly inside valid sample interval [sx1, sx2] x [safeTop, safeBot].
// Uses per-column local background baseline + ECL-first horizontal anchoring so faint/missed Markers
// never stretch the crop box into Marker lanes, while preserving genuine blank/KO outer lanes.
function detectEclBandInInterval(eclImg, sx1, sx2, safeTop, safeBot, opts = {}) {
  const { w, pixels: p } = eclImg
  const sw = sx2 - sx1
  const sh = safeBot - safeTop
  if (sw < 16 || sh < 12) return null

  const stepX = Math.max(1, Math.round(sw / 160))
  const stepY = Math.max(1, Math.round(sh / 100))

  // Compute per-column local background (85th percentile along y) to reject diffuse horizontal/vertical smudges
  const colXs = []
  for (let x = sx1; x <= sx2; x += stepX) colXs.push(x)
  const colBg = new Float32Array(colXs.length)
  const allDiffs = []

  for (let ci = 0; ci < colXs.length; ci++) {
    const x = colXs[ci]
    const vals = []
    for (let y = safeTop; y <= safeBot; y += stepY) vals.push(p[y * w + x])
    vals.sort((a, b) => a - b)
    const bg = percentileFromSorted(vals, 0.85)
    colBg[ci] = bg
    const med = percentileFromSorted(vals, 0.5)
    for (let k = 0; k < vals.length; k += 2) allDiffs.push(Math.abs(vals[k] - med))
  }
  allDiffs.sort((a, b) => a - b)
  const mad = Math.max(1.5, percentileFromSorted(allDiffs, 0.5))
  const darkCut = Math.max(12, mad * 4.5)

  // Compute per-row band signal using horizontally smoothed darkness above each column's local background
  const rowScore = new Float32Array(sh + 1)
  for (let y = safeTop; y <= safeBot; y++) {
    const off = y * w
    let sum = 0
    for (let ci = 1; ci < colXs.length - 1; ci++) {
      const x = colXs[ci]
      const avg = (p[off + x - 1] + p[off + x] + p[off + x + 1]) / 3
      const d = colBg[ci] - avg
      if (d > darkCut) sum += d
    }
    rowScore[y - safeTop] = sum
  }

  // Smooth vertically over 3px
  let bestY = safeTop + Math.floor(sh / 2)
  let bestVal = 0
  for (let i = 0; i < rowScore.length; i++) {
    const v =
      ((rowScore[Math.max(0, i - 1)] || 0) +
        rowScore[i] +
        (rowScore[Math.min(rowScore.length - 1, i + 1)] || 0)) /
      3
    if (v > bestVal) {
      bestVal = v
      bestY = safeTop + i
    }
  }

  const minRequiredScore = Math.max(30, colXs.length * 0.03 * darkCut)
  if (bestVal < minRequiredScore) return null

  // Expand vertically from bestY while signal stays above 20% of peak (tight band hug, resists smudge)
  const threshRow = bestVal * 0.2
  let sigTop = bestY
  let sigBot = bestY
  while (sigTop > safeTop && rowScore[sigTop - 1 - safeTop] >= threshRow) sigTop--
  while (sigBot < safeBot && rowScore[sigBot + 1 - safeTop] >= threshRow) sigBot++

  const bandH = Math.max(6, sigBot - sigTop + 1)
  const padY = Math.max(14, Math.min(Math.round(bandH * 0.85), Math.min(48, Math.round(sh * 0.22))))
  const cropTop = Math.max(safeTop, sigTop - padY)
  const cropBot = Math.min(safeBot, sigBot + padY)
  const cropH = cropBot - cropTop + 1
  if (cropH < 8) return null

  // Count visible dark peaks & record peak centers inside [sx1, sx2]
  let peaks = 0
  let inPeak = false
  let peakStartX = 0
  let lastPeakX = -999
  const peakCenters = []
  const minPeakGap = Math.max(6, Math.round(sw * 0.02))
  for (let ci = 0; ci < colXs.length; ci++) {
    const x = colXs[ci]
    let darkRows = 0
    for (let y = sigTop; y <= sigBot; y++) {
      if (colBg[ci] - p[y * w + x] > darkCut) darkRows++
    }
    if (darkRows >= Math.max(2, Math.round(bandH * 0.35))) {
      if (!inPeak && x - lastPeakX > minPeakGap) {
        peaks++
        peakStartX = x
        lastPeakX = x
      }
      inPeak = true
    } else {
      if (inPeak) {
        peakCenters.push(Math.round((peakStartX + colXs[Math.max(0, ci - 1)]) / 2))
      }
      inPeak = false
    }
  }
  if (inPeak) peakCenters.push(Math.round((peakStartX + colXs[colXs.length - 1]) / 2))

  // Estimate total lane count across full marker-to-marker span [sx1, sx2] using inter-band pitch
  // so blank/KO/IgG-control lanes are preserved instead of undercounted.
  let estimatedLanes = peaks
  if (peakCenters.length >= 2) {
    const diffs = []
    for (let i = 1; i < peakCenters.length; i++) {
      const d = peakCenters[i] - peakCenters[i - 1]
      if (d >= 14) diffs.push(d)
    }
    if (diffs.length) {
      diffs.sort((a, b) => a - b)
      const baseGap = diffs[0]
      const normalGaps = diffs.filter((d) => d <= baseGap * 1.65)
      const pitch = normalGaps[Math.floor(normalGaps.length / 2)]
      if (pitch >= 14) {
        const est = Math.round(sw / pitch)
        if (est >= peaks && est <= 24) estimatedLanes = est
      }
    }
  }

  // ECL-first horizontal anchoring: fit regular ECL band islands inside [sx1, sx2].
  // On loading controls (or blots where all expected lanes are visible, or >= 5 clean regular bands),
  // anchor tightly to [firstBand.cx - 0.52*pitch, lastBand.cx + 0.52*pitch] so faint/missed Markers
  // on either side NEVER pull the crop box over Marker lanes or invent phantom lane counts.
  let finalL = sx1
  let finalR = sx2
  const rawBox = clip({ x: sx1, y: cropTop, w: sx2 - sx1, h: cropH }, eclImg.w, eclImg.h)
  const isLC = !!opts.isLoadingControl
  const expectedLanes = Number(opts.expectedLanes) || 0
  const eclFit = analyzeEclSampleLanes(eclImg, rawBox, null, { isLoadingControl: isLC })
  if (
    eclFit.peakCount >= 3 &&
    eclFit.pitch >= 16 &&
    eclFit.conf >= 0.62 &&
    Number.isFinite(eclFit.firstCx) &&
    Number.isFinite(eclFit.lastCx)
  ) {
    const spanLanes = eclFit.spanLanes || eclFit.lanes
    const sidePad = Math.max(8, Math.round(eclFit.pitch * 0.16))
    const rawTightL = Math.round(eclFit.firstCx - eclFit.pitch * 0.52)
    const rawTightR = Math.round(eclFit.lastCx + eclFit.pitch * 0.52)
    const tightL = Math.max(
      sx1,
      Number.isFinite(eclFit.firstX1) ? Math.min(rawTightL, Math.round(eclFit.firstX1 - sidePad)) : rawTightL,
    )
    const tightR = Math.min(
      sx2,
      Number.isFinite(eclFit.lastX2) ? Math.max(rawTightR, Math.round(eclFit.lastX2 + sidePad)) : rawTightR,
    )
    const bothMarkersBounded = !!(opts.hasLeftMarker && opts.hasRightMarker)
    const shouldTightHug =
      isLC ||
      (expectedLanes > 0 && spanLanes >= expectedLanes) ||
      (expectedLanes <= 0 && !bothMarkersBounded && eclFit.peakCount >= 5 && eclFit.conf >= 0.72)
    if (shouldTightHug && tightR - tightL >= Math.max(40, eclFit.pitch * 2)) {
      finalL = tightL
      finalR = tightR
      estimatedLanes = spanLanes
    } else if (expectedLanes > 0 && spanLanes < expectedLanes) {
      // Target protein with genuine blank/KO outer lanes: keep blank lanes, but cap excess missed-Marker slack
      const maxExtra = Math.round((expectedLanes - spanLanes + 0.65) * eclFit.pitch)
      finalL = Math.max(sx1, Math.round(eclFit.firstCx - maxExtra))
      finalR = Math.min(sx2, Math.round(eclFit.lastCx + maxExtra))
    }
  }

  const box = clip({ x: finalL, y: cropTop, w: Math.max(16, finalR - finalL), h: cropH }, eclImg.w, eclImg.h)
  return {
    box,
    detectedPeaks: peaks,
    estimatedLanes,
    peakScore: bestVal * Math.sqrt(sw),
    bandSpanY: [sigTop, sigBot],
  }
}

export function analyzePair(eclImg, mergeImg, opts = {}) {
  const baseResult = {
    ok: false,
    status: 'manual_required',
    box: null,
    boxSource: 'manual',
    membranes: [],
    membraneIndex: 0,
    exclusions: [],
    intervals: [],
    intervalIndex: 0,
    detectedPeaks: 0,
    estimatedLanes: 0,
    tiltDeg: 0,
    tiltWarning: false,
    multiMembrane: false,
    reasons: [],
  }

  if (!eclImg) return { ...baseResult, reasons: ['缺少 ECL 发光图'] }
  if (!mergeImg) {
    return { ...baseResult, reasons: ['未关联 Merge 对照图，无法识别膜边界与 Marker，请手动框选'] }
  }
  if (eclImg.w !== mergeImg.w || eclImg.h !== mergeImg.h) {
    return { ...baseResult, reasons: ['ECL 与 Merge 图像尺寸不一致，无法自动配准，请手动框选'] }
  }

  const workEcl = isLeveled(opts.leveling) ? resampleLeveled(eclImg, opts.leveling, 255) : eclImg
  const workMerge = isLeveled(opts.leveling) ? resampleLeveled(mergeImg, opts.leveling, 0) : mergeImg

  const seg = segmentMembranes(workMerge)
  if (!seg.ok || !seg.membranes.length) {
    return { ...baseResult, reasons: [seg.reason || '未识别到有效膜区域，请手动框选'] }
  }

  const membranes = seg.membranes
  const membraneIndex = Math.max(0, Math.min(membranes.length - 1, opts.membraneIndex ?? 0))
  const membrane = membranes[membraneIndex]
  const multiMembrane = membranes.length > 1

  const exclusions = Array.isArray(opts.exclusions)
    ? opts.exclusions
    : detectMarkerColumns(workMerge, workEcl, membrane)

  let intervals = computeValidIntervals(membrane, exclusions)
  if (opts.sampleBounds && Number.isFinite(opts.sampleBounds.x1) && Number.isFinite(opts.sampleBounds.x2)) {
    const x1 = Math.max(0, Math.min(workEcl.w - 4, Math.round(opts.sampleBounds.x1)))
    const x2 = Math.max(x1 + 4, Math.min(workEcl.w, Math.round(opts.sampleBounds.x2)))
    intervals = [{ id: 'iv-manual', x1, x2 }]
  }

  const reasons = []
  if (membrane.tiltWarning) {
    reasons.push(
      '检测到膜倾斜约 ' +
        Math.abs(membrane.tiltDeg).toFixed(1) +
        '°，建议先使用「两点调平」再识别或框选',
    )
  }
  if (multiMembrane) {
    reasons.push('检测到 ' + membranes.length + ' 片候选膜区域，请确认所选膜片')
  }

  if (!intervals.length) {
    reasons.push('排除 Marker 禁选区后无有效连续样本区间，请调整禁选区或手动框选')
    return {
      ...baseResult,
      membranes,
      membraneIndex,
      exclusions,
      intervals,
      tiltDeg: membrane.tiltDeg,
      tiltWarning: membrane.tiltWarning,
      multiMembrane,
      reasons,
    }
  }

  const detOpts = {
    isLoadingControl: !!opts.isLoadingControl,
    expectedLanes: Number(opts.expectedLanes) || 0,
    hasLeftMarker: exclusions.some((e) => e.side === 'left'),
    hasRightMarker: exclusions.some((e) => e.side === 'right'),
  }
  const evals = intervals.map((iv) => {
    const vSpan = safeVerticalBounds(membrane, iv.x1, iv.x2, 4)
    if (!vSpan) return { iv, vSpan: null, det: null }
    const det = detectEclBandInInterval(workEcl, iv.x1, iv.x2, vSpan.top, vSpan.bot, detOpts)
    return { iv, vSpan, det }
  })

  let intervalIndex = opts.intervalIndex
  if (intervalIndex === undefined || intervalIndex === null || intervalIndex < 0 || intervalIndex >= intervals.length) {
    intervalIndex = 0
    let bestScore = -1
    evals.forEach((ev, idx) => {
      const sc = ev.det ? ev.det.peakScore : -1
      if (sc > bestScore) {
        bestScore = sc
        intervalIndex = idx
      }
    })
  }

  const chosen = evals[intervalIndex]
  if (!chosen.vSpan) {
    reasons.push('膜倾斜或有效高度不足，无法在膜内安全放置水平选框，请先调平或手动框选')
    return {
      ...baseResult,
      membranes,
      membraneIndex,
      exclusions,
      intervals,
      intervalIndex,
      tiltDeg: membrane.tiltDeg,
      tiltWarning: membrane.tiltWarning,
      multiMembrane,
      reasons,
    }
  }

  if (!chosen.det) {
    reasons.push('有效样本区域内未检测到明显发光条带，请手动框选目标区域')
    return {
      ...baseResult,
      membranes,
      membraneIndex,
      exclusions,
      intervals,
      intervalIndex,
      tiltDeg: membrane.tiltDeg,
      tiltWarning: membrane.tiltWarning,
      multiMembrane,
      reasons,
    }
  }

  const markerEst = estimateLanesFromMarkers(chosen.det.box, exclusions, chosen.det.estimatedLanes, workMerge, null, workEcl, detOpts)
  let finalEstimatedLanes = markerEst >= 2 ? markerEst : chosen.det.estimatedLanes

  const check = verifyCropBox(chosen.det.box, workEcl.w, workEcl.h, membrane, exclusions)
  if (!check.valid) {
    reasons.push(...check.reasons)
    reasons.push('自动建议未通过安全核查，已拒绝生成越界大框，请先调平或手动框选')
    return {
      ...baseResult,
      membranes,
      membraneIndex,
      exclusions,
      intervals,
      intervalIndex,
      detectedPeaks: chosen.det.detectedPeaks,
      estimatedLanes: finalEstimatedLanes,
      markerEstimatedLanes: markerEst,
      tiltDeg: membrane.tiltDeg,
      tiltWarning: membrane.tiltWarning,
      multiMembrane,
      reasons,
    }
  }

  return {
    ok: true,
    status: membrane.tiltWarning ? 'auto_tilt_warn' : 'auto_ok',
    box: chosen.det.box,
    boxSource: 'auto',
    membranes,
    membraneIndex,
    exclusions,
    intervals,
    intervalIndex,
    detectedPeaks: chosen.det.detectedPeaks,
    estimatedLanes: finalEstimatedLanes,
    markerEstimatedLanes: markerEst,
    tiltDeg: membrane.tiltDeg,
    tiltWarning: membrane.tiltWarning,
    multiMembrane,
    reasons,
  }
}

// Measure the TRUE physical Marker ladder band width inside a Merge exclusion zone
// (ignoring exclusion safety padding and handwritten margin labels such as "ASC" on membrane edges).
function measureTrueMarkerFromMerge(mergeImg, ex, box, leveling) {
  if (!mergeImg || !mergeImg.pixels || !ex) return null
  const x1 = Math.max(0, Math.floor(Math.min(Number(ex.x1) || 0, Number(ex.x2) || 0)))
  const x2 = Math.min(mergeImg.w, Math.ceil(Math.max(Number(ex.x1) || 0, Number(ex.x2) || 0)))
  const exW = x2 - x1
  if (exW < 14) return null
  // Scan vertically across the membrane body (14%..86% of height) so periodic ladder rungs dominate
  const y1 = Math.max(0, Math.floor(mergeImg.h * 0.14))
  const y2 = Math.min(mergeImg.h, Math.ceil(mergeImg.h * 0.86))
  const scanH = y2 - y1
  if (scanH < 30) return null
  const strip = cropLeveledPixels(mergeImg, { x: x1, y: y1, w: exW, h: scanH }, leveling, 255)
  const stepY = Math.max(1, Math.floor(scanH / 160))
  const colScore = new Float32Array(exW)
  for (let cx = 0; cx < exW; cx++) {
    const colVals = []
    for (let cy = 0; cy < scanH; cy += stepY) colVals.push(strip[cy * exW + cx])
    const sorted = colVals.slice().sort((a, b) => a - b)
    const n = sorted.length
    const p85 = sorted[Math.min(n - 1, Math.floor(n * 0.85))]
    const p15 = sorted[Math.floor(n * 0.15)]
    const contrast = p85 > 95 ? Math.max(0, p85 - p15) : 0
    if (contrast < 14) {
      colScore[cx] = 0
      continue
    }
    // Count distinct dark ladder rungs separated by bright membrane gaps along Y
    // (prestained Marker ladders have 4-10 periodic rungs; Sharpie handwriting is 1-2 dark patches)
    const darkCut = p85 - Math.max(18, contrast * 0.38)
    let rungs = 0
    let inDark = false
    let brightRun = 2
    for (let i = 0; i < colVals.length; i++) {
      if (colVals[i] < darkCut) {
        if (!inDark && brightRun >= 2) {
          rungs++
          inDark = true
        }
        brightRun = 0
      } else {
        inDark = false
        brightRun++
      }
    }
    colScore[cx] = contrast * (1 + Math.min(6, rungs) * 0.65)
  }
  // Smooth with 5-px box filter to suppress single-pixel noise
  const smooth = new Float32Array(exW)
  let globalMax = 0
  for (let cx = 0; cx < exW; cx++) {
    let s = 0,
      c = 0
    for (let dx = -2; dx <= 2; dx++) {
      const k = cx + dx
      if (k >= 0 && k < exW) {
        s += colScore[k]
        c++
      }
    }
    smooth[cx] = c ? s / c : 0
    if (smooth[cx] > globalMax) globalMax = smooth[cx]
  }
  if (globalMax < 16) return null
  // Partition into contiguous horizontal clusters and pick the inner ladder cluster closest to the sample box
  // (handwriting always sits on the outer membrane edge, while the Marker lane borders the sample lanes)
  const clusterCut = globalMax * 0.35
  const clusters = []
  let start = -1
  for (let cx = 0; cx <= exW; cx++) {
    const on = cx < exW && smooth[cx] >= clusterCut
    if (on && start < 0) start = cx
    else if (!on && start >= 0) {
      const end = cx - 1
      if (end - start + 1 >= 10) {
        let pIdx = start,
          pVal = 0
        for (let k = start; k <= end; k++) {
          if (smooth[k] > pVal) {
            pVal = smooth[k]
            pIdx = k
          }
        }
        clusters.push({ start, end, peakIdx: pIdx, peakVal: pVal })
      }
      start = -1
    }
  }
  if (!clusters.length) return null
  const strong = clusters.filter((cl) => cl.peakVal >= globalMax * 0.55)
  const pool = strong.length ? strong : clusters
  const boxCenterX = box.x + box.w / 2
  const exCenterX = (x1 + x2) / 2
  let chosen = pool[0]
  if (exCenterX < boxCenterX) {
    // Left exclusion: pick the rightmost (closest to sample box) strong cluster
    chosen = pool[pool.length - 1]
  } else if (exCenterX > boxCenterX) {
    // Right exclusion: pick the leftmost (closest to sample box) strong cluster
    chosen = pool[0]
  } else {
    chosen = pool.reduce((a, b) => (b.peakVal > a.peakVal ? b : a), pool[0])
  }
  const half = chosen.peakVal * 0.48
  let left = chosen.peakIdx,
    right = chosen.peakIdx
  while (left > chosen.start && smooth[left - 1] >= half) left--
  while (right < chosen.end && smooth[right + 1] >= half) right++
  const bandFwhm = right - left + 1
  // Reject thin edge shadows / stray handwriting strokes that are far narrower than a real Marker band
  if (bandFwhm < Math.max(20, exW * 0.34)) return null
  // Physical gel comb pitch ~= 1.18x diffused prestained Marker band FWHM
  const pitch = bandFwhm * 1.18
  if (pitch < Math.max(26, exW * 0.45)) return null
  return {
    pitch: Math.max(26, Math.min(exW * 0.98, pitch)),
    centerX: x1 + (left + right) / 2,
    fwhm: bandFwhm,
  }
}

// Measure center-to-center pitch between adjacent visible ECL bands inside the crop box.
// Directly pins physical comb spacing when >= 2 adjacent lanes contain signal.
function measureEclAdjacentBandPitch(eclImg, box, leveling, refPitch = 0) {
  if (!eclImg || !eclImg.pixels || !box || box.w < 40 || box.h < 12) return 0
  const px = cropLeveledPixels(eclImg, box, leveling, 255)
  const w = Math.max(1, Math.round(box.w))
  const h = Math.max(1, Math.round(box.h))
  const sampleAll = []
  const stepX = Math.max(1, Math.floor(w / 180))
  const stepY = Math.max(1, Math.floor(h / 80))
  for (let y = 0; y < h; y += stepY) {
    for (let x = 0; x < w; x += stepX) sampleAll.push(px[y * w + x])
  }
  if (!sampleAll.length) return 0
  sampleAll.sort((a, b) => a - b)
  const bg = sampleAll[Math.min(sampleAll.length - 1, Math.floor(sampleAll.length * 0.88))]
  if (bg < 60) return 0

  const raw = new Float32Array(w)
  for (let x = 0; x < w; x++) {
    let darkSum = 0
    let darkMax = 0
    let n = 0
    for (let y = 0; y < h; y += stepY) {
      const d = Math.max(0, bg - px[y * w + x])
      if (d > 10) darkSum += d
      if (d > darkMax) darkMax = d
      n++
    }
    raw[x] = (darkSum / Math.max(1, n)) * 0.6 + darkMax * 0.4
  }
  const rad = Math.max(2, Math.min(12, Math.round(w * 0.015)))
  const smooth = new Float32Array(w)
  let maxSig = 0
  for (let x = 0; x < w; x++) {
    let s = 0,
      c = 0
    for (let dx = -rad; dx <= rad; dx++) {
      const k = x + dx
      if (k >= 0 && k < w) {
        s += raw[k]
        c++
      }
    }
    smooth[x] = c ? s / c : 0
    if (smooth[x] > maxSig) maxSig = smooth[x]
  }
  if (maxSig < 16) return 0

  const minSep = Math.max(24, Math.round((refPitch || w / 10) * 0.62))
  const cut = Math.max(12, maxSig * 0.24)
  const cand = []
  for (let x = 2; x < w - 2; x++) {
    if (smooth[x] >= cut && smooth[x] >= smooth[x - 1] && smooth[x] >= smooth[x + 1]) {
      cand.push({ x, v: smooth[x] })
    }
  }
  cand.sort((a, b) => b.v - a.v)
  const peaks = []
  for (const c of cand) {
    if (peaks.every((p) => Math.abs(p.x - c.x) >= minSep)) peaks.push(c)
  }
  if (peaks.length < 2) return 0
  peaks.sort((a, b) => a.x - b.x)

  const lo = refPitch > 0 ? refPitch * 0.68 : w / 18
  const hi = refPitch > 0 ? refPitch * 1.32 : w * 0.5
  const gaps = []
  for (let i = 1; i < peaks.length; i++) {
    const g = peaks[i].x - peaks[i - 1].x
    if (g >= lo && g <= hi) gaps.push(g)
  }
  if (!gaps.length) return 0
  gaps.sort((a, b) => a - b)
  const mid = Math.floor(gaps.length / 2)
  return gaps.length % 2 === 1 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2
}

export function isLoadingControlName(name) {
  const s = String(name || '').toLowerCase()
  return /\b(actin|b-actin|beta-actin|gapdh|tubulin|a-tubulin|b-tubulin|hsp90|vinculin|lamin|histone|h3|tbp|cox\s*iv|calnexin|atp1a1|na\/k-atpase|b2m|vdac|ponceau)\b|β-actin|α-tubulin|β2m|内参/i.test(
    s,
  )
}

// ECL-first horizontal band peak & autocorrelation sample lane estimator.
// Operates strictly inside the Marker-excluded sample box.
// Uses vertical core-band focusing + dark-band island counting with valley-prominence merging,
// handling weak/missing lanes (1-2x gap pitch) and falling back to band-width-constrained unbiased ACF.
export function analyzeEclSampleLanes(eclImg, box, leveling = null, opts = {}) {
  if (!eclImg || !eclImg.pixels || !box || !Number.isFinite(box.w) || box.w < 40) {
    return { lanes: 0, spanLanes: 0, peakCount: 0, pitch: 0, acf: 0, conf: 0 }
  }
  const leveled = isLeveled(leveling)
  const cw = leveled ? leveling.canvasW : eclImg.w
  const ch = leveled ? leveling.canvasH : eclImg.h
  const x0 = Math.max(0, Math.round(box.x))
  const x1 = Math.min(cw, Math.round(box.x + box.w))
  const bw = x1 - x0
  const by0 = Math.max(0, Math.round(box.y))
  const by1 = Math.min(ch, Math.round(box.y + box.h))
  const bh = by1 - by0
  if (bw < 40 || bh < 6) return { lanes: 0, spanLanes: 0, peakCount: 0, pitch: 0, acf: 0, conf: 0 }

  // Sample directly in leveled coordinates so tilted/rot180 boxes NEVER read shifted unrotated pixels
  const patch = cropLeveledPixels(eclImg, { x: x0, y: by0, w: bw, h: bh }, leveling, 255)

  // Estimate bright background inside the crop box
  const bgSamples = []
  const syStep = Math.max(1, Math.floor(bh / 24))
  const sxStep = Math.max(4, Math.floor(bw / 64))
  for (let r = 0; r < bh; r += syStep) {
    const ro = r * bw
    for (let c = 0; c < bw; c += sxStep) bgSamples.push(patch[ro + c])
  }
  bgSamples.sort((a, b) => a - b)
  const bg = bgSamples[Math.floor(bgSamples.length * 0.9)] || 245

  // 1. Locate the strongest vertical core row-band (ignores lower faint/partial cleaved bands)
  const rowScore = new Float32Array(bh)
  const colStep = Math.max(2, Math.floor(bw / 180))
  for (let r = 0; r < bh; r++) {
    const ro = r * bw
    let sum = 0
    let cnt = 0
    for (let c = 0; c < bw; c += colStep) {
      const d = bg - patch[ro + c]
      if (d > 8) sum += d
      cnt++
    }
    rowScore[r] = cnt ? sum / cnt : 0
  }
  let bestR = 0
  let bestRowScore = -1
  for (let r = 0; r < bh; r++) {
    if (rowScore[r] > bestRowScore) {
      bestRowScore = rowScore[r]
      bestR = r
    }
  }
  const halfCore = Math.max(3, Math.min(12, Math.round(bh * 0.22)))
  const cr0 = Math.max(0, bestR - halfCore)
  const cr1 = Math.min(bh - 1, bestR + halfCore)

  // 2. Build horizontal darkness profile across the core band
  const prof = new Float32Array(bw)
  const cyStep = Math.max(1, Math.floor((cr1 - cr0) / 10))
  for (let c = 0; c < bw; c++) {
    let sum = 0
    let cnt = 0
    for (let r = cr0; r <= cr1; r += cyStep) {
      const d = bg - patch[r * bw + c]
      if (d > 0) sum += d
      cnt++
    }
    prof[c] = cnt ? sum / cnt : 0
  }

  // Gentle 2-pass box smoothing (keeps tight white inter-lane gaps crisp)
  const smooth = new Float32Array(bw)
  const tmp = new Float32Array(bw)
  const rad = Math.max(2, Math.min(5, Math.round(bw / 220)))
  for (let i = 0; i < bw; i++) {
    let sum = 0
    let cnt = 0
    for (let k = -rad; k <= rad; k++) {
      const j = i + k
      if (j >= 0 && j < bw) { sum += prof[j]; cnt++ }
    }
    tmp[i] = sum / cnt
  }
  for (let i = 0; i < bw; i++) {
    let sum = 0
    let cnt = 0
    for (let k = -rad; k <= rad; k++) {
      const j = i + k
      if (j >= 0 && j < bw) { sum += tmp[j]; cnt++ }
    }
    smooth[i] = sum / cnt
  }

  let maxV = 0
  for (let i = 0; i < bw; i++) if (smooth[i] > maxV) maxV = smooth[i]
  if (maxV < 12) return { lanes: 0, peakCount: 0, pitch: 0, acf: 0, conf: 0 }

  // 3. Connected dark-band island extraction (try multi-threshold, pick cleanest separation)
  const extractIslands = (frac) => {
    const th = Math.max(7, maxV * frac)
    const minW = Math.max(6, Math.round(bw / 85))
    const raw = []
    let inRun = false
    let s = 0
    for (let i = 0; i < bw; i++) {
      if (smooth[i] >= th) {
        if (!inRun) { inRun = true; s = i }
      } else if (inRun) {
        if (i - s >= minW) raw.push({ x1: s, x2: i - 1 })
        inRun = false
      }
    }
    if (inRun && bw - s >= minW) raw.push({ x1: s, x2: bw - 1 })

    const makeIsland = (x1r, x2r) => {
      let peakV = 0
      let peakX = Math.round((x1r + x2r) / 2)
      let wSum = 0
      let wxSum = 0
      for (let i = x1r; i <= x2r; i++) {
        const v = smooth[i]
        if (v > peakV) { peakV = v; peakX = i }
        wSum += v
        wxSum += v * i
      }
      return {
        x1: x1r,
        x2: x2r,
        w: x2r - x1r + 1,
        cx: wSum > 0 ? wxSum / wSum : (x1r + x2r) / 2,
        peakV,
        peakX,
      }
    }

    let islands = raw.map((r) => makeIsland(r.x1, r.x2))
    // Merge adjacent islands if separated only by a shallow dip (prevents splitting flat/overexposed bands)
    let merged = true
    while (merged && islands.length > 1) {
      merged = false
      const next = []
      for (let i = 0; i < islands.length; i++) {
        if (i < islands.length - 1) {
          const a = islands[i]
          const b = islands[i + 1]
          let minValley = Infinity
          for (let x = a.x2; x <= b.x1; x++) {
            if (smooth[x] < minValley) minValley = smooth[x]
          }
          const refPeak = Math.min(a.peakV, b.peakV)
          const gap = b.x1 - a.x2
          const mergedW = b.x2 - a.x1 + 1
          // Avoid merging two already-distinct full-width bands across a real dip
          const looksLikeTwoBands = mergedW > Math.max(a.w, b.w) * 1.65 && minValley < refPeak * 0.85
          if (!looksLikeTwoBands && (minValley > refPeak * 0.68 || (gap <= 2 && minValley > refPeak * 0.5))) {
            next.push(makeIsland(a.x1, b.x2))
            i++
            merged = true
            continue
          }
        }
        next.push(islands[i])
      }
      islands = next
    }
    return islands
  }

  // Evaluate candidate thresholds; mild threshold catches weak lanes, higher thresholds separate blooming strong bands
  const candFracs = [0.22, 0.14, 0.30, 0.42, 0.55, 0.09]
  let bestIslandEval = null
  for (const frac of candFracs) {
    const rawIslands = extractIslands(frac)
    if (rawIslands.length < 3 || rawIslands.length > 24) continue
    const rawGaps = []
    for (let i = 1; i < rawIslands.length; i++) {
      rawGaps.push(rawIslands[i].cx - rawIslands[i - 1].cx)
    }
    const sortedRawGaps = [...rawGaps].sort((a, b) => a - b)
    // Lower-quartile anchor resists both 2x missing-lane gaps and 1.5x fused-pair gaps
    const qIdx = Math.max(0, Math.min(sortedRawGaps.length - 1, Math.floor(sortedRawGaps.length * 0.35)))
    const qGap = sortedRawGaps[qIdx]
    const baseGaps = sortedRawGaps.filter((g) => g >= qGap * 0.72 && g <= qGap * 1.38)
    if (!baseGaps.length) continue
    const pitch = baseGaps.reduce((s, v) => s + v, 0) / baseGaps.length
    const rawWidths = rawIslands.map((it) => it.w).sort((a, b) => a - b)
    const medW = rawWidths[Math.max(0, Math.floor((rawWidths.length - 1) * 0.4))]
    // Physical sanity: center-to-center pitch must exceed typical single-band width
    if (pitch < Math.max(24, medW * 0.92)) continue

    // Decompose fused/blooming adjacent strong bands whose width clearly spans >= 2 lanes
    // Include medW * 1.85 ceiling so symmetric middle-pair fusion (e.g. lanes 2+3 in a 4-lane blot,
    // which inflates raw pitch to 1.5x) is still caught and decomposed accurately.
    const islands = []
    let fusedSplits = 0
    const singleGap = Math.max(0, pitch - medW)
    const fuseThresh = Math.min(Math.max(medW * 1.55, pitch * 1.25), medW * 1.85)
    for (const it of rawIslands) {
      if (it.w > fuseThresh) {
        const pitchByGap = Math.round((it.w + singleGap) / pitch)
        const pitchByW = Math.round(it.w / Math.max(12, medW * 1.15))
        const k = Math.max(2, Math.min(6, it.w > pitch * 1.25 ? pitchByGap : pitchByW))
        const effW = Math.min(medW, it.w / k)
        const span = Math.max(1, it.w - effW)
        for (let j = 0; j < k; j++) {
          const cx = it.x1 + effW * 0.5 + (k > 1 ? (j * span) / (k - 1) : 0)
          islands.push({
            x1: j === 0 ? it.x1 : Math.round(cx - effW * 0.5),
            x2: j === k - 1 ? it.x2 : Math.round(cx + effW * 0.5),
            w: effW,
            cx,
            peakV: it.peakV,
            peakX: Math.round(cx),
          })
        }
        fusedSplits += k - 1
      } else {
        islands.push(it)
      }
    }
    if (islands.length < 3 || islands.length > 24) continue

    const gaps = []
    for (let i = 1; i < islands.length; i++) {
      gaps.push(islands[i].cx - islands[i - 1].cx)
    }
    // Re-estimate pitch after decomposition (critical when symmetric fusion inflated rawGaps)
    let effPitch = pitch
    if (fusedSplits > 0 && gaps.length >= 2) {
      const sg = [...gaps].sort((a, b) => a - b)
      const qg = sg[Math.max(0, Math.min(sg.length - 1, Math.floor(sg.length * 0.35)))]
      const bg2 = sg.filter((g) => g >= qg * 0.72 && g <= qg * 1.38)
      if (bg2.length) {
        const p2 = bg2.reduce((s, v) => s + v, 0) / bg2.length
        if (p2 >= Math.max(24, medW * 0.92)) effPitch = p2
      }
    }
    // Compute regularity & missing-lane steps
    let totalSteps = 0
    let maxRatioErr = 0
    let okGaps = 0
    for (const g of gaps) {
      const steps = Math.max(1, Math.min(3, Math.round(g / effPitch)))
      const err = Math.abs(g / effPitch - steps) / steps
      if (err > maxRatioErr) maxRatioErr = err
      if (err <= 0.28) okGaps++
      totalSteps += steps
    }
    const reg = okGaps / gaps.length
    const spanLanes = 1 + totalSteps
    let lanes = spanLanes
    // Only infer blank outer lanes on non-loading-control blots (loading controls like Actin/GAPDH
    // never have intentional empty outer lanes — wide outer margins are missed faint Markers!)
    if (!opts.isLoadingControl) {
      const leftMargin = islands[0].cx
      const rightMargin = bw - 1 - islands[islands.length - 1].cx
      if (leftMargin > effPitch * 1.15 && leftMargin < effPitch * 1.9) {
        lanes += 1
      }
      if (rightMargin > effPitch * 1.15 && rightMargin < effPitch * 1.9) {
        lanes += 1
      }
    }
    // Penalize any residual abnormally wide island so a higher threshold that cleanly separates bands wins
    const maxIslandW = Math.max(...islands.map((it) => it.w))
    const wideBlobPenalty = maxIslandW > medW * 1.65 ? 0.16 : 0
    // Check consistency with full box width (gentle bonus when span fills box well; prefer native separation)
    const boxEst = Math.round(bw / effPitch)
    const spanRatio = (islands[islands.length - 1].cx - islands[0].cx) / Math.max(1, bw)
    const score =
      reg * 0.55 +
      (1 - Math.min(1, maxRatioErr * 2)) * 0.2 +
      Math.min(1, spanRatio / 0.72) * 0.15 +
      (Math.abs(lanes - boxEst) <= 1 ? 0.1 : 0) +
      (frac === 0.22 ? 0.02 : 0) -
      Math.min(0.06, fusedSplits * 0.015) -
      wideBlobPenalty
    if (!bestIslandEval || score > bestIslandEval.score) {
      bestIslandEval = {
        lanes: Math.max(2, Math.min(24, lanes)),
        spanLanes: Math.max(2, Math.min(24, spanLanes)),
        peakCount: islands.length,
        pitch: Math.round(effPitch),
        firstCx: x0 + islands[0].cx,
        lastCx: x0 + islands[islands.length - 1].cx,
        firstX1: x0 + islands[0].x1,
        lastX2: x0 + islands[islands.length - 1].x2,
        medW,
        conf: Number(Math.min(0.99, Math.max(0.35, score)).toFixed(2)),
        score,
        reg,
      }
    }
  }

  if (bestIslandEval && bestIslandEval.reg >= 0.7 && bestIslandEval.conf >= 0.62) {
    // Recover genuine faint outer ECL bands (weak vs strong mix) at exact +-1*pitch using local noise floor.
    // Prestained Markers have zero ECL signal (~0), so they never pass weakPeakTh.
    const sortedProf = Array.from(smooth).sort((a, b) => a - b)
    const baseN = Math.max(4, Math.floor(sortedProf.length * 0.35))
    const bgMed = sortedProf[Math.floor(baseN * 0.5)] || 0
    const bgDevs = []
    for (let i = 0; i < baseN; i++) bgDevs.push(Math.abs(sortedProf[i] - bgMed))
    bgDevs.sort((a, b) => a - b)
    const bgMad = Math.max(1.2, bgDevs[Math.floor(bgDevs.length * 0.5)] || 1.2)
    const weakPeakTh = Math.max(8, bgMed + bgMad * 4.5)
    const minWeakW = Math.max(4, Math.round(bestIslandEval.medW * 0.3))

    const probeOuterBand = (targetRelX) => {
      const halfWin = Math.round(bestIslandEval.pitch * 0.32)
      const lo = Math.max(0, Math.round(targetRelX - halfWin))
      const hi = Math.min(bw - 1, Math.round(targetRelX + halfWin))
      if (hi - lo < minWeakW) return null
      let pkV = 0
      let pkX = Math.round(targetRelX)
      for (let i = lo; i <= hi; i++) {
        if (smooth[i] > pkV) { pkV = smooth[i]; pkX = i }
      }
      if (pkV < weakPeakTh) return null
      const edgeTh = Math.max(bgMed + bgMad * 2, pkV * 0.45)
      let lx = pkX
      let rx = pkX
      while (lx > lo && smooth[lx - 1] >= edgeTh) lx--
      while (rx < hi && smooth[rx + 1] >= edgeTh) rx++
      if (rx - lx + 1 < minWeakW) return null
      return { cx: (lx + rx) / 2, x1: lx, x2: rx }
    }

    let { lanes, spanLanes, peakCount, pitch: pOut, firstCx, lastCx, firstX1, lastX2 } = bestIslandEval
    for (let step = 0; step < 2; step++) {
      const leftRel = firstCx - x0 - pOut
      if (leftRel < bestIslandEval.medW * 0.25) break
      const hit = probeOuterBand(leftRel)
      if (!hit) break
      lanes = Math.min(24, lanes + 1)
      spanLanes = Math.min(24, spanLanes + 1)
      peakCount += 1
      firstCx = x0 + hit.cx
      firstX1 = Math.min(firstX1, x0 + hit.x1)
    }
    for (let step = 0; step < 2; step++) {
      const rightRel = lastCx - x0 + pOut
      if (rightRel > bw - 1 - bestIslandEval.medW * 0.25) break
      const hit = probeOuterBand(rightRel)
      if (!hit) break
      lanes = Math.min(24, lanes + 1)
      spanLanes = Math.min(24, spanLanes + 1)
      peakCount += 1
      lastCx = x0 + hit.cx
      lastX2 = Math.max(lastX2, x0 + hit.x2)
    }

    return {
      lanes,
      spanLanes,
      peakCount,
      pitch: pOut,
      firstCx,
      lastCx,
      firstX1,
      lastX2,
      acf: 0,
      conf: bestIslandEval.conf,
    }
  }

  // 4. Fallback: unbiased Pearson ACF constrained by measured band width (prevents 2x/3x harmonic splitting)
  const fallbackIslands = extractIslands(0.25)
  const fbWidths = fallbackIslands.map((it) => it.w).sort((a, b) => a - b)
  const medBandW = fbWidths.length ? fbWidths[Math.floor(fbWidths.length / 2)] : 0
  const minLag = Math.max(36, Math.round(bw / 20), Math.round(medBandW * 1.12))
  const maxLag = Math.min(Math.round(bw * 0.48), Math.max(minLag + 10, Math.round(bw / 2.2)))

  let bestLag = 0
  let bestAcf = 0
  if (maxLag > minLag + 4) {
    const acf = new Float32Array(maxLag + 1)
    for (let lag = minLag; lag <= maxLag; lag++) {
      const n = bw - lag
      let m1 = 0
      let m2 = 0
      for (let i = 0; i < n; i++) {
        m1 += smooth[i]
        m2 += smooth[i + lag]
      }
      m1 /= n
      m2 /= n
      let num = 0
      let d1 = 0
      let d2 = 0
      for (let i = 0; i < n; i++) {
        const a = smooth[i] - m1
        const b = smooth[i + lag] - m2
        num += a * b
        d1 += a * a
        d2 += b * b
      }
      const den = Math.sqrt(d1 * d2)
      acf[lag] = den > 1e-6 ? num / den : 0
    }
    for (let lag = minLag + 2; lag <= maxLag - 2; lag++) {
      if (
        acf[lag] > 0.25 &&
        acf[lag] >= acf[lag - 1] &&
        acf[lag] >= acf[lag + 1] &&
        acf[lag] >= acf[lag - 2] &&
        acf[lag] >= acf[lag + 2]
      ) {
        if (acf[lag] > bestAcf) {
          bestAcf = acf[lag]
          bestLag = lag
        }
      }
    }
  }

  if (bestIslandEval) {
    return {
      lanes: bestIslandEval.lanes,
      spanLanes: bestIslandEval.spanLanes,
      peakCount: bestIslandEval.peakCount,
      pitch: bestIslandEval.pitch,
      firstCx: bestIslandEval.firstCx,
      lastCx: bestIslandEval.lastCx,
      acf: Number(bestAcf.toFixed(2)),
      conf: bestIslandEval.conf,
    }
  }
  const pitch = bestLag || 0
  const lanes = pitch ? Math.max(2, Math.min(24, Math.round(bw / pitch))) : fallbackIslands.length
  const conf = Math.min(1, Math.max(0, bestAcf * 0.75 + (fallbackIslands.length >= 3 ? 0.2 : 0)))
  return {
    lanes,
    peakCount: fallbackIslands.length,
    pitch: Math.round(pitch),
    acf: Number(bestAcf.toFixed(2)),
    conf: Number(conf.toFixed(2)),
  }
}

// Estimate sample lane count inside a crop box: ECL band-periodicity first, Marker fallback only if ECL is blank.
export function estimateLanesFromMarkers(
  box,
  exclusions = [],
  fallbackLanes = 0,
  mergeImg = null,
  leveling = null,
  eclImg = null,
  opts = {},
) {
  if (!box || !Number.isFinite(box.w) || box.w < 20) {
    return fallbackLanes >= 2 ? fallbackLanes : 0
  }
  if (eclImg && eclImg.pixels) {
    const eclRes = analyzeEclSampleLanes(eclImg, box, leveling, opts)
    if (eclRes.lanes >= 2 && eclRes.lanes <= 24 && (eclRes.conf >= 0.4 || eclRes.peakCount >= 3)) {
      return eclRes.lanes
    }
  }
  const exList = Array.isArray(exclusions) ? exclusions : []
  if (!exList.length) {
    return fallbackLanes >= 2 ? fallbackLanes : 0
  }
  const boxL = box.x
  const boxR = box.x + box.w
  const boxMid = (boxL + boxR) / 2
  const adjMargin = Math.max(120, box.w * 0.42)
  const adjacent = exList.filter((ex) => {
    const x1 = Number(ex?.x1)
    const x2 = Number(ex?.x2)
    if (!Number.isFinite(x1) || !Number.isFinite(x2)) return false
    const dist = x2 <= boxL ? boxL - x2 : x1 >= boxR ? x1 - boxR : 0
    return dist <= adjMargin
  })
  const refList = adjacent.length ? adjacent : exList

  const measured = []
  if (mergeImg && mergeImg.pixels) {
    for (const ex of refList) {
      const exW = Math.abs(Number(ex?.x2) - Number(ex?.x1))
      if (!Number.isFinite(exW) || exW < 12) continue
      const info = measureTrueMarkerFromMerge(mergeImg, ex, box, leveling)
      if (info && info.pitch >= Math.max(26, exW * 0.45) && info.pitch <= Math.min(box.w * 0.52, exW * 1.05)) {
        measured.push({
          ...info,
          side: info.centerX < boxMid ? 'left' : 'right',
        })
      }
    }
  }
  let markerPitch = 0
  if (measured.length) {
    const pitches = measured.map((m) => m.pitch).sort((a, b) => a - b)
    const mid = Math.floor(pitches.length / 2)
    markerPitch = pitches.length % 2 === 1 ? pitches[mid] : (pitches[mid - 1] + pitches[mid]) / 2
  } else {
    const widths = refList
      .map((ex) => {
        const x1 = Number(ex?.x1)
        const x2 = Number(ex?.x2)
        return Number.isFinite(x1) && Number.isFinite(x2) ? Math.abs(x2 - x1) : 0
      })
      .filter((w) => w >= 18 && w <= box.w * 0.52)
      .sort((a, b) => a - b)
    if (!widths.length) {
      return fallbackLanes >= 2 ? fallbackLanes : 0
    }
    markerPitch = Math.max(24, widths[0] * 0.95)
  }

  const eclPitch = eclImg && eclImg.pixels ? measureEclAdjacentBandPitch(eclImg, box, leveling, markerPitch) : 0
  const effectivePitch = eclPitch > 0 ? eclPitch * 0.7 + markerPitch * 0.3 : markerPitch

  const leftMarkers = measured.filter((m) => m.side === 'left').sort((a, b) => b.centerX - a.centerX)
  const rightMarkers = measured.filter((m) => m.side === 'right').sort((a, b) => a.centerX - b.centerX)
  let est = 0
  if (leftMarkers.length && rightMarkers.length) {
    const leftM = leftMarkers[0]
    const rightM = rightMarkers[0]
    const gapL = boxL - leftM.centerX
    const gapR = rightM.centerX - boxR
    if (gapL >= 0 && gapR >= 0 && gapL <= effectivePitch * 1.65 && gapR <= effectivePitch * 1.65) {
      est = Math.round((rightM.centerX - leftM.centerX) / effectivePitch) - 1
    }
  }
  if (!est) est = Math.round(box.w / effectivePitch)
  if (est >= 2 && est <= 24) return est
  if (est > 24) return 24
  return fallbackLanes >= 2 ? fallbackLanes : 2
}

// Detect vertically distinct band clusters inside a crop box (e.g. GSDMD-FL + GSDMD-N).
// Purely analytical helper for suggesting multi-band labels; never modifies pixels.
export function detectVerticalBandsInBox(eclImg, box, leveling = null, markers = []) {
  if (!eclImg || !box || box.w < 8 || box.h < 18) return { count: 0, bands: [] }
  const p = cropLeveledPixels(eclImg, box, leveling, 255)
  const w = box.w
  const h = box.h
  const stepX = Math.max(1, Math.round(w / 140))
  const colXs = []
  for (let x = 1; x < w - 1; x += stepX) colXs.push(x)
  if (colXs.length < 3) return { count: 0, bands: [] }

  const colBg = new Float32Array(colXs.length)
  const diffs = []
  const stepY = Math.max(1, Math.round(h / 80))
  for (let ci = 0; ci < colXs.length; ci++) {
    const x = colXs[ci]
    const vals = []
    for (let y = 0; y < h; y += stepY) vals.push(p[y * w + x])
    vals.sort((a, b) => a - b)
    const bg = percentileFromSorted(vals, 0.85)
    colBg[ci] = bg
    const med = percentileFromSorted(vals, 0.5)
    for (let k = 0; k < vals.length; k += 2) diffs.push(Math.abs(vals[k] - med))
  }
  diffs.sort((a, b) => a - b)
  const mad = Math.max(1.5, percentileFromSorted(diffs, 0.5))
  const darkCut = Math.max(12, mad * 4.2)

  // Divide crop width into horizontal lane-like segments so partial-lane cleaved bands
  // (e.g. GSDMD-N appearing only in 1-3 stimulated lanes while FL appears in all lanes)
  // are never drowned out by whole-row summation!
  const nSeg = Math.max(3, Math.min(10, Math.round(w / 28)))
  const raw = new Float32Array(h)
  const segSums = new Float32Array(nSeg)
  const segCnts = new Float32Array(nSeg)
  for (let y = 0; y < h; y++) {
    const off = y * w
    segSums.fill(0)
    segCnts.fill(0)
    for (let ci = 0; ci < colXs.length; ci++) {
      const x = colXs[ci]
      const avg = (p[off + x - 1] + p[off + x] + p[off + x + 1]) / 3
      const d = colBg[ci] - avg
      const si = Math.min(nSeg - 1, Math.floor((ci / colXs.length) * nSeg))
      segCnts[si]++
      if (d > darkCut) segSums[si] += d
    }
    // Use the strongest local segment intensity + 0.35 * average across all segments
    // so both full-width bands (FL) and single/partial-lane cleaved bands (N, p20) score strongly.
    let topSeg = 0
    let sumAll = 0
    for (let si = 0; si < nSeg; si++) {
      const meanSeg = segCnts[si] ? segSums[si] / segCnts[si] : 0
      if (meanSeg > topSeg) topSeg = meanSeg
      sumAll += meanSeg
    }
    raw[y] = topSeg + 0.35 * (sumAll / nSeg)
  }

  const rSmooth = Math.max(1, Math.min(4, Math.round(h * 0.025)))
  const smooth = new Float32Array(h)
  let maxVal = 0
  for (let y = 0; y < h; y++) {
    let s = 0
    let c = 0
    for (let dy = -rSmooth; dy <= rSmooth; dy++) {
      const yy = y + dy
      if (yy >= 0 && yy < h) {
        s += raw[yy]
        c++
      }
    }
    smooth[y] = s / c
    if (smooth[y] > maxVal) maxVal = smooth[y]
  }

  const minScore = Math.max(4.5, darkCut * 0.25)
  if (maxVal < minScore) return { count: 0, bands: [] }

  // Find local maxima separated by at least 16% of crop height (or 9 px)
  const candidates = []
  const win = Math.max(3, Math.round(h * 0.06))
  for (let y = 2; y < h - 2; y++) {
    const v = smooth[y]
    if (v < Math.max(minScore, maxVal * 0.1)) continue
    let isPeak = true
    for (let dy = -win; dy <= win; dy++) {
      if (!dy) continue
      const yy = y + dy
      if (yy >= 0 && yy < h && smooth[yy] > v) {
        isPeak = false
        break
      }
    }
    if (isPeak) candidates.push({ y, strength: v })
  }

  // Enforce valley separation between adjacent peaks
  const minSep = Math.max(9, Math.round(h * 0.16))
  candidates.sort((a, b) => b.strength - a.strength)
  const kept = []
  for (const c of candidates) {
    let ok = true
    for (const k of kept) {
      if (Math.abs(c.y - k.y) < minSep) {
        ok = false
        break
      }
      const y0 = Math.min(c.y, k.y)
      const y1 = Math.max(c.y, k.y)
      let valley = Infinity
      for (let yy = y0; yy <= y1; yy++) if (smooth[yy] < valley) valley = smooth[yy]
      if (valley > Math.min(c.strength, k.strength) * 0.55) {
        ok = false
        break
      }
    }
    if (ok) kept.push(c)
    if (kept.length >= 4) break
  }
  kept.sort((a, b) => a.y - b.y)

  // Optional log-linear kDa estimation from confirmed Markers (for display hint only)
  const refPts = (markers || [])
    .filter((mk) => mk && mk.confirmed && Number.isFinite(mk.kda) && mk.kda > 0)
    .map((mk) => {
      const fp = forwardPoint({ x: mk.x, y: mk.y }, leveling)
      return { y: fp.y - box.y, kda: mk.kda }
    })
    .sort((a, b) => a.y - b.y)

  function estimateKDa(yLocal) {
    if (refPts.length < 2) return null
    let i0 = 0
    let i1 = 1
    for (let i = 0; i < refPts.length - 1; i++) {
      i0 = i
      i1 = i + 1
      if (yLocal <= refPts[i + 1].y) break
    }
    const a = refPts[i0]
    const b = refPts[i1]
    if (Math.abs(b.y - a.y) < 2) return Math.round(a.kda)
    const frac = (yLocal - a.y) / (b.y - a.y)
    const logK = Math.log(a.kda) + frac * (Math.log(b.kda) - Math.log(a.kda))
    const est = Math.exp(logK)
    if (!Number.isFinite(est) || est < 1 || est > 2000) return null
    return Math.round(est)
  }

  const bands = kept.map((c) => ({
    y: c.y,
    t: Math.round((c.y / h) * 1000) / 1000,
    estKDa: estimateKDa(c.y),
    strength: Math.round(c.strength),
  }))
  return { count: bands.length, bands }
}

// Estimate corrective leveling angle (deg, same sign convention as computeLeveling / normalizeLevelingAngle).
// Priority 1: Theil-Sen median slope across horizontal slices of the primary ECL band inside `box`.
// Priority 2: Fallback to Merge membrane-edge tilt (`-mergeTiltDeg`) when ECL signal is too sparse.
export function estimateAutoLevelAngle(eclImg, box, mergeTiltDeg = 0) {
  const MIN_DEG = 0.6
  const MAX_DEG = 12.0

  if (eclImg && eclImg.pixels && box && box.w >= 60 && box.h >= 16) {
    const { w, h, pixels: p } = eclImg
    const x0 = Math.max(0, Math.round(box.x))
    const x1 = Math.min(w - 1, Math.round(box.x + box.w))
    const y0 = Math.max(0, Math.round(box.y))
    const y1 = Math.min(h - 1, Math.round(box.y + box.h))
    const bw = x1 - x0
    const bh = y1 - y0
    if (bw >= 60 && bh >= 16) {
      // Local background (90th percentile inside box)
      const bgSamp = []
      const stepY = Math.max(1, Math.floor(bh / 24))
      const stepX = Math.max(1, Math.floor(bw / 32))
      for (let y = y0; y <= y1; y += stepY) {
        for (let x = x0; x <= x1; x += stepX) bgSamp.push(p[y * w + x])
      }
      bgSamp.sort((a, b) => a - b)
      const bg = bgSamp[Math.floor(bgSamp.length * 0.9)] || 245

      const nSlices = Math.max(8, Math.min(18, Math.round(bw / 55)))
      const sliceW = bw / nSlices
      const sliceProfiles = []
      let globalMax = 0

      for (let i = 0; i < nSlices; i++) {
        const sx0 = Math.round(x0 + i * sliceW)
        const sx1 = Math.max(sx0 + 1, Math.round(x0 + (i + 1) * sliceW))
        const raw = new Float32Array(bh)
        for (let y = 0; y < bh; y++) {
          let sum = 0
          const rowOff = (y0 + y) * w
          for (let x = sx0; x < sx1; x++) {
            const d = bg - p[rowOff + x]
            if (d > 0) sum += d
          }
          raw[y] = sum / (sx1 - sx0)
        }
        const sm = new Float32Array(bh)
        let bestY = 0
        let bestV = 0
        for (let y = 0; y < bh; y++) {
          const v =
            ((y > 0 ? raw[y - 1] : raw[y]) + raw[y] * 2 + (y + 1 < bh ? raw[y + 1] : raw[y])) / 4
          sm[y] = v
          if (v > bestV) {
            bestV = v
            bestY = y
          }
        }
        if (bestV > globalMax) globalMax = bestV
        sliceProfiles.push({ cx: (sx0 + sx1) * 0.5, sm, bestY, bestV })
      }

      const thr = Math.max(14, globalMax * 0.22)
      const strong = sliceProfiles.filter((s) => s.bestV >= thr)
      if (strong.length >= 3) {
        const ys = strong.map((s) => s.bestY).sort((a, b) => a - b)
        const medY = ys[Math.floor(ys.length / 2)]
        const halfWin = Math.max(20, Math.round(bh * 0.28))

        // Re-track the SAME primary band near medY to reject secondary cleaved bands
        const pts = []
        for (const sl of sliceProfiles) {
          const lo = Math.max(0, medY - halfWin)
          const hi = Math.min(bh - 1, medY + halfWin)
          let pkY = lo
          let pkV = 0
          for (let y = lo; y <= hi; y++) {
            if (sl.sm[y] > pkV) {
              pkV = sl.sm[y]
              pkY = y
            }
          }
          if (pkV < thr) continue
          // Sub-pixel weighted centroid around pkY
          let wSum = 0
          let ySum = 0
          const cLo = Math.max(lo, pkY - 4)
          const cHi = Math.min(hi, pkY + 4)
          for (let y = cLo; y <= cHi; y++) {
            const wgt = Math.max(0, sl.sm[y] - pkV * 0.35)
            wSum += wgt
            ySum += y * wgt
          }
          const subY = wSum > 0 ? ySum / wSum : pkY
          pts.push({ x: sl.cx, y: y0 + subY })
        }

        if (pts.length >= 3) {
          const spanX = pts[pts.length - 1].x - pts[0].x
          if (spanX >= bw * 0.38) {
            const slopes = []
            for (let a = 0; a < pts.length; a++) {
              for (let b = a + 1; b < pts.length; b++) {
                const dx = pts[b].x - pts[a].x
                if (dx >= bw * 0.15) slopes.push((pts[b].y - pts[a].y) / dx)
              }
            }
            if (slopes.length >= 2) {
              slopes.sort((a, b) => a - b)
              const slope = slopes[Math.floor(slopes.length / 2)]
              const intercepts = pts.map((pt) => pt.y - slope * pt.x).sort((a, b) => a - b)
              const intercept = intercepts[Math.floor(intercepts.length / 2)]
              const resids = pts
                .map((pt) => Math.abs(pt.y - (intercept + slope * pt.x)))
                .sort((a, b) => a - b)
              const mad = resids[Math.floor(resids.length / 2)]
              if (mad <= Math.max(5.5, bh * 0.1)) {
                const rawDeg = (-Math.atan(slope) * 180) / Math.PI
                const deg = Math.round(rawDeg * 100) / 100
                if (Math.abs(deg) <= MAX_DEG) {
                  return {
                    angleDeg: Math.abs(deg) >= MIN_DEG ? deg : 0,
                    measuredDeg: deg,
                    source: 'band',
                    confidence: 0.9,
                    usedSlices: pts.length,
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // Fallback: Merge membrane-edge tilt
  const mDeg = Math.round(-Number(mergeTiltDeg || 0) * 100) / 100
  if (Number.isFinite(mDeg) && Math.abs(mDeg) >= MIN_DEG && Math.abs(mDeg) <= MAX_DEG) {
    return {
      angleDeg: mDeg,
      measuredDeg: mDeg,
      source: 'membrane',
      confidence: 0.7,
      usedSlices: 0,
    }
  }
  return { angleDeg: 0, measuredDeg: 0, source: 'none', confidence: 0, usedSlices: 0 }
}
