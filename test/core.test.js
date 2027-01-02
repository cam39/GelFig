import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parse,
  match,
  decode,
  clip,
  cropPixels,
  suggest,
  sortRowsByGroupKDa,
  inferRowKDaFromMarkers,
  effectiveRowKDa,
  insertRowInAutoOrder,
  normalizeProteinName,
  parseTargetKDaList,
  primaryTargetKDa,
  formatTargetKDaList,
  resolveDualBandSuggestion,
  parseRichText,
  richTextPlain,
  moveGroupBlock,
  moveRow,
  normalizeConditionRow,
  defaultLabNotes,
  normalizeGroupName,
  COMMERCIAL_MARKER_CATALOG,
  MARKER_PRESETS,
  parseMarkerLadderList,
  COLOR_PALETTES,
  applyLinearAdjust,
  describeDisplayAdjust,
  quantifyRowLanes,
  autoDetectLaneBandYs,
  computeLoadingAdjust,
  APP_VERSION,
  BCA_PRESETS,
  defaultBcaState,
  fitBcaCurve,
  computeBcaSamples,
  computeWorkingReagent,
} from '../src/core.js'
import {
  identityLeveling,
  computeLeveling,
  isLeveled,
  rotateImage180,
  resampleLeveled,
  forwardPoint,
  inversePoint,
  cropBoxToOrigPolygon,
  cropLeveledPixels,
  projectMarkersToCrop,
  resolveTickLabelPositions,
} from '../src/geometry.js'
import {
  analyzePair,
  verifyCropBox,
  segmentMembranes,
  detectVerticalBandsInBox,
  estimateLanesFromMarkers,
  analyzeEclSampleLanes,
  isLoadingControlName,
  estimateAutoLevelAngle,
} from '../src/vision.js'
import {
  powerpoint,
  scene,
  svg,
  panelPdf,
  panelPsd,
  encodeTiffGray8,
  labReportPdf,
  wrapTextLines,
  methodsAntibodyText,
  methodsSummaryText,
  computeMembraneViewBox,
} from '../src/output.js'
import { encodeTiffRgb, buildArchiveReportHtml } from '../src/output.js'
import { loadArchiveProjectTree, saveArchiveProjectTree } from '../src/archive.js'
import { unzipSync, strFromU8 } from 'fflate'
import fs from 'node:fs'

// Helper: build synthetic geometric Merge + ECL pair (pure numerical matrices, not fake blot photos).
function makeSyntheticPair({
  w = 400,
  h = 260,
  memRect = { x: 40, y: 30, w: 320, h: 200 },
  tiltDeg = 0,
  markerXs = [],
  bandYRel = 0.5,
  bandLanes = [0.25, 0.4, 0.55, 0.7],
  bandDark = 110,
  hasSignal = true,
  memVal = 225,
  bgVal = 30,
  eclBg = 240,
} = {}) {
  const merge = new Uint8Array(w * h).fill(bgVal)
  const ecl = new Uint8Array(w * h).fill(eclBg)
  const cx = memRect.x + memRect.w / 2
  const cy = memRect.y + memRect.h / 2
  const rad = (-tiltDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)

  // Fill tilted membrane in Merge
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const lx = cos * (x - cx) - sin * (y - cy) + cx
      const ly = sin * (x - cx) + cos * (y - cy) + cy
      if (
        lx >= memRect.x &&
        lx < memRect.x + memRect.w &&
        ly >= memRect.y &&
        ly < memRect.y + memRect.h
      ) {
        merge[y * w + x] = memVal
        // Draw prestained Marker ladder columns (5 stacked dark horizontal bars on Merge only)
        for (const mxRel of markerXs) {
          const mx = memRect.x + memRect.w * mxRel
          if (Math.abs(lx - mx) <= 7) {
            for (const byRel of [0.16, 0.32, 0.48, 0.64, 0.8]) {
              const by = memRect.y + memRect.h * byRel
              if (Math.abs(ly - by) <= 3) merge[y * w + x] = 70
            }
          }
        }
        // Draw ECL target bands strictly inside sample lanes
        if (hasSignal) {
          const by = memRect.y + memRect.h * bandYRel
          if (Math.abs(ly - by) <= 4) {
            for (const laneRel of bandLanes) {
              const lxCenter = memRect.x + memRect.w * laneRel
              if (Math.abs(lx - lxCenter) <= 9) {
                ecl[y * w + x] = Math.max(0, eclBg - bandDark)
              }
            }
          }
        }
      }
    }
  }
  return {
    ecl: { w, h, pixels: ecl },
    merge: { w, h, pixels: merge },
  }
}

test('strip, IP, input, WCL, decimal exposure and duplicate filenames', () => {
  const a = parse('20200101 X N3IP (strip Ub (Santa)) Protein-1 0.5s(1).Tif')
  const m = parse('20200101 X N3IP (strip Ub (Santa)) Protein-1 0.5s MERGE.Tif')
  assert.deepEqual(
    [a.key, a.label, a.exposure, a.group, a.copy],
    [m.key, 'Protein-1', '0.5 s', 'IP: NLRP3', true],
  )
  assert.equal(match(a, [a, m]).auto, m)
  assert.equal(match(a, [a, m, m]).auto, null)
  assert.equal(match(a, [a, m, a]).auto, null)
  assert.equal(match(a, [a, { ...m, h: 5 }]).auto, null)
  assert.equal(parse('WT (strip Y) Actin input 5s.tiff').label, 'Actin')
  assert.equal(parse('WT N3IP K48-Ub [CST] 30s.Tif').label, 'K48-Ub')
  assert.equal(parse('WT WCL ASC 10s.tif').group, 'WCL')
  assert.notEqual(parse('WT Y 5s.tif', 'A').key, parse('WT Y 5s.tif', 'B').key)
})

function fixture(bits = 8, compression = 1) {
  const b = new ArrayBuffer(400),
    d = new DataView(b)
  const entries = [
    [256, 3],
    [257, 2],
    [258, bits],
    [259, compression],
    [262, 1],
    [273, 300],
    [277, 1],
    [278, 2],
    [279, 6],
  ]
  const u = (i, v) => d.setUint16(i, v, true)
  u(0, 0x4949)
  u(2, 42)
  u(4, 8)
  u(8, entries.length)
  entries.forEach(([k, v], i) => {
    let a = 10 + 12 * i
    u(a, k)
    u(a + 2, 4)
    u(a + 4, 1)
    u(a + 8, v)
  })
  new Uint8Array(b, 300).set([12, 34, 56, 78, 90, 100])
  return b
}

test('exact rectangular pixel copy without interpolation at zero rotation', () => {
  const img = decode(fixture())
  const box = clip({ x: 1, y: -1, w: 2, h: 2 }, 3, 2)
  const exact = Array.from(cropPixels(img, box))
  const zeroLev = Array.from(cropLeveledPixels(img, box, identityLeveling(3, 2)))
  assert.deepEqual(exact, [34, 56, 90, 100])
  assert.deepEqual(zeroLev, exact)
  for (const b of [fixture(16), fixture(8, 5), fixture().slice(0, 303)]) assert.throws(() => decode(b))
})

test('two-point leveling forward/inverse mapping error < 1 px and aligns reference line', () => {
  const w = 1000
  const h = 800
  const p1 = { x: 150, y: 420 }
  const p2 = { x: 850, y: 340 }
  const lev = computeLeveling(w, h, p1, p2)
  assert.equal(lev.enabled, true)
  assert.equal(lev.interpolation, 'bilinear')
  // Forward-mapped reference points must be horizontal!
  const fp1 = forwardPoint(p1, lev)
  const fp2 = forwardPoint(p2, lev)
  assert.ok(Math.abs(fp1.y - fp2.y) < 1e-3, 'reference line should become horizontal')

  // Round-trip error across arbitrary points must be << 1 original pixel.
  for (const pt of [
    { x: 0, y: 0 },
    { x: 500, y: 400 },
    { x: 912.4, y: 677.8 },
    p1,
    p2,
  ]) {
    const back = inversePoint(forwardPoint(pt, lev), lev)
    assert.ok(Math.hypot(back.x - pt.x, back.y - pt.y) < 1e-6)
  }

  // Inverse-mapped crop polygon preserves exact box width & height (rigid transform, no shear/stretch).
  const box = { x: 200, y: 300, w: 420, h: 90 }
  const poly = cropBoxToOrigPolygon(box, lev)
  const topLen = Math.hypot(poly[1].x - poly[0].x, poly[1].y - poly[0].y)
  const sideLen = Math.hypot(poly[3].x - poly[0].x, poly[3].y - poly[0].y)
  assert.ok(Math.abs(topLen - box.w) < 1e-6)
  assert.ok(Math.abs(sideLen - box.h) < 1e-6)
})

test('Merge-guided auto-crop excludes dual-sided Marker and stays inside membrane', () => {
  const { ecl, merge } = makeSyntheticPair({
    markerXs: [0.07, 0.93],
    bandLanes: [0.25, 0.42, 0.58, 0.75],
    bandYRel: 0.46,
  })
  const res = analyzePair(ecl, merge)
  assert.equal(res.ok, true)
  assert.equal(res.boxSource, 'auto')
  assert.ok(res.box)
  assert.ok(res.exclusions.length >= 2, 'should detect both left and right Marker ladders')
  const mem = res.membranes[res.membraneIndex]
  const check = verifyCropBox(res.box, ecl.w, ecl.h, mem, res.exclusions)
  assert.equal(check.valid, true, 'auto box must have zero membrane/marker violations')
  assert.equal(check.overlappingExclusions.length, 0)
  // Must stay strictly inside membrane bounds (x: 40..360, y: 30..230)
  assert.ok(res.box.x >= 40 && res.box.x + res.box.w <= 360)
  assert.ok(res.box.y >= 30 && res.box.y + res.box.h <= 230)
})

test('middle Marker splits valid sample intervals and never stitches across middle', () => {
  const { ecl, merge } = makeSyntheticPair({
    markerXs: [0.5],
    bandLanes: [0.2, 0.32, 0.68, 0.8],
    bandYRel: 0.5,
  })
  const res = analyzePair(ecl, merge)
  assert.equal(res.ok, true)
  assert.ok(res.exclusions.some((e) => e.side === 'middle'), 'should detect middle Marker')
  assert.ok(res.intervals.length >= 2, 'middle Marker should split sample region into >= 2 intervals')
  const midEx = res.exclusions.find((e) => e.side === 'middle')
  // Suggested crop must stay completely on one side of the middle Marker
  assert.ok(res.box.x + res.box.w <= midEx.x1 || res.box.x >= midEx.x2)
})

test('tilted membrane triggers tilt warning and levels cleanly with 2-point ruler', () => {
  const { ecl, merge } = makeSyntheticPair({
    tiltDeg: 6.5,
    markerXs: [0.07, 0.93],
    bandLanes: [0.3, 0.45, 0.6, 0.72],
    bandYRel: 0.5,
  })
  const seg = segmentMembranes(merge)
  assert.equal(seg.ok, true)
  assert.equal(seg.membranes[0].tiltWarning, true)
  assert.ok(Math.abs(seg.membranes[0].tiltDeg - 6.5) < 1.5)

  // Level using 2 points along the tilted membrane axis
  const rad = (6.5 * Math.PI) / 180
  const p1 = { x: 100, y: 130 - Math.tan(rad) * 100 }
  const p2 = { x: 300, y: 130 + Math.tan(rad) * 100 }
  const lev = computeLeveling(ecl.w, ecl.h, p1, p2)
  const leveledRes = analyzePair(ecl, merge, { leveling: lev })
  assert.equal(leveledRes.ok, true)
  assert.equal(leveledRes.tiltWarning, false)
  assert.ok(leveledRes.box)
})

test('recognition failure without Merge or without signal refuses 80% fallback box', () => {
  const { ecl, merge } = makeSyntheticPair({ hasSignal: false, markerXs: [0.08] })
  // Missing Merge
  const noMerge = analyzePair(ecl, null)
  assert.equal(noMerge.ok, false)
  assert.equal(noMerge.box, null)
  assert.equal(noMerge.status, 'manual_required')

  // No ECL signal inside valid membrane
  const noSig = analyzePair(ecl, merge)
  assert.equal(noSig.ok, false)
  assert.equal(noSig.box, null)
  assert.equal(noSig.status, 'manual_required')
})

test('real Marker projection places off-center tick at exact 25% and hides out-of-crop markers', () => {
  const lev = identityLeveling(400, 260)
  const box = { x: 80, y: 100, w: 240, h: 80 }
  const markers = [
    // Outside crop horizontally (x=45, in left Marker lane), at 25% of crop height (y=120)
    { id: 'm1', x: 45, y: 120, kda: 45, ladderSide: 'left', confirmed: true },
    // Outside crop vertically (y=60 < 100) -> MUST be hidden, never clamped to 0%
    { id: 'm2', x: 45, y: 60, kda: 75, ladderSide: 'left', confirmed: true },
    // Unconfirmed marker inside crop -> MUST NOT be projected
    { id: 'm3', x: 45, y: 140, kda: 35, ladderSide: 'left', confirmed: false },
  ]
  const proj = projectMarkersToCrop(markers, box, lev, 'all')
  assert.equal(proj.visible.length, 1)
  assert.equal(proj.visible[0].kda, 45)
  assert.ok(Math.abs(proj.visible[0].t - 0.25) < 1e-6)
  assert.equal(proj.hidden.length, 1)
  assert.equal(proj.hidden[0].kda, 75)

  // Verify scene() -> svg() & powerpoint() draw 45 kDa at 25% height and do NOT draw 75 or 35
  const cache = new Map([['r1', 'data:image/png;base64,iVBORw0KGgo=']])
  const panel = {
    font: 'Arial',
    size: 7,
    width: 48,
    side: '右侧',
    gap: 0.6,
    groupgap: 1.5,
    border: true,
    frame: 0.35,
    kda: true,
    count: 6,
    conditions: [],
    rows: [
      {
        id: 'r1',
        label: 'Casp1',
        group: 'Input',
        box,
        leveling: lev,
        markers,
        markerRefSide: 'all',
      },
    ],
  }
  const sc = scene(panel, cache)
  const svgStr = svg(sc)
  assert.ok(svgStr.includes('>45<'))
  assert.ok(!svgStr.includes('>75<'))
  assert.ok(!svgStr.includes('>35<'))

  // Check exact tick Y position: row image y + 0.25 * h
  const imgOp = sc.ops.find((o) => o.type === 'image')
  const tickLine = sc.ops.find(
    (o) => o.type === 'line' && Math.abs(o.x - (imgOp.x + imgOp.w)) < 0.01,
  )
  assert.ok(tickLine)
  assert.ok(Math.abs(tickLine.y - (imgOp.y + imgOp.h * 0.25)) < 1e-4)

  // Collision avoidance keeps tickY immutable while separating labels
  const resolved = resolveTickLabelPositions(
    [
      { label: '48', t: 0.48 },
      { label: '45', t: 0.5 },
    ],
    100,
    40,
    7,
  )
  assert.ok(Math.abs(resolved[0].tickY - (100 + 40 * 0.48)) < 1e-6)
  assert.ok(Math.abs(resolved[1].tickY - (100 + 40 * 0.5)) < 1e-6)
  assert.ok(resolved[1].labelY - resolved[0].labelY >= 6.99)
})

test('group-internal descending sort by targetKDa places 45 above 25 without mixing groups', () => {
  const rows = [
    { id: 'a', group: 'Input', label: 'ASC', targetKDa: 25 },
    { id: 'b', group: 'Input', label: 'Actin', targetKDa: null },
    { id: 'c', group: 'Input', label: 'Casp1', targetKDa: 45 },
    { id: 'd', group: 'IP: N3', label: 'ASC', targetKDa: 25 },
    { id: 'e', group: 'IP: N3', label: 'NLRP3', targetKDa: 110 },
  ]
  const sorted = sortRowsByGroupKDa(rows)
  assert.deepEqual(
    sorted.map((r) => [r.group, r.label, r.targetKDa]),
    [
      ['Input', 'Casp1', 45],
      ['Input', 'ASC', 25],
      ['Input', 'Actin', null],
      ['IP: N3', 'NLRP3', 110],
      ['IP: N3', 'ASC', 25],
    ],
  )
  // Inserting a 75 kDa row into Input places it above 45 kDa inside Input only
  const afterInsert = insertRowInAutoOrder(sorted, {
    id: 'f',
    group: 'Input',
    label: 'Target75',
    targetKDa: 75,
  })
  assert.deepEqual(
    afterInsert.map((r) => r.label),
    ['Target75', 'Casp1', 'ASC', 'Actin', 'NLRP3', 'ASC'],
  )
})

test('editable annotations survive SVG and PPTX export', async () => {
  const sc = {
    width: 250,
    height: 200,
    font: 'Arial',
    ops: [
      { type: 'text', str: 'A&B', align: 'left', x: 5, y: 10, size: 7, w: 42 },
      { type: 'line', x: 5, y: 23, X: 40, Y: 23, weight: 0.5 },
    ],
  }
  assert.ok(svg(sc).includes('A&amp;B'))
  const blob = await powerpoint(sc)
  const parts = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  assert.match(strFromU8(parts['ppt/slides/slide1.xml']), /<a:t>A&amp;B<\/a:t>/)
})

test('v0.3 protein normalization, multi-MW parsing and sorting', () => {
  assert.equal(normalizeProteinName('Actin').normalized, 'β-actin')
  assert.equal(normalizeProteinName('b-actin').normalized, 'β-actin')
  assert.equal(normalizeProteinName('Tubulin').normalized, 'α-tubulin')
  assert.equal(normalizeProteinName('IL1b').normalized, 'IL-1β')
  assert.equal(normalizeProteinName('Casp1').normalized, 'Caspase-1')
  assert.equal(normalizeProteinName('GSDMD').normalized, 'GSDMD')
  assert.equal(normalizeProteinName('GSDMD').changed, false)

  assert.deepEqual(parseTargetKDaList('53, 32'), [53, 32])
  assert.deepEqual(parseTargetKDaList('53 / 32 kDa'), [53, 32])
  assert.equal(primaryTargetKDa({ targetKDa: '53, 32' }), 53)
  assert.equal(formatTargetKDaList({ targetKDa: '53, 32' }), '53, 32')

  const rows = [
    { id: 'r1', group: 'WCL', label: 'β-actin', targetKDa: '42' },
    { id: 'r2', group: 'WCL', label: 'GSDMD', targetKDa: '53, 32' },
    { id: 'r3', group: 'WCL', label: 'NLRP3', targetKDa: 110 },
  ]
  const sorted = sortRowsByGroupKDa(rows)
  assert.deepEqual(
    sorted.map((r) => r.label),
    ['NLRP3', 'GSDMD', 'β-actin'],
  )
})

test('v0.3 detects vertically separated dual bands (FL + N) inside crop box', () => {
  const w = 300,
    h = 200
  const pixels = new Uint8Array(w * h).fill(242)
  // Upper band at y=70 (FL), lower band at y=135 (N)
  for (let x = 60; x < 240; x++) {
    for (let y = 66; y <= 74; y++) pixels[y * w + x] = 90
    for (let y = 131; y <= 139; y++) pixels[y * w + x] = 110
  }
  const ecl = { w, h, pixels }
  const box = { x: 40, y: 40, w: 220, h: 120 }
  const lev = identityLeveling(w, h)
  const markers = [
    { id: 'm1', x: 20, y: 50, kda: 65, ladderSide: 'left', confirmed: true },
    { id: 'm2', x: 20, y: 150, kda: 25, ladderSide: 'left', confirmed: true },
  ]
  const det = detectVerticalBandsInBox(ecl, box, lev, markers)
  assert.equal(det.count, 2)
  assert.ok(det.bands[0].t < 0.35 && det.bands[1].t > 0.7)
  assert.ok(det.bands[0].estKDa > det.bands[1].estKDa)
})

test('v0.3 Illustrator-safe SVG (xmlns:xlink + xlink:href), Style A multi-band scene, and vector Panel PDF', async () => {
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const cache = new Map([['r1', tinyPng]])
  const lev = identityLeveling(400, 260)
  const box = { x: 80, y: 60, w: 240, h: 120 }
  const panel = {
    font: 'Arial',
    size: 7,
    width: 48,
    side: '右侧',
    gap: 0.6,
    groupgap: 1.5,
    border: true,
    frame: 0.35,
    kda: true,
    count: 6,
    conditions: [],
    rows: [
      {
        id: 'r1',
        label: 'GSDMD',
        group: 'WCL',
        targetKDa: '53, 32',
        box,
        leveling: lev,
        markers: [
          { id: 'm1', x: 40, y: 80, kda: 65, ladderSide: 'left', confirmed: true },
          { id: 'm2', x: 40, y: 150, kda: 35, ladderSide: 'left', confirmed: true },
        ],
        bands: [
          { id: 'b1', name: 'GSDMD-FL', t: 0.25, kda: 53 },
          { id: 'b2', name: 'GSDMD-N', t: 0.78, kda: 32 },
        ],
      },
    ],
  }
  const sc = scene(panel, cache)
  // Style A left labels
  assert.ok(sc.ops.some((o) => o.type === 'text' && o.str === 'GSDMD-FL'))
  assert.ok(sc.ops.some((o) => o.type === 'text' && o.str === 'GSDMD-N'))
  assert.equal(sc.rowBounds.length, 1)

  // Illustrator-compatible SVG check
  const svgStr = svg(sc)
  assert.ok(svgStr.includes('xmlns:xlink="http://www.w3.org/1999/xlink"'))
  assert.ok(svgStr.includes('xlink:href="data:image/png;base64,'))
  assert.ok(svgStr.includes('preserveAspectRatio="none"'))

  // Vector Panel PDF check
  const pdfBlob = await panelPdf(sc)
  const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer())
  const header = new TextDecoder().decode(pdfBytes.subarray(0, 5))
  assert.equal(header, '%PDF-')
  assert.ok(pdfBytes.length > 500)
})

test('v0.4 rich text parsing, group-preserving row drag, and whole-group block drag', () => {
  const runs = parseRichText('*Nlrp3*^{-/-} H_{2}O_{2}')
  assert.equal(richTextPlain('*Nlrp3*^{-/-} H_{2}O_{2}'), 'Nlrp3-/- H2O2')
  assert.ok(runs.some((r) => r.text === 'Nlrp3' && r.italic))
  assert.ok(runs.some((r) => r.text === '-/-' && r.sup))
  assert.ok(runs.some((r) => r.text === '2' && r.sub))

  // Single-row drag MUST NOT overwrite moved.group (fixes BRCC3 SN -> WCL bug)
  const rows = [
    { id: 'r1', label: 'NLRP3', group: 'WCL' },
    { id: 'r2', label: 'GSDMD', group: 'WCL' },
    { id: 'r3', label: 'BRCC3', group: 'SN' },
  ]
  const { rows: moved, groupChanged } = moveRow(rows, 2, 0)
  assert.equal(groupChanged, false)
  assert.equal(moved[0].id, 'r3')
  assert.equal(moved[0].group, 'SN', 'dragging SN row above WCL must preserve SN group')

  // Whole-group drag moves entire group block together
  const rows2 = [
    { id: 'r1', label: 'NLRP3', group: 'WCL' },
    { id: 'r2', label: 'GSDMD', group: 'WCL' },
    { id: 'r3', label: 'BRCC3', group: 'SN' },
    { id: 'r4', label: 'IL-1β', group: 'SN' },
  ]
  const blockMoved = moveGroupBlock(rows2, 1, 0)
  assert.deepEqual(
    blockMoved.map((r) => [r.group, r.label]),
    [
      ['SN', 'BRCC3'],
      ['SN', 'IL-1β'],
      ['WCL', 'NLRP3'],
      ['WCL', 'GSDMD'],
    ],
  )
})

test('v0.4 detects partial-lane cleaved band (GSDMD-N in 2 of 6 lanes only)', () => {
  const w = 360,
    h = 200
  const pixels = new Uint8Array(w * h).fill(242)
  // Full-length band across all 6 lanes at y=68
  for (let lane = 0; lane < 6; lane++) {
    const cx = 60 + lane * 45
    for (let x = cx - 14; x <= cx + 14; x++) {
      for (let y = 64; y <= 72; y++) pixels[y * w + x] = 85
    }
  }
  // Cleaved N-terminal band ONLY in lanes 1 and 3 (2 of 6 lanes) at y=136
  for (const lane of [1, 3]) {
    const cx = 60 + lane * 45
    for (let x = cx - 14; x <= cx + 14; x++) {
      for (let y = 132; y <= 140; y++) pixels[y * w + x] = 105
    }
  }
  const ecl = { w, h, pixels }
  const box = { x: 30, y: 40, w: 300, h: 120 }
  const lev = identityLeveling(w, h)
  const markers = [
    { id: 'm1', x: 15, y: 50, kda: 65, ladderSide: 'left', confirmed: true },
    { id: 'm2', x: 15, y: 150, kda: 25, ladderSide: 'left', confirmed: true },
  ]
  const det = detectVerticalBandsInBox(ecl, box, lev, markers)
  assert.equal(det.count, 2, 'must detect both FL and partial-lane N band')
  assert.ok(det.bands[0].t < 0.35 && det.bands[1].t > 0.7)
})

test('v0.4 unified header rows (dots, wedge, 45°, bracket, colors), cellLine, laneNumbers, and Lab Report PDF', async () => {
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const cache = new Map([['r1', tinyPng]])
  const lev = identityLeveling(400, 260)
  const box = { x: 80, y: 60, w: 240, h: 100 }
  const panel = {
    name: 'Panel B',
    letter: 'B',
    showLetter: true,
    cellLine: 'iBMDM',
    laneNumbers: true,
    font: 'Arial',
    size: 7,
    width: 48,
    side: '右侧',
    gap: 0.6,
    groupgap: 1.5,
    border: true,
    frame: 0.35,
    kda: true,
    count: 6,
    conditions: [
      normalizeConditionRow(
        {
          name: '',
          values: ['Untreated', 'Untreated', 'UVB', 'UVB', '4SU', '4SU'],
          merge: true,
          line: 'bracket',
          angle: 45,
          kind: 'text',
          colors: ['#000000', '#000000', '#dc2626', '#dc2626', '#2563eb', '#2563eb'],
        },
        6,
      ),
      normalizeConditionRow(
        {
          name: '*Nlrp3*^{-/-}',
          values: ['●', '○', '●', '○', '●', '○'],
          merge: false,
          line: 'none',
          kind: 'dots',
        },
        6,
      ),
      normalizeConditionRow(
        {
          name: 'Dose',
          values: ['', '1', '1', '1', '', ''],
          merge: true,
          line: 'none',
          kind: 'wedge-inc',
        },
        6,
      ),
    ],
    rows: [
      {
        id: 'r1',
        label: 'GSDMD',
        group: 'WCL',
        antibodyId: 'ab1',
        box,
        leveling: lev,
        markers: [{ id: 'm1', x: 40, y: 90, kda: 55, ladderSide: 'left', confirmed: true }],
        bands: [
          { id: 'b1', name: 'GSDMD-FL', t: 0.25, marker: 'arrow' },
          { id: 'b2', name: 'GSDMD-N', t: 0.78, marker: 'tick' },
        ],
        notes: [{ id: 'n1', text: '*', t: 0.5 }],
      },
    ],
    labNotes: {
      ...defaultLabNotes(),
      date: '2026-03-07',
      cellLine: 'iBMDM',
      genotype: 'WT vs BRCC3 KO',
      stimulation: 'LPS 3h + Nig 45min',
    },
  }
  const sc = scene(panel, cache)
  const svgStr = svg(sc)
  assert.ok(svgStr.includes('>iBMDM<'), 'should render cellLine header')
  assert.ok(svgStr.includes('<circle '), 'should render dot indicators')
  assert.ok(svgStr.includes('<polygon '), 'should render dose wedge and arrow')
  assert.ok(svgStr.includes('font-style="italic"'), 'should render italic rich text')
  assert.ok(svgStr.includes('rotate(-45 '), 'should render 45-degree angled headers')
  assert.ok(svgStr.includes('#dc2626'), 'should preserve cell color')
  assert.ok(svgStr.includes('>6<'), 'should render bottom lane numbers')

  const antibodies = [
    { id: 'ab1', protein: 'GSDMD', brand: 'Abcam', catalog: 'ab209845', host: 'Rabbit', dilution: '1:1000', mw: '53, 32' },
  ]
  const methods = methodsAntibodyText([panel], antibodies)
  assert.ok(methods.includes('Abcam') && methods.includes('ab209845'))

  const reportBlob = await labReportPdf(panel, sc, antibodies)
  const reportBytes = new Uint8Array(await reportBlob.arrayBuffer())
  assert.equal(new TextDecoder().decode(reportBytes.subarray(0, 5)), '%PDF-')
  assert.ok(reportBytes.length > 800)
})

test('v0.5 filename copy-number parsing, group alias normalization (N3IP -> IP: NLRP3), and linear display adjust', () => {
  assert.equal(normalizeGroupName('N3IP').normalized, 'IP: NLRP3')
  assert.equal(normalizeGroupName('IP: N3').normalized, 'IP: NLRP3')
  assert.equal(normalizeGroupName('lys').normalized, 'Lys.')
  assert.equal(normalizeGroupName('sup').normalized, 'Sup.')

  const f = parse('20260307 iBMDM Casp1 60s 2.Tif')
  assert.equal(f.label, 'Casp1')
  assert.equal(normalizeProteinName(f.label).normalized, 'Caspase-1')
  assert.equal(f.exposure, '60 s')
  assert.equal(f.copy, true)

  const raw = new Uint8Array([0, 64, 128, 192, 255])
  const adj = applyLinearAdjust(raw, { invert: false, min: 64, max: 192 })
  assert.deepEqual(Array.from(adj), [0, 0, 128, 255, 255])
  const inv = applyLinearAdjust(raw, { invert: true, min: 0, max: 255 })
  assert.deepEqual(Array.from(inv), [255, 191, 127, 63, 0])
  assert.equal(describeDisplayAdjust({ invert: false, min: 0, max: 255 }), '原灰度无调整')
  assert.match(describeDisplayAdjust({ invert: true, min: 10, max: 230 }), /全图反相/)
})

test('v0.5 RAW densitometry (ImageJ IntDen) and loading-volume equalization calculator', () => {
  const w = 120,
    h = 40
  // Background ~240, Lane 0 band dark=100 (signal=140), Lane 1 band dark=170 (signal=70) -> 2:1 ratio
  const pixels = new Uint8Array(w * h).fill(240)
  for (let y = 12; y < 28; y++) {
    for (let x = 10; x < 50; x++) pixels[y * w + x] = 100
    for (let x = 70; x < 110; x++) pixels[y * w + x] = 170
  }
  const lanes = quantifyRowLanes(pixels, w, h, 2, null)
  assert.equal(lanes.length, 2)
  assert.ok(lanes[0].intDen > 0 && lanes[1].intDen > 0)
  const ratio = lanes[0].intDen / lanes[1].intDen
  assert.ok(Math.abs(ratio - 2.0) < 0.08, `expected ~2.0 ratio, got ${ratio}`)

  const eq = computeLoadingAdjust([lanes[0].intDen, lanes[1].intDen], [10, 10], 10)
  assert.equal(eq.length, 2)
  assert.ok(eq[1] > eq[0], 'weaker lane needs higher loading volume')
  assert.ok(Math.abs(eq[1] / eq[0] - 2.0) < 0.08)
})

test('v0.5 wedge label regex fix (no stray "2"), 90-deg headers, compliant splices, showQuant, membrane viewBox, and Methods summary', () => {
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const cache = new Map([['r1', tinyPng]])
  const lev = identityLeveling(400, 260)
  const box = { x: 80, y: 60, w: 240, h: 100 }
  const panel = {
    name: 'Panel A',
    letter: 'A',
    showLetter: true,
    cellLine: 'iBMDM',
    showQuant: true,
    font: 'Arial',
    size: 7,
    width: 48,
    side: '右侧',
    gap: 0.6,
    groupgap: 1.5,
    border: true,
    frame: 0.35,
    kda: true,
    count: 4,
    conditions: [
      normalizeConditionRow(
        { name: '', values: ['Ctrl', 'Low', 'Mid', 'High'], angle: 90, kind: 'text', merge: false, line: 'none' },
        4,
      ),
      normalizeConditionRow(
        { name: 'Dose', values: ['', '2', '2', '2'], merge: true, line: 'none', kind: 'wedge-inc' },
        4,
      ),
    ],
    rows: [
      {
        id: 'r1',
        label: 'NLRP3',
        group: 'WCL',
        box,
        leveling: lev,
        adjust: { invert: false, min: 12, max: 245 },
        splices: [2],
        quantValues: ['1.00', '1.45', '2.10', '3.05'],
        membraneBounds: { x1: 40, y1: 30, x2: 360, y2: 230 },
        markers: [{ id: 'm1', x: 40, y: 100, kda: 100, ladderSide: 'left', confirmed: true }],
      },
    ],
  }
  const sc = scene(panel, cache)
  const svgStr = svg(sc)
  assert.ok(!svgStr.includes('>2<'), 'numeric wedge placeholder "2" must not render as text')
  assert.ok(svgStr.includes('rotate(-90 '), 'should render 90-degree angled headers')
  assert.ok(svgStr.includes('>1.45<') && svgStr.includes('>3.05<'), 'should render densitometry values below blot')
  assert.ok(
    sc.ops.some((o) => o.type === 'line' && o.color === '#ffffff' && o.weight >= 1),
    'should render compliant white splice divider',
  )

  const vb = computeMembraneViewBox(panel.rows[0], 400, 260)
  assert.ok(vb.w <= 400 && vb.x >= 0 && vb.y >= 0)

  const methods = methodsSummaryText([panel], [])
  assert.ok(methods.includes('Uniform linear brightness/contrast'))
  assert.ok(methods.includes('vertical dividing lines'))
  assert.ok(methods.includes('Densitometry was performed strictly on raw unadjusted pixel intensities'))
})

test('COLOR_PALETTES schema & quantifyRowLanes custom bounds regression', () => {
  assert.ok(COLOR_PALETTES.okabe && Array.isArray(COLOR_PALETTES.okabe.colors))
  for (const key of ['okabe', 'npg', 'aaas', 'gray']) {
    assert.equal(typeof COLOR_PALETTES[key].name, 'string')
    assert.ok(COLOR_PALETTES[key].colors.length >= 6)
    for (const [hex, label] of COLOR_PALETTES[key].colors) {
      assert.match(hex, /^#[0-9A-Fa-f]{6}$/)
      assert.equal(typeof label, 'string')
    }
  }
  const w = 20,
    h = 10
  const pixels = new Uint8Array(w * h).fill(255)
  for (let y = 3; y < 7; y++) {
    for (let x = 2; x < 8; x++) pixels[y * w + x] = 55
    for (let x = 12; x < 18; x++) pixels[y * w + x] = 155
  }
  const lanes = quantifyRowLanes(pixels, w, h, 2, [
    { x1: 0, x2: 0.5 },
    { x1: 0.5, x2: 1 },
  ])
  assert.equal(lanes.length, 2)
  assert.ok(lanes[0].intDen > lanes[1].intDen)
})

test('v0.6 per-row showQuant filter', () => {
  const sc = scene(
    {
      count: 3,
      width: 60,
      size: 7,
      font: 'Arial',
      side: '右侧',
      gap: 2,
      groupgap: 4,
      frame: 0.5,
      border: true,
      kda: false,
      showQuant: true,
      conditions: [],
      rows: [
        {
          id: 'r1',
          label: 'NLRP3',
          group: 'IP',
          box: { x: 0, y: 0, w: 90, h: 30 },
          showQuant: true,
          quantValues: ['1.00', '2.10', '0.50'],
        },
        {
          id: 'r2',
          label: 'GAPDH',
          group: 'Input',
          box: { x: 0, y: 0, w: 90, h: 30 },
          showQuant: false,
          quantValues: ['1.00', '1.02', '0.98'],
        },
      ],
    },
    new Map([
      ['r1', 'data:image/png;base64,iVBORw0KGgo='],
      ['r2', 'data:image/png;base64,iVBORw0KGgo='],
    ]),
  )
  const svgStr = svg(sc)
  assert.ok(svgStr.includes('2.10'))
  assert.ok(!svgStr.includes('1.02'))
})

test('resolveTickLabelPositions sorts unsorted markers so higher-MW band stays above lower-MW band', () => {
  const placed = resolveTickLabelPositions(
    [
      { label: '~100', t: 0.8 },
      { label: '~135', t: 0.2 },
    ],
    0,
    100,
    10,
  )
  assert.equal(placed[0].label, '~135')
  assert.equal(placed[1].label, '~100')
  assert.ok(placed[0].labelY < placed[1].labelY)
})

test('v0.7 trailing remark tags (new/repeat) do not hijack protein name and group labels emit data-group-label', () => {
  const a = parse('20260306 THP-1 mCat WYneN invitro N3IP (strip Strep-HRP) NLRP3 3s new.Tif')
  const b = parse('20260306 THP-1 mCat WYneN invitro N3IP (strip Strep-HRP) NLRP3 10s new.Tif')
  const m = parse('20260306 THP-1 mCat WYneN invitro N3IP (strip Strep-HRP) NLRP3 3s new MERGE.Tif')
  assert.equal(a.label, 'NLRP3')
  assert.equal(a.exposure, '3 s')
  assert.equal(a.group, 'IP: NLRP3')
  assert.equal(a.noteTag, 'new')
  assert.equal(b.label, 'NLRP3')
  assert.equal(b.exposure, '10 s')
  assert.equal(b.noteTag, 'new')
  assert.equal(a.family, b.family)
  assert.equal(m.merge, true)
  assert.equal(match(a, [a, b, m]).auto, m)

  const repFile = parse('20260306 iBMDM Input GAPDH 1s repeat.Tif')
  assert.equal(repFile.label, 'GAPDH')
  assert.equal(repFile.exposure, '1 s')
  assert.equal(repFile.noteTag, 'repeat')

  const sc = scene(
    {
      count: 3,
      width: 48,
      size: 7,
      font: 'Arial',
      side: '右侧',
      gap: 0.6,
      groupgap: 1.5,
      frame: 0.35,
      border: true,
      kda: false,
      conditions: [],
      rows: [
        {
          id: 'r1',
          label: 'NLRP3',
          group: 'IP: NLRP3',
          box: { x: 0, y: 0, w: 90, h: 30 },
        },
      ],
    },
    new Map([['r1', 'data:image/png;base64,iVBORw0KGgo=']]),
  )
  const svgInteractive = svg(sc, 0)
  assert.ok(svgInteractive.includes('data-group-label="IP: NLRP3"'))
  assert.ok(!svg(sc).includes('data-group-label='))
})

test('v0.8 FlagIP alias, bottom cellLine + custom size/italic, labelAlign left, interactive cond/kda attrs, and zero software footer in output.js', () => {
  assert.equal(normalizeGroupName('FlagIP').normalized, 'IP: Flag')
  assert.equal(normalizeGroupName('HAIP').normalized, 'IP: HA')
  assert.equal(normalizeGroupName('MycIP').normalized, 'IP: Myc')

  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const sc = scene(
    {
      count: 3,
      width: 48,
      size: 7,
      font: 'Arial',
      side: '右侧',
      gap: 0.6,
      groupgap: 1.5,
      frame: 0.35,
      border: true,
      kda: true,
      cellLine: 'HEK293T',
      cellLinePos: 'bottom-center',
      cellLineSize: 9,
      cellLineBold: true,
      cellLineItalic: true,
      labelAlign: 'left',
      conditions: [
        normalizeConditionRow({ name: 'Treat', values: ['-', '+', '+'], merge: false, line: 'none' }, 3),
      ],
      rows: [
        {
          id: 'r1',
          label: 'Flag-Target',
          group: 'IP: Flag',
          box: { x: 0, y: 0, w: 90, h: 30 },
          leveling: identityLeveling(90, 30),
          markers: [{ id: 'm1', x: 5, y: 15, kda: 55, ladderSide: 'left', confirmed: true }],
        },
      ],
    },
    new Map([['r1', tinyPng]]),
  )
  const cellOp = sc.ops.find((o) => o.cellLineTitle)
  const imgOp = sc.ops.find((o) => o.type === 'image')
  assert.ok(cellOp && imgOp)
  assert.ok(cellOp.y > imgOp.y + imgOp.h, 'bottom-center cellLine must render below blot strip')
  assert.equal(cellOp.size, 9)
  assert.equal(cellOp.italic, true)

  const lblOp = sc.ops.find((o) => o.type === 'text' && o.str === 'Flag-Target')
  assert.equal(lblOp.align, 'left')

  const svgInter = svg(sc, 0)
  assert.ok(svgInter.includes('data-cond-row="0"'))
  assert.ok(svgInter.includes('data-kda-row="0"'))
  assert.ok(svgInter.includes('data-cellline="1"'))
  assert.ok(!svg(sc).includes('data-cond-row='))

  const outSrc = fs.readFileSync(new URL('../src/output.js', import.meta.url), 'utf8')
  assert.ok(!outSrc.includes('Generated locally by GelFig'), 'Source Data and Lab Report PDFs must not contain software watermark footer')
})


test('v0.9.0: archive tree normalization, journal presets, transparent SVG, TIFF export & clean UI copy', () => {
  // 1. Archive project tree normalization prevents yt.map crash on legacy object format
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  store.set('gelfig_archive_projects_v2', JSON.stringify({ '课题A': ['Fig 1', 'Fig 2'] }))
  const treeFromObj = loadArchiveProjectTree()
  assert.ok(Array.isArray(treeFromObj) && treeFromObj.length === 1)
  assert.equal(treeFromObj[0].name, '课题A')
  assert.deepEqual(treeFromObj[0].sections, ['Fig 1', 'Fig 2'])

  saveArchiveProjectTree([{ name: '新课题', sections: ['Fig 1'] }])
  const reloaded = loadArchiveProjectTree()
  assert.equal(reloaded[0].name, '新课题')

  // 2. letterCase lower + labelColor + transparent SVG
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const sc = scene(
    {
      font: 'Arial',
      size: 7,
      width: 48,
      side: '右侧',
      gap: 0.5,
      groupgap: 1.4,
      border: true,
      frame: 0.35,
      kda: true,
      count: 3,
      letter: 'A',
      showLetter: true,
      letterCase: 'lower',
      conditions: [],
      rows: [
        {
          id: 'r1',
          label: 'NLRP3',
          labelColor: '#E64B35',
          group: 'Input',
          box: { x: 0, y: 0, w: 90, h: 30 },
          leveling: identityLeveling(90, 30),
          markers: [{ id: 'm1', x: 5, y: 15, kda: 110, ladderSide: 'left', confirmed: true }],
        },
      ],
    },
    new Map([['r1', tinyPng]]),
  )
  const letterOp = sc.ops.find((o) => o.type === 'text' && o.bold && o.str === 'a')
  assert.ok(letterOp, 'Nature lowercase panel letter should render as "a"')

  const svgOpaque = svg(sc, -1, { transparent: false })
  const svgTrans = svg(sc, -1, { transparent: true })
  assert.ok(svgOpaque.includes('<rect width="100%" height="100%" fill="white"/>'))
  assert.ok(!svgTrans.includes('<rect width="100%" height="100%" fill="white"/>'))
  assert.ok(svgTrans.includes('fill="#E64B35"'), 'labelColor should propagate to SVG text')

  // 3. Pure-JS lossless RGB TIFF encoder
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255])
  const tif = encodeTiffRgb(rgba, 2, 1, 600)
  assert.equal(tif[0], 0x49)
  assert.equal(tif[1], 0x49)
  assert.equal(tif[2], 42)
  assert.equal(tif[3], 0)
  assert.ok(tif.length > 120)

  // 4. Clean UI copy: no Web3Forms mention in user-visible UI, no 目标分子量
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(!appSrc.includes('目标分子量'), 'All 目标分子量 labels should be renamed to 理论分子量')
  assert.ok(!appSrc.includes('Web3Forms'), 'User-visible UI must not mention Web3Forms')
})


test('v0.9.1: single-line footer (Gemini 4 only), compact crop toolbar without 局部放大, loading chips & grouped quant', () => {
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(!appSrc.includes('GPT Astra 6.3'), 'Footer must only credit Gemini 4')
  assert.ok(appSrc.includes('wm-cambridge'), 'Cambridge serif italic signature class must be present')
  assert.ok(!appSrc.includes("btn('viewzoom', '局部放大'"), '局部放大 button should be removed from crop toolbar')
  assert.ok(appSrc.includes("'⑤ 调亮'"), 'Crop toolbar should include ⑤ 调亮 shortcut')
  assert.ok(appSrc.includes("loading: ['5 μL', '7 μL', '10 μL', '15 μL', '20 μL']"), 'Lab notes should include common loading volume chips')
  assert.ok(appSrc.includes('q-show-grp'), 'Quant sidebar should group show-quant checkboxes by group')
  assert.ok(appSrc.includes('swapquantorder'), 'Quant cards should support swapping order')
  assert.ok(!/for\s*\([^)]*\bof\s+\$\(/.test(appSrc), 'No broken single-$ for..of selector loops')
})

test('v0.9.2: crop eclData fix, scroll preserve, compact compose quant picker, modal undo, custom lab chips & archive view names', () => {
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(!appSrc.includes('img?.pixels'), 'crop() must not reference undefined img?.pixels')
  assert.ok(appSrc.includes('draft.eclData?.pixels'), 'crop() saturation check must use draft.eclData?.pixels')
  assert.ok(appSrc.includes('prevGalleryScroll'), 'render() must preserve main .gallery scrollTop')
  assert.ok(appSrc.includes('togglecomposeqlist'), 'Compose sidebar must include compact collapsible quant picker')
  assert.ok(appSrc.includes('attachDialogUndo'), 'Dialogs must support in-modal Cmd+Z / Cmd+Y undo/redo')
  assert.ok(appSrc.includes('LAB_CHIPS_KEY'), 'Lab notes preset chips must persist in localStorage')
  assert.ok(appSrc.includes("btn('lnusedate:' + todayISO(), '今天'"), 'Lab notes date must include 今天 shortcut button')
  assert.ok(appSrc.includes("btn('archView:grid', '卡片'"), 'Archive grid view should be labeled 卡片')
  assert.ok(appSrc.includes("btn('archView:table', '列表'"), 'Archive table view should be labeled 列表')
})

test('v0.9.3: smart bio-protein parse (V5 tag), fixed-height per-lane ROI densitometry, non-blocking UI & crop zoom', () => {
  const p1 = parse('20260804 293T, 293A A2D lys. V5 tag 0.5s.Tif', '20260804 293T, 293A A2D/')
  assert.equal(p1.label, 'V5')
  assert.equal(p1.group, 'WCL')
  assert.equal(p1.exposure, '0.5 s')

  const p2 = parse('20260804 Flag tag 10s.tif')
  assert.equal(p2.label, 'Flag')

  const w = 20, h = 40
  const px = new Uint8Array(w * h).fill(250)
  for (let y = 8; y < 12; y++) for (let x = 2; x < 8; x++) px[y * w + x] = 50
  for (let y = 26; y < 34; y++) for (let x = 2; x < 8; x++) px[y * w + x] = 10
  for (let y = 20; y < 24; y++) for (let x = 12; x < 18; x++) px[y * w + x] = 0

  const fullRes = quantifyRowLanes(px, w, h, 2)
  const roiRes = quantifyRowLanes(px, w, h, 2, null, { mode: 'per-lane', boxHFrac: 0.25, yTops: [0.15, 0.45] })
  assert.equal(roiRes[0].area, roiRes[1].area, 'Per-lane fixed-height ROI must lock identical area across lanes')
  assert.ok(roiRes[0].intDen < fullRes[0].intDen * 0.5, 'ROI on Lane 1 should exclude lower non-specific smear')
  assert.ok(roiRes[1].satRatio > 0.1, 'Lane 2 saturated band should report satRatio > 0.1')

  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('async function runBg('), 'Background renders must use non-blocking runBg')
  assert.ok(appSrc.includes('libtoggleall'), 'Library must include 全部收起/展开 toggle')
  assert.ok(appSrc.includes('zoomDraftAt('), 'Crop view must support synchronized pinch/wheel zoom')
  assert.ok(appSrc.includes("qroimode:per-lane"), 'Densitometry must include per-lane truncation ROI mode')
})

test('v0.9.4: Marker-width lane estimation, free-size ROI boxes, auto-peak snap, skipLanes & Cambridge font', () => {
  // 1. Marker-width lane estimation: 540px ROI with ~90px Marker exclusions -> 6 lanes
  const est6 = estimateLanesFromMarkers({ x: 100, y: 50, w: 540, h: 200 }, [
    { x1: 10, x2: 100 },
    { x1: 640, x2: 728 },
  ], 1)
  assert.equal(est6, 6, 'Should estimate 6 lanes from Marker exclusion width instead of collapsing to 1')

  // 2. Per-lane free-size ROI boxes + skipLanes + autoDetectLaneBandYs
  const w = 30
  const h = 50
  const px = new Uint8Array(w * h).fill(245)
  // Lane 1: blank control
  // Lane 2: band at y=10..15
  for (let y = 10; y < 15; y++) for (let x = 12; x < 18; x++) px[y * w + x] = 30
  // Lane 3: band at y=35..41
  for (let y = 35; y < 41; y++) for (let x = 22; x < 28; x++) px[y * w + x] = 20

  const peaks = autoDetectLaneBandYs(px, w, h, 3, null, 0.2)
  assert.equal(peaks[0].hasSignal, false, 'Blank lane should report hasSignal=false')
  assert.equal(peaks[1].hasSignal, true, 'Lane 2 band should be detected')
  assert.equal(peaks[2].hasSignal, true, 'Lane 3 band should be detected')
  assert.ok(peaks[1].y1 < 0.25 && peaks[2].y1 > 0.6, 'Auto-peak should snap to upper band in Lane 2 and lower band in Lane 3')

  const freeRes = quantifyRowLanes(px, w, h, 3, null, {
    mode: 'per-lane',
    boxes: [
      { x1: 0.05, x2: 0.3, y1: 0.3, y2: 0.5 },
      { x1: 0.38, x2: 0.62, y1: 0.16, y2: 0.34 },
      { x1: 0.7, x2: 0.96, y1: 0.66, y2: 0.88 },
    ],
    skipLanes: [true, false, false],
  })
  assert.equal(freeRes[0].skipped, true, 'Lane 1 should be marked skipped')
  assert.equal(freeRes[1].skipped, false)
  assert.ok(freeRes[1].intDen > 2000 && freeRes[2].intDen > 2000, 'Independent ROI boxes should integrate both bands')
  assert.notEqual(freeRes[1].area, freeRes[2].area, 'Free-size ROI boxes should allow independent box dimensions')

  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(cssSrc.includes('.wm-cambridge') && cssSrc.includes('Baskerville'), 'Footer must use Baskerville .wm-cambridge CSS')
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('panDraftBy('), 'Dual-crop must support 2-finger trackpad panning')
  assert.ok(appSrc.includes('toggleexpand:merge'), 'Dual-crop must support single-view expand toggle')
  assert.ok(appSrc.includes('qroiautopeak') && appSrc.includes('qroilocksize') && appSrc.includes('qswitchexp'), 'Densitometry must include auto-peak, lockSize toggle, and overexposure switch')
})

test('v0.9.5: mirrorLayout, bracket sub-bands, labelPrefix, groupVertical, side-by-side crop, unsaved guard & compact export', () => {
  const basePanel = {
    name: 'Panel D',
    count: 3,
    width: 60,
    font: 9,
    gap: 3,
    border: true,
    kda: true,
    side: 'right',
    labelAlign: 'right',
    mirrorLayout: false,
    labelPrefix: '',
    groupVertical: false,
    rows: [
      {
        id: 'r1',
        label: 'ASC',
        group: 'TX-100 insoluble',
        box: { x: 0, y: 0, w: 300, h: 150 },
        leveling: identityLeveling(300, 150),
        markers: [
          { id: 'm1', x: 10, y: 18, kda: 170, ladderSide: 'left', confirmed: true },
          { id: 'm2', x: 10, y: 63, kda: 72, ladderSide: 'left', confirmed: true },
          { id: 'm3', x: 10, y: 98, kda: 43, ladderSide: 'left', confirmed: true },
          { id: 'm4', x: 10, y: 132, kda: 26, ladderSide: 'left', confirmed: true },
        ],
        bands: [
          { name: 'ASC(oligomer)', marker: 'bracket', t: 0.25, t1: 0.08, t2: 0.44 },
          { name: 'ASC(dimer)', marker: 'tick', t: 0.65 },
          { name: 'ASC', marker: 'none', t: 0.88 },
        ],
      },
      {
        id: 'r2',
        label: 'Actin',
        group: 'WCL',
        box: { x: 0, y: 0, w: 300, h: 50 },
        leveling: identityLeveling(300, 50),
        markers: [{ id: 'm5', x: 10, y: 25, kda: 43, ladderSide: 'left', confirmed: true }],
      },
    ],
  }

  // 1) Default layout with bracket & prefix
  const scDefault = scene({ ...basePanel, labelPrefix: 'α-' }, new Map())
  const textsDefault = scDefault.ops.filter((o) => o.type === 'text')
  assert.ok(textsDefault.some((t) => t.str === 'α-Actin'), 'labelPrefix α- should be applied to row label')
  assert.ok(textsDefault.some((t) => t.str === 'α-ASC(oligomer)'), 'labelPrefix α- should be applied to sub-band label')
  const rb0Default = scDefault.rowBounds[0]
  const actinTextDefault = textsDefault.find((t) => t.str === 'α-Actin')
  const kdaTextDefault = textsDefault.find((t) => t.str === '170')
  assert.ok(actinTextDefault.x < rb0Default.x, 'Default layout places protein label on the LEFT of image')
  assert.ok(kdaTextDefault.x > rb0Default.x + rb0Default.w, 'Default layout places kDa on the RIGHT of image')

  // 2) Mirror layout + vertical group labels + bracket vector lines
  const scMirror = scene({ ...basePanel, mirrorLayout: true, groupVertical: true, labelPrefix: 'IB: ' }, new Map())
  const textsMirror = scMirror.ops.filter((o) => o.type === 'text')
  const linesMirror = scMirror.ops.filter((o) => o.type === 'line')
  const rb0Mirror = scMirror.rowBounds[0]
  const actinTextMirror = textsMirror.find((t) => t.str === 'IB: Actin')
  const kdaTextMirror = textsMirror.find((t) => t.str === '170')
  const groupTextMirror = textsMirror.find((t) => t.str === 'TX-100 insoluble')
  assert.ok(actinTextMirror && actinTextMirror.x > rb0Mirror.x + rb0Mirror.w, 'mirrorLayout places protein label on the RIGHT of image')
  assert.ok(kdaTextMirror && kdaTextMirror.x < rb0Mirror.x, 'mirrorLayout places kDa on the LEFT of image')
  assert.equal(groupTextMirror?.angle, -90, 'groupVertical should rotate group text by -90 degrees')
  // Bracket draws 3 line segments (vertical spine + top/bottom horizontal arms) on the right side in mirror mode
  const bracketSpines = linesMirror.filter(
    (l) => l.x === l.X && l.x > rb0Mirror.x + rb0Mirror.w && Math.abs(l.Y - l.y) > 4,
  )
  assert.ok(bracketSpines.length >= 1, 'Range bracket should render a vertical spine spanning t1..t2')
  const svgMirror = svg(scMirror)
  assert.ok(svgMirror.includes('rotate(-90'), 'SVG output must serialize vertical group text rotation')

  // 3) App & CSS wiring checks
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('beforeunload') && appSrc.includes('hasUnsavedChanges'), 'Unsaved changes beforeunload protection must be wired')
  assert.ok(appSrc.includes('togglecroplayout') && cssSrc.includes('.view.crop-side'), 'Side-by-side Dual-Crop layout and toggle must be wired')
  assert.ok(appSrc.includes('togglemirror') && appSrc.includes('addrbandbracket') && appSrc.includes('setprefix'), 'Compose mirror, bracket, and prefix actions must be wired')
  assert.ok(appSrc.includes('stagePanDrag') && cssSrc.includes('.exp-grid-4'), 'Compose stage pan and compact export modal grid must be wired')
})

test('v0.9.6: mirror kDa non-overlap, 2D scale & outerGroup, bracket dual handles, no dots in export, crop-side grid & splice scope', () => {
  const panel = {
    name: 'Panel C',
    count: 3,
    width: 60,
    size: 7,
    font: 'Arial',
    gap: 1.5,
    groupgap: 3,
    border: true,
    frame: 0.35,
    kda: true,
    side: 'right',
    mirrorLayout: true,
    outerGroup: '2D SDS-PAGE',
    conditions: [
      { title: 'A2D', cells: ['1,236', '720', '242'], kind: 'scale', line: 'none', merge: false, angle: 0 },
    ],
    rows: [
      {
        id: 'r1',
        label: 'ASC',
        group: 'LPS',
        box: { x: 0, y: 0, w: 300, h: 150 },
        leveling: identityLeveling(300, 150),
        markers: [
          { id: 'm1', x: 10, y: 18, kda: 170, ladderSide: 'left', confirmed: true },
          { id: 'm2', x: 10, y: 120, kda: 25, ladderSide: 'left', confirmed: true },
        ],
        bands: [
          { id: 'b-olig', name: 'ASC(oligomer)', marker: 'bracket', t: 0.25, t1: 0.08, t2: 0.44 },
          { id: 'b-mono', name: 'ASC', marker: 'tick', t: 0.85 },
        ],
      },
    ],
  }
  const sc = scene(panel, new Map())
  const texts = sc.ops.filter((o) => o.type === 'text')
  const condTitle = texts.find((t) => t.str === 'A2D')
  const kdaHdr = texts.find((t) => t.str === 'kDa')
  const outerGrp = texts.find((t) => t.str === '2D SDS-PAGE')
  assert.ok(condTitle && kdaHdr, 'Both condition title and kDa header must exist')
  assert.ok(kdaHdr.y > condTitle.y + 4, 'In mirrorLayout, kDa must sit strictly below condition title A2D with zero overlap')
  assert.ok(outerGrp && outerGrp.angle === -90, 'outerGroup should render rotated -90 degrees')

  // Bracket emits two handles (t1 and t2), exported SVG (selected = -1) emits ZERO magenta handles
  const t1H = sc.bandHandles.find((h) => h.bandId === 'b-olig' && h.part === 't1')
  const t2H = sc.bandHandles.find((h) => h.bandId === 'b-olig' && h.part === 't2')
  assert.ok(t1H && t2H && t2H.tickY > t1H.tickY, 'Bracket band must expose both top (t1) and bottom (t2) drag handles')
  const exportedSvg = svg(sc)
  assert.ok(!exportedSvg.includes('class="band-handle"'), 'Exported SVG must never contain interactive magenta handles')
  const previewSvg = svg(sc, 0)
  assert.ok(previewSvg.includes('data-band-part="t1"') && previewSvg.includes('data-band-part="t2"'), 'Preview SVG must expose dual bracket handles')

  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(cssSrc.includes('display: grid !important;') && cssSrc.includes('.exp-hover-tip'), 'Side-by-side grid override and export hover tip CSS must exist')
  assert.ok(appSrc.includes('togglesplicescope') && appSrc.includes('exp-hover-tip'), 'Splice scope toggle and export hover tip must be wired')
})

test('v0.9.7: true Merge Marker band-width lane estimation, tight mirror kDa, project scope & multi-json auto-restore', () => {
  // 1) Synthetic Merge image with 548px sample box, 118px left exclusion (true 90px ladder), 169px right exclusion (with outer handwriting)
  const mw = 900,
    mh = 400
  const mp = new Uint8Array(mw * mh).fill(210)
  // Draw periodic ladder rungs (width 90px) inside left exclusion [10..128] at x=25..114
  for (const ry of [80, 120, 160, 200, 240, 280, 320]) {
    for (let y = ry; y < ry + 10; y++) {
      for (let x = 25; x < 115; x++) mp[y * mw + x] = 75
      for (let x = 690; x < 780; x++) mp[y * mw + x] = 75
    }
  }
  // Draw dark outer handwriting on far right edge [810..845]
  for (let y = 140; y < 220; y++) {
    for (let x = 815; x < 840; x++) mp[y * mw + x] = 45
  }
  const mergeImg = { w: mw, h: mh, pixels: mp }
  const est5 = estimateLanesFromMarkers(
    { x: 128, y: 120, w: 548, h: 120 },
    [
      { x1: 10, x2: 128 }, // 118px
      { x1: 676, x2: 845 }, // 169px bloated by handwriting
    ],
    1,
    mergeImg,
    identityLeveling(mw, mh),
  )
  assert.equal(est5, 5, 'Should measure true Marker ladder width inside Merge (ignoring handwriting) and estimate 5 lanes')

  // Fallback without mergeImg should also use cleanest narrowest exclusion and return 5
  const est5Fallback = estimateLanesFromMarkers(
    { x: 128, y: 120, w: 548, h: 120 },
    [
      { x1: 10, x2: 128 },
      { x1: 676, x2: 845 },
    ],
    1,
  )
  assert.equal(est5Fallback, 5, 'Fallback without Merge pixels should pick narrowest Marker exclusion and estimate 5 lanes')

  // 2) Tight mirror kDa placement: when top tick has headroom >= f*1.15, kDa sits beside row 0 top-left without an empty gap line
  const scTight = scene(
    {
      name: 'Panel A',
      count: 5,
      width: 60,
      size: 7,
      font: 'Arial',
      gap: 1.5,
      groupgap: 3,
      border: true,
      frame: 0.35,
      kda: true,
      side: 'right',
      mirrorLayout: true,
      conditions: [{ title: 'Nig', cells: ['0', '5', '10', '15', '30'], kind: 'text', line: 'none', merge: false, angle: 0 }],
      rows: [
        {
          id: 'r1',
          label: 'ASC',
          group: 'Tx-100 insoluble',
          box: { x: 0, y: 0, w: 300, h: 220 },
          leveling: identityLeveling(300, 220),
          markers: [
            { id: 'm1', x: 10, y: 45, kda: 180, ladderSide: 'left', confirmed: true },
            { id: 'm2', x: 10, y: 185, kda: 25, ladderSide: 'left', confirmed: true },
          ],
        },
      ],
    },
    new Map(),
  )
  const texts = scTight.ops.filter((o) => o.type === 'text')
  const nigHdr = texts.find((t) => t.str === 'Nig')
  const kdaHdr = texts.find((t) => t.str === 'kDa')
  const rb0 = scTight.rowBounds[0]
  assert.ok(kdaHdr.y > rb0.y && kdaHdr.y < rb0.y + 10, 'When headroom suffices, mirror kDa should tuck cleanly inside row 0 top-left')
  assert.ok(rb0.y - nigHdr.y < 12, 'Should not insert a wasted empty line between Nig header and gel top edge')

  // 3) App wiring: exportProjectScope & multi-json auto-restore
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('export-proj-scope') && appSrc.includes('function project(scope ='), 'Project scope (all/current) must be wired')
  assert.ok(appSrc.includes('sortedProj') && appSrc.includes('已自动恢复最新工程'), 'Folder import must auto-restore newest .gel.json when multiple exist')
})

test('v0.9.8: Cell palette, vertical group label clearance, free-form annotations, universal resizable columns & smart workflow wiring', () => {
  // 1) Cell Press color palette
  assert.ok(COLOR_PALETTES.cell && Array.isArray(COLOR_PALETTES.cell.colors))
  assert.ok(COLOR_PALETTES.cell.name.includes('Cell'))
  assert.ok(COLOR_PALETTES.cell.colors.length >= 6)

  // 2) Vertical group text clearance & free-form vector annotations in scene() + svg()
  const sc = scene(
    {
      name: 'Panel A',
      count: 4,
      width: 56,
      size: 7,
      font: 'Arial',
      gap: 1.5,
      groupgap: 3,
      border: true,
      frame: 0.35,
      kda: true,
      side: '右侧',
      groupVertical: true,
      annotations: [
        { id: 'ann-1', text: 'Day 1 Repeat', x: 60, y: 12, fontSize: 7, color: '#334155', bold: true, italic: false, bg: true },
      ],
      conditions: [],
      rows: [
        {
          id: 'r1',
          label: 'ASC',
          group: 'Tx-100 insoluble',
          box: { x: 0, y: 0, w: 240, h: 120 },
          leveling: identityLeveling(240, 120),
          markers: [{ id: 'm1', x: 10, y: 60, kda: 25, ladderSide: 'left', confirmed: true }],
        },
      ],
    },
    new Map(),
  )
  const grpLine = sc.ops.find((o) => o.type === 'line' && o.x === o.X && o.x > sc.rowBounds[0].x + sc.rowBounds[0].w)
  const grpText = sc.ops.find((o) => o.type === 'text' && o.str === 'Tx-100 insoluble')
  assert.ok(grpLine && grpText, 'Vertical group line and text must exist')
  assert.ok(grpText.x - grpLine.x >= 9, 'Vertical group text must have ample clearance from vertical group line (no overlap)')
  const annOp = sc.ops.find((o) => o.type === 'text' && o.annId === 'ann-1')
  const annBoxOp = sc.ops.find((o) => o.type === 'rect' && o.annId === 'ann-1')
  assert.ok(annOp && annBoxOp, 'Free-form annotation text and optional background box must emit vector ops')
  const svgExport = svg(sc)
  assert.ok(svgExport.includes('Day 1 Repeat'), 'Exported SVG must contain free-form annotation text')
  assert.ok(!svgExport.includes('data-ann-id='), 'Exported SVG must strip interactive data-ann-id attributes')
  assert.ok(svg(sc, 0).includes('data-ann-id="ann-1"'), 'Preview SVG must expose data-ann-id for drag & double-click edit')

  // 3) App & CSS wiring checks for v0.9.8 features
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('自动测道') && appSrc.includes('resetcrop'), 'Slim crop toolbar must use 自动测道 and one-click reset')
  assert.ok(appSrc.includes('splitByImmediateSubfolder') && appSrc.includes('openSaveProjectDialog'), 'Multi-subfolder auto-Panel and Mode A/B save dialog must be wired')
  assert.ok(appSrc.includes('openPersonalLibraryBackupDialog') && appSrc.includes('checkAutoShowChangelog'), '3-in-1 library backup and auto changelog must be wired')
  assert.ok(appSrc.includes('applySavedColWidths') && cssSrc.includes('.col-resizer'), 'Universal resizable table columns must be wired')
  assert.ok(appSrc.includes('20260501 HEK293T input GAPDH 1s.tif'), 'Generic textbook naming examples must be present')
})

test('v0.9.9: BCA Pierce 9-point engine (linear/quadratic + sample prep + WR), robust adjacent-median auto-lane & redesigned changelog', () => {
  // 1) BCA linear & quadratic regression + sample dilution & pipetting recipe + maxFeasibleConc
  assert.equal(BCA_PRESETS.pierce_9.concs.length, 9)
  const bca = defaultBcaState('pierce_9')
  const syntheticOds = [0.10, 0.125, 0.225, 0.35, 0.60, 0.85, 1.10, 1.60, 2.10]
  bca.standards.forEach((st, idx) => {
    st.ods = [String(syntheticOds[idx]), String(syntheticOds[idx]), '']
  })
  const fitLin = fitBcaCurve(bca.standards, { fitMode: 'linear', subtractBlank: true })
  assert.equal(fitLin.ok, true)
  assert.ok(fitLin.r2 > 0.9999, 'Perfect linear standards must yield R² > 0.9999')
  assert.ok(Math.abs(fitLin.k - 1.0) < 0.01)

  // Outlier replicate exclusion
  bca.standards[4].ods = ['0.60', '1.99', '']
  bca.standards[4].excluded = [false, true, false]
  const fitExcl = fitBcaCurve(bca.standards, { fitMode: 'linear', subtractBlank: true })
  assert.ok(fitExcl.r2 > 0.9999, 'Excluding bubble outlier replicate must preserve R² > 0.9999')

  // Quadratic fit
  const fitQuad = fitBcaCurve(bca.standards, { fitMode: 'quadratic', subtractBlank: true })
  assert.equal(fitQuad.ok, true)
  assert.ok(fitQuad.r2 > 0.999)

  // Sample preparation (5x dilution, OD=0.90 -> net 0.80 -> diluted 0.80 -> stock 4.0 ug/uL; target 2.0 ug/uL in 50 uL + 5x Loading -> 25 uL protein + 15 uL buffer + 10 uL Loading)
  const prep = computeBcaSamples(
    [
      { id: 's1', name: 'Ctrl', dilution: '5', ods: ['0.90', '0.90', ''], excluded: [false, false, false] },
      { id: 's2', name: 'Low', dilution: '1', ods: ['1.10', '1.10', ''], excluded: [false, false, false] }, // stock 1.0 < 2.0 -> low_conc
    ],
    fitLin,
    { prepMode: 'conc', targetConc: 2.0, totalVol: 50, loadingX: 5, defaultDilution: 1 },
  )
  assert.ok(Math.abs(prep.rows[0].stockConc - 4.0) < 0.05)
  assert.ok(Math.abs(prep.rows[0].proteinVol - 25.0) < 0.5)
  assert.ok(Math.abs(prep.rows[0].bufferVol - 15.0) < 0.5)
  assert.ok(Math.abs(prep.rows[0].loadingVol - 10.0) < 0.1)
  assert.equal(prep.rows[0].status, 'ok')
  assert.equal(prep.rows[1].status, 'low_conc')
  assert.ok(prep.maxFeasibleConc > 0.7 && prep.maxFeasibleConc <= 0.81)

  // Working reagent 50:1 calculator
  const wr = computeWorkingReagent(30, 200, 1.1)
  assert.ok(Math.abs(wr.totalMl - 6.6) < 0.01)
  assert.ok(Math.abs(wr.reagentAMl * 1000 / wr.reagentBUl - 50) < 0.1)

  // 2) Auto-lane estimation must ignore narrow dark membrane-edge artifacts & far-away Markers (no 20-lane explosion!)
  const mw = 1200, mh = 400
  const mp = new Uint8Array(mw * mh).fill(215)
  // Left exclusion [10..110]: narrow 14px dark edge shadow at x=12..25 + real 70px Marker ladder at x=30..100
  for (let y = 40; y < 360; y++) {
    for (let x = 12; x < 26; x++) mp[y * mw + x] = 35
  }
  for (const ry of [70, 120, 170, 220, 270, 320]) {
    for (let y = ry; y < ry + 12; y++) {
      for (let x = 30; x < 100; x++) mp[y * mw + x] = 70
      for (let x = 670; x < 740; x++) mp[y * mw + x] = 70
    }
  }
  const est6 = estimateLanesFromMarkers(
    { x: 112, y: 100, w: 540, h: 140 },
    [
      { x1: 10, x2: 110 }, // adjacent left
      { x1: 655, x2: 755 }, // adjacent middle
      { x1: 1060, x2: 1160 }, // far-away right on another membrane
    ],
    1,
    { w: mw, h: mh, pixels: mp },
    identityLeveling(mw, mh),
  )
  assert.ok(est6 >= 5 && est6 <= 7, `Expected ~6 lanes, got ${est6}`)

  // 3) App & CSS wiring checks for Step 6 BCA and redesigned changelog
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(appSrc.includes("'BCA 定量'") && appSrc.includes('function bcaView('), 'Step 6 BCA view must be wired')
  assert.ok(appSrc.includes('cl-card-head') && cssSrc.includes('dialog.cl-dlg'), 'Redesigned changelog modal must be wired')
})

test('v1.0.0 · unified Excel grid, BCA multi-record store, default loadTotalVol & optional Panel sync', () => {
  assert.match(APP_VERSION, /^1\.0\.\d+$/)
  const st = defaultBcaState('pierce_9')
  assert.equal(st.prepMode, 'load', 'BCA should default to per-well protein loading mode')
  assert.equal(st.loadTotalVol, 50, 'BCA load mode should default to 50 uL total volume')

  const fit = fitBcaCurve(
    [
      { conc: 0, ods: ['0.10', '0.10', ''], excluded: [false, false, false] },
      { conc: 1.0, ods: ['1.10', '1.10', ''], excluded: [false, false, false] },
      { conc: 2.0, ods: ['2.10', '2.10', ''], excluded: [false, false, false] },
    ],
    { fitMode: 'linear', subtractBlank: true },
  )
  const calc = computeBcaSamples(
    [{ name: 'S1', dilution: '5', ods: ['0.90', '0.90', ''], excluded: [false, false, false] }],
    fit,
    { prepMode: 'load', loadUg: 20, loadVol: 10, loadTotalVol: 80, loadingX: 5, defaultDilution: 5 },
  )
  assert.equal(calc.totalVol, 80)
  assert.equal(calc.targetConc, 2)
  assert.equal(calc.loadingVol, 16)
  assert.ok(Math.abs(calc.rows[0].proteinVol - 40) < 0.05)
  assert.ok(Math.abs(calc.rows[0].bufferVol - 24) < 0.05)
  assert.ok(calc.rows[0].maxRowConc > 3.1 && calc.rows[0].maxRowConc < 3.3)

  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('function bcaSidebar('), 'BCA sidebar library must exist')
  assert.ok(appSrc.includes('function openBcaSyncDialog('), 'Optional BCA sync modal must exist')
  assert.ok(appSrc.includes('function openBcaExportDialog('), 'BCA context-aware export modal must exist')
  assert.ok(appSrc.includes('function initUniversalExcelGrid('), 'Universal Excel grid engine must exist')
  assert.ok(appSrc.includes('data-excel-grid="1"'), 'Tables must opt into universal Excel grid')
  assert.ok(appSrc.includes('bcaRecords: listBcaRecords()'), '4-in-1 backup must include BCA records')
  assert.ok(cssSrc.includes('.xl-sel') && cssSrc.includes('.bca-rec-card'), 'v1.0.0 CSS tokens must be present')
})

test('v1.0.1 · row notes never overlap group bar or clip off-canvas, and noLineCells hides per-cell underline', () => {
  assert.match(APP_VERSION, /^1\.0\.\d+$/)
  const dummyCache = new Map([['r1', 'data:image/png;base64,iVBORw0KGgo=']])
  const basePanel = {
    name: 'Panel A',
    count: 4,
    font: 'Arial',
    size: 7,
    width: 48,
    gap: 0.6,
    groupgap: 1.5,
    border: true,
    frame: 0.35,
    kda: false,
    side: '右侧',
    rows: [
      {
        id: 'r1',
        label: 'NLRP3',
        group: 'WCL',
        box: { x: 0, y: 0, w: 400, h: 100 },
        notes: [
          { text: '*', side: 'right', t: 0.3, color: '#000000' },
          { text: 'IgG H', side: 'right', t: 0.7, color: '#000000' },
        ],
      },
    ],
    conditions: [
      {
        title: '',
        cells: ['Ctrl', 'Ctrl', 'Treat', 'Treat'],
        colors: [],
        noLineCells: [false, false, true, false],
        merge: false,
        line: 'rule',
        angle: 0,
        kind: 'text',
      },
    ],
  }
  const scWithGrp = scene(basePanel, dummyCache)
  const iggOp = scWithGrp.ops.find((o) => o.type === 'text' && o.str === 'IgG H')
  const grpBound = scWithGrp.groupBounds[0]
  assert.ok(iggOp && grpBound, 'IgG H note and WCL group bound must both exist')
  assert.ok(iggOp.x + iggOp.w < grpBound.x, 'IgG H note must sit strictly left of WCL group bar without overlap')
  assert.ok(iggOp.x + iggOp.w < scWithGrp.width, 'IgG H note must stay inside canvas width')

  const noGrpPanel = { ...basePanel, rows: [{ ...basePanel.rows[0], group: '' }] }
  const scNoGrp = scene(noGrpPanel, dummyCache)
  const iggNoGrp = scNoGrp.ops.find((o) => o.type === 'text' && o.str === 'IgG H')
  assert.ok(iggNoGrp, 'IgG H note must exist without group')
  assert.ok(iggNoGrp.x + iggNoGrp.w < scNoGrp.width - 5, 'IgG H note must never clip past right canvas edge')

  const svgStr = svg(scWithGrp, 0)
  assert.ok(svgStr.includes('data-note-row="0" data-note-idx="1"'), 'SVG must emit data-note-row and data-note-idx')

  const ruleLines = scWithGrp.ops.filter((o) => o.type === 'line' && o.weight === 0.5 && Math.abs(o.y - o.Y) < 0.01)
  assert.equal(ruleLines.length, 3, 'noLineCells must suppress underline for lane 3 while keeping others')

  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('gelfig_bca_vol_presets_v1'), 'Editable BCA volume presets must persist')
  assert.ok(appSrc.includes('bcaZoomChart') && !appSrc.includes('calcBcaPrep(') && cssSrc.includes('.bca-chart-lightbox'), 'BCA chart lightbox must call computeBcaSamples')
  assert.ok(appSrc.includes('bcaClearSmpAll'), 'BCA sample table clear-all button must exist')
  assert.ok(appSrc.includes("condEl.style.maxHeight = 'none'") && cssSrc.includes('.compose-splitter'), 'Compose splitter must clear max-height so upward drag works')
  assert.ok(appSrc.includes('lastExportedProjectHash'), 'Export .gel.json content-hash dedup must exist')
  assert.ok(appSrc.includes('gelfig_last_preset_v1'), 'Last layout preset persistence must exist')
})

test('v1.0.2 · ECL sample-lane estimation, loading-control detection, layered PSD export, and Panel tab truncation', async () => {
  assert.match(APP_VERSION, /^1\.0\.\d+$/)

  // 1. Loading-control name detection
  assert.equal(isLoadingControlName('β-actin'), true)
  assert.equal(isLoadingControlName('Actin 0.05s'), true)
  assert.equal(isLoadingControlName('GAPDH'), true)
  assert.equal(isLoadingControlName('α-Tubulin'), true)
  assert.equal(isLoadingControlName('HSP90'), true)
  assert.equal(isLoadingControlName('Vinculin'), true)
  assert.equal(isLoadingControlName('NLRP3'), false)
  assert.equal(isLoadingControlName('GSDMD'), false)

  // 2. Synthetic 12-lane ECL blot periodicity estimation
  const w = 1200,
    h = 200
  const pixels = new Uint8Array(w * h).fill(245)
  const lanePitch = 80
  const startX = 140
  for (let lane = 0; lane < 12; lane++) {
    const cx = startX + lane * lanePitch
    for (let y = 75; y <= 115; y++) {
      for (let x = cx - 22; x <= cx + 22; x++) {
        const dx = (x - cx) / 18
        const dy = (y - 95) / 14
        const d = Math.exp(-(dx * dx + dy * dy))
        pixels[y * w + x] = Math.max(15, Math.round(245 - 210 * d))
      }
    }
  }
  const synRes = analyzeEclSampleLanes({ w, h, pixels }, { x: 80, y: 60, w: 1020, h: 70 })
  assert.equal(synRes.lanes, 12, 'Synthetic 12-lane blot should estimate exactly 12 sample lanes')
  assert.ok(synRes.conf >= 0.7, 'Confidence on clean 12-lane blot should be high')

  // 3. Layered PSD export produces valid 8BPS binary header with editable text layers
  const dummyCache = new Map([['r1', 'data:image/png;base64,iVBORw0KGgo=']])
  const sc = scene(
    {
      name: 'Panel A',
      count: 4,
      font: 'Arial',
      size: 7,
      width: 48,
      gap: 0.6,
      groupgap: 1.5,
      border: true,
      frame: 0.35,
      kda: true,
      side: '右侧',
      rows: [
        {
          id: 'r1',
          label: 'β-actin',
          group: 'WCL',
          box: { x: 0, y: 0, w: 400, h: 100 },
          ticks: [{ kda: 45, y: 0.5 }],
        },
      ],
      conditions: [
        {
          title: '',
          cells: ['WT', 'WT', 'KO', 'KO'],
          colors: [],
          merge: true,
          line: 'rule',
          angle: 0,
          kind: 'text',
        },
      ],
    },
    dummyCache,
  )
  const psdBlob = await panelPsd(sc, { dpi: 150, transparent: false })
  assert.ok(psdBlob && psdBlob.size > 512, 'panelPsd must return a non-empty Blob')
  const psdBytes = new Uint8Array(await psdBlob.arrayBuffer())
  const sig = String.fromCharCode(psdBytes[0], psdBytes[1], psdBytes[2], psdBytes[3])
  assert.equal(sig, '8BPS', 'PSD binary must start with 8BPS Photoshop signature')
  const asciiDump = Buffer.from(psdBytes).toString('latin1')
  assert.ok(asciiDump.includes('TySh'), 'PSD must include native editable Photoshop Type Tool (TySh) text layers')

  // 4. UI & wiring checks
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const cssSrc = fs.readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('panel-tab-label') && cssSrc.includes('.panel-tab-label'), 'Panel tab truncation wrapper must exist')
  assert.ok(appSrc.includes('fillpanelname:full') && appSrc.includes('fillpanelname:short'), 'Panel rename modal must offer quick fill buttons')
  assert.ok(appSrc.includes('样品泳道') && appSrc.includes('estimatePanelSampleLanes'), 'Sample lane estimation must be wired')
  assert.ok(appSrc.includes("['write:psd'") && appSrc.includes("if (kind === 'psd')"), 'Layered PSD export must be wired in export dialog')
})

test('v1.0.3 · Panel-locked loading-control lane count, true-zero band-core saturation & HiLo overlay', () => {
  assert.match(APP_VERSION, /^1\.0\.\d+$/)
  assert.equal(isLoadingControlName('Na/K-ATPase'), true)
  assert.equal(isLoadingControlName('β2M'), true)
  assert.equal(isLoadingControlName('VDAC'), true)
  assert.equal(isLoadingControlName('Lamin B1'), true)

  // Synthetic 3-lane strip (300 x 80): Lane 1 has px=1 (no zero clip), Lane 2 has 4 zero pixels (<15% / <20px), Lane 3 has large flat-top zero core
  const w = 300,
    h = 80
  const px = new Uint8Array(w * h).fill(220)
  for (let y = 28; y <= 52; y++) {
    // Lane 1: strong band, minimum pixel = 1 (not clipped)
    for (let x = 20; x < 80; x++) px[y * w + x] = y >= 38 && y <= 42 ? 1 : 90
    // Lane 2: strong band, only 6 zero pixels
    for (let x = 120; x < 180; x++) px[y * w + x] = 90
    // Lane 3: genuinely overexposed flat-top band (50% of band signal is 0)
    for (let x = 220; x < 280; x++) px[y * w + x] = y >= 34 && y <= 46 ? 0 : 90
  }
  for (let x = 147; x < 153; x++) px[40 * w + x] = 0

  const lanes = quantifyRowLanes(px, w, h, 3)
  assert.equal(lanes[0].saturated, false, 'Lane with px=1 (not clipped at 0) must not be flagged saturated')
  assert.equal(lanes[1].saturated, false, 'Lane with only a few zero pixels must not be flagged saturated')
  assert.equal(lanes[2].saturated, true, 'Lane with large flat-top zero core must be flagged saturated')
  assert.ok(lanes[2].satBandRatio >= 0.4, 'satBandRatio must reflect clipped fraction of band signal')

  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('loadingControlFileId') && appSrc.includes('laneCountLocked'), 'Panel-level loading control & lane lock must exist')
  assert.ok(appSrc.includes("pick('panellc'") && appSrc.includes("if (key === 'panellc')"), 'User-selectable loading control dropdown must be wired')
  assert.ok(appSrc.includes('qtogglehilo') && appSrc.includes('hiLoUrl'), 'HiLo red saturation overlay toggle must be wired')
  assert.ok(appSrc.includes('function copyTableMatrix(') && appSrc.includes('copycondtable') && appSrc.includes('copyarchtable'), 'Dual-format universal table copy must cover all tables including compose headers and archive')

  // Synthetic tilted 6-lane band sloping UP left-to-right by 3.0 deg (dy/dx = -tan(3 deg))
  const tw = 600,
    th = 160
  const tpx = new Uint8Array(tw * th).fill(245)
  const slope = -Math.tan((3.0 * Math.PI) / 180)
  for (let lane = 0; lane < 6; lane++) {
    const cx = 80 + lane * 88
    const cy = 85 + slope * (cx - 300)
    for (let y = Math.max(0, Math.round(cy - 10)); y <= Math.min(th - 1, Math.round(cy + 10)); y++) {
      for (let x = cx - 22; x <= cx + 22; x++) {
        const d = Math.exp(-(((y - cy) / 5) ** 2 + ((x - cx) / 18) ** 2))
        tpx[y * tw + x] = Math.max(15, Math.round(245 - 210 * d))
      }
    }
  }
  const levRes = estimateAutoLevelAngle({ w: tw, h: th, pixels: tpx }, { x: 40, y: 20, w: 520, h: 120 }, 0)
  assert.equal(levRes.source, 'band', 'Should estimate angle from ECL primary band')
  assert.ok(Math.abs(levRes.angleDeg - 3.0) < 0.35, 'Estimated corrective angle should be ~+3.0 deg, got ' + levRes.angleDeg)
  assert.ok(appSrc.includes('gelfig_auto_level_v1') && appSrc.includes('autolevelnow'), 'Auto-level toggle and one-click action must be wired')
})

test('v1.0.4 · Marker-inferred MW sorting, fixed PSD layers/fontSize, collapsible sidebar & smart export UX', () => {
  assert.equal(APP_VERSION, '1.0.4')

  // 1. Marker-inferred kDa fallback in sortRowsByGroupKDa when targetKDa is empty
  const mkRow = (id, group, label, markerYs) => ({
    id,
    group,
    label,
    targetKDa: '',
    box: { x: 100, y: 100, w: 400, h: 100 },
    leveling: { angleDeg: 0 },
    markers: markerYs.map(([kda, y], idx) => ({ id: 'm' + idx, kda, label: String(kda), x: 50, y })),
  })
  const rCat = mkRow('cat', 'Input', 'Catalase', [[65, 145]])
  const rGap = mkRow('gap', 'Input', 'GAPDH', [[35, 160]])
  const rNlr = mkRow('nlr', 'Input', 'NLRP3', [[135, 120], [100, 180]])
  const rStrep = mkRow('strep', 'IP', 'Strep-HRP', [[135, 125]])
  const rIpNlr = mkRow('ipnlr', 'IP', 'NLRP3', [[135, 130]])

  assert.equal(inferRowKDaFromMarkers(rCat), 65)
  assert.equal(inferRowKDaFromMarkers(rGap), 35)
  const nlrEst = inferRowKDaFromMarkers(rNlr)
  assert.ok(nlrEst > 110 && nlrEst < 122, 'Log-interpolated kDa between 135 and 100 should be ~116, got ' + nlrEst)
  assert.equal(effectiveRowKDa(rCat), 65)

  const sorted = sortRowsByGroupKDa([rStrep, rIpNlr, rCat, rGap, rNlr])
  assert.deepEqual(
    sorted.map((r) => r.id),
    ['strep', 'ipnlr', 'nlr', 'cat', 'gap'],
    'Input group must sort descending by marker-inferred kDa (NLRP3 -> Catalase -> GAPDH) while preserving IP order',
  )

  // 2. Verify PSD & SVG export fixes in output.js (separate flat blot/border layers, ungrouped SVG export, scaled TySh fontSize)
  const outSrc = fs.readFileSync(new URL('../src/output.js', import.meta.url), 'utf8')
  assert.ok(outSrc.includes('const srcUrl = o.data || o.src'), 'panelPsd must read o.data emitted by scene()')
  assert.ok(outSrc.includes("borderLayers.push({ name: '边框 · ' + baseTag"), 'panelPsd must emit each blot border as its own independent layer')
  assert.ok(outSrc.includes('const children = [bgLayer, ...blotLayers, ...borderLayers, ...vectorLayers, ...textLayers]'), 'panelPsd must emit flat top-level layers to avoid PS Auto-Select Group dragging everything together')
  assert.ok(outSrc.includes('const psFontSize = Number((o.size * scale).toFixed(2))'), 'panelPsd must scale TySh fontSize by dpi/72')
  assert.ok(outSrc.includes('layer.left = minX') && outSrc.includes('layer.top = minY'), 'panelPsd must crop text raster preview to tight bounding box')

  // 3. Verify v1.0.4 UI & export UX wiring in app.js
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('sec-collapsible') && appSrc.includes("a === 'togglesec'"), 'Collapsible right-sidebar sections must be wired')
  assert.ok(appSrc.includes('ft-ctx') && appSrc.includes('ft-ctx-txt'), 'Dynamic footer context strip with ellipsis wrapper must be rendered')
  assert.ok(appSrc.includes('ex-drag-preview') && appSrc.includes('已自动切回选区模式'), 'Manual Marker exclusion must show live drag preview and auto-exit to crop tool')
  assert.ok(appSrc.includes('测 BCA 预稀释倍数'), 'BCA dilution label must be clarified')
  assert.ok(appSrc.includes('q-grp-cluster') && appSrc.includes('q-grp-bar') && appSrc.includes('const rowDispName ='), 'Grouped quant protein tabs must preserve rowDispName for chart title')
  assert.ok(appSrc.includes('quant-strip-hint'), 'Quant strip hint must sit cleanly below strip SVG')
  assert.ok(appSrc.includes('function defaultExportBase(') && appSrc.includes('export-file-prefix'), 'Smart export filename prefix must be wired')
  assert.ok(appSrc.includes('return firstRoot.slice(0, 80)'), 'guessFolderName must not truncate 33+ char folder names at 32 chars')
  assert.ok(appSrc.includes('已按组内实测 Marker 分子量降序重排'), 'Resort toast must reflect actual Marker-inferred sorting')
  assert.ok(appSrc.includes("a === 'usesrcdir'") && appSrc.includes("id: 'gelfig-export', mode: 'readwrite', startIn"), 'Direct folder picker startIn & usesrcdir must be wired')
  assert.ok(appSrc.includes("a === 'previewlastexport'") && appSrc.includes("a === 'copylastexportname'"), 'Export toast quick actions must be wired')
  assert.ok(!appSrc.includes('Strep-HRP'), 'Changelog and guide must use generic protein examples rather than user experiment names')
})

test('rot180 lossless geometry, combined fine leveling, and 8-bit grayscale TIFF round-trip', () => {
  const w = 12,
    h = 8
  const pixels = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) pixels[i] = (i * 7 + 13) & 255
  const img = { w, h, pixels }

  // 1. Exact 180° lossless rotation
  const lev180 = computeLeveling(w, h, null, null, 0, true)
  assert.equal(lev180.enabled, true)
  assert.equal(lev180.rot180, true)
  assert.equal(lev180.interpolation, 'none')
  assert.equal(isLeveled(lev180), true)
  assert.equal(lev180.canvasW, w)
  assert.equal(lev180.canvasH, h)

  const res = resampleLeveled(img, lev180)
  assert.equal(res.pixels[0], pixels[w * h - 1])
  assert.equal(res.pixels[w * h - 1], pixels[0])
  assert.deepEqual(res.pixels, rotateImage180(img).pixels)

  const cropBox = { x: 2, y: 1, w: 4, h: 3 }
  const cropped = cropLeveledPixels(img, cropBox, lev180)
  for (let y = 0; y < cropBox.h; y++) {
    for (let x = 0; x < cropBox.w; x++) {
      assert.equal(cropped[y * cropBox.w + x], res.pixels[(cropBox.y + y) * w + (cropBox.x + x)])
    }
  }

  // 2. Round-trip point projection for exact 180° and 180° + fine angle
  const pt = { x: 3.25, y: 5.5 }
  const fp180 = forwardPoint(pt, lev180)
  assert.deepEqual(fp180, { x: w - pt.x, y: h - pt.y })
  assert.deepEqual(inversePoint(fp180, lev180), pt)

  const levCombo = computeLeveling(w, h, null, null, 2.5, true)
  assert.equal(levCombo.rot180, true)
  assert.equal(levCombo.angleDeg, 2.5)
  const fpCombo = forwardPoint(pt, levCombo)
  const invCombo = inversePoint(fpCombo, levCombo)
  assert.ok(Math.abs(invCombo.x - pt.x) < 1e-6 && Math.abs(invCombo.y - pt.y) < 1e-6)

  // 3. Lossless 8-bit grayscale TIFF encode -> decode round-trip
  const tifBytes = encodeTiffGray8(res.pixels, w, h, 300)
  const decoded = decode(tifBytes.buffer)
  assert.equal(decoded.w, w)
  assert.equal(decoded.h, h)
  assert.deepEqual(decoded.pixels, res.pixels)
})

test('fused/blooming adjacent strong bands (e.g. lanes 6+7) count all 7 lanes and never clip lane 7', () => {
  const w = 900,
    h = 260
  const ecl = new Uint8Array(w * h).fill(248)
  const centers = [180, 260, 340, 420, 500, 580, 660]
  for (let y = 115; y <= 145; y++) {
    for (let x = 0; x < w; x++) {
      let dark = 0
      for (let i = 0; i < centers.length; i++) {
        const dx = Math.abs(x - centers[i])
        if (dx <= 28) dark = Math.max(dark, i >= 5 ? 210 : 175)
        else if (dx <= 36) dark = Math.max(dark, (i >= 5 ? 160 : 90) * (1 - (dx - 28) / 8))
      }
      // Strong blooming bridge between Lane 6 (580) and Lane 7 (660) — stays > 50% dark
      if (x >= 580 && x <= 660) {
        dark = Math.max(dark, 155)
      }
      ecl[y * w + x] = Math.max(0, Math.round(248 - dark))
    }
  }
  const box = { x: 100, y: 80, w: 660, h: 100 }
  const fit = analyzeEclSampleLanes({ w, h, pixels: ecl }, box, null, { isLoadingControl: true })
  assert.equal(fit.lanes, 7, 'Must count all 7 lanes even when lanes 6 & 7 bloom together')
  assert.equal(fit.spanLanes, 7)
  assert.ok(Math.abs(fit.lastCx - 660) <= 12, `lastCx should anchor on Lane 7 (~660), got ${fit.lastCx}`)
  assert.ok(fit.lastX2 >= 685, `lastX2 must reach right edge of Lane 7 (>=685), got ${fit.lastX2}`)

  // Also test 4-lane blot with symmetric middle pair (lanes 2+3) blooming together
  const ecl4 = new Uint8Array(w * h).fill(248)
  const c4 = [220, 320, 420, 520]
  for (let y = 115; y <= 145; y++) {
    for (let x = 0; x < w; x++) {
      let dark = 0
      for (let i = 0; i < c4.length; i++) {
        const dx = Math.abs(x - c4[i])
        const hw = i === 1 || i === 2 ? 32 : 24
        if (dx <= hw) dark = Math.max(dark, i === 1 || i === 2 ? 215 : 175)
        else if (dx <= hw + 10) dark = Math.max(dark, 110 * (1 - (dx - hw) / 10))
      }
      if (x >= 320 && x <= 420) dark = Math.max(dark, 95)
      ecl4[y * w + x] = Math.max(0, Math.round(248 - dark))
    }
  }
  const fit4 = analyzeEclSampleLanes({ w, h, pixels: ecl4 }, { x: 150, y: 80, w: 440, h: 100 }, null, {
    isLoadingControl: true,
  })
  assert.equal(fit4.lanes, 4, 'Must count all 4 lanes when middle lanes 2+3 bloom together')
})

test('analyzeEclSampleLanes respects leveling rotation (3.5 deg) and recovers faint outer band', () => {
  const w = 1000,
    h = 700
  const tiltDeg = 3.5
  const lev = computeLeveling(w, h, null, null, tiltDeg)
  // Paint 6 horizontal bands in leveled space, then inverse-map them into the unrotated 0° image
  const orig = new Uint8Array(w * h).fill(248)
  const centers = [260, 350, 440, 530, 620, 710]
  const bandY = 360
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const lp = forwardPoint({ x, y }, lev)
      if (Math.abs(lp.y - bandY) <= 12) {
        for (let i = 0; i < centers.length; i++) {
          if (Math.abs(lp.x - centers[i]) <= 24) {
            // Make lane 6 intentionally weak (~12% of strong bands) to test weak+strong outer recovery
            const dark = i === 5 ? 24 : 190
            orig[y * w + x] = 248 - dark
            break
          }
        }
      }
    }
  }
  const leveledBox = { x: 205, y: 315, w: 560, h: 90 }
  const fit = analyzeEclSampleLanes({ w, h, pixels: orig }, leveledBox, lev, { isLoadingControl: true })
  assert.equal(fit.lanes, 6, 'Must count all 6 lanes accurately under 3.5° leveling with weak outer band')
})

test('marker presets catalog, ladder parser & user default persistence', () => {
  assert.ok(COMMERCIAL_MARKER_CATALOG['GenStar M221'].includes(45))
  assert.ok(COMMERCIAL_MARKER_CATALOG['Vazyme MP102'].includes(40))
  assert.ok(Object.keys(COMMERCIAL_MARKER_CATALOG).length >= 8)
  assert.ok(Object.prototype.hasOwnProperty.call(MARKER_PRESETS, 'Vazyme MP102'))
  assert.deepEqual(
    parseMarkerLadderList('10, 25， 50 / 100; 150 250 100 -5 0 9999 abc'),
    [250, 150, 100, 50, 25, 10],
  )
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  assert.ok(appSrc.includes('openMarkerPresetDialog'), 'Marker preset management modal must exist')
  assert.ok(appSrc.includes('prefs.markerPreset'), 'User default Marker preset must persist in prefs')
  assert.ok(appSrc.includes('prefs.markerPresets'), 'Custom and commercial Marker presets must persist in prefs')
  assert.ok(appSrc.includes('prefs.nudgeStep'), 'Nudge step preference must persist in prefs')
  assert.ok(appSrc.includes('prefs.cropWheelZoom'), 'Crop wheel zoom preference must persist in prefs')
})

test('smart filename parsing strips pre-exposure remark tags (cut/new), normalizes K63/K48, and tracks repeatIndex', () => {
  const g1 = parse('20251005 Cell lys GSDMD 10s 2.Tif')
  assert.equal(g1.label, 'GSDMD')
  assert.equal(g1.group, 'WCL')
  assert.equal(g1.exposure, '10 s')
  assert.equal(g1.repeatIndex, 2)
  assert.equal(g1.noteTag, '')

  const g2 = parse('20251005 Cell lys GSDMD cut 10s 2.Tif')
  const g2m = parse('20251005 Cell lys GSDMD cut 10s 2 MERGE.Tif')
  assert.equal(g2.label, 'GSDMD')
  assert.equal(g2.noteTag, 'cut')
  assert.equal(g2.repeatIndex, 2)
  assert.notEqual(g2.family, g1.family, 'cut membrane stays in its own physical family (Option A)')
  assert.equal(g2.key, g2m.key, 'cut repeat exposure still pairs 1-to-1 with its own MERGE')

  const n1 = parse('20251205 Cell sup NLRP3 cut 10s.Tif')
  assert.equal(n1.label, 'NLRP3')
  assert.equal(n1.group, 'SN')
  assert.equal(n1.noteTag, 'cut')

  const k1 = parse('20251122 Cell N3IP K63 new cut 3s.Tif')
  assert.equal(k1.label, 'K63')
  assert.equal(normalizeProteinName(k1.label).normalized, 'K63-Ub')
  assert.equal(k1.group, 'IP: NLRP3')
  assert.equal(k1.noteTag, 'new cut')

  const custom = parse('20251122 Cell WCL ASC wash 15s.Tif', '', ['wash'])
  assert.equal(custom.label, 'ASC')
  assert.equal(custom.noteTag, 'wash')

  // Post-exposure ECL substrate / brand suffix (e.g. vigorous, arbitrary TanonECL) groups into one protein card
  const v1 = parse('20251103 Cell N3IP (strip Strep-HRP) NLRP3 3s vigorous.Tif')
  const v2 = parse('20251103 Cell N3IP (strip Strep-HRP) NLRP3 30s vigorous.Tif')
  const v1m = parse('20251103 Cell N3IP (strip Strep-HRP) NLRP3 3s vigorous MERGE.Tif')
  const vPlain = parse('20251103 Cell N3IP (strip Strep-HRP) NLRP3 3s.Tif')
  assert.equal(v1.label, 'NLRP3')
  assert.equal(v1.group, 'IP: NLRP3')
  assert.equal(v1.exposure, '3 s')
  assert.equal(v1.noteTag, 'vigorous')
  assert.equal(v2.label, 'NLRP3')
  assert.equal(v2.exposure, '30 s')
  assert.equal(v1.family, v2.family, '3s vigorous and 30s vigorous must merge into one NLRP3 card')
  assert.notEqual(v1.family, vPlain.family, 'vigorous run stays separate from standard ECL run')
  assert.equal(v1m.merge, true)
  assert.equal(match(v1, [v1, v2, v1m]).auto, v1m)

  const u1 = parse('20251103 Cell WCL GSDMD 5s TanonECL.Tif')
  const u2 = parse('20251103 Cell WCL GSDMD 20s TanonECL.Tif')
  assert.equal(u1.label, 'GSDMD')
  assert.equal(u1.exposure, '5 s')
  assert.equal(u1.noteTag, 'TanonECL')
  assert.equal(u1.family, u2.family, 'arbitrary unknown post-exposure ECL brand must still group into one protein card')
})

test('90-degree vertical condition headers align flush with row title baseline and center horizontally over lane values', () => {
  const dummyCache = new Map([['r1', 'data:image/png;base64,iVBORw0KGgo=']])
  const sc = scene(
    {
      name: 'Panel A',
      count: 3,
      font: 'Arial',
      size: 7,
      width: 48,
      gap: 0.6,
      groupgap: 1.5,
      border: true,
      frame: 0.35,
      kda: false,
      side: '右侧',
      rows: [{ id: 'r1', label: 'ProteinA', group: '', box: { x: 0, y: 0, w: 300, h: 60 } }],
      conditions: [
        { title: 'Condition', titleColor: '#D55E00', cells: ['SampleA', 'SampleB', 'SampleC'], angle: 90, kind: 'text', merge: false, line: 'none' },
        { title: 'Value (%)', cells: ['14', '69', '70'], angle: 0, kind: 'text', merge: false, line: 'none' },
      ],
    },
    dummyCache,
  )
  const titleOp = sc.ops.find((o) => o.type === 'text' && o.str === 'Condition')
  const vertOp = sc.ops.find((o) => o.type === 'text' && o.str === 'SampleA')
  const numOp = sc.ops.find((o) => o.type === 'text' && o.str === '14')
  assert.ok(titleOp && vertOp && numOp)
  assert.equal(titleOp.color, '#D55E00', 'row title must propagate titleColor into scene op')
  assert.ok(
    Math.abs(vertOp.y - (titleOp.y + titleOp.size * 0.28)) < 1e-6,
    '90° header bottom must sit flush with alphabetic baseline (not descender) in Canvas',
  )
  assert.ok(Math.abs(vertOp.x - numOp.x) < 1e-6, '90° header x must match lane center of numeric row below')
  const svgStr = svg(sc)
  const expectedTx = vertOp.x + vertOp.size * 0.36
  const expectedTy = vertOp.y + vertOp.size * 0.06
  assert.ok(
    svgStr.includes(`x="${expectedTx}" y="${expectedTy}"`) &&
      svgStr.includes(`rotate(-90 ${expectedTx} ${expectedTy})`),
    'SVG -90° text must center horizontally over lane and align flush with row title alphabetic baseline',
  )
  assert.ok(svgStr.includes('fill="#D55E00">Condition</text>'), 'SVG row title must render titleColor')
})

test('explicit row targetKDa takes priority over stale auto-generated sub-band kda values', () => {
  const row = {
    label: 'Target',
    targetKDa: '53, 31',
    bands: [
      { id: 'b1', name: 'Target-FL', kda: 56, t: 0.23 },
      { id: 'b2', name: 'Target-N', kda: 29, t: 0.85 },
    ],
  }
  assert.equal(formatTargetKDaList(row), '53, 31')
  assert.equal(primaryTargetKDa(row), 53)
  assert.equal(formatTargetKDaList({ label: 'Fallback', targetKDa: null, bands: row.bands }), '56, 29')
  assert.equal(primaryTargetKDa({ label: 'Fallback', targetKDa: null, bands: row.bands }), 56)
})

test('resolveDualBandSuggestion leaves unknown proteins blank, uses curated presets, and respects user memory', () => {
  const unknown = resolveDualBandSuggestion('BRCC3', 2, {})
  assert.deepEqual(unknown, { names: ['', ''], source: 'none', skipPrompt: false })

  const casp = resolveDualBandSuggestion('Caspase-1', 2, {})
  assert.deepEqual(casp, { names: ['Pro-Caspase-1', 'Caspase-1 p20'], source: 'builtin', skipPrompt: false })

  const custom = resolveDualBandSuggestion('Caspase-1', 2, { 'caspase-1': ['Casp-1 p45', 'Casp-1 p20'] })
  assert.deepEqual(custom, { names: ['Casp-1 p45', 'Casp-1 p20'], source: 'user', skipPrompt: false })

  const skipped = resolveDualBandSuggestion('BRCC3', 2, { brcc3: { skip: true } })
  assert.deepEqual(skipped, { names: [], source: 'user', skipPrompt: true })
})

test('condition headers · row-uniform font scaling and multi-line \\\\ breaks', () => {
  const s = {
    count: 15,
    width: 60,
    font: 7,
    rows: [],
    conditions: [
    {
      title: '',
      kind: 'text',
      merge: true,
      line: 'rule',
      angle: 0,
      cells: [
        'CellLine WT', 'CellLine WT', 'CellLine WT',
        'CellLine KO', 'CellLine KO', 'CellLine KO', 'CellLine KO', 'CellLine KO', 'CellLine KO',
        'CellLine KO', 'CellLine KO', 'CellLine KO', 'CellLine KO', 'CellLine KO', 'CellLine KO',
      ],
      colors: Array(15).fill('#000000'),
    },
  ],
  }
  const sc1 = scene(s)
  const row0Ops = sc1.ops.filter((op) => op.type === 'text' && op.condRow === 0 && op.condCol >= 0)
  assert.equal(row0Ops.length, 2)
  assert.ok(row0Ops[0].size < s.font, 'narrow 3-lane span should scale down')
  assert.equal(row0Ops[0].size, row0Ops[1].size, 'sibling wide span on same row must match scaled font size')

  // Now wrap the narrow cell into 2 lines with \\
  s.conditions[0].cells[0] = 'CellLine\\\\WT'
  s.conditions[0].cells[1] = 'CellLine\\\\WT'
  s.conditions[0].cells[2] = 'CellLine\\\\WT'
  const sc2 = scene(s)
  const wrappedOps = sc2.ops.filter((op) => op.type === 'text' && op.condRow === 0 && op.condCol >= 0)
  assert.equal(wrappedOps.length, 3, '2 lines for left span + 1 line for right span')
  assert.equal(wrappedOps[0].str, 'CellLine')
  assert.equal(wrappedOps[1].str, 'WT')
  assert.equal(wrappedOps[2].str, 'CellLine KO')
  assert.equal(wrappedOps[0].size, s.font, 'wrapped narrow cell fits at full row font size')
  assert.equal(wrappedOps[2].size, s.font, 'sibling wide cell also stays at full row font size')
  assert.ok(wrappedOps[0].y < wrappedOps[1].y, 'first line sits above second line')
  assert.equal(wrappedOps[1].y, wrappedOps[2].y, 'bottom line aligns flush with single-line sibling')
})

test('labReportPdf · wrapTextLines wraps long CJK/mixed paragraphs cleanly without squashing', () => {
  const measure = (s) => {
    let w = 0
    for (const ch of String(s || '')) w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 9.5 : 5.5
    return w
  }
  const longNote =
    '细胞经过慢病毒感染一轮后立即换液，加 blasticidin 药筛，随后六孔板重包慢病毒，取 48h 和 72h 上清 1.5ml，spinfection 2 次 (1250g 30°C 60min)，过夜再换病毒液。24孔板，3E+05/孔'
  const lines = wrapTextLines(longNote, 540, measure, 450)
  assert.ok(lines.length >= 2, 'long paragraph must wrap into multiple lines')
  assert.ok(measure(lines[0]) <= 450, 'first line fits within firstLineMaxW')
  for (let idx = 1; idx < lines.length; idx++) {
    assert.ok(measure(lines[idx]) <= 540, 'continuation lines fit within maxW')
  }
  assert.equal(lines.join('').replace(/\s+/g, ''), longNote.replace(/\s+/g, ''), 'no characters lost')
})

test('buildArchiveReportHtml · embeds vector SVG, native text, fallback thumb, and zero software watermark', () => {
  const html = buildArchiveReportHtml(
    [
      {
        project: 'Project Alpha',
        section: 'Fig 1',
        title: 'Demo Panel A',
        status: '已定稿',
        date: '2026-01-01',
        proteins: ['Protein X', 'Actin'],
        cellLine: 'HEK293T',
        laneCount: 6,
        conclusion: 'KO reduced cleavage significantly',
        figureSvg: '<?xml version="1.0"?><svg viewBox="0 0 100 50"><text>Protein X</text></svg>',
      },
      {
        project: 'Project Alpha',
        section: 'Fig 2',
        title: 'Legacy Panel B',
        status: '候选',
        thumbDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      },
    ],
    'Project Alpha WB 进展简报',
  )
  assert.ok(html.includes('<svg viewBox="0 0 100 50"><text>Protein X</text></svg>'), 'inline vector SVG preserved')
  assert.ok(html.includes('KO reduced cleavage significantly'), 'native vector text conclusion included')
  assert.ok(html.includes('data:image/png;base64,iVBORw0KGgo='), 'legacy entry falls back to thumbDataUrl')
  assert.ok(html.includes('window.print()'), 'print/save-as-PDF trigger present')
  assert.ok(!/Created by Cambridge|Powered by Gemini/i.test(html), 'zero software watermark in report HTML')
})

if (process.env.GF_TEST_DATA)
  test('local TIFF sequence · 80 reads', async () => {
    const path = process.env.GF_TEST_DATA
    const names = fs.readdirSync(path).filter((n) => /\.tif$/i.test(n))
    assert.equal(names.length, 2)
    let bytes = 0
    for (let i = 0; i < 80; i++) {
      const name = names[i % 2],
        buf = fs.readFileSync(path + '/' + name)
      const img = decode(buf.buffer)
      bytes += buf.length
      assert.equal(img.w, 1832)
      assert.equal(img.h, 1472)
      assert.equal(Buffer.compare(buf.subarray(8, 8 + img.w * img.h), img.pixels), 0)
      if (!parse(name).merge) assert.equal(suggest(img).count, 6)
    }
    console.log({ bytes, maxRSS: process.resourceUsage().maxRSS })
  })
