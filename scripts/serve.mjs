// A tiny static file server for the built site in dist/. No dependencies.
//
//   node scripts/serve.mjs            serves http://localhost:4173
//   PORT=8080 node scripts/serve.mjs  another port
//
// Clean URLs: /words/create/ serves dist/words/create/index.html, and a folder
// requested without its trailing slash is redirected to the slash form. Unknown
// paths get dist/404.html with status 404.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = Number(process.env.PORT) || 4173
const HOST = process.env.HOST || 'localhost'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
}

const stat = (p) => { try { return fs.statSync(p) } catch { return null } }

function send(res, status, file, extraHeaders = {}) {
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'
  const info = stat(file)
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': info.size,
    // the preview must always show the latest build
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  if (res.req.method === 'HEAD') return res.end()
  fs.createReadStream(file).pipe(res)
}

function notFound(res) {
  const page = path.join(DIST, '404.html')
  if (stat(page)) return send(res, 404, page)
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('404 Not found')
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('405 Method not allowed')
  }
  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('400 Bad request')
  }
  const file = path.normalize(path.join(DIST, pathname))
  // never serve anything outside dist/
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return notFound(res)

  const info = stat(file)
  if (info && info.isDirectory()) {
    if (!pathname.endsWith('/')) {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
      res.writeHead(301, { Location: pathname + '/' + query })
      return res.end()
    }
    const index = path.join(file, 'index.html')
    return stat(index) ? send(res, 200, index) : notFound(res)
  }
  if (info && info.isFile()) {
    const headers = path.basename(file) === 'sw.js' ? { 'Service-Worker-Allowed': '/' } : {}
    return send(res, 200, file, headers)
  }
  // /about -> /about.html is not used on this site; only folders have clean URLs
  return notFound(res)
})

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another number.` : err.message)
  process.exit(1)
})
server.listen(PORT, HOST, () => {
  if (!stat(DIST)) console.warn('dist/ does not exist yet. Run the site build first: node site/build.mjs')
  console.log(`Lexivane preview: http://${HOST}:${PORT}/  (serving ${DIST})`)
})
