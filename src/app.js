import {
  parse,
  decode,
  esc,
  match,
  digest,
  clip,
  COMMERCIAL_MARKER_CATALOG,
  MARKER_PRESETS,
  parseMarkerLadderList,
  DEFAULT_GROUPS,
  DEFAULT_GROUP_MAP,
  DEFAULT_PROTEIN_MAP,
  normalizeProteinName,
  normalizeGroupName,
  parseTargetKDa,
  parseTargetKDaList,
  primaryTargetKDa,
  inferRowKDaFromMarkers,
  formatTargetKDaList,
  sortRowsByGroupKDa,
  insertRowInAutoOrder,
  getGroupBlocks,
  moveGroupBlock,
  COLOR_PALETTES,
  defaultDisplayAdjust,
  isDisplayAdjusted,
  describeDisplayAdjust,
  quantifyRowLanes,
  autoDetectLaneBandYs,
  computeLoadingAdjust,
  APP_VERSION,
  parseRichText,
  richTextPlain,
  todayISO,
  extractDateFromPath,
  defaultLabNotes,
  BCA_PRESETS,
  defaultBcaState,
  fitBcaCurve,
  computeBcaSamples,
  computeWorkingReagent,
  resolveDualBandSuggestion,
} from './core.js'
import {
  ARCHIVE_STATUSES,
  loadArchiveProjectTree,
  saveArchiveProjectTree,
  listArchiveEntries,
  putArchiveEntry,
  deleteArchiveEntry,
  importArchiveEntries,
  archiveEntriesToCsv,
} from './archive.js'
import {
  identityLeveling,
  computeLeveling,
  isLeveled,
  rotateImage180,
  forwardPoint,
  inversePoint,
  cropBoxToOrigPolygon,
  cropBoxInOrigBounds,
  projectMarkersToCrop,
  resolveTickLabelPositions,
  cropLeveledPixels,
  formatKDa,
} from './geometry.js'
import {
  analyzePair,
  verifyCropBox,
  detectVerticalBandsInBox,
  estimateLanesFromMarkers,
  analyzeEclSampleLanes,
  isLoadingControlName,
  estimateAutoLevelAngle,
} from './vision.js'
import {
  raster,
  scene,
  svg,
  powerpoint,
  powerpointMulti,
  panelPdf,
  panelPng,
  panelTiff,
  encodeTiffGray8,
  panelPsd,
  computeMembraneViewBox,
  sourcesNature,
  sources,
  getRowVisibleTicks,
  methodsAntibodyText,
  methodsSummaryText,
  labReportPdf,
  submissionZip,
  archiveReportPdf,
  buildArchiveReportHtml,
} from './output.js'
import { zipSync, strToU8 } from 'fflate'

const $ = (k) => document.querySelector(k),
  $$ = (k) => document.querySelectorAll(k)

const PREFS_KEY = 'gelfig_prefs_v1'
const AUTOSAVE_KEY = 'gelfig_autosave_v1'
const AB_KEY = 'gelfig_antibodies_v1'
const LAB_TPL_KEY = 'gelfig_lab_templates_v1'

const QUICK_SYMBOLS = ['α', 'β', 'γ', 'κ', 'Δ', 'μ', '●', '○', '±', '*']
const MORE_SYMBOLS = [
  ['希腊字母', ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'κ', 'λ', 'μ', 'σ', 'τ', 'ω', 'Δ', 'Σ', 'Ω']],
  ['实验与统计', ['±', '×', '÷', '≤', '≥', '≈', '≠', '°', '℃', '‰', '*', '†', '‡', '§', '#', 'n.s.']],
  ['圆点与标记', ['●', '○', '◐', '◑', '■', '□', '▲', '△', '▼', '▽', '◆', '◇', '★', '☆', '✓', '✕']],
  ['箭头与修饰', ['↑', '↓', '→', '←', '↔', '↗', '↘', '⁻', '⁺', '¹', '²', '³', '⁻¹', '⁺/⁺', '⁻/⁻', '⁺/⁻']],
]

const LAB_CHIPS_KEY = 'gelfig_lab_chips_v1'
const DEFAULT_LAB_CHIPS = {
  plating: ['6孔板', '12孔板', '24孔板', '35-mm 皿', '60-mm 皿', '100-mm 皿'],
  stimulation: [],
  harvesting: ['RIPA 裂解 (WCL)', 'SDS Loading 直接裂解', '氯仿-甲醇沉淀 (SN)', 'TCA 法沉淀 (SN)'],
  gelSpec: ['8%', '10%', '12%', '4–20% 梯度胶', '10孔', '12孔', '15孔', '17孔', '21孔', '1.0 mm', '1.5 mm'],
  loading: ['5 μL', '7 μL', '10 μL', '15 μL', '20 μL'],
  transfer: ['0.22 μm PVDF', '0.45 μm PVDF', 'NC 膜', '300 mA', '400 mA', '50 min', '60 min', '90 min'],
  incubation: ['5% 脱脂奶封闭 1h', '5% BSA 封闭 1h', '一抗 4℃ 过夜', '二抗室温 1h'],
}
function cloneDefaultLabChips() {
  const out = {}
  for (const [k, arr] of Object.entries(DEFAULT_LAB_CHIPS)) out[k] = [...arr]
  return out
}
function loadLabChips() {
  const base = cloneDefaultLabChips()
  try {
    const raw = localStorage.getItem(LAB_CHIPS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        for (const [k, arr] of Object.entries(parsed)) {
          if (Array.isArray(arr)) {
            base[k] = arr.map((x) => String(x || '').trim()).filter(Boolean)
          }
        }
      }
    }
  } catch {}
  return base
}
function saveLabChips() {
  try {
    localStorage.setItem(LAB_CHIPS_KEY, JSON.stringify(labChips))
  } catch {}
}
let labChips = loadLabChips()

const LAB_SCHEMA_KEY = 'gelfig_lab_schema_v1'
const LAB_SCHEMA_PRESETS = {
  default: [
    {
      id: 'basic',
      title: '① 基本信息',
      layout: 'grid4',
      fields: [
        { id: 'date', label: '实验日期', type: 'date', ph: 'YYYY-MM-DD' },
        { id: 'operator', label: '实验人', type: 'text', ph: '可选' },
        { id: 'cellLine', label: '细胞系', type: 'text', ph: '如 HEK293T' },
        { id: 'genotype', label: '基因型', type: 'text', ph: '如 WT / KO' },
      ],
    },
    {
      id: 'process',
      title: '② 实验处理流程（支持多句详细描述）',
      layout: 'stack',
      fields: [
        { id: 'plating', label: '铺板 / 铺皿情况', type: 'textarea', ph: '如 12孔板 5×10⁵/孔 过夜；或 60-mm 皿铺板至 80% 汇合度', rows: 2 },
        { id: 'stimulation', label: '刺激与处理条件', type: 'textarea', ph: '如 LPS 100 ng/mL 预刺激 3 h 后，加入处理试剂', rows: 2 },
        { id: 'harvesting', label: '收样 / 裂解与浓缩', type: 'textarea', ph: '如 WCL 使用 RIPA + 蛋白酶抑制剂裂解；上清 SN 经氯仿-甲醇法或 TCA 法沉淀浓缩', rows: 2 },
      ],
    },
    {
      id: 'wb',
      title: '③ 电泳、转膜与孵育',
      layout: 'grid2',
      fields: [
        { id: 'gelSpec', label: '凝胶规格', type: 'text', ph: '如 10% 15孔 / 17孔 / 21孔 SDS-PAGE' },
        { id: 'loading', label: '上样量', type: 'text', ph: '如 20 μg / 15 μL' },
        { id: 'transfer', label: '转膜条件', type: 'text', ph: '如 0.22 μm PVDF，300 mA 60 min' },
        { id: 'incubation', label: '一二抗孵育', type: 'text', ph: '如 5%脱脂奶封闭1h，一抗4℃过夜' },
        { id: 'notes', label: '补充备注', type: 'textarea', ph: '条带异常、重复次数、特殊试剂批号等', rows: 2, fullWidth: true },
      ],
    },
  ],
  coip: [
    {
      id: 'basic',
      title: '① 基本信息',
      layout: 'grid4',
      fields: [
        { id: 'date', label: '实验日期', type: 'date', ph: 'YYYY-MM-DD' },
        { id: 'operator', label: '实验人', type: 'text', ph: '可选' },
        { id: 'cellLine', label: '细胞系', type: 'text', ph: '如 HEK293T' },
        { id: 'genotype', label: '基因型 / 稳转株', type: 'text', ph: '如 WT / Stable' },
      ],
    },
    {
      id: 'process',
      title: '② 铺板、瞬转与 Co-IP 流程',
      layout: 'stack',
      fields: [
        { id: 'plating', label: '铺板 / 铺皿情况', type: 'textarea', ph: '如 60-mm 皿或 6孔板铺板至 70–80% 汇合度', rows: 2 },
        { id: 'transfection', label: '质粒瞬转 / 转染条件', type: 'textarea', ph: '如 PEI / Lipo3000 转染 Flag-A (1 μg) + Myc-B (1 μg)，24 h 后收样', rows: 2 },
        { id: 'stimulation', label: '药物 / 刺激处理', type: 'textarea', ph: '如收样前 6 h 加入 MG132 (10 μM) 或对应刺激物', rows: 2 },
        { id: 'harvesting', label: '裂解与 IP 免疫共沉淀', type: 'textarea', ph: '如 NP-40 裂解液冰上裂解 30 min；留取 5% Input，其余加 Flag-beads 4℃ 孵育 3 h 后洗脱', rows: 2 },
      ],
    },
    {
      id: 'wb',
      title: '③ 电泳、转膜与孵育',
      layout: 'grid2',
      fields: [
        { id: 'gelSpec', label: '凝胶规格', type: 'text', ph: '如 10% SDS-PAGE' },
        { id: 'loading', label: '上样量', type: 'text', ph: '如 Input 10 μL / IP 15 μL' },
        { id: 'transfer', label: '转膜条件', type: 'text', ph: '如 0.22 μm PVDF，300 mA 60 min' },
        { id: 'incubation', label: '一二抗孵育', type: 'text', ph: '如 5%脱脂奶封闭1h，一抗4℃过夜' },
        { id: 'notes', label: '补充备注', type: 'textarea', ph: '条带异常、重复次数、特殊试剂批号等', rows: 2, fullWidth: true },
      ],
    },
  ],
  animal: [
    {
      id: 'basic',
      title: '① 基本信息',
      layout: 'grid4',
      fields: [
        { id: 'date', label: '实验日期', type: 'date', ph: 'YYYY-MM-DD' },
        { id: 'operator', label: '实验人', type: 'text', ph: '可选' },
        { id: 'cellLine', label: '动物品系 / 周龄', type: 'text', ph: '如 C57BL/6J 8w 雄鼠' },
        { id: 'genotype', label: '基因型', type: 'text', ph: '如 WT / cKO' },
      ],
    },
    {
      id: 'process',
      title: '② 造模、取材与组织裂解',
      layout: 'stack',
      fields: [
        { id: 'stimulation', label: '造模与给药处理', type: 'textarea', ph: '如腹腔注射 / 灌胃给药剂量、频次与持续天数', rows: 2 },
        { id: 'plating', label: '取材部位与保存', type: 'textarea', ph: '如肝脏 / 脾脏 / 脑皮层，液氮速冻后 -80℃ 保存', rows: 2 },
        { id: 'harvesting', label: '组织匀浆与裂解', type: 'textarea', ph: '如 RIPA + 蛋白酶/磷酸酶抑制剂低温研磨，12000 g 4℃ 离心 15 min 取上清 BCA 定量', rows: 2 },
      ],
    },
    {
      id: 'wb',
      title: '③ 电泳、转膜与孵育',
      layout: 'grid2',
      fields: [
        { id: 'gelSpec', label: '凝胶规格', type: 'text', ph: '如 10% SDS-PAGE' },
        { id: 'loading', label: '上样量', type: 'text', ph: '如 30 μg / 15 μL' },
        { id: 'transfer', label: '转膜条件', type: 'text', ph: '如 0.22 μm PVDF，300 mA 60 min' },
        { id: 'incubation', label: '一二抗孵育', type: 'text', ph: '如 5%脱脂奶封闭1h，一抗4℃过夜' },
        { id: 'notes', label: '补充备注', type: 'textarea', ph: '样本编号对应关系、异常情况等', rows: 2, fullWidth: true },
      ],
    },
  ],
}
function cloneLabSchemaPreset(key = 'default') {
  const srcList = LAB_SCHEMA_PRESETS[key] || LAB_SCHEMA_PRESETS.default
  return srcList.map((sec) => ({
    ...sec,
    fields: sec.fields.map((f) => ({ ...f })),
  }))
}
function loadLabSchema() {
  try {
    const raw = localStorage.getItem(LAB_SCHEMA_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) {
        const cleaned = parsed
          .filter((sec) => sec && typeof sec === 'object' && sec.id && Array.isArray(sec.fields))
          .map((sec) => ({
            id: String(sec.id),
            title: String(sec.title || '自定义区块'),
            layout: sec.layout === 'grid4' || sec.layout === 'grid2' ? sec.layout : 'stack',
            fields: sec.fields
              .filter((f) => f && f.id && f.label)
              .map((f) => ({
                id: String(f.id),
                label: String(f.label),
                type: f.type === 'date' || f.type === 'textarea' ? f.type : 'text',
                ph: String(f.ph || ''),
                rows: Number(f.rows) || 2,
                fullWidth: !!f.fullWidth,
              })),
          }))
        if (cleaned.length) return cleaned
      }
    }
  } catch {}
  return cloneLabSchemaPreset('default')
}
function saveLabSchema() {
  try {
    localStorage.setItem(LAB_SCHEMA_KEY, JSON.stringify(labSchema))
  } catch {}
}
let labSchema = loadLabSchema()
let labFieldEditMode = false

function allLabSchemaFields() {
  const out = []
  for (const sec of labSchema) {
    for (const f of sec.fields) out.push({ ...f, secId: sec.id, secTitle: sec.title })
  }
  return out
}

const KNOWN_CELL_LINES = [
  [/\bHEK\s*-?\s*293FT\b/i, 'HEK293FT'],
  [/\b293FT\b/i, 'HEK293FT'],
  [/\bHEK\s*-?\s*293T\b/i, 'HEK293T'],
  [/\b293T\b/i, 'HEK293T'],
  [/\bHEK\s*-?\s*293A\b/i, 'HEK293A'],
  [/\b293A\b/i, 'HEK293A'],
  [/\bHEK\s*-?\s*293\b/i, 'HEK293'],
  [/\biBMDMs?\b/i, 'iBMDM'],
  [/\bBMDMs?\b/i, 'BMDM'],
  [/\bTHP\s*-?\s*1\b/i, 'THP-1'],
  [/\bHeLa\b/i, 'HeLa'],
  [/\bA549\b/i, 'A549'],
  [/\bRAW\s*264\.?7\b/i, 'RAW264.7'],
  [/\bU2OS\b/i, 'U2OS'],
  [/\bMCF\s*-?\s*7\b/i, 'MCF-7'],
  [/\bHepG2\b/i, 'HepG2'],
  [/\bHuh\s*-?\s*7\b/i, 'Huh7'],
  [/\bJurkat\b/i, 'Jurkat'],
  [/\bMEFs?\b/i, 'MEF'],
  [/\bNIH\s*-?\s*3T3\b/i, 'NIH3T3'],
  [/\b3T3\b/i, 'NIH3T3'],
  [/\bSH\s*-?\s*SY5Y\b/i, 'SH-SY5Y'],
  [/\bPC\s*-?\s*12\b/i, 'PC12'],
  [/\bCaco\s*-?\s*2\b/i, 'Caco-2'],
  [/\bHCT\s*-?\s*116\b/i, 'HCT116'],
  [/\bK562\b/i, 'K562'],
  [/\bCHO\b/i, 'CHO'],
  [/\bVero\b/i, 'Vero'],
  [/\bCOS\s*-?\s*7\b/i, 'COS-7'],
  [/\bBV\s*-?\s*2\b/i, 'BV2'],
  [/\bJ774A\.?1\b/i, 'J774A.1'],
  [/\bL929\b/i, 'L929'],
  [/\bMDCK\b/i, 'MDCK'],
  [/\bHL\s*-?\s*60\b/i, 'HL-60'],
  [/\bU937\b/i, 'U937'],
  [/\bHaCaT\b/i, 'HaCaT'],
  [/\bHUVEC\b/i, 'HUVEC'],
  [/\bMDA\s*-?\s*MB\s*-?\s*231\b/i, 'MDA-MB-231'],
  [/\bB16(?:F10)?\b/i, 'B16'],
  [/\b4T1\b/i, '4T1'],
  [/\bCT26\b/i, 'CT26'],
  [/\bMC38\b/i, 'MC38'],
]

function guessCellLineFromFolder(folderName) {
  const txt = String(folderName || '').trim()
  if (!txt) return ''
  const found = []
  for (const [re, canon] of KNOWN_CELL_LINES) {
    if (re.test(txt) && !found.includes(canon)) {
      if (canon === 'BMDM' && found.includes('iBMDM')) continue
      if (canon === 'HEK293' && found.some((x) => x.startsWith('HEK293'))) continue
      found.push(canon)
    }
  }
  return found.join(' / ')
}

function cloneDefaultMarkerPresets() {
  const out = {}
  for (const [k, vals] of Object.entries(MARKER_PRESETS)) out[k] = [...vals]
  return out
}

function sanitizeMarkerPresets(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return cloneDefaultMarkerPresets()
  const out = {}
  for (const [k, vals] of Object.entries(raw)) {
    const name = String(k || '').trim()
    if (!name) continue
    const arr = Array.isArray(vals)
      ? Array.from(
          new Set(
            vals
              .map((n) => Number(n))
              .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000)
              .map((n) => Math.round(n * 10) / 10),
          ),
        ).sort((a, b) => b - a)
      : []
    out[name] = arr
  }
  return Object.keys(out).length ? out : cloneDefaultMarkerPresets()
}

function resolveDefaultMarkerPreset(presets, preferred) {
  if (preferred && Object.prototype.hasOwnProperty.call(presets, preferred)) return preferred
  const keys = Object.keys(presets)
  return keys[0] || 'GenStar M221'
}

function resolveDefaultMarkerPickKda(presets, presetName, preferred) {
  const vals = presets[presetName] || []
  const n = Number(preferred)
  if (Number.isFinite(n) && n > 0 && n <= 2000) {
    if (!vals.length || vals.includes(n)) return n
  }
  return vals.length ? vals[0] : 45
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const markerPresets = sanitizeMarkerPresets(parsed.markerPresets)
      const markerPreset = resolveDefaultMarkerPreset(markerPresets, parsed.markerPreset)
      const markerPickKda = resolveDefaultMarkerPickKda(markerPresets, markerPreset, parsed.markerPickKda)
      const validSide = ['all', 'left', 'right', 'middle'].includes(parsed.markerRefSide)
        ? parsed.markerRefSide
        : 'all'
      const validNudge = [1, 2, 5, 10].includes(Number(parsed.nudgeStep)) ? Number(parsed.nudgeStep) : 1
      return {
        groups:
          Array.isArray(parsed.groups) && parsed.groups.length
            ? Array.from(new Set(parsed.groups.filter((g) => typeof g === 'string' && g.trim())))
            : [...DEFAULT_GROUPS],
        groupMap:
          parsed.groupMap && typeof parsed.groupMap === 'object'
            ? { ...DEFAULT_GROUP_MAP, ...parsed.groupMap }
            : { ...DEFAULT_GROUP_MAP },
        proteinMap:
          parsed.proteinMap && typeof parsed.proteinMap === 'object'
            ? { ...DEFAULT_PROTEIN_MAP, ...parsed.proteinMap }
            : { ...DEFAULT_PROTEIN_MAP },
        ignoreTags: Array.isArray(parsed.ignoreTags)
          ? Array.from(new Set(parsed.ignoreTags.map((x) => String(x || '').trim()).filter(Boolean)))
          : [],
        autoNormalize: parsed.autoNormalize !== false,
        palette: COLOR_PALETTES[parsed.palette] ? parsed.palette : 'okabe',
        dotSyncColor: parsed.dotSyncColor !== false,
        markerPresets,
        markerPreset,
        markerPickKda,
        markerRefSide: validSide,
        nudgeStep: validNudge,
        cropWheelZoom: !!parsed.cropWheelZoom,
      }
    }
  } catch {}
  const markerPresets = cloneDefaultMarkerPresets()
  const markerPreset = resolveDefaultMarkerPreset(markerPresets, 'GenStar M221')
  return {
    groups: [...DEFAULT_GROUPS],
    groupMap: { ...DEFAULT_GROUP_MAP },
    proteinMap: { ...DEFAULT_PROTEIN_MAP },
    ignoreTags: [],
    autoNormalize: true,
    palette: 'okabe',
    dotSyncColor: true,
    markerPresets,
    markerPreset,
    markerPickKda: resolveDefaultMarkerPickKda(markerPresets, markerPreset, 45),
    markerRefSide: 'all',
    nudgeStep: 1,
    cropWheelZoom: false,
  }
}

let prefs = loadPrefs()

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {}
}

function normalizeAntibodyRecord(item = {}) {
  const out = {}
  if (item && typeof item === 'object') {
    for (const [k, v] of Object.entries(item)) {
      if (typeof v === 'string' || typeof v === 'number') out[k] = String(v).trim()
    }
  }
  return {
    ...out,
    id: item.id || 'ab-' + crypto.randomUUID(),
    protein: String(item.protein || '').trim(),
    brand: String(item.brand || '').trim(),
    catalog: String(item.catalog || '').trim(),
    host: String(item.host || '').trim(),
    reactivity: String(item.reactivity || '').trim(),
    clone: String(item.clone || '').trim(),
    dilution: String(item.dilution || '').trim(),
    diluent: String(item.diluent || '').trim(),
    mw: String(item.mw || '').trim(),
    location: String(item.location || '').trim(),
    url: String(item.url || '').trim(),
    notes: String(item.notes || '').trim(),
  }
}

const AB_COLS_KEY = 'gelfig_ab_cols_v1'
const DEFAULT_AB_COLS = [
  { key: 'protein', label: '目标蛋白*', ph: '蛋白*', w: 108, required: true },
  { key: 'brand', label: '品牌', ph: '品牌', w: 96 },
  { key: 'catalog', label: '货号', ph: '货号', w: 100 },
  { key: 'host', label: '宿主种属', ph: '宿主', w: 82 },
  { key: 'reactivity', label: '反应种属', ph: '反应种属', w: 96 },
  { key: 'mw', label: '分子量(kDa)', ph: 'kDa', w: 96 },
  { key: 'dilution', label: '稀释比', ph: '稀释比', w: 84 },
  { key: 'location', label: '存放位置', ph: '存放位置', w: 96 },
  { key: 'url', label: '官网链接', ph: '官网链接', w: 110 },
  { key: 'notes', label: '备注', ph: '备注', w: 110 },
]

function loadAbCols() {
  try {
    const raw = localStorage.getItem(AB_COLS_KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr) && arr.length) {
        const clean = arr
          .filter((c) => c && typeof c.key === 'string' && c.key.trim() && typeof c.label === 'string' && c.label.trim())
          .map((c) => ({
            key: c.key.trim(),
            label: c.label.trim(),
            ph: String(c.ph || c.label).trim(),
            w: Number(c.w) > 48 ? Number(c.w) : 96,
            required: c.key.trim() === 'protein',
          }))
        if (!clean.some((c) => c.key === 'protein')) clean.unshift({ ...DEFAULT_AB_COLS[0] })
        return clean
      }
    }
  } catch {}
  return DEFAULT_AB_COLS.map((c) => ({ ...c }))
}

let abCols = loadAbCols()

function saveAbCols() {
  try {
    localStorage.setItem(AB_COLS_KEY, JSON.stringify(abCols))
  } catch {}
}

function loadAntibodies() {
  try {
    const raw = localStorage.getItem(AB_KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) return arr.map(normalizeAntibodyRecord)
    }
  } catch {}
  return []
}

let antibodies = loadAntibodies()

function saveAntibodies() {
  try {
    localStorage.setItem(AB_KEY, JSON.stringify(antibodies))
  } catch {}
}

function loadLabTemplates() {
  try {
    const raw = localStorage.getItem(LAB_TPL_KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) return arr
    }
  } catch {}
  return []
}

let labTemplates = loadLabTemplates()

function saveLabTemplates() {
  try {
    localStorage.setItem(LAB_TPL_KEY, JSON.stringify(labTemplates))
  } catch {}
}

function rememberGroup(g) {
  const val = String(g || '').trim()
  if (!val) return
  if (!prefs.groups.includes(val)) {
    prefs.groups.unshift(val)
    if (prefs.groups.length > 36) prefs.groups.pop()
    savePrefs()
  }
}

const icons = {
  undo: 'M9 5L3 11l6 6M3 11h11q6 0 6 7',
  redo: 'M15 5l6 6-6 6M21 11H10q-6 0-6 7',
  moon: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
  export: 'M12 3v12M7 8l5-5 5 5M4 14v6h16v-6',
  x: 'M5 5l14 14M19 5L5 19',
  arr: 'M5 12h14m-6-6 6 6-6 6',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  file: 'M3 6h7l2 2h9v12H3zM4 3h7l2 2h6',
  add: 'M5 12h14M12 5v14',
  sub: 'M5 12h14',
  max: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  table: 'M3 4h18v16H3zM3 10h18M9 4v16',
  layers: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  sliders: 'M3 7h5m4 0h9M3 17h9m4 0h5M8 5h4v4H8zM12 15h4v4h-4z',
  grip: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
  note: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3',
  chart: 'M4 20h16M7 16v-5M12 16V8M17 16v-8',
  archive: 'M3 6h18v4H3zM5 10v10h14V10M10 14h4',
  book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5zM8 7h8M8 11h6',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
}
const ic = (k, w = 16) =>
    '<svg width="' +
    w +
    '" height="' +
    w +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    icons[k] +
    '"/></svg>',
  btn = (a, v, c = '', title = '', dis = false) =>
    '<button data-act="' +
    a +
    '" class="' +
    c +
    '" ' +
    (dis ? 'disabled' : '') +
    (title ? ' title="' + title + '" aria-label="' + title + '"' : '') +
    '>' +
    v +
    '</button>',
  icon = (a, k, title, dis = false) => btn(a, ic(k), 'ico', title, dis),
  tag = (v, c = '') => '<span class="tag ' + c + '">' + v + '</span>',
  row = (v) => '<div class="row">' + v + '</div>',
  secChevSvg =
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.25L6 7.75L9.5 4.25"/></svg>',
  secToggleAllBtn = () =>
    '<button type="button" data-act="toggleallsec" class="sec-all-btn" title="一键收起或展开右侧全部功能区">全收起</button>',
  sec = (v, b, attr = '') => {
    const toolM = String(attr || '').match(/data-panel-tool="([^"]+)"/)
    const plainKey = toolM
      ? 'tool-' + toolM[1]
      : 'sec-' + String(v || '').replace(/<[^>]+>/g, '').replace(/[\s:]+/g, '').slice(0, 24)
    const isCol = collapsedSecs.has(plainKey)
    return (
      '<div class="section sec-collapsible' +
      (isCol ? ' is-collapsed' : '') +
      '" data-sec-key="' +
      esc(plainKey) +
      '"' +
      attr +
      '><div class="lineup sec-head" data-act="togglesec:' +
      esc(plainKey) +
      '" title="点击展开或收起此功能区"><div class="sec-title-wrap">' +
      v +
      '</div><span class="sec-chev" aria-hidden="true">' +
      secChevSvg +
      '</span></div><div class="sec-body"><div class="sec-body-inner">' +
      b +
      '</div></div></div>'
    )
  },
  field = (v, b) => '<div class="field"><span>' + v + '</span>' + b + '</div>',
  line = '<div class="divider"></div>'

const defaults = {
  font: 'Arial',
  size: 7,
  width: 48,
  side: '右侧',
  gap: 0.6,
  groupgap: 1.5,
  border: true,
  frame: 0.35,
  kda: true,
  preset: 'Classic',
  cellLinePos: 'top',
  cellLineSize: 0,
  cellLineBold: true,
  cellLineItalic: false,
  labelAlign: 'right',
  letterCase: 'upper',
}

const LAST_PRESET_KEY = 'gelfig_last_preset_v1'
const LAYOUT_PRESET_MAP = {
  Nature: { font: 'Arial', size: 7, gap: 0.5, groupgap: 1.4, border: true, frame: 0.35, letterCase: 'lower' },
  Cell: { font: 'Arial', size: 7, gap: 0.6, groupgap: 1.5, border: true, frame: 0.4, letterCase: 'upper' },
  Science: { font: 'Helvetica', size: 7, gap: 0.5, groupgap: 1.4, border: true, frame: 0.35, letterCase: 'upper' },
  Classic: { font: 'Arial', size: 7, gap: 0.6, groupgap: 1.5, border: true, frame: 0.35, letterCase: 'upper' },
  Compact: { font: 'Arial', size: 7, gap: 0.3, groupgap: 1, border: true, frame: 0.35, letterCase: 'upper' },
  Minimal: { font: 'Arial', size: 7, gap: 0.6, groupgap: 1.5, border: false, frame: 0.35, letterCase: 'upper' },
}
function getSavedLayoutPreset() {
  try {
    const v = localStorage.getItem(LAST_PRESET_KEY)
    if (v && LAYOUT_PRESET_MAP[v]) return v
  } catch {}
  return 'Classic'
}

function richTextToHtml(str) {
  const runs = parseRichText(str || '')
  if (!runs.length) return ''
  return runs
    .map((r) => {
      let t = esc(r.text)
      if (r.italic) t = '<i>' + t + '</i>'
      if (r.sup) t = '<sup>' + t + '</sup>'
      if (r.sub) t = '<sub>' + t + '</sub>'
      return t
    })
    .join('')
}
const fonts = ['Arial', 'Helvetica', 'Calibri', 'Times New Roman']

function makeCondRow({
  title = '',
  titleColor = '',
  cells = [],
  colors = [],
  merge = false,
  line = 'none',
  angle = 0,
  kind = 'text',
} = {}) {
  return { title, titleColor, cells: [...cells], colors: [...colors], merge, line, angle, kind }
}

function normalizeAppCond(c) {
  if (!c) return makeCondRow()
  const legacySpan = Boolean(c.span || c.group)
  const angle = c.angle === 90 ? 90 : c.angle === 45 ? 45 : 0
  return {
    title: String(c.title ?? c.name ?? ''),
    titleColor: String(c.titleColor ?? ''),
    cells: Array.isArray(c.cells) ? [...c.cells] : Array.isArray(c.values) ? [...c.values] : [],
    colors: Array.isArray(c.colors) ? [...c.colors] : [],
    noLineCells: Array.isArray(c.noLineCells) ? [...c.noLineCells] : [],
    merge: c.merge !== undefined ? Boolean(c.merge) : legacySpan,
    line: ['none', 'rule', 'bracket'].includes(c.line) ? c.line : legacySpan ? 'rule' : 'none',
    angle,
    kind: ['text', 'dots', 'wedge-inc', 'wedge-dec', 'scale'].includes(c.kind) ? c.kind : 'text',
  }
}

function nextPanelLetter(list) {
  const used = new Set((list || []).map((p) => String(p.letter || '').toUpperCase()))
  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(65 + i)
    if (!used.has(ch)) return ch
  }
  return 'P' + ((list || []).length + 1)
}

function makePanel(name = 'Panel A', letter = 'A') {
  const savedPreset = getSavedLayoutPreset()
  return {
    id: 'panel-' + crypto.randomUUID(),
    name,
    letter,
    showLetter: false,
    cellLine: '',
    cellLinePos: 'top',
    cellLineSize: 0,
    cellLineBold: true,
    cellLineItalic: false,
    labelAlign: 'right',
    laneNumbers: false,
    showQuant: false,
    quantRefRowId: '',
    quantFoldLane: 0,
    quantStartVols: [],
    loadingControlFileId: '',
    laneCountLocked: false,
    laneCountSource: '',
    trashedFamilies: [],
    fileIds: [],
    sourceFolder: '',
    parentFolder: '',
    lastProjectFileName: '',
    annotations: [],
    labNotes: { ...defaultLabNotes(), date: todayISO() },
    ...defaults,
    ...(LAYOUT_PRESET_MAP[savedPreset] || {}),
    preset: savedPreset,
    count: 6,
    sortMode: 'auto_kda_desc',
    rows: [],
    conditions: [
      makeCondRow({ title: '', merge: true, line: 'rule' }),
      makeCondRow({ title: '', merge: false, line: 'none' }),
    ],
  }
}

let panels = [makePanel('Panel A', 'A')],
  activePanelId = panels[0].id,
  s = panels[0],
  files = [],
  issues = [],
  mode = 0,
  libFilter = 'all',
  libFilterExplicit = false,
  libQuery = '',
  reviewFullFrame = false,
  symbolPopoverOpen = false,
  quantRowId = null,
  quantLoadVol = 10,
  quantHiLo = false,
  autoLevelEnabled = (() => {
    try {
      return localStorage.getItem('gelfig_auto_level_v1') !== '0'
    } catch {
      return true
    }
  })(),
  quantResults = new Map(),
  abSearch = '',
  pendingProjectData = null,
  pendingProjectMissing = [],
  _savedExpPrefs = (() => {
    try {
      return JSON.parse(localStorage.getItem('gelfig_export_prefs') || '{}') || {}
    } catch {
      return {}
    }
  })(),
  natureIncludeAppendix = Boolean(_savedExpPrefs.natureIncludeAppendix),
  natureShowExposure = Boolean(_savedExpPrefs.natureShowExposure),
  natureFigureLabel = '',
  exportDpi = _savedExpPrefs.dpi === 300 ? 300 : 600,
  exportTransparent = Boolean(_savedExpPrefs.transparent),
  memHintDismissed = false,
  exportCoSaveJson = _savedExpPrefs.coSaveJson !== false,
  exportUseSubfolder = true,
  exportOverwriteJson = _savedExpPrefs.overwriteJson !== false,
  exportProjectScope = _savedExpPrefs.projectScope === 'all' ? 'all' : 'current',
  exportDirHandle = null,
  importedDirHandle = null,
  panelDirHandles = new Map(),
  collapsedSecs = new Set(),
  exportCustomPrefix = '',
  lastExportArtifact = null,
  lastComposeTap = { key: '', time: 0 },
  archiveProjectFilter = (typeof localStorage !== 'undefined' && localStorage.getItem('gelfig_archive_last_proj_v1')) || 'ALL',
  archiveSectionFilter = 'ALL',
  archiveStatusFilter = 'ALL',
  archiveProteinFilter = '',
  archiveSearch = '',
  archiveViewMode = 'grid',
  archiveCache = [],
  archiveTree = loadArchiveProjectTree(),
  archiveSelectedIds = new Set(),
  quantChartOpen = true,
  quantLoadOpen = true,
  quantCardsOrder = (typeof localStorage !== 'undefined' && localStorage.getItem('gelfig_quant_order')) || 'chart-first',
  composeQuantListOpen = false,
  labChipEditMode = false,
  libCollapsed = new Set(),
  cropWheelZoom = !!prefs.cropWheelZoom,
  cropExpandSide = null,
  cropLayout = (typeof localStorage !== 'undefined' && localStorage.getItem('gelfig_crop_layout')) || 'side',
  spliceApplyAll = true,
  spaceHeld = false,
  cropPanDrag = null,
  stagePanDrag = null,
  hasUnsavedChanges = false,
  bgRenderGen = 0,
  syntaxPopOpen = false,
  colResizeDrag = null,
  draft = null,
  selId = null,
  zoom = 1,
  focus = false,
  matrix = true,
  busy = false,
  history = [],
  future = [],
  timer,
  observer,
  drag = null,
  quantDrag = null,
  layerDragId = null,
  groupDragBlock = null,
  condDragIdx = null,
  cellSel = null,
  cellDragging = false,
  lastFocusedTextInput = null,
  canvasRowDrag = null,
  composeBandDrag = null,
  composeNoteDrag = null,
  lastExportedProjectHash = '',
  composeAnnDrag = null,
  selAnnId = null,
  lastScene = null,
  pendingImport = null,
  customPresets = prefs.markerPresets

const cache = new Map(),
  active = new Map(),
  familyParams = new Map()
const get = (id) => files.find((f) => f.id === id)

function syncActivePanel() {
  const found = panels.find((p) => p.id === activePanelId)
  if (found) {
    s = found
  } else {
    if (!panels.length) panels = [makePanel('Panel A', 'A')]
    activePanelId = panels[0].id
    s = panels[0]
  }
}

function panelFiles() {
  if (!Array.isArray(s.fileIds) || !s.fileIds.length) {
    return panels.length === 1 ? files : []
  }
  const set = new Set(s.fileIds)
  return files.filter((f) => set.has(f.id))
}

function panelRaws() {
  return panelFiles().filter((f) => !f.merge)
}

function selectedIndex() {
  if (!s.rows.length) return -1
  const idx = s.rows.findIndex((r) => r.id === selId)
  if (idx >= 0) return idx
  selId = s.rows[0].id
  return 0
}

function saveExportPrefs() {
  try {
    localStorage.setItem(
      'gelfig_export_prefs',
      JSON.stringify({
        dpi: exportDpi,
        transparent: exportTransparent,
        coSaveJson: exportCoSaveJson,
        overwriteJson: exportOverwriteJson,
        projectScope: exportProjectScope,
        natureShowExposure,
        natureIncludeAppendix,
      }),
    )
  } catch {}
}

const DIR_HANDLE_DB = 'gelfig-dir-handles'
function openDirHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    const req = indexedDB.open(DIR_HANDLE_DB, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('handles')) req.result.createObjectStore('handles')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function persistDirHandle(key, handle) {
  if (!handle) return
  try {
    const db = await openDirHandleDb()
    if (!db) return
    const tx = db.transaction('handles', 'readwrite')
    tx.objectStore('handles').put(handle, key)
  } catch {}
}
async function restoreDirHandles() {
  try {
    const db = await openDirHandleDb()
    if (!db) return
    const allEntries = await new Promise((resolve) => {
      const tx = db.transaction('handles', 'readonly')
      const store = tx.objectStore('handles')
      const keysReq = store.getAllKeys()
      const valsReq = store.getAll()
      tx.oncomplete = () => resolve([keysReq.result || [], valsReq.result || []])
      tx.onerror = () => resolve([[], []])
    })
    const [keys, vals] = allEntries
    keys.forEach((k, idx) => {
      const h = vals[idx]
      if (!h) return
      if (k === 'src' && !importedDirHandle) importedDirHandle = h
      else if (k === 'export' && !exportDirHandle) exportDirHandle = h
      else if (typeof k === 'string' && k.startsWith('panel:')) {
        const pid = k.slice(6)
        if (pid && !panelDirHandles.has(pid)) panelDirHandles.set(pid, h)
      }
    })
  } catch {}
}
restoreDirHandles()

function saveAutosave() {
  try {
    const hasData = panels.some((p) => p.rows.length)
    if (hasData) {
      localStorage.setItem(AUTOSAVE_KEY, project())
      hasUnsavedChanges = true
    } else {
      localStorage.removeItem(AUTOSAVE_KEY)
      hasUnsavedChanges = false
    }
  } catch {}
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (!hasUnsavedChanges) return
    e.preventDefault()
    e.returnValue = ''
  })
}

function getAutosaveInfo() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    const pList =
      data?.format === 'GelFig/4' || data?.format === 'GelFig/3'
        ? data.panels
        : data?.panel
          ? [data.panel]
          : []
    if (!pList.some((p) => p?.rows?.length)) return null
    return data
  } catch {
    return null
  }
}

function canRestoreAutosave(data) {
  if (!data || !files.length) return false
  const pList =
    data.format === 'GelFig/4' || data.format === 'GelFig/3'
      ? data.panels
      : data.panel
        ? [data.panel]
        : []
  let totalRows = 0
  for (const p of pList) {
    for (const r of p.rows || []) {
      totalRows++
      try {
        const [, name, hash] = JSON.parse(r.raw)
        if (!files.some((f) => !f.merge && f.hash === hash && f.file.name === name)) return false
      } catch {
        return false
      }
    }
  }
  return totalRows > 0
}

const saveState = () => {
  history.push(JSON.stringify({ panels, activePanelId, selId }))
  if (history.length > 60) history.shift()
  future = []
}

function pushDraftUndo() {
  if (!draft) return
  draft.undoStack.push(
    JSON.stringify({
      box: draft.box,
      boxSource: draft.boxSource,
      exclusions: draft.exclusions,
      markers: draft.markers,
      bands: draft.bands,
      leveling: draft.leveling,
      adjust: draft.adjust,
    }),
  )
  if (draft.undoStack.length > 40) draft.undoStack.shift()
}

function toast(t, actions = null) {
  clearTimeout(timer)
  const el = $('#toast')
  if (!el) return
  if (actions && actions.length) {
    el.classList.add('has-actions')
    el.innerHTML =
      '<span>' +
      esc(t) +
      '</span>' +
      actions
        .map(
          (act) =>
            '<button type="button" class="toast-act" data-act="' + esc(act.act) + '">' + esc(act.label) + '</button>',
        )
        .join('')
    if (!busy)
      timer = setTimeout(() => {
        el.classList.remove('has-actions')
        el.textContent = ''
      }, 7500)
    return
  }
  el.classList.remove('has-actions')
  el.textContent = t
  if (!busy) timer = setTimeout(() => (el.textContent = ''), 4200)
}

async function task(fn) {
  if (busy) return
  busy = true
  $('#shell').inert = true
  $('header').inert = true
  let message = ''
  try {
    message = await fn()
  } catch (err) {
    console.error(err)
    message = err.message || '操作失败'
  } finally {
    busy = false
    $('#shell').inert = false
    $('header').inert = false
    if (message && typeof message === 'object' && message.text) {
      toast(message.text, message.actions || null)
    } else {
      toast(message || '')
    }
  }
}

async function runBg(fn) {
  const gen = ++bgRenderGen
  try {
    await fn(() => gen !== bgRenderGen)
  } catch (err) {
    console.error(err)
  }
}

async function load(f) {
  if (!active.has(f.id)) {
    const buf = await f.file.arrayBuffer()
    if ((await digest(buf)) !== f.hash) throw Error('文件已变化，请重新导入')
    if (active.size >= 4) active.delete(active.keys().next().value)
    active.set(f.id, decode(buf))
  }
  return active.get(f.id)
}

async function entries(dt, preHandlesPromise = null) {
  const out = []
  const skipped = []
  const isFileProto = location.protocol === 'file:'
  const dtItems = Array.from(dt.items || [])

  // Attempt File System Access API first (handles MUST be requested synchronously in drop event)
  let handles = []
  if (preHandlesPromise) {
    handles = (await preHandlesPromise).filter(Boolean)
  } else if (dtItems.some((it) => typeof it.getAsFileSystemHandle === 'function')) {
    const proms = dtItems
      .filter((it) => it.kind === 'file' && typeof it.getAsFileSystemHandle === 'function')
      .map((it) => Promise.resolve(it.getAsFileSystemHandle()).catch(() => null))
    handles = (await Promise.all(proms)).filter(Boolean)
  }
  if (handles.length) {
    const subHandles = new Map()
    async function walkHandle(h, path, depth = 0) {
      if (h.kind === 'file') {
        if (h.name.startsWith('._') || !/\.(tiff?|gel\.json)$/i.test(h.name)) return
        try {
          const file = await h.getFile()
          out.push({ file, path })
        } catch {
          skipped.push(path + h.name + ' · 读取失败，请改用「导入文件夹」按钮')
        }
        return
      }
      if (h.kind === 'directory') {
        if (!path && !importedDirHandle) importedDirHandle = h
        if (depth <= 1) subHandles.set(h.name, h)
        try {
          for await (const [, child] of h.entries()) {
            await walkHandle(child, path + h.name + '/', depth + 1)
          }
        } catch {
          skipped.push(
            path +
              h.name +
              '/ · ' +
              (isFileProto
                ? '本地 file:// 网页被浏览器沙箱限制拖拽读取文件夹，请点击「导入文件夹」按钮'
                : '目录读取受限，请改用「导入文件夹」按钮'),
          )
        }
      }
    }
    const droppedRootDir = handles.find((h) => h && h.kind === 'directory') || null
    if (droppedRootDir) importedDirHandle = droppedRootDir
    for (const h of handles) await walkHandle(h, '', 0)
    if (out.length || skipped.length) {
      return { items: out, skipped, isFileProto, dirHandle: droppedRootDir, subHandles }
    }
  }

  const roots = dtItems.map((i) => i.webkitGetAsEntry?.()).filter(Boolean)
  if (!roots.length) {
    return {
      items: Array.from(dt.files || []).map((file) => ({ file, path: '' })),
      skipped,
      isFileProto,
    }
  }
  async function walk(e, path) {
    if (e.isFile) {
      if (e.name.startsWith('._') || !/\.(tiff?|gel\.json)$/i.test(e.name)) return
      try {
        const file = await new Promise((ok, no) => e.file(ok, no))
        out.push({ file, path })
      } catch {
        skipped.push(
          path +
            e.name +
            ' · ' +
            (isFileProto
              ? '本地 file:// 协议受浏览器安全沙箱限制，请点击「导入文件夹」按钮'
              : '拖拽读取失败，请改用「导入文件夹」按钮'),
        )
      }
      return
    }
    if (e.isDirectory) {
      const reader = e.createReader()
      while (true) {
        let batch
        try {
          batch = await new Promise((ok, no) => reader.readEntries(ok, no))
        } catch {
          skipped.push(
            path +
              e.name +
              '/ · ' +
              (isFileProto
                ? '当前通过本地 file:// 打开，浏览器禁止拖拽遍历文件夹（与文件夹名无关），请点击「导入文件夹」按钮'
                : '目录读取受限，请改用「导入文件夹」按钮'),
          )
          break
        }
        if (!batch.length) break
        for (const child of batch) await walk(child, path + e.name + '/')
      }
    }
  }
  for (const e of roots) await walk(e, '')
  return { items: out, skipped, isFileProto }
}

function guessFolderName(list) {
  const paths = list.map((x) => x.path).filter(Boolean)
  if (!paths.length) return ''
  const firstRoot = paths[0].split('/')[0]
  if (firstRoot && paths.every((p) => p.startsWith(firstRoot + '/'))) {
    return firstRoot.slice(0, 80)
  }
  return ''
}

const isInExportDir = (p) => /(^|\/)GelFig_Export(\/|$)/i.test(p || '')

function splitByImmediateSubfolder(list) {
  // Check if dragged/selected items come from a parent folder containing >= 2 immediate subfolders with TIFFs
  const byRoot = new Map()
  for (const item of list) {
    const parts = (item.path || '').split('/').filter(Boolean)
    if (parts.length < 2) continue
    const root = parts[0]
    const sub = parts[1]
    if (sub === 'GelFig_Export') continue
    if (!byRoot.has(root)) byRoot.set(root, new Map())
    const subMap = byRoot.get(root)
    if (!subMap.has(sub)) subMap.set(sub, [])
    subMap.get(sub).push(item)
  }
  if (byRoot.size !== 1) return null
  const [[rootName, subMap]] = Array.from(byRoot.entries())
  const validSubs = Array.from(subMap.entries()).filter(([, items]) =>
    items.some(({ file: f, path }) => /\.tiff?$/i.test(f.name) && !f.name.startsWith('._') && !isInExportDir(path)),
  )
  if (validSubs.length < 2) return null
  const rootProjects = list.filter((e) => {
    const parts = (e.path || '').split('/').filter(Boolean)
    return (
      (parts.length === 1 || (parts.length === 2 && parts[1] === 'GelFig_Export')) &&
      /\.gel\.json$/i.test(e.file.name)
    )
  })
  return { rootName, subs: validSubs, rootProjects }
}

async function handleIncomingFiles(list, skipped = [], isFileProto = false) {
  const inputs = list.filter(({ file: f, path }) => /\.tiff?$/i.test(f.name) && !f.name.startsWith('._') && !isInExportDir(path))
  const projects = list.filter((e) => /\.gel\.json$/i.test(e.file.name))
  // Multi-subfolder batch import: 1 parent folder -> N subfolders -> auto-create N Panels
  const multi = splitByImmediateSubfolder(list)
  if (multi) {
    saveState()
    let totalAdded = 0
    let restoredCount = 0
    const batchIssues = []
    const createdPanels = []
    const sortedSubs = [...multi.subs].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
    for (let idx = 0; idx < sortedSubs.length; idx++) {
      const [subName, subItems] = sortedSubs[idx]
      const reuseInitial = idx === 0 && panels.length === 1 && !s.fileIds.length && !s.rows.length
      let targetPanel
      if (reuseInitial) {
        s.name = subName
        s.sourceFolder = subName
        s.parentFolder = multi.rootName
        targetPanel = s
      } else {
        const letCh = nextPanelLetter(panels)
        targetPanel = makePanel(subName, letCh)
        targetPanel.sourceFolder = subName
        targetPanel.parentFolder = multi.rootName
        panels.push(targetPanel)
        activePanelId = targetPanel.id
        syncActivePanel()
      }
      createdPanels.push({ panel: targetPanel, subName, subItems })
      const subTiffs = subItems.filter(({ file: f, path }) => /\.tiff?$/i.test(f.name) && !f.name.startsWith('._') && !isInExportDir(path))
      const beforeIssues = batchIssues.length
      await ingest(subTiffs, [], false, '', '', isFileProto, true, batchIssues)
      totalAdded += Math.max(0, subTiffs.length - (batchIssues.length - beforeIssues))
    }
    // Priority 1: Root folder .gel.json restores all Panels at once
    if (multi.rootProjects.length) {
      const latest = [...multi.rootProjects].sort((a, b) => (b.file.lastModified || 0) - (a.file.lastModified || 0))[0]
      if (latest.file.size <= 8000000) {
        const data = JSON.parse(await latest.file.text())
        await restore(data)
        for (const p of panels) {
          if (!p.parentFolder) p.parentFolder = multi.rootName
          p.lastProjectFileName = latest.file.name
        }
        render()
        if (batchIssues.length) showImportIssuesDialog(batchIssues, totalAdded)
        return (
          '已识别 ' +
          sortedSubs.length +
          ' 个子文件夹并自动恢复总工程（' +
          latest.file.name +
          '）' +
          (batchIssues.length ? ' · ' + batchIssues.length + ' 张未读入' : '')
        )
      }
    }
    // Priority 2: Per-subfolder .gel.json restores each matching Panel
    for (const { panel, subItems } of createdPanels) {
      const subProjs = subItems.filter((e) => /\.gel\.json$/i.test(e.file.name))
      if (!subProjs.length) continue
      const latest = [...subProjs].sort((a, b) => (b.file.lastModified || 0) - (a.file.lastModified || 0))[0]
      if (latest.file.size > 8000000) continue
      try {
        const data = JSON.parse(await latest.file.text())
        const ok = await restoreIntoSinglePanel(panel, data, latest.file.name)
        if (ok) restoredCount++
      } catch {}
    }
    activePanelId = createdPanels[0].panel.id
    syncActivePanel()
    mode = 0
    draft = null
    saveAutosave()
    render()
    if (batchIssues.length) showImportIssuesDialog(batchIssues, totalAdded)
    return (
      '已按子文件夹自动创建 ' +
      sortedSubs.length +
      ' 个 Panel（共 ' +
      totalAdded +
      ' 张 TIFF）' +
      (restoredCount ? '，并自动恢复了 ' + restoredCount + ' 个子工程' : '') +
      (batchIssues.length ? ' · ' + batchIssues.length + ' 张未读入' : '')
    )
  }
  const hasExisting = panels.some((p) => p.fileIds.length > 0 || p.rows.length > 0)
  if (hasExisting && (inputs.length > 0 || projects.length > 0)) {
    const folderName = guessFolderName(inputs.length ? inputs : projects)
    const nextLet = nextPanelLetter(panels)
    const suggestedName = folderName || 'Panel ' + nextLet
    const sortedProj = [...projects].sort((a, b) => (b.file.lastModified || 0) - (a.file.lastModified || 0))
    const latestProjName = sortedProj[0]?.file?.name || ''
    const isSameSourceFolder = Boolean(folderName && s.sourceFolder && folderName === s.sourceFolder)
    const existingNames = new Set(panelFiles().map((f) => f.file.name))
    const newTiffCount = inputs.filter(({ file: f }) => !existingNames.has(f.name)).length
    pendingImport = { list, skipped, suggestedName, nextLet, folderName, isFileProto, hasProjects: projects.length > 0 }
    const incomingDesc = [
      inputs.length ? '<b>' + inputs.length + ' 张 TIFF</b>' : '',
      projects.length ? '<b>' + projects.length + ' 个工程文件</b>' + (latestProjName ? '（' + esc(latestProjName) + '）' : '') : '',
    ]
      .filter(Boolean)
      .join(' 与 ')
    const sameFolderHint = isSameSourceFolder
      ? '<p style="margin:0 0 10px;padding:8px 10px;border-radius:8px;background:var(--weak);color:var(--b);font-size:12px;line-height:1.5">检测到与当前 Panel <b>同源的文件夹</b>' +
        (newTiffCount > 0
          ? '，发现约 <b>' + newTiffCount + ' 张新曝光原图</b>。选择「增量同步」将自动跳过旧图、保留已有作图，并将新图标记为「未作图」。'
          : '（所有文件名均已存在，选择「增量同步」将按内容核对并保留已有作图）。') +
        '</p>'
      : ''
    dialog(
      isSameSourceFolder ? '同步源文件夹的新增原图？' : inputs.length ? '导入新的 WB 原图？' : '导入工程文件？',
      sameFolderHint +
        '<p>当前工作区已有 <b>' +
        panels.length +
        ' 个 Panel</b>（当前：<b>' +
        esc(s.name) +
        '</b>，' +
        panelFiles().length +
        ' 张原图 / ' +
        s.rows.length +
        ' 行图层）。新拖入的 ' +
        incomingDesc +
        ' 应如何处理？</p>' +
        (projects.length && !isSameSourceFolder
          ? '<p class="muted" style="margin:-4px 0 10px;font-size:12px">提示：选择「新建 Panel 导入」会将该工程恢复到新 Panel 中，<b>不会覆盖</b>现有的 ' +
            esc(s.name) +
            '。</p>'
          : '') +
        field(
          '新 Panel 名称',
          '<input id="import-panel-name" type="text" class="txt" value="' +
            esc(suggestedName) +
            '" style="flex:1">',
        ) +
        (folderName
          ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><small class="muted">快捷命名：</small>' +
            btn('importpreset:short', 'Panel ' + nextLet + '（简洁）', 'outline sm') +
            btn('importpreset:folder', '用文件夹名', 'outline sm', folderName) +
            btn('importpreset:both', 'Panel ' + nextLet + ' · 文件夹名', 'outline sm') +
            '</div>'
          : '') +
        '<div class="row" style="margin-top:16px;justify-content:flex-end;flex-wrap:wrap;gap:8px">' +
        (projects.length
          ? btn('importReplaceProject', '替换整个工程', 'outline', '关闭现有 Panel 并按此 .gel.json 重新加载')
          : '') +
        (isSameSourceFolder && inputs.length
          ? btn('importNewPanel', '新建 Panel 导入', 'outline') +
            btn('importAppend', '增量同步到当前 Panel（推荐）', 'primary')
          : (inputs.length ? btn('importAppend', '追加到当前 Panel', 'outline') : '') +
            btn('importNewPanel', '新建 Panel 导入（推荐）', 'primary')) +
        '</div>',
    )
    return ''
  }
  return await ingest(list, skipped, false, '', '', isFileProto)
}

let lastImportIssues = []
function showImportIssuesDialog(issues, addedCount = 0) {
  if (!Array.isArray(issues) || !issues.length) return
  lastImportIssues = [...issues]
  dialog(
    '部分 TIFF 未能导入（' + issues.length + ' 张）',
    '<p style="margin-top:0">本次成功导入 <b>' +
      addedCount +
      '</b> 张 TIFF，另有 <b style="color:#dc2626">' +
      issues.length +
      '</b> 张未读入。常见原因包括单张超过 40 MB、使用了暂不支持的压缩/位深格式或文件损坏：</p>' +
      '<div style="max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:8px 10px;background:var(--bg-soft,#f8fafc);font-size:12px;line-height:1.65">' +
      issues
        .map((msg, i) => '<div>' + (i + 1) + '. ' + esc(msg) + '</div>')
        .join('') +
      '</div>' +
      '<div class="row" style="margin-top:14px;justify-content:flex-end;gap:8px">' +
      btn('copyimportissues', '复制失败名单', 'outline') +
      btn('close', '我知道了', 'primary') +
      '</div>',
  )
}

async function ingest(
  list,
  skipped = [],
  createNewPanel = false,
  customPanelName = '',
  customLetter = '',
  isFileProto = false,
  silent = false,
  issuesOut = null,
  projectMode = 'auto',
) {
  const inputs = list.filter(({ file: f, path }) => /\.tiff?$/i.test(f.name) && !f.name.startsWith('._') && !isInExportDir(path)),
    projects = list.filter((e) => /\.gel\.json$/i.test(e.file.name))
  issues = [...skipped]
  if (!inputs.length && !projects.length) {
    if (issues.length) {
      mode = 0
      draft = null
      render()
      throw Error(
        isFileProto
          ? '本地 file:// 页面被浏览器安全策略禁止拖拽遍历文件夹（与文件夹名无关），请点击「导入文件夹」按钮'
          : '拖拽读取受限，请改用「导入文件夹」按钮',
      )
    }
    throw Error('请选择 .tif、.tiff 或 .gel.json 文件')
  }

  if (createNewPanel) {
    saveState()
    const letCh = customLetter || nextPanelLetter(panels)
    const pName = (customPanelName || 'Panel ' + letCh).trim()
    const np = makePanel(pName, letCh)
    panels.push(np)
    activePanelId = np.id
    syncActivePanel()
    selId = null
  }
  const detectedFolder = guessFolderName(inputs)
  if (detectedFolder && !s.sourceFolder) s.sourceFolder = detectedFolder

  let n = 0,
    addedToPanel = 0
  let detectedDate = ''
  for (const { file, path } of inputs) {
    toast('正在索引 ' + ++n + ' / ' + inputs.length + '　' + file.name)
    if (!detectedDate) detectedDate = extractDateFromPath(path + file.name)
    try {
      if (file.size > 40e6) throw Error('单张文件超过 40 MB')
      const buf = await file.arrayBuffer(),
        hash = await digest(buf),
        id = JSON.stringify([path, file.name, hash])
      let existing = files.find((f) => f.id === id) || files.find((f) => f.hash === hash && f.file.name === file.name)
      if (!existing) {
        const img = decode(buf),
          { w, h } = img,
          info = parse(file.name, path, prefs.ignoreTags)
        if (prefs.autoNormalize) {
          info.label = normalizeProteinName(info.label, prefs.proteinMap).normalized
          info.group = normalizeGroupName(info.group, prefs.groupMap).normalized
        }
        const thumb = raster(img, null, 190)
        existing = { file, id, path, hash, w, h, ...info, thumb }
        files.push(existing)
      }
      if (!s.fileIds.includes(existing.id)) {
        s.fileIds.push(existing.id)
        addedToPanel++
      }
    } catch (e) {
      const msg = (path ? path : '') + file.name + ' · ' + (e?.message || '读取失败')
      issues.push(msg)
      if (Array.isArray(issuesOut)) issuesOut.push(msg)
    }
  }
  if (detectedDate) {
    s.detectedFolderDate = detectedDate
    if (!s._userSetLabDate && (!s.labNotes?.date || s.labNotes.date === todayISO())) {
      s.labNotes = { ...defaultLabNotes(), ...(s.labNotes || {}), date: detectedDate }
    }
  }
  files.sort((a, b) =>
    (a.path + a.file.name).localeCompare(b.path + b.file.name, undefined, { numeric: true }),
  )
  if (silent) return ''
  if (addedToPanel > 0 && projectMode === 'skip') libFilterExplicit = false
  mode = 0
  draft = null
  render()
  if (projects.length >= 1 && projectMode !== 'skip') {
    const sortedProj = [...projects].sort((a, b) => (b.file.lastModified || 0) - (a.file.lastModified || 0))
    const latest = sortedProj[0]
    if (latest.file.size > 8000000) throw Error('工程文件过大')
    const projData = JSON.parse(await latest.file.text())
    if (projectMode === 'panel' || createNewPanel) {
      const ok = await restoreIntoSinglePanel(s, projData, latest.file.name)
      if (!s.sourceFolder && detectedFolder) s.sourceFolder = detectedFolder
      s.lastProjectFileName = latest.file.name
      saveAutosave()
      render()
      if (issues.length) showImportIssuesDialog(issues, addedToPanel)
      return (
        (ok
          ? '已新建「' + s.name + '」并恢复工程（' + latest.file.name + '），原有 Panel 已保留'
          : '已新建「' + s.name + '」并导入 ' + addedToPanel + ' 张 TIFF（原有 Panel 已保留）') +
        (issues.length ? ' · ' + issues.length + ' 张未读入' : '')
      )
    }
    const resMsg = await restore(projData)
    for (const p of panels) {
      if (!p.sourceFolder && detectedFolder) p.sourceFolder = detectedFolder
      p.lastProjectFileName = latest.file.name
    }
    if (issues.length) showImportIssuesDialog(issues, addedToPanel)
    return (
      (projects.length > 1
        ? '检测到 ' + projects.length + ' 个工程文件，已自动恢复最新工程（' + latest.file.name + '）' + (resMsg ? ' · ' + resMsg : '')
        : '已自动识别文件夹内工程（' + latest.file.name + '）' + (resMsg ? ' · ' + resMsg : '')) +
      (issues.length ? ' · ' + issues.length + ' 张未读入' : '')
    )
  }
  if (pendingProjectData && inputs.length) {
    const rMsg = await restore(pendingProjectData)
    if (issues.length) showImportIssuesDialog(issues, addedToPanel)
    return rMsg
  }
  if (issues.length) showImportIssuesDialog(issues, addedToPanel)
  return (
    (createNewPanel ? '已新建「' + s.name + '」并导入 ' : '新增 ') +
    addedToPanel +
    ' 张 TIFF' +
    (issues.length ? ' · ' + issues.length + ' 张未读入' : '')
  )
}

for (const el of [$('#files'), $('#folder')])
  el.onchange = () => {
    const list = Array.from(el.files, (file) => ({
      file,
      path: (file.webkitRelativePath || '').slice(0, -file.name.length),
    }))
    el.value = ''
    if (list.length) task(() => handleIncomingFiles(list))
  }
document.ondragover = (e) => {
  if (layerDragId || groupDragBlock !== null || condDragIdx !== null) return
  e.preventDefault()
  document.body.classList.add('dropping')
}
document.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dropping')
}
document.ondrop = (e) => {
  if (layerDragId || groupDragBlock !== null || condDragIdx !== null) return
  e.preventDefault()
  document.body.classList.remove('dropping')
  if (!$('dialog').open) {
    // Capture FileSystemHandles synchronously before any await (Chrome clears DataTransferItemList on microtask)
    const dtItems = Array.from(e.dataTransfer?.items || [])
    const preHandlesPromise = dtItems.some((it) => typeof it.getAsFileSystemHandle === 'function')
      ? Promise.all(
          dtItems
            .filter((it) => it.kind === 'file' && typeof it.getAsFileSystemHandle === 'function')
            .map((it) => Promise.resolve(it.getAsFileSystemHandle()).catch(() => null)),
        )
      : null
    task(async () => {
      const { items, skipped, isFileProto, dirHandle, subHandles } = await entries(e.dataTransfer, preHandlesPromise)
      const msg = await handleIncomingFiles(items, skipped, isFileProto)
      if (dirHandle) {
        importedDirHandle = dirHandle
        persistDirHandle('src', dirHandle)
        for (const p of panels) {
          const matched = p.sourceFolder && subHandles?.has(p.sourceFolder) ? subHandles.get(p.sourceFolder) : null
          if (matched) {
            panelDirHandles.set(p.id, matched)
            persistDirHandle('panel:' + p.id, matched)
          } else if (p.id === s.id || !panelDirHandles.has(p.id)) {
            panelDirHandles.set(p.id, dirHandle)
            persistDirHandle('panel:' + p.id, dirHandle)
          }
        }
      }
      return msg
    })
  }
}

function control(key, value, title, cls = 'txt', limit = 48, placeholder = '', extra = '') {
  return (
    '<input type="text" class="' +
    cls +
    '" maxlength="' +
    limit +
    '" aria-label="' +
    esc(title) +
    '" data-key="' +
    key +
    '" value="' +
    esc(value ?? '') +
    '"' +
    (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') +
    (extra ? ' ' + extra : '') +
    '>'
  )
}
function num(key, title, v, min, max, step = 1, unit = '', placeholder = '') {
  return field(
    title,
    '<span class="num"><input data-key="' +
      key +
      '" aria-label="' +
      title +
      '" type="number" value="' +
      (v === null || v === undefined ? '' : v) +
      '" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '"' +
      (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') +
      '>' +
      unit +
      '</span>',
  )
}
function pick(key, title, options, selected) {
  return (
    '<select aria-label="' +
    title +
    '" data-key="' +
    key +
    '">' +
    options
      .map(
        ([k, v]) =>
          '<option value="' +
          esc(k) +
          '" ' +
          (String(k) === String(selected) ? 'selected' : '') +
          '>' +
          esc(v) +
          '</option>',
      )
      .join('') +
    '</select>'
  )
}

function groupDatalistHtml() {
  return (
    '<datalist id="group-dict-list">' +
    prefs.groups.map((g) => '<option value="' + esc(g) + '"></option>').join('') +
    '</datalist>'
  )
}

function groupChipsHtml(currentVal, actPrefix) {
  const shown = prefs.groups.slice(0, 10)
  return (
    '<div class="preset-chips group-chips">' +
    shown
      .map((g) =>
        btn(
          actPrefix + ':' + g,
          esc(g),
          String(currentVal || '').trim() === g ? 'active' : '',
          '填入分组 ' + g,
        ),
      )
      .join('') +
    btn('openDict', '词库', 'link dict-link', '管理实验分组与蛋白规范名本地词库') +
    '</div>'
  )
}

function antibodySelectHtml(key, selectedId, syncAct = '') {
  const opts = [
    ['', '未关联抗体库'],
    ...antibodies.map((ab) => [
      ab.id,
      ab.protein + (ab.brand ? ' · ' + ab.brand : '') + (ab.catalog ? ' #' + ab.catalog : ''),
    ]),
  ]
  return field(
    '关联抗体',
    '<div class="row" style="gap:4px;flex:1;justify-content:flex-end">' +
      pick(key, '关联抗体库', opts, selectedId || '') +
      (selectedId && syncAct
        ? btn(syncAct, '同步名', 'outline', '将抗体库中的蛋白名同步到当前条带')
        : '') +
      btn('openAb', '库', 'outline', '管理本地 WB 抗体库') +
      '</div>',
  )
}

function header() {
  const libEl = $('.header-lib')
  if (libEl) {
    libEl.innerHTML =
      btn('openAb', ic('flask', 14) + '<span class="hdr-lbl">抗体库</span>', 'hdr-btn', '管理本地 WB 抗体库') +
      btn('openArchive', ic('archive', 14) + '<span class="hdr-lbl">归档库</span>', 'hdr-btn', '多课题本地 WB 归档库（课题 → 板块）')
  }
  const bcaNavIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/></svg>'
  $('nav').innerHTML =
    ['原图库', '双图裁剪', '组图', '来源核对', '灰度定量']
      .map((v, i) =>
        btn('page' + i, '<span class="count">' + (i + 1) + '</span>' + v, i === mode ? 'active' : ''),
      )
      .join('') +
    '<span class="nav-sep" aria-hidden="true"></span>' +
    btn('page5', bcaNavIcon + 'BCA 定量', 'nav-tool' + (mode === 5 ? ' active' : ''), 'BCA 蛋白定量与 WB 配样工作台')
  $('.actions').innerHTML =
    btn('openLabNotes', ic('note', 14) + '<span class="hdr-lbl">实验详情</span>', 'hdr-btn', '填写当前 Panel 的实验记录') +
    line +
    icon('undo', 'undo', '撤销 (⌘Z)', !(mode === 5 ? _bcaUndo.length : mode === 1 && draft ? draft.undoStack.length : history.length)) +
    icon('redo', 'redo', '重做 (⌘⇧Z)', !(mode === 5 ? _bcaRedo.length : future.length)) +
    line +
    btn('openGuide', ic('book', 14) + '<span class="hdr-lbl">使用指南</span>', 'hdr-btn hdr-guide', '查看全流程操作说明、文件命名规范与资料库管理指南') +
    icon('theme', 'moon', '深浅色') +
    (mode === 5
      ? btn('export', ic('export') + '导出 BCA', 'primary', '导出当前 BCA 标曲、配样表、打印单或 .bca.json')
      : btn('export', ic('export') + '导出', 'primary', '', !s.rows.length))
  const footCtx = (() => {
    const fullSrc = repairTruncatedSourceFolder(s)
    const fmtFileCtx = (rf, fallbackName, prefixTip) => {
      const fn = String(rf?.file?.name || fallbackName || '').trim()
      const relDir = String(rf?.path || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean)
        .slice(0, -1)
        .pop()
      const folder = String(rf?.folder || relDir || fullSrc || '').trim()
      if (!fn) return folder ? { icon: '📁', text: folder, tip: '当前 Panel 源文件夹：' + folder } : null
      const norm = (str) => str.toLowerCase().replace(/[\s_-]+/g, '')
      const hasPrefix = folder && norm(fn).startsWith(norm(folder))
      const text = hasPrefix || !folder ? fn : folder + ' / ' + fn
      const fullTip = (folder && !hasPrefix ? folder + ' / ' : '') + fn
      return { icon: hasPrefix || !folder ? '📄' : '📁', text, tip: prefixTip + fullTip }
    }
    if (mode === 5) {
      const rec = typeof getBca === 'function' ? getBca() : null
      if (rec?.title) return { icon: '📊', text: rec.title, tip: '当前 BCA 记录：' + rec.title }
    }
    if (mode === 1 && (draft?.f?.id || draft?.fileId)) {
      const cf = draft.f || files.find((f) => f.id === draft.fileId)
      if (cf) return fmtFileCtx(cf, cf.label, '当前裁剪原图：')
    }
    if (mode === 2 && selId) {
      const sr = s.rows.find((r) => r.id === selId)
      if (sr) {
        const rf = files.find((f) => f.id === (sr.raw || sr.fileId))
        const ctx = fmtFileCtx(rf, sr.rawName || sr.label, '当前选中条带原图：')
        if (ctx) return ctx
      }
    }
    if (fullSrc) {
      return { icon: '📁', text: fullSrc, tip: '当前 Panel 源文件夹：' + fullSrc }
    }
    return null
  })()
  $('footer').innerHTML =
    '<div class="ft-one-left">' +
    '<i class="okdot"></i><span>本地只读 · GelFig v' +
    APP_VERSION +
    '</span><span class="hide-sm">· ' +
    panels.length +
    ' Panel · ' +
    files.length +
    ' 原图 (' +
    (files.reduce((a, f) => a + f.file.size, 0) / 1e6).toFixed(1) +
    ' MB)</span>' +
    btn('save', '保存工程', 'link', '保存当前工作簿工程文件 (.gel.json)', !panels.some((p) => p.rows.length)) +
    '<span class="hide-sm">·</span>' +
    btn('openLibBackup', '备份资料库', 'link', '一键打包导出/恢复抗体库 + 归档库 + 实验模板 + BCA 记录库四合一备份') +
    (footCtx
      ? '<span class="ft-ctx" title="' +
        esc(footCtx.tip) +
        '"><span class="ft-ctx-ico">' +
        footCtx.icon +
        '</span><span class="ft-ctx-txt">' +
        esc(footCtx.text) +
        '</span></span>'
      : '') +
    '</div>' +
    '<div class="ft-one-right">' +
    '<span>Created by <span class="wm-cambridge">Cambridge</span> · Powered by Gemini 4</span> · ' +
    btn('openFeedback', '意见反馈', 'link') +
    ' · ' +
    btn('openChangelog', 'v' + APP_VERSION + ' 更新日志', 'link') +
    '</div>'
}

function sidebar() {
  const curIdx = selectedIndex()
  const pTabs =
    '<div class="panel-tabs">' +
    panels
      .map(
        (p) =>
          '<span class="panel-tab-wrap ' +
          (p.id === activePanelId ? 'active' : '') +
          '">' +
          '<button data-act="selpanel:' +
          esc(p.id) +
          '" class="panel-tab ' +
          (p.id === activePanelId ? 'active' : '') +
          '" title="' +
          esc(p.name + (p.sourceFolder ? ' · 源文件夹：' + p.sourceFolder : '')) +
          ' (' +
          p.rows.length +
          '行)">' +
          '<span class="panel-tab-label">' +
          esc(p.name) +
          '</span> <span>' +
          p.rows.length +
          '</span></button>' +
          (panels.length > 1
            ? '<button data-act="delpanelid:' +
              esc(p.id) +
              '" class="panel-tab-x" title="删除 ' +
              esc(p.name) +
              '">×</button>'
            : '') +
          '</span>',
      )
      .join('') +
    btn('addpanel', '＋', 'panel-tab add-tab', '新建空白 Panel') +
    '</div>'

  let html =
    '<aside><div class="bar">' +
    row(ic('layers') + '<strong>组图图层</strong>') +
    tag(s.rows.length + ' 行', 'blue') +
    '</div>' +
    pTabs +
    '<div class="doc row"' +
    (s.sourceFolder ? ' title="源文件夹：' + esc(s.sourceFolder) + '"' : '') +
    '><div class="fileicon">' +
    ic('file', 20) +
    '</div><div style="flex:1;min-width:0"><b title="' +
    esc(s.name) +
    '">' +
    esc(s.name) +
    '</b><small>' +
    s.count +
    ' 条样品泳道 · ' +
    panelRaws().length +
    ' 张发光图</small></div>' +
    btn('renamepanel', '改名', 'link', '重命名或管理当前 Panel') +
    '</div>'
  if (s.rows.length) {
    html +=
      '<div class="sortbar">' +
      (s.sortMode === 'auto_kda_desc'
        ? btn('resort', '组内分子量降序', 'tag blue', '按理论分子量或实测 Marker 刻度自动组内降序（点击立即重排）')
        : tag('手动顺序', '') + btn('resort', '恢复降序', 'link', '按理论分子量或实测 Marker 刻度自动组内降序')) +
      '</div>'
  }
  html += '<div class="group" id="layer-list">'
  const blocks = getGroupBlocks(s.rows)
  blocks.forEach((blk, bIdx) => {
    html +=
      '<div class="lineup group-hdr" draggable="true" data-group-block="' +
      bIdx +
      '" data-group-name="' +
      esc(blk.group || '') +
      '" title="拖动整组排序；拖入图层可归入本组；双击重命名分组">' +
      row(
        '<span class="grip">' +
          ic('grip', 12) +
          '</span><small class="grp-name">' +
          esc(blk.group || '默认分组') +
          '</small>',
      ) +
      '<small class="muted">' +
      blk.rows.length +
      '</small></div>'
    blk.rows.forEach((r, offset) => {
      const i = blk.start + offset
      const mwStr = formatTargetKDaList(r)
      html +=
        '<div class="layer ' +
        (mode === 2 && i === curIdx ? 'active-row' : '') +
        '" draggable="true" data-row-id="' +
        esc(r.id) +
        '" data-row-idx="' +
        i +
        '" data-group-block="' +
        bIdx +
        '">' +
        '<span class="grip" title="拖动调整顺序或跨组归入其他分组">' +
        ic('grip', 13) +
        '</span>' +
        btn(
          'row:' + r.id,
          '<span class="thumb" title="双击直接进入双图裁剪"><img src="' +
            cache.get(r.id) +
            '"></span><span class="ln" title="' +
            esc((r.label || '未命名') + '（双击改名）') +
            '">' +
            esc(r.label || '未命名') +
            '</span>' +
            (mwStr ? '<span class="kda-pill">' + esc(mwStr) + 'k</span>' : ''),
          'go',
        ) +
        icon('edit:' + r.id, 'max', '重新裁剪第 ' + (i + 1) + ' 行') +
        btn('delrow:' + r.id, ic('x', 13), 'ico del-ico', '删除图层（可撤销）') +
        '</div>'
    })
  })
  return (
    html +
    (mode !== 0 ? btn('page0', ic('add') + '从原图库选图', 'addrow') : '') +
    '</div><div class="origin"><div class="lineup">项目文件' +
    tag('仅本机') +
    '</div>' +
    btn('files', ic('file') + '添加文件 / 打开工程', 'outline widebtn') +
    btn('folder', '导入文件夹', 'outline widebtn') +
    btn('openDict', '管理分组与蛋白词库', 'link') +
    (files.length ? btn('clear', '清空工作区', 'link') : '') +
    '</div></aside>'
  )
}

function buildLibraryCardsHtml(allFamilies, pFiles, effectiveFilter, query) {
  const q = String(query || '')
    .trim()
    .toLowerCase()
  const visibleFamilies = allFamilies.filter((fam) => {
    if (effectiveFilter === 'trashed') {
      if (!fam.trashed) return false
    } else {
      if (fam.trashed) return false
      if (effectiveFilter === 'done' && !fam.done) return false
      if (effectiveFilter === 'todo' && fam.done) return false
    }
    if (!q) return true
    const first = fam.items[0]
    const hay = [
      first.label,
      first.group,
      first.path,
      ...fam.items.map((x) => x.file.name + ' ' + x.exposure),
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
  if (allFamilies.length && !visibleFamilies.length) {
    return (
      '<div class="card muted" style="text-align:center;padding:28px">' +
      (q
        ? '未找到匹配「' + esc(query) + '」的条带（共 ' + allFamilies.length + ' 组）'
        : effectiveFilter === 'trashed'
          ? '暂无废图组。点击任意蛋白卡片右上角「设为废图」即可整组移入这里，随时可恢复。'
          : '当前筛选条件下暂无蛋白（共 ' + allFamilies.length + ' 组）') +
      '</div>'
    )
  }
  let body = ''
  for (const fam of visibleFamilies) {
    const g = fam.items
    const first = g[0]
    const doneBadge = fam.trashed
      ? tag('废图', 'amber')
      : fam.done
        ? tag(
            '✓ 已作图' +
              (fam.usedExps.length ? ' · ' + fam.usedExps.map((e) => e.exposure).join('/') : ''),
            'green',
          )
        : tag('未作图')
    const isCollapsed = libCollapsed.has(first.family)
    const sharedNote = first.noteTag && g.every((x) => x.noteTag === first.noteTag) ? first.noteTag : ''
    body +=
      '<div class="card' +
      (fam.trashed ? ' card-trashed' : fam.done ? ' card-done' : '') +
      '"><div class="lineup lib-card-head" data-act="libtoggle:' +
      esc(first.family) +
      '">' +
      row(
        '<b>' +
          esc(first.label) +
          '</b>' +
          tag(esc(first.group || '未分组'), 'blue') +
          (sharedNote ? tag(esc(sharedNote), 'amber') : '') +
          doneBadge,
      ) +
      row(
        tag(g.length + ' 次曝光') +
          btn(
            (fam.trashed ? 'libuntrash:' : 'libtrash:') + first.family,
            fam.trashed ? '恢复' : '设为废图',
            fam.trashed ? 'outline lib-trash-btn restore' : 'outline lib-trash-btn',
            fam.trashed
              ? '将该蛋白整组恢复到原图库列表'
              : '将该蛋白整组（' + g.length + ' 张曝光图）移入废图，作图时不再出现（可随时恢复）',
          ) +
          btn(
            'libtoggle:' + first.family,
            isCollapsed ? '展开 ▸' : '收起 ▾',
            'outline lib-fold-btn',
            isCollapsed ? '展开该蛋白的全部曝光缩略图' : '收起为紧凑摘要',
          ),
      ) +
      '</div>'
    if (isCollapsed) {
      body +=
        '<div class="lib-collapsed-pills">' +
        g
          .map((f) => {
            const used = s.rows.some((r) => r.raw === f.id)
            return (
              '<button type="button" class="lib-exp-pill' +
              (used ? ' used' : '') +
              '" data-act="open:' +
              files.indexOf(f) +
              '" title="直接打开 ' +
              esc(f.file.name) +
              '">' +
              (used ? '✓ ' : '') +
              esc(f.exposure) +
              (f.repeatIndex ? ' · #' + f.repeatIndex : '') +
              (f.noteTag && !sharedNote ? ' · ' + esc(f.noteTag) : '') +
              '</button>'
            )
          })
          .join('') +
        '</div>'
    } else {
      body += '<small class="path" title="' + esc(first.path) + '">' + esc(first.path) + '</small>'
      for (const f of g) {
        const { auto, options } = match(f, pFiles),
          used = s.rows.some((r) => r.raw === f.id),
          isDupWarn = (auto?.copy && !auto?.repeatIndex) || (f.copy && !f.repeatIndex)
        body += btn(
          'open:' + files.indexOf(f),
          '<span class="preview"><img src="' +
            f.thumb +
            '"></span><span class="info"><span class="row">' +
            esc(f.exposure) +
            (f.repeatIndex ? ' · #' + f.repeatIndex : '') +
            (f.noteTag && !sharedNote ? tag(esc(f.noteTag), 'amber') : '') +
            tag(
              auto
                ? isDupWarn
                  ? '副本待核对'
                  : 'Merge 候选'
                : options.length
                  ? '多张候选'
                  : '未配对',
              auto && !isDupWarn ? 'blue' : 'amber',
            ) +
            (used ? tag('✓ 已加入组图', 'green') : '') +
            '</span><small>' +
            esc(f.file.name) +
            '</small></span>' +
            ic('right'),
          'item',
        )
      }
    }
    body += '</div>'
  }
  return body
}

function library() {
  const pFiles = panelFiles()
  const list = pFiles.filter((f) => !f.merge),
    count = pFiles.length - list.length
  const groupsMap = Map.groupBy
    ? Map.groupBy(list, (f) => f.family)
    : list.reduce((m, f) => m.set(f.family, [...(m.get(f.family) || []), f]), new Map())
  const trashedSet = new Set(Array.isArray(s.trashedFamilies) ? s.trashedFamilies : [])
  const allFamilies = Array.from(groupsMap.values()).map((g) => {
    const usedExps = g.filter((f) => s.rows.some((r) => r.raw === f.id))
    return { items: g, done: usedExps.length > 0, usedExps, trashed: trashedSet.has(g[0].family) }
  })
  const trashedCount = allFamilies.filter((x) => x.trashed).length
  const activeFamilies = allFamilies.filter((x) => !x.trashed)
  const doneCount = activeFamilies.filter((x) => x.done).length
  const todoCount = activeFamilies.length - doneCount
  const effectiveFilter =
    !libFilterExplicit && s.rows.length > 0 && todoCount > 0 ? 'todo' : libFilter

  const filterBar = allFamilies.length
    ? '<div class="tool-seg">' +
      [
        ['all', '全部 (' + activeFamilies.length + ')'],
        ['todo', '未作图 (' + todoCount + ')'],
        ['done', '已作图 (' + doneCount + ')'],
        ['trashed', '废图 (' + trashedCount + ')'],
      ]
        .map(([k, t]) => btn('libfilter:' + k, t, effectiveFilter === k ? 'active' : ''))
        .join('') +
      '</div>' +
      '<input id="lib-search" type="search" class="txt lib-search" value="' +
      esc(libQuery) +
      '" placeholder="搜索蛋白 / 分组 / 文件名…">' +
      (effectiveFilter === 'trashed' && trashedCount > 0
        ? btn('libuntrashall', '全部恢复', 'outline', '将所有废图组恢复到原图库列表')
        : btn(
            'libtoggleall',
            allFamilies.every((fam) => libCollapsed.has(fam.items[0].family)) ? '全部展开' : '全部收起',
            'outline',
            '一键折叠或展开所有蛋白卡片',
          ))
    : ''

  const actions = row(
    btn('files', '选择文件', 'outline') + btn('folder', ic('file') + '导入文件夹', 'primary'),
  )
  const toolbar =
    '<div class="toolbar">' +
    row('<strong title="原图库 · ' + esc(s.name) + '">原图库 · ' + esc(s.name) + '</strong>' + filterBar) +
    actions +
    '</div>'

  let body = ''
  if (pendingProjectData && pendingProjectMissing.length) {
    const previewMissing =
      pendingProjectMissing.slice(0, 4).join('、') +
      (pendingProjectMissing.length > 4 ? ' 等共 ' + pendingProjectMissing.length + ' 张' : '')
    body +=
      '<div class="banner warn" style="margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
      '<span>已载入工程文件（.gel.json），尚缺原始 TIFF：<b>' +
      esc(previewMissing) +
      '</b>。请导入对应的原始 TIFF 文件夹即可自动恢复全部组图。</span>' +
      row(btn('folder', ic('file', 14) + '选择原始 TIFF 文件夹恢复', 'primary') + btn('cancelpending', '取消', 'outline')) +
      '</div>'
  }
  const autoDraft = !panels.some((p) => p.rows.length) ? getAutosaveInfo() : null
  if (autoDraft && canRestoreAutosave(autoDraft)) {
    const pList =
      autoDraft.format === 'GelFig/4' || autoDraft.format === 'GelFig/3'
        ? autoDraft.panels
        : [autoDraft.panel]
    const rCount = pList.reduce((a, p) => a + (p.rows?.length || 0), 0)
    body +=
      '<div class="banner info" style="margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px">' +
      '<span>检测到上次未保存的排版草稿（<b>' +
      pList.length +
      ' 个 Panel，共 ' +
      rCount +
      ' 行</b>），原图已全部匹配。</span>' +
      row(btn('restoreAuto', '一键恢复草稿', 'primary') + btn('dismissAuto', '忽略', 'link')) +
      '</div>'
  } else if (autoDraft && !files.length && !pendingProjectData) {
    const pList =
      autoDraft.format === 'GelFig/4' || autoDraft.format === 'GelFig/3'
        ? autoDraft.panels
        : [autoDraft.panel]
    const rCount = pList.reduce((a, p) => a + (p.rows?.length || 0), 0)
    body +=
      '<div class="banner info" style="margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
      '<span>检测到上次本地暂存草稿（<b>' +
      pList.length +
      ' 个 Panel，共 ' +
      rCount +
      ' 行</b>），导入对应原始 TIFF 文件夹即可一键恢复。</span>' +
      row(btn('folder', ic('file', 14) + '导入原图文件夹', 'primary') + btn('dismissAuto', '忽略', 'link')) +
      '</div>'
  }

  if (issues.length) {
    body +=
      '<details class="notes" open><summary>' +
      issues.length +
      ' 条提示</summary>' +
      issues.map((x) => '<div>' + esc(x) + '</div>').join('') +
      '<div style="margin-top:8px">' +
      btn('folder', ic('file', 14) + '改用「导入文件夹」按钮选择', 'primary') +
      '</div></details>'
  }
  if (!list.length)
    body +=
      '<div class="drop"><div class="folderart">' +
      ic('file', 39) +
      '</div><h2>导入你的 WB 原图文件夹</h2><p>支持拖入单个原图文件夹（若内含 <code>.gel.json</code> 将自动恢复），或拖入含多个子文件夹的实验总文件夹自动按套建 Panel</p>' +
      row(btn('folder', '选择文件夹（推荐）', 'primary') + btn('files', '选择 TIFF / 工程', 'outline')) +
      '<small>GelCap · 8-bit 灰度 · 未压缩 TIFF' +
      (location.protocol === 'file:' ? ' · 本地双击打开时请用「选择文件夹」按钮' : '') +
      '</small>' +
      '<div class="drop-examples"><b>推荐命名格式（自动识别日期、分组、蛋白名、曝光时间与 Merge 配对）：</b><br>' +
      '<code>20260501 HEK293T input GAPDH 1s.tif</code> ＋ <code>20260501 HEK293T input GAPDH 1s MERGE.tif</code><br>' +
      '<code>20260501 HEK293T IP Flag 5s.tif</code> ＋ <code>20260501 HEK293T IP Flag 5s MERGE.tif</code></div></div>'

  body += '<div id="lib-list">' + buildLibraryCardsHtml(allFamilies, pFiles, effectiveFilter, libQuery) + '</div>'

  if (count)
    body +=
      '<details class="card"><summary>Merge 图像 · ' +
      count +
      '</summary>' +
      pFiles
        .filter((f) => f.merge)
        .map((f) => '<p>' + esc(f.path + f.file.name) + '</p>')
        .join('') +
      '</details>'
  return (
    '<main>' +
    toolbar +
    '<div class="gallery ' +
    (pFiles.length || issues.length ? '' : 'blank') +
    '">' +
    body +
    '</div></main><aside><div class="bar"><strong>导入概览</strong>' +
    row(secToggleAllBtn() + tag('TIFF', 'blue')) +
    '</div>' +
    sec(
      esc(s.name) + ' 工作区',
      field('发光图', list.length) +
        field('Merge', count) +
        field('蛋白组进度', doneCount + ' / ' + activeFamilies.length + ' 已作图' + (trashedCount ? ' · ' + trashedCount + ' 废图' : '')) +
        field('唯一候选', list.filter((f) => match(f, pFiles).auto).length),
    ) +
    sec(
      '多 Panel 管理',
      '<p class="muted">左侧可随时切换、新建或删除 Panel。当当前 Panel 已有图片时，导入新文件夹会自动询问是否新建 Panel。</p>' +
        btn('addpanel', '＋ 新建空白 Panel', 'outline widebtn'),
    ) +
    sec(
      '继续上次编辑',
      '<p class="muted">工程 .gel.json 仅保存排版与裁剪参数（不含原图）。依次导入原始 TIFF 文件夹与 .gel.json（先后顺序不限）即可无损恢复。</p>' +
        btn('files', '打开工程 (.gel.json) ' + ic('arr'), 'link'),
    ) +
    '</aside>'
  )
}

function runMultiBandCheck() {
  if (!draft || !draft.box || !draft.eclData) {
    if (draft) draft.detectedBands = { count: 0, bands: [] }
    return
  }
  draft.detectedBands = detectVerticalBandsInBox(
    draft.eclData,
    draft.box,
    draft.leveling,
    draft.markers,
  )
}

function triggerPanelLaneEstIfNeeded(snapDraft) {
  if (!snapDraft || s.laneCountLocked || s.rows.length || snapDraft.editId || snapDraft._userEditedCount) return
  const targetPanel = s
  if (targetPanel._laneEstRunning) return
  targetPanel._laneEstRunning = true
  estimatePanelSampleLanes(snapDraft)
    .then((estRes) => {
      targetPanel._laneEstRunning = false
      if (!estRes || estRes.lanes < 2) return
      if (targetPanel.laneCountLocked) return
      targetPanel.laneCountLocked = true
      targetPanel.laneCountSource = estRes.source || ''
      if (estRes.fileId && !targetPanel.loadingControlFileId && estRes.isLC) {
        targetPanel.loadingControlFileId = estRes.fileId
      }
      if (s === targetPanel) {
        setPanelLaneCount(estRes.lanes, true)
        if (draft === snapDraft && !draft._userEditedCount) {
          draft.count = estRes.lanes
          if (draft.boxSource === 'auto') {
            runDraftAnalysis({ keepBox: false, keepExclusions: true })
          }
          updateOverlaysOnly(false)
          render()
        }
        const srcLabel = estRes.isLC ? '内参 ' + estRes.source : estRes.source
        toast('已按 ' + srcLabel + ' 锁定本 Panel 为 ' + estRes.lanes + ' 条样品泳道')
      }
    })
    .catch(() => {
      targetPanel._laneEstRunning = false
    })
}

function runDraftAnalysis({ keepBox = false, keepExclusions = false, deferLaneEst = false } = {}) {
  const { eclData, mergeData, leveling, membraneIndex, intervalIndex } = draft
  const isLC = !!(draft.f && isLoadingControlName(draft.label || draft.f.label || draft.f.name || ''))
  const res = analyzePair(eclData, mergeData, {
    leveling,
    membraneIndex,
    intervalIndex,
    exclusions: keepExclusions ? draft.exclusions : undefined,
    isLoadingControl: isLC,
    expectedLanes: s.laneCountLocked ? s.count : 0,
  })
  draft.analysis = res
  draft.membraneIndex = res.membraneIndex
  draft.intervalIndex = res.intervalIndex
  if (!keepExclusions) draft.exclusions = (res.exclusions || []).map((e) => ({ ...e }))
  if (!keepBox) {
    draft.box = res.box ? { ...res.box } : null
    draft.boxSource = res.box ? 'auto' : 'manual'
    if ((s.laneCountLocked || s.rows.length > 0) && !draft._userEditedCount) {
      draft.count = s.count
    } else if (!deferLaneEst) {
      // Panel-level one-time sample lane estimation (loading control first, else max-band blot)
      triggerPanelLaneEstIfNeeded(draft)
    }
  }
  updateDraftBoxCheck()
  runMultiBandCheck()
}

function updateDraftBoxCheck() {
  if (!draft) return
  const cw = draft.leveling.canvasW
  const ch = draft.leveling.canvasH
  const mem = draft.analysis?.membranes?.[draft.membraneIndex] || null
  if (!draft.box) {
    draft.boxCheck = { valid: false, reasons: ['请在图中拖动框选目标样本区域'], softOnly: false }
    return
  }
  const chk = verifyCropBox(draft.box, cw, ch, mem, draft.exclusions)
  if (!cropBoxInOrigBounds(draft.box, draft.leveling, draft.f.w, draft.f.h)) {
    chk.valid = false
    chk.reasons = [...chk.reasons, '调平后的选区四角部分超出原图画幅']
  }
  chk.hasExclusionOverlap = (chk.overlappingExclusions || []).length > 0
  draft.boxCheck = chk
}

function membraneViewBox() {
  const cw = draft.leveling.canvasW
  const ch = draft.leveling.canvasH
  const mem = draft.analysis?.membranes?.[draft.membraneIndex]
  if (!mem || !mem.bbox) return [0, 0, cw, ch]
  const b = mem.bbox
  const padX = Math.max(36, Math.round(b.w * 0.1))
  const padY = Math.max(30, Math.round(b.h * 0.14))
  const x = Math.max(0, b.x - padX)
  const y = Math.max(0, b.y - padY)
  const x2 = Math.min(cw, b.x + b.w + padX)
  const y2 = Math.min(ch, b.y + b.h + padY)
  return [x, y, Math.max(10, x2 - x), Math.max(10, y2 - y)]
}

function setDefaultDraftView() {
  const mem = draft.analysis?.membranes?.[draft.membraneIndex]
  if (mem?.bbox) {
    draft.view = { mode: 'membrane', box: membraneViewBox() }
  } else {
    draft.view = { mode: 'fit', box: [0, 0, draft.leveling.canvasW, draft.leveling.canvasH] }
  }
}

function rebuildDraftImages(resetView = false) {
  const { eclData, mergeData, leveling, adjust } = draft
  draft.e = raster(eclData, null, 1400, leveling, 255, adjust)
  draft.ref = mergeData ? raster(mergeData, null, 1400, leveling, 0) : null
  if (resetView) {
    draft.view = { mode: 'fit', box: [0, 0, leveling.canvasW, leveling.canvasH] }
  }
}

function scrollAsideToTool(toolName) {
  const secEl = $('aside:last-child .section[data-panel-tool="' + toolName + '"]')
  if (!secEl) return
  secEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  secEl.classList.remove('sec-flash')
  void secEl.offsetWidth
  secEl.classList.add('sec-flash')
}

function setDraftTool(newTool, silent = false) {
  if (!draft) return
  const changed = draft.tool !== newTool
  draft.tool = newTool
  draft.rulerPendingP1 = null
  for (const el of $$('[data-photo]')) el.setAttribute('class', 'tool-' + newTool)
  for (const b of $$('.tool-seg button'))
    b.classList.toggle('active', b.dataset.act === 'tool:' + newTool)
  const hint = $('.crop-hint-text')
  if (hint) hint.textContent = getHintByTool(newTool)
  if (changed) updateOverlaysOnly(false)
  if (!silent) {
    const stepTools = ['ruler', 'exclude', 'crop', 'marker', 'adjust']
    if (stepTools.includes(newTool)) {
      for (const tk of stepTools) {
        if (tk === newTool) collapsedSecs.delete('tool-' + tk)
        else collapsedSecs.add('tool-' + tk)
      }
    }
    refreshAsideOnly()
    setTimeout(() => scrollAsideToTool(newTool), 30)
  }
}

function getHintByTool(tool) {
  return {
    crop: '选区模式：拖动框边缘/四角缩放，框内平移，框外重画；拖动橙色禁选区边缘可直接调整；方向键微调选区。',
    ruler: '调平模式：按住沿条带/膜边缘直接拉线，或轻点两下参考点；完成后自动回到选区模式（Esc 取消）。',
    marker: '标定 Marker 模式：点击 Merge 梯带标定当前 kDa；按 Esc、再点「完成标定 / ④ Marker」切回选区，也可直接拖蓝框边缘调整选区。',
    exclude: '禁选区模式：在画布上水平拖动框出 Marker 禁选列，松手后自动切回选区模式（Esc 或再点按钮取消）。',
  }[tool]
}

function familyKey(f) {
  return f.family + '|' + f.w + 'x' + f.h
}

const DUAL_BAND_MAP_KEY = 'gelfig.dualBandMap.v1'
function loadDualBandMap() {
  try {
    const raw = localStorage.getItem(DUAL_BAND_MAP_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}
function saveDualBandMap(map) {
  try {
    localStorage.setItem(DUAL_BAND_MAP_KEY, JSON.stringify(map || {}))
  } catch {}
}
function rememberDualBandNames(baseLabel, names) {
  const key = String(baseLabel || '').trim().toLowerCase()
  const clean = (names || []).map((x) => String(x || '').trim())
  if (!key || !clean.some(Boolean)) return
  const map = loadDualBandMap()
  map[key] = clean
  saveDualBandMap(map)
}
function rememberDualBandSkip(baseLabel) {
  const key = String(baseLabel || '').trim().toLowerCase()
  if (!key) return
  const map = loadDualBandMap()
  map[key] = { skip: true }
  saveDualBandMap(map)
}

function suggestSubBandNames(baseLabel, bands) {
  const count = Array.isArray(bands) ? bands.length : Number(bands) || 2
  return resolveDualBandSuggestion(baseLabel, count, loadDualBandMap()).names
}

async function openCrop(f, editId = null) {
  if (!f) throw Error('请先导入发光图')
  const r = editId ? s.rows.find((row) => row.id === editId) : null
  const m = r ? get(r.merge) : match(f, panelFiles()).auto || match(f, files).auto
  const eclData = await load(f)
  const mergeData = m ? await load(m) : null
  const leveling = r?.leveling ? { ...r.leveling } : identityLeveling(f.w, f.h)
  const cw = leveling.canvasW
  const ch = leveling.canvasH
  const initLabel =
    r?.label ??
    (prefs.autoNormalize ? normalizeProteinName(f.label, prefs.proteinMap).normalized : f.label)
  const initGroup =
    r?.group ??
    (prefs.autoNormalize ? normalizeGroupName(f.group, prefs.groupMap).normalized : f.group)

  draft = {
    f,
    m,
    eclData,
    mergeData,
    editId: r ? r.id : null,
    leveling,
    adjust: r?.adjust ? { ...defaultDisplayAdjust(), ...r.adjust } : defaultDisplayAdjust(),
    splices: Array.isArray(r?.splices) ? [...r.splices] : [],
    quantBounds: Array.isArray(r?.quantBounds) ? r.quantBounds.map((x) => [...x]) : null,
    quantValues: Array.isArray(r?.quantValues) ? [...r.quantValues] : null,
    rulerHistory: [],
    rulerPendingP1: null,
    undoStack: [],
    tool: 'crop',
    nudgeStep: prefs.nudgeStep || 1,
    view: { mode: 'fit', box: [0, 0, cw, ch] },
    analysis: null,
    membraneIndex: 0,
    intervalIndex: 0,
    exclusions: r?.exclusions ? r.exclusions.map((e) => ({ ...e })) : null,
    box: r ? { ...r.box } : null,
    boxSource: r ? r.boxSource || 'manual' : 'auto',
    boxCheck: null,
    detectedBands: { count: 0, bands: [] },
    bands: Array.isArray(r?.bands) ? r.bands.map((b) => ({ ...b })) : [],
    notes: Array.isArray(r?.notes) ? r.notes.map((n) => ({ ...n })) : [],
    antibodyId: r?.antibodyId || '',
    count: s.count,
    label: initLabel,
    group: initGroup,
    targetKDaText: r ? formatTargetKDaList(r) : '',
    markers: r?.markers ? r.markers.map((mk) => ({ ...mk })) : [],
    markerPreset: (() => {
      const rowPreset = r?.markers?.find((mk) => mk.ladderPreset && Object.prototype.hasOwnProperty.call(customPresets, mk.ladderPreset))?.ladderPreset
      return resolveDefaultMarkerPreset(customPresets, rowPreset || prefs.markerPreset)
    })(),
    markerPickKda: (() => {
      const rowPreset = r?.markers?.find((mk) => mk.ladderPreset && Object.prototype.hasOwnProperty.call(customPresets, mk.ladderPreset))?.ladderPreset
      const activePreset = resolveDefaultMarkerPreset(customPresets, rowPreset || prefs.markerPreset)
      return resolveDefaultMarkerPickKda(customPresets, activePreset, prefs.markerPickKda)
    })(),
    markerRefSide: r?.markerRefSide || prefs.markerRefSide || 'all',
    legacyMw: r?.legacyMw || '',
    legacyTick: r?.legacyTick ?? 50,
    legacyUnverified: !!r?.legacyUnverified,
    e: null,
    ref: null,
    checked: !!r,
    skipSplitPrompt: false,
    autoLevelInfo: null,
  }
  rebuildDraftImages(true)
  const willTryAutoLevel = !r && autoLevelEnabled && !isLeveled(draft.leveling)
  runDraftAnalysis({ keepBox: !!r, keepExclusions: !!r?.exclusions, deferLaneEst: willTryAutoLevel })
  if (willTryAutoLevel) {
    const memTilt = draft.analysis?.membranes?.[draft.membraneIndex]?.tiltDeg || 0
    const lev = estimateAutoLevelAngle(draft.eclData, draft.box, memTilt)
    if (lev && Math.abs(lev.angleDeg) >= 0.6) {
      draft.leveling = computeLeveling(draft.f.w, draft.f.h, null, null, lev.angleDeg)
      draft.autoLevelInfo = lev
      rebuildDraftImages(true)
      runDraftAnalysis({ keepBox: false, keepExclusions: false })
    } else {
      triggerPanelLaneEstIfNeeded(draft)
    }
  }
  setDefaultDraftView()
  mode = 1
  render()
  if (draft.autoLevelInfo && isLeveled(draft.leveling)) {
    const srcTxt = draft.autoLevelInfo.source === 'band' ? '主条带' : '膜边界'
    toast('已按' + srcTxt + '自动调平 ' + draft.leveling.angleDeg.toFixed(2) + '°（可随时归零 0°）')
  }
}

function overlaySvg(isMerge) {
  const {
    box: b,
    count,
    analysis,
    membraneIndex,
    exclusions,
    leveling,
    markers,
    rulerPendingP1,
    bands,
  } = draft
  const cw = leveling.canvasW
  const ch = leveling.canvasH
  let html = ''

  const mem = analysis?.membranes?.[membraneIndex]
  if (mem?.outline?.length >= 3) {
    const pts = mem.outline.map((p) => p.x + ',' + p.y).join(' ')
    html +=
      '<polygon points="' +
      pts +
      '" fill="none" stroke="#1ca878" stroke-width="1.3" stroke-dasharray="6 4" vector-effect="non-scaling-stroke" opacity="0.82"/>'
  }

  ;(exclusions || []).forEach((ex, idx) => {
    html +=
      '<rect x="' +
      ex.x1 +
      '" y="0" width="' +
      Math.max(1, ex.x2 - ex.x1) +
      '" height="' +
      ch +
      '" fill="#e68a00" fill-opacity="0.16" stroke="#d97706" stroke-width="1.1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>' +
      '<line class="ex-edge" data-ex-idx="' +
      idx +
      '" data-ex-side="x1" x1="' +
      ex.x1 +
      '" y1="0" x2="' +
      ex.x1 +
      '" y2="' +
      ch +
      '" stroke="transparent" stroke-width="10" vector-effect="non-scaling-stroke"/>' +
      '<line class="ex-edge" data-ex-idx="' +
      idx +
      '" data-ex-side="x2" x1="' +
      ex.x2 +
      '" y1="0" x2="' +
      ex.x2 +
      '" y2="' +
      ch +
      '" stroke="transparent" stroke-width="10" vector-effect="non-scaling-stroke"/>'
  })

  if (drag && drag.kind === 'exclude') {
    const px1 = Math.max(0, Math.min(cw, Math.min(drag.startX, drag.curX)))
    const px2 = Math.max(0, Math.min(cw, Math.max(drag.startX, drag.curX)))
    const pw = Math.max(2, px2 - px1)
    const fs = Math.max(10, Math.round(cw * 0.013))
    const labelText = px1 + '–' + px2 + ' px'
    const pillW = Math.max(fs * 6.4, labelText.length * fs * 0.62 + fs * 1.1)
    const pillH = Math.round(fs * 1.75)
    const pillX = Math.max(4, Math.min(cw - pillW - 4, px1 + pw / 2 - pillW / 2))
    const pillY = Math.max(8, Math.round(ch * 0.04))
    html +=
      '<rect class="ex-drag-preview" x="' +
      px1 +
      '" y="0" width="' +
      pw +
      '" height="' +
      ch +
      '" fill="#f59e0b" fill-opacity="0.26" stroke="#d97706" stroke-width="1.8" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>' +
      '<line x1="' +
      px1 +
      '" y1="0" x2="' +
      px1 +
      '" y2="' +
      ch +
      '" stroke="#b45309" stroke-width="1.6" vector-effect="non-scaling-stroke"/>' +
      '<line x1="' +
      px2 +
      '" y1="0" x2="' +
      px2 +
      '" y2="' +
      ch +
      '" stroke="#b45309" stroke-width="1.6" vector-effect="non-scaling-stroke"/>' +
      '<g class="ex-drag-badge" pointer-events="none">' +
      '<rect x="' +
      pillX +
      '" y="' +
      pillY +
      '" width="' +
      pillW +
      '" height="' +
      pillH +
      '" rx="' +
      Math.round(pillH / 2) +
      '" fill="#b45309" fill-opacity="0.92"/>' +
      '<text x="' +
      (pillX + pillW / 2) +
      '" y="' +
      (pillY + pillH * 0.68) +
      '" text-anchor="middle" fill="#ffffff" font-size="' +
      fs +
      '" font-weight="600" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">' +
      labelText +
      '</text></g>'
  }

  const showRulerOverlay =
    draft.tool === 'ruler' || (drag && (drag.kind === 'ruler-handle' || drag.kind === 'ruler-draw'))
  const isRulerDrawing = drag && drag.kind === 'ruler-draw'
  const rp1 = showRulerOverlay
    ? isRulerDrawing
      ? drag.p1Canvas
      : rulerPendingP1
        ? forwardPoint(rulerPendingP1, leveling)
        : leveling.p1
          ? forwardPoint(leveling.p1, leveling)
          : null
    : null
  const rp2 = showRulerOverlay
    ? isRulerDrawing
      ? drag.curCanvas
      : !rulerPendingP1 && leveling.p2
        ? forwardPoint(leveling.p2, leveling)
        : null
    : null
  if (rp1 && rp2) {
    html +=
      '<line x1="' +
      rp1.x +
      '" y1="' +
      rp1.y +
      '" x2="' +
      rp2.x +
      '" y2="' +
      rp2.y +
      '" stroke="#06b6d4" stroke-width="2" stroke-dasharray="6 3" vector-effect="non-scaling-stroke"/>'
    if (isRulerDrawing && Math.hypot(rp2.x - rp1.x, rp2.y - rp1.y) >= 8) {
      const angDeg = ((Math.atan2(rp2.y - rp1.y, rp2.x - rp1.x) * 180) / Math.PI).toFixed(2)
      const midX = (rp1.x + rp2.x) / 2
      const midY = Math.max(22, (rp1.y + rp2.y) / 2 - 14)
      const afs = Math.max(11, Math.round(cw * 0.013))
      const atxt = (Number(angDeg) > 0 ? '+' : '') + angDeg + '°'
      const apw = Math.max(afs * 4.4, atxt.length * afs * 0.65 + afs)
      const aph = Math.round(afs * 1.7)
      html +=
        '<g pointer-events="none"><rect x="' +
        (midX - apw / 2).toFixed(1) +
        '" y="' +
        (midY - aph).toFixed(1) +
        '" width="' +
        apw.toFixed(1) +
        '" height="' +
        aph +
        '" rx="' +
        Math.round(aph / 2) +
        '" fill="#0891b2" fill-opacity="0.92"/>' +
        '<text x="' +
        midX.toFixed(1) +
        '" y="' +
        (midY - aph * 0.3).toFixed(1) +
        '" text-anchor="middle" fill="#fff" font-size="' +
        afs +
        '" font-weight="600" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">' +
        atxt +
        '</text></g>'
    }
  }
  if (rp1) {
    html +=
      '<circle class="ruler-handle" data-handle="p1" cx="' +
      rp1.x +
      '" cy="' +
      rp1.y +
      '" r="' +
      Math.max(5, cw * 0.006) +
      '" fill="#06b6d4" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke"/>'
  }
  if (rp2) {
    html +=
      '<circle class="ruler-handle" data-handle="p2" cx="' +
      rp2.x +
      '" cy="' +
      rp2.y +
      '" r="' +
      Math.max(5, cw * 0.006) +
      '" fill="#06b6d4" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke"/>'
  }

  // Colorblind-safe vivid magenta #d81b60 for confirmed in-crop Markers; slate #94a3b8 out-of-crop
  const rDot = Math.max(4.8, cw * 0.0058)
  const fontPx = Math.max(13, Math.round(cw * 0.016))
  for (const mk of markers || []) {
    const p = forwardPoint({ x: mk.x, y: mk.y }, leveling)
    const inCrop = b && p.y >= b.y && p.y <= b.y + b.h
    const color = mk.confirmed ? (inCrop ? '#d81b60' : '#94a3b8') : '#9ca3af'
    if (isMerge) {
      html +=
        '<circle cx="' +
        p.x +
        '" cy="' +
        p.y +
        '" r="' +
        rDot +
        '" fill="' +
        color +
        '" stroke="#fff" stroke-width="1.6" vector-effect="non-scaling-stroke"/>' +
        '<text x="' +
        (p.x + rDot + 4) +
        '" y="' +
        (p.y + fontPx * 0.35) +
        '" font-size="' +
        fontPx +
        '" font-weight="700" fill="' +
        color +
        '" stroke="#fff" stroke-width="3" paint-order="stroke">' +
        (mk.kda ? formatKDa(mk.kda) + ' kDa' : '?') +
        '</text>'
    }
    if (mk.confirmed && inCrop && b) {
      html +=
        '<line x1="' +
        b.x +
        '" y1="' +
        p.y +
        '" x2="' +
        (b.x + b.w) +
        '" y2="' +
        p.y +
        '" stroke="#d81b60" stroke-width="1.0" stroke-dasharray="3 4" vector-effect="non-scaling-stroke" opacity="0.72"/>'
    }
  }

  if (b) {
    const strokeCol = draft.boxCheck?.valid === false ? '#e11d48' : '#2563eb'
    html +=
      '<rect x="' +
      b.x +
      '" y="' +
      b.y +
      '" width="' +
      b.w +
      '" height="' +
      b.h +
      '" fill="none" stroke="' +
      strokeCol +
      '" stroke-width="2" vector-effect="non-scaling-stroke"/>'
    for (let i = 1; i < count; i++)
      html +=
        '<path d="M' +
        (b.x + (i * b.w) / count) +
        ' ' +
        b.y +
        'v' +
        b.h +
        '" stroke="' +
        strokeCol +
        '" stroke-dasharray="4 5" stroke-width=".8" vector-effect="non-scaling-stroke" opacity=".65"/>'
    const laneFontPx = Math.max(
      22,
      Math.min(44, Math.round(Math.min(cw * 0.024, (b.w / Math.max(1, count)) * 0.42))),
    )
    const laneNumY = Math.max(laneFontPx + 4, b.y - Math.max(8, Math.round(laneFontPx * 0.28)))
    const laneStrokeW = Math.max(4, Math.round(laneFontPx * 0.14))
    for (let i = 0; i < count; i++) {
      const lx = b.x + ((i + 0.5) * b.w) / count
      html +=
        '<text x="' +
        lx.toFixed(1) +
        '" y="' +
        laneNumY.toFixed(1) +
        '" text-anchor="middle" font-size="' +
        laneFontPx +
        '" font-weight="700" fill="' +
        strokeCol +
        '" stroke="#fff" stroke-width="' +
        laneStrokeW +
        '" stroke-linejoin="round" paint-order="stroke">' +
        (i + 1) +
        '</text>'
    }

    const hr = Math.max(4.5, cw * 0.0046)
    for (const [cx, cy] of [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x, b.y + b.h],
      [b.x + b.w, b.y + b.h],
    ]) {
      html +=
        '<circle cx="' +
        cx +
        '" cy="' +
        cy +
        '" r="' +
        hr +
        '" fill="#fff" stroke="' +
        strokeCol +
        '" stroke-width="1.6" vector-effect="non-scaling-stroke"/>'
    }

    if (!isMerge && Array.isArray(bands) && bands.length) {
      bands.forEach((bd, idx) => {
        const by = b.y + b.h * Math.max(0.02, Math.min(0.98, Number(bd.t) || 0.5))
        html +=
          '<line x1="' +
          (b.x - 10) +
          '" y1="' +
          by +
          '" x2="' +
          b.x +
          '" y2="' +
          by +
          '" stroke="#d81b60" stroke-width="1.8" vector-effect="non-scaling-stroke"/>' +
          '<circle class="band-handle" data-band-idx="' +
          idx +
          '" cx="' +
          (b.x - 10) +
          '" cy="' +
          by +
          '" r="' +
          Math.max(4, cw * 0.0048) +
          '" fill="#d81b60" stroke="#fff" stroke-width="1.2" vector-effect="non-scaling-stroke"/>' +
          '<text x="' +
          (b.x - 18) +
          '" y="' +
          (by + fontPx * 0.34) +
          '" text-anchor="end" font-size="' +
          fontPx +
          '" font-weight="600" fill="#d81b60" stroke="#fff" stroke-width="2.5" paint-order="stroke">' +
          esc(bd.name || 'Band ' + (idx + 1)) +
          '</text>'
      })
    }
  }
  return html
}

function getSiblingExposures(f) {
  if (!f) return []
  const fk = familyKey(f)
  return panelRaws()
    .filter((g) => familyKey(g) === fk)
    .sort((a, b) => (a.exposureSec ?? 9999) - (b.exposureSec ?? 9999) || a.exposure.localeCompare(b.exposure, undefined, { numeric: true }))
}

function exposureSelectHtml(f, key = 'switchExp') {
  const sibs = getSiblingExposures(f)
  if (sibs.length <= 1) return tag(esc(f.exposure), 'blue')
  return (
    '<select class="exp-switch-sel" data-key="' +
    key +
    '" title="快速切换同组其他曝光时间（保持调平、选区与 Marker 不变）">' +
    sibs
      .map(
        (g) =>
          '<option value="' +
          files.indexOf(g) +
          '"' +
          (g.id === f.id ? ' selected' : '') +
          '>' +
          esc(g.exposure || g.file.name) +
          '</option>',
      )
      .join('') +
    '</select>'
  )
}

async function switchDraftExposure(newFileIdx) {
  if (!draft) return
  const newF = files[newFileIdx]
  if (!newF || newF.id === draft.f.id) return
  const newEcl = await load(newF)
  const sameDim = newF.w === draft.f.w && newF.h === draft.f.h
  const autoM = match(newF, panelFiles()).auto
  const keepM = autoM && autoM.w === newF.w && autoM.h === newF.h ? autoM : sameDim ? draft.m : null
  const newMergeData = keepM ? await load(keepM) : null
  draft.f = newF
  draft.eclData = newEcl
  draft.m = keepM
  draft.mergeData = newMergeData
  if (!sameDim) {
    draft.leveling = computeLeveling(newF.w, newF.h, null, null, 0, !!draft.leveling?.rot180)
    draft.box = null
    draft.exclusions = null
    draft.markers = []
    rebuildDraftImages(true)
    runDraftAnalysis({ keepBox: false, keepExclusions: false })
    setDefaultDraftView()
    toast('新曝光分辨率不同，已重新初始化选区')
  } else {
    rebuildDraftImages(false)
    runMultiBandCheck()
    updateDraftBoxCheck()
    toast('已切换曝光至 ' + newF.exposure + '（已保持当前视图、调平、选区与 Marker）')
  }
  render()
}

function dual() {
  if (!draft) return ''
  const { f, e, ref, leveling, view, tool, adjust } = draft
  const cw = leveling.canvasW
  const ch = leveling.canvasH
  const vb = view.box.join(' ')
  const toolCls = 'tool-' + tool
  const adjDesc = isDisplayAdjusted(adjust) ? describeDisplayAdjust(adjust) : ''
  return [e, ref]
    .map((src, i) => {
      const side = i ? 'merge' : 'ecl'
      const hiddenPeer = cropExpandSide && cropExpandSide !== side ? ' hidden-peer' : ''
      const isExp = cropExpandSide === side
      return src
        ? '<article class="compare' + hiddenPeer + '"><div class="lineup">' +
          row(
            (i ? 'Merge · 对照图' : 'ECL · 化学发光') +
              (isLeveled(leveling)
                ? tag(
                    leveling.rot180
                      ? Math.abs(leveling.angleDeg || 0) < 1e-4
                        ? '已旋 180° 原像素'
                        : '已旋 180° ' + (leveling.angleDeg >= 0 ? '+' : '') + leveling.angleDeg.toFixed(2) + '°'
                      : '已调平 ' + leveling.angleDeg.toFixed(2) + '°',
                    'blue',
                  )
                : tag('0° 原像素')) +
              (!i && adjDesc ? tag('整图线性: ' + adjDesc, 'amber') : ''),
          ) +
          (i
            ? '<div class="crop-zoom-bar" title="触控板双指捏合/⌘+滚轮缩放，放大后双指滑动或空格+拖拽平移，⌘+/⌘-/0 快捷键">' +
              btn('cropzoom:out', '−', 'outline', '缩小视野（⌘−）') +
              '<span class="crop-zoom-val" data-act="cropzoomreset" title="点击复位至膜区视图（快捷键 0）">' +
              Math.round((cw / Math.max(1, view.box[2])) * 100) +
              '%</span>' +
              btn('cropzoom:in', '+', 'outline', '放大视野（⌘+）') +
              btn(
                'togglewheelzoom',
                '滚轮缩放',
                cropWheelZoom ? 'blue' : 'outline',
                '开启后鼠标悬停图片区可直接滚轮局部缩放',
              ) +
              btn(
                'toggleexpand:merge',
                isExp ? '双图' : '展开',
                isExp ? 'blue' : 'outline',
                isExp ? '恢复 ECL 与 Merge 双图分屏' : '暂时单图放大 Merge 以便精细标定 Marker',
              ) +
              '</div>'
            : row(
                exposureSelectHtml(f, 'switchExp') +
                  btn(
                    'toggleexpand:ecl',
                    isExp ? '双图' : '展开',
                    isExp ? 'blue' : 'outline',
                    isExp ? '恢复 ECL 与 Merge 双图分屏' : '暂时单图放大 ECL',
                  ),
              )) +
          '</div><svg data-photo="1" data-side="' +
          side +
          '" class="' +
          toolCls +
          '" viewBox="' +
          vb +
          '"><image data-photo-img="' +
          side +
          '" width="' +
          cw +
          '" height="' +
          ch +
          '" href="' +
          src +
          '"/><g class="cropbox" data-merge="' +
          i +
          '">' +
          overlaySvg(!!i) +
          '</g></svg></article>'
        : '<div class="compare muted missing' + hiddenPeer + '">未选择 Merge · 仅可手动裁剪发光图（无法自动识别膜边界或标定真实 Marker）</div>'
    })
    .join('')
}

function crop() {
  if (!draft) return ''
  const {
    f,
    m,
    count,
    box,
    boxSource,
    boxCheck,
    detectedBands,
    bands,
    label,
    group,
    targetKDaText,
    antibodyId,
    editId,
    checked,
    tool,
    nudgeStep,
    adjust,
    view,
    leveling,
    analysis,
    membraneIndex,
    intervalIndex,
    exclusions,
    markers,
    markerPreset,
    markerPickKda,
    markerRefSide,
    legacyMw,
    legacyUnverified,
  } = draft
  const cw = leveling.canvasW
  const ch = leveling.canvasH

  const candidates = files
    .filter((g) => g.merge && f.w === g.w && f.h === g.h)
    .sort((a, b) => Number(b.key === f.key) - Number(a.key === f.key))
  const picks = pick(
    'merge',
    'Merge 候选',
    [
      [-1, '不使用 Merge'],
      ...candidates.map((g) => [files.indexOf(g), (g.key === f.key ? '★ ' : '') + g.file.name]),
    ],
    files.indexOf(m),
  )

  const toolButtons = [
    ['ruler', '① 调平'],
    ['exclude', '② 禁选'],
    ['crop', '③ 选区'],
    ['marker', '④ Marker'],
  ]
    .map(([k, t]) => btn('tool:' + k, t, tool === k ? 'active' : ''))
    .join('') +
    btn(
      'jumpAdjust',
      '⑤ 调亮' + (isDisplayAdjusted(adjust) ? '<i class="adj-dot"></i>' : ''),
      '',
      '跳转至右侧「显示亮度与对比度」调节对比度与亮度',
    )

  let statusHtml = ''
  if (analysis) {
    const softEdgeOnly =
      analysis.ok &&
      boxSource !== 'auto' &&
      !boxCheck?.hasExclusionOverlap &&
      !analysis.tiltWarning &&
      boxCheck &&
      !boxCheck.valid
    if (softEdgeOnly) {
      statusHtml = memHintDismissed
        ? ''
        : '<div class="mem-hint-soft"><span>选区略有超出自动识别膜边缘（若含空白/IgG 道属正常现象）</span>' +
          btn('dismissMemHint', '忽略', 'link') +
          '</div>'
    } else {
      const cls = analysis.ok && boxCheck?.valid ? (analysis.tiltWarning ? 'warn' : 'ok') : 'warn'
      const headline = analysis.ok
        ? boxSource === 'auto'
          ? '已基于 Merge 膜边界与 Marker 安全识别'
          : boxCheck?.hasExclusionOverlap
            ? '人工选区已触及 Marker 禁选区（标红提示，可继续保留）'
            : '当前为人工选区'
        : '未自动生成选框，请手动框选'
      const reasons = [...(analysis.reasons || []), ...(boxCheck && !boxCheck.valid ? boxCheck.reasons : [])]
      const uniqReasons = Array.from(new Set(reasons)).filter(
        (r) => !(isLeveled(leveling) && /检测到膜倾斜/.test(String(r))),
      )
      statusHtml =
        '<div class="banner ' +
        cls +
        '"><b>' +
        headline +
        '</b>' +
        (uniqReasons.length
          ? '<ul>' + uniqReasons.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>'
          : '') +
        (draft.autoLevelInfo && isLeveled(leveling)
          ? '<div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap"><span>已按' +
            (draft.autoLevelInfo.source === 'band' ? '主条带' : '膜边界') +
            '自动调平 <b>' +
            leveling.angleDeg.toFixed(2) +
            '°</b></span>' +
            btn('rulerZero', '归零 0°', 'outline sm') +
            '</div>'
          : '') +
        (analysis.tiltWarning && !isLeveled(leveling)
          ? '<div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">' +
            btn('autolevelnow', '一键自动调平', 'outline') +
            btn('tool:ruler', '两点标尺调平', 'outline') +
            '</div>'
          : '') +
        '</div>'
    }
    if (analysis.membranes?.length > 1) {
      statusHtml += field(
        '选择膜片',
        pick(
          'membrane',
          '选择膜片',
          analysis.membranes.map((mm, idx) => [
            idx,
            '膜片 ' + (idx + 1) + ' (' + Math.round(mm.areaRatio * 100) + '%)',
          ]),
          membraneIndex,
        ),
      )
    }
    if (analysis.intervals?.length > 1) {
      statusHtml += field(
        '样本区间',
        pick(
          'interval',
          '样本区间',
          analysis.intervals.map((iv, idx) => [
            idx,
            '区间 ' + (idx + 1) + ' (' + iv.x1 + '–' + iv.x2 + ' px)',
          ]),
          intervalIndex,
        ),
      )
    }
  }

  const levHtml =
    field(
      '进入时自动调平',
      btn('toggleautolevel', '', 'switch ' + (autoLevelEnabled ? 'on' : ''), '开启后，进入双图裁剪时自动按主条带或膜边界倾角拉平（0.6°–12°）'),
    ) +
    num('angle', '旋转角度', Math.round(leveling.angleDeg * 100) / 100, -45, 45, 0.1, '°') +
    '<div class="row tools">' +
    btn('autolevelnow', '自动调平', 'outline', '按当前主条带（或膜边界）自动测角并拉平') +
    btn(
      'tool:ruler',
      tool === 'ruler' ? '标尺取两点（进行中）' : '标尺取两点',
      tool === 'ruler' ? 'blue' : 'outline',
    ) +
    btn('rulerUndo', '撤销', 'outline', '', !draft.rulerHistory.length) +
    btn('rulerZero', '归零 0°', 'outline', '', !isLeveled(leveling) && !leveling.p1) +
    btn(
      'togglerot180',
      leveling.rot180 ? '旋转 180° ✓' : '旋转 180°',
      leveling.rot180 ? 'blue' : 'outline',
      '膜放反时无损旋转 180°（ECL 与 Merge 同步旋转，0° 微调时零插值）',
    ) +
    (leveling.rot180
      ? btn(
          'saverot180',
          '另存旋转原图 (.tif)',
          'outline',
          '将旋转 180° 后的 ECL' + (draft.mergeData ? ' 与配对 Merge 一起' : '') + '无损另存为新 TIFF（_rot180.tif），不覆盖原文件',
        )
      : '') +
    '</div>' +
    (leveling.rot180 && Math.abs(leveling.angleDeg || 0) < 1e-4
      ? '<div class="banner info">已无损旋转 180°（ECL 与 Merge 同步，零插值原像素，原 TIFF 不变）。</div>'
      : isLeveled(leveling)
        ? '<div class="banner info">已对 ECL 与 Merge 施加同一刚性旋转（双线性单次采样，原 TIFF 不变）。</div>'
        : '<p class="muted" style="margin:6px 0 0">0° 时按原像素精确复制；两点标定完成后自动退出调平。</p>')

  const adjHtml =
    field(
      '整图反相 (Invert)',
      btn('adjinvert', '', 'switch ' + (adjust.invert ? 'on' : ''), '整图线性反相'),
    ) +
    '<div class="adj-row"><div class="lineup"><small>黑场 Min</small><small id="adj-min-val">' +
    adjust.min +
    '</small></div><input type="range" data-key="adjmin" min="0" max="250" step="1" value="' +
    adjust.min +
    '"></div>' +
    '<div class="adj-row"><div class="lineup"><small>白场 Max</small><small id="adj-max-val">' +
    adjust.max +
    '</small></div><input type="range" data-key="adjmax" min="5" max="255" step="1" value="' +
    adjust.max +
    '"></div>' +
    '<div class="row tools">' +
    btn('adjreset', '还原线性 (0–255)', 'outline', '', !isDisplayAdjusted(adjust)) +
    '</div>' +
    '<p class="muted" style="margin:6px 0 0">科研合规：仅允许整张图均一线性 Min/Max 与反相（禁止局部修饰/非线性曲线）；定量严格使用未调原像素，参数自动记录于 Source Data 与 Methods。</p>'

  const exHtml =
    '<div class="ex-list">' +
    ((exclusions || []).length
      ? exclusions
          .map(
            (ex, idx) =>
              '<div class="ex-item"><span>' +
              ({ left: '左侧', right: '右侧', middle: '中间' }[ex.side] || '自定义') +
              ' Marker</span><span class="mk-meta">' +
              ex.x1 +
              '–' +
              ex.x2 +
              ' px</span>' +
              icon('delex:' + idx, 'x', '删除禁选区') +
              '</div>',
          )
          .join('')
      : '<small class="muted">暂无 Marker 禁选区。点右侧按钮或在图中水平拖动添加。</small>') +
    '</div>' +
    '<div class="row tools">' +
    btn(
      tool === 'exclude' ? 'tool:crop' : 'tool:exclude',
      tool === 'exclude' ? '取消新增禁选区' : '＋ 新增禁选区',
      tool === 'exclude' ? 'blue' : 'outline',
      tool === 'exclude' ? '点击或按 Esc 退出禁选模式，返回选区模式' : '在画布上水平拖动新增 Marker 禁选列（松手后自动切回选区）',
    ) +
    '<small class="muted">' +
    (tool === 'exclude' ? '左图水平拖动框选，松手自动返回' : '橙色边缘可直接拖拽') +
    '</small></div>'

  const grid = box
    ? ['x', 'y', 'w', 'h']
        .map((k, i) => num('box' + k, ['左', '上', '宽', '高'][i], box[k], i < 2 ? 0 : 2, i % 2 ? ch : cw))
        .join('')
    : '<p class="muted" style="margin:8px 0">当前无选区：请在左图拖动绘制矩形选区。</p>'

  const stepChips =
    '<div class="field"><span>方向键步幅</span><div class="preset-chips" style="margin:0">' +
    [1, 2, 5, 10]
      .map((st) => btn('nudge:' + st, st + 'px', nudgeStep === st ? 'active' : ''))
      .join('') +
    '</div></div>'

  const hasFamilySaved = familyParams.has(familyKey(f))
  const reuseHtml =
    '<div class="row tools">' +
    (hasFamilySaved
      ? btn('applyFamily', '沿用同膜参数', 'outline', '套用同蛋白膜的调平、禁选区、选区与 Marker')
      : '') +
    (s.rows.length ? btn('apply', '沿用上一行选区', 'outline') : '') +
    (s.rows.length && box
      ? btn(
          'alignheight',
          '对齐单带参考高度',
          'outline',
          '按本 Panel 已有单带纵横比居中调整裁剪框高度，不拉伸像素',
        )
      : '') +
    '</div>'

  let multiBandHtml = ''
  if (detectedBands?.count >= 2 && !bands.length) {
    const kdaDesc = detectedBands.bands
      .map((b, idx) => (b.estKDa ? '约 ' + b.estKDa + ' kDa' : '条带 ' + (idx + 1)))
      .join(' / ')
    multiBandHtml +=
      '<div class="banner info"><b>检测到 ' +
      detectedBands.count +
      ' 条明显条带</b>（' +
      esc(kdaDesc) +
      '），是否分别标注（如 FL / N）？<div style="margin-top:6px">' +
      btn('splitBands', '一键拆分多条带标注', 'primary') +
      '</div></div>'
  }
  if (bands.length) {
    multiBandHtml +=
      '<div class="mk-list">' +
      bands
        .map(
          (bd, idx) =>
            '<div class="mk-item">' +
            '<input type="text" class="band-name-inp" data-band-name="' +
            idx +
            '" value="' +
            esc(bd.name || '') +
            '" placeholder="条带名">' +
            '<input type="number" step="0.5" min="1" max="2000" data-band-kda="' +
            idx +
            '" value="' +
            (bd.kda ?? '') +
            '" placeholder="kDa">' +
            '<input type="number" step="1" min="2" max="98" data-band-t="' +
            idx +
            '" value="' +
            Math.round((bd.t ?? 0.5) * 100) +
            '" title="纵向位置 %">%' +
            icon('delband:' + idx, 'x', '删除子条带') +
            '</div>',
        )
        .join('') +
      '</div>'
  }
  multiBandHtml +=
    '<div class="row tools">' +
    btn('addBand', '＋ 添加子条带（样式 A 左侧对齐）', 'link') +
    (bands.length ? btn('clearBands', '清除子条带', 'link') : '') +
    '</div>'

  const presetValues = customPresets[markerPreset] || []
  const proj = box
    ? projectMarkersToCrop(markers, box, leveling, markerRefSide)
    : { visible: [], hidden: [] }
  const visibleIds = new Set(proj.visible.map((v) => v.id))

  const markerChips = presetValues.length
    ? '<div class="preset-chips">' +
      presetValues
        .map((v) => btn('pickkda:' + v, String(v), Number(markerPickKda) === v ? 'active' : ''))
        .join('') +
      '</div>'
    : '<div style="margin:4px 0 6px">' +
      btn('editmkpreset:' + encodeURIComponent(markerPreset), '+ 配置「' + markerPreset + '」梯带 kDa', 'link') +
      '</div>'

  const mkItemsHtml = markers.length
    ? '<div class="mk-list">' +
      markers
        .map((mk) => {
          const isVis = visibleIds.has(mk.id)
          const stText = !mk.confirmed
            ? '未确认'
            : !box
              ? '待选区'
              : isVis
                ? '主图可见'
                : '超出高度'
          return (
            '<div class="mk-item">' +
            '<input type="checkbox" data-mk-confirm="' +
            esc(mk.id) +
            '" ' +
            (mk.confirmed ? 'checked' : '') +
            ' title="确认此 Marker 参考点">' +
            '<input type="number" step="0.5" min="1" max="2000" data-mk-kda="' +
            esc(mk.id) +
            '" value="' +
            (mk.kda || '') +
            '" placeholder="kDa">' +
            '<span class="mk-meta">' +
            esc(stText) +
            '</span>' +
            icon('delmk:' + mk.id, 'x', '删除 Marker 点') +
            '</div>'
          )
        })
        .join('') +
      '</div>'
    : '<p class="muted" style="margin:6px 0 0">点击上方任意 kDa 按钮即自动进入标定模式，再点 Merge 对应梯带（品红标注）。</p>'

  const hiddenWarn =
    proj.hidden.length > 0
      ? '<div class="banner info">' +
        proj.hidden.length +
        ' 个已确认 Marker 落在当前裁剪高度之外，已在主图隐藏并在来源图保留。</div>'
      : ''

  const legacyWarn =
    legacyUnverified && legacyMw
      ? '<div class="banner warn">旧工程遗留手动值：' +
        esc(legacyMw) +
        ' kDa（未标定真实坐标，待复核）。添加已确认 Marker 后将自动替代。</div>'
      : ''

  const normCheck = normalizeProteinName(label, prefs.proteinMap)
  const normSuggestion = normCheck.changed
    ? '<div class="row" style="margin-top:5px">' +
      btn('normDraftLabel:' + normCheck.normalized, '规范为 ' + esc(normCheck.normalized), 'blue') +
      '</div>'
    : ''

  const canCommit = !!(checked && box && label.trim() && box.w >= count && Number.isInteger(count))

  const satInfo =
    box && draft.eclData?.pixels
      ? (() => {
          const patch = cropLeveledPixels(draft.eclData, box, leveling, 255)
          const px = patch.pixels
          if (!px || !px.length) return { saturated: false, ratio: 0, count: 0 }
          const bgSamp = []
          for (let k = 0; k < px.length; k += Math.max(1, Math.floor(px.length / 400))) bgSamp.push(px[k])
          bgSamp.sort((a, b) => a - b)
          const bg = bgSamp[Math.floor(bgSamp.length * 0.85)] || 240
          let sat = 0,
            sig = 0
          for (let k = 0; k < px.length; k++) {
            if (px[k] === 0) sat++
            if (bg - px[k] >= 25) sig++
          }
          const ratio = sig >= 10 ? sat / sig : 0
          return { saturated: sat >= 20 && ratio >= 0.15, ratio, count: sat }
        })()
      : { saturated: false, ratio: 0, count: 0 }
  const satWarnHtml = satInfo.saturated
    ? '<div class="sat-warn"><span>⚠ 条带核心 ' +
      (satInfo.ratio * 100).toFixed(1) +
      '% 像素已触底（灰度=0），定量可能偏低</span>' +
      (getSiblingExposures(f).length > 1 ? btn('compareExp', '切短曝光', 'outline') : '') +
      '</div>'
    : ''

  return (
    '<main><div class="toolbar crop-tb">' +
    row(
      '<span class="crop-prot-name" title="' +
        esc(f.label) +
        '">' +
        esc(f.label) +
        '</span>' +
        (getSiblingExposures(f).length > 1
          ? btn('compareExp', '对比', 'outline', '并排对比同膜各曝光时间的当前选区条带')
          : '') +
        '<div class="tool-seg">' +
        toolButtons +
        '</div>' +
        '<div class="lane-num-wrap" title="不含 Marker 的样品泳道数；支持上下箭头、直接输入或鼠标滚轮调整"><span>样品泳道</span>' +
        '<input type="number" class="lane-num-inp" data-key="dcount" min="1" max="30" value="' +
        count +
        '" aria-label="样品泳道数">' +
        '</div>' +
        btn('reestlanes', '自动测道', 'outline', '优先基于内参（Actin/GAPDH/Tubulin 等）及多张发光图周期条带估算样品泳道数（自动排除 Marker）'),
    ) +
    row(
      btn('resetcrop', '↺', 'outline crop-reset-btn', '一键还原当前裁剪框、调平角度、禁选区与亮度到自动识别默认状态') +
        btn('redetect', '重识', 'outline', '基于当前 Merge、调平与禁选区重新识别') +
        btn(
          'toggleviewmode',
          view.mode === 'fit' ? '膜区' : '全画幅',
          view.mode === 'fit' ? 'blue' : 'outline',
          '在膜区聚焦视图与全画幅视图之间切换',
        ) +
        btn(
          'togglecroplayout',
          cropLayout === 'side' ? '上下排' : '左右排',
          'outline',
          '切换双图裁剪画布左右并排 / 上下叠放',
        ) +
        btn('page0', '换图', 'outline'),
    ) +
    '</div><div class="view' +
    (cropLayout === 'side' ? ' crop-side' : '') +
    (cropExpandSide ? ' single-expanded' : '') +
    '">' +
    dual() +
    '</div><div class="hint"><span class="crop-hint-text">' +
    getHintByTool(tool) +
    '</span><br><small>' +
    esc(f.path + f.file.name) +
    '</small></div></main><aside><div class="bar"><strong>同步裁剪</strong>' +
    row(secToggleAllBtn() + tag(cw + ' × ' + ch)) +
    '</div><div class="scroll">' +
    groupDatalistHtml() +
    sec(
      '图像配对与识别',
      picks +
        (m ? '<div class="fname">' + esc(m.path + m.file.name) + '</div>' : '') +
        (m && (m.key !== f.key || m.copy || f.copy)
          ? '<small class="amber">请核实文件名差异</small>'
          : '') +
        statusHtml +
        satWarnHtml +
        (() => {
          const raws = panelRaws()
          if (!raws.length) return ''
          const lcOpts = [
            ['', '自动识别（内参优先 / 最多条带）'],
            ...raws.map((rf) => {
              const dispName = rf.label || rf.file?.name || '未命名'
              const isLC = isLoadingControlName(dispName) || isLoadingControlName(rf.file?.name || '')
              const expTxt = rf.exposure ? ' · ' + rf.exposure : ''
              return [rf.id, (isLC ? '★ ' : '') + dispName + expTxt]
            }),
          ]
          return (
            '<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">' +
            field('本次实验内参', pick('panellc', '本次实验内参', lcOpts, s.loadingControlFileId || '')) +
            '<small class="muted">选定内参后自动测定并锁定整个 Panel 的样品泳道数</small>' +
            '</div>'
          )
        })(),
    ) +
    sec('① 两点标尺调平', levHtml, ' data-panel-tool="ruler"') +
    sec('② Marker 禁选区', exHtml, ' data-panel-tool="exclude"') +
    sec(
      '③ 选区与多条带' +
        row(
          tag(
            box ? (boxSource === 'auto' ? '自动建议' : '人工选区') : '待框选',
            boxSource === 'auto' ? 'blue' : 'amber',
          ),
        ),
      '<div class="xy">' +
        grid +
        '</div>' +
        stepChips +
        num('dcount', '样品泳道', count, 1, 30) +
        '<small>' +
        (s.laneCountLocked && s.laneCountSource
          ? '全 Panel 锁定（参考：' + esc(s.laneCountSource) + '），修改即同步全 Panel'
          : '全 Panel 同步，优先按内参锁定，可随时手动修改') +
        (analysis?.detectedPeaks
          ? ' · 检测到 ' + analysis.detectedPeaks + ' 个强信号峰（空白/KO 道请核对上方序号）'
          : '') +
        '</small>' +
        reuseHtml +
        multiBandHtml,
      ' data-panel-tool="crop"',
    ) +
    sec(
      '④ 真实 Marker 标定' +
        row(
          btn(
            'tool:marker',
            tool === 'marker' ? '完成标定' : '点选标定',
            tool === 'marker' ? 'blue' : 'link',
            tool === 'marker' ? '点击结束标定并返回选区模式（也可按 Esc）' : '进入 Marker 标定模式',
          ) +
            btn(
              'importmk',
              '候选点',
              'link',
              '从 Merge 自动检测的 Marker 柱导入未确认候选点',
              !(exclusions || []).some((e) => e.bands?.length),
            ),
        ),
      field(
        'Marker 预设',
        '<div class="row" style="gap:6px;width:100%">' +
          '<div style="flex:1;min-width:0">' +
          pick(
            'mkpreset',
            'Marker 预设',
            Object.keys(customPresets).map((k) => [k, k]),
            markerPreset,
          ) +
          '</div>' +
          btn('openmkpresets', '管理', 'outline', '增减商品化 Marker、设为默认或自定义梯带') +
          '</div>',
      ) +
        field(
          '点击赋值 kDa',
          '<span class="num"><input data-key="mkpick" aria-label="点击赋值 kDa" type="number" min="1" max="2000" step="0.5" value="' +
            esc(markerPickKda) +
            '">kDa</span>',
        ) +
        markerChips +
        field(
          '参考侧',
          pick(
            'mkside',
            '参考侧',
            [
              ['all', '全部已确认'],
              ['left', '仅左侧梯'],
              ['right', '仅右侧梯'],
              ['middle', '仅中间梯'],
            ],
            markerRefSide,
          ),
        ) +
        mkItemsHtml +
        hiddenWarn +
        legacyWarn,
      ' data-panel-tool="marker"',
    ) +
    sec(
      '⑤ 图层标注与排序',
      field('蛋白名称', control('dlabel', label, '蛋白名称')) +
        normSuggestion +
        field(
          '实验分组',
          control('dgroup', group, '分组名称', 'txt', 32, '如 WCL / SN', 'list="group-dict-list"'),
        ) +
        groupChipsHtml(group, 'pickdgroup') +
        field(
          '理论分子量',
          control('dtarget', targetKDaText, '理论分子量', 'txt', 28, '如 53 或 53, 32'),
        ) +
        antibodySelectHtml('dantibody', antibodyId, 'syncabname:draft'),
    ) +
    sec('⑥ 显示亮度与对比度（可选）', adjHtml, ' data-panel-tool="adjust"') +
    '</div><div class="confirm"><label><input type="checkbox" id="confirm" ' +
    (checked ? 'checked' : '') +
    '> 已核对来源、膜边界、选区与泳道顺序</label>' +
    btn('commit', editId ? '更新图层' : '添加到组图', 'primary widebtn', '', !canCommit) +
    '</div></aside>'
  )
}

function updateOverlaysOnly(resetConfirm = true) {
  for (const g of $$('.cropbox')) g.innerHTML = overlaySvg(g.dataset.merge === '1')
  if (draft.box) {
    for (const k of ['x', 'y', 'w', 'h']) {
      const inp = $('[data-key=box' + k + ']')
      if (inp && document.activeElement !== inp) inp.value = draft.box[k]
    }
  }
  if (resetConfirm) {
    draft.checked = false
    const cf = $('#confirm')
    if (cf) cf.checked = false
    const cm = $('[data-act=commit]')
    if (cm) cm.disabled = true
  }
}

function updateEclImageOnly() {
  if (!draft) return
  draft.e = raster(draft.eclData, null, 1400, draft.leveling, 255, draft.adjust)
  const imgEl = $('[data-photo-img="ecl"]')
  if (imgEl) imgEl.setAttribute('href', draft.e)
  const minVal = $('#adj-min-val')
  if (minVal) minVal.textContent = String(draft.adjust.min)
  const maxVal = $('#adj-max-val')
  if (maxVal) maxVal.textContent = String(draft.adjust.max)
}

function applyViewBoxDirectly() {
  const vb = draft.view.box.join(' ')
  for (const el of $$('[data-photo]')) el.setAttribute('viewBox', vb)
  const pct = Math.round((draft.leveling.canvasW / Math.max(1, draft.view.box[2])) * 100) + '%'
  for (const el of $$('.crop-zoom-val')) el.textContent = pct
}

function zoomDraftAt(factor, clientX = null, clientY = null, svgEl = null) {
  if (!draft) return
  const cw = draft.leveling.canvasW
  const ch = draft.leveling.canvasH
  const [vx, vy, vw, vh] = draft.view.box
  const aspect = vw / Math.max(1, vh)
  const targetW = Math.max(cw / 8, Math.min(cw, vw / factor))
  const targetH = Math.min(ch, targetW / aspect)
  let cx = vx + vw / 2
  let cy = vy + vh / 2
  if (clientX != null && clientY != null && svgEl) {
    const pt = relative(svgEl, { clientX, clientY })
    cx = pt.x
    cy = pt.y
  }
  const rx = (cx - vx) / Math.max(1, vw)
  const ry = (cy - vy) / Math.max(1, vh)
  let nx = cx - rx * targetW
  let ny = cy - ry * targetH
  nx = Math.max(0, Math.min(cw - targetW, nx))
  ny = Math.max(0, Math.min(ch - targetH, ny))
  draft.view = {
    mode: targetW >= cw - 1 ? 'fit' : 'custom',
    box: [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10, Math.round(targetW * 10) / 10, Math.round(targetH * 10) / 10],
  }
  applyViewBoxDirectly()
}

function panDraftBy(dxClient, dyClient, svgEl) {
  if (!draft || !svgEl) return
  const rect = svgEl.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const cw = draft.leveling.canvasW
  const ch = draft.leveling.canvasH
  const [vx, vy, vw, vh] = draft.view.box
  const scaleX = vw / rect.width
  const scaleY = vh / rect.height
  const nx = Math.max(0, Math.min(cw - vw, vx + dxClient * scaleX))
  const ny = Math.max(0, Math.min(ch - vh, vy + dyClient * scaleY))
  draft.view = {
    mode: vw >= cw - 1 ? 'fit' : 'custom',
    box: [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10, vw, vh],
  }
  applyViewBoxDirectly()
}

function refreshAsideOnly() {
  const side = $('aside:last-child .scroll')
  const y = side ? side.scrollTop : 0
  const tmp = document.createElement('div')
  tmp.innerHTML = crop()
  const newAside = tmp.querySelector('aside')
  const curAside = $('aside:last-child')
  if (newAside && curAside) {
    curAside.replaceWith(newAside)
    const newScroll = $('aside:last-child .scroll')
    if (newScroll) newScroll.scrollTop = y
  }
}

function relative(svgEl, e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svgEl.getScreenCTM().inverse())
  return { x: p.x, y: p.y }
}

function svgPxTolerance(svgEl, cssPx = 9) {
  const ctm = svgEl.getScreenCTM()
  if (!ctm || !ctm.a) return 10
  return Math.max(4, cssPx / Math.abs(ctm.a))
}

function hitTestExclusionEdge(pt, tol) {
  for (let i = 0; i < (draft.exclusions || []).length; i++) {
    const ex = draft.exclusions[i]
    if (Math.abs(pt.x - ex.x1) <= tol) return { idx: i, side: 'x1' }
    if (Math.abs(pt.x - ex.x2) <= tol) return { idx: i, side: 'x2' }
  }
  return null
}

function hitTestCropBox(pt, box, tol, cornerTol = tol * 1.65) {
  if (!box) return null
  if (Math.hypot(pt.x - box.x, pt.y - box.y) <= cornerTol) return 'nw'
  if (Math.hypot(pt.x - (box.x + box.w), pt.y - box.y) <= cornerTol) return 'ne'
  if (Math.hypot(pt.x - box.x, pt.y - (box.y + box.h)) <= cornerTol) return 'sw'
  if (Math.hypot(pt.x - (box.x + box.w), pt.y - (box.y + box.h)) <= cornerTol) return 'se'
  const nearL = Math.abs(pt.x - box.x) <= tol
  const nearR = Math.abs(pt.x - (box.x + box.w)) <= tol
  const nearT = Math.abs(pt.y - box.y) <= tol
  const nearB = Math.abs(pt.y - (box.y + box.h)) <= tol
  const inX = pt.x >= box.x - tol && pt.x <= box.x + box.w + tol
  const inY = pt.y >= box.y - tol && pt.y <= box.y + box.h + tol
  if (nearT && inX) return 'n'
  if (nearB && inX) return 's'
  if (nearL && inY) return 'w'
  if (nearR && inY) return 'e'
  if (pt.x > box.x && pt.x < box.x + box.w && pt.y > box.y && pt.y < box.y + box.h) return 'move'
  return null
}

const cursorByHit = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  move: 'move',
}

function applyLevelingUpdate(newLev) {
  draft.rulerHistory.push({ ...draft.leveling })
  if (draft.rulerHistory.length > 20) draft.rulerHistory.shift()
  draft.leveling = newLev
  draft.rulerPendingP1 = null
  draft.tool = 'crop'
  draft.checked = false
  rebuildDraftImages(true)
  runDraftAnalysis({ keepBox: false, keepExclusions: false })
  setDefaultDraftView()
  render()
}

function handleComposeRowPointerDown(e) {
  const rowEl = e.target.closest('.sheet svg [data-row]')
  if (!rowEl || focus || e.button !== 0 || mode !== 2 || !lastScene) return
  const fromIdx = Number(rowEl.dataset.row)
  if (!Number.isInteger(fromIdx) || fromIdx < 0 || fromIdx >= s.rows.length) return
  const svgEl = $('.sheet > svg')
  if (!svgEl) return
  const pt = relative(svgEl, e)
  canvasRowDrag = {
    svgEl,
    fromIdx,
    startY: pt.y,
    startClientY: e.clientY,
    curY: pt.y,
    toIdx: fromIdx,
    active: false,
  }
  svgEl.setPointerCapture(e.pointerId)
}

function updateCanvasDragOverlay() {
  if (!canvasRowDrag || !lastScene) return
  const { svgEl, fromIdx, toIdx } = canvasRowDrag
  let lineEl = svgEl.querySelector('.canvas-drop-line')
  if (!lineEl) {
    lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    lineEl.setAttribute('class', 'canvas-drop-line')
    lineEl.setAttribute('stroke', '#3262ed')
    lineEl.setAttribute('stroke-width', '1.8')
    svgEl.appendChild(lineEl)
  }
  const rb = lastScene.rowBounds
  if (!rb.length) return
  const x1 = Math.max(4, rb[0].x - 30)
  const x2 = rb[0].x + rb[0].w + 26
  let yLine = rb[0].y - 1
  if (toIdx >= rb.length) {
    const last = rb[rb.length - 1]
    yLine = last.y + last.h + 1
  } else {
    yLine = rb[toIdx].y - 1
  }
  lineEl.setAttribute('x1', x1)
  lineEl.setAttribute('x2', x2)
  lineEl.setAttribute('y1', yLine)
  lineEl.setAttribute('y2', yLine)
  for (const el of svgEl.querySelectorAll('[data-row]')) {
    el.style.opacity = Number(el.dataset.row) === fromIdx ? '0.45' : ''
  }
}

document.onpointerdown = (e) => {
  // Reliable double-click detector in Compose preview (PointerEvent.detail is 0 across browsers,
  // and clicking an unselected row triggers render() before native dblclick fires)
  if (mode === 2 && !focus && e.button === 0) {
    const annEl = e.target.closest('.sheet svg [data-ann-id]')
    const clEl = !annEl ? e.target.closest('.sheet svg [data-cellline]') : null
    const grpEl = !annEl && !clEl ? e.target.closest('.sheet svg [data-group-label]') : null
    const labelEl = !annEl && !clEl && !grpEl ? e.target.closest('.sheet svg [data-edit-label]') : null
    const condEl = !annEl && !clEl && !grpEl && !labelEl ? e.target.closest('.sheet svg [data-cond-row]') : null
    const kdaEl = !annEl && !clEl && !grpEl && !labelEl && !condEl ? e.target.closest('.sheet svg [data-kda-row]') : null
    const blotEl =
      !annEl && !clEl && !grpEl && !labelEl && !condEl && !kdaEl
        ? e.target.closest('.sheet svg [data-blot-img]')
        : null
    let tapKey = ''
    if (annEl) tapKey = 'ann:' + annEl.dataset.annId
    else if (clEl) tapKey = 'cl'
    else if (grpEl) tapKey = 'grp:' + (grpEl.dataset.groupLabel || '')
    else if (labelEl)
      tapKey =
        'lbl:' +
        labelEl.dataset.row +
        ':' +
        (labelEl.dataset.bandLabel || labelEl.dataset.bandId || '')
    else if (condEl) tapKey = 'cond:' + condEl.dataset.condRow + ':' + condEl.dataset.condCol
    else if (kdaEl) tapKey = 'kda:' + kdaEl.dataset.kdaRow
    else if (blotEl) tapKey = 'blot:' + blotEl.dataset.row

    if (tapKey) {
      const now = Date.now()
      const isDoubleTap = lastComposeTap.key === tapKey && now - lastComposeTap.time <= 380
      lastComposeTap = isDoubleTap ? { key: '', time: 0 } : { key: tapKey, time: now }
      if (isDoubleTap) {
        e.preventDefault()
        if (annEl) {
          openInlineAnnEditor(annEl.dataset.annId)
          return
        }
        if (clEl) {
          const posOpts = [
            ['top', '顶部居中'],
            ['bar', '顶部通栏横线'],
            ['bottom-center', '底部居中'],
            ['bottom-left', '底部左对齐'],
          ]
            .map(
              ([k, lbl]) =>
                '<option value="' + k + '"' + ((s.cellLinePos || 'top') === k ? ' selected' : '') + '>' + lbl + '</option>',
            )
            .join('')
          dialog(
            '编辑细胞系 / 体系标题（全局同步）',
            field(
              '标题文字',
              '<input id="inline-cellline-inp" type="text" class="txt" value="' +
                esc(s.cellLine || '') +
                '" style="flex:1">',
            ) +
              field('位置', '<select id="inline-cellline-pos" class="txt" style="flex:1">' + posOpts + '</select>') +
              field(
                '字号 (pt，0=自动)',
                '<input id="inline-cellline-size" type="number" class="txt" min="0" max="18" step="0.5" value="' +
                  esc(s.cellLineSize || 0) +
                  '" style="width:90px">',
              ) +
              '<div class="row" style="margin-top:8px;gap:14px">' +
              '<label class="dotsync-lbl"><input type="checkbox" id="inline-cellline-bold" ' +
              (s.cellLineBold !== false ? 'checked' : '') +
              '> 加粗</label>' +
              '<label class="dotsync-lbl"><input type="checkbox" id="inline-cellline-italic" ' +
              (s.cellLineItalic ? 'checked' : '') +
              '> 斜体</label>' +
              '</div>' +
              '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
              btn('close', '取消', 'outline') +
              btn('saveInlineCellLine', '保存并同步', 'primary') +
              '</div>',
          )
          setTimeout(() => {
            const inp = $('#inline-cellline-inp')
            if (inp) {
              inp.focus()
              inp.select()
              inp.onkeydown = (ev) => {
                if (ev.key === 'Enter') run('saveInlineCellLine')
              }
            }
          }, 20)
          return
        }
        if (grpEl) {
          const oldGrp = grpEl.dataset.groupLabel || ''
          dialog(
            '重命名实验分组（同步该组全部条带）',
            field(
              '分组名称',
              '<input id="inline-group-inp" type="text" class="txt" value="' +
                esc(oldGrp) +
                '" style="flex:1">',
            ) +
              '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
              btn('close', '取消', 'outline') +
              btn('saveInlineGroup:' + encodeURIComponent(oldGrp), '确定', 'primary') +
              '</div>',
          )
          setTimeout(() => {
            const inp = $('#inline-group-inp')
            if (inp) {
              inp.focus()
              inp.select()
              inp.onkeydown = (ev) => {
                if (ev.key === 'Enter') run('saveInlineGroup:' + encodeURIComponent(oldGrp))
              }
            }
          }, 20)
          return
        }
        if (labelEl) {
          const rowIdx = Number(labelEl.dataset.row)
          const r = s.rows[rowIdx]
          if (r) {
            selId = r.id
            const bandId = labelEl.dataset.bandLabel || labelEl.dataset.bandId
            const bandIdx = bandId
              ? (r.bands || []).findIndex((b, idx) => (b.id || 'b-' + idx) === bandId)
              : -1
            const curVal = bandIdx >= 0 ? r.bands[bandIdx].name : r.label
            const curKda = bandIdx >= 0 ? r.bands[bandIdx].kda ?? '' : formatTargetKDaList(r)
            const curColor = bandIdx < 0 ? r.labelColor || '#000000' : '#000000'
            const labelSwatches = ['#000000', '#E64B35', '#3C5488', '#00A087', '#F39B7F', '#7E6148']
            dialog(
              bandIdx >= 0 ? '编辑子条带名称与分子量' : '编辑蛋白名称与样式（全局同步）',
              field(
                '名称',
                '<input id="inline-label-inp" type="text" class="txt" value="' +
                  esc(curVal || '') +
                  '" style="flex:1">',
              ) +
                '<div class="row" style="gap:4px;margin:4px 0 8px;flex-wrap:wrap">' +
                '<span class="muted" style="font-size:11px;margin-right:2px">快捷插入:</span>' +
                [
                  ['italic', '<i>I</i>', '斜体 *...*'],
                  ['sup', 'x²', '上标 ^{...}'],
                  ['sub', 'x₂', '下标 _{...}'],
                  ['sym:α', 'α', '插入 α'],
                  ['sym:β', 'β', '插入 β'],
                  ['sym:γ', 'γ', '插入 γ'],
                  ['sym:κ', 'κ', '插入 κ'],
                  ['sym:Δ', 'Δ', '插入 Δ'],
                  ['sym:μ', 'μ', '插入 μ'],
                ]
                  .map(
                    ([code, txt, tip]) =>
                      '<button type="button" class="outline" style="height:22px;padding:0 6px;font-size:11px" data-inline-fmt="' +
                      code +
                      '" title="' +
                      tip +
                      '">' +
                      txt +
                      '</button>',
                  )
                  .join('') +
                '</div>' +
                field(
                  '理论分子量 (kDa)',
                  '<input id="inline-label-kda" type="text" class="txt" value="' +
                    esc(curKda) +
                    '" placeholder="可选，如 53 或 53, 32" style="flex:1">',
                ) +
                (bandIdx < 0
                  ? '<div class="row" style="margin-top:8px;gap:14px;flex-wrap:wrap">' +
                    '<label class="dotsync-lbl"><input type="checkbox" id="inline-label-bold" ' +
                    (r.labelBold ? 'checked' : '') +
                    '> 加粗</label>' +
                    '<label class="dotsync-lbl"><input type="checkbox" id="inline-label-italic" ' +
                    (r.labelItalic ? 'checked' : '') +
                    '> 斜体</label>' +
                    '<span class="row" style="gap:4px;align-items:center"><span class="muted" style="font-size:11px">颜色</span>' +
                    '<input type="hidden" id="inline-label-color" value="' +
                    esc(curColor) +
                    '">' +
                    labelSwatches
                      .map(
                        (hex) =>
                          '<button type="button" class="swatch' +
                          (curColor.toLowerCase() === hex.toLowerCase() ? ' active' : '') +
                          '" data-inline-col="' +
                          hex +
                          '" style="background:' +
                          hex +
                          ';width:16px;height:16px" title="设为 ' +
                          hex +
                          '"></button>',
                      )
                      .join('') +
                    '</span></div>' +
                    '<div class="muted" style="font-size:11px;margin-top:6px">注：字体与字号保持全图统一规范，可在右侧「文字与标注」统一调整。</div>'
                  : '') +
                '<div class="row" style="margin-top:14px;justify-content:flex-end;align-items:center">' +
                '<span class="modal-undo-hint">支持 ⌘/Ctrl+Z 撤销 · ⌘/Ctrl+Y 重做</span>' +
                btn('close', '取消', 'outline') +
                btn('saveInlineLabel:' + rowIdx + ':' + bandIdx, '保存并同步', 'primary') +
                '</div>',
            )
            setTimeout(() => {
              const inp = $('#inline-label-inp')
              if (inp) {
                inp.focus()
                inp.select()
                inp.onkeydown = (ev) => {
                  if (ev.key === 'Enter') run('saveInlineLabel:' + rowIdx + ':' + bandIdx)
                }
              }
              for (const fb of $$('[data-inline-fmt]')) {
                fb.onclick = () => {
                  if (!inp) return
                  const fmt = fb.dataset.inlineFmt
                  const st = inp.selectionStart ?? inp.value.length
                  const en = inp.selectionEnd ?? inp.value.length
                  const sel = inp.value.slice(st, en)
                  let ins = ''
                  if (fmt === 'italic') ins = '*' + (sel || 'text') + '*'
                  else if (fmt === 'sup') ins = '^{' + (sel || '+') + '}'
                  else if (fmt === 'sub') ins = '_{' + (sel || '2') + '}'
                  else if (fmt.startsWith('sym:')) ins = fmt.slice(4)
                  inp.value = inp.value.slice(0, st) + ins + inp.value.slice(en)
                  $('dialog')?._pushModalUndo?.()
                  inp.focus()
                  inp.setSelectionRange(st + ins.length, st + ins.length)
                }
              }
              for (const cb of $$('[data-inline-col]')) {
                cb.onclick = () => {
                  const hid = $('#inline-label-color')
                  if (hid) hid.value = cb.dataset.inlineCol
                  for (const x of $$('[data-inline-col]')) x.classList.toggle('active', x === cb)
                  $('dialog')?._pushModalUndo?.()
                }
              }
            }, 20)
          }
          return
        }
        if (condEl) {
          const rIdx = Number(condEl.dataset.condRow)
          const cIdx = Number(condEl.dataset.condCol)
          const cond = s.conditions[rIdx]
          if (cond) {
            const isTitle = cIdx < 0
            const curVal = isTitle ? cond.title || '' : cond.cells[cIdx] || ''
            const curColor = isTitle ? cond.titleColor || '#000000' : cond.colors?.[cIdx] || '#000000'
            const angOpts = [0, 45, 90]
              .map(
                (ag) =>
                  '<option value="' + ag + '"' + ((cond.angle || 0) === ag ? ' selected' : '') + '>' + ag + '°</option>',
              )
              .join('')
            dialog(
              isTitle ? '编辑泳道表头行名（同步下方表格）' : '编辑泳道条件标签（同步下方表格）',
              field(
                isTitle ? '行名称' : '标签文字',
                '<input id="inline-cond-inp" type="text" class="txt" value="' +
                  esc(curVal) +
                  '" placeholder="支持 *斜体* / ^{上标} / _{下标}，用 \\\\ 换行" style="flex:1">',
              ) +
                field(
                  '文字颜色',
                  '<input id="inline-cond-color" type="color" value="' +
                    esc(curColor || '#000000') +
                    '" style="width:44px;height:28px;border:1px solid var(--line);border-radius:6px">',
                ) +
                (!isTitle
                  ? field(
                      '该行角度',
                      '<select id="inline-cond-angle" class="txt" style="width:100px">' + angOpts + '</select>',
                    ) +
                    (cond.merge
                      ? '<p class="muted" style="margin:6px 0 0;font-size:11px">当前行已开启「合并」，修改将自动同步该合并区间的全部泳道格。</p>'
                      : '')
                  : '') +
                '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
                btn('close', '取消', 'outline') +
                btn('saveInlineCond:' + rIdx + ':' + cIdx, '保存并同步', 'primary') +
                '</div>',
            )
            setTimeout(() => {
              const inp = $('#inline-cond-inp')
              if (inp) {
                inp.focus()
                inp.select()
                inp.onkeydown = (ev) => {
                  if (ev.key === 'Enter') run('saveInlineCond:' + rIdx + ':' + cIdx)
                }
              }
            }, 20)
          }
          return
        }
        if (kdaEl) {
          const rowIdx = Number(kdaEl.dataset.kdaRow)
          const r = s.rows[rowIdx]
          if (r) {
            selId = r.id
            const mks = r.markers || []
            const rowsHtml = mks.length
              ? mks
                  .map(
                    (mk) =>
                      '<div class="mk-item" style="margin-bottom:6px">' +
                      '<label class="dotsync-lbl"><input type="checkbox" data-ikda-cf="' +
                      esc(mk.id) +
                      '" ' +
                      (mk.confirmed ? 'checked' : '') +
                      '> 显示</label>' +
                      '<input type="number" step="0.5" min="1" max="2000" class="txt" data-ikda-val="' +
                      esc(mk.id) +
                      '" value="' +
                      esc(mk.kda || '') +
                      '" style="width:90px"> <span>kDa</span>' +
                      '</div>',
                  )
                  .join('')
              : '<p class="muted">当前行暂无实测 Marker 标定点。</p>'
            dialog(
              '编辑分子量刻度（' + esc(r.label || '当前行') + '）',
              rowsHtml +
                '<div class="row" style="margin-top:14px;justify-content:space-between">' +
                btn('edit:' + r.id, '去双图裁剪标定新 Marker', 'outline') +
                '<div class="row">' +
                btn('close', '取消', 'outline') +
                btn('saveInlineKda:' + rowIdx, '保存', 'primary') +
                '</div></div>',
            )
          }
          return
        }
        if (blotEl) {
          const rowIdx = Number(blotEl.dataset.row)
          const r = s.rows[rowIdx]
          if (r) run('edit:' + r.id)
          return
        }
      }
    }
  }

  // Auto-close symbol & syntax popovers on outside click
  if (
    symbolPopoverOpen &&
    !e.target.closest('.sym-popover') &&
    !e.target.closest('[data-act="togglesympop"]')
  ) {
    symbolPopoverOpen = false
    const pop = $('.sym-popover')
    if (pop) pop.remove()
    const tog = $('[data-act="togglesympop"]')
    if (tog) tog.textContent = '更多符号 ▾'
  }
  if (
    syntaxPopOpen &&
    !e.target.closest('.syntax-pop-fixed') &&
    !e.target.closest('[data-act="togglesyntaxpop"]')
  ) {
    closeSyntaxPopover()
  }

  // Global Excel-style table column resize (supports double-click auto-fit + localStorage persistence)
  const resizer = e.target.closest('.col-resizer')
  if (resizer && e.button === 0) {
    e.preventDefault()
    e.stopPropagation()
    const cell = resizer.parentElement
    const tbl = cell?.closest('table')
    const matrixEl = cell?.closest('#cond-matrix')
    if (tbl) {
      const idx = Array.from(cell.parentElement.children).indexOf(cell)
      const startW = cell.getBoundingClientRect().width
      const tblKey = tbl.dataset.colTbl || tbl.className.split(' ')[0] || 'tbl'
      resizer.classList.add('resizing')
      colResizeDrag = { kind: 'table', tbl, tblKey, cell, idx, startX: e.clientX, startW, resizer, lastW: startW }
      return
    }
    if (matrixEl) {
      const rulerCells = Array.from(matrixEl.querySelectorAll('.ruler-cell'))
      const idx = rulerCells.indexOf(cell)
      if (idx >= 0) {
        const widths = rulerCells.map((el) => Math.max(22, Math.round(el.getBoundingClientRect().width)))
        resizer.classList.add('resizing')
        colResizeDrag = { kind: 'matrix', tblKey: 'cond-matrix', matrixEl, idx, startX: e.clientX, startW: widths[idx], widths, resizer, lastW: widths[idx] }
        return
      }
    }
  }

  // Dual-Crop Space+drag or middle-button pan
  if (mode === 1 && draft && (spaceHeld || e.button === 1)) {
    const svgEl = e.target.closest('svg[data-photo]')
    if (svgEl) {
      e.preventDefault()
      cropPanDrag = {
        svgEl,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startBox: [...draft.view.box],
      }
      svgEl.setPointerCapture(e.pointerId)
      return
    }
  }

  // Compose stage Space+drag or middle-button pan
  if (mode === 2 && (spaceHeld || e.button === 1)) {
    const stageEl = e.target.closest('.stage')
    if (stageEl) {
      e.preventDefault()
      stagePanDrag = {
        stageEl,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScrollLeft: stageEl.scrollLeft,
        startScrollTop: stageEl.scrollTop,
      }
      stageEl.setPointerCapture(e.pointerId)
      return
    }
  }

  // Quant ROI 4-edge / 4-corner resize or free move drag
  if (mode === 4 && e.button === 0) {
    const qHandle = e.target.closest('.q-roi-handle')
    const qRoi = !qHandle ? e.target.closest('.quant-roi-box') : null
    if ((qHandle || qRoi) && !e.target.closest('.quant-edge')) {
      const targetEl = qHandle || qRoi
      const svgEl = targetEl.closest('.quant-svg')
      const r = s.rows.find((x) => x.id === quantRowId) || s.rows[0]
      if (svgEl && r && r.quantRoi && r.quantRoi.mode !== 'full') {
        e.preventDefault()
        const roiCfg = ensureRowRoiBoxes(r, s.count)
        const lane = Number(targetEl.dataset.qLane)
        const handle = qHandle ? qHandle.dataset.qHandle : 'move'
        const pt = relative(svgEl, e)
        quantDrag = {
          kind: 'roi-box',
          handle,
          svgEl,
          r,
          lane,
          startX: pt.x,
          startY: pt.y,
          startBoxes: roiCfg.boxes.map((b) => ({ ...b })),
          w: r.box.w,
          h: r.box.h,
        }
        svgEl.setPointerCapture(e.pointerId)
        return
      }
    }
  }

  // Quant lane boundary drag
  const qEdge = e.target.closest('.quant-edge[data-q-lane]')
  if (mode === 4 && qEdge && e.button === 0) {
    const svgEl = qEdge.closest('svg')
    const r = s.rows.find((x) => x.id === quantRowId) || s.rows[0]
    if (svgEl && r) {
      if (!Array.isArray(r.quantBounds) || r.quantBounds.length !== s.count) {
        r.quantBounds = Array.from({ length: s.count }, (_, idx) => [
          idx / s.count,
          (idx + 1) / s.count,
        ])
      }
      quantDrag = {
        svgEl,
        r,
        lane: Number(qEdge.dataset.qLane),
        side: qEdge.dataset.qSide,
        w: r.box.w,
      }
      svgEl.setPointerCapture(e.pointerId)
      return
    }
  }

  // Compose free-form text box drag
  const compAnn = e.target.closest('.sheet svg [data-ann-id]')
  if (mode === 2 && compAnn && !focus && e.button === 0 && lastScene) {
    const annId = compAnn.dataset.annId
    const ann = (s.annotations || []).find((a) => a.id === annId)
    const svgEl = $('.sheet svg')
    const sheetEl = $('.sheet')
    if (ann && svgEl && sheetEl) {
      e.preventDefault()
      const changedSel = selAnnId !== annId
      selAnnId = annId
      const pt0 = relative(svgEl, e)
      composeAnnDrag = { sheetEl, annId, startPt: pt0, origX: ann.x, origY: ann.y, moved: false }
      if (changedSel) render()
      try {
        sheetEl.setPointerCapture(e.pointerId)
      } catch {}
      return
    }
  }

  if (mode === 2 && selAnnId && e.target.closest('.stage, .sheet') && !e.target.closest('[data-ann-id]') && !e.target.closest('.ann-inline-inp')) {
    selAnnId = null
    render()
  }

  // Compose direct row note (* / IgG H) vertical drag
  const compNote = e.target.closest('.sheet svg [data-note-row][data-note-idx]')
  if (mode === 2 && compNote && !focus && e.button === 0 && lastScene) {
    const rowIdx = Number(compNote.dataset.noteRow)
    const noteIdx = Number(compNote.dataset.noteIdx)
    const rb = lastScene.rowBounds[rowIdx]
    const sheetEl = $('.sheet')
    if (rb && sheetEl && s.rows[rowIdx]?.notes?.[noteIdx]) {
      e.preventDefault()
      saveState()
      composeNoteDrag = { sheetEl, rowIdx, noteIdx, rb }
      try {
        sheetEl.setPointerCapture(e.pointerId)
      } catch {}
      return
    }
  }

  // Compose direct sub-band vertical handle drag (capture on stable .sheet so redraw() never breaks capture)
  const compBand = e.target.closest('.sheet svg [data-compose-band]')
  if (mode === 2 && compBand && !focus && e.button === 0 && lastScene) {
    const rowIdx = Number(compBand.dataset.row)
    const bandId = compBand.dataset.composeBand
    const part = compBand.dataset.bandPart || 't'
    const rb = lastScene.rowBounds[rowIdx]
    const sheetEl = $('.sheet')
    if (rb && sheetEl) {
      e.preventDefault()
      saveState()
      composeBandDrag = { sheetEl, rowIdx, bandId, part, rb }
      try {
        sheetEl.setPointerCapture(e.pointerId)
      } catch {}
      return
    }
  }

  // Compose direct canvas row drag
  if (mode === 2 && e.target.closest('.sheet svg [data-row]')) {
    handleComposeRowPointerDown(e)
    return
  }

  const el = e.target.closest('[data-photo]')
  if (!el || e.button !== 0 || mode !== 1 || !draft) return
  const cw = draft.leveling.canvasW
  const ch = draft.leveling.canvasH
  const pt = relative(el, e)
  pt.x = Math.max(0, Math.min(cw, pt.x))
  pt.y = Math.max(0, Math.min(ch, pt.y))
  const tol = svgPxTolerance(el, 9)

  const handle = e.target.closest('.ruler-handle')
  if (handle && draft.tool === 'ruler') {
    drag = { kind: 'ruler-handle', handle: handle.dataset.handle, el }
    el.setPointerCapture(e.pointerId)
    return
  }

  const bandH = e.target.closest('.band-handle')
  if (bandH && draft.box) {
    pushDraftUndo()
    drag = { kind: 'band-y', idx: Number(bandH.dataset.bandIdx), el }
    el.setPointerCapture(e.pointerId)
    return
  }

  if (draft.tool === 'ruler') {
    const origPt = inversePoint(pt, draft.leveling)
    if (!draft.rulerPendingP1) {
      drag = { kind: 'ruler-draw', el, p1Orig: origPt, p1Canvas: { ...pt }, curCanvas: { ...pt } }
      el.setPointerCapture(e.pointerId)
      updateOverlaysOnly(false)
    } else {
      const p1 = draft.rulerPendingP1
      const p2 = origPt
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 8) {
        toast('两点距离过近，请重新选择第 2 个点')
        return
      }
      const nextLev = computeLeveling(draft.f.w, draft.f.h, p1, p2, null, !!draft.leveling.rot180)
      applyLevelingUpdate(nextLev)
      toast('已调平至 ' + (nextLev.rot180 ? '180° + ' : '') + nextLev.angleDeg.toFixed(2) + '°，已自动切回选区模式')
    }
    return
  }

  if (draft.tool === 'marker') {
    const mkBoxHit = draft.box ? hitTestCropBox(pt, draft.box, tol) : null
    if (mkBoxHit && mkBoxHit !== 'move') {
      pushDraftUndo()
      const p = { x: Math.round(pt.x), y: Math.round(pt.y) }
      drag = { kind: 'crop', mode: mkBoxHit, el, p, b: { ...draft.box }, moved: false }
      el.setPointerCapture(e.pointerId)
      return
    }
    pushDraftUndo()
    const origPt = inversePoint(pt, draft.leveling)
    const rel = origPt.x / draft.f.w
    const ladderSide = rel < 0.25 ? 'left' : rel > 0.75 ? 'right' : 'middle'
    const kdaVal = Number(draft.markerPickKda)
    const validKda = Number.isFinite(kdaVal) && kdaVal > 0
    if (validKda) {
      const existingIdx = draft.markers.findIndex(
        (mk) => Math.abs(mk.kda - kdaVal) < 0.05 && mk.ladderSide === ladderSide,
      )
      if (existingIdx >= 0) {
        draft.markers[existingIdx] = {
          ...draft.markers[existingIdx],
          x: Math.round(origPt.x * 10) / 10,
          y: Math.round(origPt.y * 10) / 10,
          confirmed: true,
          source: 'manual',
        }
        updateOverlaysOnly()
        refreshAsideOnly()
        toast('已更新 ' + formatKDa(kdaVal) + ' kDa 坐标')
        return
      }
    }
    draft.markers.push({
      id: crypto.randomUUID(),
      x: Math.round(origPt.x * 10) / 10,
      y: Math.round(origPt.y * 10) / 10,
      kda: validKda ? kdaVal : 0,
      ladderSide,
      ladderPreset: draft.markerPreset,
      source: 'manual',
      confirmed: validKda,
    })
    updateOverlaysOnly()
    refreshAsideOnly()
    return
  }

  if (draft.tool === 'exclude') {
    const exHit = hitTestExclusionEdge(pt, tol)
    if (exHit) {
      pushDraftUndo()
      drag = { kind: 'ex-edge', idx: exHit.idx, side: exHit.side, el, moved: false }
      el.setPointerCapture(e.pointerId)
      return
    }
    pushDraftUndo()
    const sx = Math.max(0, Math.min(draft.leveling.canvasW, Math.round(pt.x)))
    drag = { kind: 'exclude', el, startX: sx, curX: sx }
    el.setPointerCapture(e.pointerId)
    updateOverlaysOnly(false)
    return
  }

  const b = draft.box
  const hit = hitTestCropBox(pt, b, tol)
  if (!hit || hit === 'move') {
    const exHit = hitTestExclusionEdge(pt, tol)
    if (exHit) {
      pushDraftUndo()
      drag = { kind: 'ex-edge', idx: exHit.idx, side: exHit.side, el, moved: false }
      el.setPointerCapture(e.pointerId)
      return
    }
  }
  pushDraftUndo()
  const p = { x: Math.round(pt.x), y: Math.round(pt.y) }
  drag = {
    kind: 'crop',
    mode: hit || 'draw',
    el,
    p,
    b: b ? { ...b } : null,
    moved: false,
  }
  el.setPointerCapture(e.pointerId)
}

document.onpointermove = (e) => {
  if (colResizeDrag) {
    const dx = e.clientX - colResizeDrag.startX
    const nextW = Math.max(34, Math.round(colResizeDrag.startW + dx))
    colResizeDrag.lastW = nextW
    if (colResizeDrag.kind === 'table') {
      colResizeDrag.cell.style.width = nextW + 'px'
      colResizeDrag.cell.style.minWidth = nextW + 'px'
    } else if (colResizeDrag.kind === 'matrix') {
      colResizeDrag.widths[colResizeDrag.idx] = nextW
      colResizeDrag.matrixEl.style.gridTemplateColumns = colResizeDrag.widths.map((w) => w + 'px').join(' ')
    }
    return
  }
  if (cropPanDrag && mode === 1 && draft) {
    const { svgEl, startClientX, startClientY, startBox } = cropPanDrag
    const rect = svgEl.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      const dx = ((startClientX - e.clientX) / rect.width) * startBox[2]
      const dy = ((startClientY - e.clientY) / rect.height) * startBox[3]
      const cw = draft.leveling.canvasW
      const ch = draft.leveling.canvasH
      const nx = Math.max(0, Math.min(cw - startBox[2], startBox[0] + dx))
      const ny = Math.max(0, Math.min(ch - startBox[3], startBox[1] + dy))
      draft.view = {
        mode: 'custom',
        box: [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10, startBox[2], startBox[3]],
      }
      applyViewBoxDirectly()
    }
    return
  }
  if (stagePanDrag && mode === 2) {
    const { stageEl, startClientX, startClientY, startScrollLeft, startScrollTop } = stagePanDrag
    stageEl.scrollLeft = startScrollLeft - (e.clientX - startClientX)
    stageEl.scrollTop = startScrollTop - (e.clientY - startClientY)
    return
  }

  if (quantDrag && mode === 4 && quantDrag.kind === 'roi-box') {
    const { svgEl, r, lane, handle, startX, startY, startBoxes, w, h } = quantDrag
    const pt = relative(svgEl, e)
    const dx = (pt.x - startX) / Math.max(1, w)
    const dy = (pt.y - startY) / Math.max(1, h)
    const roiCfg = ensureRowRoiBoxes(r, s.count)
    const lockSize = roiCfg.lockSize !== false
    const isSync = roiCfg.mode === 'sync'
    const minW = Math.max(0.02, 8 / Math.max(1, w))
    const minH = Math.max(0.05, 8 / Math.max(1, h))
    const sb = startBoxes[lane]
    let nx1 = sb.x1
    let nx2 = sb.x2
    let ny1 = sb.y1
    let ny2 = sb.y2
    if (handle === 'move') {
      const bwF = sb.x2 - sb.x1
      const bhF = sb.y2 - sb.y1
      nx1 = Math.max(0, Math.min(1 - bwF, sb.x1 + (isSync ? 0 : dx)))
      nx2 = nx1 + bwF
      ny1 = Math.max(0, Math.min(1 - bhF, sb.y1 + dy))
      ny2 = ny1 + bhF
    } else {
      if (handle.includes('w')) nx1 = Math.max(0, Math.min(sb.x2 - minW, sb.x1 + dx))
      if (handle.includes('e')) nx2 = Math.min(1, Math.max(sb.x1 + minW, sb.x2 + dx))
      if (handle.includes('n')) ny1 = Math.max(0, Math.min(sb.y2 - minH, sb.y1 + dy))
      if (handle.includes('s')) ny2 = Math.min(1, Math.max(sb.y1 + minH, sb.y2 + dy))
    }
    const newW = Math.max(minW, nx2 - nx1)
    const newH = Math.max(minH, ny2 - ny1)
    const round3 = (v) => Math.round(v * 1000) / 1000
    const applyBoxToSvg = (idx, bxObj) => {
      const x1p = bxObj.x1 * w
      const x2p = bxObj.x2 * w
      const y1p = bxObj.y1 * h
      const y2p = bxObj.y2 * h
      const bwp = Math.max(2, x2p - x1p)
      const bhp = Math.max(2, y2p - y1p)
      const bx = svgEl.querySelector('.quant-roi-box[data-q-lane="' + idx + '"]')
      if (bx) {
        bx.setAttribute('x', x1p.toFixed(1))
        bx.setAttribute('y', y1p.toFixed(1))
        bx.setAttribute('width', bwp.toFixed(1))
        bx.setAttribute('height', bhp.toFixed(1))
      }
      const tMask = svgEl.querySelector('.q-roi-mask-top[data-q-lane="' + idx + '"]')
      if (tMask) {
        tMask.setAttribute('x', x1p.toFixed(1))
        tMask.setAttribute('width', bwp.toFixed(1))
        tMask.setAttribute('height', Math.max(0, y1p).toFixed(1))
      }
      const bMask = svgEl.querySelector('.q-roi-mask-bot[data-q-lane="' + idx + '"]')
      if (bMask) {
        bMask.setAttribute('x', x1p.toFixed(1))
        bMask.setAttribute('width', bwp.toFixed(1))
        bMask.setAttribute('y', y2p.toFixed(1))
        bMask.setAttribute('height', Math.max(0, h - y2p).toFixed(1))
      }
      const updateH = (code, attrs) => {
        const el = svgEl.querySelector('.q-roi-handle[data-q-lane="' + idx + '"][data-q-handle="' + code + '"]')
        if (!el) return
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      }
      updateH('n', { x1: x1p.toFixed(1), y1: y1p.toFixed(1), x2: x2p.toFixed(1), y2: y1p.toFixed(1) })
      updateH('s', { x1: x1p.toFixed(1), y1: y2p.toFixed(1), x2: x2p.toFixed(1), y2: y2p.toFixed(1) })
      updateH('w', { x1: x1p.toFixed(1), y1: y1p.toFixed(1), x2: x1p.toFixed(1), y2: y2p.toFixed(1) })
      updateH('e', { x1: x2p.toFixed(1), y1: y1p.toFixed(1), x2: x2p.toFixed(1), y2: y2p.toFixed(1) })
      const cr = Math.max(2.5, Math.min(5, Math.min(w, h) * 0.022))
      updateH('nw', { x: (x1p - cr).toFixed(1), y: (y1p - cr).toFixed(1) })
      updateH('ne', { x: (x2p - cr).toFixed(1), y: (y1p - cr).toFixed(1) })
      updateH('sw', { x: (x1p - cr).toFixed(1), y: (y2p - cr).toFixed(1) })
      updateH('se', { x: (x2p - cr).toFixed(1), y: (y2p - cr).toFixed(1) })
    }
    if (handle === 'move') {
      if (isSync) {
        for (let k = 0; k < s.count; k++) {
          const b0 = startBoxes[k]
          const bh0 = b0.y2 - b0.y1
          const ky1 = Math.max(0, Math.min(1 - bh0, b0.y1 + dy))
          roiCfg.boxes[k] = { x1: round3(b0.x1), x2: round3(b0.x2), y1: round3(ky1), y2: round3(ky1 + bh0) }
          roiCfg.yTops[k] = roiCfg.boxes[k].y1
          applyBoxToSvg(k, roiCfg.boxes[k])
        }
      } else {
        roiCfg.boxes[lane] = { x1: round3(nx1), x2: round3(nx2), y1: round3(ny1), y2: round3(ny2) }
        roiCfg.yTops[lane] = roiCfg.boxes[lane].y1
        applyBoxToSvg(lane, roiCfg.boxes[lane])
      }
    } else if (lockSize) {
      roiCfg.boxHFrac = round3(newH)
      const valEl = $('#q-roi-h-val')
      const slEl = $('#q-roi-h')
      if (valEl) valEl.textContent = Math.round(newH * 100) + '%'
      if (slEl) slEl.value = String(Math.round(newH * 100))
      for (let k = 0; k < s.count; k++) {
        if (k === lane) {
          roiCfg.boxes[k] = { x1: round3(nx1), x2: round3(nx2), y1: round3(ny1), y2: round3(ny2) }
        } else {
          const b0 = startBoxes[k]
          const cx0 = (b0.x1 + b0.x2) / 2
          const cy0 = isSync ? (ny1 + ny2) / 2 : (b0.y1 + b0.y2) / 2
          const kx1 = Math.max(0, Math.min(1 - newW, cx0 - newW / 2))
          const ky1 = Math.max(0, Math.min(1 - newH, cy0 - newH / 2))
          roiCfg.boxes[k] = { x1: round3(kx1), x2: round3(kx1 + newW), y1: round3(ky1), y2: round3(ky1 + newH) }
        }
        roiCfg.yTops[k] = roiCfg.boxes[k].y1
        applyBoxToSvg(k, roiCfg.boxes[k])
      }
    } else {
      roiCfg.boxes[lane] = { x1: round3(nx1), x2: round3(nx2), y1: round3(ny1), y2: round3(ny2) }
      roiCfg.yTops[lane] = roiCfg.boxes[lane].y1
      applyBoxToSvg(lane, roiCfg.boxes[lane])
    }
    const hud = $('#q-roi-hud')
    if (hud) {
      const curB = roiCfg.boxes[lane]
      hud.hidden = false
      hud.textContent =
        'Lane ' +
        (lane + 1) +
        ' · ' +
        Math.round((curB.x2 - curB.x1) * w) +
        '×' +
        Math.round((curB.y2 - curB.y1) * h) +
        ' px' +
        (lockSize ? ' (统一大小)' : ' (自由大小)')
    }
    return
  }

  if (quantDrag && mode === 4) {
    const { svgEl, r, lane, side, w } = quantDrag
    const pt = relative(svgEl, e)
    const frac = Math.max(0, Math.min(1, pt.x / Math.max(1, w)))
    const cur = r.quantBounds[lane]
    const syncLaneSvg = (idx) => {
      const b = r.quantBounds[idx]
      if (!b) return
      const bx = svgEl.querySelector('.quant-box[data-q-lane="' + idx + '"]')
      if (bx) {
        bx.setAttribute('x', (b[0] * w).toFixed(1))
        bx.setAttribute('width', Math.max(1, (b[1] - b[0]) * w).toFixed(1))
      }
      const lbl = svgEl.querySelector('.quant-lbl[data-q-lane="' + idx + '"]')
      if (lbl) lbl.setAttribute('x', (((b[0] + b[1]) / 2) * w).toFixed(1))
      const e1 = svgEl.querySelector('.quant-edge[data-q-lane="' + idx + '"][data-q-side="x1"]')
      if (e1) {
        e1.setAttribute('x1', (b[0] * w).toFixed(1))
        e1.setAttribute('x2', (b[0] * w).toFixed(1))
      }
      const e2 = svgEl.querySelector('.quant-edge[data-q-lane="' + idx + '"][data-q-side="x2"]')
      if (e2) {
        e2.setAttribute('x1', (b[1] * w).toFixed(1))
        e2.setAttribute('x2', (b[1] * w).toFixed(1))
      }
    }
    if (side === 'x1') {
      const minX = lane > 0 ? r.quantBounds[lane - 1][0] + 0.02 : 0
      const next = Math.max(minX, Math.min(cur[1] - 0.02, Math.round(frac * 1000) / 1000))
      cur[0] = next
      if (lane > 0) {
        r.quantBounds[lane - 1][1] = next
        syncLaneSvg(lane - 1)
      }
    } else {
      const maxX = lane < s.count - 1 ? r.quantBounds[lane + 1][1] - 0.02 : 1
      const next = Math.min(maxX, Math.max(cur[0] + 0.02, Math.round(frac * 1000) / 1000))
      cur[1] = next
      if (lane < s.count - 1) {
        r.quantBounds[lane + 1][0] = next
        syncLaneSvg(lane + 1)
      }
    }
    syncLaneSvg(lane)
    return
  }

  // Compose sub-band handle vertical drag (supports point t and bracket t1/t2 handles)
  if (composeAnnDrag && mode === 2) {
    const svgEl = $('.sheet svg')
    const ann = (s.annotations || []).find((a) => a.id === composeAnnDrag.annId)
    if (svgEl && ann) {
      const pt = relative(svgEl, e)
      const dx = pt.x - composeAnnDrag.startPt.x
      const dy = pt.y - composeAnnDrag.startPt.y
      if (!composeAnnDrag.moved && Math.hypot(dx, dy) > 1.5) {
        saveState()
        composeAnnDrag.moved = true
      }
      if (composeAnnDrag.moved) {
        ann.x = Math.round((composeAnnDrag.origX + dx) * 10) / 10
        ann.y = Math.round((composeAnnDrag.origY + dy) * 10) / 10
        redraw()
      }
    }
    return
  }
  if (composeNoteDrag && mode === 2) {
    const { rowIdx, noteIdx, rb } = composeNoteDrag
    const liveSvg = $('.sheet > svg')
    if (!liveSvg) return
    const pt = relative(liveSvg, e)
    const t = Math.max(0.02, Math.min(0.98, Math.round(((pt.y - rb.y) / rb.h) * 100) / 100))
    const nt = s.rows[rowIdx]?.notes?.[noteIdx]
    if (nt) {
      nt.t = t
      redraw()
    }
    return
  }
  if (composeBandDrag && mode === 2) {
    const { rowIdx, bandId, part, rb } = composeBandDrag
    const liveSvg = $('.sheet > svg')
    if (!liveSvg) return
    const pt = relative(liveSvg, e)
    const t = Math.max(0.02, Math.min(0.98, Math.round(((pt.y - rb.y) / rb.h) * 1000) / 1000))
    const r = s.rows[rowIdx]
    const bd = (r?.bands || []).find((b, idx) => (b.id || 'b-' + idx) === bandId)
    if (bd) {
      if (part === 't1') {
        const curT2 = Number.isFinite(bd.t2) ? bd.t2 : Math.min(0.98, (bd.t ?? 0.3) + 0.14)
        bd.t1 = Math.min(curT2 - 0.04, t)
        bd.t = Math.round(((bd.t1 + curT2) / 2) * 1000) / 1000
      } else if (part === 't2') {
        const curT1 = Number.isFinite(bd.t1) ? bd.t1 : Math.max(0.02, (bd.t ?? 0.3) - 0.14)
        bd.t2 = Math.max(curT1 + 0.04, t)
        bd.t = Math.round(((curT1 + bd.t2) / 2) * 1000) / 1000
      } else {
        bd.t = t
      }
      redraw()
    }
    return
  }

  // Compose direct canvas row drag
  if (canvasRowDrag && mode === 2 && lastScene) {
    const pt = relative(canvasRowDrag.svgEl, e)
    canvasRowDrag.curY = pt.y
    if (!canvasRowDrag.active && Math.abs(e.clientY - canvasRowDrag.startClientY) >= 6) {
      canvasRowDrag.active = true
    }
    if (canvasRowDrag.active) {
      const rb = lastScene.rowBounds
      let idx = rb.length
      for (let i = 0; i < rb.length; i++) {
        if (pt.y < rb[i].y + rb[i].h / 2) {
          idx = i
          break
        }
      }
      canvasRowDrag.toIdx = idx
      updateCanvasDragOverlay()
    }
    return
  }

  if (!drag && mode === 1 && draft) {
    const el = e.target.closest('[data-photo]')
    if (el) {
      if (draft.tool === 'crop') {
        const pt = relative(el, e)
        const tol = svgPxTolerance(el, 9)
        const hit = hitTestCropBox(pt, draft.box, tol)
        if (hit && hit !== 'move') {
          el.style.cursor = cursorByHit[hit]
        } else {
          const exHit = hitTestExclusionEdge(pt, tol)
          if (exHit) {
            el.style.cursor = 'col-resize'
          } else {
            el.style.cursor = hit ? cursorByHit[hit] : 'crosshair'
          }
        }
      } else {
        el.style.cursor = ''
      }
    }
    return
  }

  if (!drag || !draft) return
  const cw = draft.leveling.canvasW
  const ch = draft.leveling.canvasH
  const q = relative(drag.el, e)
  q.x = Math.max(0, Math.min(cw, q.x))
  q.y = Math.max(0, Math.min(ch, q.y))

  if (drag.kind === 'ruler-draw') {
    drag.curCanvas = { x: q.x, y: q.y }
    updateOverlaysOnly(false)
    return
  }

  if (drag.kind === 'ruler-handle') {
    const origPt = inversePoint(q, draft.leveling)
    if (drag.handle === 'p1') draft.leveling.p1 = origPt
    else draft.leveling.p2 = origPt
    updateOverlaysOnly(false)
    return
  }

  if (drag.kind === 'band-y' && draft.box) {
    const bd = draft.bands[drag.idx]
    if (bd) {
      bd.t = Math.max(
        0.02,
        Math.min(0.98, Math.round(((q.y - draft.box.y) / draft.box.h) * 1000) / 1000),
      )
      updateOverlaysOnly(false)
    }
    return
  }

  if (drag.kind === 'ex-edge') {
    const ex = draft.exclusions[drag.idx]
    if (ex) {
      const nx = Math.round(q.x)
      if (drag.side === 'x1') ex.x1 = Math.max(0, Math.min(ex.x2 - 4, nx))
      else ex.x2 = Math.min(cw, Math.max(ex.x1 + 4, nx))
      ex.source = 'manual'
      drag.moved = true
      updateDraftBoxCheck()
      updateOverlaysOnly()
    }
    return
  }

  if (drag.kind === 'exclude') {
    const nx = Math.max(0, Math.min(cw, Math.round(q.x)))
    if (nx !== drag.curX) {
      drag.curX = nx
      updateOverlaysOnly(false)
    }
    return
  }

  if (drag.kind === 'crop') {
    const p = drag.p
    const qx = Math.round(q.x)
    const qy = Math.round(q.y)
    const dx = qx - p.x
    const dy = qy - p.y
    const b = drag.b

    if (drag.mode === 'draw') {
      if (Math.abs(dx) < 3 || Math.abs(dy) < 3) return
      drag.moved = true
      draft.box = clip(
        { x: Math.min(p.x, qx), y: Math.min(p.y, qy), w: Math.abs(dx), h: Math.abs(dy) },
        cw,
        ch,
      )
    } else if (drag.mode === 'move' && b) {
      if (dx === 0 && dy === 0) return
      drag.moved = true
      draft.box = clip({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, cw, ch)
    } else if (b) {
      let x1 = b.x
      let y1 = b.y
      let x2 = b.x + b.w
      let y2 = b.y + b.h
      if (drag.mode.includes('w')) x1 = Math.min(x2 - 8, Math.max(0, b.x + dx))
      if (drag.mode.includes('e')) x2 = Math.max(x1 + 8, Math.min(cw, b.x + b.w + dx))
      if (drag.mode.includes('n')) y1 = Math.min(y2 - 6, Math.max(0, b.y + dy))
      if (drag.mode.includes('s')) y2 = Math.max(y1 + 6, Math.min(ch, b.y + b.h + dy))
      drag.moved = true
      draft.box = clip({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, cw, ch)
    }
    draft.boxSource = 'manual'
    updateDraftBoxCheck()
    updateOverlaysOnly()
  }
}

document.onpointerup = document.onpointercancel = () => {
  if (colResizeDrag) {
    colResizeDrag.resizer?.classList.remove('resizing')
    if (colResizeDrag.tblKey && Number.isFinite(colResizeDrag.lastW)) {
      saveColWidth(colResizeDrag.tblKey, colResizeDrag.idx, colResizeDrag.lastW)
    }
    colResizeDrag = null
    return
  }
  if (cropPanDrag) {
    cropPanDrag = null
    return
  }
  if (stagePanDrag) {
    stagePanDrag = null
    return
  }
  if (quantDrag) {
    const qd = quantDrag
    quantDrag = null
    const hud = $('#q-roi-hud')
    if (hud) hud.hidden = true
    saveAutosave()
    runBg(() => recomputePanelQuant(qd.r.id))
    return
  }

  if (composeAnnDrag) {
    const moved = composeAnnDrag.moved
    composeAnnDrag = null
    if (moved) {
      saveAutosave()
      redraw()
    }
    return
  }

  if (composeNoteDrag) {
    composeNoteDrag = null
    saveAutosave()
    render()
    return
  }

  if (composeBandDrag) {
    composeBandDrag = null
    saveAutosave()
    render()
    return
  }

  if (canvasRowDrag) {
    const cd = canvasRowDrag
    canvasRowDrag = null
    const lineEl = cd.svgEl.querySelector('.canvas-drop-line')
    if (lineEl) lineEl.remove()
    for (const el of cd.svgEl.querySelectorAll('[data-row]')) el.style.opacity = ''
    if (cd.active) {
      const fromIdx = cd.fromIdx
      let insertAt = cd.toIdx
      if (insertAt !== fromIdx && insertAt !== fromIdx + 1) {
        saveState()
        const [moved] = s.rows.splice(fromIdx, 1)
        if (insertAt > fromIdx) insertAt--
        s.rows.splice(insertAt, 0, moved)
        s.sortMode = 'manual'
        selId = moved.id
        toast('已调整顺序（保留原分组「' + (moved.group || '默认分组') + '」）')
        saveAutosave()
        render()
      }
      return
    }
    const r = s.rows[cd.fromIdx]
    if (r) run('row:' + r.id)
    return
  }

  if (!drag || !draft) return
  const d = drag
  drag = null

  if (d.kind === 'ruler-draw') {
    const dist = Math.hypot(d.curCanvas.x - d.p1Canvas.x, d.curCanvas.y - d.p1Canvas.y)
    if (dist >= 8) {
      const p2Orig = inversePoint(d.curCanvas, draft.leveling)
      const nextLev = computeLeveling(draft.f.w, draft.f.h, d.p1Orig, p2Orig, null, !!draft.leveling.rot180)
      applyLevelingUpdate(nextLev)
      toast('已调平至 ' + (nextLev.rot180 ? '180° + ' : '') + nextLev.angleDeg.toFixed(2) + '°，已自动切回选区模式')
    } else {
      draft.rulerPendingP1 = d.p1Orig
      updateOverlaysOnly(false)
      toast('已选第 1 个参考点，请沿同一水平线点击第 2 个点')
    }
    return
  }

  if (d.kind === 'ruler-handle' && draft.leveling.p1 && draft.leveling.p2) {
    const nextLev = computeLeveling(draft.f.w, draft.f.h, draft.leveling.p1, draft.leveling.p2, null, !!draft.leveling.rot180)
    applyLevelingUpdate(nextLev)
    return
  }

  if (d.kind === 'band-y') {
    refreshAsideOnly()
    return
  }

  if (d.kind === 'ex-edge' && d.moved) {
    updateDraftBoxCheck()
    updateOverlaysOnly()
    refreshAsideOnly()
    return
  }

  if (d.kind === 'exclude') {
    const cw = draft.leveling.canvasW
    const x1 = Math.max(0, Math.min(cw, Math.min(d.startX, d.curX)))
    const x2 = Math.max(0, Math.min(cw, Math.max(d.startX, d.curX)))
    if (x2 - x1 >= 6) {
      const rel = (x1 + x2) / 2 / cw
      const side = rel < 0.25 ? 'left' : rel > 0.75 ? 'right' : 'middle'
      draft.exclusions = [
        ...(draft.exclusions || []),
        { id: 'ex-' + Date.now(), x1, x2, side, source: 'manual', bands: [] },
      ]
      // Auto-shrink auto-suggested crop box horizontally so it avoids newly added edge Marker
      if (draft.box && draft.boxSource === 'auto') {
        const pad = 4
        let bx1 = draft.box.x
        let bx2 = draft.box.x + draft.box.w
        if (side === 'left' && bx1 < x2 + pad) bx1 = Math.min(bx2 - 20, x2 + pad)
        else if (side === 'right' && bx2 > x1 - pad) bx2 = Math.max(bx1 + 20, x1 - pad)
        if (bx2 - bx1 >= 20) {
          draft.box = { ...draft.box, x: Math.round(bx1), w: Math.round(bx2 - bx1) }
        }
      }
      updateDraftBoxCheck()
      setDraftTool('crop')
      const sideCn = side === 'left' ? '左侧' : side === 'right' ? '右侧' : '中间'
      toast('已添加' + sideCn + ' Marker 禁选区，已自动切回选区模式')
    } else {
      updateOverlaysOnly(false)
    }
    return
  }

  if (d.kind === 'crop' && d.moved) {
    updateDraftBoxCheck()
    runMultiBandCheck()
    updateOverlaysOnly()
    refreshAsideOnly()
  }
}

async function commit() {
  if (!draft) return ''
  const {
    f,
    m,
    box,
    boxSource,
    editId,
    label,
    group,
    count,
    targetKDaText,
    antibodyId,
    bands,
    notes,
    leveling,
    adjust,
    splices,
    quantBounds,
    quantValues,
    markers,
    markerRefSide,
    exclusions,
    legacyMw,
    legacyTick,
    legacyUnverified,
    checked,
    detectedBands,
    skipSplitPrompt,
    analysis,
    membraneIndex,
  } = draft
  if (!checked || !box || !label.trim() || box.w < count || !Number.isInteger(count))
    throw Error('请确认选区、蛋白名称和泳道数量')
  if (s.rows.length >= 30 && !editId) throw Error('单个 panel 最多 30 行')

  if (detectedBands?.count >= 2 && !bands.length && !skipSplitPrompt) {
    const sug = resolveDualBandSuggestion(label, detectedBands.bands.length, loadDualBandMap())
    if (!sug.skipPrompt) {
      const base = String(label || '').trim()
      const hasPreset = sug.source === 'user' || sug.source === 'builtin'
      const hintText =
        sug.source === 'user'
          ? '已按你之前记住的命名自动预填，可直接修改：'
          : sug.source === 'builtin'
            ? '已按常见剪切/异构体惯例预填，可直接修改：'
            : '未命中已知双条带词库（也可能是非特异杂带）。默认建议保持单标签，或下方手填拆分名称 / 将副带标为 * 杂带：'
      const inputsHtml = detectedBands.bands
        .map((b, idx) => {
          const posTag = Math.round((b.t || 0.5) * 100) + '%' + (b.estKDa ? ' · ~' + b.estKDa + ' kDa' : '')
          const ph = idx === 0 ? '上条带名（留空可不填）' : '下条带名（留空可不填）'
          return (
            '<div class="row" style="gap:8px;margin-top:8px;align-items:center">' +
            '<span class="muted" style="min-width:96px;font-size:11.5px">条带 ' +
            (idx + 1) +
            '（' +
            posTag +
            '）</span>' +
            '<input id="dual-band-inp-' +
            idx +
            '" type="text" class="txt" style="flex:1" value="' +
            esc(sug.names[idx] || '') +
            '" placeholder="' +
            ph +
            '">' +
            '</div>'
          )
        })
        .join('')
      const tplBtns =
        detectedBands.bands.length === 2 && base
          ? '<div class="row" style="gap:5px;flex-wrap:wrap;margin-top:8px;align-items:center">' +
            '<span class="muted" style="font-size:11px">快捷填充：</span>' +
            '<button type="button" class="outline sm" data-dual-tpl="pro_p20">Pro / p20</button>' +
            '<button type="button" class="outline sm" data-dual-tpl="pro_cleaved">Pro / Cleaved</button>' +
            '<button type="button" class="outline sm" data-dual-tpl="fl_n">FL / N</button>' +
            '<button type="button" class="outline sm" data-dual-tpl="full_cleaved">Full / Cleaved</button>' +
            '<button type="button" class="outline sm" data-dual-tpl="i_ii">I / II</button>' +
            '<button type="button" class="outline sm" data-dual-tpl="clear">清空</button>' +
            '</div>'
          : ''
      dialog(
        '检测到 ' + detectedBands.count + ' 条带，如何标注？',
        '<p style="margin:0 0 6px">' +
          hintText +
          '</p>' +
          inputsHtml +
          tplBtns +
          '<div style="display:flex;flex-direction:column;gap:5px;margin-top:10px;font-size:11.5px;color:var(--muted)">' +
          '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="dual-band-remember" checked> 记住「' +
          esc(base || '该蛋白') +
          '」的拆分命名（下次自动预填）</label>' +
          '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="dual-band-skip-future"> 「' +
          esc(base || '该蛋白') +
          '」以后默认单标签，不再提示双条带</label>' +
          '</div>' +
          '<div class="row" style="margin-top:14px;justify-content:flex-end;flex-wrap:wrap;gap:6px">' +
          btn('commitKeepSingle', '保持单标签添加', hasPreset ? 'outline' : 'primary') +
          btn('commitMarkNonspecific', '单标签 + 副带标 *', 'outline', '保留主蛋白名，并在较弱/次要条带旁添加 * 非特异杂带标记') +
          btn('commitWithSplit', '按以上命名拆分添加', hasPreset ? 'primary' : 'outline') +
          '</div>',
      )
      for (const tb of $$('dialog [data-dual-tpl]')) {
        tb.onclick = () => {
          const tpl = tb.dataset.dualTpl
          const pairs = {
            pro_p20: ['Pro-' + base, base + ' p20'],
            pro_cleaved: ['Pro-' + base, 'Cleaved ' + base],
            fl_n: [base + '-FL', base + '-N'],
            full_cleaved: [base + ' (Full)', 'Cleaved ' + base],
            i_ii: [base + '-I', base + '-II'],
            clear: ['', ''],
          }[tpl]
          if (!pairs) return
          pairs.forEach((txt, i) => {
            const el = $('#dual-band-inp-' + i)
            if (el) el.value = txt
          })
        }
      }
      return ''
    }
  }

  const img = await load(f)
  const id = editId || crypto.randomUUID()
  const confirmedMarkers = (markers || []).filter((mk) => mk.confirmed)
  const cleanLev = isLeveled(leveling) ? { ...leveling } : identityLeveling(f.w, f.h)
  const cleanAdj = { ...defaultDisplayAdjust(), ...(adjust || {}) }
  const cleanGroup = (group || '').trim()
  rememberGroup(cleanGroup)

  const cleanBands = (bands || [])
    .filter((b) => b && String(b.name || '').trim())
    .map((b, idx) => ({
      id: b.id || 'b-' + idx + '-' + Date.now(),
      name: String(b.name).trim(),
      kda: parseTargetKDa(b.kda),
      marker: b.marker || 'tick',
      t: Math.max(0.02, Math.min(0.98, Number(b.t) || 0.5)),
    }))
    .sort((a, b) => a.t - b.t)
  if (cleanBands.length >= 2 && label.trim()) {
    rememberDualBandNames(label.trim(), cleanBands.map((b) => b.name))
  }

  const mwList = parseTargetKDaList(targetKDaText)
  const targetKDaValue =
    mwList.length > 1 ? mwList.join(', ') : mwList.length === 1 ? mwList[0] : null

  const memBbox = analysis?.membranes?.[membraneIndex]?.bbox
    ? { ...analysis.membranes[membraneIndex].bbox }
    : null

  const prevRow = editId ? s.rows.find((r) => r.id === editId) : null
  const isHousekeeping = /^(gapdh|β-?actin|actin|α-?tubulin|tubulin|β-?tubulin|vinculin|hsp90|histone|lamin|cox\s*iv)$/i.test(
    label.trim(),
  )
  const rowObj = {
    id,
    raw: f.id,
    merge: m?.id || null,
    box: { ...box },
    boxSource: boxSource || 'manual',
    membraneBounds: memBbox,
    label: label.trim(),
    group: cleanGroup,
    targetKDa: targetKDaValue,
    antibodyId: antibodyId || '',
    bands: cleanBands,
    notes: Array.isArray(notes) ? notes.map((n) => ({ ...n })) : [],
    leveling: cleanLev,
    adjust: cleanAdj,
    splices: Array.isArray(splices) ? [...splices] : [],
    quantBounds: Array.isArray(quantBounds) ? quantBounds.map((x) => [...x]) : null,
    quantValues: Array.isArray(quantValues) ? [...quantValues] : null,
    showQuant: prevRow ? prevRow.showQuant !== false : !isHousekeeping,
    markers: (markers || []).map((mk) => ({ ...mk })),
    markerRefSide: markerRefSide || 'all',
    exclusions: (exclusions || []).map((ex) => ({
      id: ex.id,
      x1: ex.x1,
      x2: ex.x2,
      side: ex.side,
      source: ex.source,
    })),
    legacyMw: confirmedMarkers.length ? '' : legacyMw || '',
    legacyTick: confirmedMarkers.length ? 50 : legacyTick ?? 50,
    legacyUnverified: confirmedMarkers.length ? false : !!legacyUnverified,
  }

  familyParams.set(familyKey(f), {
    leveling: { ...cleanLev },
    exclusions: rowObj.exclusions.map((e) => ({ ...e })),
    box: { ...rowObj.box },
    markers: rowObj.markers.map((mk) => ({ ...mk })),
    markerRefSide: rowObj.markerRefSide,
    group: cleanGroup,
  })

  cache.set(id, raster(img, rowObj.box, Infinity, rowObj.leveling, 255, rowObj.adjust))
  saveState()
  if (count !== s.count) setPanelLaneCount(count, true)
  if (editId) {
    const idx = s.rows.findIndex((r) => r.id === editId)
    if (idx >= 0) s.rows[idx] = rowObj
    else s.rows.push(rowObj)
    if (s.sortMode === 'auto_kda_desc') s.rows = sortRowsByGroupKDa(s.rows)
  } else {
    if (s.sortMode === 'auto_kda_desc') s.rows = insertRowInAutoOrder(s.rows, rowObj)
    else s.rows.push(rowObj)
  }
  selId = id
  mode = 2
  draft = null
  focus = false
  zoom = 1
  saveAutosave()
  render()
}

function isCellInSel(i, j) {
  if (!cellSel) return false
  const rMin = Math.min(cellSel.r1, cellSel.r2)
  const rMax = Math.max(cellSel.r1, cellSel.r2)
  const cMin = Math.min(cellSel.c1, cellSel.c2)
  const cMax = Math.max(cellSel.c1, cellSel.c2)
  return i >= rMin && i <= rMax && j >= cMin && j <= cMax
}

function updateCellSelectionStyles() {
  for (const inp of $$('.matrix input[data-cell-r]')) {
    const r = Number(inp.dataset.cellR)
    const c = Number(inp.dataset.cellC)
    inp.classList.toggle('cell-selected', isCellInSel(r, c))
  }
}

function applyRichWrap(prefix, suffix) {
  const inp = lastFocusedTextInput
  if (!inp || !document.body.contains(inp)) {
    toast('请先点击一个单元格或名称输入框')
    return
  }
  const start = inp.selectionStart ?? inp.value.length
  const end = inp.selectionEnd ?? inp.value.length
  const selected = inp.value.slice(start, end)
  const nextVal =
    inp.value.slice(0, start) + prefix + (selected || 'x') + suffix + inp.value.slice(end)
  inp.value = nextVal
  inp.dispatchEvent(new Event('input', { bubbles: true }))
  inp.focus()
  if (selected) inp.setSelectionRange(start + prefix.length, end + prefix.length)
  else inp.setSelectionRange(start + prefix.length, start + prefix.length + 1)
}

function insertSymbol(sym) {
  const inp = lastFocusedTextInput
  if (!inp || !document.body.contains(inp)) {
    toast('请先点击一个单元格或名称输入框')
    return
  }
  const start = inp.selectionStart ?? inp.value.length
  const end = inp.selectionEnd ?? inp.value.length
  inp.value = inp.value.slice(0, start) + sym + inp.value.slice(end)
  inp.dispatchEvent(new Event('input', { bubbles: true }))
  inp.focus()
  inp.setSelectionRange(start + sym.length, start + sym.length)
}

function applyCellColor(hex) {
  if (!cellSel) {
    toast('请先在下方表格中选中一个或多个单元格')
    return
  }
  const rMin = Math.min(cellSel.r1, cellSel.r2)
  const rMax = Math.max(cellSel.r1, cellSel.r2)
  const cMin = Math.min(cellSel.c1, cellSel.c2)
  const cMax = Math.max(cellSel.c1, cellSel.c2)
  const colorVal = hex === '#000000' ? '' : hex
  saveState()
  for (let r = rMin; r <= rMax; r++) {
    const cond = s.conditions[r]
    if (!cond) continue
    if (!Array.isArray(cond.colors)) cond.colors = []
    if (cond.kind === 'dots' && prefs.dotSyncColor && rMin === rMax && cMin === cMax && cMin >= 0) {
      const targetVal = String(cond.cells[cMin] || '').trim()
      if (targetVal) {
        for (let c = 0; c < s.count; c++) {
          if (String(cond.cells[c] || '').trim() === targetVal) cond.colors[c] = colorVal
        }
        continue
      }
    }
    for (let c = cMin; c <= cMax; c++) {
      if (c < 0) cond.titleColor = colorVal
      else cond.colors[c] = colorVal
    }
  }
  saveAutosave()
  render()
}

function table() {
  if (!matrix || focus) return ''
  const lineLabels = { none: '无线', rule: '横线', bracket: '方括号' }
  const kindLabels = { text: '文本', dots: '●○', 'wedge-inc': '◢', 'wedge-dec': '◣', scale: '刻度' }
  const activePal = COLOR_PALETTES[prefs.palette] || COLOR_PALETTES.okabe || Object.values(COLOR_PALETTES)[0]

  const palSelect =
    '<select class="pal-sel" data-key="palette" aria-label="色板">' +
    Object.entries(COLOR_PALETTES)
      .map(
        ([k, p]) =>
          '<option value="' +
          esc(k) +
          '" ' +
          (k === prefs.palette ? 'selected' : '') +
          '>' +
          esc(p.name) +
          '</option>',
      )
      .join('') +
    '</select>'

  const morePop = symbolPopoverOpen
    ? '<div class="sym-popover">' +
      MORE_SYMBOLS.map(
        ([cat, syms]) =>
          '<div class="sym-cat"><small>' +
          cat +
          '</small><div class="sym-grid">' +
          syms.map((sym) => btn('sym:' + sym, esc(sym), 'fmt-btn', '插入 ' + sym)).join('') +
          '</div></div>',
      ).join('') +
      '</div>'
    : ''

  const richBar =
    '<div class="rich-bar">' +
    '<div class="row" style="gap:3px;flex-wrap:wrap">' +
    btn('richfmt:italic', '<i>I</i>', 'fmt-btn', '斜体 *text*（如 *Gene*）') +
    btn('richfmt:sup', 'x²', 'fmt-btn', '上标 ^{text}（如 ^{-/-}）') +
    btn('richfmt:sub', 'x₂', 'fmt-btn', '下标 _{text}（如 H_{2}O_{2}）') +
    btn('sym:\\\\', '↵ 换行', 'fmt-btn', '在光标处插入换行符 \\\\（窄分组分两行显示，保持同行字号统一）') +
    '<span class="divider" style="height:14px"></span>' +
    QUICK_SYMBOLS.map((sym) => btn('sym:' + sym, sym, 'fmt-btn', '插入符号 ' + sym)).join('') +
    btn('togglesympop', symbolPopoverOpen ? '收起符号 ▴' : '更多符号 ▾', 'fmt-btn') +
    '</div><div class="row" style="gap:4px;flex-wrap:wrap">' +
    palSelect +
    activePal.colors
      .map(
        ([hex, name]) =>
          '<button data-act="cellcolor:' +
          hex +
          '" class="color-dot" style="background:' +
          hex +
          '" title="设为 ' +
          esc(name) +
          ' (' +
          hex +
          ')"></button>',
      )
      .join('') +
    '<label class="dotsync-lbl" title="对 ●○ 行中相同符号（如全部 + 或全部 -）一键同步改色"><input type="checkbox" id="toggle-dotsync" ' +
    (prefs.dotSyncColor ? 'checked' : '') +
    '> 同值同色</label>' +
    '<span class="divider" style="height:14px"></span>' +
    btn('condcellnoline', '本格无线', 'fmt-btn', '切换所选单元格是否隐藏底部横线/方括号（仅对当前选中格生效）') +
    '</div></div>' +
    morePop

  let html =
    '<div class="cond" style="position:relative"><div class="condition">' +
    row(
      '泳道表头 ' +
        '<input type="number" class="lane-cnt-inp" data-key="panelCount" min="1" max="30" value="' +
        s.count +
        '" title="支持直接输入或鼠标滚轮修改整个 Panel 泳道数">' +
        '<span style="font-size:12px;color:var(--g)">lanes</span>',
    ) +
    row(
      btn('copycondtable', '复制表格', 'outline', '复制泳道表头条件（同时支持粘贴进 Excel / Prism 与 Word / PPT / 飞书）') +
        btn('togglesyntaxpop', '? 语法与快捷键', 'outline', '查看富文本语法与表格快捷键'),
    ) +
    '</div>' +
    richBar +
    '<div class="gridwrap"><div class="matrix" id="cond-matrix" style="grid-template-columns:22px 84px 168px repeat(' +
    s.count +
    ',minmax(38px,1fr)) 26px">'

  // Read-only Lane 1..N ruler header row with column resizers
  html +=
    '<span class="ruler-cell"></span><span class="ruler-cell">泳道序号<span class="col-resizer"></span></span><span class="ruler-cell">样式选项<span class="col-resizer"></span></span>'
  for (let j = 0; j < s.count; j++) {
    html += '<span class="ruler-cell">Lane ' + (j + 1) + '<span class="col-resizer"></span></span>'
  }
  html += '<span class="ruler-cell"></span>'

  s.conditions.forEach((rawC, i) => {
    const c = normalizeAppCond(rawC)
    s.conditions[i] = c
    html +=
      '<span class="cond-grip" draggable="true" data-cond-idx="' +
      i +
      '" title="拖动调整表头行顺序">' +
      ic('grip', 12) +
      '</span>'
    const titleSelCls = isCellInSel(i, -1) ? ' cell-selected' : ''
    const titleColStyle = c.titleColor ? 'style="color:' + esc(c.titleColor) + '"' : ''
    html += control(
      'title:' + i,
      c.title,
      '行标题 ' + (i + 1),
      'cap' + titleSelCls,
      28,
      '行名(可留空)',
      'data-cell-r="' + i + '" data-cell-c="-1" ' + titleColStyle,
    )
    html +=
      ('<div class="cond-opts">' +
        btn('condtoggle:' + i + ':merge', '合并', c.merge ? 'opt-on' : '', '合并相邻同名单元格') +
        btn(
          'condtoggle:' + i + ':line',
          lineLabels[c.line],
          c.line !== 'none' ? 'opt-on' : '',
          '切换底部线型：无线 / 横线 / 方括号',
        ) +
        btn(
          'condtoggle:' + i + ':angle',
          c.angle ? c.angle + '°' : '0°',
          c.angle !== 0 ? 'opt-on' : '',
          '切换文字角度：0° / 45° / 90°',
        ) +
        btn(
          'condtoggle:' + i + ':kind',
          kindLabels[c.kind] || '文本',
          c.kind !== 'text' ? 'opt-on' : '',
          '切换表现形式：文本 / 圆点 ●○ / 递增三角 ◢ / 递减三角 ◣ / 2D 刻度轴',
        ) +
        '</div>'
      ).replace(/<button /g, '<button tabindex="-1" ')
    const rowHasAny = c.cells.some((cv) => String(cv || '').trim())
    for (let j = 0; j < s.count; j++) {
      const selCls = isCellInSel(i, j) ? ' cell-selected' : ''
      const col = c.colors[j] || ''
      const styleAttr = col ? 'style="color:' + esc(col) + '"' : ''
      const ph = rowHasAny ? '' : c.kind === 'dots' ? '+/-' : c.kind.startsWith('wedge') ? '同字连三角' : ''
      const rawVal = c.cells[j] || ''
      const hasMarkup = /\*[^*]+\*|\^\{[^}]+\}|_\{[^}]+\}/.test(rawVal)
      const noLineCls = c.noLineCells?.[j] ? ' cell-noline' : ''
      const inpHtml = control(
        'cell:' + i + ':' + j,
        rawVal,
        '第 ' + (i + 1) + ' 行，泳道 ' + (j + 1),
        (c.merge ? 'treat' : '') + selCls + noLineCls + (hasMarkup ? ' has-rich' : ''),
        36,
        ph,
        'data-cell-r="' + i + '" data-cell-c="' + j + '" ' + styleAttr,
      )
      html +=
        '<span class="cell-wrap">' +
        inpHtml +
        '<span class="cell-rich' +
        (hasMarkup ? '' : ' is-plain') +
        '" ' +
        styleAttr +
        '>' +
        (hasMarkup ? richTextToHtml(rawVal) : '') +
        '</span></span>'
    }
    html += icon('delcond:' + i, 'x', '移除表头行 ' + (i + 1)).replace('<button ', '<button tabindex="-1" ')
  })
  return (
    html +
    '</div></div>' +
    btn('addcond', '＋ 添加表头行', 'addcond-wide', '在泳道表头底部新增一行') +
    '</div>'
  )
}

function bindMatrixEvents() {
  const mat = $('#cond-matrix')
  if (!mat) return

  mat.onmousedown = (e) => {
    const inp = e.target.closest('input[data-cell-r]')
    if (!inp || e.button !== 0) return
    const r = Number(inp.dataset.cellR)
    const c = Number(inp.dataset.cellC)
    if (e.shiftKey && cellSel) {
      e.preventDefault()
      cellSel = { ...cellSel, r2: r, c2: c }
      updateCellSelectionStyles()
      return
    }
    cellSel = { r1: r, c1: c, r2: r, c2: c }
    cellDragging = true
    updateCellSelectionStyles()
  }

  mat.onmouseover = (e) => {
    if (!cellDragging || !cellSel) return
    const inp = e.target.closest('input[data-cell-r]')
    if (!inp) return
    const r = Number(inp.dataset.cellR)
    const c = Number(inp.dataset.cellC)
    if (r !== cellSel.r2 || c !== cellSel.c2) {
      cellSel = { ...cellSel, r2: r, c2: c }
      updateCellSelectionStyles()
    }
  }

  mat.ondragstart = (e) => {
    const grip = e.target.closest('.cond-grip[data-cond-idx]')
    if (!grip) return
    condDragIdx = Number(grip.dataset.condIdx)
    grip.classList.add('dragging')
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', 'cond:' + condDragIdx)
  }

  mat.ondragover = (e) => {
    if (condDragIdx === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  mat.ondrop = (e) => {
    if (condDragIdx === null) return
    e.preventDefault()
    const targetEl = e.target.closest('[data-cond-idx], input[data-cell-r], input[data-key^="title:"]')
    let toIdx = condDragIdx
    if (targetEl) {
      if (targetEl.dataset.condIdx !== undefined) toIdx = Number(targetEl.dataset.condIdx)
      else if (targetEl.dataset.cellR !== undefined) toIdx = Number(targetEl.dataset.cellR)
      else if (targetEl.dataset.key?.startsWith('title:'))
        toIdx = Number(targetEl.dataset.key.split(':')[1])
    }
    const fromIdx = condDragIdx
    condDragIdx = null
    if (fromIdx !== toIdx && toIdx >= 0 && toIdx < s.conditions.length) {
      saveState()
      const [moved] = s.conditions.splice(fromIdx, 1)
      s.conditions.splice(toIdx, 0, moved)
      cellSel = null
      saveAutosave()
      render()
      toast('已调整泳道表头行顺序')
    }
  }

  mat.ondragend = () => {
    condDragIdx = null
    for (const el of $$('.cond-grip.dragging')) el.classList.remove('dragging')
  }
}

document.addEventListener('mouseup', () => {
  cellDragging = false
})

document.addEventListener('focusin', (e) => {
  if (e.target.matches('input[type="text"], textarea')) {
    lastFocusedTextInput = e.target
  }
})

function compose() {
  const curIdx = selectedIndex()
  const r = s.rows[curIdx]
  const opts = (k, title, arr) =>
    pick(
      k,
      title,
      arr.map((v) => [v, v]),
      s[k],
    )
  const sw = (k, title) => field(title, btn('switch:' + k, '', 'switch ' + (s[k] ? 'on' : ''), title))
  const visibleTicks = getRowVisibleTicks(r)
  const proj = projectMarkersToCrop(r.markers || [], r.box, r.leveling, r.markerRefSide || 'all')

  const miniNum = (k, label, v, min, max, step, unit, ph = '') =>
    '<div class="aside-mini"><span>' +
    label +
    '</span><label class="num"><input data-set="' +
    k +
    '" type="number" aria-label="' +
    esc(label) +
    '" value="' +
    (ph && !v ? '' : v) +
    '" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '"' +
    (ph ? ' placeholder="' + esc(ph) + '"' : '') +
    '><i>' +
    unit +
    '</i></label></div>'

  const quantSelectedCount = s.rows.filter((x) => x.showQuant !== false).length
  const quantPickerHtml = s.showQuant
    ? '<div class="q-pick-bar">' +
      '<span>已选 ' +
      quantSelectedCount +
      ' / ' +
      s.rows.length +
      ' 条</span>' +
      btn(
        'togglecomposeqlist',
        composeQuantListOpen ? '收起条带 ▴' : '选择条带 ▾',
        'outline',
        '展开或收起需显示定量值的条带列表（与灰度定量页同步）',
      ) +
      '</div>' +
      (composeQuantListOpen
        ? '<div class="q-pick-pop">' +
          '<div class="q-pick-head"><span>按组图顺序勾选</span><span class="row" style="gap:6px">' +
          btn('qshowall', '全选', 'link') +
          btn('qshownone', '全不选', 'link') +
          '</span></div>' +
          getGroupBlocks(s.rows)
            .map((blk) => {
              const gLbl = blk.group || '未分组'
              return (
                '<div class="q-pick-grp"><div class="q-pick-grp-lbl">' +
                esc(gLbl) +
                '</div><div class="q-pick-list">' +
                blk.rows
                  .map((rr) => {
                    const on = rr.showQuant !== false
                    const nm = richTextPlain(rr.label)
                    return (
                      '<button type="button" class="q-pick-chip' +
                      (on ? ' active' : '') +
                      '" data-act="togglerowquant:' +
                      esc(rr.id) +
                      '" title="' +
                      esc(gLbl + ' · ' + nm) +
                      '">' +
                      (on ? '✓ ' : '') +
                      esc(nm) +
                      '</button>'
                    )
                  })
                  .join('') +
                '</div></div>'
              )
            })
            .join('') +
          '</div>'
        : '')
    : ''

  const panelMeta = sec(
    '面板标题与编号',
    field(
      '细胞系/体系',
      control('cellLine', s.cellLine || '', '细胞系或体系名', 'txt', 40, '如 iBMDM / N/TERT'),
    ) +
      '<div id="cellline-pos-wrap" style="' +
      (s.cellLine ? '' : 'display:none') +
      '">' +
      field(
        '标题位置',
        pick(
          'cellLinePos',
          '细胞系位置',
          [
            ['top', '顶部居中'],
            ['bar', '顶部通栏横线'],
            ['bottom-center', '底部居中'],
            ['bottom-left', '底部左对齐'],
          ],
          s.cellLinePos || 'top',
        ),
      ) +
      '<div class="aside-grid-2">' +
      miniNum('cellLineSize', '标题字号', s.cellLineSize || 0, 0, 18, 0.5, 'pt', '自动') +
      '<div class="aside-mini"><span>标题样式</span><div class="aside-style-row">' +
      btn('switch:cellLineBold', 'B', 'fmt-btn ' + (s.cellLineBold !== false ? 'opt-on' : ''), '加粗') +
      btn('switch:cellLineItalic', '<i>I</i>', 'fmt-btn ' + (s.cellLineItalic ? 'opt-on' : ''), '斜体') +
      '</div></div></div>' +
      '</div>' +
      sw('showLetter', '显示面板字母') +
      (s.showLetter
        ? '<div class="aside-grid-2">' +
          '<div class="aside-mini"><span>字母</span>' +
          control('letter', s.letter || 'A', '面板字母', 'txt', 6) +
          '</div>' +
          '<div class="aside-mini"><span>格式</span>' +
          pick(
            'letterCase',
            '字母格式',
            [
              ['upper', '大写 A, B'],
              ['lower', '小写 a, b'],
            ],
            s.letterCase || 'upper',
          ) +
          '</div></div>'
        : '') +
      sw('laneNumbers', '底部泳道编号 (1..N)') +
      sw('showQuant', '图条下方显示定量值') +
      quantPickerHtml,
  )

  const layout = sec(
    '布局预设',
    '<label class="preset"><span class="mini"><i></i><i></i><i></i></span>' +
      opts('preset', '布局预设', ['Nature', 'Cell', 'Science', 'Classic', 'Compact', 'Minimal', '自定义']) +
      ic('down') +
      '</label>',
  )
  const text = sec(
    '文字与标注',
    field('字体', opts('font', '字体', fonts)) +
      '<div class="aside-grid-2">' +
      miniNum('size', '字号', s.size, 5, 14, 0.5, 'pt') +
      '<div class="aside-mini"><span>蛋白名对齐</span>' +
      pick(
        'labelAlign',
        '蛋白名对齐',
        [
          ['right', '右对齐'],
          ['left', '左对齐'],
        ],
        s.labelAlign || 'right',
      ) +
      '</div></div>' +
      '<div class="aside-grid-2">' +
      '<div class="aside-mini"><span>分组位置</span>' +
      opts('side', '分组位置', ['左侧', '右侧']) +
      '</div>' +
      '<div class="aside-mini"><span>分子量标注</span><div class="aside-mini-sw"><span>' +
      (s.kda ? '显示' : '隐藏') +
      '</span>' +
      btn('switch:kda', '', 'switch ' + (s.kda ? 'on' : ''), '分子量标注') +
      '</div></div></div>' +
      '<div class="aside-grid-2">' +
      '<div class="aside-mini"><span>蛋白名前缀</span>' +
      '<div class="seg">' +
      [
        ['', '无'],
        ['α-', 'α-'],
        ['IB: ', 'IB:'],
      ]
        .map(([val, lbl]) =>
          btn('setprefix:' + val, lbl, (s.labelPrefix || '') === val ? 'active' : '', '统一为蛋白名添加前缀'),
        )
        .join('') +
      '</div></div>' +
      '<div class="aside-mini"><span>分组文字</span><div class="aside-mini-sw"><span>' +
      (s.groupVertical ? '竖排 90°' : '横排') +
      '</span>' +
      btn('switch:groupVertical', '', 'switch ' + (s.groupVertical ? 'on' : ''), '竖排旋转分组文字') +
      '</div></div></div>' +
      field(
        '外层总分组',
        control('outerGroup', s.outerGroup || '', '如 2D SDS-PAGE（留空不显示）', 'txt', 36),
      ),
  )
  const style = sec(
    '边框与间距',
    '<div class="aside-grid-2">' +
      '<div class="aside-mini"><span>图像边框</span><div class="aside-mini-sw"><span>' +
      (s.border ? '开启' : '关闭') +
      '</span>' +
      btn('switch:border', '', 'switch ' + (s.border ? 'on' : ''), '图像边框') +
      '</div></div>' +
      (s.border
        ? miniNum('frame', '边框线宽', s.frame, 0.1, 2, 0.05, 'pt')
        : '<div class="aside-mini"><span>边框线宽</span><span class="muted" style="line-height:28px">未开启</span></div>') +
      '</div>' +
      '<div class="aside-grid-3">' +
      miniNum('width', '图条宽', s.width, 20, 160, 1, 'mm') +
      miniNum('gap', '行间距', s.gap, 0, 10, 0.1, 'mm') +
      miniNum('groupgap', '组间距', s.groupgap, 0, 15, 0.1, 'mm') +
      '</div>',
  )
  const mkSummary = visibleTicks.length
    ? visibleTicks.map((t) => t.label).join(' / ') +
      ' kDa' +
      (r.legacyUnverified ? '（旧版待复核）' : '')
    : proj.hidden.length
      ? '已标定但超出裁剪高度（已隐藏）'
      : '未标定（双击条带进入重裁页标定）'

  const curFile = get(r.raw)
  const siblingExps = curFile
    ? files.filter(
        (x) => !x.merge && x.family === curFile.family && x.w === curFile.w && x.h === curFile.h,
      )
    : []
  const expSwitchHtml =
    siblingExps.length > 1
      ? field(
          '切换同膜曝光',
          pick(
            'rswitchExp',
            '切换同膜曝光',
            siblingExps.map((x) => [
              files.indexOf(x),
              x.exposure + (x.repeatIndex ? ' · #' + x.repeatIndex : x.copy ? ' (副本)' : ''),
            ]),
            files.indexOf(curFile),
          ),
        )
      : ''

  const spliceSet = new Set(Array.isArray(r.splices) ? r.splices : [])
  const spliceHtml =
    s.count > 1
      ? '<div class="field"><span>合规拼接线 ' +
        btn(
          'togglesplicescope',
          spliceApplyAll ? '全部条带' : '仅当前行',
          'link',
          '切换拼接线作用范围：默认同步应用到当前 Panel 全部条带，或仅应用于当前选中条带',
        ) +
        '</span><div class="preset-chips" style="margin:0">' +
        Array.from({ length: s.count - 1 }, (_, idx) => {
          const laneAfter = idx + 1
          return btn(
            'togglesplice:' + laneAfter,
            laneAfter + '|' + (laneAfter + 1),
            spliceSet.has(laneAfter) ? 'active' : '',
            '在 Lane ' + laneAfter + ' 与 ' + (laneAfter + 1) + ' 之间添加合规拼接白线/竖线（' + (spliceApplyAll ? '同步全部条带' : '仅当前行') + '）',
          )
        }).join('') +
        '</div></div>'
      : ''

  const normRowCheck = normalizeProteinName(r.label, prefs.proteinMap)
  const rowBands = Array.isArray(r.bands) ? r.bands : []
  const rowBandsHtml = rowBands.length
    ? '<div class="mk-list" style="margin-top:8px">' +
      rowBands
        .map((bd, idx) => {
          const isBrk = bd.marker === 'bracket'
          const mkGlyph =
            bd.marker === 'arrow' ? '◀' : isBrk ? ']' : bd.marker === 'none' ? '·' : '—'
          const posHtml = isBrk
            ? '<span class="muted" style="font-size:11px">区间</span><input type="number" step="1" min="2" max="95" data-rband-t1="' +
              idx +
              '" value="' +
              Math.round((bd.t1 ?? Math.max(0.05, (bd.t ?? 0.3) - 0.14)) * 100) +
              '" title="方括号上端位置 %（也可直接拖画布上红点）" style="width:48px">–<input type="number" step="1" min="5" max="98" data-rband-t2="' +
              idx +
              '" value="' +
              Math.round((bd.t2 ?? Math.min(0.95, (bd.t ?? 0.3) + 0.14)) * 100) +
              '" title="方括号下端位置 %（也可直接拖画布下红点）" style="width:48px"><span class="muted" style="font-size:11px">%</span>'
            : '<span class="muted" style="font-size:11px">位置</span><input type="number" step="1" min="2" max="98" data-rband-t="' +
              idx +
              '" value="' +
              Math.round((bd.t ?? 0.5) * 100) +
              '" title="从顶边(0%)到底边(100%)的纵向位置，或填 kDa 自动对齐 / 拖画布红点" style="width:52px"><span class="muted" style="font-size:11px">%</span>'
          return (
            '<div class="mk-band-card">' +
            '<div class="mk-band-row">' +
            btn(
              'togglebandmk:' + idx,
              mkGlyph,
              'fmt-btn',
              '切换标记样式：短线 — / 箭头 ◀ / 范围方括号 ] / 无标记 ·',
            ) +
            '<input type="text" class="band-name-inp" style="flex:1" data-rband-name="' +
            idx +
            '" value="' +
            esc(bd.name || '') +
            '" placeholder="条带名">' +
            icon('delrband:' + idx, 'x', '删除子条带') +
            '</div>' +
            '<div class="mk-band-row">' +
            '<input type="number" step="0.5" min="1" max="2000" style="width:64px" data-rband-kda="' +
            idx +
            '" value="' +
            (bd.kda ?? '') +
            '" placeholder="kDa对齐" title="输入分子量后自动按实测 Marker 对齐到对应水平位置">' +
            posHtml +
            '</div>' +
            '</div>'
          )
        })
        .join('') +
      '</div>'
    : ''

  const rowNotes = Array.isArray(r.notes) ? r.notes : []
  const rowNotesHtml = rowNotes.length
    ? '<div class="mk-list" style="margin-top:6px">' +
      rowNotes
        .map(
          (nt, idx) =>
            '<div class="mk-item">' +
            '<input type="text" class="band-name-inp" data-rnote-text="' +
            idx +
            '" value="' +
            esc(nt.text || '') +
            '" placeholder="如 * / IgG H">' +
            btn('togglenoteside:' + idx, nt.side === 'left' ? '左' : '右', 'fmt-btn', '切换左/右侧') +
            '<input type="number" step="1" min="2" max="98" data-rnote-t="' +
            idx +
            '" value="' +
            Math.round((nt.t ?? 0.5) * 100) +
            '" title="纵向位置 %">%' +
            icon('delrnote:' + idx, 'x', '删除标记') +
            '</div>',
        )
        .join('') +
      '</div>'
    : ''

  const adjDesc = isDisplayAdjusted(r.adjust) ? describeDisplayAdjust(r.adjust) : ''

  const props = sec(
    '所选图层' + tag(curIdx + 1 + ' / ' + s.rows.length, 'blue'),
    groupDatalistHtml() +
      field('名称', control('label', r.label, '图层名称')) +
      (normRowCheck.changed
        ? '<div class="row" style="margin-top:5px">' +
          btn('normRowLabel:' + normRowCheck.normalized, '规范为 ' + esc(normRowCheck.normalized), 'blue') +
          '</div>'
        : '') +
      field(
        '分组',
        control('group', r.group, '分组名称', 'txt', 32, '如 WCL / SN', 'list="group-dict-list"'),
      ) +
      groupChipsHtml(r.group, 'pickrgroup') +
      field(
        '理论分子量',
        control('targetKDa', formatTargetKDaList(r), '理论分子量', 'txt', 28, '如 53 或 53, 32'),
      ) +
      expSwitchHtml +
      antibodySelectHtml('rantibody', r.antibodyId || '', 'syncabname:row') +
      spliceHtml +
      '<div class="row tools">' +
      btn(
        'autodetectbands',
        '自动检测双带',
        'outline',
        '自动识别当前膜内的多条带（支持仅在部分泳道出现的剪切带）',
      ) +
      btn('addrband', '＋ 子条带', 'outline') +
      btn('addrbandbracket', '＋ 方括号', 'outline', '添加多聚体/弥散带范围方括号标注（如 ASC oligomer）') +
      btn('addnote:*', '＋ * 标记', 'outline', '添加非特异条带星号标记') +
      btn('addnote:IgG H', '＋ IgG', 'outline', '添加 IgG 重链/轻链标记') +
      '</div>' +
      rowBandsHtml +
      rowNotesHtml +
      (rowBands.length
        ? '<small class="muted">提示：填 kDa 自动对齐刻度，或直接上下拖动预览画布品红圆点微调（导出成图无红点）</small>'
        : '') +
      field(
        '组图显示本行定量',
        btn(
          'togglerowquant:' + r.id,
          '',
          'switch ' + (s.showQuant && r.showQuant !== false ? 'on' : ''),
          '在条带下方标注各泳道相对灰度比值（开启自动计算并联动显示）',
        ),
      ) +
      field('实测 Marker', '<small>' + esc(mkSummary) + '</small>') +
      (isLeveled(r.leveling)
        ? field('调平角度', '<small>' + r.leveling.angleDeg.toFixed(2) + '° (双线性)</small>')
        : '') +
      (adjDesc ? field('整图线性显示', '<small>' + esc(adjDesc) + '</small>') : '') +
      '<div class="row tools">' +
      btn('edit:' + r.id, '重裁 / 标定', 'outline') +
      btn('up', '上移', 'outline', '', curIdx <= 0) +
      btn('down', '下移', 'outline', '', curIdx >= s.rows.length - 1) +
      btn('remove', '移除', 'link') +
      '</div>',
  )
  return (
    '<main><div class="toolbar">' +
    row(
      '<strong title="' +
        esc(s.name) +
        '">' +
        esc(s.name) +
        '</strong>' +
        tag('双击条带重裁 · 双击文字改名 · 拖动排序', 'hide-md') +
        line +
        icon('out', 'sub', '缩小') +
        btn('fit', '100%', 'zoom', '适应画布') +
        icon('in', 'add', '放大'),
    ) +
    row(
      btn(
        'addann',
        '＋ 文本框',
        'outline',
        '在画布上添加可自由拖动与双击编辑的矢量文本框（支持多天重复实验/条件标注）',
      ) +
        btn(
          'togglemirror',
          '⇄ 左右互换',
          s.mirrorLayout ? 'blue' : 'outline',
          '一键切换蛋白名与 kDa / 分组标注的左右位置（适配不同期刊排版规范）',
        ) +
        btn('archiveCurrent', ic('archive', 14) + '归档', 'outline', '将当前 Panel 存入本地多课题归档库') +
        btn('copypng', '复制图片', 'outline', '复制 300 DPI 高清组图到剪贴板') +
        btn('matrix', ic('table') + '泳道表头', matrix && !focus ? 'blue' : 'outline') +
        icon('focus', 'max', focus ? '退出预览' : '预览成图'),
    ) +
    '</div><div class="stage"><div class="sheet" data-panel-title="' +
    esc(s.name) +
    '"></div></div>' +
    (matrix && !focus ? '<div class="compose-splitter" id="compose-splitter" title="上下拖动调节组图与泳道表头比例（双击重置）"></div>' : '') +
    table() +
    '</main><aside class="compose-aside"><div class="bar">' +
    row(ic('sliders') + '<strong>排版样式</strong>') +
    row(secToggleAllBtn() + btn('restore', '还原', 'link')) +
    '</div>' +
    annotationInspectorHtml() +
    panelMeta +
    layout +
    text +
    style +
    props +
    '</aside>'
  )
}

function fit() {
  const el = $('.stage'),
    sheet = $('.sheet'),
    v = $('.sheet>svg')?.viewBox?.baseVal
  if (!el || !sheet || !v) return
  const w = Math.min(
    el.clientWidth - 66,
    (Math.max(210, el.clientHeight - 60) * v.width) / v.height,
    980,
  )
  sheet.style.width = Math.max(120, w * zoom) + 'px'
  const zEl = $('.zoom')
  if (zEl) zEl.textContent = Math.round(zoom * 100) + '%'
}

function redraw() {
  const sh = $('.sheet')
  if (!sh) return
  lastScene = scene(s, cache)
  sh.innerHTML = svg(lastScene, focus ? -1 : selectedIndex())
  if (!focus && selAnnId && Array.isArray(lastScene.annBounds)) {
    const ab = lastScene.annBounds.find((b) => b.id === selAnnId)
    const svgEl = sh.querySelector('svg')
    if (ab && svgEl) {
      const NS = 'http://www.w3.org/2000/svg'
      const rect = document.createElementNS(NS, 'rect')
      rect.setAttribute('class', 'ann-sel-box')
      rect.setAttribute('x', ab.x.toFixed(2))
      rect.setAttribute('y', ab.y.toFixed(2))
      rect.setAttribute('width', ab.w.toFixed(2))
      rect.setAttribute('height', ab.h.toFixed(2))
      rect.setAttribute('rx', '1.5')
      svgEl.appendChild(rect)
    }
  }
  fit()
  header()
}

function review() {
  const html = s.rows
    .map((r, i) => {
      const f = get(r.raw),
        m = get(r.merge),
        b = r.box
      const poly = cropBoxToOrigPolygon(b, r.leveling)
      const polyPts = poly.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ')
      const proj = projectMarkersToCrop(r.markers || [], b, r.leveling, r.markerRefSide || 'all')
      const mwStr = formatTargetKDaList(r)
      const adjDesc = isDisplayAdjusted(r.adjust) ? describeDisplayAdjust(r.adjust) : ''
      return (
        '<div class="card"><div class="lineup">' +
        row(
          tag('行 ' + (i + 1), 'blue') +
            esc((r.group ? r.group + ' · ' : '') + r.label) +
            (mwStr ? tag('目标 ' + mwStr + ' kDa') : ''),
        ) +
        btn('edit:' + r.id, '复核选区', 'link') +
        '</div><div class="pair">' +
        [f, m]
          .filter(Boolean)
          .map((g) => {
            const useLev = !reviewFullFrame && isLeveled(r.leveling)
            const imgW = useLev ? r.leveling.canvasW : g.w
            const imgH = useLev ? r.leveling.canvasH : g.h
            const vb = reviewFullFrame
              ? { x: 0, y: 0, w: g.w, h: g.h }
              : computeMembraneViewBox(r, imgW, imgH)
            let svgVb = { ...vb }
            let mkSvg = ''
            if (g.merge && Array.isArray(r.markers)) {
              const confirmed = r.markers
                .filter((mk) => mk.confirmed && mk.kda > 0)
                .map((mk) => {
                  const pt = useLev ? forwardPoint({ x: mk.x, y: mk.y }, r.leveling) : { x: mk.x, y: mk.y }
                  return { ...mk, px: pt.x, py: pt.y }
                })
              if (confirmed.length) {
                const fSz = Math.max(18, Math.round(vb.w * 0.032))
                const labelPad = Math.max(88, Math.round(fSz * 4.2))
                const avgX = confirmed.reduce((acc, mk) => acc + mk.px, 0) / confirmed.length
                const onRight = avgX > vb.x + vb.w * 0.5
                if (onRight) svgVb.w += labelPad
                else {
                  svgVb.x -= labelPad
                  svgVb.w += labelPad
                }
                const uniq = []
                const seenK = new Set()
                for (const mk of confirmed) {
                  if (!seenK.has(mk.kda)) {
                    seenK.add(mk.kda)
                    uniq.push(mk)
                  }
                }
                const resolved = resolveTickLabelPositions(
                  uniq.map((mk) => ({
                    ...mk,
                    label: '~' + formatKDa(mk.kda),
                    t: (mk.py - vb.y) / Math.max(1, vb.h),
                  })),
                  vb.y + fSz * 0.6,
                  Math.max(10, vb.h - fSz * 1.2),
                  fSz * 1.2,
                )
                const tickLen = Math.max(10, Math.round(fSz * 0.55))
                const edgeX = onRight ? vb.x + vb.w : vb.x
                mkSvg +=
                  '<rect x="' +
                  (onRight ? edgeX : svgVb.x) +
                  '" y="' +
                  svgVb.y +
                  '" width="' +
                  labelPad +
                  '" height="' +
                  svgVb.h +
                  '" fill="#ffffff"/>' +
                  '<text x="' +
                  (onRight ? edgeX + tickLen + 6 : edgeX - tickLen - 6) +
                  '" y="' +
                  (vb.y + fSz * 0.95) +
                  '" text-anchor="' +
                  (onRight ? 'start' : 'end') +
                  '" font-size="' +
                  Math.round(fSz * 0.82) +
                  '" font-weight="700" fill="#475569">kDa</text>'
                for (const mk of resolved) {
                  const ly = mk.labelY
                  const ty = mk.tickY
                  mkSvg +=
                    '<line x1="' +
                    edgeX +
                    '" y1="' +
                    ty +
                    '" x2="' +
                    (onRight ? edgeX + tickLen : edgeX - tickLen) +
                    '" y2="' +
                    ty +
                    '" stroke="#d81b60" stroke-width="1.8" vector-effect="non-scaling-stroke"/>' +
                    '<text x="' +
                    (onRight ? edgeX + tickLen + 6 : edgeX - tickLen - 6) +
                    '" y="' +
                    (ly + fSz * 0.34) +
                    '" text-anchor="' +
                    (onRight ? 'start' : 'end') +
                    '" font-size="' +
                    fSz +
                    '" font-weight="700" fill="#0f172a">' +
                    esc(mk.label) +
                    '</text>'
                }
              }
            }
            const cropOutline = useLev
              ? '<rect x="' +
                b.x +
                '" y="' +
                b.y +
                '" width="' +
                b.w +
                '" height="' +
                b.h +
                '" fill="none" stroke="#df372b" stroke-width="2" vector-effect="non-scaling-stroke"/>'
              : '<polygon points="' +
                polyPts +
                '" fill="none" stroke="#df372b" stroke-width="2" vector-effect="non-scaling-stroke"/>'
            return (
              '<figure><svg viewBox="' +
              [svgVb.x, svgVb.y, svgVb.w, svgVb.h].join(' ') +
              '"><image class="source" data-file="' +
              files.indexOf(g) +
              '" data-row-idx="' +
              i +
              '" width="' +
              imgW +
              '" height="' +
              imgH +
              '"/>' +
              cropOutline +
              mkSvg +
              '</svg><figcaption>' +
              esc(g.path + g.file.name) +
              '</figcaption></figure>'
            )
          })
          .join('') +
        '</div>' +
        row(
          tag(m ? '已选 Merge' : '缺少 Merge', m ? 'blue' : 'amber') +
            tag(
              isLeveled(r.leveling)
                ? '调平 ' + r.leveling.angleDeg.toFixed(2) + '° (双线性)'
                : '0° 原像素精确复制',
              isLeveled(r.leveling) ? 'blue' : '',
            ) +
            (adjDesc ? tag('整图线性: ' + adjDesc, 'amber') : '') +
            (r.splices?.length ? tag('拼接线: Lane ' + r.splices.join(','), 'amber') : '') +
            tag(
              proj.visible.length
                ? '实测 Marker: ' + proj.visible.map((v) => v.label).join('/') + ' kDa'
                : proj.hidden.length
                  ? proj.hidden.length + ' 个 Marker 超出裁剪高度'
                  : r.legacyUnverified && r.legacyMw
                    ? '旧版未复核: ' + r.legacyMw + ' kDa'
                    : '未标 Marker',
              proj.visible.length ? 'blue' : 'amber',
            ),
        ) +
        '<p class="muted">裁剪框 (x, y, w, h) = ' +
        [b.x, b.y, b.w, b.h].join(', ') +
        ' px · 来源：' +
        (r.boxSource === 'auto' ? '自动安全识别' : '人工选区') +
        '</p></div>'
      )
    })
    .join('')
  return (
    '<main><div class="toolbar">' +
    row('<strong title="来源核对（' + esc(s.name) + '）">来源核对（' + esc(s.name) + '）</strong>' + tag(reviewFullFrame ? '全画幅原图' : '聚焦膜区视图', 'blue')) +
    row(
      btn('toggleReviewFull', reviewFullFrame ? '切换聚焦膜区' : '显示全画幅', 'outline') +
        btn('page2', '返回组图', 'outline'),
    ) +
    '</div><div class="gallery">' +
    html +
    '</div></main><aside><div class="bar"><strong>来源清单</strong>' + secToggleAllBtn() + '</div>' +
    sec(
      esc(s.name),
      field('图层', s.rows.length) +
        field('关联 Merge', s.rows.filter((r) => r.merge).length) +
        field(
          '已标定 Marker',
          s.rows.filter((r) => (r.markers || []).some((mk) => mk.confirmed)).length,
        ) +
        field('含旋转调平', s.rows.filter((r) => isLeveled(r.leveling)).length) +
        field('整图线性调节', s.rows.filter((r) => isDisplayAdjusted(r.adjust)).length),
    ) +
    sec(
      'Nature 推荐 Source Data',
      '<p>默认聚焦膜区并自动避让放大品红 Marker 标尺；导出时可选择「Nature 推荐对照版 Source Data PDF」（左侧成图 + 右侧同序膜区原图 + 全画幅附页）。</p>' +
        btn('export', '选择导出格式', 'primary widebtn'),
    ) +
    '</aside>'
  )
}

function ensureRowRoiBoxes(r, count) {
  const n = Math.max(1, count || 1)
  const bounds =
    Array.isArray(r.quantBounds) && r.quantBounds.length === n
      ? r.quantBounds
      : Array.from({ length: n }, (_, idx) => [idx / n, (idx + 1) / n])
  if (!r.quantRoi) {
    r.quantRoi = {
      mode: 'full',
      lockSize: true,
      boxHFrac: 0.28,
      yTops: Array.from({ length: n }, () => 0.36),
      boxes: null,
      skipLanes: Array.from({ length: n }, () => false),
    }
  }
  const cfg = r.quantRoi
  if (cfg.lockSize === undefined) cfg.lockSize = true
  const hFrac = Math.max(0.08, Math.min(0.95, Number(cfg.boxHFrac) || 0.28))
  if (!Array.isArray(cfg.yTops) || cfg.yTops.length !== n) {
    cfg.yTops = Array.from({ length: n }, (_, idx) =>
      Number.isFinite(Number(cfg.yTops?.[idx])) ? Number(cfg.yTops[idx]) : Math.max(0, (1 - hFrac) / 2),
    )
  }
  if (!Array.isArray(cfg.skipLanes) || cfg.skipLanes.length !== n) {
    cfg.skipLanes = Array.from({ length: n }, (_, idx) => !!cfg.skipLanes?.[idx])
  }
  if (!Array.isArray(cfg.boxes) || cfg.boxes.length !== n) {
    cfg.boxes = Array.from({ length: n }, (_, idx) => {
      const [bx1, bx2] = bounds[idx] || [idx / n, (idx + 1) / n]
      const pad = (bx2 - bx1) * 0.08
      const x1 = Math.round(Math.max(0, bx1 + pad) * 1000) / 1000
      const x2 = Math.round(Math.min(1, Math.max(x1 + 0.02, bx2 - pad)) * 1000) / 1000
      const y1 = Math.round(Math.max(0, Math.min(1 - hFrac, Number(cfg.yTops[idx] ?? (1 - hFrac) / 2))) * 1000) / 1000
      const y2 = Math.round(Math.min(1, y1 + hFrac) * 1000) / 1000
      return { x1, x2, y1, y2 }
    })
  }
  return cfg
}

async function recomputePanelQuant(focusRowId = null) {
  if (!s.rows.length) return
  if (focusRowId) quantRowId = focusRowId
  if (!s.rows.some((r) => r.id === quantRowId)) quantRowId = s.rows[0].id
  for (const r of s.rows) {
    const f = get(r.raw)
    if (!f) continue
    const img = await load(f)
    // Strictly raw unadjusted pixels!
    const rawPixels = cropLeveledPixels(img, r.box, r.leveling, 255)
    const mappedBounds = Array.isArray(r.quantBounds)
      ? r.quantBounds.map(([x1, x2]) => ({ x1, x2 }))
      : null
    const roiCfg = r.quantRoi ? ensureRowRoiBoxes(r, s.count) : null
    const lanes = quantifyRowLanes(rawPixels, r.box.w, r.box.h, s.count, mappedBounds, roiCfg)
    let hiLoUrl = ''
    if (typeof document !== 'undefined' && lanes.some((ln) => ln.satCount > 0)) {
      const hc = document.createElement('canvas')
      hc.width = r.box.w
      hc.height = r.box.h
      const hctx = hc.getContext('2d')
      if (hctx) {
        const im = hctx.createImageData(r.box.w, r.box.h)
        const d = im.data
        for (let k = 0; k < rawPixels.length; k++) {
          if (rawPixels[k] === 0) {
            const o = k * 4
            d[o] = 239
            d[o + 1] = 68
            d[o + 2] = 68
            d[o + 3] = 220
          }
        }
        hctx.putImageData(im, 0, 0)
        hiLoUrl = hc.toDataURL('image/png')
      }
    }
    quantResults.set(r.id, { lanes, hiLoUrl })
  }
  syncQuantValuesToRows()
  if (mode === 4) render()
}

function syncQuantValuesToRows() {
  const refRes = s.quantRefRowId ? quantResults.get(s.quantRefRowId) : null
  const foldIdx = Math.max(0, Math.min(s.count - 1, Number(s.quantFoldLane) || 0))
  for (const r of s.rows) {
    const res = quantResults.get(r.id)
    if (!res) continue
    const ratios = res.lanes.map((ln, idx) => {
      if (ln.skipped) return null
      if (refRes && refRes.lanes[idx] && !refRes.lanes[idx].skipped && refRes.lanes[idx].intDen > 1e-6) {
        return ln.intDen / refRes.lanes[idx].intDen
      }
      return ln.intDen
    })
    const activeRatios = ratios.filter((v) => v !== null && v > 1e-6)
    let effFold = foldIdx
    if (ratios[effFold] === null || !(ratios[effFold] > 1e-6)) {
      const firstValid = ratios.findIndex((v) => v !== null && v > 1e-6)
      if (firstValid >= 0) effFold = firstValid
    }
    const base = ratios[effFold] > 1e-6 ? ratios[effFold] : Math.max(...activeRatios, 1)
    r.quantValues = ratios.map((v) => (v === null ? '—' : base > 1e-6 ? (v / base).toFixed(2) : '0.00'))
  }
}

function quantView() {
  if (!s.rows.length) return ''
  const curRow = s.rows.find((r) => r.id === quantRowId) || s.rows[0]
  quantRowId = curRow.id
  const curRes = quantResults.get(curRow.id)
  const refRes = s.quantRefRowId ? quantResults.get(s.quantRefRowId) : null
  const foldIdx = Math.max(0, Math.min(s.count - 1, Number(s.quantFoldLane) || 0))
  const bounds =
    Array.isArray(curRow.quantBounds) && curRow.quantBounds.length === s.count
      ? curRow.quantBounds
      : Array.from({ length: s.count }, (_, idx) => [idx / s.count, (idx + 1) / s.count])

  const labelFreq = new Map()
  for (const r of s.rows) labelFreq.set(r.label, (labelFreq.get(r.label) || 0) + 1)
  const rowDispName = (r) =>
    (labelFreq.get(r.label) > 1 && r.group ? r.group + ' · ' : '') + r.label
  const qBlocks = getGroupBlocks(s.rows)
  const hasAnyGroup = qBlocks.some((b) => String(b.group || '').trim().length > 0)
  const rowTabs = hasAnyGroup
    ? qBlocks
        .map(
          (blk) =>
            '<div class="q-grp-cluster">' +
            '<span class="q-grp-lbl">' +
            esc(blk.group || '默认') +
            ':</span>' +
            blk.rows
              .map((r) => btn('qselrow:' + r.id, esc(r.label), r.id === curRow.id ? 'active' : ''))
              .join('') +
            '</div>',
        )
        .join('')
    : '<div class="q-grp-cluster">' +
      s.rows
        .map((r) => btn('qselrow:' + r.id, esc(r.label), r.id === curRow.id ? 'active' : ''))
        .join('') +
      '</div>'

  const bw = curRow.box.w
  const bh = curRow.box.h
  const activePalObj = COLOR_PALETTES[prefs.palette] || COLOR_PALETTES.okabe || Object.values(COLOR_PALETTES)[0]
  const laneColors = activePalObj.colors.map((c) => c[0]).filter((hex) => hex !== '#000000')
  const roiCfg = ensureRowRoiBoxes(curRow, s.count)
  const useRoi = roiCfg.mode && roiCfg.mode !== 'full'
  const lockSize = roiCfg.lockSize !== false
  const roiHFrac = Math.max(0.08, Math.min(0.95, Number(roiCfg.boxHFrac) || 0.28))
  const cr = Math.max(2.5, Math.min(5, Math.min(bw, bh) * 0.022))
  const roiSvg =
    '<svg class="quant-svg" viewBox="0 0 ' +
    bw +
    ' ' +
    bh +
    '"><image width="' +
    bw +
    '" height="' +
    bh +
    '" href="' +
    cache.get(curRow.id) +
    '"/>' +
    (quantHiLo && curRes?.hiLoUrl
      ? '<image width="' +
        bw +
        '" height="' +
        bh +
        '" href="' +
        curRes.hiLoUrl +
        '" style="image-rendering:pixelated;pointer-events:none"/>'
      : '') +
    bounds
      .map(([a, b], idx) => {
        const bx = useRoi ? roiCfg.boxes[idx] : { x1: a, x2: b, y1: 0, y2: 1 }
        const x1 = bx.x1 * bw
        const x2 = bx.x2 * bw
        const lw = Math.max(2, x2 - x1)
        const yTop = useRoi ? bx.y1 * bh : 1
        const yBot = useRoi ? bx.y2 * bh : Math.max(2, bh - 1)
        const boxHeight = Math.max(2, yBot - yTop)
        const col = laneColors[idx % laneColors.length] || '#2563eb'
        const isSkipped = !!roiCfg.skipLanes?.[idx]
        const maskSvg = useRoi && !isSkipped
          ? '<rect class="q-roi-mask-top" data-q-lane="' +
            idx +
            '" x="' +
            x1.toFixed(1) +
            '" y="0" width="' +
            lw.toFixed(1) +
            '" height="' +
            Math.max(0, yTop).toFixed(1) +
            '" fill="#0f172a" fill-opacity="0.24" pointer-events="none"/>' +
            '<rect class="q-roi-mask-bot" data-q-lane="' +
            idx +
            '" x="' +
            x1.toFixed(1) +
            '" y="' +
            yBot.toFixed(1) +
            '" width="' +
            lw.toFixed(1) +
            '" height="' +
            Math.max(0, bh - yBot).toFixed(1) +
            '" fill="#0f172a" fill-opacity="0.24" pointer-events="none"/>'
          : ''
        const handlesSvg = useRoi
          ? '<line class="q-roi-handle q-handle-n" data-q-lane="' + idx + '" data-q-handle="n" x1="' + x1.toFixed(1) + '" y1="' + yTop.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + yTop.toFixed(1) + '" stroke="transparent" stroke-width="9" vector-effect="non-scaling-stroke"/>' +
            '<line class="q-roi-handle q-handle-s" data-q-lane="' + idx + '" data-q-handle="s" x1="' + x1.toFixed(1) + '" y1="' + yBot.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + yBot.toFixed(1) + '" stroke="transparent" stroke-width="9" vector-effect="non-scaling-stroke"/>' +
            '<line class="q-roi-handle q-handle-w" data-q-lane="' + idx + '" data-q-handle="w" x1="' + x1.toFixed(1) + '" y1="' + yTop.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + yBot.toFixed(1) + '" stroke="transparent" stroke-width="9" vector-effect="non-scaling-stroke"/>' +
            '<line class="q-roi-handle q-handle-e" data-q-lane="' + idx + '" data-q-handle="e" x1="' + x2.toFixed(1) + '" y1="' + yTop.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + yBot.toFixed(1) + '" stroke="transparent" stroke-width="9" vector-effect="non-scaling-stroke"/>' +
            '<rect class="q-roi-handle q-handle-nw" data-q-lane="' + idx + '" data-q-handle="nw" x="' + (x1 - cr).toFixed(1) + '" y="' + (yTop - cr).toFixed(1) + '" width="' + (cr * 2).toFixed(1) + '" height="' + (cr * 2).toFixed(1) + '" fill="#fff" stroke="' + col + '" stroke-width="1.4" vector-effect="non-scaling-stroke"/>' +
            '<rect class="q-roi-handle q-handle-ne" data-q-lane="' + idx + '" data-q-handle="ne" x="' + (x2 - cr).toFixed(1) + '" y="' + (yTop - cr).toFixed(1) + '" width="' + (cr * 2).toFixed(1) + '" height="' + (cr * 2).toFixed(1) + '" fill="#fff" stroke="' + col + '" stroke-width="1.4" vector-effect="non-scaling-stroke"/>' +
            '<rect class="q-roi-handle q-handle-sw" data-q-lane="' + idx + '" data-q-handle="sw" x="' + (x1 - cr).toFixed(1) + '" y="' + (yBot - cr).toFixed(1) + '" width="' + (cr * 2).toFixed(1) + '" height="' + (cr * 2).toFixed(1) + '" fill="#fff" stroke="' + col + '" stroke-width="1.4" vector-effect="non-scaling-stroke"/>' +
            '<rect class="q-roi-handle q-handle-se" data-q-lane="' + idx + '" data-q-handle="se" x="' + (x2 - cr).toFixed(1) + '" y="' + (yBot - cr).toFixed(1) + '" width="' + (cr * 2).toFixed(1) + '" height="' + (cr * 2).toFixed(1) + '" fill="#fff" stroke="' + col + '" stroke-width="1.4" vector-effect="non-scaling-stroke"/>'
          : '<line class="quant-edge" data-q-lane="' +
            idx +
            '" data-q-side="x1" x1="' +
            x1.toFixed(1) +
            '" y1="0" x2="' +
            x1.toFixed(1) +
            '" y2="' +
            bh +
            '" stroke="transparent" stroke-width="10" vector-effect="non-scaling-stroke"/>' +
            '<line class="quant-edge" data-q-lane="' +
            idx +
            '" data-q-side="x2" x1="' +
            x2.toFixed(1) +
            '" y1="0" x2="' +
            x2.toFixed(1) +
            '" y2="' +
            bh +
            '" stroke="transparent" stroke-width="10" vector-effect="non-scaling-stroke"/>'
        return (
          maskSvg +
          '<rect class="quant-box' +
          (useRoi ? ' quant-roi-box' : '') +
          (isSkipped ? ' skipped' : '') +
          '" data-q-lane="' +
          idx +
          '" x="' +
          x1.toFixed(1) +
          '" y="' +
          yTop.toFixed(1) +
          '" width="' +
          lw.toFixed(1) +
          '" height="' +
          boxHeight.toFixed(1) +
          '" fill="' +
          col +
          '" fill-opacity="' +
          (isSkipped ? '0.04' : useRoi ? '0.12' : '0.08') +
          '" stroke="' +
          col +
          '" stroke-width="' +
          (useRoi ? '1.8' : '1.35') +
          '"' +
          (isSkipped ? ' stroke-dasharray="4 3"' : '') +
          ' vector-effect="non-scaling-stroke"/>' +
          handlesSvg +
          '<text class="quant-lbl clickable" data-act="qtoggleskip:' +
          idx +
          '" data-q-lane="' +
          idx +
          '" x="' +
          (((a + b) / 2) * bw).toFixed(1) +
          '" y="' +
          Math.max(10, Math.min(bh - 4, bh * 0.14)).toFixed(1) +
          '" text-anchor="middle" font-size="' +
          Math.max(9, Math.min(26, Math.round(bh * 0.12))) +
          '" font-weight="700" fill="' +
          (isSkipped ? '#94a3b8' : col) +
          '" stroke="#fff" stroke-width="2.2" paint-order="stroke"><title>点击切换忽略/恢复空白对照道 Lane ' +
          (idx + 1) +
          '</title>' +
          (isSkipped ? (idx + 1) + '×' : idx + 1) +
          '</text>'
        )
      })
      .join('') +
    '</svg>' +
    '<div id="q-roi-hud" class="q-roi-hud" hidden></div>'

  // Pick X-axis labels from the last non-empty condition row (fallback L1..LN)
  const lastCondRow = [...(s.conditions || [])]
    .reverse()
    .find((c) => Array.isArray(c?.values || c?.cells) && (c.values || c.cells).some((v) => String(v || '').trim()))
  const xLabels = Array.from({ length: s.count }, (_, idx) => {
    const raw = lastCondRow ? String((lastCondRow.values || lastCondRow.cells)[idx] || '').trim() : ''
    return raw ? richTextPlain(raw).slice(0, 12) : 'L' + (idx + 1)
  })

  let tableAndChartHtml = '<p class="muted">正在从原始未调灰度像素计算条带净灰度…</p>'
  if (curRes) {
    const ratios = curRes.lanes.map((ln, idx) => {
      if (ln.skipped) return null
      return refRes && refRes.lanes[idx] && !refRes.lanes[idx].skipped && refRes.lanes[idx].intDen > 1e-6
        ? ln.intDen / refRes.lanes[idx].intDen
        : ln.intDen
    })
    const activeRatios = ratios.filter((v) => v !== null && v > 1e-6)
    let effFoldIdx = foldIdx
    if (ratios[effFoldIdx] === null || !(ratios[effFoldIdx] > 1e-6)) {
      const firstValid = ratios.findIndex((v) => v !== null && v > 1e-6)
      if (firstValid >= 0) effFoldIdx = firstValid
    }
    const base = ratios[effFoldIdx] > 1e-6 ? ratios[effFoldIdx] : Math.max(...activeRatios, 1)
    const folds = ratios.map((v) => (v === null ? null : base > 1e-6 ? v / base : 0))
    const activeFolds = folds.map((fv, idx) => ({ fv, idx })).filter((x) => x.fv !== null)
    const rawMax = Math.max(...activeFolds.map((x) => x.fv), 1.0)
    const yStep = rawMax <= 1.5 ? 0.5 : rawMax <= 3 ? 1 : rawMax <= 6 ? 2 : Math.ceil(rawMax / 4)
    const yMax = Math.max(yStep * 2, Math.ceil((rawMax * 1.15) / yStep) * yStep)
    const yTicks = []
    for (let t = 0; t <= yMax + 1e-6; t += yStep) yTicks.push(Math.round(t * 100) / 100)

    const padL = 56
    const padR = 20
    const padT = 18
    const padB = 34
    const barCount = Math.max(1, activeFolds.length)
    const plotW = Math.max(260, barCount * 52)
    const plotH = 148
    const chartW = padL + plotW + padR
    const chartH = padT + plotH + padB
    const barW = Math.min(26, Math.max(12, (plotW / barCount) * 0.52))
    const pal = (COLOR_PALETTES[prefs.palette] || COLOR_PALETTES.okabe || Object.values(COLOR_PALETTES)[0]).colors

    const yAxisSvg = yTicks
      .map((tv) => {
        const py = padT + plotH - (tv / yMax) * plotH
        return (
          '<line x1="' +
          (padL - 4) +
          '" y1="' +
          py.toFixed(1) +
          '" x2="' +
          padL +
          '" y2="' +
          py.toFixed(1) +
          '" stroke="#000" stroke-width="1.1"/>' +
          '<text x="' +
          (padL - 8) +
          '" y="' +
          (py + 3.5).toFixed(1) +
          '" text-anchor="end" font-size="10" font-family="Arial, sans-serif" fill="#000">' +
          (Number.isInteger(tv) ? tv : tv.toFixed(1)) +
          '</text>'
        )
      })
      .join('')

    const barsSvg = activeFolds
      .map(({ fv, idx }, pos) => {
        const cx = padL + ((pos + 0.5) * plotW) / barCount
        const hBar = Math.max(1, (fv / yMax) * plotH)
        const yBar = padT + plotH - hBar
        const fill = idx === effFoldIdx ? '#d1d5db' : pal[(idx % Math.max(1, pal.length - 1)) + 1]?.[0] || '#334155'
        return (
          '<rect x="' +
          (cx - barW / 2).toFixed(1) +
          '" y="' +
          yBar.toFixed(1) +
          '" width="' +
          barW.toFixed(1) +
          '" height="' +
          hBar.toFixed(1) +
          '" rx="0" fill="' +
          fill +
          '" stroke="#000" stroke-width="1"/>' +
          '<line x1="' +
          cx.toFixed(1) +
          '" y1="' +
          (padT + plotH) +
          '" x2="' +
          cx.toFixed(1) +
          '" y2="' +
          (padT + plotH + 4) +
          '" stroke="#000" stroke-width="1.1"/>' +
          '<text x="' +
          cx.toFixed(1) +
          '" y="' +
          (yBar - 5).toFixed(1) +
          '" text-anchor="middle" font-size="9.5" font-family="Arial, sans-serif" fill="#111827">' +
          fv.toFixed(2) +
          '</text>' +
          '<text x="' +
          cx.toFixed(1) +
          '" y="' +
          (padT + plotH + 17) +
          '" text-anchor="middle" font-size="10" font-family="Arial, sans-serif" fill="#000">' +
          esc(xLabels[idx]) +
          '</text>'
        )
      })
      .join('')

    const yTitle = refRes
      ? richTextPlain(curRow.label) + ' / ' + richTextPlain(s.rows.find((x) => x.id === s.quantRefRowId)?.label || 'Ref')
      : 'Relative intensity'

    const chartSvg =
      '<svg id="quant-pub-chart" class="quant-chart" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      chartW +
      ' ' +
      chartH +
      '" style="background:#fff;border-radius:6px"><rect width="100%" height="100%" fill="#ffffff"/>' +
      '<line x1="' +
      padL +
      '" y1="' +
      (padT + plotH) +
      '" x2="' +
      (padL + plotW) +
      '" y2="' +
      (padT + plotH) +
      '" stroke="#000" stroke-width="1.2"/>' +
      '<line x1="' +
      padL +
      '" y1="' +
      padT +
      '" x2="' +
      padL +
      '" y2="' +
      (padT + plotH) +
      '" stroke="#000" stroke-width="1.2"/>' +
      '<text x="16" y="' +
      (padT + plotH / 2).toFixed(1) +
      '" text-anchor="middle" font-size="10.5" font-weight="600" font-family="Arial, sans-serif" fill="#000" transform="rotate(-90 16 ' +
      (padT + plotH / 2).toFixed(1) +
      ')">' +
      esc(yTitle) +
      '</text>' +
      yAxisSvg +
      barsSvg +
      '</svg>'

    const satLanes = curRes.lanes.filter((ln) => !ln.skipped && ln.saturated)
    const curFile = get(curRow.raw)
    const shorterSib = curFile
      ? getSiblingExposures(curFile).find(
          (g) =>
            g.id !== curFile.id &&
            Number.isFinite(g.exposureSec) &&
            Number.isFinite(curFile.exposureSec) &&
            g.exposureSec < curFile.exposureSec,
        )
      : null
    const satBannerHtml = satLanes.length
      ? '<div class="q-sat-banner"><span>⚠ 检测到明显过曝泳道（' +
        satLanes.map((ln) => 'Lane ' + ln.lane).join('、') +
        '，条带核心 ≥15% 像素灰度=0 触底），定量可能偏低；可开启上方「红标过曝」查看触底区域' +
        (shorterSib ? '；原图库有更短曝光（' + esc(shorterSib.exposure) + '）' : '') +
        '</span>' +
        (shorterSib
          ? btn('qswitchexp:' + shorterSib.id, '换用 ' + esc(shorterSib.exposure) + ' 重裁', 'outline')
          : '') +
        '</div>'
      : ''

    tableAndChartHtml =
      satBannerHtml +
      '<div class="gf-sheet-card" style="margin-top:10px"><div class="gf-sheet-head"><h3>灰度定量结果表</h3><div class="row" style="gap:6px">' +
      btn('copyquanttable', '复制表格', 'outline', '复制完整灰度定量表（TSV），可直接粘贴到 Excel / Prism') +
      '</div></div>' +
      '<div class="quant-table-wrap" style="margin-top:0;border:none;border-radius:0"><table class="quant-tbl" data-col-tbl="quant-main" data-excel-grid="1"><thead><tr><th>指标<span class="col-resizer"></span></th>' +
      curRes.lanes
        .map(
          (ln, idx) =>
            '<th class="q-skip-th' +
            (ln.skipped ? ' is-skipped' : '') +
            '" data-act="qtoggleskip:' +
            idx +
            '" title="点击忽略/恢复该泳道（用于排除空白对照道）">Lane ' +
            (idx + 1) +
            (!ln.skipped && ln.saturated
              ? '<span class="q-sat-tag" title="该泳道条带核心约 ' +
                ((ln.satBandRatio || 0) * 100).toFixed(1) +
                '% 像素已触底（灰度=0，共 ' +
                (ln.satCount || 0) +
                ' px），建议换更短曝光时间定量">⚠饱和</span>'
              : '') +
            (xLabels[idx] && xLabels[idx] !== 'L' + (idx + 1)
              ? '<span class="q-th-sub" title="' + esc(xLabels[idx]) + '">' + esc(xLabels[idx]) + '</span>'
              : '') +
            '<span class="col-resizer"></span></th>',
        )
        .join('') +
      '</tr></thead><tbody><tr><td class="gf-ro">净灰度值 (扣背景)</td>' +
      curRes.lanes
        .map((ln) =>
          ln.skipped
            ? '<td class="q-skip-td gf-ro">已忽略</td>'
            : '<td class="gf-ro">' + Math.round(ln.intDen).toLocaleString() + '</td>',
        )
        .join('') +
      '</tr><tr><td class="gf-ro">局部背景中位值</td>' +
      curRes.lanes
        .map((ln) => (ln.skipped ? '<td class="q-skip-td gf-ro">—</td>' : '<td class="gf-ro">' + ln.bg.toFixed(1) + '</td>'))
        .join('') +
      '</tr>' +
      (refRes
        ? '<tr><td class="gf-ro">目标 / 内参比值</td>' +
          ratios
            .map((v) => (v === null ? '<td class="q-skip-td gf-ro">—</td>' : '<td class="gf-ro">' + v.toFixed(3) + '</td>'))
            .join('') +
          '</tr>'
        : '') +
      '<tr class="q-em"><td class="gf-ro">相对倍数 (L' +
      (effFoldIdx + 1) +
      '=1.00)</td>' +
      folds
        .map((v) => (v === null ? '<td class="q-skip-td gf-ro">—</td>' : '<td class="gf-ro"><b>' + v.toFixed(2) + '</b></td>'))
        .join('') +
      '</tr></tbody></table></div></div>'
    var chartCardHtml =
      '<div class="card" style="margin-top:12px"><div class="lineup" style="margin-bottom:' +
      (quantChartOpen ? '8px' : '0') +
      ';flex-wrap:wrap;gap:6px"><b>相对表达柱状图（' +
      esc(rowDispName(curRow)) +
      (refRes ? ' / ' + esc(rowDispName(s.rows.find((x) => x.id === s.quantRefRowId) || { label: '内参' })) : '') +
      '）</b>' +
      row(
        btn('swapquantorder', '↕ 换位', 'outline', '与「上样量调齐计算器」互换上下顺序') +
          btn('togglequantchart', quantChartOpen ? '收起' : '展开', 'outline') +
          btn('copyprism', '复制至 Prism', 'outline') +
          btn('exportquantchart', '导出 SVG', 'outline'),
      ) +
      '</div>' +
      (quantChartOpen ? chartSvg : '') +
      '</div>'
  } else {
    var chartCardHtml = ''
  }

  // Loading volume adjustment calculator in <main> below table (horizontal full-width layout)
  const loadSrcRes = refRes || curRes
  if (!Array.isArray(s.quantStartVols) || s.quantStartVols.length !== s.count) {
    s.quantStartVols = Array.from({ length: s.count }, (_, idx) =>
      Number.isFinite(Number(s.quantStartVols?.[idx])) && Number(s.quantStartVols[idx]) > 0
        ? Number(s.quantStartVols[idx])
        : quantLoadVol,
    )
  }
  let loadCardHtml = ''
  if (loadSrcRes) {
    const exclSet = new Set(Array.isArray(s.quantExcludedLanes) ? s.quantExcludedLanes : [])
    const intDens = loadSrcRes.lanes.map((l) => l.intDen)
    const activeDens = intDens.map((v, idx) => (exclSet.has(idx) ? 0 : v))
    const pos = activeDens.filter((v) => v > 0).sort((a, b) => a - b)
    const med = pos.length ? pos[Math.floor(pos.length / 2)] : 0
    const startVols = s.quantStartVols.map((v) => (Number.isFinite(v) && v > 0 ? v : quantLoadVol))
    const vols = computeLoadingAdjust(activeDens, startVols, quantLoadVol)
    loadCardHtml =
      '<div class="card" style="margin-top:12px"><div class="lineup" style="margin-bottom:' +
      (quantLoadOpen ? '8px' : '0') +
      ';flex-wrap:wrap;gap:6px">' +
      row(
        '<b>上样量调齐计算器</b>' +
          tag('基于' + (refRes ? '所选内参行' : '当前条带') + '中位强度 · 点击泳道名可排除空白道', 'blue'),
      ) +
      row(
        btn('swapquantorder', '↕ 换位', 'outline', '与「相对表达柱状图」互换上下顺序') +
          btn('togglequantload', quantLoadOpen ? '收起' : '展开', 'outline') +
          (quantLoadOpen
            ? '<span class="muted" style="font-size:12px">基准</span>' +
              '<span class="num"><input data-key="qloadvol" aria-label="目标基准量" type="number" value="' +
              quantLoadVol +
              '" min="1" max="100" step="0.5" style="width:50px">μL</span>' +
              btn('qresetvols', '全设为基准', 'outline') +
              btn('qapplyrecvols', '套用建议量', 'outline') +
              btn('copyloadtable', '复制调齐表', 'outline')
            : ''),
      ) +
      '</div>' +
      (quantLoadOpen
        ? '<div class="quant-table-wrap"><table class="quant-tbl" data-col-tbl="quant-load" data-excel-grid="1"><thead><tr><th>泳道<span class="col-resizer"></span></th>' +
          intDens
            .map((_, idx) => {
              const ex = exclSet.has(idx)
              const sub = xLabels[idx] && xLabels[idx] !== 'L' + (idx + 1) ? xLabels[idx] : ''
              return (
                '<th><button type="button" class="q-lane-btn' +
                (ex ? ' q-lane-excl' : '') +
                '" data-act="qtoggleexcl:' +
                idx +
                '" title="点击' +
                (ex ? '恢复参与' : '排除（如空白/IgG 道）') +
                '中位数计算">Lane ' +
                (idx + 1) +
                (sub ? '<small>' + esc(sub) + '</small>' : '') +
                '</button><span class="col-resizer"></span></th>'
              )
            })
            .join('') +
          '</tr></thead><tbody>' +
          '<tr><td class="gf-ro">本次上样 (μL)</td>' +
          intDens
            .map((_, idx) =>
              exclSet.has(idx)
                ? '<td class="muted gf-ro" style="font-size:11px">已排除</td>'
                : '<td class="gf-edit-td"><input type="number" class="q-vol-inp" data-q-startvol="' +
                  idx +
                  '" step="0.5" min="0.5" max="200" value="' +
                  startVols[idx] +
                  '"></td>',
            )
            .join('') +
          '</tr>' +
          '<tr><td class="gf-ro">相对中位强度</td>' +
          intDens
            .map((val, idx) =>
              exclSet.has(idx)
                ? '<td class="muted gf-ro">—</td>'
                : '<td class="gf-ro">' + (med > 0 ? (val / med).toFixed(2) + '×' : '—') + '</td>',
            )
            .join('') +
          '</tr>' +
          '<tr class="q-em"><td class="gf-ro">建议上样 (μL)</td>' +
          intDens
            .map((_, idx) =>
              exclSet.has(idx)
                ? '<td class="muted gf-ro">—</td>'
                : '<td class="gf-ro"><b>' + (vols[idx] != null ? vols[idx].toFixed(1) + ' μL' : '—') + '</b></td>',
            )
            .join('') +
          '</tr></tbody></table></div>'
        : '') +
      '</div>'
  }

  const refOpts = [
    ['', '不使用内参（直接相对定量）'],
    ...s.rows.map((r) => [r.id, (r.group ? r.group + ' · ' : '') + r.label]),
  ]
  const laneOpts = Array.from({ length: s.count }, (_, idx) => [idx, 'Lane ' + (idx + 1)])

  return (
    '<main><div class="toolbar">' +
    row(
      '<strong>条带灰度定量</strong>' +
        tag('基于原图未调像素 · 自动扣背景', 'green'),
    ) +
    row(
      btn('qresetbounds', '恢复泳道等分', 'outline') +
        btn('exportquantcsv', ic('export', 14) + '导出定量 CSV', 'primary'),
    ) +
    '</div><div class="gallery">' +
    '<div class="card"><div class="q-grp-bar" style="margin-bottom:8px">' +
    rowTabs +
    '</div>' +
    '<div class="quant-roi-bar"><div class="quant-roi-ctrl"><span>定量框：</span><div class="tool-seg">' +
    btn('qroimode:full', '整条', !useRoi ? 'active' : '', '对裁剪框全高度积分') +
    btn('qroimode:sync', '同步框', roiCfg.mode === 'sync' ? 'active' : '', '全泳道同步上下移动') +
    btn('qroimode:per-lane', '逐道框 (截断体)', roiCfg.mode === 'per-lane' ? 'active' : '', '每条泳道可独立拖放与微调，适合 293T 截断体/多分子量条带') +
    '</div>' +
    btn(
      'qtogglehilo',
      quantHiLo ? '🔴 红标过曝：开' : '红标过曝',
      quantHiLo ? 'danger-btn' : 'outline',
      '高亮显示原始灰度=0（真正触底截断）的像素，类似 ImageJ HiLo / Image Lab 过曝预览',
    ) +
    '</div>' +
    (useRoi
      ? '<div class="quant-roi-ctrl">' +
        btn(
          'qroilocksize',
          lockSize ? '🔒 统一大小' : '🔓 自由大小',
          lockSize ? 'blue' : 'outline',
          '开启后拖动任一框的四边/四角会同步所有泳道框尺寸（推荐规范）；关闭后每道独立缩放',
        ) +
        btn('qroiautopeak', '自动对准主带', 'outline', '自动识别各泳道最强主带位置并吸附定量框') +
        '<span>框高</span><input type="range" id="q-roi-h" min="8" max="85" step="1" value="' +
        Math.round(roiHFrac * 100) +
        '"><b id="q-roi-h-val">' +
        Math.round(roiHFrac * 100) +
        '%</b>' +
        btn('qroireset', '复位', 'outline', '将全部泳道框恢复为等宽居中并清除忽略标记') +
        '</div>'
      : '<small class="muted">多杂带或截断体可切换「逐道框」，自由拖边/拖角并自动对准主带</small>') +
    '</div><div class="quant-roi-wrap">' +
    roiSvg +
    '</div>' +
    '<small class="quant-strip-hint">' +
    (useRoi
      ? '提示：拖四边/四角调框大小，拖框内移动位置；点击泳道序号可忽略空白道'
      : '提示：拖动相邻泳道共享边界线可微调积分范围；点击泳道序号可忽略空白道') +
    '</small>' +
    tableAndChartHtml +
    '</div>' +
    (quantCardsOrder === 'load-first' ? loadCardHtml + chartCardHtml : chartCardHtml + loadCardHtml) +
    '</div></main><aside><div class="bar">' +
    row(ic('chart') + '<strong>归一化与联动</strong>') +
    '</div>' +
    sec(
      '归一化与成图联动',
      field('内参行 (Ref)', pick('quantRefRowId', '选择内参行', refOpts, s.quantRefRowId || '')) +
        field('基准泳道 (1.00)', pick('quantFoldLane', '基准泳道', laneOpts, foldIdx)) +
        field(
          '在组图下方显示数值',
          btn('switch:showQuant', '', 'switch ' + (s.showQuant ? 'on' : ''), '在组图、SVG、PDF、PPTX 下方显示相对定量数值'),
        ) +
        (s.showQuant
          ? '<div class="q-show-hdr"><small class="muted">按组图顺序选择显示条带：</small>' +
            row(btn('qshowall', '全选', 'link') + btn('qshownone', '全不选', 'link')) +
            '</div><div class="q-show-list">' +
            getGroupBlocks(s.rows)
              .map(
                (blk) =>
                  '<div class="q-show-grp"><div class="q-show-grp-title">' +
                  esc(blk.group || '默认分组') +
                  '</div>' +
                  blk.rows
                    .map((r) => {
                      const on = r.showQuant !== false
                      const mw = formatTargetKDaList(r)
                      return btn(
                        'togglerowquant:' + r.id,
                        '<span>' + (on ? '✓ ' : '○ ') + esc(r.label) + '</span>' + (mw ? '<small>' + esc(mw) + ' kDa</small>' : ''),
                        'q-show-item' + (on ? ' opt-on' : ''),
                        '点击切换是否在组图下方显示 ' + (r.group ? r.group + ' · ' : '') + r.label + ' 的定量值',
                      )
                    })
                    .join('') +
                  '</div>',
              )
              .join('') +
            '</div>'
          : ''),
    ) +
    '</aside>'
  )
}

function closeCtxMenu() {
  const m = $('.ctx-menu')
  if (m) m.remove()
}

function showLayerCtxMenu(e, rowId) {
  closeCtxMenu()
  const idx = s.rows.findIndex((r) => r.id === rowId)
  if (idx < 0) return
  const menu = document.createElement('div')
  menu.className = 'ctx-menu'
  menu.innerHTML =
    btn('edit:' + rowId, '重裁 / 标定') +
    btn('uprow:' + rowId, '上移图层', '', '', idx <= 0) +
    btn('downrow:' + rowId, '下移图层', '', '', idx >= s.rows.length - 1) +
    '<div class="ctx-sep"></div>' +
    btn('delrow:' + rowId, '删除图层', 'danger')
  document.body.appendChild(menu)
  const w = menu.offsetWidth || 136
  const h = menu.offsetHeight || 132
  const x = Math.min(e.clientX, window.innerWidth - w - 8)
  const y = Math.min(e.clientY, window.innerHeight - h - 8)
  menu.style.left = Math.max(8, x) + 'px'
  menu.style.top = Math.max(8, y) + 'px'
}

function bindLayerDragEvents() {
  const listEl = $('#layer-list')
  if (!listEl) return
  const aside = $('aside:first-child')

  listEl.oncontextmenu = (e) => {
    const item = e.target.closest('.layer[data-row-id]')
    if (!item) return
    e.preventDefault()
    showLayerCtxMenu(e, item.dataset.rowId)
  }

  listEl.ondragstart = (e) => {
    const grpHdr = e.target.closest('.group-hdr[data-group-block]')
    if (grpHdr) {
      groupDragBlock = Number(grpHdr.dataset.groupBlock)
      grpHdr.classList.add('dragging')
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', 'grp:' + groupDragBlock)
      return
    }
    const item = e.target.closest('.layer[data-row-id]')
    if (!item) return
    layerDragId = item.dataset.rowId
    item.classList.add('dragging')
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', layerDragId)
  }

  listEl.ondragover = (e) => {
    if (!layerDragId && groupDragBlock === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (aside) {
      const rect = aside.getBoundingClientRect()
      if (e.clientY - rect.top < 42) aside.scrollTop -= 12
      else if (rect.bottom - e.clientY < 42) aside.scrollTop += 12
    }
    for (const el of $$('.drop-before, .drop-after, .drop-into')) {
      el.classList.remove('drop-before', 'drop-after', 'drop-into')
    }
    if (groupDragBlock !== null) {
      const targetBlk = e.target.closest('[data-group-block]')
      if (targetBlk && Number(targetBlk.dataset.groupBlock) !== groupDragBlock) {
        const r = targetBlk.getBoundingClientRect()
        targetBlk.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after')
      }
      return
    }
    const targetGrp = e.target.closest('.group-hdr[data-group-block]')
    if (targetGrp) {
      targetGrp.classList.add('drop-into')
      return
    }
    const target = e.target.closest('.layer[data-row-id]')
    if (!target || target.dataset.rowId === layerDragId) return
    const r = target.getBoundingClientRect()
    target.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after')
  }

  listEl.ondragleave = (e) => {
    const target = e.target.closest('.layer, .group-hdr')
    if (target) target.classList.remove('drop-before', 'drop-after', 'drop-into')
  }

  listEl.ondrop = (e) => {
    if (!layerDragId && groupDragBlock === null) return
    e.preventDefault()
    for (const el of $$('.drop-before, .drop-after, .drop-into, .dragging')) {
      el.classList.remove('drop-before', 'drop-after', 'drop-into', 'dragging')
    }

    if (groupDragBlock !== null) {
      const fromBlk = groupDragBlock
      groupDragBlock = null
      const targetBlk = e.target.closest('[data-group-block]')
      if (!targetBlk) return
      const toBlk = Number(targetBlk.dataset.groupBlock)
      if (fromBlk === toBlk) return
      saveState()
      s.rows = moveGroupBlock(s.rows, fromBlk, toBlk)
      s.sortMode = 'manual'
      saveAutosave()
      render()
      toast('已整组移动实验分组顺序')
      return
    }

    const fromId = layerDragId
    layerDragId = null
    const fromIdx = s.rows.findIndex((r) => r.id === fromId)
    if (fromIdx < 0) return

    const targetGrp = e.target.closest('.group-hdr[data-group-block]')
    if (targetGrp) {
      const blkIdx = Number(targetGrp.dataset.groupBlock)
      const blocks = getGroupBlocks(s.rows)
      const blk = blocks[blkIdx]
      if (!blk) return
      saveState()
      const [moved] = s.rows.splice(fromIdx, 1)
      moved.group = blk.group || ''
      const newBlocks = getGroupBlocks(s.rows)
      const matchBlk = newBlocks.find((b) => (b.group || '') === (moved.group || ''))
      const insertAt = matchBlk ? matchBlk.start + matchBlk.rows.length : s.rows.length
      s.rows.splice(insertAt, 0, moved)
      s.sortMode = 'manual'
      selId = moved.id
      toast('已将「' + (moved.label || '未命名') + '」归入分组「' + (moved.group || '默认分组') + '」')
      saveAutosave()
      render()
      return
    }

    const target = e.target.closest('.layer[data-row-id]')
    if (!target || target.dataset.rowId === fromId) return
    const toIdx = s.rows.findIndex((r) => r.id === target.dataset.rowId)
    if (toIdx < 0) return
    const targetGroup = s.rows[toIdx].group || ''
    const r = target.getBoundingClientRect()
    const before = e.clientY < r.top + r.height / 2

    saveState()
    const [moved] = s.rows.splice(fromIdx, 1)
    const prevGroup = moved.group || ''
    const groupChanged = prevGroup !== targetGroup
    if (groupChanged) moved.group = targetGroup
    let insertAt = s.rows.findIndex((row) => row.id === target.dataset.rowId)
    if (!before) insertAt++
    s.rows.splice(insertAt, 0, moved)
    s.sortMode = 'manual'
    selId = moved.id
    toast(
      groupChanged
        ? '已移入分组「' + (targetGroup || '默认分组') + '」'
        : '已调整图层顺序（分组「' + (moved.group || '默认分组') + '」）',
    )
    saveAutosave()
    render()
  }

  listEl.ondragend = () => {
    layerDragId = null
    groupDragBlock = null
    for (const el of $$('.drop-before, .drop-after, .drop-into, .dragging')) {
      el.classList.remove('drop-before', 'drop-after', 'drop-into', 'dragging')
    }
  }

  listEl.ondblclick = (e) => {
    const grpHdr = e.target.closest('.group-hdr[data-group-block]')
    if (grpHdr) {
      e.preventDefault()
      e.stopPropagation()
      const blkIdx = Number(grpHdr.dataset.groupBlock)
      const blocks = getGroupBlocks(s.rows)
      const blk = blocks[blkIdx]
      const nameEl = grpHdr.querySelector('.grp-name')
      if (!blk || !nameEl) return
      const orig = blk.group || ''
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.className = 'layer-inline-inp'
      inp.value = orig
      inp.placeholder = '输入分组名（留空为默认分组）'
      nameEl.replaceWith(inp)
      inp.focus()
      inp.select()
      let done = false
      const commit = (ok) => {
        if (done) return
        done = true
        if (ok) {
          const nv = inp.value.trim()
          if (nv !== orig) {
            saveState()
            for (const rowItem of blk.rows) rowItem.group = nv
            saveAutosave()
            toast('已重命名分组为「' + (nv || '默认分组') + '」')
          }
        }
        render()
      }
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(true) }
        else if (ev.key === 'Escape') { ev.preventDefault(); commit(false) }
      }
      inp.onblur = () => commit(true)
      return
    }
    const thumbEl = e.target.closest('.layer[data-row-id] .thumb')
    if (thumbEl) {
      e.preventDefault()
      e.stopPropagation()
      const layerEl = thumbEl.closest('.layer[data-row-id]')
      const rowId = layerEl?.dataset?.rowId
      if (rowId) run('edit:' + rowId)
      return
    }
    const lnEl = e.target.closest('.layer[data-row-id] .ln')
    if (lnEl) {
      e.preventDefault()
      e.stopPropagation()
      const layerEl = lnEl.closest('.layer[data-row-id]')
      const rowItem = s.rows.find((r) => r.id === layerEl?.dataset?.rowId)
      if (!rowItem) return
      const orig = rowItem.label || ''
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.className = 'layer-inline-inp'
      inp.value = orig
      inp.placeholder = '蛋白名称'
      lnEl.replaceWith(inp)
      inp.focus()
      inp.select()
      let done = false
      const commit = (ok) => {
        if (done) return
        done = true
        if (ok) {
          const nv = inp.value.trim()
          if (nv && nv !== orig) {
            saveState()
            rowItem.label = nv
            saveAutosave()
            toast('已重命名为「' + nv + '」')
          }
        }
        render()
      }
      inp.onclick = (ev) => ev.stopPropagation()
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(true) }
        else if (ev.key === 'Escape') { ev.preventDefault(); commit(false) }
      }
      inp.onblur = () => commit(true)
    }
  }
}

const COMPOSE_SHEET_H_KEY = 'gelfig_compose_sheet_h_v1'
function bindComposeSplitter() {
  const sp = $('#compose-splitter')
  const condEl = $('main .cond')
  const mainEl = $('main')
  if (!sp || !condEl || !mainEl) return
  const applyH = (px) => {
    if (px && Number.isFinite(px)) {
      condEl.style.maxHeight = 'none'
      condEl.style.height = Math.round(px) + 'px'
      condEl.style.overflowY = 'auto'
      condEl.style.flexShrink = '0'
    } else {
      condEl.style.maxHeight = ''
      condEl.style.height = ''
      condEl.style.overflowY = ''
      condEl.style.flexShrink = ''
    }
  }
  try {
    const saved = Number(localStorage.getItem(COMPOSE_SHEET_H_KEY))
    if (saved >= 96 && saved <= 900) applyH(saved)
  } catch {}
  sp.ondblclick = () => {
    try { localStorage.removeItem(COMPOSE_SHEET_H_KEY) } catch {}
    applyH(null)
    fit()
  }
  sp.onpointerdown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    sp.classList.add('is-dragging')
    sp.setPointerCapture(e.pointerId)
    const startY = e.clientY
    const startH = condEl.getBoundingClientRect().height
    const mainH = mainEl.getBoundingClientRect().height
    const maxH = Math.max(260, Math.round(mainH * 0.78))
    const onMove = (ev) => {
      const nh = Math.max(96, Math.min(maxH, startH + (startY - ev.clientY)))
      applyH(nh)
      fit()
    }
    const onUp = () => {
      sp.classList.remove('is-dragging')
      sp.removeEventListener('pointermove', onMove)
      sp.removeEventListener('pointerup', onUp)
      sp.removeEventListener('pointercancel', onUp)
      const finalH = Math.round(condEl.getBoundingClientRect().height)
      try { localStorage.setItem(COMPOSE_SHEET_H_KEY, String(finalH)) } catch {}
    }
    sp.addEventListener('pointermove', onMove)
    sp.addEventListener('pointerup', onUp)
    sp.addEventListener('pointercancel', onUp)
  }
}

function render() {
  closeSyntaxPopover()
  const prevRightScroll = $('aside:last-child')?.scrollTop || 0
  const prevLeftScroll = $('aside:first-child')?.scrollTop || 0
  const prevGalleryScroll = $('main .gallery')?.scrollTop || 0
  const prevMainScroll = $('main')?.scrollTop || 0
  const prevStageScrollTop = $('main .stage')?.scrollTop || 0
  const prevStageScrollLeft = $('main .stage')?.scrollLeft || 0
  const prevCondScrollTop = $('main .cond')?.scrollTop || 0
  const prevGridScrollTop = $('main .gridwrap')?.scrollTop || 0
  const prevGridScrollLeft = $('main .gridwrap')?.scrollLeft || 0
  const prevMode = render._lastMode
  render._lastMode = mode
  observer?.disconnect()
  syncActivePanel()
  if (!s.rows.length && mode > 1 && mode !== 5) mode = 0
  selectedIndex()
  header()
  $('#shell').innerHTML = (mode === 5 ? bcaSidebar() : sidebar()) + [library, crop, compose, review, quantView, bcaView][mode]()
  bindLayerDragEvents()
  // dcount stays editable so users can adjust panel lane count at any time
  if (mode === 2) {
    bindComposeSplitter()
    redraw()
    bindMatrixEvents()
    bindAnnotationInspectorEvents()
    observer = new ResizeObserver(fit)
    observer.observe($('.stage'))
    if (symbolPopoverOpen) positionSymbolPopover()
  }
  if (mode === 5) {
    bindBcaEvents()
  }
  applySavedColWidths(document)
  initUniversalExcelGrid()
  if (prevMode === mode) {
    if (prevRightScroll > 0) {
      const nextRight = $('aside:last-child')
      if (nextRight) nextRight.scrollTop = prevRightScroll
    }
    if (prevLeftScroll > 0) {
      const nextLeft = $('aside:first-child')
      if (nextLeft) nextLeft.scrollTop = prevLeftScroll
    }
    if (prevGalleryScroll > 0) {
      const nextGal = $('main .gallery')
      if (nextGal) nextGal.scrollTop = prevGalleryScroll
    }
    if (prevMainScroll > 0) {
      const nextMain = $('main')
      if (nextMain) nextMain.scrollTop = prevMainScroll
    }
    if (prevStageScrollTop > 0 || prevStageScrollLeft > 0) {
      const nextStage = $('main .stage')
      if (nextStage) {
        nextStage.scrollTop = prevStageScrollTop
        nextStage.scrollLeft = prevStageScrollLeft
      }
    }
    if (prevCondScrollTop > 0) {
      const nextCond = $('main .cond')
      if (nextCond) nextCond.scrollTop = prevCondScrollTop
    }
    if (prevGridScrollTop > 0 || prevGridScrollLeft > 0) {
      const nextGrid = $('main .gridwrap')
      if (nextGrid) {
        nextGrid.scrollTop = prevGridScrollTop
        nextGrid.scrollLeft = prevGridScrollLeft
      }
    }
  }
  if (mode === 3)
    runBg(async (stale) => {
      for (const el of $$('.source')) {
        if (stale() || mode !== 3) return
        const f = files[+el.dataset.file]
        const r = s.rows[+el.dataset.rowIdx]
        if (!f) continue
        const lev = !reviewFullFrame && r && isLeveled(r.leveling) ? r.leveling : null
        const url = raster(await load(f), null, 1000, lev, f.merge ? 28 : 255)
        if (stale() || mode !== 3) return
        el.setAttribute('href', url)
      }
    })
  if (mode === 4 && s.rows.length && !s.rows.every((r) => quantResults.has(r.id))) {
    runBg(() => recomputePanelQuant())
  }
}

function project(scope = 'all') {
  const onlyCurrent = scope === 'current'
  return JSON.stringify(
    {
      format: 'GelFig/4',
      activePanelId: onlyCurrent ? s.id : activePanelId,
      panels: onlyCurrent ? [s] : panels,
      antibodies,
      coordinates:
        'Marker and ruler reference points use original TIFF pixels from top left. Crop boxes use leveled coordinates (identical to original at 0 deg). Original TIFFs are never modified. Densitometry uses raw unadjusted pixels.',
    },
    null,
    2,
  )
}

function setPanelLaneCount(newCount, silent = false) {
  const n = Math.max(1, Math.min(30, Math.round(Number(newCount) || s.count)))
  if (n === s.count && (!draft || draft.count === n)) return
  s.count = n
  s.conditions = (s.conditions || []).map((c) => normalizeAppCond(c, n))
  for (const r of s.rows) {
    r.quantBounds = null
    r.quantValues = null
  }
  quantResults.clear()
  if (draft) draft.count = n
  saveAutosave()
  if (!silent) toast('已将当前 Panel 泳道数更新为 ' + n + '（表头与定量列已同步）')
}

async function restore(data) {
  function check(ok) {
    if (!ok) throw Error('工程格式或参数有误，未恢复')
  }
  const fmt = data?.format
  check(fmt === 'GelFig/1' || fmt === 'GelFig/2' || fmt === 'GelFig/3' || fmt === 'GelFig/4')
  const rawPanels = fmt === 'GelFig/4' || fmt === 'GelFig/3' ? data.panels : [data.panel]
  check(Array.isArray(rawPanels) && rawPanels.length >= 1 && rawPanels.length <= 20)

  const txt = (v) => typeof v === 'string' && v.length <= 120
  const numOk = (n, min, max) => Number.isFinite(n) && n >= min && n <= max

  function findMatch(id, merge) {
    const [path, name, hash] = JSON.parse(id)
    const a = files.filter((f) => f.merge === merge && f.hash === hash && f.file.name === name)
    return { name, file: a.find((f) => f.path === path) || (a.length === 1 ? a[0] : null) }
  }

  // Pre-check missing TIFFs per-panel so a multi-panel .gel.json can still restore whichever Panel(s) match the imported folder
  const readyPanels = []
  const skippedPanels = []
  const missing = []
  for (const p of rawPanels) {
    const pMissing = []
    for (const r of p?.rows || []) {
      if (r.raw) {
        const m1 = findMatch(r.raw, false)
        if (!m1.file && !pMissing.includes(m1.name)) pMissing.push(m1.name)
      }
      if (r.merge) {
        const m2 = findMatch(r.merge, true)
        if (!m2.file && !pMissing.includes(m2.name)) pMissing.push(m2.name)
      }
    }
    if (pMissing.length === 0) {
      readyPanels.push(p)
    } else {
      skippedPanels.push(p)
      for (const nm of pMissing) {
        if (!missing.includes(nm)) missing.push(nm)
      }
    }
  }
  const hasReadyContent = readyPanels.some((p) => Array.isArray(p?.rows) && p.rows.length > 0)
  if (skippedPanels.length && !hasReadyContent) {
    pendingProjectData = data
    pendingProjectMissing = missing
    mode = 0
    draft = null
    render()
    return '已载入工程文件，请再导入对应的原始 TIFF 文件夹（尚缺 ' + missing.length + ' 张原图）'
  }
  pendingProjectData = null
  pendingProjectMissing = []
  const panelsToRestore = skippedPanels.length ? readyPanels : rawPanels

  function resolve(id, merge) {
    const { name, file } = findMatch(id, merge)
    if (!file) throw Error('请先导入匹配的原图，再打开工程：' + name)
    return file
  }

  const migratedPanels = []
  const restoredCache = []

  for (let pIdx = 0; pIdx < panelsToRestore.length; pIdx++) {
    const p = panelsToRestore[pIdx]
    check(p && Array.isArray(p.rows) && p.rows.length <= 30)
    check(Array.isArray(p.conditions) && p.conditions.length <= 12)
    check(
      Number.isInteger(p.count) &&
        numOk(p.count, 1, 30) &&
        fonts.includes(p.font) &&
        ['左侧', '右侧'].includes(p.side) &&
        txt(p.preset),
    )
    check(
      numOk(p.size, 5, 14) &&
        numOk(p.width, 20, 160) &&
        numOk(p.gap, 0, 10) &&
        numOk(p.groupgap, 0, 15) &&
        numOk(p.frame, 0.1, 2) &&
        typeof p.kda === 'boolean' &&
        typeof p.border === 'boolean',
    )

    const migratedRows = []
    const panelFileSet = new Set(Array.isArray(p.fileIds) ? p.fileIds : [])
    for (const r of p.rows) {
      const f = resolve(r.raw, false),
        m = r.merge ? resolve(r.merge, true) : null
      check(!m || (m.w === f.w && m.h === f.h))
      check(txt(r.label) && txt(r.group))
      panelFileSet.add(f.id)
      if (m) panelFileSet.add(m.id)

      let lev = identityLeveling(f.w, f.h)
      if (fmt !== 'GelFig/1' && r.leveling && (r.leveling.enabled || r.leveling.rot180)) {
        check(numOk(r.leveling.angleDeg ?? 0, -45, 45))
        lev = computeLeveling(f.w, f.h, r.leveling.p1, r.leveling.p2, r.leveling.angleDeg ?? 0, !!r.leveling.rot180)
      }

      const b = r.box
      const a = clip(b, lev.canvasW, lev.canvasH)
      check(Object.keys(a).every((k) => a[k] === b[k]) && a.w >= p.count)

      let markers = []
      if (fmt !== 'GelFig/1' && Array.isArray(r.markers)) {
        for (const mk of r.markers) {
          check(
            numOk(mk.x, 0, f.w) &&
              numOk(mk.y, 0, f.h) &&
              Number.isFinite(mk.kda) &&
              mk.kda >= 0 &&
              mk.kda <= 2000,
          )
          markers.push({
            id: typeof mk.id === 'string' ? mk.id : crypto.randomUUID(),
            x: mk.x,
            y: mk.y,
            kda: mk.kda,
            ladderSide: ['left', 'right', 'middle', 'other'].includes(mk.ladderSide)
              ? mk.ladderSide
              : 'other',
            ladderPreset: txt(mk.ladderPreset || '') ? mk.ladderPreset : '自定义',
            source: mk.source === 'auto_candidate' ? 'auto_candidate' : 'manual',
            confirmed: !!mk.confirmed,
          })
        }
      }

      let exclusions = []
      if (fmt !== 'GelFig/1' && Array.isArray(r.exclusions)) {
        for (const ex of r.exclusions) {
          check(numOk(ex.x1, 0, lev.canvasW) && numOk(ex.x2, 0, lev.canvasW) && ex.x2 > ex.x1)
          exclusions.push({
            id: typeof ex.id === 'string' ? ex.id : crypto.randomUUID(),
            x1: ex.x1,
            x2: ex.x2,
            side: ['left', 'right', 'middle'].includes(ex.side) ? ex.side : 'middle',
            source: ex.source === 'auto' ? 'auto' : 'manual',
          })
        }
      }

      let bands = []
      if (fmt !== 'GelFig/1' && Array.isArray(r.bands)) {
        for (const bd of r.bands) {
          if (bd && txt(bd.name || '') && numOk(Number(bd.t), 0, 1)) {
            bands.push({
              id: bd.id || 'b-' + bands.length,
              name: bd.name.trim(),
              kda: parseTargetKDa(bd.kda),
              marker: bd.marker === 'arrow' ? 'arrow' : 'tick',
              t: Math.max(0.02, Math.min(0.98, Number(bd.t))),
            })
          }
        }
      }

      let notes = []
      if ((fmt === 'GelFig/3' || fmt === 'GelFig/4') && Array.isArray(r.notes)) {
        for (const nt of r.notes) {
          if (nt && txt(nt.text || '')) {
            notes.push({
              text: nt.text.trim(),
              side: nt.side === 'left' ? 'left' : 'right',
              t: Math.max(0.02, Math.min(0.98, Number(nt.t ?? 0.5))),
              color: typeof nt.color === 'string' ? nt.color : '#000000',
            })
          }
        }
      }

      const adj =
        fmt === 'GelFig/4' && r.adjust
          ? {
              invert: Boolean(r.adjust.invert),
              min: Math.max(0, Math.min(254, Number(r.adjust.min ?? 0))),
              max: Math.max(1, Math.min(255, Number(r.adjust.max ?? 255))),
            }
          : defaultDisplayAdjust()

      const splices =
        fmt === 'GelFig/4' && Array.isArray(r.splices)
          ? r.splices.filter((n) => Number.isInteger(n) && n >= 1 && n < p.count)
          : []

      const isLegacyV1 = fmt === 'GelFig/1'
      if (isLegacyV1) check(txt(r.mw) && numOk(r.tick, 0, 100))

      const rowId = typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID()
      const mwList = fmt !== 'GelFig/1' ? parseTargetKDaList(r.targetKDa) : []
      const newRow = {
        id: rowId,
        raw: f.id,
        merge: m?.id || null,
        box: a,
        boxSource: fmt !== 'GelFig/1' && r.boxSource === 'auto' ? 'auto' : 'manual',
        membraneBounds: fmt === 'GelFig/4' && r.membraneBounds ? r.membraneBounds : null,
        label: r.label,
        group: r.group,
        targetKDa: mwList.length > 1 ? mwList.join(', ') : mwList.length === 1 ? mwList[0] : null,
        antibodyId: typeof r.antibodyId === 'string' ? r.antibodyId : '',
        bands,
        notes,
        leveling: lev,
        adjust: adj,
        splices,
        quantBounds: fmt === 'GelFig/4' && Array.isArray(r.quantBounds) ? r.quantBounds : null,
        quantValues: fmt === 'GelFig/4' && Array.isArray(r.quantValues) ? r.quantValues : null,
        markers,
        markerRefSide:
          fmt !== 'GelFig/1' && ['all', 'left', 'right', 'middle'].includes(r.markerRefSide)
            ? r.markerRefSide
            : 'all',
        exclusions,
        legacyMw: isLegacyV1 ? r.mw : txt(r.legacyMw || '') ? r.legacyMw : '',
        legacyTick: isLegacyV1 ? r.tick : numOk(r.legacyTick, 0, 100) ? r.legacyTick : 50,
        legacyUnverified: isLegacyV1 ? !!r.mw : !!r.legacyUnverified,
      }
      migratedRows.push(newRow)
      restoredCache.push([rowId, raster(await load(f), a, Infinity, lev, 255, adj)])
    }

    const letCh = typeof p.letter === 'string' && p.letter ? p.letter : String.fromCharCode(65 + pIdx)
    migratedPanels.push({
      id: typeof p.id === 'string' && p.id ? p.id : 'panel-' + crypto.randomUUID(),
      name: typeof p.name === 'string' && p.name ? p.name : 'Panel ' + letCh,
      letter: letCh,
      showLetter: Boolean(p.showLetter),
      cellLine: typeof p.cellLine === 'string' ? p.cellLine : '',
      cellLinePos: ['top', 'bar', 'bottom-center', 'bottom-left'].includes(p.cellLinePos)
        ? p.cellLinePos
        : 'top',
      cellLineSize: Number.isFinite(Number(p.cellLineSize)) ? Number(p.cellLineSize) : 0,
      cellLineBold: p.cellLineBold !== false,
      cellLineItalic: Boolean(p.cellLineItalic),
      labelAlign: p.labelAlign === 'left' ? 'left' : 'right',
      laneNumbers: Boolean(p.laneNumbers),
      showQuant: Boolean(p.showQuant),
      quantRefRowId: typeof p.quantRefRowId === 'string' ? p.quantRefRowId : '',
      quantFoldLane: Number.isInteger(p.quantFoldLane) ? p.quantFoldLane : 0,
      loadingControlFileId: typeof p.loadingControlFileId === 'string' ? p.loadingControlFileId : '',
      laneCountLocked: Boolean(p.laneCountLocked || (Array.isArray(p.rows) && p.rows.length > 0)),
      laneCountSource: typeof p.laneCountSource === 'string' ? p.laneCountSource : '',
      trashedFamilies: Array.isArray(p.trashedFamilies) ? [...p.trashedFamilies] : [],
      fileIds: Array.from(panelFileSet),
      sourceFolder: typeof p.sourceFolder === 'string' ? p.sourceFolder : '',
      parentFolder: typeof p.parentFolder === 'string' ? p.parentFolder : '',
      lastProjectFileName: typeof p.lastProjectFileName === 'string' ? p.lastProjectFileName : '',
      linkedBca: p.linkedBca && typeof p.linkedBca === 'object' ? p.linkedBca : null,
      annotations: Array.isArray(p.annotations)
        ? p.annotations
            .filter((a) => a && typeof a.text === 'string')
            .map((a) => ({
              id: typeof a.id === 'string' && a.id ? a.id : 'ann-' + crypto.randomUUID(),
              text: a.text,
              x: Number(a.x) || 60,
              y: Number(a.y) || 20,
              fontSize: Number(a.fontSize) || 7,
              color: typeof a.color === 'string' ? a.color : '#000000',
              bold: Boolean(a.bold),
              italic: Boolean(a.italic),
              bg: Boolean(a.bg),
            }))
        : [],
      labNotes: { ...defaultLabNotes(), ...(p.labNotes || {}) },
      font: p.font,
      size: p.size,
      width: p.width,
      side: p.side,
      gap: p.gap,
      groupgap: p.groupgap,
      border: p.border,
      frame: p.frame,
      kda: p.kda,
      preset: p.preset,
      count: p.count,
      sortMode:
        fmt !== 'GelFig/1' && ['auto_kda_desc', 'manual'].includes(p.sortMode)
          ? p.sortMode
          : 'manual',
      rows: migratedRows,
      conditions: (p.conditions || []).map(normalizeAppCond),
    })
  }

  // Merge any newly exposed TIFFs from the same imported folder(s) into matching restored Panel(s)
  const assignedIds = new Set(migratedPanels.flatMap((mp) => mp.fileIds || []))
  let newlyMergedRaw = 0
  let newlyMergedTotal = 0
  for (const uf of files) {
    if (assignedIds.has(uf.id)) continue
    let target = null
    if (migratedPanels.length === 1) {
      target = migratedPanels[0]
    } else {
      const segs = (uf.path || '').split('/').filter(Boolean)
      target =
        migratedPanels.find((mp) => mp.sourceFolder && segs.includes(mp.sourceFolder)) ||
        migratedPanels.find((mp) => mp.name && segs.includes(mp.name)) ||
        null
    }
    if (target) {
      if (!Array.isArray(target.fileIds)) target.fileIds = []
      if (!target.fileIds.includes(uf.id)) {
        target.fileIds.push(uf.id)
        assignedIds.add(uf.id)
        newlyMergedTotal++
        if (!uf.merge) newlyMergedRaw++
      }
    }
  }

  saveState()
  restoredCache.forEach(([id, img]) => cache.set(id, img))
  if ((fmt === 'GelFig/3' || fmt === 'GelFig/4') && Array.isArray(data.antibodies)) {
    const known = new Set(antibodies.map((a) => a.id))
    for (const ab of data.antibodies) {
      if (ab && ab.id && !known.has(ab.id)) antibodies.push(normalizeAntibodyRecord(ab))
    }
    saveAntibodies()
  }
  panels = migratedPanels
  activePanelId =
    (fmt === 'GelFig/3' || fmt === 'GelFig/4') && panels.some((p) => p.id === data.activePanelId)
      ? data.activePanelId
      : panels[0].id
  syncActivePanel()
  selId = s.rows[0]?.id || null
  if (newlyMergedRaw > 0) libFilterExplicit = false
  mode = newlyMergedRaw > 0 ? 0 : s.rows.length ? 2 : 0
  draft = null
  quantResults.clear()
  saveAutosave()
  render()
  const newNote =
    newlyMergedRaw > 0
      ? '，并自动并入 ' + newlyMergedRaw + ' 张新曝光发光图（已标记为未作图）'
      : newlyMergedTotal > 0
        ? '，并自动并入 ' + newlyMergedTotal + ' 张新增原图'
        : ''
  const skipNote = skippedPanels.length
    ? '（工程内另有 ' + skippedPanels.length + ' 个其他文件夹的 Panel，已自动跳过）'
    : ''
  return (
    (fmt === 'GelFig/1'
      ? '已从 GelFig/1 迁移恢复工程（旧手动 Marker 已标记待复核）'
      : '已核对文件内容并恢复工程（共 ' + panels.length + ' 个 Panel）') +
    skipNote +
    newNote
  )
}

async function save(blob, name) {
  if (!/\.gel\.json$/i.test(name)) {
    if (lastExportArtifact?.url) {
      try {
        URL.revokeObjectURL(lastExportArtifact.url)
      } catch {}
    }
    const previewable = /\.(pdf|png|svg|jpe?g)$/i.test(name)
    lastExportArtifact = {
      name,
      url: previewable ? URL.createObjectURL(blob) : '',
      previewable,
    }
  }
  const safeName =
    String(name || 'GelFig_Export')
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
      .replace(/[.\s]+$/, '') || 'GelFig_Export'
  if (exportDirHandle) {
    try {
      const targetDir = exportUseSubfolder
        ? await exportDirHandle.getDirectoryHandle('GelFig_Export', { create: true })
        : exportDirHandle
      const fh = await targetDir.getFileHandle(safeName, { create: true })
      const writable = await fh.createWritable()
      await writable.write(blob)
      await writable.close()
      return true
    } catch {
      // Fallback to standard browser download if permission was revoked
    }
  }
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = safeName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  return false
}

async function pickFolderWithFSA() {
  try {
    const startIn = panelDirHandles.get(s.id) || importedDirHandle || exportDirHandle || 'documents'
    let dirHandle
    try {
      dirHandle = await window.showDirectoryPicker({ id: 'gelfig-import', mode: 'readwrite', startIn })
    } catch (e) {
      if (e && e.name === 'AbortError') throw e
      dirHandle = await window.showDirectoryPicker({ id: 'gelfig-import', mode: 'readwrite' })
    }
    importedDirHandle = dirHandle
    exportDirHandle = dirHandle
    panelDirHandles.set(s.id, dirHandle)
    persistDirHandle('src', dirHandle)
    persistDirHandle('panel:' + s.id, dirHandle)
    persistDirHandle('export', dirHandle)
    const list = []
    const subHandles = new Map()
    const walk = async (handle, prefix, depth = 0, inExportDir = false) => {
      for await (const [name, entry] of handle.entries()) {
        if (name.startsWith('.')) continue
        const isExportFolder = entry.kind === 'directory' && name === 'GelFig_Export'
        if (entry.kind === 'directory') {
          if (depth === 0 && !isExportFolder && !inExportDir) subHandles.set(name, entry)
          await walk(entry, prefix + name + '/', depth + 1, inExportDir || isExportFolder)
        } else if (inExportDir ? /\.gel\.json$/i.test(name) : /\.(tiff?|gel\.json|json)$/i.test(name)) {
          const file = await entry.getFile()
          try {
            Object.defineProperty(file, 'webkitRelativePath', {
              value: prefix + name,
              configurable: true,
            })
          } catch {}
          list.push({ file, path: prefix })
        }
      }
    }
    await walk(dirHandle, dirHandle.name + '/', 0)
    if (!list.length) return '所选文件夹内未找到 TIFF 或 .gel.json 文件'
    const msg = await handleIncomingFiles(list, [], false)
    for (const p of panels) {
      const targetH =
        p.sourceFolder && subHandles.has(p.sourceFolder)
          ? subHandles.get(p.sourceFolder)
          : !panelDirHandles.has(p.id)
            ? dirHandle
            : null
      if (targetH) {
        panelDirHandles.set(p.id, targetH)
        persistDirHandle('panel:' + p.id, targetH)
      }
    }
    return msg
  } catch (err) {
    if (err && err.name === 'AbortError') return ''
    return $('#folder').click()
  }
}

function attachDialogUndo(dlg) {
  const stack = []
  let idx = -1
  let timer = null
  const fields = () =>
    Array.from(dlg.querySelectorAll('input, textarea, select')).filter(
      (el) => el.type !== 'file' && el.type !== 'button' && el.type !== 'submit',
    )
  const snap = () =>
    JSON.stringify(
      fields().map((el) =>
        el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value,
      ),
    )
  const apply = (raw) => {
    let vals
    try {
      vals = JSON.parse(raw)
    } catch {
      return
    }
    const list = fields()
    list.forEach((el, i) => {
      if (i >= vals.length) return
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!vals[i]
      else el.value = vals[i] ?? ''
    })
    const hid = dlg.querySelector('#inline-label-color')
    if (hid) {
      for (const x of dlg.querySelectorAll('[data-inline-col]')) {
        x.classList.toggle(
          'active',
          (x.dataset.inlineCol || '').toLowerCase() === (hid.value || '').toLowerCase(),
        )
      }
    }
  }
  const push = () => {
    clearTimeout(timer)
    const cur = snap()
    if (idx >= 0 && stack[idx] === cur) return
    stack.splice(idx + 1)
    stack.push(cur)
    if (stack.length > 60) stack.shift()
    idx = stack.length - 1
  }
  push()
  dlg._pushModalUndo = push
  dlg.oninput = () => {
    clearTimeout(timer)
    timer = setTimeout(push, 220)
  }
  dlg.onchange = () => push()
  dlg.onkeydown = (e) => {
    const mod = e.metaKey || e.ctrlKey
    if (!mod) return
    const k = e.key.toLowerCase()
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      clearTimeout(timer)
      const cur = snap()
      if (idx >= 0 && stack[idx] !== cur) push()
      if (idx > 0) {
        idx--
        apply(stack[idx])
      }
      return
    }
    if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault()
      e.stopPropagation()
      clearTimeout(timer)
      if (idx < stack.length - 1) {
        idx++
        apply(stack[idx])
      }
    }
  }
}

function dialog(title, body, wide = false, xl = false) {
  const dlg = $('dialog')
  dlg.classList.remove('cl-dlg')
  dlg.classList.toggle('wide-dlg', wide && !xl)
  dlg.classList.toggle('xl-dlg', xl)
  dlg.innerHTML =
    '<div class="lineup"><h3>' + title + '</h3>' + icon('close', 'x', '关闭') + '</div>' + body
  dlg.onclick = (ev) => {
    if (ev.target === dlg) dlg.close()
  }
  dlg.onclose = () => {
    dlg.classList.remove('cl-dlg')
  }
  dlg.showModal()
  attachDialogUndo(dlg)
  applySavedColWidths(dlg)
}

function getPanelFullFolderName() {
  const paths = panelFiles()
    .map((x) => x.path)
    .filter(Boolean)
  if (!paths.length) return ''
  const firstRoot = paths[0].split('/')[0]
  return firstRoot && paths.every((p) => p.startsWith(firstRoot + '/')) ? firstRoot : ''
}

async function estimatePanelSampleLanes(curDraft, opts = {}) {
  const allPanelFiles = panelFiles()
  const allRaws = panelRaws()
  const allMerges = allPanelFiles.filter((g) => g.merge)
  const expSecOf = (f) => (Number.isFinite(f?.exposureSec) ? f.exposureSec : Number.isFinite(f?.exp) ? f.exp : 999)
  const nameOf = (f) => (f ? f.label || f.file?.name || '' : '')
  const labelOf = (f) => (f ? nameOf(f) + (f.exposure ? ' (' + f.exposure + ')' : '') : '当前图')
  const isLCFile = (f) => isLoadingControlName(f?.label || '') || isLoadingControlName(f?.file?.name || '')
  const findMergeFor = (f) =>
    allMerges.find((g) => g.key === f.key && g.w === f.w && g.h === f.h) ||
    files.find((g) => g.merge && g.key === f.key && g.w === f.w && g.h === f.h) ||
    null

  const measureFile = async (f) => {
    if (!f) return null
    try {
      const fIsLC = isLCFile(f)
      if (curDraft && curDraft.f && curDraft.f.id === f.id && curDraft.eclData && curDraft.box) {
        const r = analyzeEclSampleLanes(curDraft.eclData, curDraft.box, curDraft.leveling, { isLoadingControl: fIsLC })
        return { ...r, fileId: f.id, label: labelOf(f) }
      }
      const eclImg = await load(f)
      if (!eclImg || !eclImg.pixels) return null
      let candBox = null
      let candLev = null
      const mFile = findMergeFor(f)
      if (mFile) {
        const mImg = await load(mFile)
        if (mImg && mImg.pixels) {
          // Strictly use Merge-guided ECL-first sample box so faint/missed Markers are NEVER counted
          let det = analyzePair(eclImg, mImg, { isLoadingControl: fIsLC })
          let b = det && (det.box || det.crop)
          if (autoLevelEnabled && b && b.w >= 40) {
            const autoLev = estimateAutoLevelAngle(eclImg, b, det.tiltDeg || 0)
            if (autoLev && Math.abs(autoLev.angleDeg) >= 0.6) {
              candLev = computeLeveling(eclImg.w, eclImg.h, null, null, autoLev.angleDeg)
              const detLev = analyzePair(eclImg, mImg, { leveling: candLev, isLoadingControl: fIsLC })
              if (detLev && (detLev.box || detLev.crop)) {
                det = detLev
                b = detLev.box || detLev.crop
              } else {
                candLev = null
              }
            }
          }
          if (b && b.w >= 40) candBox = b
        }
      }
      if (!candBox) {
        // Only fall back to current draft's already Marker-excluded horizontal span; never include outer Marker margins
        if (curDraft && curDraft.box && curDraft.eclData && curDraft.eclData.w === eclImg.w) {
          candBox = { x: curDraft.box.x, y: Math.round(eclImg.h * 0.1), w: curDraft.box.w, h: Math.round(eclImg.h * 0.8) }
        } else {
          return null
        }
      }
      const r = analyzeEclSampleLanes(eclImg, candBox, candLev, { isLoadingControl: fIsLC })
      return { ...r, fileId: f.id, label: labelOf(f) }
    } catch {
      return null
    }
  }

  // Priority 1: User-selected loading control for this Panel
  const explicitLcId = opts.forceFileId !== undefined ? opts.forceFileId : s.loadingControlFileId
  if (explicitLcId) {
    const lcFile = allRaws.find((f) => f.id === explicitLcId) || get(explicitLcId)
    if (lcFile) {
      const r = await measureFile(lcFile)
      if (r && r.lanes >= 2) {
        return { lanes: r.lanes, source: r.label, isLC: true, fileId: lcFile.id, conf: r.conf }
      }
    }
  }

  // Priority 2: Auto-detected loading control (Actin/GAPDH/Tubulin/HSP90/Vinculin/Lamin/Histone/Na-K-ATPase/etc., shortest exposure first)
  const lcList = allRaws.filter(isLCFile).sort((a, b) => expSecOf(a) - expSecOf(b))
  for (const f of lcList.slice(0, 4)) {
    const r = await measureFile(f)
    if (r && r.lanes >= 2 && r.conf >= 0.45) {
      return { lanes: r.lanes, source: r.label, isLC: true, fileId: f.id, conf: r.conf }
    }
  }

  // Priority 3: No loading control -> scan one shortest-exposure blot per protein and pick the MAXIMUM reliable lane count
  const byProt = new Map()
  for (const f of allRaws) {
    const key = nameOf(f).toLowerCase()
    const prev = byProt.get(key)
    if (!prev || expSecOf(f) < expSecOf(prev)) byProt.set(key, f)
  }
  const reliable = []
  for (const f of [...byProt.values()].slice(0, 8)) {
    const r = await measureFile(f)
    if (r && r.lanes >= 2 && r.conf >= 0.45) reliable.push(r)
  }
  if (reliable.length) {
    reliable.sort((a, b) => b.lanes - a.lanes || b.conf - a.conf)
    const best = reliable[0]
    return { lanes: best.lanes, source: best.label + '（最多条带）', isLC: false, fileId: best.fileId, conf: best.conf }
  }

  if (curDraft) {
    const fallback = estimateLanesFromMarkers(
      curDraft.box,
      curDraft.exclusions,
      curDraft.count,
      curDraft.mergeData,
      curDraft.leveling,
      curDraft.eclData,
    )
    if (fallback >= 2) return { lanes: fallback, source: 'Marker 宽度估算', isLC: false, fileId: '', conf: 0.4 }
  }
  return { lanes: 0, source: '', isLC: false, fileId: '', conf: 0 }
}

function openPanelManageDialog() {
  const fullFolder = getPanelFullFolderName()
  const letCh = s.letter || 'A'
  const chipStyle = 'padding:3px 10px;font-size:11.5px;border-radius:999px;line-height:1.4'
  const chip = (act, label, title) =>
    '<button type="button" data-act="' +
    esc(act) +
    '" class="outline sm" style="' +
    chipStyle +
    '"' +
    (title ? ' title="' + esc(title) + '"' : '') +
    '>' +
    esc(label) +
    '</button>'
  const quickBtns =
    '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:8px">' +
    '<span class="muted" style="font-size:11.5px">快捷命名</span>' +
    chip('fillpanelname:short', 'Panel ' + letCh, '填入简写：Panel ' + letCh) +
    (fullFolder
      ? chip('fillpanelname:full', '源文件夹名', '填入：' + fullFolder) +
        chip('fillpanelname:combo', 'Panel ' + letCh + ' · 源文件夹名', '填入：Panel ' + letCh + ' · ' + fullFolder)
      : '') +
    '</div>'
  dialog(
    '管理当前 Panel',
    '<div style="display:grid;grid-template-columns:1fr 88px;gap:12px;align-items:end">' +
      '<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--muted)">Panel 名称' +
      '<input id="edit-panel-name" type="text" class="txt" value="' +
      esc(s.name) +
      '" placeholder="输入 Panel 名称" style="width:100%"></label>' +
      '<label style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--muted)">面板字母' +
      '<input id="edit-panel-letter" type="text" class="txt" maxlength="4" value="' +
      esc(letCh) +
      '" style="width:100%;text-align:center;font-weight:600"></label>' +
      '</div>' +
      quickBtns +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:18px;padding-top:12px;border-top:1px solid var(--line)">' +
      '<div class="row" style="gap:6px">' +
      (panels.length > 1 ? btn('delpanelid:' + s.id, '删除', 'outline danger-btn') : '') +
      btn('duppanel', '复制为新 Panel', 'outline') +
      '</div>' +
      '<div class="row" style="gap:6px">' +
      btn('close', '取消', 'outline') +
      btn('savepanelmeta', '保存', 'primary') +
      '</div></div>',
  )
}

function readOpenLabNotesForm() {
  const out = {}
  for (const f of allLabSchemaFields()) {
    const el = $('#ln-' + f.id)
    if (el) out[f.id] = el.value
  }
  return out
}

function openLabNotesDialog(draftOverride = null) {
  const ln = { ...defaultLabNotes(), ...(s.labNotes || {}), ...(draftOverride || {}) }
  if (!ln.date && draftOverride === null) ln.date = s.detectedFolderDate || todayISO()

  const folderGuessCell =
    draftOverride === null && !String(ln.cellLine || '').trim() && !String(s.cellLine || '').trim()
      ? guessCellLineFromFolder(s.sourceFolder)
      : ''

  const tplBar =
    '<div class="tpl-bar">' +
    '<select id="ln-tpl-sel" class="txt" style="flex:1"><option value="">— 选择个人常用模板 —</option>' +
    labTemplates.map((t, idx) => '<option value="' + idx + '">' + esc(t.name) + '</option>').join('') +
    '</select>' +
    btn('applylabtpl', '套用模板', 'outline', '', !labTemplates.length) +
    btn('savelabtpl', '存为个人模板', 'outline') +
    btn('dellabtpl', '删除模板', 'link', '', !labTemplates.length) +
    '</div>' +
    '<div class="ln-chip-toolbar">' +
    '<span>点击快捷选项可快速填入；也可点右侧「自定义字段」自由改小标题、调顺序或增减条目（全局生效）。</span>' +
    '<span class="row" style="gap:6px;flex-shrink:0">' +
    btn(
      'lnfieldtoggle',
      labFieldEditMode ? '完成自定义' : '自定义字段',
      labFieldEditMode ? 'active' : 'outline',
      '自定义小标题、调整顺序或增减实验详情字段（全局保存）',
    ) +
    btn(
      'lnchiptoggle',
      labChipEditMode ? '完成管理' : '管理选项',
      labChipEditMode ? 'active' : 'outline',
      '切换删除预设快捷选项模式',
    ) +
    (labChipEditMode ? btn('lnchipreset', '恢复默认选项', 'link', '恢复所有板块默认预设快捷选项') : '') +
    '</span></div>' +
    (labFieldEditMode
      ? '<div class="ln-schema-bar">' +
        '<span class="muted" style="font-size:11.5px">一键套用字段结构：</span>' +
        btn('lnschemapreset:default', '细胞刺激通用', 'outline', '标准细胞铺板/刺激/收样结构') +
        btn('lnschemapreset:coip', '质粒瞬转 · Co-IP', 'outline', '包含质粒瞬转与 IP 免疫共沉淀字段') +
        btn('lnschemapreset:animal', '动物组织样本', 'outline', '适配动物品系/造模/取材/组织匀浆') +
        btn('lnschemareset', '恢复默认字段', 'link', '重置全部自定义字段为出厂默认') +
        '</div>'
      : '')

  const chipsFor = (f, secId) => {
    const id = f.id
    if (id === 'date' || f.type === 'date') {
      return (
        '<div class="ln-today-row">' +
        btn('lnusedate:' + todayISO(), '今天', 'ln-today-btn', '将日期设为今天 (' + todayISO() + ')') +
        (s.detectedFolderDate && s.detectedFolderDate !== todayISO()
          ? btn(
              'lnusedate:' + s.detectedFolderDate,
              '文件夹日期 ' + s.detectedFolderDate,
              'ln-today-btn',
              '使用从原图文件夹名识别到的日期',
            )
          : '') +
        '</div>'
      )
    }
    const hasChips =
      Object.prototype.hasOwnProperty.call(labChips, id) ||
      secId !== 'basic' ||
      labChipEditMode
    if (!hasChips) return ''
    const arr = labChips[id] || []
    return (
      '<div class="preset-chips" style="margin-top:4px">' +
      arr
        .map((c, idx) =>
          labChipEditMode
            ? '<button type="button" class="ln-chip-del" data-act="lnchipdel:' +
              id +
              ':' +
              idx +
              '" title="删除选项 ' +
              esc(c) +
              '">' +
              esc(c) +
              ' ×</button>'
            : btn('lnchip:' + id + ':' + c, esc(c), '', '快速填入 ' + c),
        )
        .join('') +
      btn('lnchipadd:' + id, '+ 添加', 'ln-chip-add', '为该栏目添加自定义快捷选项') +
      '</div>'
    )
  }

  const renderField = (sec, f, idx) => {
    const isCellAuto = f.id === 'cellLine' && !!folderGuessCell
    const val = isCellAuto
      ? folderGuessCell
      : f.id === 'cellLine'
        ? ln.cellLine || s.cellLine || ''
        : ln[f.id] || ''
    const editTools = labFieldEditMode
      ? '<span class="ln-field-tools">' +
        btn('lnfieldrename:' + sec.id + ':' + f.id, '改名', 'ln-mini-btn', '修改该项小标题') +
        btn('lnfieldmove:' + sec.id + ':' + f.id + ':-1', '↑', 'ln-mini-btn', '上移/前移', idx === 0) +
        btn('lnfieldmove:' + sec.id + ':' + f.id + ':1', '↓', 'ln-mini-btn', '下移/后移', idx === sec.fields.length - 1) +
        (f.type !== 'date'
          ? btn(
              'lnfieldtype:' + sec.id + ':' + f.id,
              f.type === 'textarea' ? '改单行' : '改多行',
              'ln-mini-btn',
              '切换单行输入框 / 多行文本框',
            )
          : '') +
        btn('lnfielddel:' + sec.id + ':' + f.id, '×', 'ln-mini-btn ln-mini-del', '删除此字段') +
        '</span>'
      : ''
    const guessTag = isCellAuto
      ? '<span class="ln-guess-tag" title="从原图文件夹名自动识别：点击或按 Tab 进入自动全选，按 Tab 接受，直接输入即可覆盖">文件夹识别 · Tab 接受</span>'
      : ''
    const wrapCls = 'ln-field' + (f.fullWidth || (sec.layout === 'grid2' && f.type === 'textarea') ? ' ln-full-span' : '')
    const head =
      '<div class="ln-field-head"><label for="ln-' +
      esc(f.id) +
      '">' +
      esc(f.label) +
      '</label>' +
      guessTag +
      editTools +
      '</div>'
    const ctrl =
      f.type === 'textarea'
        ? '<textarea id="ln-' +
          esc(f.id) +
          '" class="ln-textarea' +
          (isCellAuto ? ' ln-auto-guess' : '') +
          '" rows="' +
          (f.rows || 2) +
          '" placeholder="' +
          esc(f.ph || '') +
          '"' +
          (isCellAuto ? ' data-auto-guess="1"' : '') +
          '>' +
          esc(val) +
          '</textarea>'
        : '<input id="ln-' +
          esc(f.id) +
          '" type="' +
          (f.type === 'date' ? 'date' : 'text') +
          '" class="txt' +
          (isCellAuto ? ' ln-auto-guess' : '') +
          '" value="' +
          esc(val) +
          '" placeholder="' +
          esc(f.ph || '') +
          '"' +
          (isCellAuto ? ' data-auto-guess="1"' : '') +
          '>'
    return '<div class="' + wrapCls + '">' + head + ctrl + chipsFor(f, sec.id) + '</div>'
  }

  const sectionsHtml = labSchema
    .map((sec) => {
      const gridCls =
        sec.layout === 'grid4' ? 'ln-grid-4' : sec.layout === 'grid2' ? 'ln-grid' : 'ln-stack'
      const secTools = labFieldEditMode
        ? '<span class="ln-field-tools">' +
          btn('lnsecrename:' + sec.id, '改区块名', 'ln-mini-btn', '修改此区块标题') +
          btn('lnfieldadd:' + sec.id, '＋ 新增字段', 'ln-mini-btn ln-mini-add', '在此区块末尾添加新字段') +
          '</span>'
        : ''
      return (
        '<div class="ln-card">' +
        '<div class="ln-card-title ln-sec-head"><span>' +
        esc(sec.title) +
        '</span>' +
        secTools +
        '</div>' +
        '<div class="' +
        gridCls +
        '">' +
        (sec.fields.length
          ? sec.fields.map((f, idx) => renderField(sec, f, idx)).join('')
          : '<div class="muted" style="font-size:12px">暂无字段，点击右上角「＋ 新增字段」添加。</div>') +
        '</div></div>'
      )
    })
    .join('')

  dialog(
    '实验详情（' + esc(s.name) + ' · 可选）',
    '<p class="muted" style="margin-top:0">仅用于「组会/实验记录简报 PDF」与个人归档，不影响投稿级干净成图。字段结构、模板与快捷选项均全局保存在本机浏览器中，换电脑前可点底部「备份资料库」一键打包导出。</p>' +
      tplBar +
      sectionsHtml +
      '<div class="row" style="margin-top:14px;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
      '<div class="row" style="gap:8px">' +
      btn('clearlabnotes', '一键清空', 'outline', '清空当前弹窗内所有输入内容（需点「保存实验详情」生效）') +
      btn('copylabnotes', '复制格式化文本', 'outline', '将当前已填写内容按段落整理并复制到剪贴板，方便粘贴到实验记录本 / 飞书 / Word') +
      '</div>' +
      '<div class="row" style="gap:8px">' +
      btn('close', '取消', 'outline') +
      btn('savelabnotes', '保存实验详情', 'primary') +
      '</div>' +
      '</div>',
    true,
  )

  // Auto-select guessed fields on focus; Tab/Enter accepts, typing replaces immediately
  const dlgEl = $('dialog')
  if (dlgEl) {
    dlgEl.querySelectorAll('[data-auto-guess="1"]').forEach((inp) => {
      const clearGuess = () => {
        inp.removeAttribute('data-auto-guess')
        inp.classList.remove('ln-auto-guess')
        inp.closest('.ln-field')?.querySelector('.ln-guess-tag')?.remove()
      }
      inp.addEventListener('focus', () => {
        if (inp.dataset.autoGuess === '1') {
          requestAnimationFrame(() => {
            try { inp.select() } catch {}
          })
        }
      })
      inp.addEventListener('keydown', (ev) => {
        if (inp.dataset.autoGuess === '1' && (ev.key === 'Tab' || ev.key === 'Enter')) {
          clearGuess()
        }
      })
      inp.addEventListener('input', () => {
        if (inp.dataset.autoGuess === '1') clearGuess()
      })
    })
  }
}

function syncAntibodyDialogMeta() {
  const h = $('dialog h3')
  if (h && h.textContent.includes('WB 抗体库')) {
    h.textContent = '本地 WB 抗体库 · 表格模式（' + antibodies.length + ' 条）'
  }
  const bCsv = $('dialog [data-act="exportabcsv"]')
  const bJson = $('dialog [data-act="exportab"]')
  if (bCsv) bCsv.disabled = !antibodies.length
  if (bJson) bJson.disabled = !antibodies.length
}

function buildAntibodyTableRows() {
  const q = abSearch.trim().toLowerCase()
  const list = q
    ? antibodies.filter((ab) => Object.values(ab).join(' ').toLowerCase().includes(q))
    : antibodies
  if (!list.length) {
    return (
      '<tr><td colspan="' +
      (abCols.length + 1) +
      '" class="muted" style="text-align:center;padding:22px">' +
      (q ? '未找到匹配的抗体记录' : '暂无抗体记录，点击「＋ 新增一行」或在任意格直接 ⌘/Ctrl+V 从 Excel 整表粘贴') +
      '</td></tr>'
    )
  }
  return list
    .map((ab) => {
      const cells = abCols
        .map(({ key: k, ph }) => {
          const linkBtn =
            k === 'url' && /^https?:\/\//i.test(ab.url)
              ? '<a class="ab-link" href="' +
                esc(ab.url) +
                '" target="_blank" rel="noopener" title="打开官网">↗</a>'
              : ''
          return (
            '<td><div class="ab-cell"><input type="text" data-ab-id="' +
            esc(ab.id) +
            '" data-ab-col="' +
            esc(k) +
            '" value="' +
            esc(ab[k] || '') +
            '" placeholder="' +
            esc(ph) +
            '">' +
            linkBtn +
            '</div></td>'
          )
        })
        .join('')
      return (
        '<tr>' +
        cells +
        '<td style="text-align:center">' +
        btn('delab:' + ab.id, '×', 'ico del-ico', '删除此行') +
        '</td></tr>'
      )
    })
    .join('')
}

function openAntibodyDialog() {
  dialog(
    '本地 WB 抗体库 · 表格模式（' + antibodies.length + ' 条）',
    '<div class="row" style="justify-content:space-between;flex-wrap:wrap;margin-bottom:10px">' +
      '<input id="ab-search" type="search" class="txt" style="width:220px" value="' +
      esc(abSearch) +
      '" placeholder="搜索蛋白 / 品牌 / 货号 / 存放位置…">' +
      row(
        btn('addabrow', '＋ 新增一行', 'primary') +
          btn('addabcol', '＋ 新增列', 'outline', '在表头新增自定义列') +
          btn('copyabtable', '复制表格', 'outline', '复制当前抗体库为制表符表格，可直接粘贴进 Excel', !antibodies.length) +
          btn('exportabcsv', '导出 CSV', 'outline', '', !antibodies.length) +
          btn('exportab', '导出 JSON', 'outline', '', !antibodies.length) +
          btn('importab', '导入 CSV / JSON', 'outline') +
          '<input id="ab-file-inp" type="file" accept=".json,.csv" hidden>',
      ) +
      '</div>' +
      '<div class="ab-sheet-wrap"><table class="ab-sheet" data-col-tbl="ab-sheet" data-excel-grid="1"><thead><tr>' +
      abCols
        .map(
          (col) =>
            '<th style="width:' +
            col.w +
            'px;min-width:56px"><div class="ab-th-inner"><span class="ab-th-lbl" title="' +
            esc(col.label) +
            '">' +
            esc(col.label) +
            '</span><span class="ab-th-ops">' +
            '<button type="button" data-act="abrenamecol:' +
            esc(col.key) +
            '" title="重命名此列">✎</button>' +
            (!col.required
              ? '<button type="button" class="del" data-act="abdelcol:' +
                esc(col.key) +
                '" title="删除此列">×</button>'
              : '') +
            '</span></div><span class="col-resizer"></span></th>',
        )
        .join('') +
      '<th style="width:36px"></th>' +
      '</tr></thead><tbody id="ab-tbody">' +
      buildAntibodyTableRows() +
      '</tbody></table></div>' +
      '<p class="muted" style="margin:8px 0 0">真 Excel 交互：点任意单元格可直接 <b>⌘/Ctrl+V 从 Excel 整表粘贴</b>（自动识别表头并扩行）；支持拖拽/Shift 连选、Delete 清空、⌘/Ctrl+C 复制；悬停表头可改名或删列，拖边缘可调列宽。</p>',
    false,
    true,
  )
  const inp = $('#ab-file-inp')
  if (inp) {
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return
      try {
        const text = await f.text()
        let items = []
        if (/\.csv$/i.test(f.name)) {
          const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
          const parseCsvLine = (line) => {
            const out = []
            let cur = '',
              inQ = false
            for (let i = 0; i < line.length; i++) {
              const ch = line[i]
              if (ch === '"' && line[i + 1] === '"') {
                cur += '"'
                i++
              } else if (ch === '"') inQ = !inQ
              else if (ch === ',' && !inQ) {
                out.push(cur)
                cur = ''
              } else cur += ch
            }
            out.push(cur)
            return out
          }
          const headerCols = parseCsvLine(lines[0] || '').map((h) => h.trim().toLowerCase())
          const headerMap = {
            target_protein: 'protein', protein: 'protein', '目标蛋白*': 'protein', '目标蛋白': 'protein',
            brand: 'brand', '品牌': 'brand',
            catalog: 'catalog', '货号': 'catalog',
            host: 'host', '宿主种属': 'host', '宿主': 'host',
            reactivity: 'reactivity', '反应种属': 'reactivity',
            mw_kda: 'mw', mw: 'mw', '分子量(kda)': 'mw', kda: 'mw',
            dilution: 'dilution', '稀释比': 'dilution',
            diluent: 'diluent', '稀释液': 'diluent',
            storage_location: 'location', location: 'location', '存放位置': 'location',
            url: 'url', '官网链接': 'url',
            notes: 'notes', '备注': 'notes',
          }
          const fallbackKeys = ['protein', 'brand', 'catalog', 'host', 'reactivity', 'mw', 'dilution', 'diluent', 'location', 'url', 'notes']
          const keys = headerCols.map((h, idx) => headerMap[h] || fallbackKeys[idx] || null)
          for (let li = 1; li < lines.length; li++) {
            const cols = parseCsvLine(lines[li])
            const obj = {}
            keys.forEach((k, idx) => {
              if (k) obj[k] = cols[idx] || ''
            })
            if (!obj.protein?.trim()) continue
            items.push(obj)
          }
        } else {
          items = JSON.parse(text)
          if (!Array.isArray(items)) throw Error('格式无效')
        }
        const existing = new Set(antibodies.map((a) => a.id))
        let n = 0
        for (const item of items) {
          if (item && item.protein) {
            const rec = normalizeAntibodyRecord(item)
            if (existing.has(rec.id)) rec.id = 'ab-' + crypto.randomUUID()
            antibodies.push(rec)
            existing.add(rec.id)
            n++
          }
        }
        saveAntibodies()
        openAntibodyDialog()
        toast('已导入 ' + n + ' 条抗体记录')
      } catch {
        toast('抗体库文件格式不正确（支持 CSV / JSON）')
      }
    }
  }
}

function openDictDialog() {
  const grpTags = prefs.groups
    .map(
      (g) =>
        '<span class="dict-pill">' +
        esc(g) +
        '<button data-act="deldictgrp:' +
        esc(g) +
        '" title="移除">×</button></span>',
    )
    .join('')
  const grpMapRows = Object.entries(prefs.groupMap || {})
    .slice(0, 24)
    .map(
      ([k, v]) =>
        '<div class="dict-map-row"><span>' +
        esc(k) +
        ' → <b>' +
        esc(v) +
        '</b></span>' +
        btn('deldictgrpmap:' + k, '移除', 'link') +
        '</div>',
    )
    .join('')
  const protRows = Object.entries(prefs.proteinMap)
    .slice(0, 24)
    .map(
      ([k, v]) =>
        '<div class="dict-map-row"><span>' +
        esc(k) +
        ' → <b>' +
        esc(v) +
        '</b></span>' +
        btn('deldictprot:' + k, '移除', 'link') +
        '</div>',
    )
    .join('')
  dialog(
    '本地词库管理（分组、缩写与蛋白规范名）',
    '<div class="dict-sec"><b>常用实验分组标签</b><div class="dict-pills">' +
      grpTags +
      '</div><div class="row" style="margin-top:8px">' +
      '<input id="new-dict-grp" type="text" class="txt" placeholder="新增分组，如 Exo / Cyto" style="flex:1">' +
      btn('adddictgrp', '添加', 'primary') +
      '</div></div>' +
      '<div class="dict-sec" style="margin-top:14px"><div class="lineup"><b>分组缩写规范映射（如 FlagIP → IP: Flag）</b>' +
      '<label style="font-size:12px;font-weight:400"><input type="checkbox" id="toggle-autonorm" ' +
      (prefs.autoNormalize ? 'checked' : '') +
      '> 导入时自动规范</label></div>' +
      '<div class="row" style="margin-top:8px">' +
      '<input id="new-grpmap-from" type="text" class="txt" placeholder="原缩写如 FlagIP" style="flex:1">' +
      '<input id="new-grpmap-to" type="text" class="txt" placeholder="规范名如 IP: Flag" style="flex:1">' +
      btn('adddictgrpmap', '添加', 'primary') +
      '</div><div class="dict-map-list">' +
      grpMapRows +
      '</div></div>' +
      '<div class="dict-sec" style="margin-top:14px"><b>蛋白名规范映射</b>' +
      '<div class="row" style="margin-top:8px">' +
      '<input id="new-prot-from" type="text" class="txt" placeholder="原名如 Actin" style="flex:1">' +
      '<input id="new-prot-to" type="text" class="txt" placeholder="规范名如 β-actin" style="flex:1">' +
      btn('adddictprot', '添加', 'primary') +
      '</div><div class="dict-map-list">' +
      protRows +
      '</div></div>' +
      '<div class="dict-sec" style="margin-top:14px"><b>文件名忽略后缀词（不作为蛋白名）</b>' +
      '<small style="display:block;margin-top:4px;color:var(--muted)">已内置：cut / new / re / repeat / trim / crop / short / long / 裁膜 / 重曝 等，下面可补充你的自定义后缀：</small>' +
      '<div class="dict-pills" style="margin-top:6px">' +
      ((prefs.ignoreTags || []).length
        ? prefs.ignoreTags
            .map(
              (t) =>
                '<span class="dict-pill">' +
                esc(t) +
                '<button data-act="deldictignore:' +
                encodeURIComponent(t) +
                '" title="移除">×</button></span>',
            )
            .join('')
        : '<span style="font-size:12px;color:var(--muted)">暂无自定义忽略词</span>') +
      '</div><div class="row" style="margin-top:8px">' +
      '<input id="new-dict-ignore" type="text" class="txt" placeholder="新增忽略词，如 wash / strip2 / reblot" style="flex:1">' +
      btn('adddictignore', '添加', 'primary') +
      '</div></div>',
    true,
  )
}

function openMarkerPresetDialog(editName = '') {
  const presets = prefs.markerPresets || customPresets
  const activeDefault = resolveDefaultMarkerPreset(presets, prefs.markerPreset)
  const names = Object.keys(presets)
  const rowsHtml = names
    .map((name) => {
      const vals = presets[name] || []
      const encName = encodeURIComponent(name)
      const isDef = name === activeDefault
      const kdaPreview = vals.length ? vals.join(', ') + ' kDa' : '未配置梯带（点击编辑添加）'
      return (
        '<div class="dict-map-row" style="align-items:center;gap:8px">' +
        '<div style="flex:1;min-width:0">' +
        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<b>' + esc(name) + '</b>' +
        (isDef ? '<span class="tag blue">当前默认</span>' : '') +
        '</div>' +
        '<div style="font-size:12px;color:var(--muted);margin-top:2px;word-break:break-all">' +
        esc(kdaPreview) +
        '</div></div>' +
        '<div class="row" style="gap:4px;flex-shrink:0">' +
        (isDef ? '' : btn('setdefmkpreset:' + encName, '设为默认', 'link')) +
        btn('editmkpreset:' + encName, '编辑', 'link') +
        btn('delmkpreset:' + encName, '移除', 'link', '从下拉列表移除该预设', names.length <= 1) +
        '</div></div>'
      )
    })
    .join('')

  const availableCommercial = Object.keys(COMMERCIAL_MARKER_CATALOG).filter(
    (name) => !Object.prototype.hasOwnProperty.call(presets, name),
  )
  const commHtml = availableCommercial.length
    ? '<div class="dict-pills" style="margin-top:6px">' +
      availableCommercial
        .map(
          (name) =>
            '<button type="button" class="outline" data-act="addcommmkpreset:' +
            encodeURIComponent(name) +
            '" title="' +
            esc(COMMERCIAL_MARKER_CATALOG[name].join(', ') + ' kDa') +
            '">+ ' +
            esc(name) +
            '</button>',
        )
        .join('') +
      '</div>'
    : '<div style="font-size:12px;color:var(--muted);margin-top:6px">内置商品化 Marker 目录已全部加入当前列表。</div>'

  const editing = editName && Object.prototype.hasOwnProperty.call(presets, editName) ? editName : ''
  const editVals = editing ? (presets[editing] || []).join(', ') : ''
  dialog(
    'Marker 预设管理（商品化与自定义梯带）',
    '<div class="dict-sec">' +
      '<div class="lineup"><b>当前可用 Marker 预设（换图与下次打开均保持默认）</b>' +
      btn('resetmkpresets', '恢复默认列表', 'link') +
      '</div>' +
      '<div class="dict-map-list" style="margin-top:8px;max-height:220px;overflow:auto">' +
      rowsHtml +
      '</div></div>' +
      '<div class="dict-sec" style="margin-top:14px">' +
      '<b>一键添加常见商品化 Marker</b>' +
      commHtml +
      '</div>' +
      '<div class="dict-sec" style="margin-top:14px">' +
      '<b>' + (editing ? '编辑预设：' + esc(editing) : '新建自定义 Marker 预设') + '</b>' +
      '<input id="mk-preset-orig" type="hidden" value="' + esc(editing) + '">' +
      '<div class="row" style="margin-top:8px;gap:8px">' +
      '<input id="mk-preset-name" type="text" class="txt" placeholder="预设名称，如 Thermo 26619 / 实验室自配" value="' + esc(editing) + '" style="flex:1">' +
      '</div>' +
      '<div class="row" style="margin-top:8px;gap:8px">' +
      '<input id="mk-preset-kdas" type="text" class="txt" placeholder="梯带 kDa（逗号或空格分隔，自动降序去重），如 250, 150, 100, 75, 50, 37, 25, 20, 15, 10" value="' + esc(editVals) + '" style="flex:1">' +
      btn('savemkpreset', editing ? '保存修改' : '保存并设为默认', 'primary') +
      '</div>' +
      '<small style="display:block;margin-top:6px;color:var(--muted)">提示：可在下方新建实验室常用或自配梯度，也可直接点「编辑」修改任意已有预设的 kDa 列表。</small>' +
      '</div>',
    true,
  )
}

function repairTruncatedSourceFolder(panel = s) {
  if (!panel) return ''
  const pFiles = files.filter((f) => panel.fileIds?.includes(f.id))
  const full = guessFolderName(pFiles)
  if (
    full &&
    (!panel.sourceFolder ||
      (full.length > panel.sourceFolder.length && full.startsWith(panel.sourceFolder)))
  ) {
    panel.sourceFolder = full
  }
  return panel.sourceFolder || ''
}

function defaultExportBase(panel = s) {
  const src = sanitizeFilePart(repairTruncatedSourceFolder(panel))
  const letCh = panel?.letter || 'A'
  const pName = sanitizeFilePart(panel?.name || 'Panel_' + letCh) || 'Panel_' + letCh
  if (src) {
    if (panels.length <= 1) return src
    const suffix = 'Panel' + letCh
    if (new RegExp('(?:^|[_-])' + suffix + '$', 'i').test(src)) return src
    return src + '_' + suffix
  }
  return pName
}

function exportsDialog() {
  const dpi = Math.floor((Math.min(...s.rows.map((r) => r.box.w)) * 25.4) / s.width)
  const nonEmptyPanels = panels.filter((p) => p.rows.length > 0)
  const activePrefix = exportCustomPrefix || defaultExportBase(s)

  const renderTiles = (title, gridCls, items) =>
    '<div class="exp-grp" style="margin-bottom:10px"><div class="exp-grp-title" style="margin-bottom:5px">' +
    title +
    '</div><div class="' +
    gridCls +
    '">' +
    items
      .map(([act, t, d, tip]) =>
        btn(
          act,
          '<b>' + t + '</b><small>' + d + '</small>',
          'exp-tile',
          tip || t + ' — ' + d,
        ),
      )
      .join('') +
    '</div></div>'

  const grp1 = [
    ['write:svg', 'SVG 矢量', 'AI 可编辑' + (exportTransparent ? '·透明' : ''), 'xlink:href 内嵌条带，Illustrator 直接打开不丢图'],
    ['write:panelpdf', 'Panel PDF', '1:1 矢量成图', '1:1 物理尺寸，无损条带 + 矢量标注'],
    ['write:tiff', 'TIFF ' + exportDpi, '顶刊无损位图', 'Nature / Cell / Science 投稿标准 RGB 无损 TIFF'],
    ['write:png', 'PNG ' + exportDpi, '高清预览' + (exportTransparent ? '·透明' : ''), '适合组会汇报、论文初稿与快速预览'],
  ]
  const grp2 = [
    ['write:pptx', 'PPTX 单页', '可编辑文字/图条', '独立图片、可编辑文字与线条'],
    ...(nonEmptyPanels.length > 1
      ? [['write:pptxall', 'PPTX 全套 (' + nonEmptyPanels.length + ')', '多 Panel 合并', '每个 Panel 独立一页，适合组会汇报']]
      : []),
    ['write:psd', 'Photoshop (.psd)', '300 DPI 分层可编辑', '独立背景、分组条带图层、线条边框与可编辑 PS 文字图层（PS 首次打开提示更新文本图层时点「更新」即可）'],
    ['write:pdfnature', 'Nature Source Data', '左右对照合规版', '左侧完整组图 + 右侧同序膜区 Merge（蛋白名 + 贴边 kDa 刻度 + 红框）'],
    ['write:subzip', '投稿一键包 ZIP', 'SVG+PDF+Source', 'SVG + Panel PDF + Nature Source Data PDF + Methods 规范文本'],
  ]
  const grp3 = [
    ['write:labreport', '实验简报 PDF', '详情+抗体+成图', '上方结构化实验详情与抗体清单，下方高清 Panel'],
    ['write:quantcsv', '灰度定量 CSV', '可导 Prism', '含各泳道去背 IntDen、内参比值与 Fold Change'],
    ['write:pdf', '全画幅归档 PDF', '未裁剪+SHA256', '逐张未旋转完整原图、逆映射红框与 SHA-256 校验'],
    ['write:bundle', '完整归档包 ZIP', '全格式+工程', '包含以上全部格式、组会简报与 .gel.json 工程'],
    ['save', '工程 .gel.json', '仅保存参数', '保存当前全部 Panel 排版与裁剪参数，清除未保存提醒'],
  ]

  const fsaSupported = typeof window.showDirectoryPicker === 'function'
  const srcDirHandle = panelDirHandles.get(s.id) || importedDirHandle
  const destPathStr = exportDirHandle
    ? esc(exportDirHandle.name) + (exportUseSubfolder ? '/GelFig_Export/' : '/')
    : '默认下载目录'
  const noMarkerRows = s.rows.filter((r) => !getRowVisibleTicks(r).length)
  const pfHtml =
    (dpi >= 300
      ? '<span class="pf-ok">✓ ' + dpi + ' ppi</span>'
      : '<span class="pf-warn">! ' + dpi + ' ppi</span>') +
    (noMarkerRows.length === 0
      ? '<span class="pf-ok">✓ ' + s.rows.length + '/' + s.rows.length + ' Marker</span>'
      : '<span class="pf-warn">! 缺 ' + noMarkerRows.length + ' 行 Marker</span>') +
    '<span class="muted" style="margin-left:auto">目录：<b>' +
    destPathStr +
    '</b></span>' +
    (fsaSupported && srcDirHandle && exportDirHandle === srcDirHandle
      ? '<span class="pf-ok" style="font-size:11px">✓ 原图目录</span>'
      : fsaSupported && srcDirHandle
        ? btn('usesrcdir', '一键用原图目录', 'outline sm', '直接保存到原图所在文件夹：' + srcDirHandle.name)
        : fsaSupported && s.sourceFolder
          ? btn(
              'usesrcdir',
              '绑定原图目录',
              'outline sm',
              '定位并绑定原图文件夹「' + s.sourceFolder + '」一次，之后即可一键直达',
            )
          : '') +
    (fsaSupported
      ? btn(
          'pickexportdir',
          exportDirHandle ? '换目录' : '选目录',
          'outline',
          srcDirHandle
            ? '选择导出目录（默认直接定位到原图文件夹：' + srcDirHandle.name + '）'
            : '选择导出保存目录',
        )
      : '')

  const prefixBarHtml =
    '<div class="exp-prefix-row">' +
    '<span class="muted">文件名前缀</span>' +
    '<input id="export-file-prefix" type="text" class="txt" value="' +
    esc(activePrefix) +
    '" placeholder="输入导出文件名前缀">' +
    (s.sourceFolder
      ? btn('expprefix:folder', '源文件夹名', 'outline sm', '按源文件夹自动命名（单 Panel 不带 PanelA，多 Panel 自动加后缀）')
      : '') +
    btn('expprefix:panel', 'Panel 名', 'outline sm', '使用当前 Panel 名称作为前缀') +
    '</div>'

  dialog(
    '导出 ' + esc(s.name),
    '<div class="exp-top-bar">' +
      pfHtml +
      '</div>' +
      prefixBarHtml +
      renderTiles('发表成图', 'exp-grid-4', grp1) +
      renderTiles('汇报与投稿', 'exp-grid-3', grp2) +
      renderTiles('记录、定量与归档', 'exp-grid-3', grp3) +
      '<div id="exp-hover-tip" class="exp-hover-tip">将鼠标悬停在上方任意格式卡片上，可即时查看详细用途与规格说明</div>' +
      '<div class="exp-opt-row">' +
      '<label class="row" style="gap:5px">分辨率 <select id="export-dpi-sel" class="txt" style="height:26px;padding:0 6px;width:auto">' +
      '<option value="300"' + (exportDpi === 300 ? ' selected' : '') + '>300 DPI</option>' +
      '<option value="600"' + (exportDpi === 600 ? ' selected' : '') + '>600 DPI</option>' +
      '</select></label>' +
      '<label class="dotsync-lbl" style="font-size:12px"><input type="checkbox" id="toggle-export-transparent" ' +
      (exportTransparent ? 'checked' : '') +
      '> 透明背景</label>' +
      '<label class="row" style="gap:5px">图号 <input id="nature-fig-label" type="text" class="txt" style="height:26px;width:84px" placeholder="如 Fig. 1a" value="' +
      esc(natureFigureLabel) +
      '"></label>' +
      '<label class="row" style="gap:5px">工程范围 <select id="export-proj-scope" class="txt" style="height:26px;padding:0 6px;width:auto">' +
      '<option value="current"' + (exportProjectScope === 'current' ? ' selected' : '') + '>仅当前 Panel（推荐）</option>' +
      '<option value="all"' + (exportProjectScope === 'all' ? ' selected' : '') + '>全部 Panel</option>' +
      '</select></label>' +
      '</div>' +
      '<details class="exp-adv"><summary>高级选项与 Methods 英文片段（已自动记住上次偏好）</summary>' +
      '<div class="exp-adv-body">' +
      (exportDirHandle
        ? '<label class="dotsync-lbl" style="font-size:12px"><input type="checkbox" id="toggle-use-subfolder" ' +
          (exportUseSubfolder ? 'checked' : '') +
          '> 在所选目录内自动创建 <b>GelFig_Export/</b> 子文件夹</label>'
        : '') +
      '<label class="dotsync-lbl" style="font-size:12px"><input type="checkbox" id="toggle-cosave-json" ' +
      (exportCoSaveJson ? 'checked' : '') +
      '> 导出任意格式时同时保存工程文件 (.gel.json)</label>' +
      '<label class="dotsync-lbl" style="font-size:12px;padding-left:18px;color:var(--muted)"><input type="checkbox" id="toggle-overwrite-json" ' +
      (exportOverwriteJson ? 'checked' : '') +
      '> 同名 .gel.json 自动覆盖（取消则按时间戳新建）</label>' +
      '<div style="font-size:11px;color:var(--g);padding-left:18px;line-height:1.45">提示：未指定导出目录时，工程内容无改动会自动跳过重复 .gel.json；上方选择固定导出目录可真正原地覆盖并彻底避免浏览器拦截多文件下载。</div>' +
      '<label class="dotsync-lbl" style="font-size:12px"><input type="checkbox" id="toggle-nature-exp" ' +
      (natureShowExposure ? 'checked' : '') +
      '> Nature Source Data 显示曝光时间与调平角度</label>' +
      '<label class="dotsync-lbl" style="font-size:12px"><input type="checkbox" id="toggle-nature-app" ' +
      (natureIncludeAppendix ? 'checked' : '') +
      '> Nature Source Data 末尾附带未裁剪全画幅归档页</label>' +
      '<div class="lineup" style="margin-top:4px"><span class="muted" style="font-size:11px">Methods / Figure Legend 英文片段</span>' +
      btn('copymethods', '一键复制', 'link') +
      '</div><pre class="methods-pre" style="max-height:92px">' +
      esc(methodsSummaryText(panels, antibodies)) +
      '</pre></div></details>',
    true,
  )
  const tipEl = $('#exp-hover-tip')
  if (tipEl) {
    const defaultTip = '将鼠标悬停在上方任意格式卡片上，可即时查看详细用途与规格说明'
    for (const tile of $$('#dialog .exp-tile, dialog .exp-tile')) {
      tile.addEventListener('mouseenter', () => {
        const tName = tile.querySelector('b')?.textContent || ''
        const detail = tile.getAttribute('title') || ''
        tipEl.innerHTML = '<b>' + esc(tName) + '：</b>' + esc(detail)
      })
      tile.addEventListener('mouseleave', () => {
        tipEl.textContent = defaultTip
      })
    }
  }
}

async function buildQuantCsvString() {
  if (!s.rows.every((r) => quantResults.has(r.id))) {
    await recomputePanelQuant()
  }
  const refRes = s.quantRefRowId ? quantResults.get(s.quantRefRowId) : null
  const foldIdx = Math.max(0, Math.min(s.count - 1, Number(s.quantFoldLane) || 0))
  const headerCols = ['Group', 'Protein', 'Metric', ...Array.from({ length: s.count }, (_, i) => 'Lane_' + (i + 1))]
  const lines = [headerCols.join(',')]
  for (const r of s.rows) {
    const res = quantResults.get(r.id)
    if (!res) continue
    const ratios = res.lanes.map((ln, idx) =>
      refRes && refRes.lanes[idx] && refRes.lanes[idx].intDen > 1e-6
        ? ln.intDen / refRes.lanes[idx].intDen
        : ln.intDen,
    )
    const base = ratios[foldIdx] > 1e-6 ? ratios[foldIdx] : Math.max(...ratios, 1)
    const folds = ratios.map((v) => (base > 1e-6 ? v / base : 0))
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"'
    lines.push([q(r.group), q(r.label), 'IntDen_RawBgSub', ...res.lanes.map((l) => l.intDen.toFixed(1))].join(','))
    if (refRes) {
      lines.push([q(r.group), q(r.label), 'Norm_TargetOverRef', ...ratios.map((v) => v.toFixed(4))].join(','))
    }
    lines.push([q(r.group), q(r.label), 'FoldChange_L' + (foldIdx + 1), ...folds.map((v) => v.toFixed(3))].join(','))
  }
  return '\uFEFF' + lines.join('\n')
}

async function write(kind) {
  toast('正在准备导出…')
  const base = sanitizeFilePart(exportCustomPrefix || defaultExportBase(s)) || 'GelFig'
  const sc = scene(s, cache)
  let direct = false
  const jsonStamp = () => {
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    return (
      d.getFullYear() +
      pad(d.getMonth() + 1) +
      pad(d.getDate()) +
      '-' +
      pad(d.getHours()) +
      pad(d.getMinutes()) +
      pad(d.getSeconds())
    )
  }
  const quickHash = (str) => {
    let h = 2166136261
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    return (h >>> 0).toString(16) + ':' + str.length
  }
  let coSaveState = 'none'
  const coSave = async () => {
    if (exportCoSaveJson && kind !== 'bundle') {
      const jsonStr = project(exportProjectScope)
      const fp = quickHash(jsonStr)
      if (!exportDirHandle && exportOverwriteJson && fp === lastExportedProjectHash) {
        coSaveState = 'skipped'
        hasUnsavedChanges = false
        return
      }
      if (!exportDirHandle) {
        await new Promise((res) => setTimeout(res, 350))
      }
      const jsonName = exportOverwriteJson ? base + '.gel.json' : base + '_' + jsonStamp() + '.gel.json'
      await save(new Blob([jsonStr], { type: 'application/json' }), jsonName)
      lastExportedProjectHash = fp
      coSaveState = 'saved'
      hasUnsavedChanges = false
    }
  }
  const dirLabel = exportDirHandle
    ? exportDirHandle.name + (exportUseSubfolder ? '/GelFig_Export/' : '/')
    : 'GelFig_Export/'
  const doneMsg = (label) => {
    const text =
      (direct ? '已保存至 ' + dirLabel + '：' : '已下载：') +
      label +
      (coSaveState === 'saved'
        ? '（含 .gel.json 工程）'
        : coSaveState === 'skipped'
          ? '（工程无变更，已跳过重复 .gel.json）'
          : '')
    const actions = []
    if (lastExportArtifact?.previewable && lastExportArtifact?.url) {
      actions.push({ act: 'previewlastexport', label: '新标签预览' })
    }
    if (lastExportArtifact?.name) {
      actions.push({ act: 'copylastexportname', label: '复制文件名' })
    }
    return actions.length ? { text, actions } : text
  }

  if (kind === 'quantcsv') {
    const csvStr = await buildQuantCsvString()
    direct = await save(new Blob([csvStr], { type: 'text/csv;charset=utf-8' }), base + '-Densitometry.csv')
    await coSave()
    return doneMsg('灰度定量 CSV')
  }
  if (kind === 'pdfnature') {
    direct = await save(
      await sourcesNature(s, sc, get, load, toast, {
        includeAppendix: natureIncludeAppendix,
        showExposure: natureShowExposure,
        figureLabel: natureFigureLabel,
      }),
      base + '-SourceData-Nature.pdf',
    )
    await coSave()
    return doneMsg('Nature 推荐对照版 Source Data PDF')
  }
  if (kind === 'labreport') {
    direct = await save(await labReportPdf(s, sc, antibodies), base + '-LabReport.pdf')
    await coSave()
    return doneMsg('组会简报 PDF')
  }
  if (kind === 'subzip') {
    direct = await save(await submissionZip(s, sc, get, load, antibodies, toast), base + '-Submission.zip')
    await coSave()
    return doneMsg('投稿打包 ZIP')
  }
  if (kind === 'pptxall') {
    const items = panels
      .filter((p) => p.rows.length > 0)
      .map((p) => ({ name: p.name, sc: scene(p, cache) }))
    direct = await save(await powerpointMulti(items), 'GelFig-All-Panels.pptx')
    await coSave()
    return doneMsg('多 Panel PPTX')
  }
  if (kind === 'psd') {
    direct = await save(
      await panelPsd(sc, { dpi: 300, transparent: exportTransparent }),
      base + '.psd',
    )
    await coSave()
    return doneMsg('分层 Photoshop (.psd)')
  }
  const parts = {}
  if (kind === 'svg' || kind === 'bundle')
    parts[base + '.svg'] = new Blob([svg(sc, -1, { transparent: exportTransparent })], { type: 'image/svg+xml' })
  if (kind === 'panelpdf' || kind === 'bundle') parts[base + '.pdf'] = await panelPdf(sc)
  if (kind === 'pptx' || kind === 'bundle') parts[base + '.pptx'] = await powerpoint(sc)
  if (kind === 'png' || kind === 'bundle')
    parts[base + '-' + exportDpi + 'dpi.png'] = await panelPng(sc, exportDpi, { transparent: exportTransparent })
  if (kind === 'tiff')
    parts[base + '-' + exportDpi + 'dpi.tif'] = await panelTiff(sc, exportDpi)
  if (kind === 'pdf') parts[base + '-sources-fullframe.pdf'] = await sources(s, get, load, toast)
  if (kind === 'bundle') {
    parts[base + '-SourceData-Nature.pdf'] = await sourcesNature(s, sc, get, load, toast, {
      includeAppendix: true,
      showExposure: natureShowExposure,
      figureLabel: natureFigureLabel,
    })
    parts[base + '-LabReport.pdf'] = await labReportPdf(s, sc, antibodies)
    const content = {
      'GelFig-Project.gel.json': strToU8(project()),
      'Methods-And-Antibodies.txt': strToU8(methodsSummaryText(panels, antibodies)),
      'Antibodies-Table.txt': strToU8(methodsAntibodyText(panels, antibodies)),
    }
    for (const [name, b] of Object.entries(parts))
      content[name] = new Uint8Array(await b.arrayBuffer())
    direct = await save(
      new Blob([zipSync(content, { level: 0 })], { type: 'application/zip' }),
      'GelFig-' + base + '.zip',
    )
    return doneMsg('完整归档包 ZIP')
  }
  direct = await save(Object.values(parts)[0], Object.keys(parts)[0])
  await coSave()
  return doneMsg(Object.keys(parts)[0])
}

function run(action) {
  const sep = action.indexOf(':')
  const a = sep >= 0 ? action.slice(0, sep) : action
  const v = sep >= 0 ? action.slice(sep + 1) : ''
  const i = Number(v)
  const nonBlocking = new Set([
    'page0', 'page1', 'page2', 'page3', 'page4', 'page5',
    'libfilter', 'libtoggle', 'libtoggleall', 'libtrash', 'libuntrash', 'libuntrashall',
    'cropzoom', 'cropzoomreset', 'togglewheelzoom', 'toggleexpand', 'reestlanes',
    'qtoggleskip', 'qroilocksize',
    'theme', 'openGuide', 'openChangelog', 'openFeedback', 'close',
  ])
  if (busy && !nonBlocking.has(a)) return
  if (a === 'folder') {
    if (location.protocol !== 'file:' && typeof window.showDirectoryPicker === 'function') {
      return task(pickFolderWithFSA)
    }
    return $('#folder').click()
  }
  if (a === 'files') return $('#files').click()
  if (a === 'copypng') {
    return task(async () => {
      const sc = scene(s, cache)
      const blob = await panelPng(sc, 300)
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
          return '已复制 300 DPI 高清组图到剪贴板，可直接粘贴到 PPT / Word'
        } catch {}
      }
      await save(blob, (s.name || 'Panel') + '-300dpi.png')
      return '当前环境不支持剪贴板写图，已改为保存 300 DPI PNG'
    })
  }
  if (a === 'theme') return document.body.classList.toggle('dark')
  if (a === 'close') return $('dialog').close()
  if (a === 'openDict') return openDictDialog()
  if (a === 'openLabNotes') return openLabNotesDialog()
  if (a === 'openAb') return openAntibodyDialog()
  if (a === 'renamepanel') return openPanelManageDialog()
  if (a === 'fillpanelname') {
    const inp = $('#edit-panel-name')
    const letInp = $('#edit-panel-letter')
    const letCh = ((letInp && letInp.value.trim()) || s.letter || 'A').slice(0, 4)
    const fullFolder = getPanelFullFolderName()
    if (inp) {
      if (v === 'short') inp.value = 'Panel ' + letCh
      else if (v === 'full' && fullFolder) inp.value = fullFolder
      else if (v === 'combo' && fullFolder) inp.value = 'Panel ' + letCh + ' · ' + fullFolder
      inp.focus()
      inp.setSelectionRange(inp.value.length, inp.value.length)
    }
    return
  }

  if (a === 'copymethods') {
    const txt = methodsSummaryText(panels, antibodies)
    navigator.clipboard?.writeText(txt).then(
      () => toast('已复制英文 Methods / Figure Legend 规范片段'),
      () => toast('复制失败，请手动选中复制'),
    )
    return
  }

  if (a === 'commitKeepSingle' && draft) {
    if ($('#dual-band-skip-future')?.checked) rememberDualBandSkip(draft.label)
    $('dialog').close()
    draft.skipSplitPrompt = true
    return task(commit)
  }
  if (a === 'commitMarkNonspecific' && draft) {
    if ($('#dual-band-skip-future')?.checked) rememberDualBandSkip(draft.label)
    const detList = draft.detectedBands?.bands || []
    if (detList.length >= 2) {
      // Mark the weaker (or lower) secondary band with a publication-standard "*" note
      const sortedByScore = [...detList].sort((x, y) => (Number(x.score) || 0) - (Number(y.score) || 0))
      const nsBand = sortedByScore[0] || detList[detList.length - 1]
      if (!Array.isArray(draft.notes)) draft.notes = []
      draft.notes.push({ text: '*', t: nsBand.t, side: 'right', color: '#000000' })
    }
    $('dialog').close()
    draft.skipSplitPrompt = true
    return task(commit)
  }
  if (a === 'commitWithSplit' && draft) {
    const detList = draft.detectedBands?.bands || []
    const entered = detList.map((_, idx) => String($('#dual-band-inp-' + idx)?.value ?? '').trim())
    if (detList.length && !entered.some(Boolean)) {
      toast('请先填写至少一条子条带名称，或点击「保持单标签添加」')
      return
    }
    const shouldRemember = Boolean($('#dual-band-remember')?.checked)
    $('dialog').close()
    if (detList.length) {
      draft.bands = detList
        .map((b, idx) => ({
          id: 'b-' + idx + '-' + Date.now(),
          name: entered[idx] || '',
          kda: b.estKDa || null,
          marker: 'tick',
          t: b.t,
        }))
        .filter((b) => b.name)
      if (shouldRemember && draft.bands.length >= 2) {
        rememberDualBandNames(draft.label, draft.bands.map((b) => b.name))
      }
      const kdas = draft.bands.map((b) => b.kda).filter(Boolean)
      if (kdas.length) draft.targetKDaText = kdas.join(', ')
    }
    draft.skipSplitPrompt = true
    return task(commit)
  }

  if (a === 'stepcount' && draft) {
    const delta = Number(v) || 0
    const next = Math.max(1, Math.min(30, (draft.count || s.count) + delta))
    if (next === draft.count) return
    draft._userEditedCount = true
    if (s.rows.length) {
      saveState()
      setPanelLaneCount(next)
    } else {
      draft.count = next
    }
    render()
    return
  }
  if (a === 'togglesyntaxpop') {
    if (syntaxPopOpen) {
      closeSyntaxPopover()
    } else {
      openSyntaxPopover()
    }
    return
  }
  if (a === 'dismissMemHint') {
    memHintDismissed = true
    refreshAsideOnly()
    return
  }
  if (a === 'syncabname') {
    if (v === 'draft' && draft?.antibodyId) {
      const ab = antibodies.find((x) => x.id === draft.antibodyId)
      if (ab?.protein) {
        draft.label = ab.protein
        refreshAsideOnly()
        toast('已同步蛋白名为 ' + ab.protein)
      }
    } else if (v === 'row') {
      const r = s.rows[selectedIndex()]
      const ab = r?.antibodyId ? antibodies.find((x) => x.id === r.antibodyId) : null
      if (r && ab?.protein) {
        saveState()
        r.label = ab.protein
        saveAutosave()
        render()
        toast('已同步蛋白名为 ' + ab.protein)
      }
    }
    return
  }
  if (a === 'compareExp') {
    if (!draft) return
    return task(openExposureCompareDialog)
  }
  if (a === 'pickCompareExp') {
    $('dialog').close()
    if (!draft) return
    return task(() => switchDraftExposure(Number(v)))
  }
  if (a === 'jumpAdjust') {
    scrollAsideToTool('adjust')
    return
  }
  if (a === 'togglequantchart') {
    quantChartOpen = !quantChartOpen
    render()
    return
  }
  if (a === 'togglequantload') {
    quantLoadOpen = !quantLoadOpen
    render()
    return
  }
  if (a === 'swapquantorder') {
    quantCardsOrder = quantCardsOrder === 'load-first' ? 'chart-first' : 'load-first'
    try { localStorage.setItem('gelfig_quant_order', quantCardsOrder) } catch {}
    render()
    return
  }
  if (a === 'qtoggleexcl') {
    const idx = Number(v)
    if (!Number.isInteger(idx) || idx < 0 || idx >= s.count) return
    const cur = new Set(Array.isArray(s.quantExcludedLanes) ? s.quantExcludedLanes : [])
    if (cur.has(idx)) cur.delete(idx)
    else cur.add(idx)
    s.quantExcludedLanes = Array.from(cur).sort((x, y) => x - y)
    saveAutosave()
    render()
    return
  }
  if (a === 'qshowall' || a === 'qshownone') {
    const flag = a === 'qshowall'
    saveState()
    for (const r of s.rows) r.showQuant = flag
    saveAutosave()
    render()
    return
  }
  if (a === 'copycondtable') {
    const conds = s.conditions || []
    const rows = [
      ['行名', ...Array.from({ length: s.count }, (_, idx) => 'Lane ' + (idx + 1))],
      ...conds.map((c) => [
        richTextPlain(c.title || ''),
        ...Array.from({ length: s.count }, (_, idx) => richTextPlain((c.cells || [])[idx] || '')),
      ]),
    ]
    copyTableMatrix(rows, '已复制泳道表头条件（支持 Excel / Prism 与 Word / PPT 表格粘贴）')
    return
  }
  if (a === 'copyarchtable') {
    const filtered = archiveSelectedIds.size
      ? archiveCache.filter((e) => archiveSelectedIds.has(e.id))
      : getFilteredArchiveEntries()
    if (!filtered.length) return toast('当前筛选结果为空')
    const rows = [
      ['课题', '板块', '状态', '日期', '标题', '细胞系', '蛋白', '核心结论', '备注'],
      ...filtered.map((e) => [
        e.project || '',
        e.section || '',
        e.status || '',
        e.date || '',
        e.title || '',
        e.cellLine || '',
        Array.isArray(e.proteins) ? e.proteins.join(', ') : '',
        e.conclusion || '',
        e.notes || '',
      ]),
    ]
    copyTableMatrix(rows, '已复制 ' + filtered.length + ' 条 WB 归档记录（支持 Excel 与 Word / PPT 表格粘贴）')
    return
  }
  if (a === 'copyquanttable') {
    const tbl = document.querySelector('table[data-col-tbl="quant-main"]')
    if (!tbl) return
    const rows = Array.from(tbl.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.children).map((c) => String(c.textContent || '').replace(/\s+/g, ' ').trim()),
    )
    copyTableMatrix(rows, '已复制灰度定量表（支持 Excel / Prism 与 Word / PPT 表格粘贴）')
    return
  }
  if (a === 'copyabtable') {
    const cols = abCols.map((c) => c.key)
    const head = abCols.map((c) => c.label)
    const rows = [
      head,
      ...antibodies.map((ab) => cols.map((k) => String(ab[k] ?? ''))),
    ]
    copyTableMatrix(rows, '已复制 ' + antibodies.length + ' 条抗体记录（支持 Excel 与 Word / PPT 表格粘贴）')
    return
  }
  if (a === 'addabcol') {
    const label = prompt('输入新列名（例如：批号 / 克隆号 / 稀释液 / 购入日期）：')
    if (!label || !label.trim()) return
    const clean = label.trim()
    if (abCols.some((c) => c.label === clean)) return toast('已存在同名列「' + clean + '」')
    const key = 'c_' + Date.now().toString(36)
    abCols.push({ key, label: clean, ph: clean, w: 96 })
    saveAbCols()
    openAntibodyDialog()
    toast('已新增列「' + clean + '」')
    return
  }
  if (a === 'abrenamecol') {
    const col = abCols.find((c) => c.key === v)
    if (!col) return
    const next = prompt('修改列名称：', col.label)
    if (!next || !next.trim() || next.trim() === col.label) return
    col.label = next.trim()
    col.ph = col.label.replace(/\*$/, '')
    saveAbCols()
    openAntibodyDialog()
    toast('已重命名为「' + col.label + '」')
    return
  }
  if (a === 'abdelcol') {
    const idx = abCols.findIndex((c) => c.key === v)
    if (idx < 0 || abCols[idx].required) return
    const col = abCols[idx]
    if (!confirm('确定隐藏/删除列「' + col.label + '」吗？（已有数据仍保留在记录中，随时可导出 JSON 查看）')) return
    abCols.splice(idx, 1)
    saveAbCols()
    openAntibodyDialog()
    toast('已删除列「' + col.label + '」')
    return
  }
  if (a === 'archOpenBca') {
    const e = archiveCache.find((x) => x.id === v)
    if (!e || !e.bcaSnapshot) return '该归档未关联 BCA 记录'
    $('dialog')?.close()
    openBcaRecordFromSnapshot(e.bcaSnapshot)
    mode = 5
    render()
    return '已在 BCA 定量中打开关联记录'
  }
  if (a === 'copyloadtable') {
    const curRow = s.rows.find((x) => x.id === quantRowId) || s.rows[0]
    const refRes = s.quantRefRowId ? quantResults.get(s.quantRefRowId) : null
    const loadSrcRes = refRes || (curRow ? quantResults.get(curRow.id) : null)
    if (!loadSrcRes) return
    const intDens = loadSrcRes.lanes.map((l) => l.intDen)
    const pos = intDens.filter((x) => x > 0).sort((x, y) => x - y)
    const med = pos.length ? pos[Math.floor(pos.length / 2)] : 0
    const startVols = (s.quantStartVols || []).map((vv) => (Number.isFinite(vv) && vv > 0 ? vv : quantLoadVol))
    const vols = computeLoadingAdjust(intDens, startVols, quantLoadVol)
    const rows = [
      ['Lane', '当前上样(μL)', '相对强度', '建议上样(μL)'],
      ...intDens.map((val, idx) => [
        'Lane ' + (idx + 1),
        String(startVols[idx] ?? quantLoadVol),
        med > 0 ? (val / med).toFixed(2) : '0.00',
        vols[idx] != null ? vols[idx].toFixed(1) : '',
      ]),
    ]
    copyTableMatrix(rows, '已复制上样量调齐表（支持 Excel 与 Word / PPT 表格粘贴）')
    return
  }
  if (a === 'saveInlineCellLine') {
    const val = ($('#inline-cellline-inp')?.value || '').trim()
    const pos = $('#inline-cellline-pos')?.value || s.cellLinePos || 'top'
    const sz = Number($('#inline-cellline-size')?.value || 0)
    const bold = $('#inline-cellline-bold')?.checked ?? true
    const italic = $('#inline-cellline-italic')?.checked ?? false
    $('dialog').close()
    saveState()
    s.cellLine = val
    s.cellLinePos = pos
    s.cellLineSize = Number.isFinite(sz) && sz >= 0 ? sz : 0
    s.cellLineBold = bold
    s.cellLineItalic = italic
    if (s.labNotes) s.labNotes.cellLine = val
    saveAutosave()
    render()
    toast('已更新细胞系标题并同步')
    return
  }
  if (a === 'saveInlineCond') {
    const [rStr, cStr] = v.split(':')
    const rIdx = Number(rStr)
    const cIdx = Number(cStr)
    const cond = s.conditions[rIdx]
    const val = $('#inline-cond-inp')?.value ?? ''
    const col = $('#inline-cond-color')?.value || ''
    const ang = Number($('#inline-cond-angle')?.value)
    $('dialog').close()
    if (!cond) return
    saveState()
    if (cIdx < 0) {
      cond.title = val
      cond.titleColor = col === '#000000' ? '' : col
    } else {
      const oldVal = cond.cells[cIdx] || ''
      if (!Array.isArray(cond.colors)) cond.colors = []
      const cleanCol = col === '#000000' ? '' : col
      if (cond.merge && oldVal) {
        let start = cIdx
        let end = cIdx
        while (start > 0 && cond.cells[start - 1] === oldVal) start--
        while (end < s.count - 1 && cond.cells[end + 1] === oldVal) end++
        for (let ci = start; ci <= end; ci++) {
          cond.cells[ci] = val
          cond.colors[ci] = cleanCol
        }
      } else {
        cond.cells[cIdx] = val
        cond.colors[cIdx] = cleanCol
      }
      if ([0, 45, 90].includes(ang)) cond.angle = ang
    }
    saveAutosave()
    render()
    toast('已同步更新泳道表头')
    return
  }
  if (a === 'saveInlineKda') {
    const rowIdx = Number(v)
    const r = s.rows[rowIdx]
    if (r && Array.isArray(r.markers)) {
      saveState()
      for (const mk of r.markers) {
        const cf = document.querySelector('[data-ikda-cf="' + mk.id + '"]')
        const vl = document.querySelector('[data-ikda-val="' + mk.id + '"]')
        if (vl) {
          const n = Number(vl.value)
          if (Number.isFinite(n) && n > 0) mk.kda = n
        }
        if (cf) mk.confirmed = cf.checked && mk.kda > 0
      }
      saveAutosave()
    }
    $('dialog').close()
    render()
    toast('已更新分子量刻度')
    return
  }
  if (a === 'saveInlineGroup') {
    const oldGrp = decodeURIComponent(v || '')
    const val = ($('#inline-group-inp')?.value || '').trim()
    $('dialog').close()
    if (!val || val === oldGrp) return
    saveState()
    for (const r of s.rows) {
      if ((r.group || '') === oldGrp) r.group = val
    }
    rememberGroup(val)
    saveAutosave()
    render()
    toast('已同步更新分组名称：' + val)
    return
  }
  const syncAllSecBtn = () => {
    const secs = Array.from($$('aside:last-child .section.sec-collapsible[data-sec-key]'))
    const allClosed = secs.length > 0 && secs.every((el) => el.classList.contains('is-collapsed'))
    for (const b of $$('aside:last-child .sec-all-btn')) {
      b.textContent = allClosed ? '全展开' : '全收起'
    }
  }
  if (a === 'togglesec') {
    const key = v
    if (!key) return
    if (collapsedSecs.has(key)) collapsedSecs.delete(key)
    else collapsedSecs.add(key)
    const isCol = collapsedSecs.has(key)
    for (const secEl of $$('.section.sec-collapsible[data-sec-key]')) {
      if (secEl.dataset.secKey === key) secEl.classList.toggle('is-collapsed', isCol)
    }
    syncAllSecBtn()
    return
  }
  if (a === 'toggleallsec') {
    const secs = Array.from($$('aside:last-child .section.sec-collapsible[data-sec-key]'))
    if (!secs.length) return
    const allClosed = secs.every((el) => el.classList.contains('is-collapsed'))
    const nextClosed = !allClosed
    for (const secEl of secs) {
      const k = secEl.dataset.secKey
      if (nextClosed) collapsedSecs.add(k)
      else collapsedSecs.delete(k)
      secEl.classList.toggle('is-collapsed', nextClosed)
    }
    syncAllSecBtn()
    return
  }
  if (a === 'importpreset' && pendingImport) {
    const inp = $('#import-panel-name')
    if (inp) {
      if (v === 'short') inp.value = 'Panel ' + pendingImport.nextLet
      else if (v === 'folder' && pendingImport.folderName) inp.value = pendingImport.folderName
      else if (v === 'both' && pendingImport.folderName) inp.value = 'Panel ' + pendingImport.nextLet + ' · ' + pendingImport.folderName
      inp.focus()
    }
    return
  }
  if (a === 'expprefix') {
    const nextVal = v === 'panel'
      ? sanitizeFilePart(s.name || 'Panel_' + (s.letter || 'A'))
      : defaultExportBase(s)
    exportCustomPrefix = v === 'folder' ? '' : nextVal
    const inp = $('#export-file-prefix')
    if (inp) inp.value = nextVal
    return
  }
  if (a === 'previewlastexport') {
    if (lastExportArtifact?.url) window.open(lastExportArtifact.url, '_blank', 'noopener')
    return
  }
  if (a === 'copylastexportname') {
    if (lastExportArtifact?.name) {
      navigator.clipboard?.writeText(lastExportArtifact.name).then(() => toast('已复制文件名：' + lastExportArtifact.name))
    }
    return
  }
  if (a === 'usesrcdir') {
    const srcHandle = panelDirHandles.get(s.id) || importedDirHandle
    return task(async () => {
      try {
        let targetHandle = srcHandle
        if (!targetHandle) {
          if (typeof window.showDirectoryPicker !== 'function') {
            return toast('当前浏览器不支持直接选择文件夹，建议使用 Chrome / Edge')
          }
          if (s.sourceFolder) toast('请选择原图文件夹「' + s.sourceFolder + '」绑定一次，之后即可一键直达')
          const startIn = exportDirHandle || 'documents'
          try {
            targetHandle = await window.showDirectoryPicker({ id: 'gelfig-export', mode: 'readwrite', startIn })
          } catch (innerErr) {
            if (innerErr?.name === 'AbortError') throw innerErr
            targetHandle = await window.showDirectoryPicker({ id: 'gelfig-export', mode: 'readwrite' })
          }
          importedDirHandle = targetHandle
          persistDirHandle('src', targetHandle)
        } else {
          const perm = typeof targetHandle.requestPermission === 'function'
            ? await targetHandle.requestPermission({ mode: 'readwrite' })
            : 'granted'
          if (perm !== 'granted') return toast('未授予原图目录写入权限')
        }
        exportDirHandle = targetHandle
        panelDirHandles.set(s.id, targetHandle)
        persistDirHandle('panel:' + s.id, targetHandle)
        persistDirHandle('export', exportDirHandle)
        exportsDialog()
        toast('已直接绑定原图目录：' + exportDirHandle.name)
      } catch (err) {
        if (err?.name !== 'AbortError') toast('无法授权原图目录，请点「选目录」手动选择')
      }
    })
  }
  if (a === 'pickexportdir') {
    if (typeof window.showDirectoryPicker !== 'function') {
      return toast('当前浏览器不支持直接选择保存文件夹，建议使用 Chrome / Edge')
    }
    return task(async () => {
      try {
        const startIn = panelDirHandles.get(s.id) || importedDirHandle || exportDirHandle || 'documents'
        try {
          exportDirHandle = await window.showDirectoryPicker({ id: 'gelfig-export', mode: 'readwrite', startIn })
        } catch (innerErr) {
          if (innerErr?.name === 'AbortError') throw innerErr
          exportDirHandle = await window.showDirectoryPicker({ id: 'gelfig-export', mode: 'readwrite' })
        }
        persistDirHandle('export', exportDirHandle)
        exportsDialog()
        toast('已绑定保存目录：' + exportDirHandle.name)
      } catch (err) {
        if (err?.name !== 'AbortError') toast('未授权保存目录')
      }
    })
  }
  if (a === 'openArchive') {
    return task(openArchiveDialog)
  }
  if (a === 'archiveCurrent') {
    if (!s.rows.length) return toast('当前 Panel 还没有已裁剪条带')
    return openArchiveSaveDialog()
  }
  if (a === 'confirmArchiveSave') {
    return task(saveCurrentPanelToArchive)
  }
  if (a === 'archProjFilter') {
    setArchiveProjectFilter(decodeURIComponent(v || 'ALL'))
    archiveSectionFilter = 'ALL'
    archiveSelectedIds.clear()
    return openArchiveDialog(false)
  }
  if (a === 'archSecFilter') {
    archiveSectionFilter = decodeURIComponent(v || 'ALL')
    archiveSelectedIds.clear()
    return openArchiveDialog(false)
  }
  if (a === 'archStatusFilter') {
    archiveStatusFilter = decodeURIComponent(v || 'ALL')
    return openArchiveDialog(false)
  }
  if (a === 'archProtFilter') {
    const target = decodeURIComponent(v || '')
    archiveProteinFilter = archiveProteinFilter === target ? '' : target
    return openArchiveDialog(false)
  }
  if (a === 'archAddProj') {
    const name = prompt('输入新课题名称（例如：课题一 · 炎症小体）：')
    if (!name || !name.trim()) return
    const clean = name.trim()
    if (!archiveTree.some((p) => p.name === clean)) {
      archiveTree = [...archiveTree, { name: clean, sections: ['Fig 1', 'Fig 2', '补充重复', '未分类'] }]
      saveArchiveProjectTree(archiveTree)
    }
    setArchiveProjectFilter(clean)
    archiveSectionFilter = 'ALL'
    return openArchiveDialog(false)
  }
  if (a === 'archAddSec') {
    const projName = archiveProjectFilter !== 'ALL' ? archiveProjectFilter : archiveTree[0]?.name || '默认课题'
    const secName = prompt('在课题「' + projName + '」下新建板块 / Figure（例如：Fig 3 / 机制验证）：')
    if (!secName || !secName.trim()) return
    const clean = secName.trim()
    let projObj = archiveTree.find((p) => p.name === projName)
    if (!projObj) {
      projObj = { name: projName, sections: ['未分类'] }
      archiveTree = [...archiveTree, projObj]
    }
    if (!projObj.sections.includes(clean)) projObj.sections.push(clean)
    saveArchiveProjectTree(archiveTree)
    setArchiveProjectFilter(projName)
    archiveSectionFilter = clean
    return openArchiveDialog(false)
  }
  if (a === 'archMoveSec') {
    const dir = Number(v)
    const projObj = archiveTree.find((p) => p.name === archiveProjectFilter)
    if (!projObj || archiveSectionFilter === 'ALL') return
    const idx = projObj.sections.indexOf(archiveSectionFilter)
    const nextIdx = idx + dir
    if (idx < 0 || nextIdx < 0 || nextIdx >= projObj.sections.length) return
    const [moved] = projObj.sections.splice(idx, 1)
    projObj.sections.splice(nextIdx, 0, moved)
    saveArchiveProjectTree(archiveTree)
    return openArchiveDialog(false)
  }
  if (a === 'archRenameSec') {
    const projObj = archiveTree.find((p) => p.name === archiveProjectFilter)
    if (!projObj || archiveSectionFilter === 'ALL') return
    const oldSec = archiveSectionFilter
    const next = prompt('重命名板块「' + oldSec + '」为：', oldSec)
    if (!next || !next.trim() || next.trim() === oldSec) return
    const clean = next.trim()
    if (projObj.sections.includes(clean)) return toast('该课题下已存在板块「' + clean + '」')
    const idx = projObj.sections.indexOf(oldSec)
    if (idx >= 0) projObj.sections[idx] = clean
    saveArchiveProjectTree(archiveTree)
    archiveSectionFilter = clean
    return task(async () => {
      for (const e of archiveCache) {
        if ((e.project || '默认课题') === archiveProjectFilter && (e.section || '未分类') === oldSec) {
          e.section = clean
          await putArchiveEntry(e)
        }
      }
      await openArchiveDialog(true)
      return '已将板块重命名为「' + clean + '」'
    })
  }
  if (a === 'archDelSec') {
    const projObj = archiveTree.find((p) => p.name === archiveProjectFilter)
    if (!projObj || archiveSectionFilter === 'ALL' || archiveSectionFilter === '未分类') return
    const delSec = archiveSectionFilter
    if (!confirm('确定删除板块「' + delSec + '」吗？该板块下已有归档条目会自动移至「未分类」，不会丢失。')) return
    projObj.sections = projObj.sections.filter((sc) => sc !== delSec)
    if (!projObj.sections.includes('未分类')) projObj.sections.push('未分类')
    saveArchiveProjectTree(archiveTree)
    archiveSectionFilter = 'ALL'
    return task(async () => {
      for (const e of archiveCache) {
        if ((e.project || '默认课题') === archiveProjectFilter && (e.section || '未分类') === delSec) {
          e.section = '未分类'
          await putArchiveEntry(e)
        }
      }
      await openArchiveDialog(true)
      return '已删除板块「' + delSec + '」（条目已移至未分类）'
    })
  }
  if (a === 'archMoveProj') {
    if (archiveProjectFilter === 'ALL') return
    const dir = Number(v) || 0
    const idx = archiveTree.findIndex((p) => p.name === archiveProjectFilter)
    const nextIdx = idx + dir
    if (idx < 0 || nextIdx < 0 || nextIdx >= archiveTree.length) return
    const [moved] = archiveTree.splice(idx, 1)
    archiveTree.splice(nextIdx, 0, moved)
    saveArchiveProjectTree(archiveTree)
    return openArchiveDialog(false)
  }
  if (a === 'archRenameProj') {
    if (archiveProjectFilter === 'ALL') return
    const projObj = archiveTree.find((p) => p.name === archiveProjectFilter)
    if (!projObj) return
    const oldName = projObj.name
    const next = prompt('重命名课题「' + oldName + '」为：', oldName)
    if (!next || !next.trim() || next.trim() === oldName) return
    const clean = next.trim()
    if (archiveTree.some((p) => p.name === clean)) return toast('已存在同名课题「' + clean + '」')
    projObj.name = clean
    saveArchiveProjectTree(archiveTree)
    setArchiveProjectFilter(clean)
    return task(async () => {
      for (const e of archiveCache) {
        if ((e.project || '默认课题') === oldName) {
          e.project = clean
          await putArchiveEntry(e)
        }
      }
      await openArchiveDialog(true)
      return '已将课题重命名为「' + clean + '」'
    })
  }
  if (a === 'archDelProj') {
    if (archiveProjectFilter === 'ALL') return
    if (archiveTree.length <= 1) return toast('至少保留一个课题，如需改名请点击「改名」')
    const delName = archiveProjectFilter
    const remaining = archiveTree.filter((p) => p.name !== delName)
    const fallbackProj = remaining[0].name
    if (!confirm('确定删除课题「' + delName + '」吗？该课题下的归档条目会自动移至「' + fallbackProj + '」，不会丢失。')) return
    archiveTree = remaining
    saveArchiveProjectTree(archiveTree)
    setArchiveProjectFilter('ALL')
    archiveSectionFilter = 'ALL'
    return task(async () => {
      for (const e of archiveCache) {
        if ((e.project || '默认课题') === delName) {
          e.project = fallbackProj
          await putArchiveEntry(e)
        }
      }
      await openArchiveDialog(true)
      return '已删除课题「' + delName + '」（条目已移至「' + fallbackProj + '」）'
    })
  }
  if (a === 'archView') {
    archiveViewMode = v === 'table' ? 'table' : 'grid'
    return openArchiveDialog(false)
  }
  if (a === 'archToggleSel') {
    if (archiveSelectedIds.has(v)) archiveSelectedIds.delete(v)
    else archiveSelectedIds.add(v)
    renderArchiveModalBody()
    return
  }
  if (a === 'archClearSel') {
    archiveSelectedIds.clear()
    renderArchiveModalBody()
    return
  }
  if (a === 'archBatchMove') {
    if (!archiveSelectedIds.size) return toast('请先勾选要移动的记录')
    const targetProj = prompt(
      '输入目标课题名（现有：' + archiveTree.map((p) => p.name).join(' / ') + '）：',
      archiveProjectFilter !== 'ALL' ? archiveProjectFilter : archiveTree[0]?.name || '默认课题',
    )
    if (!targetProj || !targetProj.trim()) return
    const cleanProj = targetProj.trim()
    const projObj = archiveTree.find((p) => p.name === cleanProj)
    const targetSec = prompt(
      '输入目标板块 / Figure（现有：' + (projObj ? projObj.sections.join(' / ') : 'Fig 1 / 未分类') + '）：',
      archiveSectionFilter !== 'ALL' ? archiveSectionFilter : 'Fig 1',
    )
    if (!targetSec || !targetSec.trim()) return
    const cleanSec = targetSec.trim()
    return task(async () => {
      ensureArchiveTreeNode(cleanProj, cleanSec)
      for (const id of archiveSelectedIds) {
        const entry = archiveCache.find((x) => x.id === id)
        if (entry) {
          entry.project = cleanProj
          entry.section = cleanSec
          await putArchiveEntry(entry)
        }
      }
      archiveSelectedIds.clear()
      await openArchiveDialog(true)
      return '已批量归类至「' + cleanProj + ' / ' + cleanSec + '」'
    })
  }
  if (a === 'archExportReportPdf') {
    const selected = archiveSelectedIds.size
      ? archiveCache.filter((e) => archiveSelectedIds.has(e.id))
      : getFilteredArchiveEntries()
    if (!selected.length) return toast('当前没有可导出的归档记录')
    const title =
      (archiveProjectFilter !== 'ALL' ? archiveProjectFilter : '全部课题') +
      (archiveSectionFilter !== 'ALL' ? ' · ' + archiveSectionFilter : '') +
      ' WB 进展简报'
    const html = buildArchiveReportHtml(selected, title)
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const win = window.open(url, '_blank')
    if (win) {
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      return toast('已在新标签页打开矢量进展简报（共 ' + selected.length + ' 项），点击右上角即可「存储为矢量 PDF」')
    }
    const aEl = document.createElement('a')
    aEl.href = url
    aEl.download = 'GelFig-Progress-Report-' + todayISO() + '.html'
    aEl.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    return toast('浏览器拦截了弹窗，已直接下载矢量简报 HTML，打开后即可打印存为矢量 PDF')
  }
  if (a === 'archEdit') {
    return openArchiveEditDialog(v)
  }
  if (a === 'confirmArchiveEdit') {
    return task(() => saveEditedArchiveEntry(v))
  }
  if (a === 'archReuse') {
    const e = archiveCache.find((x) => x.id === v)
    if (!e) return
    saveState()
    if (e.cellLine) s.cellLine = e.cellLine
    if (e.labNotes && typeof e.labNotes === 'object') {
      s.labNotes = { ...defaultLabNotes(), ...s.labNotes, ...e.labNotes }
    }
    if (Array.isArray(e.conditions) && e.conditions.length) {
      s.conditions = JSON.parse(JSON.stringify(e.conditions))
      if (e.laneCount && !s.rows.length) setPanelLaneCount(e.laneCount)
    }
    saveAutosave()
    $('dialog').close()
    render()
    toast('已将「' + (e.title || '归档记录') + '」的细胞系、泳道表头与实验详情复用到当前 Panel')
    return
  }
  if (a === 'archPreview') {
    return openArchivePreview(v)
  }
  if (a === 'archExportJson') {
    const entry = archiveCache.find((x) => x.id === v)
    if (!entry || !entry.projectJson) return toast('该归档记录无工程快照')
    const base = (entry.title || 'Panel').replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
    save(new Blob([entry.projectJson], { type: 'application/json' }), base + '.gel.json')
    return toast('已导出工程文件：' + base + '.gel.json')
  }
  if (a === 'archDel') {
    const entry = archiveCache.find((x) => x.id === v)
    if (!entry) return
    if (!confirm('确认从本地归档库删除「' + (entry.title || '未命名') + '」？此操作不可撤销。')) return
    return task(async () => {
      await deleteArchiveEntry(v)
      archiveSelectedIds.delete(v)
      await openArchiveDialog(true)
      toast('已删除归档记录')
    })
  }
  if (a === 'archExportCsv') {
    const filtered = archiveSelectedIds.size
      ? archiveCache.filter((e) => archiveSelectedIds.has(e.id))
      : getFilteredArchiveEntries()
    if (!filtered.length) return toast('当前筛选结果为空')
    const csvStr = archiveEntriesToCsv(filtered)
    save(new Blob([csvStr], { type: 'text/csv;charset=utf-8' }), 'GelFig-Archive-' + todayISO() + '.csv')
    return toast('已导出归档台账 CSV（共 ' + filtered.length + ' 条）')
  }
  if (a === 'archBackupAll') {
    const payload = JSON.stringify(
      {
        version: 3,
        app: 'GelFig',
        exportedAt: new Date().toISOString(),
        projectTree: archiveTree,
        entries: archiveCache,
        labChips,
        labTemplates,
      },
      null,
      2,
    )
    save(new Blob([payload], { type: 'application/json' }), 'GelFig-Archive-Backup-' + todayISO() + '.json')
    return toast('已导出完整归档库备份 JSON')
  }
  if (a === 'archRestoreAll') {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = '.json,application/json'
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return
      try {
        const data = JSON.parse(await f.text())
        const list = Array.isArray(data.entries) ? data.entries : []
        if (Array.isArray(data.projectTree)) {
          for (const p of data.projectTree) {
            if (p && p.name) {
              for (const sec of p.sections || ['未分类']) ensureArchiveTreeNode(p.name, sec)
            }
          }
        } else if (Array.isArray(data.projects)) {
          for (const pn of data.projects) ensureArchiveTreeNode(pn, '未分类')
        }
        if (data.labChips && typeof data.labChips === 'object') {
          for (const k of Object.keys(labChips)) {
            if (Array.isArray(data.labChips[k])) {
              labChips[k] = data.labChips[k].map((x) => String(x || '').trim()).filter(Boolean)
            }
          }
          saveLabChips()
        }
        if (Array.isArray(data.labTemplates) && data.labTemplates.length) {
          const existingNames = new Set(labTemplates.map((t) => t.name))
          for (const t of data.labTemplates) {
            if (t && t.name && !existingNames.has(t.name)) labTemplates.push(t)
          }
          saveLabTemplates()
        }
        const n = await importArchiveEntries(list)
        await openArchiveDialog(true)
        toast('已恢复 ' + n + ' 条归档记录')
      } catch {
        toast('备份文件格式无效')
      }
    }
    inp.click()
    return
  }
  if (a === 'openGuide') {
    return openGuideDialog()
  }
  if (a === 'openChangelog') {
    return openChangelogDialog()
  }
  if (a === 'openFeedback') {
    return openFeedbackDialog()
  }
  if (a === 'submitFeedback') {
    return task(submitFeedbackForm)
  }
  if (a === 'saveInlineLabel') {
    const [rowIdxStr, bandIdxStr] = v.split(':')
    const rowIdx = Number(rowIdxStr)
    const bandIdx = Number(bandIdxStr)
    const val = ($('#inline-label-inp')?.value || '').trim()
    const kdaRaw = ($('#inline-label-kda')?.value || '').trim()
    const boldEl = $('#inline-label-bold')
    const italicEl = $('#inline-label-italic')
    const colEl = $('#inline-label-color')
    $('dialog').close()
    if (!val || !s.rows[rowIdx]) return
    saveState()
    const r = s.rows[rowIdx]
    if (bandIdx >= 0 && r.bands?.[bandIdx]) {
      r.bands[bandIdx].name = val
      if (kdaRaw !== '') {
        r.bands[bandIdx].kda = parseTargetKDa(kdaRaw)
        const kdas = r.bands.map((b) => parseTargetKDa(b.kda)).filter((n) => n !== null)
        r.targetKDa = kdas.length > 1 ? kdas.join(', ') : kdas.length === 1 ? kdas[0] : null
        if (s.sortMode === 'auto_kda_desc') s.rows = sortRowsByGroupKDa(s.rows)
      }
    } else {
      r.label = val
      if (boldEl) r.labelBold = boldEl.checked
      if (italicEl) r.labelItalic = italicEl.checked
      if (colEl) r.labelColor = colEl.value && colEl.value !== '#000000' ? colEl.value : ''
      const mwList = parseTargetKDaList(kdaRaw)
      r.targetKDa = mwList.length > 1 ? mwList.join(', ') : mwList.length === 1 ? mwList[0] : null
      if (Array.isArray(r.bands) && r.bands.length) {
        r.bands.forEach((b, bi) => {
          b.kda = mwList[bi] ?? null
        })
      }
      if (s.sortMode === 'auto_kda_desc') s.rows = sortRowsByGroupKDa(s.rows)
    }
    saveAutosave()
    render()
    toast('已更新并全局同步')
    return
  }

  if (a === 'importNewPanel' && pendingImport) {
    const customName = ($('#import-panel-name')?.value || pendingImport.suggestedName).trim()
    const pi = pendingImport
    pendingImport = null
    $('dialog').close()
    return task(() => ingest(pi.list, pi.skipped, true, customName, pi.nextLet, pi.isFileProto, false, null, 'panel'))
  }
  if (a === 'importAppend' && pendingImport) {
    const pi = pendingImport
    pendingImport = null
    $('dialog').close()
    return task(() => ingest(pi.list, pi.skipped, false, '', '', pi.isFileProto, false, null, 'skip'))
  }
  if (a === 'importReplaceProject' && pendingImport) {
    const pi = pendingImport
    pendingImport = null
    $('dialog').close()
    return task(() => ingest(pi.list, pi.skipped, false, '', '', pi.isFileProto, false, null, 'replace'))
  }

  // Panel management
  if (a === 'selpanel') {
    if (v !== activePanelId && panels.some((p) => p.id === v)) {
      activePanelId = v
      exportCustomPrefix = ''
      syncActivePanel()
      selId = s.rows[0]?.id || null
      draft = null
      quantRowId = s.rows[0]?.id || null
      mode = 0
      render()
    }
    return
  }
  if (a === 'addpanel') {
    saveState()
    const letCh = nextPanelLetter(panels)
    const np = makePanel('Panel ' + letCh, letCh)
    panels.push(np)
    activePanelId = np.id
    syncActivePanel()
    selId = null
    draft = null
    mode = 0
    saveAutosave()
    render()
    toast('已新建 ' + np.name + '，请选择该实验的原图文件夹')
    return
  }
  if (a === 'savepanelmeta') {
    const nm = ($('#edit-panel-name')?.value || '').trim()
    const lt = ($('#edit-panel-letter')?.value || '').trim()
    if (nm) {
      saveState()
      s.name = nm
      if (lt) s.letter = lt
      saveAutosave()
    }
    $('dialog').close()
    render()
    return
  }
  if (a === 'duppanel') {
    saveState()
    const letCh = nextPanelLetter(panels)
    const copy = JSON.parse(JSON.stringify(s))
    copy.id = 'panel-' + crypto.randomUUID()
    copy.name = 'Panel ' + letCh
    copy.letter = letCh
    copy.rows = copy.rows.map((r) => {
      const oldId = r.id
      const newId = crypto.randomUUID()
      if (cache.has(oldId)) cache.set(newId, cache.get(oldId))
      return { ...r, id: newId }
    })
    panels.push(copy)
    activePanelId = copy.id
    syncActivePanel()
    selId = s.rows[0]?.id || null
    $('dialog').close()
    saveAutosave()
    render()
    toast('已复制为 ' + copy.name)
    return
  }
  if (a === 'delpanelid') {
    if (panels.length <= 1) return
    const target = panels.find((p) => p.id === v)
    if (!target) return
    if (target.rows.length === 0 && (target.fileIds || []).length === 0) {
      run('confirmDelPanel:' + v)
      return
    }
    dialog(
      '关闭并删除 ' + esc(target.name) + '？',
      '<p>该 Panel 当前包含 <b>' +
        target.rows.length +
        ' 行已排版图层</b>与 <b>' +
        (target.fileIds || []).length +
        ' 张关联原图</b>' +
        (hasUnsavedChanges ? '，且存在<b>尚未导出保存的更改</b>' : '') +
        '。删除后可按 Cmd/Ctrl+Z 撤销（电脑上的原始 TIFF 不受影响）。</p>' +
        '<div class="row" style="margin-top:16px;justify-content:flex-end;gap:8px">' +
        btn('save', '先保存工程 (.gel.json)', 'outline') +
        btn('close', '取消', 'outline') +
        btn('confirmDelPanel:' + target.id, '确认删除', 'primary danger-bg') +
        '</div>',
    )
    return
  }
  if (a === 'confirmDelPanel') {
    if (panels.length <= 1) return
    const idx = panels.findIndex((p) => p.id === v)
    if (idx < 0) return
    saveState()
    const [removed] = panels.splice(idx, 1)
    if (activePanelId === removed.id) {
      activePanelId = panels[Math.max(0, idx - 1)].id
    }
    syncActivePanel()
    selId = s.rows[0]?.id || null
    draft = null
    mode = 0
    if ($('dialog').open) $('dialog').close()
    saveAutosave()
    render()
    toast('已删除 ' + removed.name + '（按 Cmd/Ctrl+Z 可撤销）')
    return
  }

  // Lab Notes & templates
  if (a === 'lnusedate') {
    const inp = $('#ln-date')
    if (inp && v) inp.value = v
    return
  }
  if (a === 'lnchip') {
    const idx2 = v.indexOf(':')
    const fid = v.slice(0, idx2)
    const val = v.slice(idx2 + 1)
    const inp = $('#ln-' + fid)
    if (inp) {
      const cur = inp.value.trim()
      if (!cur) inp.value = val
      else if (!cur.includes(val)) inp.value = cur + '；' + val
      $('dialog')?._pushModalUndo?.()
      inp.focus()
    }
    return
  }
  if (a === 'lnfieldtoggle') {
    const curForm = readOpenLabNotesForm()
    labFieldEditMode = !labFieldEditMode
    if (labFieldEditMode) labChipEditMode = false
    openLabNotesDialog(curForm)
    return
  }
  if (a === 'lnsecrename') {
    const sec = labSchema.find((x) => x.id === v)
    if (!sec) return
    const curForm = readOpenLabNotesForm()
    const nextTitle = prompt('修改区块标题：', sec.title)
    if (!nextTitle || !nextTitle.trim()) return
    sec.title = nextTitle.trim()
    saveLabSchema()
    openLabNotesDialog(curForm)
    toast('已更新区块标题')
    return
  }
  if (a === 'lnfieldadd') {
    const sec = labSchema.find((x) => x.id === v)
    if (!sec) return
    const curForm = readOpenLabNotesForm()
    const label = prompt('输入新字段的小标题（如：质粒瞬转条件 / 药物预处理）：')
    if (!label || !label.trim()) return
    const clean = label.trim()
    const fid = 'custom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5)
    sec.fields.push({
      id: fid,
      label: clean,
      type: sec.layout === 'stack' ? 'textarea' : 'text',
      ph: '请输入' + clean,
      rows: 2,
    })
    if (!Object.prototype.hasOwnProperty.call(labChips, fid)) {
      labChips[fid] = []
      saveLabChips()
    }
    saveLabSchema()
    openLabNotesDialog(curForm)
    toast('已新增字段「' + clean + '」')
    return
  }
  if (a === 'lnfieldrename') {
    const [secId, fid] = v.split(':')
    const sec = labSchema.find((x) => x.id === secId)
    const f = sec?.fields.find((x) => x.id === fid)
    if (!f) return
    const curForm = readOpenLabNotesForm()
    const nextLabel = prompt('修改字段小标题：', f.label)
    if (!nextLabel || !nextLabel.trim()) return
    f.label = nextLabel.trim()
    saveLabSchema()
    openLabNotesDialog(curForm)
    toast('已将字段改名为「' + f.label + '」')
    return
  }
  if (a === 'lnfieldmove') {
    const [secId, fid, dirStr] = v.split(':')
    const dir = Number(dirStr)
    const sec = labSchema.find((x) => x.id === secId)
    if (!sec) return
    const idx = sec.fields.findIndex((x) => x.id === fid)
    const to = idx + dir
    if (idx < 0 || to < 0 || to >= sec.fields.length) return
    const curForm = readOpenLabNotesForm()
    const [moved] = sec.fields.splice(idx, 1)
    sec.fields.splice(to, 0, moved)
    saveLabSchema()
    openLabNotesDialog(curForm)
    return
  }
  if (a === 'lnfieldtype') {
    const [secId, fid] = v.split(':')
    const sec = labSchema.find((x) => x.id === secId)
    const f = sec?.fields.find((x) => x.id === fid)
    if (!f || f.type === 'date') return
    const curForm = readOpenLabNotesForm()
    f.type = f.type === 'textarea' ? 'text' : 'textarea'
    f.fullWidth = f.type === 'textarea' && sec.layout === 'grid2'
    saveLabSchema()
    openLabNotesDialog(curForm)
    return
  }
  if (a === 'lnfielddel') {
    const [secId, fid] = v.split(':')
    const sec = labSchema.find((x) => x.id === secId)
    const idx = sec ? sec.fields.findIndex((x) => x.id === fid) : -1
    if (!sec || idx < 0) return
    const curForm = readOpenLabNotesForm()
    const [rm] = sec.fields.splice(idx, 1)
    saveLabSchema()
    openLabNotesDialog(curForm)
    toast('已移除字段「' + rm.label + '」（可随时点「恢复默认字段」找回）')
    return
  }
  if (a === 'lnschemapreset') {
    const curForm = readOpenLabNotesForm()
    labSchema = cloneLabSchemaPreset(v)
    saveLabSchema()
    openLabNotesDialog(curForm)
    toast('已切换字段结构预设')
    return
  }
  if (a === 'lnschemareset') {
    const curForm = readOpenLabNotesForm()
    labSchema = cloneLabSchemaPreset('default')
    saveLabSchema()
    labFieldEditMode = false
    openLabNotesDialog(curForm)
    toast('已恢复默认实验详情字段结构')
    return
  }
  if (a === 'lnchiptoggle') {
    const curForm = readOpenLabNotesForm()
    labChipEditMode = !labChipEditMode
    if (labChipEditMode) labFieldEditMode = false
    openLabNotesDialog(curForm)
    return
  }
  if (a === 'lnchipadd') {
    const fid = v
    if (!fid) return
    const curForm = readOpenLabNotesForm()
    const text = prompt('输入新的常用快捷选项：')
    if (!text || !text.trim()) return
    const clean = text.trim()
    if (!Array.isArray(labChips[fid])) labChips[fid] = []
    if (!labChips[fid].includes(clean)) {
      labChips[fid].push(clean)
      saveLabChips()
    }
    openLabNotesDialog(curForm)
    toast('已添加快捷选项「' + clean + '」')
    return
  }
  if (a === 'lnchipdel') {
    const [fid, idxStr] = v.split(':')
    const idx = Number(idxStr)
    if (!Array.isArray(labChips[fid]) || !Number.isInteger(idx) || idx < 0 || idx >= labChips[fid].length) return
    const curForm = readOpenLabNotesForm()
    const [removed] = labChips[fid].splice(idx, 1)
    saveLabChips()
    openLabNotesDialog(curForm)
    toast('已删除选项「' + removed + '」')
    return
  }
  if (a === 'lnchipreset') {
    const curForm = readOpenLabNotesForm()
    labChips = cloneDefaultLabChips()
    saveLabChips()
    labChipEditMode = false
    openLabNotesDialog(curForm)
    toast('已恢复所有预设快捷选项')
    return
  }
  if (a === 'savelabtpl') {
    const name = prompt('请输入模板名称（如：293T 瞬转 Co-IP 流程）')
    if (!name || !name.trim()) return
    const data = {}
    for (const f of allLabSchemaFields()) {
      if (f.id === 'date') continue
      data[f.id] = ($('#ln-' + f.id)?.value || '').trim()
    }
    labTemplates.unshift({ name: name.trim(), data })
    saveLabTemplates()
    openLabNotesDialog(readOpenLabNotesForm())
    toast('已保存个人实验模板「' + name.trim() + '」')
    return
  }
  if (a === 'applylabtpl') {
    const idx = Number($('#ln-tpl-sel')?.value)
    const tpl = labTemplates[idx]
    if (!tpl) return toast('请先在下拉框选择一个模板')
    for (const [k, val] of Object.entries(tpl.data || {})) {
      const inp = $('#ln-' + k)
      if (inp && val) {
        inp.value = val
        inp.removeAttribute('data-auto-guess')
        inp.classList.remove('ln-auto-guess')
      }
    }
    toast('已套用模板「' + tpl.name + '」')
    return
  }
  if (a === 'dellabtpl') {
    const idx = Number($('#ln-tpl-sel')?.value)
    if (!Number.isInteger(idx) || !labTemplates[idx]) return toast('请先选择要删除的模板')
    const [rm] = labTemplates.splice(idx, 1)
    saveLabTemplates()
    openLabNotesDialog(readOpenLabNotesForm())
    toast('已删除模板「' + rm.name + '」')
    return
  }
  if (a === 'clearlabnotes') {
    for (const f of allLabSchemaFields()) {
      const el = $('#ln-' + f.id)
      if (el) {
        el.value = ''
        el.removeAttribute('data-auto-guess')
        el.classList.remove('ln-auto-guess')
        el.closest('.ln-field')?.querySelector('.ln-guess-tag')?.remove()
      }
    }
    toast('已清空当前表单（点「保存实验详情」生效，或点「取消」放弃）')
    return
  }
  if (a === 'copyimportissues') {
    const txt = lastImportIssues.join('\n')
    if (!txt) return
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(
        () => toast('已复制 ' + lastImportIssues.length + ' 条未导入文件记录'),
        () => toast('复制失败，请手动选中复制'),
      )
    }
    return
  }
  if (a === 'copylabnotes') {
    const val = (k) => ($('#ln-' + k)?.value || '').trim()
    const blocks = []
    blocks.push('【实验记录 · ' + (s.name || 'Panel') + '】')

    for (const sec of labSchema) {
      const cleanSecTitle = String(sec.title || '')
        .replace(/^[①②③④⑤⑥⑦⑧⑨⑩\d\.\s]+/, '')
        .replace(/（支持多句详细描述）/, '')
        .trim()
      const filled = sec.fields
        .map((f) => ({ label: f.label, type: f.type, text: val(f.id) }))
        .filter((x) => x.text)
      if (!filled.length) continue
      if (sec.layout === 'grid4') {
        blocks.push(
          (cleanSecTitle || '基本信息') +
            '：' +
            filled.map((x) => x.label + ' ' + x.text).join('｜'),
        )
      } else if (sec.layout === 'grid2') {
        const inlineItems = filled.filter((x) => x.type !== 'textarea')
        const longItems = filled.filter((x) => x.type === 'textarea')
        if (inlineItems.length) {
          blocks.push(
            (cleanSecTitle || '实验参数') +
              '：\n' +
              inlineItems.map((x) => x.label + '：' + x.text).join('；') +
              '。',
          )
        }
        for (const it of longItems) {
          blocks.push(it.label + '：\n' + it.text)
        }
      } else {
        blocks.push(
          (cleanSecTitle || '实验流程') +
            '：\n' +
            filled.map((x) => x.label + '：' + x.text).join('\n'),
        )
      }
    }

    if (blocks.length <= 1) return toast('当前还没有可复制的内容，请先填写实验详情')
    const text = blocks.join('\n\n')
    const fallbackCopy = () => {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch {}
      ta.remove()
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => toast('已按格式复制全部实验详情（' + text.length + ' 字）'),
        () => { fallbackCopy(); toast('已按格式复制全部实验详情（' + text.length + ' 字）') },
      )
    } else {
      fallbackCopy()
      toast('已按格式复制全部实验详情（' + text.length + ' 字）')
    }
    return
  }
  if (a === 'savelabnotes') {
    s._userSetLabDate = true
    saveState()
    const next = { ...defaultLabNotes(), ...(s.labNotes || {}) }
    for (const f of allLabSchemaFields()) {
      next[f.id] = ($('#ln-' + f.id)?.value || '').trim()
    }
    next._schema = labSchema.map((sec) => ({
      id: sec.id,
      title: sec.title,
      layout: sec.layout,
      fields: sec.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
    }))
    s.labNotes = next
    if (next.cellLine && !s.cellLine) s.cellLine = next.cellLine
    $('dialog').close()
    saveAutosave()
    render()
    toast('已保存实验详情')
    return
  }

  // Antibody Library Excel-style actions
  if (a === 'addabrow') {
    antibodies.unshift(normalizeAntibodyRecord({ protein: '' }))
    saveAntibodies()
    syncAntibodyDialogMeta()
    const tb = $('#ab-tbody')
    if (tb) {
      tb.innerHTML = buildAntibodyTableRows()
      const firstInp = tb.querySelector('input[data-ab-col="protein"]')
      if (firstInp) firstInp.focus()
    }
    return
  }
  if (a === 'delab') {
    antibodies = antibodies.filter((ab) => ab.id !== v)
    saveAntibodies()
    syncAntibodyDialogMeta()
    const tb = $('#ab-tbody')
    if (tb) tb.innerHTML = buildAntibodyTableRows()
    if (mode === 1 && draft) refreshAsideOnly()
    else if (mode === 2) render()
    return
  }
  if (a === 'exportab') {
    save(
      new Blob([JSON.stringify(antibodies, null, 2)], { type: 'application/json' }),
      'GelFig-Antibodies.json',
    )
    return
  }
  if (a === 'exportabcsv') {
    const keys = abCols.map((c) => c.key)
    const headers = abCols.map((c) => c.label)
    const q = (val) => '"' + String(val || '').replace(/"/g, '""') + '"'
    const csv =
      '\uFEFF' +
      [headers.map(q).join(','), ...antibodies.map((ab) => keys.map((k) => q(ab[k])).join(','))].join('\n')
    save(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'GelFig-Antibodies.csv')
    return
  }
  if (a === 'importab') {
    $('#ab-file-inp')?.click()
    return
  }

  // Rich text, symbol popover & color actions
  if (a === 'togglesympop') {
    symbolPopoverOpen = !symbolPopoverOpen
    render()
    return
  }
  if (a === 'richfmt') {
    if (v === 'italic') applyRichWrap('*', '*')
    else if (v === 'sup') applyRichWrap('^{', '}')
    else if (v === 'sub') applyRichWrap('_{', '}')
    return
  }
  if (a === 'sym') {
    insertSymbol(v)
    return
  }
  if (a === 'cellcolor') {
    applyCellColor(v)
    return
  }

  // Unified condition row toggle actions (0° -> 45° -> 90°)
  if (a === 'condtoggle') {
    const [idxStr, fieldName] = v.split(':')
    const cIdx = Number(idxStr)
    const cond = s.conditions[cIdx]
    if (!cond) return
    saveState()
    if (fieldName === 'merge') cond.merge = !cond.merge
    else if (fieldName === 'angle') {
      const order = [0, 45, 90]
      cond.angle = order[(order.indexOf(cond.angle || 0) + 1) % order.length]
    } else if (fieldName === 'line') {
      const order = ['none', 'rule', 'bracket']
      cond.line = order[(order.indexOf(cond.line || 'none') + 1) % order.length]
    } else if (fieldName === 'kind') {
      const order = ['text', 'dots', 'wedge-inc', 'wedge-dec', 'scale']
      cond.kind = order[(order.indexOf(cond.kind || 'text') + 1) % order.length]
    }
    saveAutosave()
    render()
    return
  }

  if (a === 'condcellnoline') {
    if (!cellSel) {
      toast('请先点选或拖选要设置的表头单元格')
      return
    }
    const rMin = Math.min(cellSel.r1, cellSel.r2)
    const rMax = Math.max(cellSel.r1, cellSel.r2)
    const cMin = Math.max(0, Math.min(cellSel.c1, cellSel.c2))
    const cMax = Math.max(cellSel.c1, cellSel.c2)
    if (cMax < 0) {
      toast('行名列无底部横线，请选中泳道单元格')
      return
    }
    saveState()
    let allNoLine = true
    for (let rr = rMin; rr <= rMax; rr++) {
      const cond = s.conditions[rr]
      if (!cond) continue
      if (!Array.isArray(cond.noLineCells)) cond.noLineCells = []
      for (let cc = cMin; cc <= cMax; cc++) {
        if (!cond.noLineCells[cc]) allNoLine = false
      }
    }
    const nextVal = !allNoLine
    for (let rr = rMin; rr <= rMax; rr++) {
      const cond = s.conditions[rr]
      if (!cond) continue
      if (!Array.isArray(cond.noLineCells)) cond.noLineCells = []
      for (let cc = cMin; cc <= cMax; cc++) {
        cond.noLineCells[cc] = nextVal
      }
    }
    saveAutosave()
    render()
    toast(nextVal ? '已隐藏所选单元格底部横线' : '已恢复所选单元格底部横线')
    return
  }

  // Compliant linear display adjust actions in Dual-Crop
  if (a === 'adjinvert' && draft) {
    pushDraftUndo()
    draft.adjust.invert = !draft.adjust.invert
    updateEclImageOnly()
    refreshAsideOnly()
    return
  }
  if (a === 'adjreset' && draft) {
    pushDraftUndo()
    draft.adjust = defaultDisplayAdjust()
    updateEclImageOnly()
    refreshAsideOnly()
    return
  }

  // Review & Quant actions
  if (a === 'toggleReviewFull') {
    reviewFullFrame = !reviewFullFrame
    render()
    return
  }
  if (a === 'qselrow') {
    quantRowId = v
    render()
    return
  }
  if (a === 'qresetbounds') {
    const r = s.rows.find((x) => x.id === quantRowId)
    if (r) {
      r.quantBounds = null
      saveAutosave()
      return runBg(() => recomputePanelQuant(r.id))
    }
    return
  }
  if (a === 'qtogglehilo') {
    quantHiLo = !quantHiLo
    render()
    return
  }
  if (a === 'qroimode') {
    const r = s.rows.find((x) => x.id === quantRowId)
    if (r) {
      const cfg = ensureRowRoiBoxes(r, s.count)
      cfg.mode = v
      saveAutosave()
      return runBg(() => recomputePanelQuant(r.id))
    }
    return
  }
  if (a === 'qroilocksize') {
    const r = s.rows.find((x) => x.id === quantRowId)
    if (r) {
      const cfg = ensureRowRoiBoxes(r, s.count)
      cfg.lockSize = cfg.lockSize === false ? true : false
      saveAutosave()
      render()
      toast(cfg.lockSize ? '已锁定统一框大小（调整任一框将同步全泳道尺寸）' : '已切换自由大小（各泳道可独立调整宽/高）')
    }
    return
  }
  if (a === 'qroiautopeak') {
    const r = s.rows.find((x) => x.id === quantRowId)
    if (r) {
      return runBg(async () => {
        const f = get(r.raw)
        if (!f) return
        const img = await load(f)
        const rawPixels = cropLeveledPixels(img, r.box, r.leveling, 255)
        const cfg = ensureRowRoiBoxes(r, s.count)
        const mappedBounds = Array.isArray(r.quantBounds)
          ? r.quantBounds.map(([x1, x2]) => ({ x1, x2 }))
          : null
        const det = autoDetectLaneBandYs(rawPixels, r.box.w, r.box.h, s.count, mappedBounds, cfg.boxHFrac || 0.24)
        det.forEach((d, idx) => {
          if (cfg.boxes[idx]) {
            const curH = Math.max(0.08, Math.min(0.85, cfg.boxes[idx].y2 - cfg.boxes[idx].y1))
            const ny1 = Math.max(0, Math.min(1 - curH, d.y1))
            cfg.boxes[idx].y1 = Math.round(ny1 * 1000) / 1000
            cfg.boxes[idx].y2 = Math.round(Math.min(1, ny1 + curH) * 1000) / 1000
            cfg.yTops[idx] = cfg.boxes[idx].y1
          }
        })
        saveAutosave()
        await recomputePanelQuant(r.id)
        const sigCnt = det.filter((d) => d.hasSignal).length
        toast('已自动对准 ' + sigCnt + ' / ' + s.count + ' 条有信号泳道的主带')
      })
    }
    return
  }
  if (a === 'qtoggleskip') {
    const r = s.rows.find((x) => x.id === quantRowId)
    const idx = Number(v)
    if (r && Number.isInteger(idx) && idx >= 0 && idx < s.count) {
      const cfg = ensureRowRoiBoxes(r, s.count)
      cfg.skipLanes[idx] = !cfg.skipLanes[idx]
      saveAutosave()
      return runBg(() => recomputePanelQuant(r.id))
    }
    return
  }
  if (a === 'qswitchexp') {
    const r = s.rows.find((x) => x.id === quantRowId)
    const targetF = files.find((f) => f.id === v)
    if (r && targetF) {
      return task(async () => {
        const origF = get(r.raw)
        if (!origF) return
        await openCrop(origF, r.id)
        const idx = files.indexOf(targetF)
        if (idx >= 0) await switchDraftExposure(idx)
      })
    }
    return
  }
  if (a === 'qroireset') {
    const r = s.rows.find((x) => x.id === quantRowId)
    if (r) {
      const cfg = ensureRowRoiBoxes(r, s.count)
      const hFrac = cfg.boxHFrac || 0.28
      const mid = Math.max(0, Math.round(((1 - hFrac) / 2) * 1000) / 1000)
      cfg.yTops = Array.from({ length: s.count }, () => mid)
      cfg.skipLanes = Array.from({ length: s.count }, () => false)
      cfg.boxes = null
      ensureRowRoiBoxes(r, s.count)
      saveAutosave()
      return runBg(() => recomputePanelQuant(r.id))
    }
    return
  }
  if (a === 'qresetvols') {
    s.quantStartVols = Array.from({ length: s.count }, () => quantLoadVol)
    saveAutosave()
    render()
    return
  }
  if (a === 'qapplyrecvols') {
    const curRow = s.rows.find((x) => x.id === quantRowId) || s.rows[0]
    const refRes = s.quantRefRowId ? quantResults.get(s.quantRefRowId) : null
    const loadSrcRes = refRes || (curRow ? quantResults.get(curRow.id) : null)
    if (loadSrcRes) {
      const intDens = loadSrcRes.lanes.map((l) => l.intDen)
      const startVols = (s.quantStartVols || []).map((vv) => (Number.isFinite(vv) && vv > 0 ? vv : quantLoadVol))
      const vols = computeLoadingAdjust(intDens, startVols, quantLoadVol)
      s.quantStartVols = vols.map((vv, idx) => (vv != null ? Math.round(vv * 10) / 10 : startVols[idx] || quantLoadVol))
      saveAutosave()
      render()
      toast('已将建议上样体积套用为下次起始上样量')
    }
    return
  }
  if (a === 'copyprism') {
    const curRow = s.rows.find((x) => x.id === quantRowId) || s.rows[0]
    const curRes = curRow ? quantResults.get(curRow.id) : null
    const refRes = s.quantRefRowId ? quantResults.get(s.quantRefRowId) : null
    if (!curRes) return
    const foldIdx = Math.max(0, Math.min(s.count - 1, Number(s.quantFoldLane) || 0))
    const ratios = curRes.lanes.map((ln, idx) =>
      refRes && refRes.lanes[idx] && refRes.lanes[idx].intDen > 1e-6
        ? ln.intDen / refRes.lanes[idx].intDen
        : ln.intDen,
    )
    const base = ratios[foldIdx] > 1e-6 ? ratios[foldIdx] : Math.max(...ratios, 1)
    const folds = ratios.map((vv) => (base > 1e-6 ? vv / base : 0))
    const lastCond = [...(s.conditions || [])]
      .reverse()
      .find((c) => Array.isArray(c?.values || c?.cells) && (c.values || c.cells).some((val) => String(val || '').trim()))
    const tsv = [
      'Lane\tRelative_Intensity',
      ...folds.map((fv, idx) => {
        const lbl = lastCond ? richTextPlain(String((lastCond.values || lastCond.cells)[idx] || '')).trim() : ''
        return (lbl || 'Lane ' + (idx + 1)) + '\t' + fv.toFixed(4)
      }),
    ].join('\n')
    navigator.clipboard?.writeText(tsv).then(
      () => toast('已复制 TSV 数据，可直接粘贴到 GraphPad Prism'),
      () => toast('复制失败，请使用导出 CSV'),
    )
    return
  }
  if (a === 'exportquantchart') {
    const chartEl = $('#quant-pub-chart')
    if (chartEl) {
      const base = (s.name || 'Panel').replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      return task(async () => {
        const direct = await save(new Blob([chartEl.outerHTML], { type: 'image/svg+xml' }), base + '-QuantChart.svg')
        return direct ? '已保存柱状图 SVG 至 GelFig_Export/' : '已下载柱状图 SVG'
      })
    }
    return
  }
  if (a === 'exportquantcsv') {
    return task(() => write('quantcsv'))
  }

  // Compliant splice divider toggle in Compose
  if (a === 'togglesplicescope') {
    spliceApplyAll = !spliceApplyAll
    render()
    toast(spliceApplyAll ? '拼接线将同步应用于当前 Panel 全部条带' : '拼接线仅应用于当前选中条带')
    return
  }
  if (a === 'togglesplice') {
    const curIdx = selectedIndex()
    const r = s.rows[curIdx]
    if (!r) return
    saveState()
    const curSet = new Set(Array.isArray(r.splices) ? r.splices : [])
    const adding = !curSet.has(i)
    const targets = spliceApplyAll ? s.rows : [r]
    for (const rowItem of targets) {
      const set = new Set(Array.isArray(rowItem.splices) ? rowItem.splices : [])
      if (adding) set.add(i)
      else set.delete(i)
      rowItem.splices = Array.from(set).sort((x, y) => x - y)
    }
    saveAutosave()
    render()
    return
  }

  // Dictionary actions
  if (a === 'adddictgrp') {
    const val = ($('#new-dict-grp')?.value || '').trim()
    if (val) {
      rememberGroup(val)
      openDictDialog()
      if (mode === 1 && draft) refreshAsideOnly()
      else if (mode === 2) render()
    }
    return
  }
  if (a === 'deldictgrp') {
    prefs.groups = prefs.groups.filter((g) => g !== v)
    savePrefs()
    openDictDialog()
    if (mode === 1 && draft) refreshAsideOnly()
    else if (mode === 2) render()
    return
  }
  if (a === 'adddictgrpmap') {
    const from = ($('#new-grpmap-from')?.value || '').trim().toLowerCase().replace(/\s+/g, '')
    const to = ($('#new-grpmap-to')?.value || '').trim()
    if (from && to) {
      prefs.groupMap[from] = to
      rememberGroup(to)
      savePrefs()
      openDictDialog()
    }
    return
  }
  if (a === 'deldictgrpmap') {
    delete prefs.groupMap[v]
    savePrefs()
    openDictDialog()
    return
  }
  if (a === 'adddictprot') {
    const from = ($('#new-prot-from')?.value || '').trim().toLowerCase().replace(/\s+/g, '')
    const to = ($('#new-prot-to')?.value || '').trim()
    if (from && to) {
      prefs.proteinMap[from] = to
      savePrefs()
      openDictDialog()
    }
    return
  }
  if (a === 'deldictprot') {
    delete prefs.proteinMap[v]
    savePrefs()
    openDictDialog()
    return
  }
  if (a === 'adddictignore') {
    const tok = ($('#new-dict-ignore')?.value || '').trim()
    if (tok) {
      prefs.ignoreTags = Array.from(new Set([...(prefs.ignoreTags || []), tok]))
      savePrefs()
      for (const f of files) {
        const reparsed = parse(f.file.name, f.path, prefs.ignoreTags)
        f.label = prefs.autoNormalize ? normalizeProteinName(reparsed.label, prefs.proteinMap).normalized : reparsed.label
        f.noteTag = reparsed.noteTag
        f.repeatIndex = reparsed.repeatIndex
      }
      openDictDialog()
      render()
    }
    return
  }
  if (a === 'deldictignore') {
    const tok = decodeURIComponent(v || '')
    prefs.ignoreTags = (prefs.ignoreTags || []).filter((x) => x !== tok)
    savePrefs()
    for (const f of files) {
      const reparsed = parse(f.file.name, f.path, prefs.ignoreTags)
      f.label = prefs.autoNormalize ? normalizeProteinName(reparsed.label, prefs.proteinMap).normalized : reparsed.label
      f.noteTag = reparsed.noteTag
      f.repeatIndex = reparsed.repeatIndex
    }
    openDictDialog()
    render()
    return
  }
  if (a === 'libfilter') {
    libFilter = v
    libFilterExplicit = true
    render()
    return
  }
  if (a === 'libtoggle') {
    if (libCollapsed.has(v)) libCollapsed.delete(v)
    else libCollapsed.add(v)
    render()
    return
  }
  if (a === 'libtrash') {
    if (!Array.isArray(s.trashedFamilies)) s.trashedFamilies = []
    if (!s.trashedFamilies.includes(v)) {
      saveState()
      s.trashedFamilies.push(v)
      const fSample = files.find((f) => f.family === v)
      saveAutosave()
      render()
      const nm = fSample ? fSample.label + (fSample.group ? ' · ' + fSample.group : '') : '该蛋白组'
      toast('已将「' + nm + '」整组移入废图（可在「废图」页随时恢复）')
    }
    return
  }
  if (a === 'libuntrash') {
    if (Array.isArray(s.trashedFamilies) && s.trashedFamilies.includes(v)) {
      saveState()
      s.trashedFamilies = s.trashedFamilies.filter((k) => k !== v)
      const fSample = files.find((f) => f.family === v)
      saveAutosave()
      render()
      const nm = fSample ? fSample.label + (fSample.group ? ' · ' + fSample.group : '') : '该蛋白组'
      toast('已恢复「' + nm + '」')
    }
    return
  }
  if (a === 'libuntrashall') {
    if (Array.isArray(s.trashedFamilies) && s.trashedFamilies.length) {
      saveState()
      const n = s.trashedFamilies.length
      s.trashedFamilies = []
      libFilter = 'all'
      libFilterExplicit = true
      saveAutosave()
      render()
      toast('已恢复全部 ' + n + ' 个废图组')
    }
    return
  }
  if (a === 'libtoggleall') {
    const pFiles = panelFiles().filter((f) => !f.merge)
    const fams = Array.from(new Set(pFiles.map((f) => f.family)))
    const allFolded = fams.length > 0 && fams.every((fam) => libCollapsed.has(fam))
    if (allFolded) {
      for (const fam of fams) libCollapsed.delete(fam)
    } else {
      for (const fam of fams) libCollapsed.add(fam)
    }
    render()
    return
  }
  if (a === 'restoreAuto') {
    const data = getAutosaveInfo()
    if (data) return task(() => restore(data))
    return
  }
  if (a === 'cancelpending') {
    pendingProjectData = null
    pendingProjectMissing = []
    render()
    return
  }
  if (a === 'togglecomposeqlist') {
    composeQuantListOpen = !composeQuantListOpen
    render()
    return
  }
  if (a === 'togglerowquant') {
    const r = s.rows.find((x) => x.id === v)
    if (r) {
      saveState()
      const currentlyOn = Boolean(s.showQuant && r.showQuant !== false)
      if (currentlyOn) {
        r.showQuant = false
      } else {
        s.showQuant = true
        r.showQuant = true
      }
      saveAutosave()
      render()
      if (s.showQuant && r.showQuant !== false && !(Array.isArray(r.quantValues) && r.quantValues.length)) {
        runBg(() => recomputePanelQuant(r.id))
      }
    }
    return
  }
  if (a === 'dismissAuto') {
    try {
      localStorage.removeItem(AUTOSAVE_KEY)
    } catch {}
    render()
    return
  }
  if (a === 'clear')
    return dialog(
      '清空本次工作区？',
      '<p>未保存的排版将丢失。电脑上的原文件不受影响。</p>' +
        row(btn('close', '取消', 'outline') + btn('clearYes', '清空', 'primary')),
    )
  if (a === 'clearYes') {
    $('dialog').close()
    panels = [makePanel('Panel A', 'A')]
    activePanelId = panels[0].id
    syncActivePanel()
    selId = null
    history = []
    future = []
    cache.clear()
    active.clear()
    familyParams.clear()
    quantResults.clear()
    files = []
    issues = []
    mode = 0
    draft = null
    libQuery = ''
    libFilterExplicit = false
    saveAutosave()
  } else if (a === 'save') {
    if (panels.length >= 2) {
      openSaveProjectDialog()
      return
    }
    hasUnsavedChanges = false
    const fname = suggestProjectFileName('current')
    s.lastProjectFileName = fname
    saveAutosave()
    save(new Blob([project('all')], { type: 'application/json' }), fname)
    return '已保存 ' + fname + '（建议存回原图文件夹内，下次导入该文件夹将自动恢复）'
  } else if (a === 'savemode') {
    exportProjectScope = v === 'current' ? 'current' : 'all'
    const inp = $('#save-proj-fname')
    if (inp) inp.value = suggestProjectFileName(exportProjectScope)
    $$('.save-mode-card').forEach((el) =>
      el.classList.toggle('active', el.dataset.act === 'savemode:' + exportProjectScope),
    )
    return
  } else if (a === 'confirmsaveproj') {
    const rawName = ($('#save-proj-fname')?.value || '').trim()
    const baseName = rawName || suggestProjectFileName(exportProjectScope)
    const fname = /\.gel\.json$/i.test(baseName) ? baseName : baseName + '.gel.json'
    hasUnsavedChanges = false
    if (exportProjectScope === 'current') {
      s.lastProjectFileName = fname
    } else {
      for (const p of panels) p.lastProjectFileName = fname
    }
    saveAutosave()
    $('dialog').close()
    save(new Blob([project(exportProjectScope)], { type: 'application/json' }), fname)
    return (
      '已保存 ' +
      fname +
      (exportProjectScope === 'current'
        ? '（建议存入对应子文件夹）'
        : '（建议存入大文件夹根目录，下次拖入总文件夹即可一键恢复全部 Panel）')
    )
  } else if (a === 'openLibBackup') {
    openPersonalLibraryBackupDialog()
    return
  } else if (a === 'exportLibBackup') {
    return exportPersonalLibraryBackup()
  } else if (a === 'importLibBackup') {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = '.json,application/json'
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return
      await task(() => importPersonalLibraryBackup(f))
    }
    inp.click()
    return
  } else if (a === 'addann') {
    if (!Array.isArray(s.annotations)) s.annotations = []
    saveState()
    const sc = lastScene || scene(s, cache)
    const newAnn = {
      id: 'ann-' + crypto.randomUUID(),
      text: '双击编辑文字',
      x: Math.round((sc.width / 2) * 10) / 10,
      y: Math.round(Math.max(14, sc.height * 0.5) * 10) / 10,
      fontSize: s.size || 7,
      font: '',
      color: '#111827',
      bold: false,
      italic: false,
      bg: false,
    }
    s.annotations.push(newAnn)
    selAnnId = newAnn.id
    saveAutosave()
    render()
    toast('已添加到画布：拖动改位置，双击直接打字，按 Delete 快速删除')
    return
  } else if (a === 'dupann') {
    const srcAnn = (s.annotations || []).find((x) => x.id === v)
    if (!srcAnn) return
    saveState()
    const copy = { ...srcAnn, id: 'ann-' + crypto.randomUUID(), x: Math.round((srcAnn.x + 8) * 10) / 10, y: Math.round((srcAnn.y + 8) * 10) / 10 }
    s.annotations.push(copy)
    selAnnId = copy.id
    saveAutosave()
    render()
    return '已复制文本框'
  } else if (a === 'anntoggle') {
    const [id, prop] = v.split(':')
    const ann = (s.annotations || []).find((x) => x.id === id)
    if (!ann) return
    saveState()
    ann[prop] = !ann[prop]
    saveAutosave()
    render()
    return
  } else if (a === 'anncolor') {
    const [id, col] = v.split(':')
    const ann = (s.annotations || []).find((x) => x.id === id)
    if (!ann) return
    saveState()
    ann.color = col
    saveAutosave()
    render()
    return
  } else if (a === 'annwrap') {
    const [id, kind] = v.split(':')
    const ann = (s.annotations || []).find((x) => x.id === id)
    if (!ann) return
    const inp = $('#ann-insp-text')
    saveState()
    const wrap = kind === 'sup' ? ['^', '^'] : kind === 'sub' ? ['~', '~'] : ['', '']
    if (inp) {
      const st = inp.selectionStart ?? inp.value.length
      const ed = inp.selectionEnd ?? inp.value.length
      const sel = inp.value.slice(st, ed) || (kind === 'sup' ? '2' : '2')
      ann.text = inp.value.slice(0, st) + wrap[0] + sel + wrap[1] + inp.value.slice(ed)
    } else {
      ann.text = (ann.text || '') + wrap[0] + '2' + wrap[1]
    }
    saveAutosave()
    render()
    return
  } else if (a === 'annsym') {
    const sep2 = v.indexOf(':')
    const id = v.slice(0, sep2)
    const sym = v.slice(sep2 + 1)
    const ann = (s.annotations || []).find((x) => x.id === id)
    if (!ann) return
    const inp = $('#ann-insp-text')
    saveState()
    if (inp) {
      const st = inp.selectionStart ?? inp.value.length
      const ed = inp.selectionEnd ?? inp.value.length
      ann.text = inp.value.slice(0, st) + sym + inp.value.slice(ed)
    } else {
      ann.text = (ann.text || '') + sym
    }
    saveAutosave()
    render()
    return
  } else if (a === 'deselectann') {
    selAnnId = null
    render()
    return
  } else if (a === 'saveann') {
    const ann = (s.annotations || []).find((x) => x.id === v)
    if (!ann) return
    saveState()
    ann.text = ($('#ann-edit-text')?.value || '').trim() || ann.text
    ann.fontSize = Math.max(4, Math.min(24, Number($('#ann-edit-size')?.value) || 7))
    ann.color = $('#ann-edit-color')?.value || '#000000'
    ann.bold = !!$('#ann-edit-bold')?.checked
    ann.italic = !!$('#ann-edit-italic')?.checked
    ann.bg = !!$('#ann-edit-bg')?.checked
    $('dialog').close()
    saveAutosave()
    redraw()
    return '已更新文本框'
  } else if (a === 'delann') {
    saveState()
    s.annotations = (s.annotations || []).filter((x) => x.id !== v)
    if (selAnnId === v) selAnnId = null
    if ($('dialog')?.open) $('dialog').close()
    saveAutosave()
    render()
    return '已删除文本框'
  } else if (a === 'archMore') {
    toggleArchiveMoreMenu(v)
    return
  } else if (a === 'copySrcMeta') {
    navigator.clipboard?.writeText(v).catch(() => {})
    return '已复制：' + v
  } else if (a === 'export') return mode === 5 ? openBcaExportDialog() : exportsDialog()
  else if (a === 'write') {
    $('dialog').close()
    return task(() => write(v))
  } else if (a === 'page1' || a === 'open' || a === 'edit') {
    if (a === 'page1' && draft) {
      mode = 1
      render()
      return
    }
    if (a === 'page1' && mode === 2 && s.rows.length) {
      const r = s.rows[selectedIndex()]
      return task(() => openCrop(get(r.raw), r.id))
    }
    if (a === 'edit') {
      const r = s.rows.find((row) => row.id === v) || s.rows[i]
      if (!r) return
      return task(() => openCrop(get(r.raw), r.id))
    }
    return task(() => openCrop(a === 'open' ? files[i] : panelRaws()[0], null))
  } else if (a.startsWith('page') || a === 'row') {
    if (a === 'row' && mode === 2 && selId === v) return
    if (a === 'row') selId = v
    mode = a === 'row' ? 2 : +a.at(-1)
    focus = false
    draft = null
    if (mode > 1 && mode !== 5 && !s.rows.length) toast('先从原图库选择一张发光图，确认裁剪后即可组图')
  } else if (a.startsWith('bca')) {
    return handleBcaAction(a, v)
  } else if (a === 'commit') return task(commit)
  else if (a === 'tool') {
    setDraftTool(draft && v !== 'crop' && draft.tool === v ? 'crop' : v)
    return
  } else if (a === 'alignheight') {
    if (!draft || !draft.box || !s.rows.length) return
    const ratios = s.rows
      .filter((r) => !Array.isArray(r.bands) || r.bands.length < 2)
      .map((r) => r.box.h / Math.max(1, r.box.w))
      .sort((a, b) => a - b)
    const refRatio = ratios.length
      ? ratios[Math.floor(ratios.length / 2)]
      : s.rows[0].box.h / Math.max(1, s.rows[0].box.w)
    pushDraftUndo()
    const newH = Math.max(12, Math.round(draft.box.w * refRatio))
    const cy = draft.box.y + draft.box.h / 2
    draft.box = clip(
      { x: draft.box.x, y: Math.round(cy - newH / 2), w: draft.box.w, h: newH },
      draft.leveling.canvasW,
      draft.leveling.canvasH,
    )
    draft.boxSource = 'manual'
    updateDraftBoxCheck()
    runMultiBandCheck()
    updateOverlaysOnly()
    refreshAsideOnly()
    toast('已按本 Panel 单带参考比例对齐裁剪框高度（不拉伸像素）')
    return
  } else if (a === 'nudge') {
    if (!draft) return
    draft.nudgeStep = Number(v) || 1
    prefs.nudgeStep = draft.nudgeStep
    savePrefs()
    refreshAsideOnly()
    return
  } else if (a === 'cropzoom') {
    if (!draft) return
    zoomDraftAt(v === 'in' ? 1.35 : 1 / 1.35)
    return
  } else if (a === 'cropzoomreset') {
    if (!draft) return
    draft.view = { mode: 'membrane', box: membraneViewBox() }
    applyViewBoxDirectly()
    return
  } else if (a === 'togglewheelzoom') {
    cropWheelZoom = !cropWheelZoom
    prefs.cropWheelZoom = cropWheelZoom
    savePrefs()
    for (const b of $$('[data-act=togglewheelzoom]')) {
      b.className = cropWheelZoom ? 'blue' : 'outline'
    }
    toast(cropWheelZoom ? '已开启图片区滚轮直接缩放（已记住默认）' : '已关闭直接滚轮缩放（仍支持触控板双指捏合 / ⌘+滚轮）')
    return
  } else if (a === 'toggleexpand') {
    cropExpandSide = cropExpandSide === v ? null : v
    render()
    return
  } else if (a === 'togglecroplayout') {
    cropLayout = cropLayout === 'side' ? 'stack' : 'side'
    try {
      localStorage.setItem('gelfig_crop_layout', cropLayout)
    } catch {}
    render()
    toast(cropLayout === 'side' ? '已切换为左右并排视图' : '已切换为上下叠放视图')
    return
  } else if (a === 'togglemirror') {
    saveState()
    s.mirrorLayout = !s.mirrorLayout
    saveAutosave()
    render()
    toast(s.mirrorLayout ? '已镜像排布：左侧 kDa / 分组，右侧蛋白名' : '已恢复默认：左侧蛋白名，右侧 kDa / 分组')
    return
  } else if (a === 'setprefix') {
    saveState()
    const nextPre = v || ''
    s.labelPrefix = nextPre
    saveAutosave()
    render()
    if (!nextPre) {
      toast('已清除统一蛋白名前缀')
    } else {
      const preRegex = /^(α-|anti-|IB:\s*)/i
      const labels = (s.rows || []).flatMap((r) => {
        const named = Array.isArray(r.bands)
          ? r.bands.filter((b) => b && typeof b.name === 'string' && b.name.trim()).map((b) => b.name.trim())
          : []
        return named.length ? named : r.label ? [String(r.label).trim()] : []
      })
      const skipped = [...new Set(labels.filter((name) => preRegex.test(name)))]
      const preDisp = nextPre.trim()
      if (!labels.length) {
        toast('已设置前缀「' + preDisp + '」，添加条带后自动生效')
      } else if (skipped.length === labels.length) {
        toast('当前蛋白名已带 α- / anti- / IB: 前缀，已自动跳过（避免重复添加）')
      } else if (skipped.length > 0) {
        const sample = skipped.slice(0, 3).join('、') + (skipped.length > 3 ? ' 等' : '')
        toast('已应用「' + preDisp + '」；' + skipped.length + ' 项已含前缀（' + sample + '）已自动跳过')
      } else {
        toast('已为当前 Panel 统一添加前缀「' + preDisp + '」')
      }
    }
    return
  } else if (a === 'resetcrop') {
    if (!draft) return
    pushDraftUndo()
    draft.leveling = { angleDeg: 0, p1: null, p2: null, canvasW: draft.raw.w, canvasH: draft.raw.h }
    draft.adjust = defaultDisplayAdjust()
    draft.exclusions = []
    draft.markers = []
    draft.rawData = draft.origRawData
    draft.mergeData = draft.origMergeData
    draft.rawUrl = draft.origRawUrl
    draft.mergeUrl = draft.origMergeUrl
    runAutoDetect(false)
    draft.view = { mode: 'membrane', box: membraneViewBox() }
    render()
    return '已一键还原裁剪框、调平角度、禁选区与亮度为默认自动识别状态'
  } else if (a === 'reestlanes') {
    if (!draft) return
    toast('正在按本次实验内参测定并锁定全 Panel 样品泳道数…')
    estimatePanelSampleLanes(draft).then((res) => {
      if (!draft) return
      if (res && res.lanes >= 2) {
        draft.count = res.lanes
        draft._userEditedCount = true
        s.laneCountLocked = true
        s.laneCountSource = res.source || ''
        if (res.fileId && res.isLC && !s.loadingControlFileId) s.loadingControlFileId = res.fileId
        setPanelLaneCount(res.lanes)
        updateOverlaysOnly()
        render()
        const tagTxt = res.isLC ? '内参 ' + res.source : res.source
        toast('已按 ' + tagTxt + ' 锁定本 Panel 为 ' + res.lanes + ' 条样品泳道')
      } else {
        toast('未能可靠识别样品泳道数，请直接在上方「样品泳道」框手动输入')
      }
    })
    return
  } else if (a === 'toggleviewmode') {
    if (!draft) return
    if (draft.view.mode === 'fit') {
      draft.view = { mode: 'membrane', box: membraneViewBox() }
    } else {
      draft.view = { mode: 'fit', box: [0, 0, draft.leveling.canvasW, draft.leveling.canvasH] }
    }
    applyViewBoxDirectly()
    for (const b of $$('[data-act=toggleviewmode]')) {
      b.textContent = draft.view.mode === 'fit' ? '膜区' : '全画幅'
      b.className = draft.view.mode === 'fit' ? 'blue' : 'outline'
    }
    for (const b of $$('[data-act=viewzoom]')) b.className = 'outline'
    return
  } else if (a === 'viewmem') {
    if (!draft) return
    draft.view = { mode: 'membrane', box: membraneViewBox() }
    applyViewBoxDirectly()
    for (const b of $$('[data-act=toggleviewmode]')) {
      b.textContent = '切至全画幅'
      b.className = 'outline'
    }
    for (const b of $$('[data-act=viewzoom]')) b.className = 'outline'
    return
  } else if (a === 'viewfit') {
    if (!draft) return
    draft.view = { mode: 'fit', box: [0, 0, draft.leveling.canvasW, draft.leveling.canvasH] }
    applyViewBoxDirectly()
    for (const b of $$('[data-act=toggleviewmode]')) {
      b.textContent = '返回膜区视图'
      b.className = 'blue'
    }
    for (const b of $$('[data-act=viewzoom]')) b.className = 'outline'
    return
  } else if (a === 'viewzoom') {
    if (!draft || !draft.box) return
    const b = draft.box
    const cw = draft.leveling.canvasW
    const ch = draft.leveling.canvasH
    const w = Math.min(cw, Math.max(b.w * 1.45, cw * 0.25))
    const h = Math.min(ch, Math.max(b.h * 1.8, w * 0.35))
    const x = Math.max(0, Math.min(cw - w, b.x + (b.w - w) / 2))
    const y = Math.max(0, Math.min(ch - h, b.y + (b.h - h) / 2))
    draft.view = { mode: 'zoom', box: [x, y, w, h] }
    applyViewBoxDirectly()
    for (const b of $$('[data-act=toggleviewmode]')) {
      b.textContent = '切至全画幅'
      b.className = 'outline'
    }
    for (const b of $$('[data-act=viewzoom]')) b.className = 'blue'
    return
  } else if (a === 'redetect') {
    if (!draft) return
    pushDraftUndo()
    runDraftAnalysis({ keepBox: false, keepExclusions: true })
    draft.checked = false
    updateOverlaysOnly()
    refreshAsideOnly()
    toast(draft.analysis?.ok ? '已重新识别安全选区' : '未通过安全核查，请手动框选')
    return
  } else if (a === 'toggleautolevel') {
    autoLevelEnabled = !autoLevelEnabled
    try {
      localStorage.setItem('gelfig_auto_level_v1', autoLevelEnabled ? '1' : '0')
    } catch {}
    render()
    toast(autoLevelEnabled ? '已开启「进入裁剪时自动调平」' : '已关闭自动调平（默认保持 0° 原像素）')
    return
  } else if (a === 'autolevelnow') {
    if (!draft) return
    // Measure on base image (with current rot180 orientation, 0° fine tilt) so repeated clicks don't compound error
    const keepRot = !!draft.leveling.rot180
    const baseLev = computeLeveling(draft.f.w, draft.f.h, null, null, 0, keepRot)
    const baseAnalysis = draft.mergeData ? analyzePair(draft.eclData, draft.mergeData, { leveling: baseLev }) : null
    const baseMemTilt = baseAnalysis?.membranes?.[baseAnalysis.membraneIndex]?.tiltDeg || 0
    const baseBox = baseAnalysis?.box || draft.box
    const baseEcl = keepRot ? rotateImage180(draft.eclData) : draft.eclData
    const lev = estimateAutoLevelAngle(baseEcl, baseBox, baseMemTilt)
    if (lev && Math.abs(lev.angleDeg) >= 0.6) {
      draft.autoLevelInfo = lev
      applyLevelingUpdate(computeLeveling(draft.f.w, draft.f.h, null, null, lev.angleDeg, keepRot))
      const srcTxt = lev.source === 'band' ? '主条带' : '膜边界'
      toast('已按' + srcTxt + '自动调平 ' + (keepRot ? '180° + ' : '') + lev.angleDeg.toFixed(2) + '°')
    } else {
      toast(keepRot ? '当前条带已基本水平（倾角 < 0.6°），保持 180° 无损原像素' : '当前条带已基本水平（倾角 < 0.6°），保持 0° 原像素')
    }
    return
  } else if (a === 'rulerZero') {
    if (!draft) return
    draft.autoLevelInfo = null
    if (draft.leveling.rot180 && Math.abs(draft.leveling.angleDeg || 0) >= 1e-4) {
      applyLevelingUpdate(computeLeveling(draft.f.w, draft.f.h, null, null, 0, true))
      toast('微调角度已归零（保持 180° 无损原像素）')
    } else {
      applyLevelingUpdate(identityLeveling(draft.f.w, draft.f.h))
      toast('已归零至 0° 原像素')
    }
    return
  } else if (a === 'togglerot180') {
    if (!draft) return
    const nextRot = !draft.leveling.rot180
    const nextLev = computeLeveling(
      draft.f.w,
      draft.f.h,
      draft.leveling.p1,
      draft.leveling.p2,
      draft.leveling.angleDeg,
      nextRot,
    )
    applyLevelingUpdate(nextLev)
    toast(nextRot ? '已无损旋转 180°（ECL 与 Merge 同步，可另存新 TIFF）' : '已恢复原始方向')
    return
  } else if (a === 'saverot180') {
    if (!draft || !draft.eclData) return
    ;(async () => {
      const rotName = (name) => String(name || 'blot').replace(/\.[^.]+$/, '') + '_rot180.tif'
      const rotEcl = rotateImage180(draft.eclData)
      const eclTif = new Blob([encodeTiffGray8(rotEcl.pixels, rotEcl.w, rotEcl.h, 300)], { type: 'image/tiff' })
      const eclName = rotName(draft.f.name)
      await save(eclTif, eclName)
      let savedCount = 1
      if (draft.mergeData && draft.m) {
        await new Promise((res) => setTimeout(res, 180))
        const rotMerge = rotateImage180(draft.mergeData)
        const mergeTif = new Blob([encodeTiffGray8(rotMerge.pixels, rotMerge.w, rotMerge.h, 300)], { type: 'image/tiff' })
        const mergeName = rotName(draft.m.name)
        await save(mergeTif, mergeName)
        savedCount = 2
      }
      toast(
        savedCount > 1
          ? '已无损另存 2 个 180° 旋转原图（ECL + Merge），未覆盖原文件'
          : '已无损另存 180° 旋转原图：' + eclName + '（未覆盖原文件）',
      )
    })()
    return
  } else if (a === 'rulerUndo') {
    if (!draft || !draft.rulerHistory.length) return
    const prev = draft.rulerHistory.pop()
    draft.leveling = prev
    draft.rulerPendingP1 = null
    draft.tool = 'crop'
    draft.checked = false
    rebuildDraftImages(true)
    runDraftAnalysis({ keepBox: false, keepExclusions: false })
    setDefaultDraftView()
    render()
    return
  } else if (a === 'delex') {
    if (!draft) return
    pushDraftUndo()
    draft.exclusions.splice(i, 1)
    updateDraftBoxCheck()
    updateOverlaysOnly()
    refreshAsideOnly()
    return
  } else if (a === 'pickkda') {
    if (!draft) return
    draft.markerPickKda = Number(v)
    prefs.markerPickKda = draft.markerPickKda
    savePrefs()
    setDraftTool('marker', true)
    refreshAsideOnly()
    return
  } else if (a === 'openmkpresets') {
    openMarkerPresetDialog()
    return
  } else if (a === 'editmkpreset') {
    openMarkerPresetDialog(decodeURIComponent(v || ''))
    return
  } else if (a === 'setdefmkpreset') {
    const name = decodeURIComponent(v || '')
    if (!Object.prototype.hasOwnProperty.call(prefs.markerPresets, name)) return
    prefs.markerPreset = name
    prefs.markerPickKda = resolveDefaultMarkerPickKda(prefs.markerPresets, name, prefs.markerPickKda)
    savePrefs()
    if (draft) {
      draft.markerPreset = name
      draft.markerPickKda = prefs.markerPickKda
      refreshAsideOnly()
    }
    openMarkerPresetDialog()
    toast('已将「' + name + '」设为默认 Marker 预设')
    return
  } else if (a === 'addcommmkpreset') {
    const name = decodeURIComponent(v || '')
    const vals = COMMERCIAL_MARKER_CATALOG[name]
    if (!vals) return
    prefs.markerPresets[name] = [...vals]
    customPresets = prefs.markerPresets
    prefs.markerPreset = name
    prefs.markerPickKda = resolveDefaultMarkerPickKda(prefs.markerPresets, name, prefs.markerPickKda)
    savePrefs()
    if (draft) {
      draft.markerPreset = name
      draft.markerPickKda = prefs.markerPickKda
      refreshAsideOnly()
    }
    openMarkerPresetDialog()
    toast('已添加「' + name + '」并设为默认')
    return
  } else if (a === 'delmkpreset') {
    const name = decodeURIComponent(v || '')
    const keys = Object.keys(prefs.markerPresets)
    if (keys.length <= 1 || !Object.prototype.hasOwnProperty.call(prefs.markerPresets, name)) return
    delete prefs.markerPresets[name]
    customPresets = prefs.markerPresets
    if (prefs.markerPreset === name) {
      prefs.markerPreset = resolveDefaultMarkerPreset(prefs.markerPresets, '')
      prefs.markerPickKda = resolveDefaultMarkerPickKda(prefs.markerPresets, prefs.markerPreset, prefs.markerPickKda)
    }
    savePrefs()
    if (draft) {
      if (draft.markerPreset === name) {
        draft.markerPreset = prefs.markerPreset
        draft.markerPickKda = prefs.markerPickKda
      }
      refreshAsideOnly()
    }
    openMarkerPresetDialog()
    toast('已移除「' + name + '」')
    return
  } else if (a === 'savemkpreset') {
    const orig = ($('#mk-preset-orig')?.value || '').trim()
    const name = ($('#mk-preset-name')?.value || '').trim()
    const kdasText = ($('#mk-preset-kdas')?.value || '').trim()
    if (!name) return toast('请先输入 Marker 预设名称')
    const parsed = parseMarkerLadderList(kdasText)
    if (!parsed.length && name !== '自定义') return toast('请输入至少一个有效 kDa 数值（1–2000，用逗号或空格分隔）')
    if (orig && orig !== name && Object.prototype.hasOwnProperty.call(prefs.markerPresets, orig)) {
      delete prefs.markerPresets[orig]
    }
    prefs.markerPresets[name] = parsed
    customPresets = prefs.markerPresets
    prefs.markerPreset = name
    prefs.markerPickKda = resolveDefaultMarkerPickKda(prefs.markerPresets, name, prefs.markerPickKda)
    savePrefs()
    if (draft) {
      draft.markerPreset = name
      draft.markerPickKda = prefs.markerPickKda
      refreshAsideOnly()
    }
    openMarkerPresetDialog()
    toast(orig ? '已更新「' + name + '」并设为默认' : '已保存自定义预设「' + name + '」并设为默认')
    return
  } else if (a === 'resetmkpresets') {
    prefs.markerPresets = cloneDefaultMarkerPresets()
    customPresets = prefs.markerPresets
    prefs.markerPreset = resolveDefaultMarkerPreset(prefs.markerPresets, prefs.markerPreset)
    prefs.markerPickKda = resolveDefaultMarkerPickKda(prefs.markerPresets, prefs.markerPreset, prefs.markerPickKda)
    savePrefs()
    if (draft) {
      draft.markerPreset = resolveDefaultMarkerPreset(prefs.markerPresets, draft.markerPreset)
      draft.markerPickKda = resolveDefaultMarkerPickKda(prefs.markerPresets, draft.markerPreset, draft.markerPickKda)
      refreshAsideOnly()
    }
    openMarkerPresetDialog()
    toast('已恢复默认商品化 Marker 列表')
    return
  } else if (a === 'delmk') {
    if (!draft) return
    pushDraftUndo()
    draft.markers = draft.markers.filter((mk) => mk.id !== v)
    updateOverlaysOnly()
    refreshAsideOnly()
    return
  } else if (a === 'importmk') {
    if (!draft) return
    pushDraftUndo()
    let added = 0
    for (const ex of draft.exclusions || []) {
      for (const b of ex.bands || []) {
        const orig = inversePoint({ x: b.x, y: b.y }, draft.leveling)
        draft.markers.push({
          id: crypto.randomUUID(),
          x: Math.round(orig.x * 10) / 10,
          y: Math.round(orig.y * 10) / 10,
          kda: 0,
          ladderSide: ex.side || 'other',
          ladderPreset: draft.markerPreset,
          source: 'auto_candidate',
          confirmed: false,
        })
        added++
      }
    }
    setDraftTool('marker', true)
    updateOverlaysOnly()
    refreshAsideOnly()
    toast(added ? '已导入 ' + added + ' 个未确认候选点，请输入 kDa 后勾选确认' : '未检测到候选梯带')
    return
  } else if (a === 'splitBands') {
    if (!draft || !draft.detectedBands?.bands?.length) return
    pushDraftUndo()
    const names = suggestSubBandNames(draft.label, draft.detectedBands.bands)
    draft.bands = draft.detectedBands.bands.map((b, idx) => ({
      id: 'b-' + idx + '-' + Date.now(),
      name: names[idx],
      kda: b.estKDa || null,
      marker: 'tick',
      t: b.t,
    }))
    const kdas = draft.bands.map((b) => b.kda).filter(Boolean)
    if (kdas.length) draft.targetKDaText = kdas.join(', ')
    updateOverlaysOnly(false)
    refreshAsideOnly()
    toast('已拆分 ' + draft.bands.length + ' 条子条带标注')
    return
  } else if (a === 'autodetectbands') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    const r = s.rows[curIdx]
    const f = get(r.raw)
    if (!f) return
    return task(async () => {
      const eclData = await load(f)
      const det = detectVerticalBandsInBox(eclData, r.box, r.leveling, r.markers)
      if (!det.bands.length) return '当前裁切区域内未检测到明显条带'
      saveState()
      const names = suggestSubBandNames(r.label, det.bands)
      r.bands = det.bands.map((b, idx) => ({
        id: 'b-' + idx + '-' + Date.now(),
        name: names[idx],
        kda: b.estKDa || null,
        marker: 'tick',
        t: b.t,
      }))
      const kdas = r.bands.map((b) => b.kda).filter(Boolean)
      if (kdas.length) r.targetKDa = kdas.length > 1 ? kdas.join(', ') : kdas[0]
      saveAutosave()
      render()
      return '已检测到 ' + r.bands.length + ' 条条带，可修改名称或拖动品红圆点微调'
    })
  } else if (a === 'addBand') {
    if (!draft) return
    pushDraftUndo()
    const idx = draft.bands.length
    draft.bands.push({
      id: 'b-' + idx + '-' + Date.now(),
      name: draft.label ? draft.label + '-' + (idx + 1) : 'Band ' + (idx + 1),
      kda: null,
      marker: 'tick',
      t: idx === 0 ? 0.3 : idx === 1 ? 0.72 : 0.5,
    })
    updateOverlaysOnly(false)
    refreshAsideOnly()
    return
  } else if (a === 'delband') {
    if (!draft) return
    pushDraftUndo()
    draft.bands.splice(i, 1)
    updateOverlaysOnly(false)
    refreshAsideOnly()
    return
  } else if (a === 'clearBands') {
    if (!draft) return
    pushDraftUndo()
    draft.bands = []
    updateOverlaysOnly(false)
    refreshAsideOnly()
    return
  } else if (a === 'pickdgroup') {
    if (!draft) return
    draft.group = v
    refreshAsideOnly()
    return
  } else if (a === 'normDraftLabel') {
    if (!draft) return
    draft.label = v
    refreshAsideOnly()
    return
  } else if (a === 'pickrgroup') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    saveState()
    s.rows[curIdx].group = v
    if (s.sortMode === 'auto_kda_desc') s.rows = sortRowsByGroupKDa(s.rows)
    saveAutosave()
    render()
    return
  } else if (a === 'normRowLabel') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    saveState()
    s.rows[curIdx].label = v
    saveAutosave()
    render()
    return
  } else if (a === 'addrband') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    saveState()
    const r = s.rows[curIdx]
    if (!Array.isArray(r.bands)) r.bands = []
    const idx = r.bands.length
    const names = suggestSubBandNames(r.label, [0, 1])
    r.bands.push({
      id: 'b-' + idx + '-' + Date.now(),
      name: idx < 2 ? names[idx] : r.label ? r.label + '-' + (idx + 1) : 'Band ' + (idx + 1),
      kda: null,
      marker: 'tick',
      t: idx === 0 ? 0.28 : idx === 1 ? 0.74 : 0.5,
    })
    saveAutosave()
    render()
    return
  } else if (a === 'addrbandbracket') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    saveState()
    const r = s.rows[curIdx]
    if (!Array.isArray(r.bands)) r.bands = []
    const baseName = r.label ? r.label + '(oligomer)' : 'Oligomer'
    r.bands.push({
      id: 'b-brk-' + Date.now(),
      name: baseName,
      kda: null,
      marker: 'bracket',
      t: 0.24,
      t1: 0.08,
      t2: 0.42,
    })
    saveAutosave()
    render()
    toast('已添加范围方括号标注，可调整上下百分比微调括号区间')
    return
  } else if (a === 'togglebandmk') {
    const curIdx = selectedIndex()
    const bd = s.rows[curIdx]?.bands?.[i]
    if (!bd) return
    saveState()
    const order = ['tick', 'arrow', 'bracket', 'none']
    const nextMk = order[(order.indexOf(bd.marker || 'tick') + 1) % order.length]
    bd.marker = nextMk
    if (nextMk === 'bracket') {
      const c = Number.isFinite(bd.t) ? bd.t : 0.3
      if (!Number.isFinite(bd.t1)) bd.t1 = Math.max(0.04, c - 0.14)
      if (!Number.isFinite(bd.t2)) bd.t2 = Math.min(0.96, c + 0.14)
    }
    saveAutosave()
    render()
    return
  } else if (a === 'delrband') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    saveState()
    const r = s.rows[curIdx]
    if (Array.isArray(r.bands)) r.bands.splice(i, 1)
    saveAutosave()
    render()
    return
  } else if (a === 'addnote') {
    const curIdx = selectedIndex()
    if (curIdx < 0) return
    saveState()
    const r = s.rows[curIdx]
    if (!Array.isArray(r.notes)) r.notes = []
    const usedRight = r.notes.filter((x) => x && x.side !== 'left').map((x) => Number(x.t ?? 0.5))
    const candidates = [0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6]
    const pickT = candidates.find((cand) => usedRight.every((u) => Math.abs(u - cand) >= 0.09)) ?? 0.5
    r.notes.push({ text: v || '*', side: 'right', t: pickT, color: '#000000' })
    saveAutosave()
    render()
    return
  } else if (a === 'togglenoteside') {
    const curIdx = selectedIndex()
    const nt = s.rows[curIdx]?.notes?.[i]
    if (!nt) return
    saveState()
    nt.side = nt.side === 'left' ? 'right' : 'left'
    saveAutosave()
    render()
    return
  } else if (a === 'delrnote') {
    const curIdx = selectedIndex()
    const r = s.rows[curIdx]
    if (!r || !Array.isArray(r.notes)) return
    saveState()
    r.notes.splice(i, 1)
    saveAutosave()
    render()
    return
  } else if (a === 'applyFamily') {
    if (!draft) return
    const saved = familyParams.get(familyKey(draft.f))
    if (!saved) return
    pushDraftUndo()
    draft.leveling = { ...saved.leveling }
    draft.exclusions = saved.exclusions.map((e) => ({ ...e }))
    draft.box = clip({ ...saved.box }, draft.leveling.canvasW, draft.leveling.canvasH)
    draft.boxSource = 'manual'
    draft.markers = saved.markers.map((mk) => ({ ...mk }))
    draft.markerRefSide = saved.markerRefSide || 'all'
    if (saved.group) draft.group = saved.group
    draft.checked = false
    rebuildDraftImages(true)
    runDraftAnalysis({ keepBox: true, keepExclusions: true })
    setDefaultDraftView()
    render()
    toast('已沿用同膜参数（调平、禁选区、选区与 Marker）')
    return
  } else if (a === 'apply') {
    const prev = s.rows.at(-1)
    if (!prev) return
    const prevFile = get(prev.raw)
    if (prevFile.w !== draft.f.w || prevFile.h !== draft.f.h) return toast('尺寸不同，无法套用选区')
    pushDraftUndo()
    draft.box = clip({ ...prev.box }, draft.leveling.canvasW, draft.leveling.canvasH)
    draft.boxSource = 'manual'
    draft.checked = false
    updateDraftBoxCheck()
    runMultiBandCheck()
    updateOverlaysOnly()
    refreshAsideOnly()
    return
  } else if (a === 'resort') {
    saveState()
    s.sortMode = 'auto_kda_desc'
    s.rows = sortRowsByGroupKDa(s.rows)
    saveAutosave()
    const nDirect = s.rows.filter((r) => primaryTargetKDa(r) !== null).length
    const nInferred = s.rows.filter((r) => primaryTargetKDa(r) === null && inferRowKDaFromMarkers(r) !== null).length
    if (nDirect > 0 && nInferred === 0) toast('已按组内理论分子量降序重排')
    else if (nInferred > 0 && nDirect === 0) toast('已按组内实测 Marker 分子量降序重排')
    else if (nDirect > 0 && nInferred > 0) toast('已按组内分子量降序重排（未填理论值按实测 Marker 推算）')
    else toast('已保持组内顺序（请填写理论分子量或标定实测 Marker）')
  } else if (a === 'matrix') {
    matrix = focus || !matrix
    focus = false
  } else if (a === 'focus') focus = !focus
  else if (['in', 'out', 'fit'].includes(a)) {
    zoom = a === 'fit' ? 1 : Math.max(0.5, Math.min(4, zoom + (a === 'in' ? 0.15 : -0.15)))
    return fit()
  } else if (a === 'undo' || a === 'redo') {
    if (mode === 5) {
      bcaUndoRedo(a === 'undo')
      return
    }
    if (a === 'undo' && mode === 1 && draft && draft.undoStack.length) {
      const snap = JSON.parse(draft.undoStack.pop())
      const levChanged =
        Math.abs((snap.leveling?.angleDeg || 0) - (draft.leveling?.angleDeg || 0)) > 1e-4
      draft.box = snap.box
      draft.boxSource = snap.boxSource
      draft.exclusions = snap.exclusions
      draft.markers = snap.markers
      draft.bands = snap.bands || []
      draft.leveling = snap.leveling
      draft.adjust = snap.adjust || defaultDisplayAdjust()
      if (levChanged) {
        rebuildDraftImages(true)
        setDefaultDraftView()
        render()
      } else {
        updateEclImageOnly()
        updateDraftBoxCheck()
        runMultiBandCheck()
        updateOverlaysOnly()
        refreshAsideOnly()
      }
      toast('已撤销上一步裁剪操作')
      return
    }
    const [p, n] = a === 'undo' ? [history, future] : [future, history]
    if (!p.length) return
    n.push(JSON.stringify({ panels, activePanelId, selId }))
    const snap = JSON.parse(p.pop())
    panels = snap.panels
    activePanelId = snap.activePanelId
    syncActivePanel()
    selId = snap.selId
    draft = null
    mode = s.rows.length ? 2 : 0
    saveAutosave()
  } else {
    if (a === 'addcond' && s.conditions.length >= 12) return toast('最多 12 行泳道表头')
    saveState()
    if (a === 'addcond') s.conditions.push(makeCondRow({ title: '' }))
    if (a === 'delcond') {
      s.conditions.splice(i, 1)
      cellSel = null
    }
    if (a === 'restore') Object.assign(s, defaults)
    if (a === 'switch') {
      s[v] = !s[v]
      if (v === 'border') s.preset = '自定义'
      if (v === 'showQuant' && s.showQuant && !s.rows.every((r) => quantResults.has(r.id))) {
        saveAutosave()
        return task(async () => {
          await recomputePanelQuant()
          render()
          return '已计算原始像素灰度定量并显示于图条下方'
        })
      }
    }
    if (a === 'remove' || a === 'delrow') {
      const idx = a === 'delrow' ? s.rows.findIndex((r) => r.id === v) : selectedIndex()
      if (idx >= 0) {
        const [removed] = s.rows.splice(idx, 1)
        if (selId === removed.id) selId = s.rows[Math.min(idx, s.rows.length - 1)]?.id || null
        if (draft?.editId === removed.id) draft = null
        toast('已删除「' + (removed.label || '未命名') + '」，按 Cmd/Ctrl+Z 可撤销')
      }
    }
    if (a === 'up' || a === 'down' || a === 'uprow' || a === 'downrow') {
      const idx = a.endsWith('row') ? s.rows.findIndex((r) => r.id === v) : selectedIndex()
      const j = idx + (a.startsWith('up') ? -1 : 1)
      if (idx >= 0 && j >= 0 && j < s.rows.length) {
        ;[s.rows[idx], s.rows[j]] = [s.rows[j], s.rows[idx]]
        s.sortMode = 'manual'
        selId = s.rows[j].id
        draft = null
      }
    }
    saveAutosave()
  }
  render()
}

document.onclick = (e) => {
  const a = e.target.closest('[data-act]')
  closeCtxMenu()
  if (a) {
    run(a.dataset.act)
    return
  }
  if (mode === 1 && draft) {
    const secEl = e.target.closest('aside:last-child .section[data-panel-tool]')
    if (secEl) {
      const pt = secEl.dataset.panelTool
      if (pt === 'marker' && draft.tool !== 'marker') setDraftTool('marker', true)
      else if (pt === 'crop' && draft.tool !== 'crop') setDraftTool('crop', true)
    }
  }
}

function refreshStyle() {
  const y = $('aside:last-child')?.scrollTop || 0
  render()
  const aside = $('aside:last-child')
  if (aside) aside.scrollTop = y
}

document.oninput = (e) => {
  const el = e.target
  const key = el.dataset.key
  let v = el.value

  // Densitometry fixed-height ROI slider
  if (el.id === 'q-roi-h') {
    const r = s.rows.find((x) => x.id === quantRowId)
    if (r && r.quantRoi) {
      const cfg = ensureRowRoiBoxes(r, s.count)
      const hFrac = Math.max(0.08, Math.min(0.85, Number(v) / 100))
      cfg.boxHFrac = hFrac
      cfg.boxes.forEach((b, idx) => {
        const cy = (b.y1 + b.y2) / 2
        const ny1 = Math.max(0, Math.min(1 - hFrac, cy - hFrac / 2))
        b.y1 = Math.round(ny1 * 1000) / 1000
        b.y2 = Math.round(Math.min(1, ny1 + hFrac) * 1000) / 1000
        cfg.yTops[idx] = b.y1
      })
      const valEl = $('#q-roi-h-val')
      if (valEl) valEl.textContent = Math.round(hFrac * 100) + '%'
      saveAutosave()
      runBg(() => recomputePanelQuant(r.id))
    }
    return
  }

  // Library live search (no focus loss)
  if (el.id === 'lib-search') {
    libQuery = v
    const pFiles = panelFiles()
    const list = pFiles.filter((f) => !f.merge)
    const groupsMap = Map.groupBy
      ? Map.groupBy(list, (f) => f.family)
      : list.reduce((m, f) => m.set(f.family, [...(m.get(f.family) || []), f]), new Map())
    const trashedSet = new Set(Array.isArray(s.trashedFamilies) ? s.trashedFamilies : [])
    const allFamilies = Array.from(groupsMap.values()).map((g) => {
      const usedExps = g.filter((f) => s.rows.some((r) => r.raw === f.id))
      return { items: g, done: usedExps.length > 0, usedExps, trashed: trashedSet.has(g[0].family) }
    })
    const todoCount = allFamilies.filter((x) => !x.trashed && !x.done).length
    const effectiveFilter =
      !libFilterExplicit && s.rows.length > 0 && todoCount > 0 ? 'todo' : libFilter
    const listEl = $('#lib-list')
    if (listEl) listEl.innerHTML = buildLibraryCardsHtml(allFamilies, pFiles, effectiveFilter, libQuery)
    return
  }

  // Antibody Excel table live search & cell edit
  if (el.id === 'ab-search') {
    abSearch = v
    const tb = $('#ab-tbody')
    if (tb) tb.innerHTML = buildAntibodyTableRows()
    return
  }
  if (el.id === 'toggle-nature-app') {
    natureIncludeAppendix = el.checked
    saveExportPrefs()
    return
  }
  if (el.id === 'toggle-nature-exp') {
    natureShowExposure = el.checked
    saveExportPrefs()
    return
  }
  if (el.id === 'toggle-use-subfolder') {
    exportUseSubfolder = el.checked
    exportsDialog()
    return
  }
  if (el.id === 'toggle-cosave-json') {
    exportCoSaveJson = el.checked
    saveExportPrefs()
    return
  }
  if (el.id === 'toggle-overwrite-json') {
    exportOverwriteJson = el.checked
    saveExportPrefs()
    return
  }
  if (el.id === 'export-file-prefix') {
    exportCustomPrefix = v.trim()
    return
  }
  if (el.id === 'export-dpi-sel') {
    exportDpi = Number(v) === 300 ? 300 : 600
    saveExportPrefs()
    exportsDialog()
    return
  }
  if (el.id === 'export-proj-scope') {
    exportProjectScope = v === 'current' ? 'current' : 'all'
    saveExportPrefs()
    return
  }
  if (el.id === 'toggle-export-transparent') {
    exportTransparent = el.checked
    saveExportPrefs()
    exportsDialog()
    return
  }
  if (el.id === 'nature-fig-label') {
    natureFigureLabel = v
    return
  }
  if (el.id === 'arch-search') {
    archiveSearch = v
    renderArchiveModalBody()
    return
  }
  if (el.dataset.qStartvol !== undefined) {
    const idx = Number(el.dataset.qStartvol)
    const numVal = Number(v)
    if (Number.isInteger(idx) && idx >= 0 && idx < s.count && Number.isFinite(numVal) && numVal > 0) {
      if (!Array.isArray(s.quantStartVols) || s.quantStartVols.length !== s.count) {
        s.quantStartVols = Array.from({ length: s.count }, () => quantLoadVol)
      }
      s.quantStartVols[idx] = numVal
      saveAutosave()
      render()
    }
    return
  }
  if (el.dataset.abId && el.dataset.abCol) {
    const ab = antibodies.find((x) => x.id === el.dataset.abId)
    if (ab) {
      ab[el.dataset.abCol] = v
      saveAntibodies()
      syncAntibodyDialogMeta()
    }
    return
  }

  if (el.id === 'toggle-autonorm') {
    prefs.autoNormalize = el.checked
    savePrefs()
    return
  }
  if (el.id === 'toggle-dotsync') {
    prefs.dotSyncColor = el.checked
    savePrefs()
    return
  }

  if (el.id === 'confirm') {
    draft.checked = el.checked
    const cm = $('[data-act=commit]')
    if (cm) cm.disabled = !(el.checked && draft.box && draft.label.trim() && draft.box.w >= draft.count)
    return
  }

  if (
    mode === 1 &&
    draft &&
    (el.dataset.bandName !== undefined || el.dataset.bandKda !== undefined || el.dataset.bandT !== undefined)
  ) {
    const idx = Number(el.dataset.bandName ?? el.dataset.bandKda ?? el.dataset.bandT)
    const bd = draft.bands[idx]
    if (bd) {
      if (el.dataset.bandName !== undefined) bd.name = v
      else if (el.dataset.bandKda !== undefined) {
        bd.kda = parseTargetKDa(v)
        const kdas = draft.bands.map((b) => parseTargetKDa(b.kda)).filter((n) => n !== null)
        draft.targetKDaText = kdas.join(', ')
        const dtInp = document.querySelector('input[data-key="dtarget"]')
        if (dtInp && dtInp !== el) dtInp.value = draft.targetKDaText
      } else if (el.dataset.bandT !== undefined) {
        const pct = Number(v)
        if (Number.isFinite(pct)) bd.t = Math.max(0.02, Math.min(0.98, pct / 100))
      }
      updateOverlaysOnly(false)
    }
    return
  }

  if (
    mode === 2 &&
    (el.dataset.rbandName !== undefined ||
      el.dataset.rbandKda !== undefined ||
      el.dataset.rbandT !== undefined ||
      el.dataset.rbandT1 !== undefined ||
      el.dataset.rbandT2 !== undefined)
  ) {
    const curIdx = selectedIndex()
    const r = s.rows[curIdx]
    const idx = Number(
      el.dataset.rbandName ??
        el.dataset.rbandKda ??
        el.dataset.rbandT ??
        el.dataset.rbandT1 ??
        el.dataset.rbandT2,
    )
    const bd = r?.bands?.[idx]
    if (bd) {
      if (!el.changed) {
        saveState()
        el.changed = true
      }
      if (el.dataset.rbandName !== undefined) bd.name = v
      else if (el.dataset.rbandKda !== undefined) {
        const parsedKda = parseTargetKDa(v)
        bd.kda = parsedKda
        const kdas = r.bands.map((b) => parseTargetKDa(b.kda)).filter((n) => n !== null)
        r.targetKDa = kdas.length > 1 ? kdas.join(', ') : kdas.length === 1 ? kdas[0] : null
        const tkInp = document.querySelector('input[data-key="targetKDa"]')
        if (tkInp && tkInp !== el) tkInp.value = kdas.join(', ')
        // Auto-snap vertical position t to matching real Marker kDa via log-linear interpolation
        const numKda = Number(parsedKda)
        if (Number.isFinite(numKda) && numKda > 0) {
          const ticks = getRowVisibleTicks(r)
            .map((tk) => ({ kda: Number(tk.kda), t: Number(tk.t) }))
            .filter((tk) => Number.isFinite(tk.kda) && tk.kda > 0 && Number.isFinite(tk.t))
            .sort((a, b) => b.kda - a.kda)
          let snappedT = null
          if (ticks.length >= 2) {
            const exact = ticks.find((tk) => Math.abs(tk.kda - numKda) < 0.01)
            if (exact) snappedT = exact.t
            else {
              let lo = ticks[0],
                hi = ticks[ticks.length - 1]
              for (let ti = 0; ti < ticks.length - 1; ti++) {
                if (numKda <= ticks[ti].kda && numKda >= ticks[ti + 1].kda) {
                  lo = ticks[ti]
                  hi = ticks[ti + 1]
                  break
                }
              }
              const logLo = Math.log(lo.kda),
                logHi = Math.log(hi.kda)
              if (Math.abs(logLo - logHi) > 1e-6) {
                const frac = (logLo - Math.log(numKda)) / (logLo - logHi)
                snappedT = lo.t + frac * (hi.t - lo.t)
              }
            }
          } else if (ticks.length === 1 && Math.abs(ticks[0].kda - numKda) < 0.01) {
            snappedT = ticks[0].t
          }
          if (Number.isFinite(snappedT)) {
            const clamped = Math.max(0.02, Math.min(0.98, Math.round(snappedT * 1000) / 1000))
            if (bd.marker === 'bracket') {
              const half = Math.max(0.05, ((bd.t2 ?? clamped + 0.14) - (bd.t1 ?? clamped - 0.14)) / 2)
              bd.t1 = Math.max(0.02, clamped - half)
              bd.t2 = Math.min(0.98, clamped + half)
              bd.t = clamped
            } else {
              bd.t = clamped
            }
            const tInp = $('[data-rband-t="' + idx + '"]')
            if (tInp) tInp.value = Math.round(clamped * 100)
          }
        }
      } else if (el.dataset.rbandT !== undefined) {
        const pct = Number(v)
        if (Number.isFinite(pct)) bd.t = Math.max(0.02, Math.min(0.98, pct / 100))
      } else if (el.dataset.rbandT1 !== undefined) {
        const pct = Number(v)
        if (Number.isFinite(pct)) {
          bd.t1 = Math.max(0.02, Math.min(0.95, pct / 100))
          if (Number.isFinite(bd.t2)) bd.t = (bd.t1 + bd.t2) / 2
        }
      } else if (el.dataset.rbandT2 !== undefined) {
        const pct = Number(v)
        if (Number.isFinite(pct)) {
          bd.t2 = Math.max(0.05, Math.min(0.98, pct / 100))
          if (Number.isFinite(bd.t1)) bd.t = (bd.t1 + bd.t2) / 2
        }
      }
      saveAutosave()
      redraw()
    }
    return
  }

  if (mode === 2 && (el.dataset.rnoteText !== undefined || el.dataset.rnoteT !== undefined)) {
    const curIdx = selectedIndex()
    const r = s.rows[curIdx]
    const idx = Number(el.dataset.rnoteText ?? el.dataset.rnoteT)
    const nt = r?.notes?.[idx]
    if (nt) {
      if (!el.changed) {
        saveState()
        el.changed = true
      }
      if (el.dataset.rnoteText !== undefined) nt.text = v
      else if (el.dataset.rnoteT !== undefined) {
        const pct = Number(v)
        if (Number.isFinite(pct)) nt.t = Math.max(0.02, Math.min(0.98, pct / 100))
      }
      saveAutosave()
      redraw()
    }
    return
  }

  if (mode === 1 && draft && el.dataset.mkConfirm) {
    const mk = draft.markers.find((m) => m.id === el.dataset.mkConfirm)
    if (mk) {
      if (el.checked && (!Number.isFinite(mk.kda) || mk.kda <= 0)) {
        el.checked = false
        toast('请先输入有效的 kDa 数值再勾选确认')
        return
      }
      mk.confirmed = el.checked
      updateOverlaysOnly()
      refreshAsideOnly()
    }
    return
  }
  if (mode === 1 && draft && el.dataset.mkKda) {
    const mk = draft.markers.find((m) => m.id === el.dataset.mkKda)
    if (mk) {
      const n = Number(v)
      mk.kda = Number.isFinite(n) && n > 0 ? n : 0
      if (!mk.kda) mk.confirmed = false
      updateOverlaysOnly()
    }
    return
  }

  if (!key) return

  if (key === 'palette') {
    if (COLOR_PALETTES[v]) {
      prefs.palette = v
      savePrefs()
      render()
    }
    return
  }

  if (el.type === 'number' || el.type === 'range') {
    if (v !== '' && !el.validity.valid) return
    v = v === '' ? '' : +v
  }

  // Mode 4 (Densitometry)
  if (mode === 4) {
    if (key === 'quantRefRowId') {
      s.quantRefRowId = v
      syncQuantValuesToRows()
      saveAutosave()
      render()
      return
    }
    if (key === 'quantFoldLane') {
      s.quantFoldLane = Number(v) || 0
      syncQuantValuesToRows()
      saveAutosave()
      render()
      return
    }
    if (key === 'qloadvol') {
      if (v !== '' && v > 0) {
        quantLoadVol = v
        render()
      }
      return
    }
  }

  if (mode === 1 && draft) {
    if (key === 'adjmin') {
      draft.adjust.min = Math.min(draft.adjust.max - 5, Math.max(0, v))
      updateEclImageOnly()
      return
    }
    if (key === 'adjmax') {
      draft.adjust.max = Math.max(draft.adjust.min + 5, Math.min(255, v))
      updateEclImageOnly()
      return
    }
    if (key === 'merge') {
      const m = files[+v] || null
      return task(async () => {
        draft.m = m
        draft.mergeData = m ? await load(m) : null
        draft.leveling = identityLeveling(draft.f.w, draft.f.h)
        draft.rulerHistory = []
        draft.rulerPendingP1 = null
        draft.markers = []
        draft.exclusions = null
        draft.checked = false
        rebuildDraftImages(true)
        runDraftAnalysis({ keepBox: false, keepExclusions: false })
        setDefaultDraftView()
        render()
        return m ? '已切换 Merge，旧调平与 Marker 已重置' : '已取消关联 Merge'
      })
    }
    if (key === 'membrane') {
      draft.membraneIndex = +v
      runDraftAnalysis({ keepBox: false, keepExclusions: false })
      if (draft.view.mode === 'membrane') {
        draft.view.box = membraneViewBox()
        applyViewBoxDirectly()
      }
      updateOverlaysOnly()
      refreshAsideOnly()
      return
    }
    if (key === 'interval') {
      draft.intervalIndex = +v
      runDraftAnalysis({ keepBox: false, keepExclusions: true })
      updateOverlaysOnly()
      refreshAsideOnly()
      return
    }
    if (key === 'mkpreset') {
      draft.markerPreset = v
      const vals = customPresets[v] || []
      if (vals.length && !vals.includes(Number(draft.markerPickKda))) draft.markerPickKda = vals[0]
      prefs.markerPreset = v
      if (Number(draft.markerPickKda) > 0) prefs.markerPickKda = Number(draft.markerPickKda)
      savePrefs()
      setDraftTool('marker', true)
      refreshAsideOnly()
      return
    }
    if (key === 'mkpick') {
      draft.markerPickKda = v === '' ? '' : +v
      if (Number(draft.markerPickKda) > 0 && Number(draft.markerPickKda) <= 2000) {
        prefs.markerPickKda = Number(draft.markerPickKda)
        savePrefs()
      }
      setDraftTool('marker', true)
      return
    }
    if (key === 'mkside') {
      draft.markerRefSide = v
      prefs.markerRefSide = v
      savePrefs()
      updateOverlaysOnly()
      refreshAsideOnly()
      return
    }
    if (key === 'angle') {
      if (v === '') return
      const nextLev = computeLeveling(draft.f.w, draft.f.h, draft.leveling.p1, draft.leveling.p2, v, !!draft.leveling.rot180)
      applyLevelingUpdate(nextLev)
      return
    }
    if (key.startsWith('box')) {
      if (v === '' || !draft.box) return
      setDraftTool('crop', true)
      draft.box = clip(
        { ...draft.box, [key.at(-1)]: v },
        draft.leveling.canvasW,
        draft.leveling.canvasH,
      )
      draft.boxSource = 'manual'
      updateDraftBoxCheck()
      updateOverlaysOnly()
      return
    }
    if (key === 'dtarget') {
      draft.targetKDaText = v
      const mwList = parseTargetKDaList(v)
      if (Array.isArray(draft.bands) && draft.bands.length) {
        draft.bands.forEach((b, bi) => {
          b.kda = mwList[bi] ?? null
          const bInp = document.querySelector('input[data-band-kda="' + bi + '"]')
          if (bInp && bInp !== el) bInp.value = b.kda ?? ''
        })
      }
      return
    }
    if (key === 'dantibody') {
      draft.antibodyId = v
      const ab = antibodies.find((a) => a.id === v)
      if (ab?.mw) {
        draft.targetKDaText = ab.mw
        const mwList = parseTargetKDaList(ab.mw)
        if (Array.isArray(draft.bands) && draft.bands.length) {
          draft.bands.forEach((b, bi) => {
            b.kda = mwList[bi] ?? null
          })
        }
        toast('已自动填入理论分子量 ' + ab.mw + ' kDa')
      }
      refreshAsideOnly()
      return
    }
    if (key === 'switchExp') {
      task(() => switchDraftExposure(+v))
      return
    }
    if (key === 'panellc') {
      s.loadingControlFileId = String(v || '')
      toast(s.loadingControlFileId ? '已切换本次实验内参，正在自动测道修正…' : '已切回自动识别内参，正在重新测道…')
      estimatePanelSampleLanes(draft, { forceFileId: s.loadingControlFileId }).then((res) => {
        if (!draft) return
        if (res && res.lanes >= 2) {
          s.laneCountLocked = true
          s.laneCountSource = res.source || ''
          draft.count = res.lanes
          draft._userEditedCount = true
          setPanelLaneCount(res.lanes)
          updateOverlaysOnly()
          render()
          const tagTxt = res.isLC ? '内参 ' + res.source : res.source
          toast('已按 ' + tagTxt + ' 修正并锁定本 Panel 为 ' + res.lanes + ' 条样品泳道')
        } else {
          render()
          toast('所选图像未能可靠测出泳道数，请手动调整上方「样品泳道」')
        }
      })
      return
    }
    if (key === 'dcount') {
      if (v === '') return
      draft._userEditedCount = true
      s.laneCountLocked = true
      s.laneCountSource = '手动设定'
      if (s.rows.length) saveState()
      draft.count = v
      setPanelLaneCount(v)
      updateOverlaysOnly()
      return
    }
    draft[key.slice(1)] = v
    draft.checked = false
    const cf = $('#confirm')
    if (cf) cf.checked = false
    const cm = $('[data-act=commit]')
    if (cm) cm.disabled = true
    return
  }

  // Mode 2 (Compose)
  if (key === 'panelCount') {
    if (v === '') return
    saveState()
    setPanelLaneCount(v)
    render()
    return
  }
  if (!el.changed) {
    saveState()
    el.changed = true
  }
  const [k, i, j] = key.split(':')
  const curIdx = selectedIndex()
  if (k === 'rswitchExp') {
    const newF = files[+v]
    const r = s.rows[curIdx]
    if (newF && r) {
      return task(async () => {
        const img = await load(newF)
        const m = match(newF, panelFiles()).auto || match(newF, files).auto
        r.raw = newF.id
        if (m) r.merge = m.id
        cache.set(r.id, raster(img, r.box, Infinity, r.leveling, 255, r.adjust))
        quantResults.delete(r.id)
        saveAutosave()
        render()
        return '已一键切换至曝光 ' + newF.exposure + '（保留原裁剪框、调平与 Marker）'
      })
    }
    return
  }
  if (k === 'title') s.conditions[i].title = v
  else if (k === 'cell') {
    const condRow = s.conditions[i]
    condRow.cells[j] = v
    const richEl = el.parentElement?.querySelector('.cell-rich')
    if (richEl) {
      const hasM = /\*[^*]+\*|\^\{[^}]+\}|_\{[^}]+\}/.test(v || '')
      el.classList.toggle('has-rich', hasM)
      richEl.classList.toggle('is-plain', !hasM)
      richEl.innerHTML = hasM ? richTextToHtml(v) : ''
    }
    if (condRow.kind === 'dots' || String(condRow.kind || '').startsWith('wedge')) {
      const hasAny = condRow.cells.some((cv) => String(cv || '').trim())
      const nextPh = hasAny ? '' : condRow.kind === 'dots' ? '+/-' : '同字连三角'
      for (const sib of $$('input[data-cell-r="' + i + '"]')) {
        if (sib.placeholder !== nextPh) sib.placeholder = nextPh
      }
    }
  } else if (k === 'rantibody') {
    s.rows[curIdx].antibodyId = v
    const ab = antibodies.find((a) => a.id === v)
    if (ab?.mw) {
      const mwList = parseTargetKDaList(ab.mw)
      s.rows[curIdx].targetKDa = mwList.length > 1 ? mwList.join(', ') : mwList[0] ?? null
      if (Array.isArray(s.rows[curIdx].bands) && s.rows[curIdx].bands.length) {
        s.rows[curIdx].bands.forEach((b, bi) => {
          b.kda = mwList[bi] ?? null
        })
      }
      toast('已自动填入理论分子量 ' + ab.mw + ' kDa')
    }
  } else if (k === 'targetKDa') {
    const mwList = parseTargetKDaList(v)
    s.rows[curIdx].targetKDa =
      mwList.length > 1 ? mwList.join(', ') : mwList.length === 1 ? mwList[0] : null
    if (Array.isArray(s.rows[curIdx].bands) && s.rows[curIdx].bands.length) {
      s.rows[curIdx].bands.forEach((b, bi) => {
        b.kda = mwList[bi] ?? null
        const rbInp = document.querySelector('input[data-rband-kda="' + bi + '"]')
        if (rbInp && rbInp !== el) rbInp.value = b.kda ?? ''
      })
    }
    if (s.sortMode === 'auto_kda_desc') {
      s.rows = sortRowsByGroupKDa(s.rows)
      $('aside:first-child').outerHTML = sidebar()
      bindLayerDragEvents()
    }
  } else if (['label', 'group'].includes(k)) {
    s.rows[curIdx][k] = v
    if (k === 'group' && s.sortMode === 'auto_kda_desc') s.rows = sortRowsByGroupKDa(s.rows)
  } else if (k === 'cellLine') {
    // Fix focus loss: update state & canvas in place without destroying DOM!
    s.cellLine = v
    const wrap = $('#cellline-pos-wrap')
    if (wrap) wrap.style.display = v.trim() ? '' : 'none'
    saveAutosave()
    redraw()
    return
  } else {
    s[k] = v
    if (k === 'preset' && v !== '自定义') {
      if (LAYOUT_PRESET_MAP[v]) {
        Object.assign(s, LAYOUT_PRESET_MAP[v])
        try { localStorage.setItem(LAST_PRESET_KEY, v) } catch {}
      }
    }
    if (['gap', 'groupgap', 'frame', 'font', 'size'].includes(k)) {
      s.preset = '自定义'
      const pr = $('[data-key=preset]')
      if (pr) pr.value = '自定义'
    }
  }
  saveAutosave()
  if (el.tagName === 'SELECT') refreshStyle()
  else redraw()
}

document.addEventListener('focusout', (e) => {
  const el = e.target
  const k = el.dataset.key
  if (!k) return
  el.changed = false
  if (mode === 1 && draft && k.startsWith('box') && draft.box) {
    el.value = draft.box[k.at(-1)]
    runMultiBandCheck()
    updateOverlaysOnly()
    refreshAsideOnly()
  } else if (mode === 1 && draft && k === 'dgroup') {
    rememberGroup(draft.group)
  } else if (mode === 1 && draft && k === 'dlabel') {
    refreshAsideOnly()
  } else if (mode === 1 && draft && el.type === 'number' && k === 'dcount') {
    el.value = draft.count
  } else if (mode === 2 && el.type === 'number' && k !== 'targetKDa') {
    el.value = s[k]
  }
  if (mode === 2 && (k === 'label' || k === 'group' || k === 'targetKDa')) {
    if (k === 'group') rememberGroup(s.rows[selectedIndex()]?.group)
    $('aside:first-child').outerHTML = sidebar()
    bindLayerDragEvents()
  }
})

document.addEventListener('copy', (e) => {
  if (mode !== 2 || !cellSel) return
  const activeEl = document.activeElement
  if (!activeEl?.dataset?.key?.startsWith('cell:')) return
  const rMin = Math.min(cellSel.r1, cellSel.r2)
  const rMax = Math.max(cellSel.r1, cellSel.r2)
  const cMin = Math.max(0, Math.min(cellSel.c1, cellSel.c2))
  const cMax = Math.max(cellSel.c1, cellSel.c2)
  if (cMax < 0) return
  if (rMin === rMax && cMin === cMax && activeEl.selectionStart !== activeEl.selectionEnd) return
  e.preventDefault()
  const lines = []
  for (let r = rMin; r <= rMax; r++) {
    const rowVals = []
    for (let c = cMin; c <= cMax; c++) {
      rowVals.push(s.conditions[r]?.cells?.[c] || '')
    }
    lines.push(rowVals.join('\t'))
  }
  e.clipboardData.setData('text/plain', lines.join('\n'))
  toast('已复制 ' + (rMax - rMin + 1) + '×' + (cMax - cMin + 1) + ' 单元格')
})

document.onpaste = (e) => {
  const key = e.target.dataset.key || '',
    txt = e.clipboardData.getData('text/plain')
  if (!key.startsWith('cell:')) return
  const hasMulti = /[\n\t]/.test(txt)
  const multiSelected = cellSel && (cellSel.r1 !== cellSel.r2 || cellSel.c1 !== cellSel.c2)
  if (!hasMulti && !multiSelected) return
  e.preventDefault()
  const [, a, b] = key.split(':').map(Number)
  const startR = cellSel ? Math.min(cellSel.r1, cellSel.r2) : a
  const startC = cellSel ? Math.max(0, Math.min(cellSel.c1, cellSel.c2)) : b
  const rows = txt
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .map((r) => r.split('\t'))
  if (rows.length === 1 && rows[0].length === 1 && multiSelected) {
    const val = rows[0][0].slice(0, 36)
    const rMin = Math.min(cellSel.r1, cellSel.r2)
    const rMax = Math.max(cellSel.r1, cellSel.r2)
    const cMin = Math.max(0, Math.min(cellSel.c1, cellSel.c2))
    const cMax = Math.max(cellSel.c1, cellSel.c2)
    saveState()
    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        if (s.conditions[r]) s.conditions[r].cells[c] = val
      }
    }
    saveAutosave()
    render()
    return
  }
  if (
    startR + rows.length > 12 ||
    rows.some((r) => r.length + startC > s.count || r.some((c) => c.length > 36))
  )
    return toast('粘贴范围超出泳道数、12 行或单格 36 字限制')
  saveState()
  rows.forEach((r, i) => {
    if (!s.conditions[i + startR]) s.conditions.push(makeCondRow({ title: '' }))
    r.forEach((v, j) => (s.conditions[i + startR].cells[j + startC] = v))
  })
  saveAutosave()
  render()
}

document.addEventListener(
  'wheel',
  (e) => {
    const inp = e.target.closest('.lane-step-inp, .lane-cnt-inp')
    if (!inp) return
    e.preventDefault()
    const delta = e.deltaY < 0 ? 1 : -1
    const cur = Number(inp.value) || s.count
    const next = Math.max(1, Math.min(30, cur + delta))
    if (next === cur) return
    if (inp.classList.contains('lane-step-inp')) {
      run('stepcount:' + delta)
    } else {
      saveState()
      setPanelLaneCount(next)
      render()
    }
  },
  { passive: false },
)

document.addEventListener(
  'wheel',
  (e) => {
    if ($('dialog').open) return
    if (mode === 1 && draft) {
      const svgEl = e.target.closest('svg[data-photo]')
      if (!svgEl) return
      if (e.ctrlKey || e.metaKey || e.altKey || cropWheelZoom) {
        e.preventDefault()
        const sensitivity = e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.012 : 0.0022
        const factor = Math.exp(-e.deltaY * sensitivity)
        zoomDraftAt(factor, e.clientX, e.clientY, svgEl)
        return
      }
      // Standard Mac/Win canvas panning: 2-finger trackpad scroll or Shift+wheel pans both views when zoomed
      const [, , vw, vh] = draft.view.box
      const zoomed = vw < draft.leveling.canvasW - 1.5 || vh < draft.leveling.canvasH - 1.5
      if (zoomed) {
        e.preventDefault()
        const dx = e.shiftKey ? e.deltaY || e.deltaX : e.deltaX
        const dy = e.shiftKey ? 0 : e.deltaY
        panDraftBy(dx, dy, svgEl)
      }
      return
    }
    if (mode === 2) {
      const stageEl = e.target.closest('.stage')
      if (!stageEl) return
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const sensitivity = e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.0022
        const factor = Math.exp(-e.deltaY * sensitivity)
        zoom = Math.max(0.5, Math.min(4, Math.round(zoom * factor * 100) / 100))
        fit()
        return
      }
      if (e.shiftKey && Math.abs(e.deltaY) > 0) {
        e.preventDefault()
        stageEl.scrollLeft += e.deltaY
      }
    }
  },
  { passive: false },
)

document.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && spaceHeld) {
    spaceHeld = false
    for (const el of $$('svg[data-photo], .stage')) el.classList.remove('panning')
  }
})

document.onkeydown = (e) => {
  if (!$('dialog').open && !e.target.matches('input,textarea,select')) {
    if (mode === 2 && selAnnId && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault()
      run('delann:' + selAnnId)
      return
    }
    if (mode === 2 && selAnnId && e.key === 'Escape') {
      selAnnId = null
      render()
      return
    }
    if (mode === 1 && draft) {
      if (e.code === 'Space' && !spaceHeld) {
        e.preventDefault()
        spaceHeld = true
        for (const el of $$('svg[data-photo]')) el.classList.add('panning')
        return
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        run('cropzoom', 'in')
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault()
        run('cropzoom', 'out')
        return
      }
      if (e.key === '0' && !e.altKey) {
        e.preventDefault()
        run('cropzoomreset')
        return
      }
    } else if (mode === 2) {
      if (e.code === 'Space' && !spaceHeld) {
        e.preventDefault()
        spaceHeld = true
        const st = $('.stage')
        if (st) st.classList.add('panning')
        return
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        run('in')
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault()
        run('out')
        return
      }
      if (e.key === '0' && !e.altKey) {
        e.preventDefault()
        run('fit')
        return
      }
    }
  }
  if (e.key === 'Escape') {
    closeCtxMenu()
    if (syntaxPopOpen) {
      closeSyntaxPopover()
      return
    }
    if (symbolPopoverOpen) {
      symbolPopoverOpen = false
      render()
      return
    }
    if (mode === 1 && draft && draft.tool !== 'crop') {
      setDraftTool('crop')
      return
    }
    if (focus) run('focus')
    return
  }
  if ($('dialog').open) return

  if (mode === 2 && e.target.matches('input[data-cell-r]')) {
    const r = Number(e.target.dataset.cellR)
    const c = Number(e.target.dataset.cellC)
    const multiSelected = cellSel && (cellSel.r1 !== cellSel.r2 || cellSel.c1 !== cellSel.c2)
    if (e.key === 'Tab') {
      e.preventDefault()
      const cleanVal = String(e.target.value || '').trim()
      if (cleanVal !== e.target.value) e.target.value = cleanVal
      if (s.conditions[r]) s.conditions[r].cells[c] = cleanVal
      redraw()
      let nr = r
      let nc = c + (e.shiftKey ? -1 : 1)
      if (nc >= s.count) { nc = 0; nr = r + 1 }
      else if (nc < 0) { nc = s.count - 1; nr = r - 1 }
      const next = $('input[data-cell-r="' + nr + '"][data-cell-c="' + nc + '"]')
      if (next) {
        cellSel = { r1: nr, c1: nc, r2: nr, c2: nc }
        next.focus()
        next.select()
        updateCellSelectionStyles()
      }
      return
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && multiSelected) {
      e.preventDefault()
      const rMin = Math.min(cellSel.r1, cellSel.r2)
      const rMax = Math.max(cellSel.r1, cellSel.r2)
      const cMin = Math.min(cellSel.c1, cellSel.c2)
      const cMax = Math.max(cellSel.c1, cellSel.c2)
      saveState()
      for (let rr = rMin; rr <= rMax; rr++) {
        for (let cc = cMin; cc <= cMax; cc++) {
          if (s.conditions[rr]) s.conditions[rr].cells[cc] = ''
        }
      }
      saveAutosave()
      render()
      return
    }
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const cleanVal = String(e.target.value || '').trim()
      if (cleanVal !== e.target.value) e.target.value = cleanVal
      if (s.conditions[r]) s.conditions[r].cells[c] = cleanVal
      const nr = r + (e.key === 'ArrowUp' ? -1 : 1)
      const next = $('input[data-cell-r="' + nr + '"][data-cell-c="' + c + '"]')
      if (next) {
        e.preventDefault()
        cellSel = { r1: nr, c1: c, r2: nr, c2: c }
        next.focus()
        next.select()
        updateCellSelectionStyles()
      }
      return
    }
  }

  if (e.target.matches('input,select,textarea')) return

  if (e.metaKey || e.ctrlKey) {
    const lk = e.key.toLowerCase()
    if (lk === 'z') {
      e.preventDefault()
      run(e.shiftKey ? 'redo' : 'undo')
      return
    }
    if (lk === 'y') {
      e.preventDefault()
      run('redo')
      return
    }
    if (lk === 's') {
      e.preventDefault()
      if (panels.some((p) => p.rows.length)) run('save')
      return
    }
    if (lk === 'e') {
      e.preventDefault()
      if (s.rows.length) run('export')
      return
    }
  }

  if (
    mode === 1 &&
    draft &&
    draft.box &&
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
  ) {
    e.preventDefault()
    const step = (draft.nudgeStep || 1) * (e.shiftKey ? 10 : 1)
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    pushDraftUndo()
    const b = draft.box
    draft.box = clip(
      e.altKey
        ? { x: b.x, y: b.y, w: Math.max(8, b.w + dx), h: Math.max(6, b.h + dy) }
        : { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h },
      draft.leveling.canvasW,
      draft.leveling.canvasH,
    )
    draft.boxSource = 'manual'
    updateDraftBoxCheck()
    updateOverlaysOnly()
  }
}

render()
checkAutoShowChangelog()


// ========== v0.7: Local Multi-Project WB Archive Library, Guide, Changelog & Feedback ==========

async function renderPanelThumbDataUrl(panelObj, prebuiltSc = null, prebuiltSvg = '') {
  const sc = prebuiltSc || scene(panelObj, cache)
  const str = prebuiltSvg || svg(sc)
  const img = new Image()
  const blob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    await new Promise((res, rej) => {
      img.onload = res
      img.onerror = rej
      img.src = url
    })
    const maxW = 1200
    const scale = Math.min(2.5, maxW / Math.max(1, sc.width))
    const cw = Math.max(120, Math.round(sc.width * scale))
    const ch = Math.max(80, Math.round(sc.height * scale))
    const c = document.createElement('canvas')
    c.width = cw
    c.height = ch
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, cw, ch)
    ctx.drawImage(img, 0, 0, cw, ch)
    return c.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function setArchiveProjectFilter(val) {
  archiveProjectFilter = val || 'ALL'
  try {
    localStorage.setItem('gelfig_archive_last_proj_v1', archiveProjectFilter)
  } catch {}
}

function ensureArchiveTreeNode(projName, secName = '未分类') {
  const pName = String(projName || '默认课题').trim() || '默认课题'
  const sName = String(secName || '未分类').trim() || '未分类'
  let p = archiveTree.find((x) => x.name === pName)
  if (!p) {
    p = { name: pName, sections: ['Fig 1', 'Fig 2', '补充重复', '未分类'] }
    archiveTree = [...archiveTree, p]
  }
  if (!p.sections.includes(sName)) p.sections.push(sName)
  saveArchiveProjectTree(archiveTree)
}

function getFilteredArchiveEntries() {
  const q = (archiveSearch || '').trim().toLowerCase()
  return archiveCache.filter((e) => {
    if (archiveProjectFilter !== 'ALL' && (e.project || '默认课题') !== archiveProjectFilter) return false
    if (archiveSectionFilter !== 'ALL' && (e.section || '未分类') !== archiveSectionFilter) return false
    if (archiveStatusFilter !== 'ALL' && (e.status || '候选') !== archiveStatusFilter) return false
    if (archiveProteinFilter && archiveProteinFilter !== 'ALL' && !(e.proteins || []).includes(archiveProteinFilter)) return false
    if (!q) return true
    const hay = [
      e.project,
      e.section,
      e.status,
      e.title,
      e.date,
      e.cellLine,
      e.genotype,
      e.conclusion,
      e.notes,
      e.sourceFolder,
      e.projectFileName,
      (e.proteins || []).join(' '),
      (e.groups || []).join(' '),
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

function statusBadgeHtml(status) {
  const st = status || '候选'
  const cls =
    st === '已定稿'
      ? 'arch-status-final'
      : st === '预实验'
        ? 'arch-status-pre'
        : st === '阴性/失败'
          ? 'arch-status-neg'
          : 'arch-status-cand'
  return '<span class="arch-status ' + cls + '">' + esc(st) + '</span>'
}

function openArchiveSaveDialog() {
  const expDate = s.labNotes?.date || s.detectedFolderDate || todayISO()
  const defaultTitle =
    expDate + ' ' + (s.cellLine || s.labNotes?.cellLine || '') + ' ' + (s.name || 'Panel A')
  const curProj =
    archiveProjectFilter !== 'ALL' && archiveTree.some((p) => p.name === archiveProjectFilter)
      ? archiveProjectFilter
      : archiveTree[0]?.name || '默认课题'
  const projObj = archiveTree.find((p) => p.name === curProj) || archiveTree[0]
  const curSec =
    archiveSectionFilter !== 'ALL' && projObj?.sections?.includes(archiveSectionFilter)
      ? archiveSectionFilter
      : projObj?.sections?.[0] || 'Fig 1'
  const projOpts = archiveTree
    .map(
      (p) =>
        '<option value="' + esc(p.name) + '"' + (p.name === curProj ? ' selected' : '') + '>' + esc(p.name) + '</option>',
    )
    .join('')
  const secOpts = (projObj?.sections || ['Fig 1', 'Fig 2', '补充重复', '未分类'])
    .map(
      (sc) =>
        '<option value="' + esc(sc) + '"' + (sc === curSec ? ' selected' : '') + '>' + esc(sc) + '</option>',
    )
    .join('')
  const statusOpts = ARCHIVE_STATUSES.map(
    (st) => '<option value="' + esc(st) + '"' + (st === '候选' ? ' selected' : '') + '>' + esc(st) + '</option>',
  ).join('')

  dialog(
    '归档当前 Panel 到本地归档库',
    '<p class="muted" style="margin-top:0;font-size:12px">归档按「课题 → 板块/Figure」两级收录组图缩略图、核心结论、蛋白清单、实验详情与 .gel.json 工程快照，便于日后按蛋白/状态秒找数据或汇总组会简报。</p>' +
      field('所属课题', '<select id="arch-save-proj" class="txt" style="flex:1">' + projOpts + '</select>') +
      field('或新建课题', '<input id="arch-save-newproj" type="text" class="txt" placeholder="留空则使用上方所选课题" style="flex:1">') +
      field('所属板块 / Figure', '<select id="arch-save-sec" class="txt" style="flex:1">' + secOpts + '</select>') +
      field('或新建板块', '<input id="arch-save-newsec" type="text" class="txt" placeholder="如 Fig 3 / 机制验证（留空用上方板块）" style="flex:1">') +
      field('数据状态', '<select id="arch-save-status" class="txt" style="flex:1">' + statusOpts + '</select>') +
      field('归档标题', '<input id="arch-save-title" type="text" class="txt" value="' + esc(defaultTitle.trim()) + '" style="flex:1">') +
      field('实验日期', '<input id="arch-save-date" type="date" class="txt" value="' + esc(expDate) + '" style="flex:1">') +
      field('一句话核心结论', '<input id="arch-save-conclusion" type="text" class="txt" placeholder="如 KO 显著阻断 GSDMD 剪切（强烈建议填写，方便日后回忆）" style="flex:1">') +
      field(
        '补充备注',
        '<input id="arch-save-notes" type="text" class="txt" value="' +
          esc((s.labNotes?.stimulation || s.labNotes?.notes || '').slice(0, 120)) +
          '" placeholder="如 重复第 2 次 / 条件待优化" style="flex:1">',
      ) +
      '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
      btn('close', '取消', 'outline') +
      btn('confirmArchiveSave', '确认归档', 'primary') +
      '</div>',
  )
  const projSel = $('#arch-save-proj')
  if (projSel) {
    projSel.onchange = () => {
      const po = archiveTree.find((p) => p.name === projSel.value)
      const secSel = $('#arch-save-sec')
      if (po && secSel) {
        secSel.innerHTML = po.sections.map((sc) => '<option value="' + esc(sc) + '">' + esc(sc) + '</option>').join('')
      }
    }
  }
}

async function saveCurrentPanelToArchive() {
  const newProj = ($('#arch-save-newproj')?.value || '').trim()
  const proj = newProj || $('#arch-save-proj')?.value || archiveTree[0]?.name || '默认课题'
  const newSec = ($('#arch-save-newsec')?.value || '').trim()
  const section = newSec || $('#arch-save-sec')?.value || '未分类'
  const status = $('#arch-save-status')?.value || '候选'
  const title = ($('#arch-save-title')?.value || s.name || 'Panel A').trim()
  const date = ($('#arch-save-date')?.value || s.labNotes?.date || s.detectedFolderDate || todayISO()).trim()
  const conclusion = ($('#arch-save-conclusion')?.value || '').trim()
  const notes = ($('#arch-save-notes')?.value || '').trim()
  ensureArchiveTreeNode(proj, section)
  toast('正在生成矢量图与缩略图并写入本地归档库…')
  const sc = scene(s, cache)
  const figureSvg = svg(sc)
  const thumbDataUrl = await renderPanelThumbDataUrl(s, sc, figureSvg)
  const proteins = Array.from(new Set(s.rows.map((r) => r.label).filter(Boolean)))
  const groups = Array.from(new Set(s.rows.map((r) => r.group).filter(Boolean)))
  const entry = {
    id: 'arch-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    project: proj,
    section,
    status,
    title,
    date,
    cellLine: s.cellLine || s.labNotes?.cellLine || '',
    genotype: s.labNotes?.genotype || '',
    proteins,
    groups,
    laneCount: s.count,
    conclusion,
    notes,
    sourceFolder: s.sourceFolder || '',
    projectFileName: s.lastProjectFileName || '',
    labNotes: s.labNotes ? { ...s.labNotes } : {},
    conditions: JSON.parse(JSON.stringify(s.conditions || [])),
    bcaSnapshot: s.linkedBca ? JSON.parse(JSON.stringify(s.linkedBca)) : null,
    figureSvg,
    thumbDataUrl,
    projectJson: project('current'),
    createdAt: Date.now(),
  }
  await putArchiveEntry(entry)
  archiveCache = await listArchiveEntries()
  if (archiveStatusFilter !== 'ALL' && archiveStatusFilter !== entry.status) archiveStatusFilter = 'ALL'
  if (archiveProjectFilter !== 'ALL' && archiveProjectFilter !== proj) setArchiveProjectFilter(proj)
  if (archiveSectionFilter !== 'ALL' && archiveSectionFilter !== section) archiveSectionFilter = section
  if (archiveProteinFilter && !(entry.proteins || []).includes(archiveProteinFilter)) archiveProteinFilter = ''
  $('dialog').close()
  toast('已归档至「' + proj + ' / ' + section + '」')
}

function openArchiveEditDialog(id) {
  const e = archiveCache.find((x) => x.id === id)
  if (!e) return
  const projObj = archiveTree.find((p) => p.name === (e.project || '默认课题')) || archiveTree[0]
  const projOpts = archiveTree
    .map(
      (p) =>
        '<option value="' + esc(p.name) + '"' + (p.name === (e.project || '默认课题') ? ' selected' : '') + '>' + esc(p.name) + '</option>',
    )
    .join('')
  const secOpts = (projObj?.sections || ['未分类'])
    .map(
      (sc) =>
        '<option value="' + esc(sc) + '"' + (sc === (e.section || '未分类') ? ' selected' : '') + '>' + esc(sc) + '</option>',
    )
    .join('')
  const statusOpts = ARCHIVE_STATUSES.map(
    (st) => '<option value="' + esc(st) + '"' + (st === (e.status || '候选') ? ' selected' : '') + '>' + esc(st) + '</option>',
  ).join('')
  dialog(
    '编辑归档信息',
    field('所属课题', '<select id="arch-edit-proj" class="txt" style="flex:1">' + projOpts + '</select>') +
      field('所属板块', '<select id="arch-edit-sec" class="txt" style="flex:1">' + secOpts + '</select>') +
      field('或新建板块', '<input id="arch-edit-newsec" type="text" class="txt" placeholder="留空用上方板块" style="flex:1">') +
      field('数据状态', '<select id="arch-edit-status" class="txt" style="flex:1">' + statusOpts + '</select>') +
      field('归档标题', '<input id="arch-edit-title" type="text" class="txt" value="' + esc(e.title || '') + '" style="flex:1">') +
      field('实验日期', '<input id="arch-edit-date" type="date" class="txt" value="' + esc(e.date || '') + '" style="flex:1">') +
      field('核心结论', '<input id="arch-edit-conclusion" type="text" class="txt" value="' + esc(e.conclusion || '') + '" style="flex:1">') +
      field('补充备注', '<input id="arch-edit-notes" type="text" class="txt" value="' + esc(e.notes || '') + '" style="flex:1">') +
      '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
      btn('openArchive', '取消', 'outline') +
      btn('confirmArchiveEdit:' + e.id, '保存修改', 'primary') +
      '</div>',
  )
  const projSel = $('#arch-edit-proj')
  if (projSel) {
    projSel.onchange = () => {
      const po = archiveTree.find((p) => p.name === projSel.value)
      const secSel = $('#arch-edit-sec')
      if (po && secSel) {
        secSel.innerHTML = po.sections.map((sc) => '<option value="' + esc(sc) + '">' + esc(sc) + '</option>').join('')
      }
    }
  }
}

async function saveEditedArchiveEntry(id) {
  const e = archiveCache.find((x) => x.id === id)
  if (!e) return
  const proj = $('#arch-edit-proj')?.value || e.project || '默认课题'
  const newSec = ($('#arch-edit-newsec')?.value || '').trim()
  const section = newSec || $('#arch-edit-sec')?.value || e.section || '未分类'
  ensureArchiveTreeNode(proj, section)
  e.project = proj
  e.section = section
  e.status = $('#arch-edit-status')?.value || e.status || '候选'
  e.title = ($('#arch-edit-title')?.value || e.title || '未命名').trim()
  e.date = ($('#arch-edit-date')?.value || e.date || '').trim()
  e.conclusion = ($('#arch-edit-conclusion')?.value || '').trim()
  e.notes = ($('#arch-edit-notes')?.value || '').trim()
  await putArchiveEntry(e)
  await openArchiveDialog(true)
  toast('已更新归档信息')
}

function buildArchiveBodyHtml() {
  const filtered = getFilteredArchiveEntries()
  const batchBar = archiveSelectedIds.size
    ? '<div class="arch-batch-bar"><span>已勾选 <b>' +
      archiveSelectedIds.size +
      '</b> 条记录</span><div class="row">' +
      btn('archBatchMove', '批量改课题/板块', 'outline') +
      btn('archExportReportPdf', '导出所选进展简报 PDF', 'primary') +
      btn('archExportCsv', '导出所选 CSV', 'outline') +
      btn('archClearSel', '取消全选', 'link') +
      '</div></div>'
    : ''
  if (!filtered.length) {
    return (
      batchBar +
      '<div class="arch-empty">' +
      (archiveCache.length
        ? '当前筛选条件下暂无匹配记录。'
        : '归档库还是空的。做好一张组图后，点击组图工具栏的「归档」按钮即可按「课题 → 板块」收录到这里。') +
      '</div>'
    )
  }
  if (archiveViewMode === 'table') {
    return (
      batchBar +
      '<div class="arch-tbl-wrap"><table class="arch-tbl" data-col-tbl="arch-tbl"><thead><tr>' +
      '<th style="width:30px">选</th>' +
      '<th style="width:136px">课题 / 板块<span class="col-resizer"></span></th>' +
      '<th style="width:64px">状态<span class="col-resizer"></span></th>' +
      '<th style="width:92px">日期<span class="col-resizer"></span></th>' +
      '<th style="min-width:190px">标题与核心结论<span class="col-resizer"></span></th>' +
      '<th style="width:88px">细胞系<span class="col-resizer"></span></th>' +
      '<th style="width:128px">检测蛋白<span class="col-resizer"></span></th>' +
      '<th style="width:118px">操作</th>' +
      '</tr></thead><tbody>' +
      filtered
        .map((e) => {
          const srcMetaParts = []
          if (e.sourceFolder)
            srcMetaParts.push(
              '<span class="arch-src-chip" data-act="copySrcMeta:' +
                esc(e.sourceFolder) +
                '" title="原图文件夹（点击复制）：' +
                esc(e.sourceFolder) +
                '">📁 ' +
                esc(e.sourceFolder) +
                '</span>',
            )
          if (e.projectFileName)
            srcMetaParts.push(
              '<span class="arch-src-chip" data-act="copySrcMeta:' +
                esc(e.projectFileName) +
                '" title="工程文件名（点击复制）：' +
                esc(e.projectFileName) +
                '">📄 ' +
                esc(e.projectFileName) +
                '</span>',
            )
          return (
            '<tr>' +
            '<td><input type="checkbox" data-act="archToggleSel:' +
            esc(e.id) +
            '" ' +
            (archiveSelectedIds.has(e.id) ? 'checked' : '') +
            '></td>' +
            '<td style="white-space:nowrap">' +
            tag(esc(e.project || '默认课题'), 'blue') +
            ' <span class="muted">' +
            esc(e.section || '未分类') +
            '</span></td>' +
            '<td style="white-space:nowrap">' +
            statusBadgeHtml(e.status) +
            '</td>' +
            '<td style="white-space:nowrap">' +
            esc(e.date || '') +
            '</td>' +
            '<td><b>' +
            esc(e.title || '') +
            '</b>' +
            (e.conclusion
              ? '<div style="font-size:11.5px;color:var(--ink);margin-top:2px">' + esc(e.conclusion) + '</div>'
              : '') +
            (srcMetaParts.length ? '<div class="arch-src-meta">' + srcMetaParts.join('') + '</div>' : '') +
            '</td>' +
            '<td style="white-space:nowrap">' +
            esc(e.cellLine || '') +
            '</td>' +
            '<td>' +
            esc((e.proteins || []).join(', ')) +
            '</td>' +
            '<td class="arch-ops"><div class="arch-ops-row">' +
            btn('archPreview:' + e.id, '查看', 'link') +
            btn('archEdit:' + e.id, '编辑', 'link') +
            '<span class="arch-more-wrap"><button type="button" class="arch-more-btn" data-act="archMore:' +
            esc(e.id) +
            '" title="更多操作（复用条件 / 导出工程 / 删除）">⋯</button></span>' +
            '</div></td></tr>'
          )
        })
        .join('') +
      '</tbody></table></div>'
    )
  }
  return (
    batchBar +
    '<div class="arch-grid">' +
    filtered
      .map(
        (e) =>
          '<div class="arch-card' +
          (archiveSelectedIds.has(e.id) ? ' selected' : '') +
          '">' +
          '<label class="arch-chk" title="勾选以批量归类或导出组会简报"><input type="checkbox" data-act="archToggleSel:' +
          esc(e.id) +
          '" ' +
          (archiveSelectedIds.has(e.id) ? 'checked' : '') +
          '></label>' +
          '<div class="arch-thumb" data-act="archPreview:' +
          esc(e.id) +
          '" title="点击查看大图与实验详情">' +
          (e.thumbDataUrl ? '<img src="' + e.thumbDataUrl + '">' : '<span class="muted">无预览</span>') +
          '</div>' +
          '<div class="arch-body">' +
          '<div class="arch-title" title="' +
          esc(e.title || '') +
          '">' +
          esc(e.title || '未命名') +
          '</div>' +
          '<div class="arch-meta">' +
          tag(esc(e.project || '默认课题'), 'blue') +
          tag(esc(e.section || '未分类')) +
          statusBadgeHtml(e.status) +
          '</div>' +
          (e.conclusion
            ? '<div class="arch-conclusion" title="' + esc(e.conclusion) + '">' + esc(e.conclusion) + '</div>'
            : '') +
          ((e.sourceFolder || e.projectFileName)
            ? '<div class="arch-src-line" data-act="copySrcMeta:' +
              esc(e.sourceFolder || e.projectFileName) +
              '" title="源目录/文件名（点击复制）：' +
              esc(e.sourceFolder || e.projectFileName) +
              '">📁 ' +
              esc(e.sourceFolder || e.projectFileName) +
              '</div>'
            : '') +
          '<div class="arch-foot">' +
          btn('archPreview:' + e.id, '详情', 'link') +
          btn('archReuse:' + e.id, '复用条件', 'link') +
          btn('archEdit:' + e.id, '编辑', 'link') +
          btn('archExportJson:' + e.id, '工程', 'link') +
          btn('archDel:' + e.id, '删除', 'link') +
          '</div></div></div>',
      )
      .join('') +
    '</div>'
  )
}

function renderArchiveModalBody() {
  const el = $('#arch-list-container')
  if (el) el.innerHTML = buildArchiveBodyHtml()
}

async function openArchiveDialog(reload = true) {
  if (reload) {
    try {
      archiveCache = await listArchiveEntries()
    } catch {
      archiveCache = []
    }
  }
  const countByProj = new Map()
  const protFreq = new Map()
  for (const e of archiveCache) {
    const p = e.project || '默认课题'
    const sec = e.section || '未分类'
    countByProj.set(p, (countByProj.get(p) || 0) + 1)
    ensureArchiveTreeNode(p, sec)
    for (const pr of e.proteins || []) {
      if (pr) protFreq.set(pr, (protFreq.get(pr) || 0) + 1)
    }
  }
  if (archiveProjectFilter !== 'ALL' && !archiveTree.some((p) => p.name === archiveProjectFilter)) {
    setArchiveProjectFilter('ALL')
    archiveSectionFilter = 'ALL'
  }
  const selProjIdx = archiveProjectFilter !== 'ALL' ? archiveTree.findIndex((p) => p.name === archiveProjectFilter) : -1
  const projPills =
    btn(
      'archProjFilter:ALL',
      '全部课题 (' + archiveCache.length + ')',
      'arch-pill' + (archiveProjectFilter === 'ALL' ? ' active' : ''),
    ) +
    archiveTree
      .map((p) =>
        btn(
          'archProjFilter:' + encodeURIComponent(p.name),
          esc(p.name) + ' (' + (countByProj.get(p.name) || 0) + ')',
          'arch-pill' + (archiveProjectFilter === p.name ? ' active' : ''),
        ),
      )
      .join('') +
    btn('archAddProj', '+ 新建课题', 'arch-pill') +
    (selProjIdx >= 0
      ? '<span class="arch-sec-ops">' +
        btn('archMoveProj:-1', '←', '', '向左移动课题', selProjIdx <= 0) +
        btn('archMoveProj:1', '→', '', '向右移动课题', selProjIdx >= archiveTree.length - 1) +
        btn('archRenameProj', '改名', '', '重命名当前课题') +
        (archiveTree.length > 1 ? btn('archDelProj', '删除', 'danger', '删除当前课题（条目移至其他课题）') : '') +
        '</span>'
      : '')

  // Second-level Section / Figure bar
  let secBarHtml = ''
  if (archiveProjectFilter !== 'ALL') {
    const curProjObj = archiveTree.find((p) => p.name === archiveProjectFilter)
    const projEntries = archiveCache.filter((e) => (e.project || '默认课题') === archiveProjectFilter)
    const countBySec = new Map()
    for (const e of projEntries) {
      const sc = e.section || '未分类'
      countBySec.set(sc, (countBySec.get(sc) || 0) + 1)
    }
    const secList = curProjObj?.sections || ['未分类']
    const selSecIdx = archiveSectionFilter !== 'ALL' ? secList.indexOf(archiveSectionFilter) : -1
    secBarHtml =
      '<div class="arch-sections">' +
      '<span class="muted" style="font-size:11px;margin-right:4px">板块:</span>' +
      btn(
        'archSecFilter:ALL',
        '全部板块 (' + projEntries.length + ')',
        'arch-sec-pill' + (archiveSectionFilter === 'ALL' ? ' active' : ''),
      ) +
      secList
        .map((sc) =>
          btn(
            'archSecFilter:' + encodeURIComponent(sc),
            esc(sc) + ' (' + (countBySec.get(sc) || 0) + ')',
            'arch-sec-pill' + (archiveSectionFilter === sc ? ' active' : ''),
          ),
        )
        .join('') +
      btn('archAddSec', '+ 新建板块', 'arch-sec-pill') +
      (selSecIdx >= 0
        ? '<span class="arch-sec-ops">' +
          btn('archMoveSec:-1', '←', '', '向左移动板块', selSecIdx <= 0) +
          btn('archMoveSec:1', '→', '', '向右移动板块', selSecIdx >= secList.length - 1) +
          btn('archRenameSec', '改名', '', '重命名当前板块') +
          (archiveSectionFilter !== '未分类' ? btn('archDelSec', '删除', 'danger', '删除当前板块（条目移至未分类）') : '') +
          '</span>'
        : '') +
      '</div>'
  }

  // Quick status & top protein filter chips
  const topProts = Array.from(protFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
  const filterChipsHtml =
    '<div class="arch-filters">' +
    '<span class="muted" style="font-size:11px">状态:</span>' +
    ['ALL', ...ARCHIVE_STATUSES]
      .map((st) =>
        btn(
          'archStatusFilter:' + encodeURIComponent(st),
          st === 'ALL' ? '全部' : st,
          'arch-sec-pill' + (archiveStatusFilter === st ? ' active' : ''),
        ),
      )
      .join('') +
    (topProts.length
      ? '<span class="muted" style="font-size:11px;margin-left:8px">高频蛋白:</span>' +
        topProts
          .map(([pr, cnt]) =>
            btn(
              'archProtFilter:' + encodeURIComponent(pr),
              esc(pr) + ' (' + cnt + ')',
              'arch-sec-pill' + (archiveProteinFilter === pr ? ' active' : ''),
            ),
          )
          .join('')
      : '') +
    '</div>'

  const toolbar =
    '<div class="arch-bar">' +
    '<input id="arch-search" type="search" class="txt" value="' +
    esc(archiveSearch) +
    '" placeholder="搜索蛋白名 / 核心结论 / 细胞系 / 日期 / 备注…" style="flex:1;min-width:180px">' +
    '<div class="tool-seg">' +
    btn('archView:grid', '卡片', archiveViewMode === 'grid' ? 'active' : '', '以带缩略图的卡片视图浏览归档') +
    btn('archView:table', '列表', archiveViewMode === 'table' ? 'active' : '', '以紧凑表格列表视图浏览归档') +
    '</div>' +
    (s.rows.length ? btn('archiveCurrent', '+ 归档当前 Panel', 'primary') : '') +
    btn('copyarchtable', '复制表格', 'outline', '复制当前筛选/勾选的归档记录（支持 Excel 与 Word / PPT 表格粘贴）') +
    btn('archExportReportPdf', '导出进展 PDF', 'outline') +
    btn('archExportCsv', '导出 CSV', 'outline') +
    btn('archBackupAll', '备份 JSON', 'outline') +
    btn('archRestoreAll', '恢复备份', 'outline') +
    '</div>'

  dialog(
    '本地 WB 归档库（课题 → 板块 / Figure）',
    '<div class="arch-projects">' +
      projPills +
      '</div>' +
      secBarHtml +
      filterChipsHtml +
      toolbar +
      '<div id="arch-list-container">' +
      buildArchiveBodyHtml() +
      '</div>',
    false,
    true,
  )
}

function openArchivePreview(id) {
  const e = archiveCache.find((x) => x.id === id)
  if (!e) return
  const ln = e.labNotes || {}
  const noteRows = [
    ['所属课题 / 板块', (e.project || '默认课题') + ' / ' + (e.section || '未分类')],
    ['数据状态', e.status || '候选'],
    ['实验日期', e.date || ln.date || ''],
    ['一句话核心结论', e.conclusion || ''],
    ['细胞系 / 体系', e.cellLine || ln.cellLine || ''],
    ['基因型 / 背景', e.genotype || ln.genotype || ''],
    ['检测蛋白', (e.proteins || []).join('、')],
    ['实验分组', (e.groups || []).join('、')],
    ['铺板 / 铺皿', ln.plating || ln.seeding || ''],
    ['刺激与处理', ln.stimulation || ''],
    ['收样方式', ln.harvesting || ln.harvest || ''],
    [
      '关联 BCA 定量',
      e.bcaSnapshot
        ? (e.bcaSnapshot.title || '未命名 BCA') +
          '（' +
          (e.bcaSnapshot.samples?.length || 0) +
          ' 样本' +
          (e.bcaSnapshot.r2 != null ? ' · R²=' + Number(e.bcaSnapshot.r2).toFixed(4) : '') +
          '）'
        : '',
    ],
    ['补充备注', e.notes || ln.notes || ln.remarks || ''],
  ].filter(([, val]) => val)

  dialog(
    esc(e.title || '归档详情'),
    '<div style="text-align:center;background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:12px">' +
      (e.thumbDataUrl
        ? '<img src="' + e.thumbDataUrl + '" style="max-width:100%;max-height:420px;object-fit:contain">'
        : '<span class="muted">无预览图</span>') +
      '</div>' +
      '<div style="display:grid;grid-template-columns:120px 1fr;gap:6px 12px;font-size:12px;margin-bottom:14px">' +
      noteRows
        .map(
          ([k, val]) =>
            '<div class="muted" style="font-weight:600">' +
            esc(k) +
            '</div><div>' +
            esc(val) +
            '</div>',
        )
        .join('') +
      '</div>' +
      '<div class="row" style="justify-content:space-between">' +
      btn('openArchive', '← 返回归档库', 'outline') +
      '<div class="row">' +
      (e.bcaSnapshot ? btn('archOpenBca:' + e.id, '在 BCA 中打开', 'outline') : '') +
      btn('archReuse:' + e.id, '复用实验条件到当前 Panel', 'outline') +
      btn('archEdit:' + e.id, '编辑归档信息', 'outline') +
      btn('archExportJson:' + e.id, '下载 .gel.json 工程', 'primary') +
      btn('archDel:' + e.id, '删除记录', 'outline') +
      '</div></div>',
    true,
  )
}

function closeSyntaxPopover() {
  syntaxPopOpen = false
  for (const el of $$('.syntax-pop-fixed')) el.remove()
}

function openSyntaxPopover() {
  closeSyntaxPopover()
  syntaxPopOpen = true
  const anchor = $('[data-act="togglesyntaxpop"]')
  const pop = document.createElement('div')
  pop.className = 'syntax-pop-fixed'
  pop.innerHTML =
    '<b>富文本语法与全局快捷键</b>' +
    '<ul>' +
    '<li><code>*斜体*</code>、<code>^{上标}</code>（如 <code>^{-/-}</code>）、<code>_{下标}</code>（如 <code>H_{2}O_{2}</code>）、<code>\\\\</code> 换行（窄分组分两行保持同行字号一致）</li>' +
    '<li>支持 Excel 多格复制/粘贴、Shift+点击连选、拖拽表头右侧边调列宽</li>' +
    '<li>行样式支持 <code>0°/45°/90°</code>、<code>●○</code> 圆点（填 <code>+</code>/<code>-</code>）与剂量三角 <code>◢/◣</code>，水平行自动统一字号</li>' +
    '<li>画布内任意元素（细胞系、蛋白名、分组、表头条件、kDa、条带）均可<b>双击</b>直接编辑</li>' +
    '<li>全局快捷键：<code>⌘/Ctrl+Z</code> 撤销 · <code>⌘/Ctrl+Shift+Z / Y</code> 重做 · <code>⌘/Ctrl+S</code> 保存工程 · <code>⌘/Ctrl+E</code> 导出 · <code>Esc</code> 关闭弹层</li>' +
    '</ul>'
  document.body.appendChild(pop)
  if (anchor) {
    const rect = anchor.getBoundingClientRect()
    const pw = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 160
    const left = Math.max(12, Math.min(window.innerWidth - pw - 12, rect.right - pw))
    const top = Math.max(12, rect.top - ph - 8)
    pop.style.left = left + 'px'
    pop.style.top = top + 'px'
  }
}

async function openExposureCompareDialog() {
  if (!draft) return
  const sibs = getSiblingExposures(draft.f)
  if (sibs.length <= 1) return toast('当前膜只有 1 个曝光时间')
  const items = []
  for (const g of sibs) {
    const img = await load(g)
    const box = draft.box || { x: 0, y: 0, w: draft.leveling.canvasW, h: draft.leveling.canvasH }
    const dataUrl = raster(img, box, 560, draft.leveling, 255, draft.adjust)
    items.push({ g, idx: files.indexOf(g), dataUrl, current: g.id === draft.f.id })
  }
  dialog(
    '同膜多曝光时间对比 · ' + esc(draft.label || draft.f.label),
    '<p class="muted" style="margin-top:0;font-size:12px">以下按当前裁剪框与调平角度实时截取同一张膜的各个曝光时间，点击任意一张即可直接切换（保留选区与 Marker）。</p>' +
      '<div class="exp-cmp-grid">' +
      items
        .map(
          (it) =>
            '<div class="exp-cmp-item' +
            (it.current ? ' active' : '') +
            '" data-act="pickCompareExp:' +
            it.idx +
            '">' +
            '<div class="lineup" style="margin-bottom:6px"><b>' +
            esc(it.g.exposure || it.g.file.name) +
            '</b>' +
            (it.current ? tag('当前选中', 'blue') : '<span class="muted" style="font-size:11px">点击切换</span>') +
            '</div>' +
            '<img src="' +
            it.dataUrl +
            '" alt="' +
            esc(it.g.exposure) +
            '"></div>',
        )
        .join('') +
      '</div>',
    true,
  )
}

function openGuideDialog() {
  dialog(
    'GelFig 使用指南与文件管理规范（v' + APP_VERSION + '）',
    '<div class="guide-sec"><h4>1. 推荐文件命名与导入（单套 / 多套一次导入 / 整组废图）</h4><ul>' +
      '<li><b>推荐命名格式：</b><code>日期 细胞系 分组 蛋白名 曝光时间.tif</code>，对应对照图末尾加 <code>MERGE</code>，例如：<br>' +
      '<code>20260501 HEK293T input GAPDH 1s.tif</code> ＋ <code>20260501 HEK293T input GAPDH 1s MERGE.tif</code><br>' +
      '<code>20260501 HEK293T IP Flag 5s.tif</code> ＋ <code>20260501 HEK293T IP Flag 5s MERGE.tif</code></li>' +
      '<li><b>自动恢复工程：</b>把 <code>.gel.json</code> 直接存放在对应的原图文件夹内，下次拖入或选择该文件夹时网页会自动识别 TIFF 与工程文件并一键恢复，无需二次导入。</li>' +
      '<li><b>一次跑多套 WB：</b>将多套实验的文件夹放在同一个实验大文件夹下（每个子文件夹放一套 TIFF），直接导入或拖入大文件夹，系统会按子文件夹自动创建对应 Panel 并匹配各自工程。</li>' +
      '<li><b>整组「废图」管理：</b>点击任意蛋白卡片右上角「<b>设为废图</b>」即可将整组移入 <code>废图</code> 标签页，自动排除在「全部 / 未作图 / 已作图」与进度统计之外；随时可在 <code>废图</code> 标签页单组「<b>恢复</b>」或一键「<b>全部恢复</b>」。</li>' +
      '<li>所有 TIFF 均在浏览器本机内存只读处理，不上传任何图像。</li></ul></div>' +
      '<div class="guide-sec"><h4>2. 双图裁剪（Step 2）</h4><ul>' +
      '<li>默认左右并排宽屏膜区视图，进入时自动按主条带/膜边界调平；顶部 <code>样品泳道</code>（不含 Marker）按整套 Panel 一次锁定，优先依据内参测定，也可在右侧「<b>本次实验内参</b>」下拉框手动指定并立即自动测道修正。</li>' +
      '<li><b>混合调平与禁选区：</b><code>① 调平</code> 支持<b>点按拉线</b>和<b>点两下</b>两种操作，调平虚线仅在调平模式下显示，切回框选自动隐藏；手动添加 Marker 禁选区时有实时橙色虚线预览与像素范围提示，松手后自动切回选区模式（也可点「<b>取消新增禁选区</b>」或按 <code>Esc</code> 退出）。</li>' +
      '<li>右侧所有功能区标题均支持点击快速折叠/展开，点击顶部五步工具（<code>① 调平</code>～<code>⑤ 调亮</code>）会自动展开对应设置区并收起其余步骤区；亮度与对比度区已更名为「<b>⑥ 显示亮度与对比度（可选）</b>」并置于右侧栏最后一项。</li>' +
      '<li>点击曝光时间下拉框可随时切换同膜不同曝光时间（保留旋转、选区与 Marker），点「对比」可一屏并排预览全部曝光时间。</li></ul></div>' +
      '<div class="guide-sec"><h4>3. 组图排版、自由文本框与全元素双击编辑（Step 3）</h4><ul>' +
      '<li><b>双击任意元素与组内分子量降序：</b>双击条带跳回双图裁剪；双击左侧边栏分组名或蛋白名、画布标题、蛋白名/子条带、表头条件或 kDa 刻度均可直接编辑并全局同步；「<b>组内分子量降序</b>」除支持手填理论分子量外，未填写时会自动根据已标定的实测 Marker 刻度推算分子量排序。</li>' +
      '<li><b>画布与表头比例调节：</b>拖动组图画布与泳道表头之间的分隔条可自由调节上下高度比例（双击分隔条重置）；布局预设会自动记住你上一次选择的期刊风格。</li>' +
      '<li><b>泳道表头与前缀防重复：</b>行名输入后按 <code>Tab</code> 会跳过样式选项与行末删除按钮、直接跳至 <code>Lane 1</code> 连续填格；支持单格「<b>本格无线</b>」、Excel 式复制粘贴、<code>*斜体*</code>、<code>^{上标}</code>、<code>_{下标}</code> 与顶刊配色。批量添加蛋白名前缀时，已带 <code>α-</code> / <code>anti-</code> / <code>IB:</code> 的条目会自动跳过并弹出提示。右侧 <code>* / IgG H</code> 行标记自动错开且支持直接上下拖动。</li></ul></div>' +
      '<div class="guide-sec"><h4>4. 来源核对（Step 4）、灰度定量（Step 5）与全站真 Excel 表格</h4><ul>' +
      '<li>来源核对默认展示调平后的水平膜区与实测 kDa；导出的 Nature Source Data PDF 与组会简报 PDF 均无软件页脚水印，可直接投稿。</li>' +
      '<li>灰度定量按组图顺序分组展示蛋白标签（如 <code>IP: Flag / V5</code>、<code>Input: GAPDH / Flag</code>），严格基于未调对比度的原始灰度值计算各泳道去背 IntDen，支持<b>红标过曝</b>高亮与横向「上样量调齐计算器」。</li>' +
      '<li><b>全站统一真 Excel 表格交互：</b>标曲表、样本配样表、灰度定量表、上样调齐表与抗体库均支持鼠标拖选、<code>Delete</code> 清空、<code>⌘/Ctrl+C</code> 复制选区 TSV 及右上角一键「<b>复制表格</b>」。</li></ul></div>' +
      '<div class="guide-sec"><h4>5. BCA 定量工作台与独立记录库（独立工具）</h4><ul>' +
      '<li><b>独立多记录库：</b>进入「BCA 定量」后左侧自动切换为「<b>BCA 记录库</b>」，可独立命名、新建、搜索、复制、删除，并支持 <code>.bca.json</code> 导入导出与 20 步撤销/重做（<code>⌘Z / ⌘⇧Z</code>）。</li>' +
      '<li><b>可自定义快捷体系与预稀释倍数：</b>默认按单孔蛋白量（μg）与单孔上样（μL）计算，并支持自由设定总体系与快捷体积标签；「<b>测 BCA 预稀释倍数</b>」为上 96 孔板测 OD 前的样本稀释倍数（原液未稀释填 1）。</li>' +
      '<li><b>智能粘贴与可选关联：</b>在「样本名称」列粘贴多列 Excel 数据可自动填入样本名与 OD1~3；「<b>同步到 Panel</b>」支持按需关联绑定并随工程与归档一并保存。</li></ul></div>' +
      '<div class="guide-sec"><h4>6. 智能导出命名、扁平 PSD/SVG、实验详情与备份</h4><ul>' +
      '<li><b>智能导出文件名前缀：</b>导出弹窗默认采用源文件夹名（单 Panel 不加冗余 <code>_PanelA</code>，多 Panel 自动加 <code>_PanelA/B</code>），支持随时编辑或切换「Panel 名」；底部状态栏也会智能去重显示当前源文件夹 / 选中条带原图文件名。</li>' +
      '<li><b>扁平独立 PSD 与无编组 SVG：</b><b>300 DPI 分层 Photoshop (.psd)</b> 采用扁平独立平级图层（<code>条带</code> 与 <code>边框</code> 分离，无多余图层组，防止 PS 默认「自动选择：组」误拖），并保留精确字号的可编辑 PS 文字图层；<b>SVG 导出</b>同样去掉外层编组，Illustrator 打开后即可单独点选。</li>' +
      '<li><b>选目录直接定位原图文件夹：</b>通过「导入文件夹」或拖拽文件夹导入后，导出弹窗点「<b>选目录</b>」会直接定位到原图所在文件夹，也可点「<b>用原图目录</b>」一键绑定原地覆盖保存。</li>' +
      '<li><b>实验详情、抗体库 &amp; WB 归档库：</b>「实验详情」弹窗支持「<b>一键清空</b>」与「<b>复制格式化文本</b>」（自动跳过空白项并按规整段落输出，方便粘贴至实验记录本 / 飞书 / Word）；抗体库记录全实验室常用抗体并生成英文 Methods 清单；WB 归档库按「课题 → 板块 / Figure」收录组图、结论、关联 BCA 快照与工程文件名。</li>' +
      '<li><b>重要备份提示：</b>抗体库、WB 归档库、实验详情模板与 BCA 记录库均保存在当前浏览器本机存储中，清理浏览器缓存或换电脑前请点击页面底部「<b>备份资料库</b>」一键导出<b>四合一 JSON 备份文件</b>。</li></ul></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px">' +
      btn('close', '我知道了', 'primary') +
      '</div>',
    true,
  )
}

function openChangelogDialog() {
  const logs = [
    [
      'v1.0.4',
      '2026-12-28',
      [
        '修复分层 Photoshop (.psd) 导出：补全条带图像源与独立「条带边框」图层，紧贴文字边界裁剪预渲染图层，并按 300 DPI 文档像素精确校准原生文字字号（TySh fontSize），在 Photoshop 中点「更新」或「否」均保持规整。',
        '新增「组内分子量降序」实测 Marker 自动推算：未手动填写理论分子量时，自动基于已标定的实测 Marker 刻度进行对数线性推算并完成组内降序排序，支持点击「组内分子量降序」标签即时重排并区分提示来源。',
        '升级右侧栏手风琴折叠与底部实时上下文栏：所有右侧功能区支持点击标题一键收起/展开，双图裁剪顶部 5 步工具与对应面板自动联动，并消除自动调平后的过期黄色倾斜警告；底部「备份资料库」后新增当前源文件夹 / 选中条带文件名 / BCA 记录名实时提示。',
        '升级导出智能命名与选目录直达：放宽长文件夹名截断上限至 80 字符；导出弹窗新增可编辑「文件名前缀」（单 Panel 默认用源文件夹名且不加冗余 _PanelA，多 Panel 自动加 _PanelA/B）；点击「选目录」直接定位到原图所在文件夹，导出后提示条新增「新标签预览 / 复制文件名」快捷按钮。',
        '灰度定量页蛋白标签按组图顺序分组展示（如 IP: Flag / V5 | Input: GAPDH / Flag）并优化操作提示排版；BCA 配样面板「默认稀释倍数」更名为更清晰的「测 BCA 预稀释倍数」并附带说明提示。',
      ],
    ],
    [
      'v1.0.3',
      '2026-12-28',
      [
        '样品泳道数升级为「整套 Panel 一次锁定」：首次测道优先直接采用内参（支持 Actin / GAPDH / Tubulin / HSP90 / Vinculin / Lamin / Histone / Na-K-ATPase / β2M / VDAC 等），无内参时取条带数最多者，同 Panel 切换其它蛋白不再反复重算跳变。',
        '新增「本次实验内参」自由选择：在双图裁剪右侧可直接指定或切换本套实验的内参图像，选定后立即基于该内参自动测道修正并锁定整个 Panel。',
        '优化灰度定量过曝判定并新增「红标过曝」可视化：改为仅统计真正触底像素（原始灰度=0）且按条带自身有效信号占比 ≥15% 判定，大幅减少正常清晰条带的误报；定量页新增类似 ImageJ HiLo 的「红标过曝」开关，一键高亮查看触底区域。',
      ],
    ],
    [
      'v1.0.2',
      '2026-12-27',
      [
        '新增分层可编辑 Photoshop (.psd) 导出：在导出弹窗「汇报与投稿」中紧接 PPTX 全套提供 300 DPI 8-bit RGB 分层 PSD，包含独立白色背景、按蛋白命名的「条带图像」图层组、「线条与边框」图层组与原生可编辑 PS 文字图层组（TySh），可直接用 Photoshop 逐元素二次精修。',
        '重构「样品泳道数」自动估算引擎：将界面文案明确为「样品泳道」（不含 Marker），改用基于发光图水平条带周期自相关与非极大值抑制峰计数的算法，大幅提升 6 道 / 12 道等真实实验的识别准确率。',
        '修复长名称 Panel 标签撑出左侧边栏导致「×」删除按钮不可见的问题：标签文本自动省略号截断并固定显示删除按钮，同时在「改名」弹窗新增「简写为 Panel X」「填入完整文件夹名」「Panel X · 文件夹名」快捷按钮。',
      ],
    ],
    [
      'v1.0.1',
      '2026-12-27',
      [
        '修复组图右侧「* / IgG H」行标记与分组线重叠及超出画布边界的排版问题：渲染引擎新增行标记专属边距层，新增标记自动错开纵向位置，并支持在画布上直接上下拖动微调。',
        '全面打磨 BCA 界面视觉与交互：修复左侧搜索框双层边框与底部按钮样式、右侧栏统一为纯白底色、修复工作液摘要超边框问题；快捷配制体积标签升级为可自由增删（+ / ×）并持久化；标曲图支持点击放大预览与点外关闭。',
        '升级组图与泳道表头体验：点击表头样式按钮不再回跳顶部；组图与泳道表头之间新增可拖拽上下分隔条；修复表头输入后按 Tab 键自动带入空格的问题，并新增「本格无线」按单元格隐藏横线开关。',
        '升级左侧图层交互与导出防重：支持拖入分组智能归组、双击分组名/蛋白名就地改名、新建 Panel 自动记住上次布局预设；导出附带 .gel.json 新增内容指纹去重与错峰下载，避免重复生成 (1)(2) 副本及触发浏览器多文件拦截。',
      ],
    ],
    [
      'v1.0.0',
      '2026-12-27',
      [
        '全站 UI 统一为 Precision Lab 风格并彻底消除「格中套格」：统一全部 6 张数据表格的圆角卡片、浅灰表头、纯白可编辑格 vs 浅灰只读自动计算格，并为每张表统一配齐右上角「复制表格」按钮与完整深色模式适配。',
        '全站上线真 Excel 多格交互引擎：所有数据表格均支持鼠标拖拽与 Shift+点击矩形连选（蓝色选区框）、Delete/Backspace 一键清空选中可编辑格（自动跳过只读格）、⌘/Ctrl+C 复制选区 TSV、Tab/Enter/方向键移动，BCA 页同步接入 20 步撤销/重做（⌘Z / ⌘⇧Z）。',
        'BCA 定量升级为独立多记录库架构：进入 BCA 页时左侧自动切换为「BCA 记录库」（新建、搜索、多条历史管理、复制、删除、.bca.json 导入导出）；「同步到 Panel」升级为可选弹窗（可指定任意 Panel 或新建 Panel，按需勾选同步样本名/实验详情/关联绑定），仅已绑定的 BCA 会随 .gel.json 与 WB 归档一并保存，并在归档详情中支持一键「在 BCA 中打开」。',
        'BCA 配样与体验全面打磨：默认切换为「按单孔蛋白量」模式并支持自由输入「最终配制总体系 (μL)」；「样本名称」列支持多列智能粘贴（样本名 + OD1~3）；「浓度不足」徽标支持悬停查看最大可配浓度并点击一键拉齐；右侧工作液配制默认折叠为一行摘要；底部「备份资料库」升级为四合一备份（含 BCA 记录库）。',
      ],
    ],
  ]
  dialog(
    '更新日志（当前 v' + APP_VERSION + '）',
    '<div class="cl-scroll">' +
      logs
        .slice(0, 5)
        .map(
          ([ver, dt, items]) =>
            '<div class="cl-card">' +
            '<div class="cl-card-head">' +
            '<span class="cl-ver-tag">' +
            esc(ver) +
            '</span>' +
            '<span class="cl-ver-date">' +
            esc(dt) +
            '</span>' +
            '</div>' +
            '<ul>' +
            items.map((x) => '<li>' + esc(x) + '</li>').join('') +
            '</ul></div>',
        )
        .join('') +
      '</div>' +
      '<div class="cl-footer">' +
      btn('close', '知道了', 'primary') +
      '</div>',
    true,
  )
  $('dialog')?.classList.add('cl-dlg')
}
function openFeedbackDialog() {
  dialog(
    '意见反馈 · GelFig',
    '<p class="muted" style="margin-top:0;font-size:12px">遇到 Bug 或有新功能建议？欢迎直接留言给开发者。</p>' +
      field(
        '反馈类型',
        '<select id="fb-type" class="txt" style="flex:1">' +
          '<option value="功能建议">功能建议</option>' +
          '<option value="Bug 反馈">Bug 反馈</option>' +
          '<option value="排版 / 导出需求">排版 / 导出需求</option>' +
          '<option value="其他">其他</option></select>',
      ) +
      field(
        '称呼 / 邮箱',
        '<input id="fb-contact" type="text" class="txt" placeholder="可选，方便回复你" style="flex:1">',
      ) +
      '<div style="margin-top:8px"><div class="muted" style="font-size:12px;margin-bottom:4px">详细说明</div>' +
      '<textarea id="fb-msg" class="txt" rows="4" style="width:100%;height:auto;padding:8px;resize:vertical" placeholder="请描述你遇到的情况、复现步骤或希望新增的功能…"></textarea></div>' +
      '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
      btn('close', '取消', 'outline') +
      btn('submitFeedback', '发送反馈', 'primary') +
      '</div>',
  )
}

async function submitFeedbackForm() {
  const type = $('#fb-type')?.value || '功能建议'
  const contact = ($('#fb-contact')?.value || '').trim()
  const message = ($('#fb-msg')?.value || '').trim()
  if (!message) return toast('请先填写反馈内容')
  toast('正在发送反馈…')
  const endpoint = 'https' + '://api.web3forms.com/submit'
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: 'db890e3d-02d3-45c9-9d05-9515f81b089a',
        from_name: 'GelFig WB Studio',
        subject: '[GelFig] ' + type + ' (v' + APP_VERSION + ')',
        tool: 'GelFig (Immunoblotting-fig)',
        version: APP_VERSION,
        category: type,
        contact: contact || '未留联系方式',
        message,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.success !== false) {
      $('dialog').close()
      toast('感谢反馈，已发送成功！')
    } else {
      toast('发送失败：' + (data.message || '请检查网络连接'))
    }
  } catch {
    toast('网络请求失败，请检查网络连接后重试')
  }
}

// ============================================================
// GelFig v0.9.8 Helpers: Universal Resizable Columns, Popover Flip,
// Smart Project Save / Subfolder Restore, Compose Text Boxes,
// Archive More Menu, Unified 3-in-1 Library Backup & Auto Changelog
// ============================================================

const COL_WIDTHS_KEY = 'gelfig_col_widths_v1'
const LAST_SEEN_VER_KEY = 'gelfig_last_seen_version'

function loadColWidths() {
  try {
    const raw = localStorage.getItem(COL_WIDTHS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') return parsed
    }
  } catch {}
  return {}
}

function saveColWidth(tblKey, colIdx, widthPx) {
  if (!tblKey || !Number.isInteger(colIdx) || !Number.isFinite(widthPx)) return
  try {
    const map = loadColWidths()
    if (!map[tblKey] || typeof map[tblKey] !== 'object') map[tblKey] = {}
    map[tblKey][colIdx] = Math.max(34, Math.round(widthPx))
    localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(map))
  } catch {}
}

function clearColWidth(tblKey, colIdx) {
  if (!tblKey) return
  try {
    const map = loadColWidths()
    if (map[tblKey] && Object.prototype.hasOwnProperty.call(map[tblKey], colIdx)) {
      delete map[tblKey][colIdx]
      localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(map))
    }
  } catch {}
}

function applySavedColWidths(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return
  const map = loadColWidths()
  for (const tbl of root.querySelectorAll('table[data-col-tbl]')) {
    const key = tbl.dataset.colTbl
    const saved = map[key]
    if (!saved) continue
    const ths = tbl.querySelectorAll('thead tr:first-child th')
    for (const [idxStr, w] of Object.entries(saved)) {
      const idx = Number(idxStr)
      const th = ths[idx]
      if (th && Number.isFinite(w) && w >= 34) {
        th.style.width = w + 'px'
        th.style.minWidth = w + 'px'
      }
    }
  }
  const mat = root.querySelector?.('#cond-matrix')
  if (mat && map['cond-matrix']) {
    const rulerCells = Array.from(mat.querySelectorAll('.ruler-cell'))
    if (rulerCells.length) {
      const saved = map['cond-matrix']
      const cur = rulerCells.map((el, i) =>
        Number.isFinite(saved[i]) && saved[i] >= 22
          ? saved[i]
          : Math.max(22, Math.round(el.getBoundingClientRect().width) || (i === 0 ? 22 : i === 1 ? 84 : i === 2 ? 168 : 44)),
      )
      mat.style.gridTemplateColumns = cur.map((w) => w + 'px').join(' ')
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('dblclick', (e) => {
    const resizer = e.target.closest?.('.col-resizer')
    if (!resizer) return
    e.preventDefault()
    e.stopPropagation()
    const cell = resizer.parentElement
    const tbl = cell?.closest('table')
    if (tbl) {
      const idx = Array.from(cell.parentElement.children).indexOf(cell)
      const tblKey = tbl.dataset.colTbl || tbl.className.split(' ')[0] || 'tbl'
      cell.style.width = ''
      cell.style.minWidth = ''
      clearColWidth(tblKey, idx)
      toast('已自动适配该列宽度')
      return
    }
    const mat = cell?.closest('#cond-matrix')
    if (mat) {
      const rulerCells = Array.from(mat.querySelectorAll('.ruler-cell'))
      const idx = rulerCells.indexOf(cell)
      if (idx >= 0) {
        clearColWidth('cond-matrix', idx)
        mat.style.gridTemplateColumns =
          '22px 84px 168px repeat(' + s.count + ',minmax(38px,1fr)) 26px'
        toast('已恢复泳道表头默认列宽')
      }
    }
  })
}

function positionSymbolPopover() {
  const pop = $('.sym-popover')
  const trigger = $('[data-act="togglesympop"]')
  if (!pop || !trigger) return
  const tr = trigger.getBoundingClientRect()
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  const popW = Math.min(360, vw - 24)
  pop.style.position = 'fixed'
  pop.style.width = popW + 'px'
  pop.style.zIndex = '420'
  const left = Math.max(12, Math.min(vw - popW - 12, tr.left))
  pop.style.left = left + 'px'
  const spaceBelow = vh - tr.bottom - 14
  const spaceAbove = tr.top - 14
  if (spaceBelow < 240 && spaceAbove > spaceBelow) {
    pop.style.top = 'auto'
    pop.style.bottom = Math.max(12, vh - tr.top + 6) + 'px'
    pop.style.maxHeight = Math.max(160, Math.min(340, spaceAbove - 10)) + 'px'
  } else {
    pop.style.bottom = 'auto'
    pop.style.top = Math.min(vh - 180, tr.bottom + 6) + 'px'
    pop.style.maxHeight = Math.max(160, Math.min(340, spaceBelow - 10)) + 'px'
  }
}

function sanitizeFilePart(str) {
  return String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)
}

function suggestProjectFileName(scope = 'all') {
  const datePart = (s.labNotes?.date || s.detectedFolderDate || todayISO()).replace(/-/g, '')
  if (scope === 'current' || panels.length <= 1) {
    const base = sanitizeFilePart(s.sourceFolder || s.name || 'Panel')
    const hasDate = /^\d{8}/.test(base)
    return (hasDate ? base : datePart + '_' + base) + '.gel.json'
  }
  const parent = sanitizeFilePart(s.parentFolder || '')
  if (parent) {
    const hasDate = /^\d{8}/.test(parent)
    return (hasDate ? parent : datePart + '_' + parent) + '_AllPanels.gel.json'
  }
  return datePart + '_GelFig_' + panels.length + 'Panels.gel.json'
}

function openSaveProjectDialog() {
  const scope = exportProjectScope === 'current' ? 'current' : 'all'
  const suggested = suggestProjectFileName(scope)
  dialog(
    '保存工程文件（.gel.json）',
    '<p class="muted" style="margin-top:0">当前工作簿包含 <b>' +
      panels.length +
      ' 个 Panel</b>。请选择保存模式（下次直接拖入对应文件夹即可自动识别并恢复）：</p>' +
      '<div class="save-mode-grid">' +
      '<button type="button" class="save-mode-card' +
      (scope === 'all' ? ' active' : '') +
      '" data-act="savemode:all">' +
      '<b>模式 A：保存全部 ' +
      panels.length +
      ' 个 Panel（推荐）</b>' +
      '<small>合为一个总工程文件。建议存入<b>大文件夹根目录</b>，下次拖入总文件夹一键恢复全部 Panel。</small>' +
      '</button>' +
      '<button type="button" class="save-mode-card' +
      (scope === 'current' ? ' active' : '') +
      '" data-act="savemode:current">' +
      '<b>模式 B：仅保存当前「' +
      esc(s.name) +
      '」</b>' +
      '<small>单独存为一个子工程文件。建议存入<b>该 Panel 对应的 TIFF 子文件夹</b>，独立管理。</small>' +
      '</button>' +
      '</div>' +
      field(
        '工程文件名',
        '<input id="save-proj-fname" type="text" class="txt" value="' +
          esc(suggested) +
          '" style="flex:1">',
      ) +
      '<div class="row" style="margin-top:16px;justify-content:flex-end">' +
      btn('close', '取消', 'outline') +
      btn('confirmsaveproj', '确认保存工程', 'primary') +
      '</div>',
  )
}

async function restoreIntoSinglePanel(targetPanel, data, fileName = '') {
  if (!targetPanel || !data) return false
  const fmt = data.format
  if (!['GelFig/1', 'GelFig/2', 'GelFig/3', 'GelFig/4'].includes(fmt)) return false
  const rawPanels = fmt === 'GelFig/4' || fmt === 'GelFig/3' ? data.panels : [data.panel]
  if (!Array.isArray(rawPanels) || !rawPanels.length) return false

  const panelFileSet = new Set(targetPanel.fileIds || [])
  const restrictToPanel = panelFileSet.size > 0
  const findLocalMatch = (id, merge) => {
    try {
      const [path, name, hash] = JSON.parse(id)
      const candidates = files.filter((f) => f.merge === merge && f.hash === hash && f.file.name === name)
      const inPanel = candidates.find((f) => panelFileSet.has(f.id))
      if (restrictToPanel) return inPanel || null
      return inPanel || candidates.find((f) => f.path === path) || (candidates.length === 1 ? candidates[0] : null)
    } catch {
      return null
    }
  }

  // Pick the panel in rawPanels that actually matches targetPanel's imported files / folder (never blindly rawPanels[0])
  let srcPanel = null
  let bestScore = -1
  for (const cand of rawPanels) {
    if (!cand || !Array.isArray(cand.rows)) continue
    let matchedRows = 0
    for (const r of cand.rows) {
      if (r.raw && findLocalMatch(r.raw, false)) matchedRows++
    }
    const folderMatch =
      (targetPanel.sourceFolder && cand.sourceFolder && targetPanel.sourceFolder === cand.sourceFolder) ||
      (targetPanel.name && cand.name && targetPanel.name === cand.name)
    if (restrictToPanel && cand.rows.length > 0 && matchedRows === 0) continue
    const score = matchedRows * 10 + (folderMatch ? 5 : 0)
    if (score > bestScore) {
      bestScore = score
      srcPanel = cand
    }
  }
  if (!srcPanel || !Array.isArray(srcPanel.rows)) return false

  const migratedRows = []
  for (const r of srcPanel.rows) {
    const f = findLocalMatch(r.raw, false)
    if (!f) return false
    const m = r.merge ? findLocalMatch(r.merge, true) : null
    const lev =
      fmt !== 'GelFig/1' && r.leveling && (r.leveling.enabled || r.leveling.rot180)
        ? computeLeveling(f.w, f.h, r.leveling.p1, r.leveling.p2, r.leveling.angleDeg ?? 0, !!r.leveling.rot180)
        : identityLeveling(f.w, f.h)
    const box = clip(r.box, lev.canvasW, lev.canvasH)
    const adj =
      fmt === 'GelFig/4' && r.adjust
        ? {
            invert: Boolean(r.adjust.invert),
            min: Math.max(0, Math.min(254, Number(r.adjust.min ?? 0))),
            max: Math.max(1, Math.min(255, Number(r.adjust.max ?? 255))),
          }
        : defaultDisplayAdjust()
    const rowId = typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID()
    const newRow = {
      ...r,
      id: rowId,
      raw: f.id,
      merge: m?.id || null,
      box,
      leveling: lev,
      adjust: adj,
      markers: Array.isArray(r.markers) ? r.markers.map((mk) => ({ ...mk })) : [],
      exclusions: Array.isArray(r.exclusions) ? r.exclusions.map((ex) => ({ ...ex })) : [],
      bands: Array.isArray(r.bands) ? r.bands.map((bd) => ({ ...bd })) : [],
      notes: Array.isArray(r.notes) ? r.notes.map((nt) => ({ ...nt })) : [],
      splices: Array.isArray(r.splices) ? [...r.splices] : [],
    }
    migratedRows.push(newRow)
    panelFileSet.add(f.id)
    if (m) panelFileSet.add(m.id)
    cache.set(rowId, raster(await load(f), box, Infinity, lev, 255, adj))
  }

  Object.assign(targetPanel, {
    name: typeof srcPanel.name === 'string' && srcPanel.name ? srcPanel.name : targetPanel.name,
    cellLine: typeof srcPanel.cellLine === 'string' ? srcPanel.cellLine : '',
    cellLinePos: srcPanel.cellLinePos || 'top',
    cellLineSize: Number(srcPanel.cellLineSize) || 0,
    cellLineBold: srcPanel.cellLineBold !== false,
    cellLineItalic: Boolean(srcPanel.cellLineItalic),
    labelAlign: srcPanel.labelAlign === 'left' ? 'left' : 'right',
    laneNumbers: Boolean(srcPanel.laneNumbers),
    showQuant: Boolean(srcPanel.showQuant),
    quantRefRowId: srcPanel.quantRefRowId || '',
    quantFoldLane: Number.isInteger(srcPanel.quantFoldLane) ? srcPanel.quantFoldLane : 0,
    loadingControlFileId: srcPanel.loadingControlFileId || '',
    laneCountLocked: Boolean(srcPanel.laneCountLocked),
    laneCountSource: srcPanel.laneCountSource || '',
    trashedFamilies: Array.isArray(srcPanel.trashedFamilies) ? [...srcPanel.trashedFamilies] : [],
    font: fonts.includes(srcPanel.font) ? srcPanel.font : targetPanel.font,
    size: Number.isFinite(srcPanel.size) ? srcPanel.size : targetPanel.size,
    width: Number.isFinite(srcPanel.width) ? srcPanel.width : targetPanel.width,
    side: ['左侧', '右侧'].includes(srcPanel.side) ? srcPanel.side : targetPanel.side,
    gap: Number.isFinite(srcPanel.gap) ? srcPanel.gap : targetPanel.gap,
    groupgap: Number.isFinite(srcPanel.groupgap) ? srcPanel.groupgap : targetPanel.groupgap,
    border: typeof srcPanel.border === 'boolean' ? srcPanel.border : targetPanel.border,
    frame: Number.isFinite(srcPanel.frame) ? srcPanel.frame : targetPanel.frame,
    kda: typeof srcPanel.kda === 'boolean' ? srcPanel.kda : targetPanel.kda,
    preset: srcPanel.preset || targetPanel.preset,
    count: Number.isInteger(srcPanel.count) ? srcPanel.count : targetPanel.count,
    sortMode: srcPanel.sortMode || 'manual',
    mirrorLayout: Boolean(srcPanel.mirrorLayout),
    groupVertical: Boolean(srcPanel.groupVertical),
    labelPrefix: typeof srcPanel.labelPrefix === 'string' ? srcPanel.labelPrefix : '',
    outerGroup: typeof srcPanel.outerGroup === 'string' ? srcPanel.outerGroup : '',
    rows: migratedRows,
    conditions: Array.isArray(srcPanel.conditions) ? srcPanel.conditions.map(normalizeAppCond) : [],
    annotations: Array.isArray(srcPanel.annotations) ? srcPanel.annotations.map((a) => ({ ...a })) : [],
    labNotes: { ...defaultLabNotes(), ...(srcPanel.labNotes || {}) },
    fileIds: Array.from(panelFileSet),
    lastProjectFileName: fileName || srcPanel.lastProjectFileName || '',
  })
  return true
}

function openAnnotationEditDialog(annId) {
  const ann = (s.annotations || []).find((a) => a.id === annId)
  if (!ann) return
  dialog(
    '编辑自由文本框（可拖动位置 · 随成图矢量导出）',
    field(
      '文本内容',
      '<input id="ann-edit-text" type="text" class="txt" value="' +
        esc(ann.text || '') +
        '" placeholder="如 Day 1 重复 / 10% SDS-PAGE / 换批次抗体" style="flex:1">',
    ) +
      '<div class="row" style="gap:14px;margin-top:8px;flex-wrap:wrap">' +
      field(
        '字号 (pt)',
        '<input id="ann-edit-size" type="number" class="txt" min="4" max="24" step="0.5" value="' +
          esc(ann.fontSize || s.size || 7) +
          '" style="width:72px">',
      ) +
      field(
        '颜色',
        '<input id="ann-edit-color" type="color" value="' +
          esc(ann.color || '#334155') +
          '" style="width:40px;height:28px;border:1px solid var(--line);border-radius:6px">',
      ) +
      '</div>' +
      '<div class="row" style="gap:16px;margin-top:8px">' +
      '<label class="dotsync-lbl"><input type="checkbox" id="ann-edit-bold" ' +
      (ann.bold ? 'checked' : '') +
      '> 加粗</label>' +
      '<label class="dotsync-lbl"><input type="checkbox" id="ann-edit-italic" ' +
      (ann.italic ? 'checked' : '') +
      '> 斜体</label>' +
      '<label class="dotsync-lbl"><input type="checkbox" id="ann-edit-bg" ' +
      (ann.bg ? 'checked' : '') +
      '> 带浅色底框</label>' +
      '</div>' +
      '<div class="row" style="margin-top:16px;justify-content:space-between">' +
      btn('delann:' + ann.id, '删除文本框', 'outline danger-btn') +
      row(btn('close', '取消', 'outline') + btn('saveann:' + ann.id, '保存', 'primary')) +
      '</div>',
  )
  setTimeout(() => {
    const inp = $('#ann-edit-text')
    if (inp) {
      inp.focus()
      inp.select()
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') run('saveann:' + ann.id)
      }
    }
  }, 20)
}

function closeArchiveMoreMenu() {
  const old = $('.arch-more-menu')
  if (old) old.remove()
}

function toggleArchiveMoreMenu(id) {
  const existing = $('.arch-more-menu')
  if (existing && existing.dataset.forId === id) {
    existing.remove()
    return
  }
  closeArchiveMoreMenu()
  const btnEl = document.querySelector('.arch-more-btn[data-act="archMore:' + CSS.escape(id) + '"]')
  if (!btnEl) return
  const menu = document.createElement('div')
  menu.className = 'arch-more-menu'
  menu.dataset.forId = id
  menu.innerHTML =
    '<button type="button" data-act="archReuse:' +
    esc(id) +
    '">复用泳道条件</button>' +
    '<button type="button" data-act="archDlProj:' +
    esc(id) +
    '">导出工程 (.gel.json)</button>' +
    '<button type="button" class="danger" data-act="archDel:' +
    esc(id) +
    '">删除该条归档</button>'
  const host = $('dialog[open]') || document.body
  host.appendChild(menu)
  const r = btnEl.getBoundingClientRect()
  const mw = menu.offsetWidth || 148
  const mh = menu.offsetHeight || 104
  const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw))
  const top = r.bottom + mh + 8 > window.innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest?.('.arch-more-menu') && !e.target.closest?.('.arch-more-btn')) {
      closeArchiveMoreMenu()
    }
  })
}

async function openPersonalLibraryBackupDialog() {
  let archCount = archiveCache.length
  try {
    const all = await listArchiveEntries()
    archCount = all.length
  } catch {}
  dialog(
    '个人资料库一键备份与恢复（三库合一）',
    '<p class="muted" style="margin-top:0">抗体库、WB 归档库、实验详情模板与常用词库默认保存在本机浏览器中（不随单个 <code>.gel.json</code> 工程文件分散保存）。建议定期打包备份一份到云盘或 U 盘，换电脑或重装浏览器时可一键无损还原。</p>' +
      '<div class="banner info" style="margin-bottom:12px">' +
      '当前本机资料库概览：<b>' +
      antibodies.length +
      '</b> 条抗体 · <b>' +
      archCount +
      '</b> 条 WB 归档 · <b>' +
      labTemplates.length +
      '</b> 个实验模板 · <b>' +
      (prefs.groups?.length || 0) +
      '</b> 个常用分组' +
      '</div>' +
      '<div class="row" style="gap:10px;justify-content:flex-end">' +
      btn('importLibBackup', '从备份 JSON 恢复', 'outline') +
      btn('exportLibBackup', '一键导出三合一备份 (.json)', 'primary') +
      '</div>',
  )
}

async function exportPersonalLibraryBackup() {
  try {
    const entries = await listArchiveEntries()
    const payload = {
      format: 'GelFig-Library-Backup/1',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      antibodies,
      labTemplates,
      labChips,
      labSchema,
      prefs,
      archiveTree,
      archiveEntries: entries,
      bcaRecords: listBcaRecords(),
    }
    const fname = 'GelFig-Library-Backup-' + todayISO() + '.json'
    await save(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), fname)
    $('dialog')?.close()
    toast('已导出个人资料库四合一备份：' + fname)
  } catch (err) {
    toast('导出失败：' + (err?.message || '未知错误'))
  }
}

async function importPersonalLibraryBackup(file) {
  const text = await file.text()
  const data = JSON.parse(text)
  if (!data || data.format !== 'GelFig-Library-Backup/1') {
    throw Error('不是有效的 GelFig 个人资料库备份文件（需 GelFig-Library-Backup/1 格式）')
  }
  let abAdded = 0
  if (Array.isArray(data.antibodies)) {
    const known = new Set(antibodies.map((a) => a.id))
    for (const item of data.antibodies) {
      if (item && item.protein) {
        const rec = normalizeAntibodyRecord(item)
        if (!known.has(rec.id)) {
          antibodies.push(rec)
          known.add(rec.id)
          abAdded++
        }
      }
    }
    saveAntibodies()
  }
  let tplAdded = 0
  if (Array.isArray(data.labTemplates)) {
    const knownTpl = new Set(labTemplates.map((t) => t.name))
    for (const t of data.labTemplates) {
      if (t && t.name && !knownTpl.has(t.name)) {
        labTemplates.push(t)
        knownTpl.add(t.name)
        tplAdded++
      }
    }
    saveLabTemplates()
  }
  if (data.labChips && typeof data.labChips === 'object') {
    for (const [k, arr] of Object.entries(data.labChips)) {
      if (Array.isArray(arr)) {
        labChips[k] = Array.from(new Set([...(labChips[k] || []), ...arr]))
      }
    }
    saveLabChips()
  }
  if (Array.isArray(data.labSchema) && data.labSchema.length) {
    labSchema = data.labSchema
    saveLabSchema()
  }
  if (data.prefs && typeof data.prefs === 'object') {
    if (Array.isArray(data.prefs.groups)) {
      prefs.groups = Array.from(new Set([...prefs.groups, ...data.prefs.groups]))
    }
    if (data.prefs.groupMap) prefs.groupMap = { ...prefs.groupMap, ...data.prefs.groupMap }
    if (data.prefs.proteinMap) prefs.proteinMap = { ...prefs.proteinMap, ...data.prefs.proteinMap }
    savePrefs()
  }
  if (Array.isArray(data.archiveTree) && data.archiveTree.length) {
    const existingNames = new Set(archiveTree.map((p) => p.name))
    for (const proj of data.archiveTree) {
      if (proj?.name && !existingNames.has(proj.name)) {
        archiveTree.push(proj)
        existingNames.add(proj.name)
      }
    }
    saveArchiveProjectTree(archiveTree)
  }
  let archAdded = 0
  if (Array.isArray(data.archiveEntries) && data.archiveEntries.length) {
    archAdded = await importArchiveEntries(data.archiveEntries)
    archiveCache = await listArchiveEntries()
  }
  let bcaAdded = 0
  if (Array.isArray(data.bcaRecords) && data.bcaRecords.length) {
    bcaAdded = importBcaRecordsBatch(data.bcaRecords)
  }
  $('dialog')?.close()
  render()
  return (
    '已恢复资料库：新增 ' +
    abAdded +
    ' 条抗体、' +
    archAdded +
    ' 条归档、' +
    tplAdded +
    ' 个实验模板、' +
    bcaAdded +
    ' 条 BCA 记录'
  )
}

function checkAutoShowChangelog() {
  try {
    const seen = localStorage.getItem(LAST_SEEN_VER_KEY)
    if (seen !== APP_VERSION) {
      localStorage.setItem(LAST_SEEN_VER_KEY, APP_VERSION)
      setTimeout(() => {
        if (!$('dialog')?.open) openChangelogDialog()
      }, 220)
    }
  } catch {}
}

/* ============================================================================
 * Compose Photoshop-Style Free-Form Annotation Inspector & Inline Editor
 * ========================================================================== */
function annotationInspectorHtml() {
  if (!selAnnId) return ''
  const ann = (s.annotations || []).find((a) => a.id === selAnnId)
  if (!ann) {
    selAnnId = null
    return ''
  }
  const fonts = [
    ['', '跟随组图字体'],
    ['Arial', 'Arial'],
    ['Helvetica', 'Helvetica'],
    ['Times New Roman', 'Times New Roman'],
    ['PingFang SC', '苹方 / 无衬线'],
  ]
  const swatches = ['#111827', '#475569', '#2563eb', '#dc2626', '#059669', '#7c3aed']
  const syms = ['α', 'β', 'μ', '°', '±', '×']
  return (
    '<div class="ann-inspector">' +
    '<div class="ann-insp-head">' +
    '<span>自由文本框（已选中）</span>' +
    '<button type="button" class="ico" data-act="deselectann" title="取消选中">×</button>' +
    '</div>' +
    '<input type="text" id="ann-insp-text" class="txt" value="' +
    esc(ann.text || '') +
    '" placeholder="输入文字（支持 ^上标^ / ~下标~）">' +
    '<div class="ann-insp-grid">' +
    '<select id="ann-insp-font">' +
    fonts
      .map(([val, lbl]) => '<option value="' + esc(val) + '"' + ((ann.font || '') === val ? ' selected' : '') + '>' + esc(lbl) + '</option>')
      .join('') +
    '</select>' +
    '<input type="number" id="ann-insp-size" class="txt" min="4" max="24" step="0.5" value="' +
    esc(ann.fontSize || s.size || 7) +
    '" title="字号 (pt)">' +
    '</div>' +
    '<div class="ann-insp-bar">' +
    '<button type="button" class="' + (ann.bold ? 'active' : '') + '" data-act="anntoggle:' + esc(ann.id) + ':bold" title="加粗"><b>B</b></button>' +
    '<button type="button" class="' + (ann.italic ? 'active' : '') + '" data-act="anntoggle:' + esc(ann.id) + ':italic" title="斜体"><i>I</i></button>' +
    '<button type="button" data-act="annwrap:' + esc(ann.id) + ':sup" title="插入上标 ^...^">x²</button>' +
    '<button type="button" data-act="annwrap:' + esc(ann.id) + ':sub" title="插入下标 ~...~">x₂</button>' +
    syms
      .map((ch) => '<button type="button" data-act="annsym:' + esc(ann.id) + ':' + esc(ch) + '" title="插入 ' + esc(ch) + '">' + esc(ch) + '</button>')
      .join('') +
    '</div>' +
    '<div class="ann-insp-colors">' +
    swatches
      .map(
        (c) =>
          '<button type="button" class="ann-swatch' +
          ((ann.color || '#111827').toLowerCase() === c ? ' active' : '') +
          '" style="background:' +
          c +
          '" data-act="anncolor:' +
          esc(ann.id) +
          ':' +
          c +
          '" title="' +
          c +
          '"></button>',
      )
      .join('') +
    '<input type="color" id="ann-insp-color" value="' +
    esc(ann.color || '#111827') +
    '" style="width:22px;height:20px;padding:0;border:1px solid var(--line);border-radius:4px;cursor:pointer">' +
    '<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;margin-left:auto;cursor:pointer">' +
    '<input type="checkbox" id="ann-insp-bg"' +
    (ann.bg ? ' checked' : '') +
    '>底框</label>' +
    '</div>' +
    '<div class="row" style="justify-content:space-between;gap:6px">' +
    btn('dupann:' + ann.id, '复制一份', 'outline') +
    btn('delann:' + ann.id, '删除 (⌫)', 'outline danger-btn') +
    '</div>' +
    '</div>'
  )
}

function bindAnnotationInspectorEvents() {
  if (!selAnnId) return
  const ann = (s.annotations || []).find((a) => a.id === selAnnId)
  if (!ann) return
  const textInp = $('#ann-insp-text')
  if (textInp) {
    textInp.oninput = () => {
      ann.text = textInp.value
      saveAutosave()
      redraw()
    }
  }
  const fontSel = $('#ann-insp-font')
  if (fontSel) {
    fontSel.onchange = () => {
      saveState()
      ann.font = fontSel.value
      saveAutosave()
      redraw()
    }
  }
  const sizeInp = $('#ann-insp-size')
  if (sizeInp) {
    sizeInp.onchange = () => {
      const v = Number(sizeInp.value)
      if (Number.isFinite(v) && v >= 4 && v <= 24) {
        saveState()
        ann.fontSize = v
        saveAutosave()
        redraw()
      }
    }
  }
  const colorInp = $('#ann-insp-color')
  if (colorInp) {
    colorInp.oninput = () => {
      ann.color = colorInp.value
      saveAutosave()
      redraw()
    }
  }
  const bgChk = $('#ann-insp-bg')
  if (bgChk) {
    bgChk.onchange = () => {
      saveState()
      ann.bg = !!bgChk.checked
      saveAutosave()
      redraw()
    }
  }
}

function openInlineAnnEditor(annId) {
  const ann = (s.annotations || []).find((a) => a.id === annId)
  const stage = $('.stage')
  const svgEl = $('.sheet svg')
  if (!ann || !stage || !svgEl || !lastScene) return
  selAnnId = annId
  const prev = stage.querySelector('.ann-inline-inp')
  if (prev) prev.remove()

  const ab = (lastScene.annBounds || []).find((b) => b.id === annId)
  const svgRect = svgEl.getBoundingClientRect()
  const stageRect = stage.getBoundingClientRect()
  const scaleX = svgRect.width / Math.max(1, lastScene.width)
  const scaleY = svgRect.height / Math.max(1, lastScene.height)
  const cx = svgRect.left - stageRect.left + stage.scrollLeft + (ab ? ab.cx : ann.x) * scaleX
  const cy = svgRect.top - stageRect.top + stage.scrollTop + (ab ? ab.cy : ann.y) * scaleY
  const boxW = Math.max(110, (ab ? ab.w * scaleX : 120) + 24)
  const fontPx = Math.max(12, Math.round((ann.fontSize || s.size || 7) * scaleY * 1.15))

  const inp = document.createElement('input')
  inp.type = 'text'
  inp.className = 'ann-inline-inp'
  inp.value = ann.text || ''
  inp.style.left = Math.max(6, Math.round(cx - boxW / 2)) + 'px'
  inp.style.top = Math.max(6, Math.round(cy - fontPx * 0.9)) + 'px'
  inp.style.width = Math.round(boxW) + 'px'
  inp.style.fontSize = fontPx + 'px'
  if (ann.font) inp.style.fontFamily = ann.font + ', sans-serif'
  if (ann.bold) inp.style.fontWeight = '700'
  if (ann.italic) inp.style.fontStyle = 'italic'

  let done = false
  const commit = (cancel = false) => {
    if (done) return
    done = true
    const nextText = inp.value.trim()
    inp.remove()
    if (!cancel && nextText && nextText !== ann.text) {
      saveState()
      ann.text = nextText
      saveAutosave()
    }
    render()
  }
  inp.onkeydown = (ev) => {
    ev.stopPropagation()
    if (ev.key === 'Enter') {
      ev.preventDefault()
      commit(false)
    } else if (ev.key === 'Escape') {
      ev.preventDefault()
      commit(true)
    }
  }
  inp.onblur = () => commit(false)
  stage.style.position = 'relative'
  stage.appendChild(inp)
  inp.focus()
  inp.select()
}

/* ============================================================================
 * BCA Protein Quantification & WB Sample Preparation (3-Column Excel Layout)
 * ========================================================================== */
const BCA_RECORDS_KEY = 'gelfig_bca_records_v2'
const BCA_LEGACY_KEY = 'gelfig_bca_state_v1'
let _bcaStore = null
let _bcaUndo = []
let _bcaRedo = []
let _bcaSearch = ''
let _bcaWrOpen = false

function normalizeBcaRecord(raw) {
  const base = defaultBcaState(raw?.preset || 'pierce_9')
  const merged = { ...base, ...(raw || {}) }
  if (!merged.id || typeof merged.id !== 'string') {
    merged.id = 'bca-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)
  }
  if (!merged.updatedAt) merged.updatedAt = Date.now()
  if (merged.prepMode !== 'conc' && merged.prepMode !== 'load') merged.prepMode = 'load'
  if (!Number.isFinite(Number(merged.loadTotalVol)) || Number(merged.loadTotalVol) <= 0) {
    const fallback = (Number(merged.loadVol) || 10) * (Number(merged.loadCount) || 3) * (Number(merged.overage) || 1.2)
    merged.loadTotalVol = Math.round(fallback > 0 ? fallback : 50)
  }
  if (Array.isArray(merged.samples)) {
    merged.samples = merged.samples.map((smp, idx) =>
      smp && smp.name === 'Sample ' + (idx + 1) ? { ...smp, name: '' } : smp,
    )
  }
  return merged
}

function ensureBcaStore() {
  if (_bcaStore) return _bcaStore
  try {
    const rawV2 = localStorage.getItem(BCA_RECORDS_KEY)
    if (rawV2) {
      const parsed = JSON.parse(rawV2)
      if (parsed && Array.isArray(parsed.records) && parsed.records.length) {
        const records = parsed.records.map(normalizeBcaRecord)
        const activeId = records.some((r) => r.id === parsed.activeId) ? parsed.activeId : records[0].id
        _bcaStore = { activeId, records }
        return _bcaStore
      }
    }
    const rawV1 = localStorage.getItem(BCA_LEGACY_KEY)
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1)
      if (parsedV1 && Array.isArray(parsedV1.standards) && Array.isArray(parsedV1.samples)) {
        const rec = normalizeBcaRecord(parsedV1)
        _bcaStore = { activeId: rec.id, records: [rec] }
        persistBcaStore()
        return _bcaStore
      }
    }
  } catch {}
  const fresh = normalizeBcaRecord(defaultBcaState('pierce_9'))
  _bcaStore = { activeId: fresh.id, records: [fresh] }
  return _bcaStore
}

function persistBcaStore() {
  if (!_bcaStore) return
  try {
    localStorage.setItem(BCA_RECORDS_KEY, JSON.stringify(_bcaStore))
  } catch {}
}

const BCA_VOL_PRESETS_KEY = 'gelfig_bca_vol_presets_v1'
const DEFAULT_BCA_VOL_PRESETS = [30, 50, 80, 100]
function getBcaVolPresets() {
  try {
    const raw = localStorage.getItem(BCA_VOL_PRESETS_KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) {
        const clean = arr.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0)
        if (clean.length) return clean
      }
    }
  } catch {}
  return [...DEFAULT_BCA_VOL_PRESETS]
}
function saveBcaVolPresets(arr) {
  try {
    localStorage.setItem(BCA_VOL_PRESETS_KEY, JSON.stringify(arr))
  } catch {}
}

function listBcaRecords() {
  const st = ensureBcaStore()
  return [...st.records].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

function getBca() {
  const st = ensureBcaStore()
  let cur = st.records.find((r) => r.id === st.activeId)
  if (!cur) {
    cur = st.records[0] || normalizeBcaRecord(defaultBcaState('pierce_9'))
    if (!st.records.length) st.records.push(cur)
    st.activeId = cur.id
  }
  return cur
}

function pushBcaUndo() {
  const cur = getBca()
  _bcaUndo.push(JSON.stringify(cur))
  if (_bcaUndo.length > 20) _bcaUndo.shift()
  _bcaRedo = []
}

function saveBca(next, recordUndo = false) {
  const st = ensureBcaStore()
  if (recordUndo) pushBcaUndo()
  const norm = normalizeBcaRecord(next)
  norm.updatedAt = Date.now()
  const idx = st.records.findIndex((r) => r.id === norm.id)
  if (idx >= 0) st.records[idx] = norm
  else st.records.unshift(norm)
  st.activeId = norm.id
  persistBcaStore()
}

function bcaUndoRedo(isUndo) {
  const src = isUndo ? _bcaUndo : _bcaRedo
  const dst = isUndo ? _bcaRedo : _bcaUndo
  if (!src.length) return
  const cur = getBca()
  dst.push(JSON.stringify(cur))
  const snap = JSON.parse(src.pop())
  saveBca(snap, false)
  render()
  toast(isUndo ? '已撤销上一步 BCA 修改' : '已重做 BCA 修改')
}

function openBcaRecordFromSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return
  const st = ensureBcaStore()
  const norm = normalizeBcaRecord(snap)
  const idx = st.records.findIndex((r) => r.id === norm.id)
  if (idx >= 0) {
    st.activeId = st.records[idx].id
  } else {
    st.records.unshift(norm)
    st.activeId = norm.id
    persistBcaStore()
  }
  _bcaUndo = []
  _bcaRedo = []
}

function importBcaRecordsBatch(arr) {
  if (!Array.isArray(arr) || !arr.length) return 0
  const st = ensureBcaStore()
  const known = new Set(st.records.map((r) => r.id))
  let added = 0
  for (const item of arr) {
    if (item && Array.isArray(item.standards) && Array.isArray(item.samples)) {
      const norm = normalizeBcaRecord(item)
      if (!known.has(norm.id)) {
        st.records.push(norm)
        known.add(norm.id)
        added++
      }
    }
  }
  if (added > 0) persistBcaStore()
  return added
}

function bcaSidebar() {
  const cur = getBca()
  const allRecs = listBcaRecords()
  const q = _bcaSearch.trim().toLowerCase()
  const shown = q
    ? allRecs.filter((r) => {
        const t = String(r.title || '').toLowerCase()
        const smps = (r.samples || []).map((x) => String(x.name || '').toLowerCase()).join(' ')
        return t.includes(q) || smps.includes(q)
      })
    : allRecs

  const fmtDate = (ts) => {
    try {
      const d = new Date(ts || Date.now())
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return y + '-' + m + '-' + day
    } catch {
      return todayISO()
    }
  }

  const cardsHtml = shown.length
    ? shown
        .map((rec) => {
          const isAct = rec.id === cur.id
          const fit = fitBcaCurve(rec.standards, { fitMode: rec.fitMode, subtractBlank: rec.subtractBlank })
          const linkedP = rec.linkedPanelId ? panels.find((p) => p.id === rec.linkedPanelId) : null
          const title = String(rec.title || '').trim() || '未命名 BCA'
          const r2Txt = fit.ok && fit.r2 !== null ? 'R²=' + fit.r2.toFixed(4) : '待录入'
          return (
            '<div class="bca-rec-card' +
            (isAct ? ' is-active' : '') +
            '" data-act="bcaSelectRec:' +
            esc(rec.id) +
            '">' +
            '<div class="bca-rec-top">' +
            '<span class="bca-rec-name" title="' +
            esc(title) +
            '">' +
            esc(title) +
            '</span>' +
            (linkedP ? '<span class="bca-rec-link" title="已关联到 ' + esc(linkedP.name) + '">→ ' + esc(linkedP.name) + '</span>' : '') +
            '</div>' +
            '<div class="bca-rec-meta">' +
            '<span>' +
            fmtDate(rec.updatedAt) +
            ' · ' +
            (rec.samples?.length || 0) +
            ' 样本 · ' +
            r2Txt +
            '</span>' +
            '<span class="bca-rec-acts">' +
            '<button type="button" data-act="bcaDupRec:' +
            esc(rec.id) +
            '" title="复制此记录">复制</button>' +
            (allRecs.length > 1
              ? '<button type="button" data-act="bcaDelRec:' + esc(rec.id) + '" title="删除此记录">×</button>'
              : '') +
            '</span></div></div>'
          )
        })
        .join('')
    : '<div class="muted" style="padding:18px 8px;text-align:center;font-size:12px">未找到匹配的 BCA 记录</div>'

  return (
    '<aside><div class="bar">' +
    row('<strong>BCA 记录库</strong>' + tag(allRecs.length + ' 条', 'blue')) +
    btn('bcaNewRec', '＋ 新建', 'outline', '新建一条空白 BCA 蛋白定量记录') +
    '</div>' +
    '<div class="bca-side-search">' +
    '<input type="search" id="bca-side-search" value="' +
    esc(_bcaSearch) +
    '" placeholder="搜索名称或样本名…">' +
    '</div>' +
    '<div class="bca-rec-list">' +
    cardsHtml +
    '</div>' +
    '<div class="origin"><div class="lineup">BCA 记录文件' +
    tag('仅本机') +
    '</div>' +
    btn('bcaExportJson', ic('file') + '导出当前 .bca.json', 'outline widebtn', '将当前 BCA 定量导出为独立 .bca.json 文件') +
    btn('bcaImportJson', '导入 .bca.json', 'outline widebtn', '从本机导入 .bca.json 记录文件') +
    '<input id="bca-json-inp" type="file" accept=".json,.bca.json" hidden>' +
    '</div></aside>'
  )
}

function bcaChartSvg(fit, sampleRows = []) {
  const W = 320
  const H = 200
  const m = { l: 42, r: 14, t: 14, b: 32 }
  const pw = W - m.l - m.r
  const ph = H - m.t - m.b
  const pts = fit?.points || []
  const smpPts = (sampleRows || [])
    .filter((r) => r.dilutedConc !== null && r.mean !== null)
    .map((r) => ({
      x: r.dilutedConc,
      y: r.mean - (fit?.blankMean || 0),
      name: r.name,
    }))

  const maxX = Math.max(fit?.maxStdConc || 2.0, ...pts.map((p) => p.x), ...smpPts.map((p) => p.x), 0.5) * 1.08
  const maxY = Math.max(fit?.maxStdOd || 1.0, ...pts.map((p) => p.y), ...smpPts.map((p) => p.y), 0.2) * 1.12
  const minY = Math.min(0, ...pts.map((p) => p.y), ...smpPts.map((p) => p.y))

  const sx = (x) => m.l + (Math.max(0, x) / maxX) * pw
  const sy = (y) => m.t + ph - ((y - minY) / Math.max(1e-6, maxY - minY)) * ph

  const xTicks = 4
  const yTicks = 4
  let grid = ''
  for (let i = 0; i <= xTicks; i++) {
    const xv = (maxX / xTicks) * i
    const px = sx(xv)
    grid +=
      '<line x1="' + px.toFixed(1) + '" y1="' + m.t + '" x2="' + px.toFixed(1) + '" y2="' + (m.t + ph) + '" stroke="#e5e7eb" stroke-width="1"/>' +
      '<text x="' + px.toFixed(1) + '" y="' + (m.t + ph + 13) + '" text-anchor="middle" font-size="9.5" fill="#64748b">' + xv.toFixed(2) + '</text>'
  }
  for (let i = 0; i <= yTicks; i++) {
    const yv = minY + ((maxY - minY) / yTicks) * i
    const py = sy(yv)
    grid +=
      '<line x1="' + m.l + '" y1="' + py.toFixed(1) + '" x2="' + (m.l + pw) + '" y2="' + py.toFixed(1) + '" stroke="#e5e7eb" stroke-width="1"/>' +
      '<text x="' + (m.l - 5) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="#64748b">' + yv.toFixed(2) + '</text>'
  }

  let curvePath = ''
  if (fit?.ok) {
    const steps = 50
    const d = []
    for (let i = 0; i <= steps; i++) {
      const xv = (maxX * i) / steps
      const yv = fit.evalY(xv)
      if (yv !== null && Number.isFinite(yv)) {
        d.push((d.length ? 'L' : 'M') + sx(xv).toFixed(1) + ' ' + sy(yv).toFixed(1))
      }
    }
    if (d.length > 1) {
      curvePath = '<path d="' + d.join(' ') + '" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round"/>'
    }
  }

  const stdDots = pts
    .map(
      (p) =>
        '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="3.4" fill="#1d4ed8" stroke="#ffffff" stroke-width="1">' +
        '<title>BSA ' + p.x + ' mg/mL · ΔOD ' + p.y.toFixed(3) + '</title></circle>',
    )
    .join('')

  const smpDots = smpPts
    .map(
      (p) =>
        '<rect x="' + (sx(p.x) - 2.8).toFixed(1) + '" y="' + (sy(p.y) - 2.8).toFixed(1) + '" width="5.6" height="5.6" rx="1" fill="#f97316" stroke="#ffffff" stroke-width="0.9">' +
        '<title>' + esc(p.name) + ' · ' + p.x.toFixed(2) + ' mg/mL (稀释后)</title></rect>',
    )
    .join('')

  const emptyHint = !fit?.ok
    ? '<text x="' + (W / 2) + '" y="' + (H / 2) + '" text-anchor="middle" font-size="11" fill="#94a3b8">录入 ≥ 2 个浓度 OD 自动绘图</text>'
    : ''

  let eqOverlay = ''
  if (fit?.ok && fit.equation) {
    const eqStr = String(fit.equation)
    const r2Str = 'R² = ' + (fit.r2 !== null && fit.r2 !== undefined ? fit.r2.toFixed(4) : '—')
    const boxW = Math.min(pw - 12, Math.max(92, Math.ceil(Math.max(eqStr.length, r2Str.length) * 5.2) + 14))
    const boxH = 27
    const boxX = m.l + pw - boxW - 5
    const boxY = m.t + ph - boxH - 5
    const r2Color = fit.r2 >= 0.99 ? '#15803d' : '#b45309'
    eqOverlay =
      '<g class="bca-svg-eq">' +
      '<rect x="' + boxX.toFixed(1) + '" y="' + boxY.toFixed(1) + '" width="' + boxW.toFixed(1) + '" height="' + boxH + '" rx="4" fill="#ffffff" fill-opacity="0.9" stroke="#e2e8f0" stroke-width="0.8"/>' +
      '<text x="' + (boxX + boxW - 6).toFixed(1) + '" y="' + (boxY + 11).toFixed(1) + '" text-anchor="end" font-size="8.8" font-weight="600" fill="#1e293b">' + esc(eqStr) + '</text>' +
      '<text x="' + (boxX + boxW - 6).toFixed(1) + '" y="' + (boxY + 22).toFixed(1) + '" text-anchor="end" font-size="8.8" font-weight="600" fill="' + r2Color + '">' + esc(r2Str) + '</text>' +
      '</g>'
  }

  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="-apple-system, BlinkMacSystemFont, &quot;Segoe UI&quot;, Roboto, Helvetica, Arial, sans-serif" class="bca-chart-svg" data-act="bcaZoomChart" title="点击放大查看标曲图">' +
    '<rect width="' + W + '" height="' + H + '" fill="#ffffff" rx="8"/>' +
    grid +
    '<line x1="' + m.l + '" y1="' + (m.t + ph) + '" x2="' + (m.l + pw) + '" y2="' + (m.t + ph) + '" stroke="#94a3b8" stroke-width="1.1"/>' +
    '<line x1="' + m.l + '" y1="' + m.t + '" x2="' + m.l + '" y2="' + (m.t + ph) + '" stroke="#94a3b8" stroke-width="1.1"/>' +
    curvePath +
    stdDots +
    smpDots +
    eqOverlay +
    emptyHint +
    '<text x="' + (m.l + pw / 2) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="10" fill="#475569">BSA (mg/mL)</text>' +
    '<text x="12" y="' + (m.t + ph / 2) + '" text-anchor="middle" font-size="10" fill="#475569" transform="rotate(-90 12 ' + (m.t + ph / 2) + ')">OD₅₆₂' + (fit?.blankMean ? ' (净)' : '') + '</text>' +
    '<g transform="translate(' + (m.l + 6) + ',' + (m.t + 5) + ')">' +
    '<circle cx="4" cy="4" r="3" fill="#1d4ed8"/><text x="11" y="7" font-size="9.5" fill="#475569">标曲</text>' +
    '<rect x="42" y="1" width="5.5" height="5.5" rx="1" fill="#f97316"/><text x="51" y="7" font-size="9.5" fill="#475569">样本</text>' +
    '</g>' +
    '</svg>'
  )
}

function bcaView() {
  const b = getBca()
  const presetInfo = BCA_PRESETS[b.preset] || BCA_PRESETS.pierce_9
  const fit = fitBcaCurve(b.standards, {
    fitMode: b.fitMode,
    subtractBlank: b.subtractBlank,
  })
  const calc = computeBcaSamples(b.samples, fit, b)

  const countFilledCols = (arr) =>
    arr.reduce((sum, item) => {
      const filled = (item.ods || []).filter((v, idx) => !item.excluded?.[idx] && String(v).trim() !== '').length
      return sum + (filled > 0 ? filled : 2)
    }, 0)
  const totalWells = countFilledCols(b.standards) + countFilledCols(b.samples)
  const wr = computeWorkingReagent(totalWells, b.wrPerWell, b.wrExtra)

  const presetOpts = Object.entries(BCA_PRESETS)
    .map(
      ([k, v]) =>
        '<option value="' + esc(k) + '"' + (b.preset === k ? ' selected' : '') + '>' + esc(v.name) + '</option>',
    )
    .join('')

  const r2Badge = fit.ok
    ? '<span class="' +
      (fit.r2 >= 0.99 ? 'bca-r2-ok' : 'bca-r2-warn') +
      '">R² = ' +
      fit.r2.toFixed(4) +
      (fit.r2 >= 0.99 ? ' ✓' : ' ⚠') +
      '</span>'
    : '<span class="bca-r2-warn">待录入</span>'

  const stdRowsHtml = b.standards
    .map((st, idx) => {
      const rowStat = fit.stdRows[idx] || {}
      const odCells = [0, 1, 2]
        .map((j) => {
          const excl = !!st.excluded?.[j]
          const val = st.ods?.[j] ?? ''
          return (
            '<td class="gf-edit-td"><div class="bca-od-cell' +
            (excl ? ' is-excl' : '') +
            '">' +
            '<input type="text" inputmode="decimal" data-bca-std="' +
            idx +
            '" data-bca-col="' +
            j +
            '" value="' +
            esc(val) +
            '" placeholder="—">' +
            '<button type="button" class="bca-excl-btn" data-act="bcaToggleStdExcl:' +
            idx +
            ':' +
            j +
            '" title="' +
            (excl ? '恢复该复孔' : '剔除离群复孔') +
            '">' +
            (excl ? '↺' : '×') +
            '</button></div></td>'
          )
        })
        .join('')
      const netOd = rowStat.mean !== null && rowStat.mean !== undefined ? rowStat.mean - fit.blankMean : null
      return (
        '<tr>' +
        '<td class="gf-edit-td"><input type="number" step="0.025" min="0" data-bca-std-conc="' +
        idx +
        '" value="' +
        esc(st.conc) +
        '"></td>' +
        odCells +
        '<td class="bca-ro gf-ro">' +
        (rowStat.mean !== null && rowStat.mean !== undefined ? rowStat.mean.toFixed(3) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro">' +
        (netOd !== null ? netOd.toFixed(3) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro">' +
        (rowStat.cv !== null && rowStat.cv !== undefined && rowStat.count >= 2
          ? '<span class="' + (rowStat.cv > 10 ? 'bca-status-warn' : '') + '">' + rowStat.cv.toFixed(1) + '%</span>'
          : '—') +
        '</td>' +
        '<td class="gf-ro"><button type="button" class="ico" data-act="bcaDelStd:' +
        idx +
        '" title="删除该标曲点">×</button></td>' +
        '</tr>'
      )
    })
    .join('')

  const smpRowsHtml = b.samples
    .map((smp, idx) => {
      const r = calc.rows[idx] || {}
      const odCells = [0, 1, 2]
        .map((j) => {
          const excl = !!smp.excluded?.[j]
          const val = smp.ods?.[j] ?? ''
          return (
            '<td class="gf-edit-td"><div class="bca-od-cell' +
            (excl ? ' is-excl' : '') +
            '">' +
            '<input type="text" inputmode="decimal" data-bca-smp="' +
            idx +
            '" data-bca-col="' +
            j +
            '" value="' +
            esc(val) +
            '" placeholder="—">' +
            '<button type="button" class="bca-excl-btn" data-act="bcaToggleSmpExcl:' +
            idx +
            ':' +
            j +
            '" title="' +
            (excl ? '恢复该复孔' : '剔除离群复孔') +
            '">' +
            (excl ? '↺' : '×') +
            '</button></div></td>'
          )
        })
        .join('')

      let statusHtml = '<span class="muted">—</span>'
      if (r.status === 'ok') statusHtml = '<span class="bca-status-ok">✓ 正常</span>'
      else if (r.status === 'low_conc') {
        const maxTip = r.maxRowConc
          ? '该样本最大可配终浓度 ' + r.maxRowConc.toFixed(2) + ' mg/mL — 点击按最低浓度一键拉齐'
          : '点击按最低浓度一键拉齐'
        statusHtml =
          '<button type="button" class="bca-status-btn" data-act="bcaAlignMin" title="' +
          esc(maxTip) +
          '">浓度不足</button>'
      } else if (r.status === 'above_range') statusHtml = '<span class="bca-status-warn">超上限</span>'
      else if (r.status === 'below_blank') statusHtml = '<span class="bca-status-warn">低于空白</span>'

      return (
        '<tr>' +
        '<td class="gf-edit-td"><input type="text" class="bca-name-inp" data-bca-smp-name="' +
        idx +
        '" value="' +
        esc(smp.name) +
        '" placeholder="Sample ' +
        (idx + 1) +
        '"></td>' +
        '<td class="gf-edit-td"><input type="number" step="1" min="0.1" data-bca-smp-dil="' +
        idx +
        '" value="' +
        esc(smp.dilution) +
        '" placeholder="' +
        esc(b.defaultDilution) +
        '×"></td>' +
        odCells +
        '<td class="bca-ro gf-ro">' +
        (r.mean !== null && r.mean !== undefined ? r.mean.toFixed(3) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro bca-num-strong">' +
        (r.stockConc !== null && r.stockConc !== undefined ? r.stockConc.toFixed(2) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro bca-num-strong">' +
        (r.proteinVol !== null && r.proteinVol !== undefined ? r.proteinVol.toFixed(1) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro">' +
        (r.bufferVol !== null && r.bufferVol !== undefined
          ? r.status === 'low_conc'
            ? '<span class="bca-status-err">' + r.bufferVol.toFixed(1) + '</span>'
            : r.bufferVol.toFixed(1)
          : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro">' +
        (r.stockConc !== null && r.stockConc !== undefined ? r.loadingVol.toFixed(1) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro">' +
        (r.stockConc !== null && r.stockConc !== undefined ? r.totalVol.toFixed(1) : '—') +
        '</td>' +
        '<td class="bca-ro gf-ro">' +
        statusHtml +
        '</td>' +
        '<td class="gf-ro"><button type="button" class="ico" data-act="bcaDelSmp:' +
        idx +
        '" title="删除该样本">×</button></td>' +
        '</tr>'
      )
    })
    .join('')

  const volPresets = getBcaVolPresets()
  const curTotal = b.prepMode === 'load' ? Number(b.loadTotalVol) || 50 : Number(b.totalVol) || 50
  const volChipsHtml =
    '<div class="bca-vol-chips">' +
    volPresets
      .map(
        (v) =>
          '<span class="bca-vol-chip-wrap">' +
          '<button type="button" class="bca-vol-chip ' +
          (Math.abs(curTotal - v) < 0.01 ? 'is-on' : '') +
          '" data-act="bcaSetTotalVol:' +
          v +
          '">' +
          v +
          ' μL</button>' +
          (volPresets.length > 1
            ? '<button type="button" class="gf-chip-x" data-act="bcaDelVolPreset:' + v + '" title="删除 ' + v + ' μL 快捷档位">×</button>'
            : '') +
          '</span>',
      )
      .join('') +
    '<button type="button" class="gf-chip-add" data-act="bcaAddVolPreset" title="新增自定义快捷总体系 (μL)">＋</button>' +
    '</div>'
  const prepInputs =
    b.prepMode === 'load'
      ? '<div class="bca-aside-grid2">' +
        '<label class="bca-field">单孔蛋白量 (μg)<input type="number" step="1" min="1" data-bca-cfg="loadUg" value="' + esc(b.loadUg) + '"></label>' +
        '<label class="bca-field">单孔上样 (μL)<input type="number" step="1" min="1" data-bca-cfg="loadVol" value="' + esc(b.loadVol) + '"></label>' +
        '</div>' +
        '<label class="bca-field">最终配制总体系 (μL)<input type="number" step="5" min="5" data-bca-cfg="loadTotalVol" value="' + esc(curTotal) + '"></label>' +
        volChipsHtml
      : '<div class="bca-aside-grid2">' +
        '<label class="bca-field">目标终浓度 (mg/mL)<input type="number" step="0.1" min="0.1" data-bca-cfg="targetConc" value="' + esc(b.targetConc) + '"></label>' +
        '<label class="bca-field">配制总体系 (μL)<input type="number" step="5" min="5" data-bca-cfg="totalVol" value="' + esc(b.totalVol) + '"></label>' +
        '</div>' +
        volChipsHtml

  const loadingOpts = [5, 4, 6, 2]
    .map(
      (x) =>
        '<option value="' + x + '"' + (Number(b.loadingX) === x ? ' selected' : '') + '>' + x + '× Loading</option>',
    )
    .join('')

  const estLanes = Math.floor(calc.totalVol / Math.max(1, Number(b.loadVol) || 10))

  const mainHtml =
    '<main class="bca-main">' +
    '<div class="bca-toolbar">' +
    '<div class="bca-toolbar-left">' +
    '<input type="text" class="bca-title-inp" data-bca-title value="' + esc(b.title || '') + '" placeholder="本次定量名称（如 20261227_293T）" title="为本次 BCA 定量命名，左侧记录库与导出文件自动同步该名称">' +
    '<select data-bca-cfg="preset" title="' + esc(presetInfo.kitNote) + '">' + presetOpts + '</select>' +
    '<span class="bca-kit-pill" title="' + esc(presetInfo.kitNote) + '">25+200 μL (50:1) · 562 nm</span>' +
    '</div>' +
    '<div class="row" style="gap:6px;flex-shrink:0">' +
    btn('bcaLoadDemo', '填入示例', 'outline', '一键填入 Thermo Pierce BCA 实测示例数据') +
    btn('bcaPrint', '打印配液单', 'outline', '生成清爽实验台打印单（无软件水印）') +
    btn('bcaOpenSync', '同步到 Panel', 'primary', '选择目标 Panel，按需同步样本名、实验详情或关联归档') +
    '</div>' +
    '</div>' +
    '<div class="bca-body">' +
    '<div class="gf-sheet-card">' +
    '<div class="gf-sheet-head">' +
    '<h3>① 标曲录入 (BSA, mg/mL)</h3>' +
    '<div class="row" style="gap:6px">' +
    btn('bcaCopyStd', '复制表格', 'outline', '复制制表符分隔文本，直接粘贴进 Excel / Numbers') +
    btn('bcaAddStd', '＋ 浓度点', 'outline') +
    btn('bcaClearStd', '清空 OD', 'link') +
    '</div>' +
    '</div>' +
    '<div class="bca-tbl-wrap">' +
    '<table class="bca-tbl" data-col-tbl="bca-std" data-excel-grid="1">' +
    '<thead><tr>' +
    '<th style="width:12%">浓度 (mg/mL)<span class="col-resizer"></span></th>' +
    '<th style="width:14%">OD1<span class="col-resizer"></span></th>' +
    '<th style="width:14%">OD2<span class="col-resizer"></span></th>' +
    '<th style="width:14%">OD3<span class="col-resizer"></span></th>' +
    '<th style="width:13%">均值<span class="col-resizer"></span></th>' +
    '<th style="width:13%">净 OD<span class="col-resizer"></span></th>' +
    '<th style="width:12%">CV%<span class="col-resizer"></span></th>' +
    '<th style="width:34px"></th>' +
    '</tr></thead>' +
    '<tbody>' + stdRowsHtml + '</tbody></table></div>' +
    '<div class="bca-sheet-sub">纯白格可编辑、浅灰格自动计算；支持拖选 / Shift+点击连选、Delete 一键清空、⌘C 复制选区与 Excel 多列粘贴。</div>' +
    '</div>' +
    '<div class="gf-sheet-card">' +
    '<div class="gf-sheet-head">' +
    '<h3>② 待测样本与 WB 补液配样表</h3>' +
    '<div class="row" style="gap:6px">' +
    btn('bcaCopySmp', '复制表格', 'outline', '复制完整配样表，直接粘贴进 Excel / Numbers') +
    btn('bcaAddSmp', '＋ 样本行', 'outline') +
    btn('bcaClearSmp', '清空样本 OD', 'link', '仅清空 OD 数值，保留样本名称') +
    btn('bcaClearSmpAll', '清空表格', 'link', '清空全部样本名称与 OD 数值（保留行结构，⌘Z 可撤销）') +
    '</div>' +
    '</div>' +
    '<div class="bca-tbl-wrap">' +
    '<table class="bca-tbl" data-col-tbl="bca-smp" data-excel-grid="1">' +
    '<thead><tr>' +
    '<th style="width:12%">样本名称<span class="col-resizer"></span></th>' +
    '<th style="width:6%">稀释×<span class="col-resizer"></span></th>' +
    '<th style="width:8%">OD1<span class="col-resizer"></span></th>' +
    '<th style="width:8%">OD2<span class="col-resizer"></span></th>' +
    '<th style="width:8%">OD3<span class="col-resizer"></span></th>' +
    '<th style="width:7%">OD均值<span class="col-resizer"></span></th>' +
    '<th style="width:9%">原液<br>(mg/mL)<span class="col-resizer"></span></th>' +
    '<th style="width:8%">取蛋白<br>(μL)<span class="col-resizer"></span></th>' +
    '<th style="width:8%">补液<br>(μL)<span class="col-resizer"></span></th>' +
    '<th style="width:10%">' + b.loadingX + '× Loading<br>(μL)<span class="col-resizer"></span></th>' +
    '<th style="width:7%">总体系<br>(μL)<span class="col-resizer"></span></th>' +
    '<th style="width:9%">状态<span class="col-resizer"></span></th>' +
    '<th style="width:30px"></th>' +
    '</tr></thead>' +
    '<tbody>' + smpRowsHtml + '</tbody></table></div>' +
    '<div class="bca-sheet-sub">在「样本名称」列粘贴多列 Excel 数据可自动按「样本名 + OD1~3」填入；点击「浓度不足」可一键拉齐。</div>' +
    '</div>' +
    '</div>' +
    '</main>'

  const asideHtml =
    '<aside class="bca-aside">' +
    '<div class="bca-aside-sec">' +
    '<div class="bca-aside-title">' +
    '<span>标曲拟合与质控</span>' +
    '<span class="row" style="gap:8px">' +
    btn('bcaCopyChart', '复制图片', 'link', '复制高清标曲 PNG 图片到剪贴板，可直接粘贴到 PPT / Word / 笔记') +
    btn('bcaExportSvg', '下载 SVG', 'link', '导出高清矢量标曲图') +
    '</span>' +
    '</div>' +
    '<div class="row" style="justify-content:space-between;gap:6px;flex-wrap:wrap">' +
    '<span class="seg">' +
    btn('bcaFit:linear', '线性回归', b.fitMode === 'linear' ? 'active' : '') +
    btn('bcaFit:quadratic', '二次拟合', b.fitMode === 'quadratic' ? 'active' : '') +
    '</span>' +
    '<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;cursor:pointer">' +
    '<input type="checkbox" data-bca-chk="subtractBlank"' + (b.subtractBlank ? ' checked' : '') + '>扣空白</label>' +
    '</div>' +
    '<div class="bca-eq-box">' +
    '<span class="bca-eq-code">' + esc(fit.equation) + '</span>' +
    r2Badge +
    '</div>' +
    bcaChartSvg(fit, calc.rows) +
    '</div>' +
    '<div class="bca-aside-sec">' +
    '<div class="bca-aside-title"><span>WB 配样参数</span></div>' +
    '<span class="seg" style="width:100%;display:grid;grid-template-columns:1fr 1fr">' +
    btn('bcaPrepMode:load', '按单孔蛋白量', b.prepMode === 'load' ? 'active' : '') +
    btn('bcaPrepMode:conc', '固定终浓度', b.prepMode === 'conc' ? 'active' : '') +
    '</span>' +
    prepInputs +
    '<div class="bca-aside-grid2">' +
    '<label class="bca-field">Loading Buffer<select data-bca-cfg="loadingX">' + loadingOpts + '</select></label>' +
    '<label class="bca-field" title="上 96 孔板测 OD 前的样本稀释倍数（原液未稀释填 1）">测 BCA 预稀释倍数<input type="number" step="1" min="0.1" data-bca-cfg="defaultDilution" value="' + esc(b.defaultDilution) + '"></label>' +
    '</div>' +
    '<div class="bca-summary-line">' +
    '终浓度 <b>' + calc.targetConc.toFixed(2) + ' mg/mL</b> · 总体系 <b>' + calc.totalVol.toFixed(1) + ' μL</b>' +
    (b.prepMode === 'load' ? '（约 <b>' + estLanes + '</b> 孔）' : '') +
    '<br>含 ' + b.loadingX + '× Loading <b>' + calc.loadingVol.toFixed(1) + ' μL</b>' +
    '</div>' +
    btn(
      'bcaAlignMin',
      '按最低浓度一键拉齐' + (calc.maxFeasibleConc ? ' (' + calc.maxFeasibleConc.toFixed(2) + ' mg/mL)' : ''),
      'outline widebtn',
      '自动将目标终浓度设为当前最低浓度样本可配制的最大浓度',
      !calc.maxFeasibleConc,
    ) +
    '</div>' +
    '<div class="bca-aside-sec">' +
    '<button type="button" class="bca-wr-toggle" data-act="bcaToggleWr" title="工作液 (50:1)：Reagent A ' + wr.reagentAMl.toFixed(2) + ' mL + Reagent B ' + Math.round(wr.reagentBUl) + ' μL（约 ' + wr.wells + ' 孔）">' +
    '<span>工作液 (50:1)</span>' +
    '<span class="bca-wr-sum">A ' + wr.reagentAMl.toFixed(2) + 'mL · B ' + Math.round(wr.reagentBUl) + 'μL ' + (_bcaWrOpen ? '▾' : '▸') + '</span>' +
    '</button>' +
    (_bcaWrOpen
      ? '<div class="bca-aside-grid2">' +
        '<label class="bca-field">每孔工作液 (μL)<input type="number" step="10" min="50" data-bca-cfg="wrPerWell" value="' + esc(b.wrPerWell) + '"></label>' +
        '<label class="bca-field">富余系数<input type="number" step="0.05" min="1" data-bca-cfg="wrExtra" value="' + esc(b.wrExtra) + '"></label>' +
        '</div>' +
        '<div class="bca-wr-list">' +
        '<div class="bca-wr-item"><span>总工作液</span><b>' + wr.totalMl.toFixed(2) + ' mL</b></div>' +
        '<div class="bca-wr-item"><span>Reagent A</span><b>' + wr.reagentAMl.toFixed(2) + ' mL</b></div>' +
        '<div class="bca-wr-item"><span>Reagent B</span><b>' + Math.round(wr.reagentBUl) + ' μL</b></div>' +
        '</div>'
      : '') +
    '</div>' +
    '</aside>'

  return mainHtml + asideHtml
}

function bindBcaEvents() {
  const root = $('#shell')
  if (!root || mode !== 5) return
  const b = getBca()

  const applyAndRender = (recordUndo = true) => {
    saveBca(b, recordUndo)
    const bodyEl = root.querySelector('.bca-body')
    const asideEl = root.querySelector('.bca-aside')
    const st1 = bodyEl ? bodyEl.scrollTop : 0
    const st2 = asideEl ? asideEl.scrollTop : 0
    render()
    const bodyAfter = $('#shell')?.querySelector('.bca-body')
    const asideAfter = $('#shell')?.querySelector('.bca-aside')
    if (bodyAfter) bodyAfter.scrollTop = st1
    if (asideAfter) asideAfter.scrollTop = st2
  }

  const sideSearch = $('#bca-side-search')
  if (sideSearch) {
    sideSearch.oninput = () => {
      _bcaSearch = sideSearch.value
      const pos = sideSearch.selectionStart
      render()
      const nextInp = $('#bca-side-search')
      if (nextInp) {
        nextInp.focus()
        if (pos != null) nextInp.setSelectionRange(pos, pos)
      }
    }
  }

  const jsonInp = $('#bca-json-inp')
  if (jsonInp) {
    jsonInp.onchange = async () => {
      const f = jsonInp.files?.[0]
      if (!f) return
      try {
        const text = await f.text()
        const data = JSON.parse(text)
        const rec = data?.record || data
        if (!rec || !Array.isArray(rec.standards) || !Array.isArray(rec.samples)) {
          throw new Error('不是有效的 .bca.json 文件')
        }
        const norm = normalizeBcaRecord({ ...rec, id: 'bca-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) })
        saveBca(norm, false)
        render()
        toast('已导入 BCA 记录：' + (norm.title || '未命名 BCA'))
      } catch (err) {
        toast('导入失败：' + (err?.message || '文件格式有误'))
      }
    }
  }

  root.querySelectorAll('[data-bca-cfg]').forEach((el) => {
    el.onchange = () => {
      const k = el.dataset.bcaCfg
      pushBcaUndo()
      if (k === 'preset') {
        const nextPreset = BCA_PRESETS[el.value]
        if (nextPreset) {
          b.preset = el.value
          b.wrPerWell = nextPreset.wrPerWell
          b.standards = nextPreset.concs.map((c, idx) => ({
            id: 'std-' + idx,
            conc: c,
            ods: ['', '', ''],
            excluded: [false, false, false],
          }))
          toast('已切换预设：' + nextPreset.name)
        }
      } else {
        const num = Number(el.value)
        if (Number.isFinite(num)) b[k] = num
      }
      applyAndRender(false)
    }
  })

  root.querySelectorAll('[data-bca-title]').forEach((el) => {
    el.oninput = () => {
      b.title = el.value
      saveBca(b, false)
      const activeName = root.querySelector('.bca-rec-card.is-active .bca-rec-name')
      if (activeName) activeName.textContent = String(b.title || '').trim() || '未命名 BCA'
    }
    el.onchange = () => {
      b.title = el.value
      saveBca(b, false)
    }
  })

  root.querySelectorAll('[data-bca-chk]').forEach((el) => {
    el.onchange = () => {
      pushBcaUndo()
      b[el.dataset.bcaChk] = !!el.checked
      applyAndRender(false)
    }
  })

  root.querySelectorAll('[data-bca-std-conc]').forEach((el) => {
    el.onchange = () => {
      const idx = Number(el.dataset.bcaStdConc)
      const val = Number(el.value)
      if (b.standards[idx] && Number.isFinite(val) && val >= 0) {
        pushBcaUndo()
        b.standards[idx].conc = val
        applyAndRender(false)
      }
    }
  })

  root.querySelectorAll('[data-bca-std]').forEach((el) => {
    el.onchange = () => {
      const idx = Number(el.dataset.bcaStd)
      const col = Number(el.dataset.bcaCol)
      if (b.standards[idx]) {
        pushBcaUndo()
        b.standards[idx].ods[col] = el.value.trim()
        applyAndRender(false)
      }
    }
    el.onpaste = (e) => {
      const text = e.clipboardData?.getData('text') || ''
      if (!text.includes('\t') && !text.includes('\n')) return
      e.preventDefault()
      pushBcaUndo()
      const startRow = Number(el.dataset.bcaStd)
      const startCol = Number(el.dataset.bcaCol)
      const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '')
      lines.forEach((line, rOff) => {
        const cols = line.split('\t')
        const rIdx = startRow + rOff
        while (b.standards.length <= rIdx) {
          b.standards.push({ id: 'std-' + b.standards.length, conc: 0, ods: ['', '', ''], excluded: [false, false, false] })
        }
        cols.forEach((cell, cOff) => {
          const cIdx = startCol + cOff
          if (cIdx < 3) b.standards[rIdx].ods[cIdx] = cell.trim()
        })
      })
      toast('已从剪贴板粘贴 ' + lines.length + ' 行标曲 OD')
      applyAndRender(false)
    }
  })

  root.querySelectorAll('[data-bca-smp-name]').forEach((el) => {
    el.onchange = () => {
      const idx = Number(el.dataset.bcaSmpName)
      if (b.samples[idx]) {
        pushBcaUndo()
        b.samples[idx].name = el.value
        saveBca(b, false)
      }
    }
    el.onpaste = (e) => {
      const text = e.clipboardData?.getData('text') || ''
      if (!text.includes('\t') && !text.includes('\n')) return
      e.preventDefault()
      pushBcaUndo()
      const startRow = Number(el.dataset.bcaSmpName)
      const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '')
      lines.forEach((line, rOff) => {
        const cols = line.split('\t')
        const rIdx = startRow + rOff
        while (b.samples.length <= rIdx) {
          b.samples.push({
            id: 'smp-' + b.samples.length + '-' + Date.now(),
            name: '',
            dilution: '',
            ods: ['', '', ''],
            excluded: [false, false, false],
          })
        }
        if (cols[0] !== undefined) b.samples[rIdx].name = cols[0].trim()
        for (let j = 1; j < cols.length && j <= 3; j++) {
          b.samples[rIdx].ods[j - 1] = cols[j].trim()
        }
      })
      toast('已智能粘贴 ' + lines.length + ' 行样本数据')
      applyAndRender(false)
    }
  })

  root.querySelectorAll('[data-bca-smp-dil]').forEach((el) => {
    el.onchange = () => {
      const idx = Number(el.dataset.bcaSmpDil)
      if (b.samples[idx]) {
        pushBcaUndo()
        b.samples[idx].dilution = el.value.trim()
        applyAndRender(false)
      }
    }
  })

  root.querySelectorAll('[data-bca-smp]').forEach((el) => {
    el.onchange = () => {
      const idx = Number(el.dataset.bcaSmp)
      const col = Number(el.dataset.bcaCol)
      if (b.samples[idx]) {
        pushBcaUndo()
        b.samples[idx].ods[col] = el.value.trim()
        applyAndRender(false)
      }
    }
    el.onpaste = (e) => {
      const text = e.clipboardData?.getData('text') || ''
      if (!text.includes('\t') && !text.includes('\n')) return
      e.preventDefault()
      pushBcaUndo()
      const startRow = Number(el.dataset.bcaSmp)
      const startCol = Number(el.dataset.bcaCol)
      const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '')
      lines.forEach((line, rOff) => {
        const cols = line.split('\t')
        const rIdx = startRow + rOff
        while (b.samples.length <= rIdx) {
          b.samples.push({
            id: 'smp-' + b.samples.length,
            name: '',
            dilution: '',
            ods: ['', '', ''],
            excluded: [false, false, false],
          })
        }
        cols.forEach((cell, cOff) => {
          const cIdx = startCol + cOff
          if (cIdx < 3) b.samples[rIdx].ods[cIdx] = cell.trim()
        })
      })
      toast('已从剪贴板粘贴 ' + lines.length + ' 行样本 OD')
      applyAndRender(false)
    }
  })
}

function openBcaSyncDialog() {
  const b = getBca()
  const panelOpts =
    panels
      .map(
        (p) =>
          '<option value="' +
          esc(p.id) +
          '"' +
          ((b.linkedPanelId || s?.id) === p.id ? ' selected' : '') +
          '>' +
          esc(p.name) +
          '（' +
          p.count +
          ' 泳道 · ' +
          p.rows.length +
          ' 行）</option>',
      )
      .join('') + '<option value="__new__">＋ 新建空白 Panel 并同步</option>'

  dialog(
    '同步 BCA 到 WB Panel',
    '<p class="muted" style="margin:0 0 12px;font-size:12.5px">BCA 定量可独立保存，也可按需同步并关联到指定 Panel。仅勾选「关联绑定」后，该 BCA 快照才会随 .gel.json 工程与 WB 归档一并保存。</p>' +
      field('目标 Panel', '<select id="bca-sync-panel" class="txt" style="flex:1">' + panelOpts + '</select>') +
      '<div style="display:flex;flex-direction:column;gap:8px;margin:12px 0 16px;font-size:12.5px">' +
      '<label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="bca-sync-names" checked>同步样本名与泳道数到目标 Panel 泳道表头</label>' +
      '<label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="bca-sync-notes" checked>写入上样量与终浓度到目标 Panel「实验详情」</label>' +
      '<label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="bca-sync-bind" checked>关联绑定此 BCA 到该 Panel（随工程与归档保存）</label>' +
      '</div>' +
      '<div class="row" style="justify-content:flex-end;gap:8px">' +
      btn('close', '取消', 'outline') +
      btn('bcaConfirmSync', '确认同步', 'primary') +
      '</div>',
    true,
  )
}

function openBcaExportDialog() {
  const b = getBca()
  const title = String(b.title || '').trim() || '未命名 BCA'
  dialog(
    '导出 BCA 定量（' + esc(title) + '）',
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">' +
      btn('bcaExportSvg', '下载标曲矢量图 (.svg)', 'outline widebtn', '高清矢量 SVG，内嵌拟合方程与 R²') +
      btn('bcaCopyChart', '复制高清标曲图 (PNG)', 'outline widebtn', '3× 高清 PNG 直接粘贴进 PPT / Word / 笔记') +
      btn('bcaExportCsv', '导出配样表 (.csv)', 'outline widebtn', '含标曲方程、R² 与各样本补液量') +
      btn('bcaPrint', '打印实验台配液单', 'outline widebtn', '清爽无水印打印单，可直接贴实验台') +
      btn('bcaExportJson', '导出记录文件 (.bca.json)', 'outline widebtn', '保存完整标曲与样本记录，便于跨设备分享') +
      btn('bcaOpenSync', '同步 / 关联到 Panel', 'primary widebtn', '将本次定量关联到指定 WB Panel') +
      '</div>' +
      '<div class="row" style="justify-content:flex-end">' +
      btn('close', '关闭', 'outline') +
      '</div>',
    true,
  )
}

function handleBcaAction(act, val) {
  const b = getBca()
  const st = ensureBcaStore()
  if (act === 'bcaSelectRec') {
    if (st.records.some((r) => r.id === val)) {
      st.activeId = val
      _bcaUndo = []
      _bcaRedo = []
      persistBcaStore()
      render()
    }
    return
  }
  if (act === 'bcaNewRec') {
    const fresh = normalizeBcaRecord(defaultBcaState(b.preset || 'pierce_9'))
    st.records.unshift(fresh)
    st.activeId = fresh.id
    _bcaUndo = []
    _bcaRedo = []
    persistBcaStore()
    render()
    return '已新建空白 BCA 记录'
  }
  if (act === 'bcaDupRec') {
    const src = st.records.find((r) => r.id === val) || b
    const copy = normalizeBcaRecord({
      ...JSON.parse(JSON.stringify(src)),
      id: 'bca-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title: (String(src.title || '').trim() || '未命名 BCA') + ' (副本)',
      linkedPanelId: '',
      updatedAt: Date.now(),
    })
    st.records.unshift(copy)
    st.activeId = copy.id
    _bcaUndo = []
    _bcaRedo = []
    persistBcaStore()
    render()
    return '已复制 BCA 记录'
  }
  if (act === 'bcaDelRec') {
    if (st.records.length <= 1) return '至少保留一条 BCA 记录'
    const idx = st.records.findIndex((r) => r.id === val)
    if (idx >= 0) {
      st.records.splice(idx, 1)
      if (st.activeId === val) st.activeId = st.records[0].id
      _bcaUndo = []
      _bcaRedo = []
      persistBcaStore()
      render()
      return '已删除 BCA 记录'
    }
    return
  }
  if (act === 'bcaToggleWr') {
    _bcaWrOpen = !_bcaWrOpen
    render()
    return
  }
  if (act === 'bcaSetTotalVol') {
    const num = Number(val)
    if (Number.isFinite(num) && num > 0) {
      pushBcaUndo()
      if (b.prepMode === 'load') b.loadTotalVol = num
      else b.totalVol = num
      saveBca(b, false)
      render()
    }
    return
  }
  if (act === 'bcaAddVolPreset') {
    const raw = window.prompt('输入要添加的快捷总体系体积 (μL)，例如 40 或 120：', '')
    if (raw === null) return
    const num = Math.round(Number(raw) * 10) / 10
    if (!Number.isFinite(num) || num <= 0 || num > 5000) return '请输入有效的正数体积 (μL)'
    const cur = getBcaVolPresets()
    if (!cur.includes(num)) {
      cur.push(num)
      cur.sort((x, y) => x - y)
      saveBcaVolPresets(cur)
    }
    pushBcaUndo()
    if (b.prepMode === 'load') b.loadTotalVol = num
    else b.totalVol = num
    saveBca(b, false)
    render()
    return '已添加快捷档位 ' + num + ' μL'
  }
  if (act === 'bcaDelVolPreset') {
    const num = Number(val)
    const cur = getBcaVolPresets().filter((x) => Math.abs(x - num) > 0.001)
    if (cur.length) {
      saveBcaVolPresets(cur)
      render()
      return '已删除快捷档位 ' + num + ' μL'
    }
    return
  }
  if (act === 'bcaZoomChart') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    document.querySelector('.bca-chart-lightbox')?.remove()
    const overlay = document.createElement('div')
    overlay.className = 'bca-chart-lightbox'
    const svgStr = bcaChartSvg(fit, calc.rows).replace('data-act="bcaZoomChart" title="点击放大查看标曲图"', '')
    overlay.innerHTML =
      '<div class="bca-chart-lightbox-card">' +
      svgStr +
      '<div class="bca-chart-lightbox-foot">' +
      '<span>' + esc(b.title || 'BCA 标准曲线') + (fit.ok && fit.r2 != null ? ' · R² = ' + fit.r2.toFixed(4) : '') + '</span>' +
      '<span>点击外部空白处或按 Esc 键缩小返回</span>' +
      '</div></div>'
    const close = () => {
      overlay.remove()
      document.removeEventListener('keydown', onKey)
    }
    const onKey = (ev) => {
      if (ev.key === 'Escape') close()
    }
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) close()
    })
    document.addEventListener('keydown', onKey)
    document.body.appendChild(overlay)
    return
  }
  if (act === 'bcaOpenSync') {
    $('dialog')?.close()
    openBcaSyncDialog()
    return
  }
  if (act === 'bcaConfirmSync') {
    const targetId = $('#bca-sync-panel')?.value || s?.id
    const doNames = !!$('#bca-sync-names')?.checked
    const doNotes = !!$('#bca-sync-notes')?.checked
    const doBind = !!$('#bca-sync-bind')?.checked
    let target = panels.find((p) => p.id === targetId)
    if (targetId === '__new__' || !target) {
      const nextLetter = String.fromCharCode(65 + panels.length)
      target = createPanel({ name: String(b.title || '').trim() || 'Panel ' + nextLetter, letter: nextLetter })
      panels.push(target)
      activePanelId = target.id
      syncActivePanel()
    }
    const names = b.samples.map((x, idx) => String(x.name || '').trim() || 'Sample ' + (idx + 1))
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    saveState()
    if (doNames && names.length) {
      const prevId = activePanelId
      activePanelId = target.id
      syncActivePanel()
      setPanelLaneCount(names.length, true)
      if (!Array.isArray(target.conditions) || !target.conditions.length) {
        target.conditions = [makeCondRow({ title: 'Sample', merge: false, line: 'rule' })]
      }
      target.conditions[0].cells = Array.from({ length: target.count }, (_, i) => names[i] || '')
      activePanelId = prevId
      syncActivePanel()
    }
    if (doNotes) {
      const loadDesc =
        b.prepMode === 'load'
          ? b.loadVol + ' μL (' + b.loadUg + ' μg, ' + calc.targetConc.toFixed(2) + ' mg/mL)'
          : calc.targetConc.toFixed(2) + ' mg/mL (总体系 ' + calc.totalVol.toFixed(1) + ' μL)'
      target.labNotes = { ...defaultLabNotes(), ...(target.labNotes || {}), loadVol: loadDesc }
    }
    if (doBind) {
      target.linkedBca = { ...JSON.parse(JSON.stringify(b)), r2: fit.r2 }
      b.linkedPanelId = target.id
      saveBca(b, false)
    }
    saveAutosave()
    $('dialog')?.close()
    render()
    return '已同步到「' + target.name + '」' + (doBind ? '并建立关联' : '')
  }
  if (act === 'bcaImportJson') {
    $('#bca-json-inp')?.click()
    return
  }
  if (act === 'bcaFit') {
    pushBcaUndo()
    b.fitMode = val === 'quadratic' ? 'quadratic' : 'linear'
    saveBca(b, false)
    render()
    return
  }
  if (act === 'bcaPrepMode') {
    pushBcaUndo()
    b.prepMode = val === 'load' ? 'load' : 'conc'
    saveBca(b, false)
    render()
    return
  }
  if (act === 'bcaAddStd') {
    pushBcaUndo()
    const last = b.standards[b.standards.length - 1]?.conc ?? 0
    b.standards.push({
      id: 'std-' + Date.now(),
      conc: Number((Number(last) + 0.5).toFixed(3)),
      ods: ['', '', ''],
      excluded: [false, false, false],
    })
    saveBca(b, false)
    render()
    return
  }
  if (act === 'bcaDelStd') {
    const idx = Number(val)
    if (b.standards.length > 2 && b.standards[idx]) {
      pushBcaUndo()
      b.standards.splice(idx, 1)
      saveBca(b, false)
      render()
    } else {
      toast('标曲至少保留 2 个浓度点')
    }
    return
  }
  if (act === 'bcaToggleStdExcl') {
    const [rIdx, cIdx] = String(val).split(':').map(Number)
    if (b.standards[rIdx]) {
      pushBcaUndo()
      b.standards[rIdx].excluded[cIdx] = !b.standards[rIdx].excluded[cIdx]
      saveBca(b, false)
      render()
    }
    return
  }
  if (act === 'bcaClearStd') {
    pushBcaUndo()
    b.standards.forEach((stRow) => {
      stRow.ods = ['', '', '']
      stRow.excluded = [false, false, false]
    })
    saveBca(b, false)
    render()
    return '已清空标曲 OD'
  }
  if (act === 'bcaAddSmp') {
    pushBcaUndo()
    b.samples.push({
      id: 'smp-' + Date.now(),
      name: '',
      dilution: '',
      ods: ['', '', ''],
      excluded: [false, false, false],
    })
    saveBca(b, false)
    render()
    return
  }
  if (act === 'bcaDelSmp') {
    const idx = Number(val)
    if (b.samples.length > 1 && b.samples[idx]) {
      pushBcaUndo()
      b.samples.splice(idx, 1)
      saveBca(b, false)
      render()
    }
    return
  }
  if (act === 'bcaToggleSmpExcl') {
    const [rIdx, cIdx] = String(val).split(':').map(Number)
    if (b.samples[rIdx]) {
      pushBcaUndo()
      b.samples[rIdx].excluded[cIdx] = !b.samples[rIdx].excluded[cIdx]
      saveBca(b, false)
      render()
    }
    return
  }
  if (act === 'bcaClearSmp') {
    pushBcaUndo()
    b.samples.forEach((smp) => {
      smp.ods = ['', '', '']
      smp.excluded = [false, false, false]
    })
    saveBca(b, false)
    render()
    return '已清空样本 OD'
  }
  if (act === 'bcaClearSmpAll') {
    pushBcaUndo()
    b.samples.forEach((smp) => {
      smp.name = ''
      smp.ods = ['', '', '']
      smp.excluded = [false, false, false]
    })
    saveBca(b, false)
    render()
    return '已清空样本表格（⌘Z 可撤销）'
  }
  if (act === 'bcaCopyStd') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const rows = [
      ['浓度(mg/mL)', 'OD1', 'OD2', 'OD3', '均值', '净OD', 'CV%'],
      ...b.standards.map((stRow, idx) => {
        const stStat = fit.stdRows[idx] || {}
        const net = stStat.mean !== null && stStat.mean !== undefined ? (stStat.mean - fit.blankMean).toFixed(3) : ''
        return [
          stRow.conc,
          stRow.excluded?.[0] ? '' : stRow.ods?.[0] || '',
          stRow.excluded?.[1] ? '' : stRow.ods?.[1] || '',
          stRow.excluded?.[2] ? '' : stRow.ods?.[2] || '',
          stStat.mean !== null && stStat.mean !== undefined ? stStat.mean.toFixed(3) : '',
          net,
          stStat.cv !== null && stStat.cv !== undefined && stStat.count >= 2 ? stStat.cv.toFixed(1) + '%' : '',
        ]
      }),
    ]
    copyTableMatrix(rows, '已复制标曲表格（支持 Excel / Numbers 与 Word / PPT 表格粘贴）')
    return
  }
  if (act === 'bcaCopySmp') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    const rows = [
      ['样本名称', '稀释倍数', 'OD1', 'OD2', 'OD3', 'OD均值', '原液浓度(mg/mL)', '取蛋白(uL)', '补液(uL)', b.loadingX + 'x Loading(uL)', '总体系(uL)', '状态'],
      ...calc.rows.map((r, idx) => {
        const smp = b.samples[idx] || {}
        return [
          r.name,
          r.dilution,
          smp.excluded?.[0] ? '' : smp.ods?.[0] || '',
          smp.excluded?.[1] ? '' : smp.ods?.[1] || '',
          smp.excluded?.[2] ? '' : smp.ods?.[2] || '',
          r.mean !== null ? r.mean.toFixed(3) : '',
          r.stockConc !== null ? r.stockConc.toFixed(2) : '',
          r.proteinVol !== null ? r.proteinVol.toFixed(1) : '',
          r.bufferVol !== null ? r.bufferVol.toFixed(1) : '',
          r.stockConc !== null ? r.loadingVol.toFixed(1) : '',
          r.stockConc !== null ? r.totalVol.toFixed(1) : '',
          r.status === 'ok' ? '正常' : r.status === 'low_conc' ? '浓度不足' : r.status === 'above_range' ? '超上限' : r.status === 'below_blank' ? '低于空白' : '',
        ]
      }),
    ]
    copyTableMatrix(rows, '已复制配样表格（支持 Excel / Numbers 与 Word / PPT 表格粘贴）')
    return
  }
  if (act === 'bcaLoadDemo') {
    pushBcaUndo()
    const demo = normalizeBcaRecord({
      ...defaultBcaState('pierce_9'),
      id: b.id,
      title: String(b.title || '').trim() || 'Pierce_BCA_示例',
      linkedPanelId: b.linkedPanelId || '',
    })
    const stdOds = [
      ['0.108', '0.112', ''],
      ['0.136', '0.141', ''],
      ['0.242', '0.248', ''],
      ['0.371', '0.378', ''],
      ['0.628', '0.635', ''],
      ['0.875', '0.884', ''],
      ['1.122', '1.135', ''],
      ['1.592', '1.608', ''],
      ['2.045', '2.062', ''],
    ]
    demo.standards.forEach((stRow, i) => {
      if (stdOds[i]) stRow.ods = [...stdOds[i]]
    })
    demo.defaultDilution = 5
    demo.samples = [
      { id: 'smp-0', name: 'Ctrl 0h', dilution: '', ods: ['0.712', '0.725', ''], excluded: [false, false, false] },
      { id: 'smp-1', name: 'Treat 1h', dilution: '', ods: ['0.845', '0.858', ''], excluded: [false, false, false] },
      { id: 'smp-2', name: 'Treat 3h', dilution: '', ods: ['0.632', '0.640', ''], excluded: [false, false, false] },
      { id: 'smp-3', name: 'Treat 6h', dilution: '', ods: ['0.918', '0.931', ''], excluded: [false, false, false] },
      { id: 'smp-4', name: 'KO Ctrl', dilution: '', ods: ['0.774', '0.782', ''], excluded: [false, false, false] },
      { id: 'smp-5', name: 'KO Treat', dilution: '', ods: ['0.548', '0.556', ''], excluded: [false, false, false] },
    ]
    saveBca(demo, false)
    render()
    return '已填入 Thermo Pierce BCA 示例数据（默认 5× 稀释）'
  }
  if (act === 'bcaAlignMin') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    if (!calc.maxFeasibleConc) return '尚无有效样本浓度可拉齐'
    pushBcaUndo()
    if (b.prepMode === 'load') {
      b.loadUg = Math.max(1, Math.floor(calc.maxFeasibleConc * (Number(b.loadVol) || 10) * 10) / 10)
    } else {
      b.targetConc = calc.maxFeasibleConc
    }
    saveBca(b, false)
    render()
    return '已按最低浓度样本一键拉齐至 ' + calc.maxFeasibleConc.toFixed(2) + ' mg/mL'
  }
  if (act === 'bcaCopyChart') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    const svgText = bcaChartSvg(fit, calc.rows)
    const scale = 3
    const W = 320 * scale
    const H = 200 * scale
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(svgBlob)
    const img = new Image()
    img.onload = () => {
      try {
        const cvs = document.createElement('canvas')
        cvs.width = W
        cvs.height = H
        const ctx = cvs.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, W, H)
        ctx.drawImage(img, 0, 0, W, H)
        URL.revokeObjectURL(url)
        cvs.toBlob(async (pngBlob) => {
          try {
            if (pngBlob && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
              toast('已复制高清标曲图片，可直接粘贴到 PPT / Word / 笔记')
              return
            }
            throw new Error('no-clipboard-item')
          } catch {
            try {
              await navigator.clipboard.writeText(svgText)
              toast('当前环境限制直接复制图片，已复制标曲 SVG 代码')
            } catch {
              toast('复制失败，请点击「下载 SVG」保存标曲图')
            }
          }
        }, 'image/png')
      } catch {
        URL.revokeObjectURL(url)
        toast('复制失败，请点击「下载 SVG」保存标曲图')
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      toast('标曲渲染失败，请点击「下载 SVG」保存')
    }
    img.src = url
    return
  }
  const bcaCleanBase = (t) =>
    String(t || '')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
  if (act === 'bcaExportJson') {
    const payload = { format: 'GelFig-BCA/1', version: APP_VERSION, exportedAt: new Date().toISOString(), record: b }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    const base = bcaCleanBase(b.title)
    a.href = URL.createObjectURL(blob)
    a.download = (base || 'BCA_' + todayISO()) + '.bca.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
    return '已导出 BCA 记录文件：' + a.download
  }
  if (act === 'bcaExportSvg') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    const svgText = bcaChartSvg(fit, calc.rows)
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' })
    const a = document.createElement('a')
    const base = bcaCleanBase(b.title)
    a.href = URL.createObjectURL(blob)
    a.download = base ? base + '_BCA标曲.svg' : 'BCA_Standard_Curve_' + todayISO() + '.svg'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
    return '已下载标曲矢量图：' + a.download
  }
  if (act === 'bcaExportCsv') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    const rawTitle = String(b.title || '').trim()
    const csvLines = [
      ...(rawTitle ? [['# Work Name', rawTitle]] : []),
      ['# BCA Kit', (BCA_PRESETS[b.preset] || BCA_PRESETS.pierce_9).name],
      ['# Fit Mode', b.fitMode === 'quadratic' ? 'Quadratic' : 'Linear', fit.equation, 'R2=' + (fit.r2 !== null ? fit.r2.toFixed(4) : '')],
      ['# Target Conc (mg/mL)', calc.targetConc.toFixed(2), 'Total Vol (uL)', calc.totalVol.toFixed(1), b.loadingX + 'x Loading (uL)', calc.loadingVol.toFixed(1)],
      [],
      ['样本名称', '稀释倍数', 'OD均值', '原液浓度(mg/mL)', '取蛋白(uL)', '补液(uL)', b.loadingX + 'x Loading(uL)', '总体系(uL)', '状态'],
      ...calc.rows.map((r) => [
        r.name,
        r.dilution,
        r.mean !== null ? r.mean.toFixed(3) : '',
        r.stockConc !== null ? r.stockConc.toFixed(2) : '',
        r.proteinVol !== null ? r.proteinVol.toFixed(1) : '',
        r.bufferVol !== null ? r.bufferVol.toFixed(1) : '',
        r.stockConc !== null ? r.loadingVol.toFixed(1) : '',
        r.stockConc !== null ? r.totalVol.toFixed(1) : '',
        r.status,
      ]),
    ]
    const csv = '\uFEFF' + csvLines.map((row) => row.map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    const base = bcaCleanBase(b.title)
    a.href = URL.createObjectURL(blob)
    a.download = base ? base + '_BCA配样表.csv' : 'BCA_WB_Prep_' + todayISO() + '.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
    return '已导出配样表：' + a.download
  }
  if (act === 'bcaPrint') {
    const fit = fitBcaCurve(b.standards, { fitMode: b.fitMode, subtractBlank: b.subtractBlank })
    const calc = computeBcaSamples(b.samples, fit, b)
    const w = window.open('', '_blank', 'width=900,height=720')
    if (!w) return '浏览器拦截了弹窗，请允许弹出窗口后重试'
    const rawTitle = String(b.title || '').trim()
    const docTitle = rawTitle ? rawTitle + ' · BCA 配样单' : 'BCA WB 配样单 ' + todayISO()
    const h2Title = rawTitle ? esc(rawTitle) + ' — BCA 蛋白定量与 WB 配样单（' + todayISO() + '）' : 'BCA 蛋白定量与 WB 配样单（' + todayISO() + '）'
    const rowsHtml = calc.rows
      .map(
        (r, i) =>
          '<tr><td>' + (i + 1) + '</td><td>' + esc(r.name) + '</td><td>' + r.dilution + '×</td>' +
          '<td>' + (r.stockConc !== null ? r.stockConc.toFixed(2) : '—') + '</td>' +
          '<td><b>' + (r.proteinVol !== null ? r.proteinVol.toFixed(1) : '—') + '</b></td>' +
          '<td>' + (r.bufferVol !== null ? r.bufferVol.toFixed(1) : '—') + '</td>' +
          '<td>' + (r.stockConc !== null ? r.loadingVol.toFixed(1) : '—') + '</td>' +
          '<td>' + (r.stockConc !== null ? r.totalVol.toFixed(1) : '—') + '</td></tr>',
      )
      .join('')
    w.document.write(
      '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(docTitle) + '</title>' +
      '<style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:24px;color:#111827}h2{margin:0 0 6px}p{margin:0 0 14px;font-size:13px;color:#4b5563}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #d1d5db;padding:6px 8px;text-align:center}th{background:#f3f4f6}</style>' +
      '</head><body><h2>' + h2Title + '</h2>' +
      '<p>拟合方程：' + esc(fit.equation) + (fit.r2 !== null ? ' · R² = ' + fit.r2.toFixed(4) : '') +
      ' ｜ 目标终浓度：' + calc.targetConc.toFixed(2) + ' mg/mL ｜ 总体系：' + calc.totalVol.toFixed(1) + ' μL（' + b.loadingX + '× Loading ' + calc.loadingVol.toFixed(1) + ' μL）</p>' +
      '<table><thead><tr><th>#</th><th>样本名称</th><th>稀释</th><th>原液(mg/mL)</th><th>取蛋白(μL)</th><th>补液(μL)</th><th>' + b.loadingX + '× Loading(μL)</th><th>总体系(μL)</th></tr></thead><tbody>' +
      rowsHtml +
      '</tbody></table>' + ['<', '/body><', '/html>'].join(''),
    )
    w.document.close()
    setTimeout(() => { try { w.print() } catch {} }, 120)
    return
  }
}

/* ============================================================================
 * Universal True-Excel Grid Interaction Engine (All [data-excel-grid="1"])
 * ========================================================================== */
const _xlState = { table: null, anchor: null, end: null, dragging: false }

function clearXlSelection() {
  document.querySelectorAll('table[data-excel-grid="1"] td.xl-sel, table[data-excel-grid="1"] td.xl-anchor').forEach((td) => {
    td.classList.remove('xl-sel', 'xl-anchor')
  })
  _xlState.table = null
  _xlState.anchor = null
  _xlState.end = null
  _xlState.dragging = false
}

function getTdCoords(td) {
  const tr = td?.closest('tr')
  const tbody = tr?.closest('tbody')
  if (!tr || !tbody) return null
  const r = Array.prototype.indexOf.call(tbody.rows, tr)
  const c = td.cellIndex
  return { r, c }
}

function paintXlSelection(table, a, b) {
  document.querySelectorAll('table[data-excel-grid="1"] td.xl-sel, table[data-excel-grid="1"] td.xl-anchor').forEach((td) => {
    td.classList.remove('xl-sel', 'xl-anchor')
  })
  if (!table || !a || !b) return
  const tbody = table.tBodies?.[0]
  if (!tbody) return
  const r1 = Math.min(a.r, b.r)
  const r2 = Math.max(a.r, b.r)
  const c1 = Math.min(a.c, b.c)
  const c2 = Math.max(a.c, b.c)
  for (let r = r1; r <= r2; r++) {
    const rowEl = tbody.rows[r]
    if (!rowEl) continue
    for (let c = c1; c <= c2; c++) {
      const td = rowEl.cells[c]
      if (!td) continue
      td.classList.add('xl-sel')
      if (r === a.r && c === a.c) td.classList.add('xl-anchor')
    }
  }
  _xlState.table = table
  _xlState.anchor = a
  _xlState.end = b
}

function getXlSelectedCells() {
  if (!_xlState.table || !_xlState.anchor || !_xlState.end) return []
  const tbody = _xlState.table.tBodies?.[0]
  if (!tbody) return []
  const r1 = Math.min(_xlState.anchor.r, _xlState.end.r)
  const r2 = Math.max(_xlState.anchor.r, _xlState.end.r)
  const c1 = Math.min(_xlState.anchor.c, _xlState.end.c)
  const c2 = Math.max(_xlState.anchor.c, _xlState.end.c)
  const out = []
  for (let r = r1; r <= r2; r++) {
    const rowEl = tbody.rows[r]
    if (!rowEl) continue
    const rowCells = []
    for (let c = c1; c <= c2; c++) {
      if (rowEl.cells[c]) rowCells.push(rowEl.cells[c])
    }
    if (rowCells.length) out.push(rowCells)
  }
  return out
}

function copyTableMatrix(rows, successMsg = '已复制表格', { hasHeader = true } = {}) {
  const clean = (rows || []).map((r) => (r || []).map((c) => String(c ?? '').replace(/[\t\r\n]+/g, ' ').trim()))
  const tsv = clean.map((r) => r.join('\t')).join('\n')
  const htmlTable =
    '<table style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#0f172a">' +
    clean
      .map((r, rIdx) => {
        const isHead = hasHeader && rIdx === 0
        const tag = isHead ? 'th' : 'td'
        const style = isHead
          ? 'border:1px solid #cbd5e1;padding:5px 8px;background:#f8fafc;font-weight:600;text-align:left'
          : 'border:1px solid #cbd5e1;padding:4px 8px;text-align:left'
        return '<tr>' + r.map((c) => '<' + tag + ' style="' + style + '">' + esc(c) + '</' + tag + '>').join('') + '</tr>'
      })
      .join('') +
    '</table>'

  const fallbackCopy = () => {
    try {
      const ta = document.createElement('textarea')
      ta.value = tsv
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      toast(ok ? successMsg : '复制失败，请手动选中复制')
    } catch {
      toast('复制失败，请手动选中复制')
    }
  }

  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    navigator.clipboard
      .write([
        new ClipboardItem({
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
          'text/html': new Blob([htmlTable], { type: 'text/html' }),
        }),
      ])
      .then(() => toast(successMsg))
      .catch(() => {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(tsv).then(() => toast(successMsg), fallbackCopy)
        } else {
          fallbackCopy()
        }
      })
  } else if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(tsv).then(() => toast(successMsg), fallbackCopy)
  } else {
    fallbackCopy()
  }
}

function initUniversalExcelGrid() {
  if (window._gfExcelGridBound) return
  window._gfExcelGridBound = true

  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return
    const td = e.target?.closest?.('table[data-excel-grid="1"] tbody td')
    if (!td) {
      if (!e.target?.closest?.('table[data-excel-grid="1"]')) clearXlSelection()
      return
    }
    if (e.target.closest('button')) return
    const table = td.closest('table[data-excel-grid="1"]')
    const pos = getTdCoords(td)
    if (!pos) return
    if (e.shiftKey && _xlState.table === table && _xlState.anchor) {
      e.preventDefault()
      paintXlSelection(table, _xlState.anchor, pos)
      return
    }
    _xlState.dragging = true
    paintXlSelection(table, pos, pos)
  })

  document.addEventListener('mousemove', (e) => {
    if (!_xlState.dragging || !_xlState.table || !_xlState.anchor) return
    const td = e.target?.closest?.('table[data-excel-grid="1"] tbody td')
    if (!td || td.closest('table[data-excel-grid="1"]') !== _xlState.table) return
    const pos = getTdCoords(td)
    if (!pos) return
    if (_xlState.end && pos.r === _xlState.end.r && pos.c === _xlState.end.c) return
    if (pos.r !== _xlState.anchor.r || pos.c !== _xlState.anchor.c) {
      window.getSelection?.()?.removeAllRanges?.()
    }
    paintXlSelection(_xlState.table, _xlState.anchor, pos)
  })

  document.addEventListener('mouseup', () => {
    _xlState.dragging = false
  })

  document.addEventListener('keydown', (e) => {
    if (!_xlState.table || !_xlState.anchor || !_xlState.end) return
    if (!document.body.contains(_xlState.table)) {
      clearXlSelection()
      return
    }
    const grid = getXlSelectedCells()
    const totalCount = grid.reduce((s, r) => s + r.length, 0)
    const isMulti = totalCount > 1

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
      const act = document.activeElement
      const hasInputSel =
        act &&
        act.matches?.('input,textarea') &&
        act.selectionStart != null &&
        act.selectionEnd != null &&
        act.selectionStart !== act.selectionEnd
      if (!isMulti && hasInputSel) return
      e.preventDefault()
      const mat = grid.map((row) =>
        row.map((td) => {
          const inp = td.querySelector('input,select')
          if (inp) return String(inp.value ?? '').trim()
          return String(td.textContent || '').replace(/\s+/g, ' ').trim()
        }),
      )
      copyTableMatrix(mat, '已复制选区（' + grid.length + '×' + (grid[0]?.length || 1) + '，支持 Excel 与 Word / PPT）', { hasHeader: false })
      return
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      const act = document.activeElement
      const editingSingle = !isMulti && act && act.matches?.('input,textarea')
      if (editingSingle) return
      const editableInputs = []
      for (const row of grid) {
        for (const td of row) {
          if (td.classList.contains('gf-ro') || td.classList.contains('bca-ro')) continue
          const inp = td.querySelector('input:not([disabled]):not([readonly])')
          if (inp) editableInputs.push(inp)
        }
      }
      if (!editableInputs.length) return
      e.preventDefault()
      const tblType = _xlState.table.dataset.colTbl || ''
      if (mode === 5 && (tblType === 'bca-std' || tblType === 'bca-smp')) {
        const b = getBca()
        pushBcaUndo()
        for (const inp of editableInputs) {
          if (inp.dataset.bcaStd != null) {
            const r = Number(inp.dataset.bcaStd)
            const c = Number(inp.dataset.bcaCol)
            if (b.standards[r]) b.standards[r].ods[c] = ''
          } else if (inp.dataset.bcaStdConc != null) {
            const r = Number(inp.dataset.bcaStdConc)
            if (b.standards[r]) b.standards[r].conc = 0
          } else if (inp.dataset.bcaSmp != null) {
            const r = Number(inp.dataset.bcaSmp)
            const c = Number(inp.dataset.bcaCol)
            if (b.samples[r]) b.samples[r].ods[c] = ''
          } else if (inp.dataset.bcaSmpName != null) {
            const r = Number(inp.dataset.bcaSmpName)
            if (b.samples[r]) b.samples[r].name = ''
          } else if (inp.dataset.bcaSmpDil != null) {
            const r = Number(inp.dataset.bcaSmpDil)
            if (b.samples[r]) b.samples[r].dilution = ''
          }
        }
        saveBca(b, false)
        render()
        toast('已清空 ' + editableInputs.length + ' 个单元格')
      } else {
        for (const inp of editableInputs) {
          inp.value = ''
          inp.dispatchEvent(new Event('input', { bubbles: true }))
          inp.dispatchEvent(new Event('change', { bubbles: true }))
        }
        toast('已清空 ' + editableInputs.length + ' 个单元格')
      }
      return
    }

    if (['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key) && !e.shiftKey) {
      const act = document.activeElement
      const td = act?.closest?.('table[data-excel-grid="1"] tbody td')
      if (!td || td.closest('table[data-excel-grid="1"]') !== _xlState.table) return
      const pos = getTdCoords(td)
      const tbody = _xlState.table.tBodies?.[0]
      if (!pos || !tbody) return
      const dr = e.key === 'ArrowUp' ? -1 : 1
      const nextRow = tbody.rows[pos.r + dr]
      const nextTd = nextRow?.cells?.[pos.c]
      const nextInp = nextTd?.querySelector('input:not([disabled])')
      if (nextInp) {
        e.preventDefault()
        nextInp.focus()
        nextInp.select?.()
        paintXlSelection(_xlState.table, { r: pos.r + dr, c: pos.c }, { r: pos.r + dr, c: pos.c })
      }
    }
  })

  // Parse Excel TSV clipboard (handles quoted cells and embedded newlines)
  function parseExcelTsv(raw) {
    const s = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    const rows = []
    let row = []
    let cell = ''
    let inQ = false
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (inQ) {
        if (ch === '"' && s[i + 1] === '"') {
          cell += '"'
          i++
        } else if (ch === '"') {
          inQ = false
        } else {
          cell += ch
        }
      } else if (ch === '"' && cell === '') {
        inQ = true
      } else if (ch === '\t') {
        row.push(cell)
        cell = ''
      } else if (ch === '\n') {
        row.push(cell)
        rows.push(row)
        row = []
        cell = ''
      } else {
        cell += ch
      }
    }
    if (cell !== '' || row.length > 0) {
      row.push(cell)
      rows.push(row)
    }
    // Drop trailing completely empty rows
    while (rows.length && rows[rows.length - 1].every((c) => !String(c || '').trim())) rows.pop()
    return rows
  }

  // Universal Excel multi-cell paste for all data-excel-grid="1" tables (Antibody Library, Quant, etc.)
  document.addEventListener('paste', (e) => {
    const target = e.target
    // Skip inputs that already have a dedicated paste handler (e.g. BCA or lane condition cells)
    if (target?.onpaste || target?.dataset?.key?.startsWith('cell:')) return
    const abTbl =
      target?.closest?.('table.ab-sheet[data-excel-grid="1"]') ||
      ($('dialog')?.open && !['INPUT', 'TEXTAREA'].includes(target?.tagName)
        ? $('dialog table.ab-sheet[data-excel-grid="1"]')
        : null)
    const rawText = e.clipboardData?.getData('text/plain') || ''
    if (!rawText) return

    if (abTbl) {
      const grid = parseExcelTsv(rawText)
      const isMulti = grid.length > 1 || (grid[0] && grid[0].length > 1)
      // Allow single-cell paste into normal input unless pasting into an empty table or multi-cell range
      if (!isMulti && target?.tagName === 'INPUT' && target.dataset?.abId) return
      if (!grid.length) return
      e.preventDefault()

      // Smart header detection: match Excel first row against current abCols labels & known aliases
      const normHdr = (h) =>
        String(h || '')
          .trim()
          .toLowerCase()
          .replace(/[\s*()（）_]+/g, '')
      const aliasMap = new Map([
        ['目标蛋白', 'protein'], ['蛋白', 'protein'], ['protein', 'protein'], ['targetprotein', 'protein'],
        ['品牌', 'brand'], ['brand', 'brand'],
        ['货号', 'catalog'], ['catalog', 'catalog'], ['cat', 'catalog'], ['cat#', 'catalog'],
        ['宿主种属', 'host'], ['宿主', 'host'], ['种属', 'host'], ['host', 'host'],
        ['反应种属', 'reactivity'], ['reactivity', 'reactivity'],
        ['分子量kda', 'mw'], ['分子量', 'mw'], ['理论kda', 'mw'], ['kda', 'mw'], ['mw', 'mw'], ['mwkda', 'mw'],
        ['稀释比', 'dilution'], ['dilution', 'dilution'],
        ['稀释液', 'diluent'], ['diluent', 'diluent'],
        ['存放位置', 'location'], ['位置', 'location'], ['location', 'location'], ['storagelocation', 'location'],
        ['官网链接', 'url'], ['链接', 'url'], ['url', 'url'],
        ['备注', 'notes'], ['notes', 'notes'],
      ])
      for (const col of abCols) {
        aliasMap.set(normHdr(col.label), col.key)
        aliasMap.set(normHdr(col.key), col.key)
      }

      const firstRow = grid[0] || []
      const mappedFirst = firstRow.map((h) => aliasMap.get(normHdr(h)) || null)
      const headerMatches = mappedFirst.filter(Boolean).length
      const hasHeader = headerMatches >= 2 && grid.length >= 2
      const dataRows = hasHeader ? grid.slice(1) : grid

      // Determine starting row and starting column
      let startRow = 0
      let startCol = 0
      const curAbId = target?.dataset?.abId
      const curAbCol = target?.dataset?.abCol
      if (curAbId) {
        const idx = antibodies.findIndex((a) => a.id === curAbId)
        if (idx >= 0) startRow = idx
      } else if (_xlState.table === abTbl && _xlState.anchor) {
        startRow = Math.max(0, _xlState.anchor.r)
        startCol = Math.max(0, _xlState.anchor.c)
      } else {
        startRow = antibodies.length
      }
      if (curAbCol) {
        const cIdx = abCols.findIndex((c) => c.key === curAbCol)
        if (cIdx >= 0) startCol = cIdx
      }

      let pastedCount = 0
      for (let rOff = 0; rOff < dataRows.length; rOff++) {
        const rCells = dataRows[rOff]
        if (!rCells || rCells.every((c) => !String(c || '').trim())) continue
        const targetIdx = startRow + rOff
        while (antibodies.length <= targetIdx) {
          antibodies.push(normalizeAntibodyRecord({}))
        }
        const rec = antibodies[targetIdx]
        if (hasHeader) {
          rCells.forEach((val, cIdx) => {
            const k = mappedFirst[cIdx]
            if (k) rec[k] = String(val || '').trim()
          })
        } else {
          rCells.forEach((val, cIdx) => {
            const col = abCols[startCol + cIdx]
            if (col) rec[col.key] = String(val || '').trim()
          })
        }
        pastedCount++
      }
      saveAntibodies()
      const tb = $('#ab-tbody')
      if (tb) tb.innerHTML = buildAntibodyTableRows()
      syncAntibodyDialogMeta()
      if (mode === 1 && draft) refreshAsideOnly()
      else if (mode === 2) render()
      toast(
        '已从 Excel 粘贴 ' +
          pastedCount +
          ' 行抗体记录' +
          (hasHeader ? '（已自动识别表头并匹配列）' : ''),
      )
      return
    }

    // Generic multi-cell paste for any other data-excel-grid="1" table with editable inputs
    const tbl = target?.closest?.('table[data-excel-grid="1"]')
    const td = target?.closest?.('tbody td')
    if (!tbl || !td) return
    const grid = parseExcelTsv(rawText)
    if (grid.length <= 1 && (!grid[0] || grid[0].length <= 1)) return
    const pos = getTdCoords(td)
    const tbody = tbl.tBodies?.[0]
    if (!pos || !tbody) return
    e.preventDefault()
    let filled = 0
    for (let rOff = 0; rOff < grid.length; rOff++) {
      const tr = tbody.rows[pos.r + rOff]
      if (!tr) break
      for (let cOff = 0; cOff < grid[rOff].length; cOff++) {
        const cellTd = tr.cells[pos.c + cOff]
        const inp = cellTd?.querySelector('input:not([disabled])')
        if (inp) {
          inp.value = String(grid[rOff][cOff] || '').trim()
          inp.dispatchEvent(new Event('input', { bubbles: true }))
          inp.dispatchEvent(new Event('change', { bubbles: true }))
          filled++
        }
      }
    }
    if (filled > 0) toast('已粘贴 ' + filled + ' 个单元格')
  })
}
