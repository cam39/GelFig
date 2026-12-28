// Local Multi-Project & Section WB Archive Library (IndexedDB + localStorage)

const DB_NAME = 'gelfig_archive_db'
const DB_VER = 1
const STORE = 'entries'
const PROJ_KEY = 'gelfig_archive_projects_v2'

export const ARCHIVE_STATUSES = ['已定稿', '候选', '预实验', '阴性/失败']

const DEFAULT_SECTIONS = ['Fig 1', 'Fig 2', '补充重复', '未分类']
const DEFAULT_PROJECT_TREE = [{ name: '默认课题', sections: [...DEFAULT_SECTIONS] }]

function normalizeProjectTree(raw) {
  const out = []
  const seen = new Set()
  const addNode = (name, secs) => {
    const clean = String(name || '').trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    const list = Array.isArray(secs)
      ? Array.from(new Set(secs.map((s) => String(s || '').trim()).filter(Boolean)))
      : []
    out.push({ name: clean, sections: list.length ? list : [...DEFAULT_SECTIONS] })
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') addNode(item, DEFAULT_SECTIONS)
      else if (item && typeof item === 'object' && item.name) addNode(item.name, item.sections)
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      addNode(k, Array.isArray(v) ? v : DEFAULT_SECTIONS)
    }
  }
  return out.length ? out : DEFAULT_PROJECT_TREE.map((p) => ({ name: p.name, sections: [...p.sections] }))
}

export function loadArchiveProjectTree() {
  try {
    const raw = localStorage.getItem(PROJ_KEY)
    if (raw) {
      return normalizeProjectTree(JSON.parse(raw))
    }
    // Migrate v1 flat projects list if present
    const legacy = localStorage.getItem('gelfig_archive_projects_v1')
    if (legacy) {
      return normalizeProjectTree(JSON.parse(legacy))
    }
  } catch {
    // ignore
  }
  return DEFAULT_PROJECT_TREE.map((p) => ({ name: p.name, sections: [...p.sections] }))
}

export function saveArchiveProjectTree(tree) {
  try {
    localStorage.setItem(PROJ_KEY, JSON.stringify(normalizeProjectTree(tree)))
  } catch {
    // ignore
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id' })
        os.createIndex('project', 'project', { unique: false })
        os.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function listArchiveEntries() {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).getAll()
    req.onsuccess = () => {
      const list = (req.result || []).map((e) => ({
        ...e,
        project: e.project || '默认课题',
        section: e.section || '未分类',
        status: e.status || '候选',
        conclusion: e.conclusion || '',
      }))
      list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0))
      resolve(list)
    }
    req.onerror = () => reject(req.error)
  })
}

export async function putArchiveEntry(entry) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(entry)
    tx.oncomplete = () => resolve(entry)
    tx.onerror = () => reject(tx.error)
  })
}

export async function deleteArchiveEntry(id) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function importArchiveEntries(entries) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const os = tx.objectStore(STORE)
    let count = 0
    for (const e of entries || []) {
      if (e && e.id) {
        os.put(e)
        count++
      }
    }
    tx.oncomplete = () => resolve(count)
    tx.onerror = () => reject(tx.error)
  })
}

export function archiveEntriesToCsv(entries) {
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"'
  const header = [
    '课题',
    '板块/Figure',
    '状态',
    '实验日期',
    '标题',
    '细胞系',
    '基因型',
    '检测蛋白',
    '分组',
    '泳道数',
    '核心结论',
    '备注',
  ]
  const lines = [header.join(',')]
  for (const e of entries) {
    lines.push(
      [
        q(e.project || '默认课题'),
        q(e.section || '未分类'),
        q(e.status || '候选'),
        q(e.date || ''),
        q(e.title || ''),
        q(e.cellLine || ''),
        q(e.genotype || ''),
        q((e.proteins || []).join('; ')),
        q((e.groups || []).join('; ')),
        e.laneCount || '',
        q(e.conclusion || ''),
        q(e.notes || ''),
      ].join(','),
    )
  }
  return '\uFEFF' + lines.join('\n')
}
