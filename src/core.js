// Read the baseline, single-page grayscale format exported by GelCap.
// Unsupported encodings must never silently fall back to an 8-bit conversion.
export function decode(buf) {
  const d = new DataView(buf),
    le = d.getUint16(0) === 0x4949
  const u16 = (o) => d.getUint16(o, le),
    u32 = (o) => d.getUint32(o, le)
  if ((!le && u16(0) !== 0x4d4d) || u16(2) !== 42) throw Error('不是标准 TIFF')
  const start = u32(4),
    n = u16(start),
    t = {}
  if (n > 2048 || u32(start + 2 + 12 * n) !== 0) throw Error('不支持多页或异常目录')
  for (let i = 0; i < n; i++) {
    const p = start + 2 + 12 * i,
      k = u16(p),
      type = u16(p + 2),
      count = u32(p + 4)
    if (![256, 257, 258, 259, 262, 266, 273, 274, 277, 278, 279, 284, 317, 322, 339].includes(k)) continue
    if (
      ![3, 4].includes(type) ||
      count > 65536 ||
      !count ||
      t[k] ||
      (![273, 279].includes(k) && count !== 1)
    )
      throw Error('标签不受支持 ' + k)
    const len = type === 3 ? 2 : 4,
      offset = len * count <= 4 ? p + 8 : u32(p + 8)
    t[k] = Array.from({ length: count }, (_, j) => (len === 2 ? u16 : u32)(offset + j * len))
  }
  const v = (k, def = 1) => t[k]?.[0] ?? def,
    w = v(256, 0),
    h = v(257, 0)
  if (w < 2 || h < 2 || w > 8192 || h > 8192 || w * h > 24000000) throw Error('图像尺寸超限')
  if (v(258) !== 8 || v(277) !== 1 || v(339) !== 1 || ![0, 1].includes(v(262, -1)))
    throw Error('仅支持 8-bit 灰度原图')
  if (v(274) !== 1 || v(259) !== 1 || v(266) !== 1 || v(317) !== 1 || t[322])
    throw Error('需要未压缩、标准朝向的条带存储 TIFF')
  const rows = v(278, h),
    strips = Math.ceil(h / rows)
  if (t[273]?.length !== strips || t[279]?.length !== strips) throw Error('TIFF 数据块不完整')
  const pixels = new Uint8Array(w * h)
  for (let i = 0; i < strips; i++) {
    const size = Math.min(rows, h - i * rows) * w
    if (size !== t[279][i]) throw Error('像素长度不匹配')
    pixels.set(new Uint8Array(buf, t[273][i], size), i * rows * w)
  }
  if (!v(262)) for (let i = 0; i < pixels.length; i++) pixels[i] = 255 - pixels[i]
  return { w, h, pixels }
}

// Common Western Blot experiment fraction / group presets.
export const DEFAULT_GROUPS = [
  'WCL',
  'SN',
  'Lys.',
  'Sup.',
  'Input',
  'IP: NLRP3',
  'IP',
  'IB',
  'Pellet',
  'Cytosol',
  'Nucleus',
  'Medium',
]

// Default group / IP abbreviation normalization rules (case-insensitive key -> standard group label).
export const DEFAULT_GROUP_MAP = {
  n3ip: 'IP: NLRP3',
  'ip:n3': 'IP: NLRP3',
  nlrp3ip: 'IP: NLRP3',
  c1ip: 'IP: Caspase-1',
  'ip:c1': 'IP: Caspase-1',
  casp1ip: 'IP: Caspase-1',
  ascip: 'IP: ASC',
  'ip:asc': 'IP: ASC',
  flagip: 'IP: Flag',
  'ip:flag': 'IP: Flag',
  mycip: 'IP: Myc',
  'ip:myc': 'IP: Myc',
  haip: 'IP: HA',
  'ip:ha': 'IP: HA',
  gfp: 'IP: GFP',
  gfpip: 'IP: GFP',
  'ip:gfp': 'IP: GFP',
  lys: 'Lys.',
  sup: 'Sup.',
}

export function normalizeGroupName(group, customGroupMap = {}) {
  const raw = String(group ?? '').trim()
  if (!raw) return { normalized: raw, changed: false }
  const key = raw.toLowerCase().replace(/\s+/g, '')
  const merged = { ...DEFAULT_GROUP_MAP }
  for (const [k, v] of Object.entries(customGroupMap || {})) {
    const ck = String(k).trim().toLowerCase().replace(/\s+/g, '')
    if (ck && typeof v === 'string' && v.trim()) merged[ck] = v.trim()
  }
  const hit = merged[key]
  if (hit && hit !== raw) return { normalized: hit, changed: true }
  return { normalized: raw, changed: false }
}

export const APP_VERSION = '1.0.4'

// Built-in non-protein remark / membrane-state / ECL substrate suffixes (stripped before/after exposure into noteTag).
export const DEFAULT_IGNORE_TAGS = [
  'cut',
  'recut',
  'trim',
  'crop',
  'new',
  'old',
  're',
  'repeat',
  'redo',
  'again',
  'test',
  'check',
  'short',
  'long',
  'high',
  'low',
  'dark',
  'light',
  'bright',
  'over',
  'best',
  'final',
  'ok',
  'good',
  'bad',
  'vigorous',
  'femto',
  'pico',
  'super',
  'ultra',
  'west',
  'plus',
  'max',
  '强发光',
  '超敏',
  '高敏',
  '裁膜',
  '剪膜',
  '重曝',
  '新',
  '旧',
]

export function parse(name, path = '', customIgnoreTags = []) {
  const clean = name
    .normalize('NFKC')
    .replace(/\.tiff?$/i, '')
    .trim()
  const ignoreSet = new Set(
    [...DEFAULT_IGNORE_TAGS, ...(Array.isArray(customIgnoreTags) ? customIgnoreTags : [])]
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean),
  )
  const isIgnoreTok = (tok) => {
    const t = String(tok || '').trim().toLowerCase()
    return Boolean(t && (ignoreSet.has(t) || /^(?:v\d+|\d+(?:st|nd|rd|th))$/i.test(t)))
  }
  const mergeRe = /(?:^|[\s_-])merge(?=(?:[\s_-]+[^\s_-]+){0,3}\s*(?:\(\d+\)|\d+)?$)/i
  const merge = mergeRe.test(clean)
  const base = clean
    .replace(mergeRe, '')
    .replace(/\s*\(\d+\)$/, '')
    .trim()
  // Recognize common molecular biology tags, loading controls & signaling proteins (prefer rightmost match)
  const bioMatchRe =
    /(?:^|[\s,;_])((?:p-|phospho-|cl-|cleaved[\s-]|pro-|K48-|K63-)?(?:Strep-HRP|Strep|V5|Flag|HA|Myc|c-Myc|His|6xHis|GST|e?GFP|RFP|mCherry|MBP|SUMO|Ubiquitin|Ub|GAPDH|β-Actin|beta-Actin|Actin|α-Tubulin|alpha-Tubulin|Tubulin|Vinculin|Lamin[\s-]?B1|Histone[\s-]?H3|HSP90|NLRP3|NLRC4|AIM2|ASC|Caspase-?1|Casp-?1|Casp1|Caspase-?3|Casp-?3|Casp3|Caspase-?8|GSDMD|GSDME|IL-?1β|IL-?1b|IL1B|p65|IκBα|IkBa|ERK1\/2|ERK|AKT|STAT3|STAT1|JNK|p38|LC3B|LC3|p62|SQSTM1|PARP|p53|STING|TBK1|IRF3|NEK7|mTOR|AMPK|Catalase|SOD2|Tom20|Calnexin|PDI|Bax|Bcl-?2))(?=$|[\s,;_])/gi
  // Strip trailing re-exposure / remark / ECL substrate tags (e.g. "new", "repeat", "cut", "vigorous", "v2") after exposure
  const postNoteTags = []
  let baseCore = base
  while (true) {
    const nm = baseCore.match(/[\s_-]+([^\s_-]+)$/)
    if (!nm || !isIgnoreTok(nm[1])) break
    const rest = baseCore.slice(0, nm.index).trim()
    if (!rest) break
    postNoteTags.unshift(nm[1])
    baseCore = rest
  }
  // Support trailing repeat exposure digit after exposure, e.g. "Casp1 60s 2" or "Casp1 60s"
  let exp = baseCore.match(/(?:^|[\s_-])(\d+(?:\.\d+)?)\s*(ms|s|sec)(?:\s+(\d+))?$/i)
  let expIndex = exp ? exp.index : -1
  let repeatIndex = exp && exp[3] ? Number(exp[3]) : null
  // Structural fallback: if an arbitrary reagent/brand/remark suffix (1-3 non-protein tokens, e.g. "TanonECL") follows exposure
  if (!exp) {
    const allExpRe = /(?:^|[\s_-])(\d+(?:\.\d+)?)\s*(ms|s|sec)(?=$|[\s_-])/gi
    let lastExp = null
    let em
    while ((em = allExpRe.exec(baseCore))) lastExp = em
    if (lastExp) {
      const tail = baseCore.slice(lastExp.index + lastExp[0].length).trim()
      const tailTokens = tail ? tail.split(/[\s_-]+/).filter(Boolean) : []
      bioMatchRe.lastIndex = 0
      const tailHasBio = bioMatchRe.test(tail)
      bioMatchRe.lastIndex = 0
      const tailHasGroup = /\b(?:input|wcl|lysate|lys\.?|ip|sn|sup\.?)\b/i.test(tail)
      if (tailTokens.length >= 1 && tailTokens.length <= 3 && !tailHasBio && !tailHasGroup) {
        exp = lastExp
        expIndex = lastExp.index
        const extraNotes = []
        for (const tok of tailTokens) {
          if (/^\d+$/.test(tok) && repeatIndex === null) repeatIndex = Number(tok)
          else extraNotes.push(tok)
        }
        if (extraNotes.length) postNoteTags.unshift(...extraNotes)
      }
    }
  }
  const prefix = exp ? baseCore.slice(0, expIndex) : baseCore
  const hasTrailingCopyNum = Boolean(repeatIndex)
  // Remove balanced strip annotations including vendor names in nested parentheses.
  const title = prefix
    .replace(/\(strip\s+(?:[^()]|\([^()]*\))*\)/gi, ' ')
    .replace(/[\s_]+/g, ' ')
    .trim()
  let ip = title.match(/(?:^|\s)(\S+?)IP(?=\s|$)/i)
  const rawGroup = /\binput\b/i.test(title)
    ? 'Input'
    : /\b(?:wcl|lysate|lys\.?)\b/i.test(title)
      ? 'WCL'
      : ip
        ? 'IP: ' + ip[1]
        : /\bIP\b/i.test(title)
          ? 'IP'
          : /\b(?:sn|sup\.?)\b/i.test(title)
            ? 'SN'
            : ''
  const group = normalizeGroupName(rawGroup).normalized
  let labelSrc = title
    .replace(/\binput\b/gi, '')
    .replace(/\s*[\[(][^\])]*[\])]\s*$/, '')
    .trim()
  // Strip trailing membrane-state / re-exposure remark words BEFORE exposure (e.g. "GSDMD cut 10s", "K63 new cut 3s")
  const preNoteTags = []
  while (true) {
    const pm = labelSrc.match(/(?:^|[\s_-]+)([^\s_-]+)$/)
    if (!pm || !isIgnoreTok(pm[1])) break
    const rest = labelSrc.slice(0, pm.index).trim()
    if (!rest) break
    preNoteTags.unshift(pm[1])
    labelSrc = rest
  }
  // Strip trailing generic tag/antibody descriptors when preceded by a real protein/tag token (e.g. "V5 tag" -> "V5")
  const strippedTrail = labelSrc
    .replace(/(?:\s+|-)(?:tags?|ab|antibody|blot|wb|ecl)$/i, '')
    .trim()
  if (strippedTrail) labelSrc = strippedTrail
  let bioHit = ''
  let bm
  bioMatchRe.lastIndex = 0
  while ((bm = bioMatchRe.exec(labelSrc))) {
    bioHit = bm[1].trim()
  }
  const fallbackTok = labelSrc.split(' ').pop() || ''
  // Prefer rightmost bioHit only if it is at/near the end of labelSrc (avoid overriding a custom trailing protein name)
  let label = fallbackTok
  if (bioHit) {
    const bioCanon = bioHit.replace(/^v5$/i, 'V5').replace(/^flag$/i, 'Flag').replace(/^ha$/i, 'HA').replace(/^myc$/i, 'Myc').replace(/^his$/i, 'His').replace(/^gst$/i, 'GST').replace(/^gfp$/i, 'GFP').replace(/^egfp$/i, 'eGFP').replace(/^gapdh$/i, 'GAPDH')
    if (
      labelSrc.toLowerCase().endsWith(bioHit.toLowerCase()) ||
      /^(?:tag|tags|ab|antibody|blot|wb|lys\.?|lysate)$/i.test(fallbackTok)
    ) {
      label = bioCanon
    }
  }
  const combinedNotes = []
  const seenNotes = new Set()
  for (const t of [...preNoteTags, ...postNoteTags]) {
    const k = t.toLowerCase()
    if (!seenNotes.has(k)) {
      seenNotes.add(k)
      combinedNotes.push(t)
    }
  }
  const noteTag = combinedNotes.join(' ')
  const postFamilySuffix = postNoteTags.length ? '|' + postNoteTags.join(' ') : ''
  const key = (path + '|' + base).replace(/\s+/g, ' ').toLowerCase()
  return {
    merge,
    key,
    family: (path + '|' + prefix + postFamilySuffix).toLowerCase(),
    label,
    group,
    noteTag,
    repeatIndex,
    copy: /\(\d+\)$/.test(clean) || hasTrailingCopyNum,
    exposure: exp ? exp[1] + ' ' + exp[2] : '未标曝光',
  }
}

export function match(a, all) {
  const options = all.filter((b) => b.merge && b.w === a.w && b.h === a.h && b.key === a.key)
  const unique = options.length === 1 && all.filter((b) => !b.merge && b.key === a.key).length === 1
  return { options, auto: unique ? options[0] : null }
}

export function clip(box, w, h) {
  let bw = Math.max(2, Math.min(w, Math.round(box.w))),
    bh = Math.max(2, Math.min(h, Math.round(box.h)))
  return {
    x: Math.max(0, Math.min(w - bw, Math.round(box.x))),
    y: Math.max(0, Math.min(h - bh, Math.round(box.y))),
    w: bw,
    h: bh,
  }
}

// Legacy ECL-only heuristic kept only for backward test compatibility.
export function suggest({ pixels: p, w, h }) {
  let step = Math.max(1, Math.floor(w / 750)),
    peak = 0,
    mid = Math.floor(h / 2)
  for (let y = 0; y < h; y += step) {
    let sum = 0
    for (let x = 0; x < w; x += step) sum += Math.max(0, 205 - p[y * w + x])
    if (sum > peak) {
      peak = sum
      mid = y
    }
  }
  let left = w,
    right = 0,
    peaks = [],
    on = false,
    last = 0
  for (let x = 0; x < w; x++) {
    let dark = 0
    for (let y = Math.max(0, mid - 3); y < Math.min(h, mid + 4); y++) if (p[y * w + x] < 165) dark++
    if (dark >= 3) {
      left = Math.min(left, x)
      right = x
      if (!on || x - last > Math.max(4, w / 100)) peaks.push(x)
      on = true
      last = x
    }
  }
  let count = peaks.length
  if (right - left < w * 0.08 || right - left > w * 0.96) return { box: null, count: 0 }
  let pad = (right - left) / Math.max(6, count * 4)
  return {
    box: clip({ x: left - pad, y: mid - h * 0.041, w: right - left + 2 * pad, h: h * 0.082 }, w, h),
    count: count > 1 && count <= 30 ? count : 0,
  }
}

export function cropPixels(img, b) {
  const out = new Uint8Array(b.w * b.h)
  for (let y = 0; y < b.h; y++) {
    let start = (b.y + y) * img.w + b.x
    out.set(img.pixels.subarray(start, start + b.w), y * b.w)
  }
  return out
}

export function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replace(/[\x00-\x08\x0b-\x1f]/g, '')
}

export async function digest(data) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

// Built-in commercial prestained protein Marker catalog (kDa, descending).
export const COMMERCIAL_MARKER_CATALOG = {
  'GenStar M221': [180, 135, 100, 75, 65, 45, 35, 25, 15, 10],
  'Vazyme MP102': [180, 130, 100, 70, 55, 40, 35, 25, 15, 10],
  'Thermo PageRuler 26616': [180, 130, 100, 70, 55, 40, 35, 25, 15, 10],
  'Thermo PageRuler Plus 26619': [250, 130, 100, 70, 55, 35, 25, 15, 10],
  'Bio-Rad Precision Plus 1610374': [250, 150, 100, 75, 50, 37, 25, 20, 15, 10],
  'Epizyme WJ103 (雅酶)': [250, 150, 100, 70, 50, 40, 35, 25, 20, 15, 10],
  'Beyotime P0077 (碧云天)': [180, 130, 100, 70, 55, 40, 35, 25, 15, 10],
  'Solarbio PR1910 (索莱宝)': [180, 130, 95, 72, 55, 43, 34, 26, 17, 10],
  'CST 7720': [200, 140, 100, 80, 60, 50, 40, 30, 20, 10],
}

// Default starter Marker ladder presets (kDa, descending).
export const MARKER_PRESETS = {
  'GenStar M221': [...COMMERCIAL_MARKER_CATALOG['GenStar M221']],
  'Vazyme MP102': [...COMMERCIAL_MARKER_CATALOG['Vazyme MP102']],
  'Thermo PageRuler 26616': [...COMMERCIAL_MARKER_CATALOG['Thermo PageRuler 26616']],
  'Bio-Rad Precision Plus 1610374': [...COMMERCIAL_MARKER_CATALOG['Bio-Rad Precision Plus 1610374']],
  'Epizyme WJ103 (雅酶)': [...COMMERCIAL_MARKER_CATALOG['Epizyme WJ103 (雅酶)']],
  '自定义': [],
}

// Parse user-entered Marker kDa list into unique descending positive numbers (<= 2000).
export function parseMarkerLadderList(text) {
  const tokens = String(text || '')
    .split(/[\s,，、;；/|]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000)
  return Array.from(new Set(tokens.map((n) => Math.round(n * 10) / 10))).sort((a, b) => b - a)
}

// Top-journal & colorblind-friendly palettes
export const COLOR_PALETTES = {
  okabe: {
    name: 'Okabe-Ito (色盲友好)',
    colors: [
      ['#000000', '黑'],
      ['#D55E00', '朱红'],
      ['#0072B2', '深蓝'],
      ['#009E73', '蓝绿'],
      ['#CC79A7', '玫紫'],
      ['#E69F00', '琥珀'],
      ['#56B4E9', '天蓝'],
      ['#64748B', '灰'],
    ],
  },
  npg: {
    name: 'NPG (Nature)',
    colors: [
      ['#000000', '黑'],
      ['#E64B35', '珊瑚红'],
      ['#3C5488', '靛蓝'],
      ['#00A087', '青绿'],
      ['#4DBBD5', '湖蓝'],
      ['#F39B7F', '浅橙'],
      ['#8491B4', '灰蓝'],
      ['#7E6148', '棕'],
    ],
  },
  aaas: {
    name: 'AAAS (Science)',
    colors: [
      ['#000000', '黑'],
      ['#EE0000', '正红'],
      ['#3B4992', '深紫蓝'],
      ['#008B45', '深绿'],
      ['#631879', '绛紫'],
      ['#008280', '深青'],
      ['#BB0021', '暗红'],
      ['#5F559B', '薰衣草'],
    ],
  },
  cell: {
    name: 'Cell (Cell Press)',
    colors: [
      ['#000000', '黑'],
      ['#C0392B', '深绯红'],
      ['#1F618D', '深海蓝'],
      ['#1E8449', '森林绿'],
      ['#D35400', '焦橙'],
      ['#7D3C98', '紫罗兰'],
      ['#117A65', '青碧'],
      ['#566573', '石墨灰'],
    ],
  },
  gray: {
    name: '黑白灰阶',
    colors: [
      ['#000000', '纯黑'],
      ['#334155', '深灰'],
      ['#475569', '中灰'],
      ['#64748B', '浅灰'],
      ['#94A3B8', '银灰'],
      ['#D55E00', '强调红'],
    ],
  },
}

// Common Western Blot protein name normalization rules (case-insensitive key -> publication standard).
export const DEFAULT_PROTEIN_MAP = {
  actin: 'β-actin',
  'b-actin': 'β-actin',
  'beta-actin': 'β-actin',
  'βactin': 'β-actin',
  tubulin: 'α-tubulin',
  'a-tubulin': 'α-tubulin',
  'alpha-tubulin': 'α-tubulin',
  'b-tubulin': 'β-tubulin',
  'beta-tubulin': 'β-tubulin',
  il1b: 'IL-1β',
  'il-1b': 'IL-1β',
  il1beta: 'IL-1β',
  'il-1beta': 'IL-1β',
  'pro-il1b': 'Pro-IL-1β',
  'pro-il-1b': 'Pro-IL-1β',
  casp1: 'Caspase-1',
  'casp-1': 'Caspase-1',
  caspase1: 'Caspase-1',
  casp3: 'Caspase-3',
  'casp-3': 'Caspase-3',
  caspase3: 'Caspase-3',
  nfkb: 'NF-κB',
  'nf-kb': 'NF-κB',
  ikba: 'IκBα',
  'i-kba': 'IκBα',
  'p-ikba': 'p-IκBα',
  gapdh: 'GAPDH',
  vinculin: 'Vinculin',
  laminb1: 'Lamin B1',
  'lamin-b1': 'Lamin B1',
  hsp90: 'HSP90',
  flag: 'FLAG',
  myc: 'Myc',
  ha: 'HA',
  gfp: 'GFP',
  ub: 'Ub',
  k63: 'K63-Ub',
  'k63-ub': 'K63-Ub',
  k48: 'K48-Ub',
  'k48-ub': 'K48-Ub',
  m1: 'M1-Ub',
  'm1-ub': 'M1-Ub',
  k11: 'K11-Ub',
  k27: 'K27-Ub',
  k29: 'K29-Ub',
  k33: 'K33-Ub',
}

export function normalizeProteinName(name, customMap = {}) {
  const raw = String(name ?? '').trim()
  if (!raw) return { normalized: raw, changed: false }
  const key = raw.toLowerCase().replace(/\s+/g, '')
  const merged = { ...DEFAULT_PROTEIN_MAP }
  for (const [k, v] of Object.entries(customMap || {})) {
    const ck = String(k).trim().toLowerCase().replace(/\s+/g, '')
    if (ck && typeof v === 'string' && v.trim()) merged[ck] = v.trim()
  }
  const hit = merged[key]
  if (hit && hit !== raw) return { normalized: hit, changed: true }
  return { normalized: raw, changed: false }
}

export function parseTargetKDa(v) {
  if (v === '' || v === null || v === undefined) return null
  if (typeof v === 'string') {
    const list = parseTargetKDaList(v)
    return list.length ? Math.max(...list) : null
  }
  const n = Number(v)
  return Number.isFinite(n) && n > 0 && n <= 2000 ? Math.round(n * 10) / 10 : null
}

export function parseTargetKDaList(v) {
  if (v === '' || v === null || v === undefined) return []
  const parts = Array.isArray(v)
    ? v
    : String(v)
        .split(/[,，/\s]+/)
        .filter(Boolean)
  const out = []
  for (const part of parts) {
    const n = Number(part)
    if (Number.isFinite(n) && n > 0 && n <= 2000) {
      const r = Math.round(n * 10) / 10
      if (!out.includes(r)) out.push(r)
    }
  }
  return out
}

export function primaryTargetKDa(row) {
  if (!row) return null
  const list = parseTargetKDaList(row.targetKDa)
  if (list.length) return Math.max(...list)
  const bandKdas = Array.isArray(row.bands)
    ? row.bands.map((b) => parseTargetKDa(b?.kda)).filter((n) => n !== null)
    : []
  return bandKdas.length ? Math.max(...bandKdas) : null
}

export function formatTargetKDaList(row) {
  if (!row) return ''
  const list = parseTargetKDaList(row.targetKDa)
  if (list.length) return list.map((n) => String(n)).join(', ')
  const bandKdas = Array.isArray(row.bands)
    ? row.bands.map((b) => parseTargetKDa(b?.kda)).filter((n) => n !== null)
    : []
  return bandKdas.map((n) => String(n)).join(', ')
}

export function inferRowKDaFromMarkers(row) {
  if (!row) return null
  const markers = Array.isArray(row.markers) ? row.markers : []
  if (markers.length && row.box && row.box.h > 0) {
    const deg = Number(row.leveling?.angleDeg) || 0
    const rad = (deg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const cx = Number.isFinite(Number(row.leveling?.cx)) ? Number(row.leveling.cx) : row.box.x + row.box.w / 2
    const cy = Number.isFinite(Number(row.leveling?.cy)) ? Number(row.leveling.cy) : row.box.y + row.box.h / 2
    const sideFilter = row.markerRefSide || 'all'
    const all = []
    const vis = []
    for (const m of markers) {
      if (sideFilter !== 'all' && m?.side && m.side !== sideFilter) continue
      const kda = parseTargetKDa(m?.kda ?? m?.label)
      if (kda === null || kda <= 0) continue
      const mx = Number(m?.x)
      const my = Number(m?.y)
      if (!Number.isFinite(my)) continue
      const yRot = deg && Number.isFinite(mx) ? sin * (mx - cx) + cos * (my - cy) + cy : my
      const t = (yRot - row.box.y) / row.box.h
      if (!Number.isFinite(t)) continue
      const item = { kda, t }
      all.push(item)
      if (t >= -0.02 && t <= 1.02) vis.push(item)
    }
    vis.sort((a, b) => a.t - b.t)
    all.sort((a, b) => a.t - b.t)
    const pickAtCenter = (arr) => {
      if (!arr.length) return null
      if (arr.length === 1) return arr[0].kda
      // Find bracketing ticks around strip vertical center (t = 0.5) for log-linear kDa interpolation
      let lo = null
      let hi = null
      for (const tk of arr) {
        if (tk.t <= 0.5) lo = tk
        if (tk.t >= 0.5 && !hi) hi = tk
      }
      if (lo && hi && lo !== hi && Math.abs(hi.t - lo.t) > 1e-4) {
        const frac = (0.5 - lo.t) / (hi.t - lo.t)
        const est = Math.exp(Math.log(lo.kda) + frac * (Math.log(hi.kda) - Math.log(lo.kda)))
        return Math.round(est * 10) / 10
      }
      // Otherwise pick tick closest to strip center (t = 0.5)
      let best = arr[0]
      let bestDist = Math.abs(arr[0].t - 0.5)
      for (const tk of arr) {
        const d = Math.abs(tk.t - 0.5)
        if (d < bestDist) {
          best = tk
          bestDist = d
        }
      }
      return best.kda
    }
    if (vis.length) return pickAtCenter(vis)
    if (all.length) {
      let lo = null
      let hi = null
      for (const tk of all) {
        if (tk.t <= 0.5) lo = tk
        if (tk.t >= 0.5 && !hi) hi = tk
      }
      if (lo && hi && lo !== hi && Math.abs(hi.t - lo.t) > 1e-4) {
        const frac = (0.5 - lo.t) / (hi.t - lo.t)
        const est = Math.exp(Math.log(lo.kda) + frac * (Math.log(hi.kda) - Math.log(lo.kda)))
        return Math.round(est * 10) / 10
      }
      return pickAtCenter(all)
    }
  }
  if (row.legacyUnverified && row.legacyMw) {
    return parseTargetKDa(row.legacyMw)
  }
  return null
}

export function effectiveRowKDa(row) {
  const direct = primaryTargetKDa(row)
  if (direct !== null) return direct
  return inferRowKDaFromMarkers(row)
}

export function sortRowsByGroupKDa(rows) {
  if (!Array.isArray(rows) || rows.length <= 1) return [...(rows || [])]
  const out = []
  let i = 0
  while (i < rows.length) {
    const grp = rows[i].group || ''
    let j = i + 1
    while (j < rows.length && (rows[j].group || '') === grp) j++
    const block = rows.slice(i, j).map((r, idx) => ({ r, idx }))
    block.sort((a, b) => {
      const ka = effectiveRowKDa(a.r)
      const kb = effectiveRowKDa(b.r)
      if (ka !== null && kb !== null) {
        if (kb !== ka) return kb - ka
        return a.idx - b.idx
      }
      if (ka !== null) return -1
      if (kb !== null) return 1
      return a.idx - b.idx
    })
    for (const item of block) out.push(item.r)
    i = j
  }
  return out
}

export function insertRowInAutoOrder(rows, newRow) {
  const grp = newRow.group || ''
  let lastIdx = -1
  for (let i = 0; i < rows.length; i++) {
    if ((rows[i].group || '') === grp) lastIdx = i
  }
  const next = [...rows]
  if (lastIdx >= 0) next.splice(lastIdx + 1, 0, newRow)
  else next.push(newRow)
  return sortRowsByGroupKDa(next)
}

// Reorder a row from fromIndex to toIndex. Preserves row.group.
export function moveRow(rows, fromIndex, toIndex) {
  if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= rows.length || toIndex < 0 || toIndex >= rows.length) {
    return { rows: [...rows], groupChanged: false }
  }
  const next = [...rows]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return { rows: next, groupChanged: false }
}

export function getGroupBlocks(rows) {
  const blocks = []
  let i = 0
  while (i < (rows || []).length) {
    const group = rows[i].group || ''
    let j = i + 1
    while (j < rows.length && (rows[j].group || '') === group) j++
    blocks.push({ group, start: i, end: j - 1, rows: rows.slice(i, j) })
    i = j
  }
  return blocks
}

export function moveGroupBlock(rows, fromBlockIdx, toBlockIdx) {
  const blocks = getGroupBlocks(rows)
  if (
    fromBlockIdx === toBlockIdx ||
    fromBlockIdx < 0 ||
    fromBlockIdx >= blocks.length ||
    toBlockIdx < 0 ||
    toBlockIdx >= blocks.length
  ) {
    return [...(rows || [])]
  }
  const [blk] = blocks.splice(fromBlockIdx, 1)
  blocks.splice(toBlockIdx, 0, blk)
  return blocks.flatMap((b) => b.rows)
}

// Lightweight scientific rich-text parser:
// Supports *italic*, ^{superscript}, _{subscript} (e.g. "*Nlrp3*^{-/-}", "H_{2}O_{2}").
export function parseRichText(str) {
  const s = String(str ?? '')
  if (!s) return []
  const runs = []
  const re = /(\*[^*]+\*|\^\{[^}]+\}|_\{[^}]+\})/g
  let last = 0
  let m
  while ((m = re.exec(s)) !== null) {
    if (m.index > last) runs.push({ text: s.slice(last, m.index), italic: false, sup: false, sub: false })
    const tok = m[0]
    if (tok.startsWith('*') && tok.endsWith('*')) {
      runs.push({ text: tok.slice(1, -1), italic: true, sup: false, sub: false })
    } else if (tok.startsWith('^{') && tok.endsWith('}')) {
      runs.push({ text: tok.slice(2, -1), italic: false, sup: true, sub: false })
    } else if (tok.startsWith('_{') && tok.endsWith('}')) {
      runs.push({ text: tok.slice(2, -1), italic: false, sup: false, sub: true })
    }
    last = re.lastIndex
  }
  if (last < s.length) runs.push({ text: s.slice(last), italic: false, sup: false, sub: false })
  return runs.length ? runs : [{ text: s, italic: false, sup: false, sub: false }]
}

export function richTextPlain(str) {
  return parseRichText(str)
    .map((r) => r.text)
    .join('')
}

export function hasRichMarkup(str) {
  return /(\*[^*]+\*|\^\{[^}]+\}|_\{[^}]+\})/.test(String(str ?? ''))
}

// Unified header row normalizer (supports angle 0 / 45 / 90)
export function normalizeConditionRow(c, count = 6) {
  const values = Array.from({ length: count }, (_, i) => String(c?.values?.[i] ?? ''))
  const colors = Array.from({ length: count }, (_, i) => String(c?.colors?.[i] ?? ''))
  const legacyGroup = !!c?.group
  const merge = c?.merge !== undefined ? !!c.merge : legacyGroup
  const line = c?.line || (legacyGroup ? 'rule' : 'none')
  const angle = c?.angle === 45 || c?.angle === 90 ? c.angle : 0
  const kind = ['text', 'dots', 'wedge-inc', 'wedge-dec'].includes(c?.kind) ? c.kind : 'text'
  return {
    name: String(c?.name ?? ''),
    titleColor: String(c?.titleColor ?? ''),
    values,
    colors,
    merge,
    line,
    angle,
    kind,
  }
}

// Non-destructive whole-image linear display adjustment (Nature/Cell/Science compliant)
export function defaultDisplayAdjust() {
  return { invert: false, min: 0, max: 255 }
}

export function isDisplayAdjusted(adj) {
  if (!adj) return false
  return Boolean(adj.invert || (Number(adj.min) || 0) > 0 || (adj.max !== undefined && Number(adj.max) < 255))
}

export function applyLinearAdjust(pixels, adj) {
  if (!isDisplayAdjusted(adj)) return pixels
  const min = Math.max(0, Math.min(253, Number(adj.min) || 0))
  const max = Math.max(min + 2, Math.min(255, adj.max !== undefined ? Number(adj.max) : 255))
  const inv = Boolean(adj.invert)
  const scale = 255 / (max - min)
  const out = new Uint8Array(pixels.length)
  for (let i = 0; i < pixels.length; i++) {
    let v = (pixels[i] - min) * scale
    if (v < 0) v = 0
    else if (v > 255) v = 255
    out[i] = inv ? Math.round(255 - v) : Math.round(v)
  }
  return out
}

export function describeDisplayAdjust(adj) {
  if (!isDisplayAdjusted(adj)) return '原灰度无调整'
  const parts = []
  if (adj.invert) parts.push('全图反相')
  if ((adj.min || 0) > 0 || (adj.max !== undefined && adj.max < 255)) {
    parts.push('线性色阶 ' + (adj.min || 0) + '–' + (adj.max ?? 255))
  }
  return parts.join(' + ')
}

// ImageJ-style Densitometry on RAW unadjusted pixels (local top/bottom border median background subtraction)
// Supports full-strip mode, uniform/sync ROI mode, and per-lane free-size ROI boxes ({x1,x2,y1,y2}) + skipLanes.
export function quantifyRowLanes(pixels, w, h, count, customBounds = null, roiOpts = null) {
  const n = Math.max(1, count || 1)
  const lanes = []
  const useRoi = !!(roiOpts && roiOpts.mode && roiOpts.mode !== 'full')
  const defaultRoiH = useRoi
    ? Math.max(4, Math.min(h, Math.round(Math.max(0.06, Math.min(0.95, Number(roiOpts.boxHFrac) || 0.28)) * h)))
    : h
  const bgBandH = Math.max(1, Math.min(4, Math.floor(h * 0.14)))
  const skipArr = Array.isArray(roiOpts?.skipLanes) ? roiOpts.skipLanes : []
  for (let i = 0; i < n; i++) {
    const boxObj = useRoi && Array.isArray(roiOpts?.boxes) ? roiOpts.boxes[i] : null
    let x1, x2, lx1, lx2, y1, y2
    if (boxObj && Number.isFinite(boxObj.x1) && Number.isFinite(boxObj.x2) && Number.isFinite(boxObj.y1) && Number.isFinite(boxObj.y2)) {
      x1 = Math.max(0, Math.min(w - 2, Math.round(boxObj.x1 * w)))
      x2 = Math.max(x1 + 2, Math.min(w, Math.round(boxObj.x2 * w)))
      lx1 = x1
      lx2 = x2
      y1 = Math.max(0, Math.min(h - 2, Math.round(boxObj.y1 * h)))
      y2 = Math.max(y1 + 2, Math.min(h, Math.round(boxObj.y2 * h)))
    } else {
      const b = customBounds?.[i]
      x1 = b ? Math.max(0, Math.min(w - 1, Math.round(b.x1 * w))) : Math.round((i * w) / n)
      x2 = b ? Math.max(x1 + 1, Math.min(w, Math.round(b.x2 * w))) : Math.round(((i + 1) * w) / n)
      const padX = Math.max(0, Math.floor((x2 - x1) * 0.08))
      lx1 = Math.min(x2 - 1, x1 + padX)
      lx2 = Math.max(lx1 + 1, x2 - padX)
      const yTopFrac = useRoi ? Number(roiOpts.yTops?.[i] ?? 0.36) : 0
      y1 = useRoi ? Math.max(0, Math.min(h - defaultRoiH, Math.round(yTopFrac * h))) : 0
      y2 = useRoi ? Math.min(h, y1 + defaultRoiH) : h
    }
    const curBoxH = Math.max(2, y2 - y1)

    // Estimate local background: immediately above & below ROI box when in ROI mode, else top/bottom strips
    const bgSamples = []
    if (useRoi) {
      const bgPad = Math.max(2, Math.min(8, Math.floor(curBoxH * 0.3)))
      for (let y = Math.max(0, y1 - bgPad); y < y1; y++) {
        for (let x = lx1; x < lx2; x++) bgSamples.push(pixels[y * w + x])
      }
      for (let y = y2; y < Math.min(h, y2 + bgPad); y++) {
        for (let x = lx1; x < lx2; x++) bgSamples.push(pixels[y * w + x])
      }
    }
    if (!bgSamples.length) {
      for (let y = y1; y < Math.min(y2, y1 + bgBandH); y++) {
        for (let x = lx1; x < lx2; x++) bgSamples.push(pixels[y * w + x])
      }
      for (let y = Math.max(y1 + bgBandH, y2 - bgBandH); y < y2; y++) {
        for (let x = lx1; x < lx2; x++) bgSamples.push(pixels[y * w + x])
      }
    }
    bgSamples.sort((a, b) => a - b)
    const bg = bgSamples.length ? bgSamples[Math.floor(bgSamples.length * 0.65)] : 240

    let intDen = 0
    let area = 0
    let satCount = 0
    let sigArea = 0
    for (let y = y1; y < y2; y++) {
      for (let x = lx1; x < lx2; x++) {
        const pxVal = pixels[y * w + x]
        if (pxVal === 0) satCount++
        const sig = Math.max(0, bg - pxVal)
        if (sig >= 25) sigArea++
        intDen += sig
        area++
      }
    }
    const satBandRatio = sigArea >= 10 ? satCount / sigArea : 0
    lanes.push({
      lane: i + 1,
      x1Frac: x1 / w,
      x2Frac: x2 / w,
      y1Frac: y1 / h,
      y2Frac: y2 / h,
      boxW: Math.max(1, lx2 - lx1),
      boxH: curBoxH,
      bg: Math.round(bg * 10) / 10,
      intDen: Math.round(intDen),
      mean: area ? Math.round((intDen / area) * 100) / 100 : 0,
      area,
      satCount,
      sigArea,
      satBandRatio,
      satRatio: area ? satCount / area : 0,
      saturated: satCount >= 20 && satBandRatio >= 0.15,
      skipped: !!skipArr[i],
    })
  }
  return lanes
}

// Auto-detect the strongest vertical band position in each lane for one-click ROI snapping.
export function autoDetectLaneBandYs(pixels, w, h, count, customBounds = null, boxHFrac = 0.22) {
  const n = Math.max(1, count || 1)
  const clampedH = Math.max(0.08, Math.min(0.85, Number(boxHFrac) || 0.22))
  const winH = Math.max(4, Math.min(h, Math.round(clampedH * h)))
  const out = []
  for (let i = 0; i < n; i++) {
    const b = customBounds?.[i]
    const x1 = b ? Math.max(0, Math.min(w - 1, Math.round(b.x1 * w))) : Math.round((i * w) / n)
    const x2 = b ? Math.max(x1 + 1, Math.min(w, Math.round(b.x2 * w))) : Math.round(((i + 1) * w) / n)
    const padX = Math.max(0, Math.floor((x2 - x1) * 0.1))
    const lx1 = Math.min(x2 - 1, x1 + padX)
    const lx2 = Math.max(lx1 + 1, x2 - padX)
    const rowVals = new Float64Array(h)
    const sorted = []
    for (let y = 0; y < h; y++) {
      let sum = 0
      for (let x = lx1; x < lx2; x++) sum += pixels[y * w + x]
      const mean = sum / Math.max(1, lx2 - lx1)
      rowVals[y] = mean
      sorted.push(mean)
    }
    sorted.sort((a, b) => a - b)
    const bg = sorted[Math.floor(sorted.length * 0.85)] || 245
    let bestY = Math.round((h - winH) / 2)
    let bestSum = -1
    let peakDark = 0
    for (let y = 0; y < h; y++) {
      const d = Math.max(0, bg - rowVals[y])
      if (d > peakDark) peakDark = d
    }
    if (peakDark >= 8) {
      let curSum = 0
      for (let y = 0; y < winH; y++) curSum += Math.max(0, bg - rowVals[y])
      bestSum = curSum
      bestY = 0
      for (let y = 1; y <= h - winH; y++) {
        curSum += Math.max(0, bg - rowVals[y + winH - 1]) - Math.max(0, bg - rowVals[y - 1])
        if (curSum > bestSum) {
          bestSum = curSum
          bestY = y
        }
      }
    }
    const y1 = Math.max(0, Math.min(1 - clampedH, Math.round((bestY / Math.max(1, h)) * 1000) / 1000))
    out.push({
      y1,
      y2: Math.min(1, Math.round((y1 + clampedH) * 1000) / 1000),
      hasSignal: peakDark >= 8,
      peakSignal: Math.round(peakDark * 10) / 10,
    })
  }
  return out
}

// Compute recommended next-round loading volumes (uL) to equalize loading control intensity.
export function computeLoadingAdjust(refIntDens, currentVols, targetVol = 10) {
  const valid = refIntDens.filter((v) => v > 0)
  if (!valid.length) return refIntDens.map(() => null)
  const sorted = [...valid].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  return refIntDens.map((val, i) => {
    const cur = Number(currentVols?.[i] ?? targetVol)
    if (!val || val <= 0 || !Number.isFinite(cur) || cur <= 0) return null
    const raw = (cur * median) / val
    return Math.round(raw * 10) / 10
  })
}

export function todayISO() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return y + '-' + m + '-' + day
}

export function extractDateFromPath(pathStr) {
  const m = String(pathStr || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/)
  if (!m) return ''
  const mm = Number(m[2])
  const dd = Number(m[3])
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return ''
  return m[1] + '-' + m[2] + '-' + m[3]
}

export function defaultLabNotes(dateStr = '') {
  return {
    date: dateStr || todayISO(),
    operator: '',
    cellLine: '',
    genotype: '',
    plating: '',
    stimulation: '',
    harvesting: '',
    gelSpec: '',
    loading: '',
    transfer: '',
    incubation: '',
    notes: '',
  }
}

// ============================================================
// BCA Protein Quantification & Sample Preparation Engine (v0.9.9)
// Default kit: Thermo Scientific Pierce™ BCA Protein Assay Kit (23225/23227)
// ============================================================

export const BCA_PRESETS = {
  pierce_9: {
    name: 'Thermo Pierce BCA 标准 9 点 (0–2.0 mg/mL)',
    kitNote: '25 μL 样本 + 200 μL 工作液 (A:B = 50:1) · 37°C 30 min · 562 nm · 线性 20–2000 μg/mL',
    concs: [0, 0.025, 0.125, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0],
    wrPerWell: 200,
    samplePerWell: 25,
  },
  pierce_7: {
    name: 'Thermo Pierce BCA 常用 7 点 (0–2.0 mg/mL)',
    kitNote: '25 μL 样本 + 200 μL 工作液 (A:B = 50:1) · 37°C 30 min · 562 nm',
    concs: [0, 0.125, 0.25, 0.5, 1.0, 1.5, 2.0],
    wrPerWell: 200,
    samplePerWell: 25,
  },
  pierce_low: {
    name: 'Thermo Pierce 微量/低浓度 (0–0.5 mg/mL)',
    kitNote: '适合低蛋白浓度样本 · 37°C 30–60 min · 562 nm',
    concs: [0, 0.025, 0.05, 0.125, 0.25, 0.375, 0.5],
    wrPerWell: 200,
    samplePerWell: 25,
  },
}

export function defaultBcaState(presetKey = 'pierce_9') {
  const p = BCA_PRESETS[presetKey] || BCA_PRESETS.pierce_9
  return {
    id: 'bca-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    title: '',
    updatedAt: new Date().toISOString().slice(0, 10),
    linkedPanelId: '',
    preset: BCA_PRESETS[presetKey] ? presetKey : 'pierce_9',
    fitMode: 'linear',
    subtractBlank: true,
    wrPerWell: p.wrPerWell,
    wrExtra: 1.1,
    prepMode: 'load',
    targetConc: 2.0,
    totalVol: 50,
    loadUg: 20,
    loadVol: 10,
    loadTotalVol: 50,
    loadCount: 3,
    overage: 1.2,
    loadingX: 5,
    defaultDilution: 1,
    standards: p.concs.map((c, idx) => ({
      id: 'std-' + idx,
      conc: c,
      ods: ['', '', ''],
      excluded: [false, false, false],
    })),
    samples: Array.from({ length: 6 }, (_, idx) => ({
      id: 'smp-' + idx,
      name: '',
      dilution: '',
      ods: ['', '', ''],
      excluded: [false, false, false],
    })),
  }
}

function parsePositiveOd(v) {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(String(v).trim())
  return Number.isFinite(n) ? n : null
}

function summarizeReplicates(ods = [], excluded = []) {
  const vals = []
  for (let i = 0; i < ods.length; i++) {
    if (excluded[i]) continue
    const n = parsePositiveOd(ods[i])
    if (n !== null) vals.push(n)
  }
  if (!vals.length) return { count: 0, mean: null, sd: null, cv: null }
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length
  if (vals.length < 2) return { count: 1, mean, sd: 0, cv: 0 }
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1)
  const sd = Math.sqrt(Math.max(0, variance))
  const cv = Math.abs(mean) > 1e-6 ? (sd / Math.abs(mean)) * 100 : 0
  return { count: vals.length, mean, sd, cv }
}

function solve3x3(A, b) {
  const M = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < 3; col++) {
    let pivot = col
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r
    }
    if (Math.abs(M[pivot][col]) < 1e-12) return null
    if (pivot !== col) [M[col], M[pivot]] = [M[pivot], M[col]]
    const div = M[col][col]
    for (let j = col; j <= 3; j++) M[col][j] /= div
    for (let r = 0; r < 3; r++) {
      if (r === col) continue
      const f = M[r][col]
      for (let j = col; j <= 3; j++) M[r][j] -= f * M[col][j]
    }
  }
  return [M[0][3], M[1][3], M[2][3]]
}

export function fitBcaCurve(standards = [], { fitMode = 'linear', subtractBlank = true } = {}) {
  const rows = (standards || []).map((st) => {
    const conc = Number(st?.conc)
    const stat = summarizeReplicates(st?.ods || [], st?.excluded || [])
    return {
      id: st?.id || '',
      conc: Number.isFinite(conc) ? conc : null,
      ...stat,
    }
  })
  const blankRow = rows.find((r) => r.conc !== null && Math.abs(r.conc) < 1e-9 && r.mean !== null)
  const blankMean = subtractBlank && blankRow ? blankRow.mean : 0

  const pts = rows
    .filter((r) => r.conc !== null && r.conc >= 0 && r.mean !== null)
    .map((r) => ({ x: r.conc, y: r.mean - blankMean, rawY: r.mean }))
    .sort((a, b) => a.x - b.x)

  const maxStdConc = pts.length ? pts[pts.length - 1].x : 2.0
  const maxStdOd = pts.length ? Math.max(...pts.map((p) => p.y)) : 0

  const empty = {
    ok: false,
    fitMode,
    blankMean,
    points: pts,
    stdRows: rows,
    maxStdConc,
    maxStdOd,
    r2: null,
    equation: '请录入至少 2 个浓度的标曲 OD 值',
    evalY: () => null,
    solveConc: () => ({ conc: null, flag: 'empty' }),
  }
  if (pts.length < 2) return empty

  const n = pts.length
  const meanY = pts.reduce((a, p) => a + p.y, 0) / n
  const ssTot = pts.reduce((a, p) => a + (p.y - meanY) ** 2, 0)

  if (fitMode === 'quadratic' && pts.length >= 3) {
    let sx = 0, sx2 = 0, sx3 = 0, sx4 = 0, sy = 0, sxy = 0, sx2y = 0
    for (const { x, y } of pts) {
      const x2 = x * x
      sx += x
      sx2 += x2
      sx3 += x2 * x
      sx4 += x2 * x2
      sy += y
      sxy += x * y
      sx2y += x2 * y
    }
    const coeffs = solve3x3(
      [
        [sx4, sx3, sx2],
        [sx3, sx2, sx],
        [sx2, sx, n],
      ],
      [sx2y, sxy, sy],
    )
    if (coeffs) {
      const [a, b, c] = coeffs
      const evalY = (x) => a * x * x + b * x + c
      const ssRes = pts.reduce((acc, p) => acc + (p.y - evalY(p.x)) ** 2, 0)
      const r2 = ssTot > 1e-12 ? Math.max(0, 1 - ssRes / ssTot) : 1
      const signB = b >= 0 ? ' + ' : ' - '
      const signC = c >= 0 ? ' + ' : ' - '
      const equation =
        'y = ' +
        a.toFixed(4) +
        'x²' +
        signB +
        Math.abs(b).toFixed(4) +
        'x' +
        signC +
        Math.abs(c).toFixed(4)
      const solveConc = (rawOd) => {
        if (rawOd === null || !Number.isFinite(rawOd)) return { conc: null, flag: 'empty' }
        const y = rawOd - blankMean
        if (y <= 0 && c >= 0) return { conc: 0, flag: 'below_blank' }
        if (Math.abs(a) < 1e-7) {
          if (Math.abs(b) < 1e-7) return { conc: null, flag: 'empty' }
          const x = (y - c) / b
          const flag = x < 0 ? 'below_blank' : x > maxStdConc * 1.05 ? 'above_range' : 'ok'
          return { conc: Math.max(0, x), flag }
        }
        const disc = b * b - 4 * a * (c - y)
        if (disc < 0) {
          return { conc: maxStdConc, flag: 'above_range' }
        }
        const sqrtD = Math.sqrt(disc)
        const r1 = (-b + sqrtD) / (2 * a)
        const r2Root = (-b - sqrtD) / (2 * a)
        const candidates = [r1, r2Root].filter((r) => Number.isFinite(r))
        const valid = candidates.filter((r) => r >= -0.05 && 2 * a * r + b > 0)
        const chosen =
          valid.length === 1
            ? valid[0]
            : valid.length > 1
              ? valid.reduce((best, r) => (Math.abs(r - maxStdConc / 2) < Math.abs(best - maxStdConc / 2) ? r : best))
              : candidates.reduce((best, r) => (Math.abs(r - maxStdConc / 2) < Math.abs(best - maxStdConc / 2) ? r : best))
        const flag = chosen < 0 ? 'below_blank' : chosen > maxStdConc * 1.05 ? 'above_range' : 'ok'
        return { conc: Math.max(0, chosen), flag }
      }
      return {
        ok: true,
        fitMode: 'quadratic',
        a,
        b,
        c,
        blankMean,
        points: pts,
        stdRows: rows,
        maxStdConc,
        maxStdOd,
        r2,
        equation,
        evalY,
        solveConc,
      }
    }
  }

  const meanX = pts.reduce((a, p) => a + p.x, 0) / n
  let sxx = 0,
    sxy = 0
  for (const p of pts) {
    sxx += (p.x - meanX) ** 2
    sxy += (p.x - meanX) * (p.y - meanY)
  }
  if (sxx < 1e-12 || Math.abs(sxy) < 1e-12) return empty
  const k = sxy / sxx
  const b = meanY - k * meanX
  const evalY = (x) => k * x + b
  const ssRes = pts.reduce((acc, p) => acc + (p.y - evalY(p.x)) ** 2, 0)
  const r2 = ssTot > 1e-12 ? Math.max(0, 1 - ssRes / ssTot) : 1
  const signB = b >= 0 ? ' + ' : ' - '
  const equation = 'y = ' + k.toFixed(4) + 'x' + signB + Math.abs(b).toFixed(4)
  const solveConc = (rawOd) => {
    if (rawOd === null || !Number.isFinite(rawOd)) return { conc: null, flag: 'empty' }
    const y = rawOd - blankMean
    const x = (y - b) / k
    if (!Number.isFinite(x)) return { conc: null, flag: 'empty' }
    const flag = x < 0 ? 'below_blank' : x > maxStdConc * 1.05 ? 'above_range' : 'ok'
    return { conc: Math.max(0, x), flag }
  }
  return {
    ok: true,
    fitMode: 'linear',
    k,
    b,
    blankMean,
    points: pts,
    stdRows: rows,
    maxStdConc,
    maxStdOd,
    r2,
    equation,
    evalY,
    solveConc,
  }
}

export function computeBcaSamples(samples = [], fit, params = {}) {
  const prepMode = params.prepMode === 'conc' ? 'conc' : 'load'
  const loadingX = Math.max(2, Number(params.loadingX) || 5)
  const defaultDil = Math.max(0.1, Number(params.defaultDilution) || 1)
  const loadVol = Math.max(0.5, Number(params.loadVol) || 10)
  const loadUg = Math.max(0.1, Number(params.loadUg) || 20)
  const loadTotalRaw = Number(params.loadTotalVol)
  const totalVol =
    prepMode === 'load'
      ? Number.isFinite(loadTotalRaw) && loadTotalRaw > 0
        ? loadTotalRaw
        : Math.max(1, loadVol * Math.max(1, Number(params.loadCount) || 1) * Math.max(1, Number(params.overage) || 1))
      : Math.max(1, Number(params.totalVol) || 50)
  const targetConc = prepMode === 'load' ? loadUg / loadVol : Math.max(0.05, Number(params.targetConc) || 2.0)
  const loadingVol = totalVol / loadingX
  const maxSampleSpace = Math.max(0, totalVol - loadingVol)

  let minStockConc = Infinity
  const rows = (samples || []).map((smp, idx) => {
    const dilRaw = Number(smp?.dilution)
    const dilution = Number.isFinite(dilRaw) && dilRaw > 0 ? dilRaw : defaultDil
    const stat = summarizeReplicates(smp?.ods || [], smp?.excluded || [])
    if (!fit?.ok || stat.mean === null) {
      return {
        id: smp?.id || 'smp-' + idx,
        name: smp?.name || 'Sample ' + (idx + 1),
        dilution,
        ...stat,
        dilutedConc: null,
        stockConc: null,
        proteinVol: null,
        bufferVol: null,
        loadingVol,
        totalVol,
        maxRowConc: null,
        status: 'empty',
      }
    }
    const { conc: dilutedConc, flag } = fit.solveConc(stat.mean)
    const stockConc = dilutedConc !== null ? dilutedConc * dilution : null
    if (stockConc !== null && stockConc > 1e-6 && stockConc < minStockConc) {
      minStockConc = stockConc
    }
    let proteinVol = null
    let bufferVol = null
    let status = flag
    const maxRowConc =
      stockConc !== null && stockConc > 1e-6 ? Math.floor(stockConc * (1 - 1 / loadingX) * 100) / 100 : null
    if (stockConc !== null && stockConc > 1e-6) {
      const neededProteinUg = targetConc * totalVol
      proteinVol = neededProteinUg / stockConc
      bufferVol = maxSampleSpace - proteinVol
      if (bufferVol < -0.05) {
        status = 'low_conc'
      } else {
        bufferVol = Math.max(0, bufferVol)
      }
    } else if (flag === 'below_blank') {
      status = 'below_blank'
    }
    return {
      id: smp?.id || 'smp-' + idx,
      name: smp?.name || 'Sample ' + (idx + 1),
      dilution,
      ...stat,
      dilutedConc,
      stockConc,
      proteinVol,
      bufferVol,
      loadingVol,
      totalVol,
      maxRowConc,
      status,
    }
  })

  const maxFeasibleConc =
    Number.isFinite(minStockConc) && minStockConc < Infinity
      ? Math.floor(((minStockConc * maxSampleSpace) / totalVol) * 100) / 100
      : null

  return {
    prepMode,
    targetConc,
    totalVol,
    loadingVol,
    maxSampleSpace,
    maxFeasibleConc,
    rows,
  }
}

export function computeWorkingReagent(totalWells, wrPerWell = 200, extraFactor = 1.1) {
  const wells = Math.max(0, Math.round(Number(totalWells) || 0))
  const totalUl = wells * Math.max(50, Number(wrPerWell) || 200) * Math.max(1, Number(extraFactor) || 1.1)
  const reagentAUl = (totalUl * 50) / 51
  const reagentBUl = totalUl / 51
  return {
    wells,
    totalMl: totalUl / 1000,
    reagentAMl: reagentAUl / 1000,
    reagentBUl,
  }
}

// Curated biological cleavage / isoform dual-band naming conventions (never fabricate -FL/-N for unknown proteins)
export const BUILTIN_DUAL_BAND_PRESETS = {
  gsdmd: ['GSDMD-FL', 'GSDMD-N'],
  gsdme: ['GSDME-FL', 'GSDME-N'],
  dfna5: ['GSDME-FL', 'GSDME-N'],
  'caspase-1': ['Pro-Caspase-1', 'Caspase-1 p20'],
  casp1: ['Pro-Caspase-1', 'Caspase-1 p20'],
  'casp-1': ['Pro-Caspase-1', 'Caspase-1 p20'],
  'caspase-3': ['Pro-Caspase-3', 'Cleaved Caspase-3'],
  casp3: ['Pro-Caspase-3', 'Cleaved Caspase-3'],
  'casp-3': ['Pro-Caspase-3', 'Cleaved Caspase-3'],
  'caspase-8': ['Pro-Caspase-8', 'Cleaved Caspase-8'],
  casp8: ['Pro-Caspase-8', 'Cleaved Caspase-8'],
  'casp-8': ['Pro-Caspase-8', 'Cleaved Caspase-8'],
  'caspase-9': ['Pro-Caspase-9', 'Cleaved Caspase-9'],
  casp9: ['Pro-Caspase-9', 'Cleaved Caspase-9'],
  'casp-9': ['Pro-Caspase-9', 'Cleaved Caspase-9'],
  'il-1β': ['Pro-IL-1β', 'IL-1β p17'],
  'il-1b': ['Pro-IL-1β', 'IL-1β p17'],
  il1b: ['Pro-IL-1β', 'IL-1β p17'],
  il1β: ['Pro-IL-1β', 'IL-1β p17'],
  'il-18': ['Pro-IL-18', 'Mature IL-18'],
  il18: ['Pro-IL-18', 'Mature IL-18'],
  lc3: ['LC3-I', 'LC3-II'],
  lc3b: ['LC3-I', 'LC3-II'],
  'lc3a/b': ['LC3-I', 'LC3-II'],
  parp: ['PARP', 'Cleaved PARP'],
  parp1: ['PARP', 'Cleaved PARP'],
  'parp-1': ['PARP', 'Cleaved PARP'],
  bid: ['Bid', 'tBid'],
}

export function resolveDualBandSuggestion(baseLabel, count = 2, customMap = {}) {
  const n = Math.max(1, Math.round(Number(count) || 2))
  const key = String(baseLabel || '').trim().toLowerCase()
  if (key && customMap && typeof customMap === 'object') {
    const entry = customMap[key]
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && entry.skip) {
      return { names: [], source: 'user', skipPrompt: true }
    }
    if (Array.isArray(entry) && entry.length) {
      const names = Array.from({ length: n }, (_, i) => String(entry[i] ?? ''))
      if (names.some((x) => x.trim())) return { names, source: 'user', skipPrompt: false }
    }
  }
  if (n === 2 && key) {
    if (BUILTIN_DUAL_BAND_PRESETS[key]) {
      return { names: [...BUILTIN_DUAL_BAND_PRESETS[key]], source: 'builtin', skipPrompt: false }
    }
    for (const [k, pair] of Object.entries(BUILTIN_DUAL_BAND_PRESETS)) {
      if (k.length >= 4 && key.includes(k)) {
        return { names: [...pair], source: 'builtin', skipPrompt: false }
      }
    }
  }
  return { names: Array.from({ length: n }, () => ''), source: 'none', skipPrompt: false }
}
