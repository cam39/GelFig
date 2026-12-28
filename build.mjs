import { build } from 'esbuild'
import fs from 'node:fs'
const read = (path) => fs.readFileSync('src/' + path, 'utf8')
const out = await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  minify: true,
  write: false,
  platform: 'browser',
  target: 'es2021',
  legalComments: 'inline',
  metafile: true,
})
const html = read('template.html')
  .replace('@@css', () => read('ui.css'))
  .replace('@@js', () => out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'))
const modules = new Set(
  Object.keys(out.metafile.inputs)
    .map((s) => s.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1])
    .filter(Boolean),
)
const notices = Array.from(modules)
  .sort()
  .map((name) => {
    const dir = 'node_modules/' + name
    const license = fs.readdirSync(dir).find((f) => /^licen[sc]e(?:\..*)?$/i.test(f))
    return (
      name +
      '\n' +
      (license
        ? fs.readFileSync(dir + '/' + license, 'utf8')
        : JSON.parse(fs.readFileSync(dir + '/package.json', 'utf8')).license)
    )
  })
  .join('\n\n')
fs.writeFileSync(
  'index.html',
  html.replace(
    '</body>',
    () =>
      '<template id="licenses"><pre>' +
      notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</pre></template></body>',
  ),
)
console.log('Built index.html', Buffer.byteLength(html))
