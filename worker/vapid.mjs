// 새 편 알림 열쇠를 한 번 만든다: node vapid.mjs
// 비밀 쪽은 .vapid(저장소에 안 올림)에 적고, 공개 쪽은 docs/books/index.json 의 pushKey 에 넣는다. 그 뒤 npx wrangler secret put VAPID < .vapid
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const here = new URL('.', import.meta.url), out = new URL('.vapid', here), shelf = new URL('../docs/books/index.json', here)
if (existsSync(out)) throw new Error('.vapid 가 이미 있다. 바꾸면 그때까지 켠 알림이 모두 끊긴다')
const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey)
const pub = Buffer.from(await crypto.subtle.exportKey('raw', k.publicKey)).toString('base64url')
writeFileSync(out, JSON.stringify({ key: { kty, crv, x, y, d }, pub }), { mode: 0o600 })
const { sequelAt, api, books } = JSON.parse(readFileSync(shelf))
writeFileSync(shelf, JSON.stringify({ sequelAt, api, audio: api.replace('murim-weekly', 'murim-audio'), pushKey: pub, books }, null, 1))
console.log('만듦. 공개 열쇠', pub.length, '자')
