// LOCAL TEST ONLY — a tiny stand-in for the parts of Supabase this app uses
// (Auth: anonymous + password, PostgREST RPC, Storage upload/public read).
// Talks to a real Postgres loaded with supabase_stub.sql + ../supabase/schema.sql.
// Realtime is intentionally NOT emulated, so the app's polling fallback is what keeps clients in sync here.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import Busboy from 'busboy'

const PORT = 54321
const SECRET = 'test-secret'
const pool = new pg.Pool({ host: '/tmp', port: 54322, user: 'postgres', database: 'pg', max: 20 })
pool.on('error', (e) => console.error('pool error (ignored):', e.message))
const MEDIA = path.resolve('.media'); fs.mkdirSync(MEDIA, { recursive: true })
const stats = { rpc: 0, errors: 0 }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function sign(claims) {
  const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64(claims)
  return `${h}.${p}.${crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`
}
function verify(tok) {
  const [h, p, s] = (tok || '').split('.')
  if (!s || crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url') !== s) return null
  const c = JSON.parse(Buffer.from(p, 'base64url').toString()); return c.exp * 1000 > Date.now() ? c : null
}
function session(u) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email || '', is_anonymous: !!u.is_anonymous,
    app_metadata: {}, user_metadata: {}, created_at: u.created_at }
  return { access_token: sign({ sub: u.id, role: 'authenticated', exp, is_anonymous: !!u.is_anonymous, aud: 'authenticated' }),
    token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `rt.${u.id}`, user }
}
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}
const readJson = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}) } catch { ok({}) } }) })
const claimsOf = (req) => verify((req.headers.authorization || '').replace(/^Bearer /, ''))

async function asUser(claims, fn) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${claims ? 'authenticated' : 'anon'}`)
    if (claims) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)])
    const r = await fn(c); await c.query('commit'); return r
  } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, '')
  const url = new URL(req.url, 'http://x')
  try {
    // ---------------- auth
    if (url.pathname === '/auth/v1/signup' && req.method === 'POST') {
      const b = await readJson(req)
      const r = await pool.query('insert into auth.users(email, encrypted_password, is_anonymous) values ($1,$2,$3) returning *', [b.email || null, b.password || null, !b.email])
      return send(res, 200, session(r.rows[0]))
    }
    if (url.pathname === '/auth/v1/token') {
      const b = await readJson(req); const g = url.searchParams.get('grant_type')
      let r
      if (g === 'password') r = await pool.query('select * from auth.users where email=$1 and encrypted_password=$2', [b.email, b.password])
      else if (g === 'refresh_token') r = await pool.query('select * from auth.users where id=$1', [String(b.refresh_token).slice(3)])
      if (!r?.rows[0]) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 400 })
      return send(res, 200, session(r.rows[0]))
    }
    if (url.pathname === '/auth/v1/user') {
      const c = claimsOf(req); if (!c) return send(res, 401, { msg: 'invalid JWT' })
      const r = await pool.query('select * from auth.users where id=$1', [c.sub]); return send(res, 200, session(r.rows[0]).user)
    }
    if (url.pathname === '/auth/v1/logout') return send(res, 204, '')

    // ---------------- PostgREST RPC
    const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)
    if (m && req.method === 'POST') {
      stats.rpc++
      const args = await readJson(req); const keys = Object.keys(args)
      const vals = keys.map((k) => args[k] === null || args[k] === undefined ? null : typeof args[k] === 'object' ? JSON.stringify(args[k]) : String(args[k]))
      const sql = `select public.${m[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`
      try {
        const r = await asUser(claimsOf(req), (c) => c.query(sql, vals))
        return send(res, 200, r.rows[0].v)
      } catch (e) { stats.errors++; return send(res, e.code === '42501' ? 403 : 400, { code: e.code, message: e.message, details: null, hint: null }) }
    }

    // ---------------- Storage
    const up = url.pathname.match(/^\/storage\/v1\/object\/(media)\/(.+)$/)
    if (up && req.method === 'POST') {
      const name = decodeURIComponent(up[2]); const claims = claimsOf(req)
      const chunks = []; let type = req.headers['content-type'] || 'application/octet-stream'
      await new Promise((ok, bad) => {
        if (!type.startsWith('multipart/')) { req.on('data', (c) => chunks.push(c)); req.on('end', ok); return }
        const bb = Busboy({ headers: req.headers })
        bb.on('file', (_n, f, info) => { type = info.mimeType; f.on('data', (c) => chunks.push(c)) })
        bb.on('close', ok); bb.on('error', bad); req.pipe(bb)
      })
      try { await asUser(claims, (c) => c.query(`insert into storage.objects(bucket_id, name, owner) values ('media', $1, auth.uid())`, [name])) }
      catch (e) { return send(res, 403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }) }
      const fp = path.join(MEDIA, name); fs.mkdirSync(path.dirname(fp), { recursive: true })
      fs.writeFileSync(fp, Buffer.concat(chunks)); fs.writeFileSync(fp + '.type', type)
      return send(res, 200, { Key: `media/${name}`, Id: crypto.randomUUID() })
    }
    const pub = url.pathname.match(/^\/storage\/v1\/object\/public\/media\/(.+)$/)
    if (pub) {
      const fp = path.join(MEDIA, decodeURIComponent(pub[1]))
      if (!fp.startsWith(MEDIA) || !fs.existsSync(fp)) return send(res, 404, { message: 'not found' })
      return send(res, 200, fs.readFileSync(fp), fs.readFileSync(fp + '.type', 'utf8'))
    }
    if (url.pathname === '/__stats') return send(res, 200, stats)
    return send(res, 404, { message: 'not emulated: ' + url.pathname })
  } catch (e) { console.error(e); return send(res, 500, { message: String(e) }) }
}).listen(PORT, () => console.log('fake supabase on', PORT))
