import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Reads ../.env at startup. The OpenRouter key is read here, in the dev server,
 * and never shipped to the browser bundle — the client calls /api/parse instead.
 */
function env(): Record<string, string> {
  try {
    const raw = readFileSync(resolve(__dirname, '../.env'), 'utf8')
    return Object.fromEntries(
      raw.split('\n')
        .filter(l => l.trim() && !l.trim().startsWith('#') && l.includes('='))
        .map(l => {
          const i = l.indexOf('=')
          return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
        }),
    )
  } catch { return {} }
}

/** POST /api/parse { text } -> structured reservation JSON, via OpenRouter. */
function aiRoute(): Plugin {
  return {
    name: 'ai-parse-route',
    configureServer(server) {
      server.middlewares.use('/api/parse', async (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
        const e = env()
        const key = e.OPENROUTER_API_KEY
        const send = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (!key) return send(500, { error: 'OPENROUTER_API_KEY missing in .env' })

        let body = ''
        for await (const c of req) body += c
        let text = ''
        try { text = JSON.parse(body).text ?? '' } catch { return send(400, { error: 'bad json' }) }
        if (!text.trim()) return send(400, { error: 'empty text' })

        const system = `You turn a restaurant host's shorthand into JSON. Reply with ONLY a JSON object, no prose, no markdown fences.
Schema:
{"guestName":string,"partySize":number,"time":"HH:MM" (24h),"phone":string|null,"notes":string|null,"tags":string[]}
Rules:
- partySize: digits only. "couple"=2, "a few"=3.
- time: 24h. Assume dinner service, so "8" or "8 o'clock" = "20:00", "6:30" = "18:30".
- tags: pick any of ["birthday","anniversary","wheelchair","highchair","window","quiet","allergy","vip","outdoor"] that clearly apply. Empty array if none.
- notes: anything important not captured elsewhere (allergies, occasion detail). null if nothing.
- guestName: "Guest" if no name given.`

        try {
          const r = await fetch(`${e.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'}/chat/completions`, {
            method: 'POST',
            headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model: e.OPENROUTER_MODEL || 'anthropic/claude-haiku-5.5',
              max_tokens: 400,
              temperature: 0,
              messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
            }),
          })
          const j: any = await r.json()
          const raw = j?.choices?.[0]?.message?.content ?? ''
          if (!raw) return send(502, { error: j?.error?.message || 'no content from model' })
          const m = raw.match(/\{[\s\S]*\}/)
          if (!m) return send(502, { error: 'model did not return JSON', raw })
          return send(200, JSON.parse(m[0]))
        } catch (err: any) {
          return send(502, { error: String(err?.message || err) })
        }
      })
    },
  }
}

export default defineConfig({ plugins: [react(), tailwindcss(), aiRoute()] })
