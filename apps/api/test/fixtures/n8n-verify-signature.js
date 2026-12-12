// Extrait fidèle du nœud « Verify signature » de
// automation/n8n/workflows/proofcore-payments.workflow.json.
//
// Ce nœud s'exécute dans le bac à sable de n8n, sans `require` ni `process` : le test
// l'évalue dans le même contrat (une fonction asynchrone qui reçoit `items` et `$env`)
// et compare le HMAC produit à celui de `node:crypto`. Deux garde-fous : la signature
// d'un paiement réel, et l'égalité avec l'implémentation de référence sur des
// longueurs qui touchent les bords du bourrage SHA-256 (55, 56, 63, 64 octets).
// Vérification de la signature, sans `require` ni `process` : le bac à sable du
// runner n8n refuse l'un comme l'autre. Le `require('crypto')` d'origine faisait
// échouer CHAQUE paiement avant même la vérification, et n8n répondait 200 avec un
// corps vide — le pire des symptômes, celui qui ressemble à un succès.
// SHA-256 et HMAC sont donc écrits ici, et testés contre `node:crypto`
// (apps/api/test/n8n-hmac.test.ts) : ce n'est pas de la cryptographie inventée.
const item = items[0].json;

// Le corps arrive en texte, en Buffer sérialisé, ou déjà analysé selon la version
// de n8n : on le ramène au texte exact que l'appelant a signé.
const decode = (body) => {
  if (typeof body === 'string') return body;
  if (body && body.type === 'Buffer' && Array.isArray(body.data))
    return new TextDecoder().decode(new Uint8Array(body.data));
  return JSON.stringify(body);
};

/** UTF-8 d'un texte, sans dépendre de TextEncoder. */
const utf8 = (text) => {
  const bytes = [];
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000)
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
  }
  return new Uint8Array(bytes);
};

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotr = (value, bits) => ((value >>> bits) | (value << (32 - bits))) >>> 0;

/** SHA-256 sur des octets. Écrit ici : le bac à sable n8n refuse `crypto`. */
const sha256 = (bytes) => {
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const length = bytes.length;
  // Un bloc de plus seulement quand les 9 octets de bourrage ne tiennent pas :
  // à 55 octets, 64 suffisent ; l'arrondi naïf en ajoutait un second, vide.
  const padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
  padded.set(bytes);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = length * 8;
  view.setUint32(padded.length - 8, Math.floor(bits / 4294967296));
  view.setUint32(padded.length - 4, bits >>> 0);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, H[i]);
  return out;
};

/** HMAC-SHA256, retourné en hexadécimal. */
const hmacHex = (key, message) => {
  const block = 64;
  let k = key.length > block ? sha256(key) : key;
  if (k.length < block) {
    const padded = new Uint8Array(block);
    padded.set(k);
    k = padded;
  }
  const inner = new Uint8Array(block + message.length);
  const outer = new Uint8Array(block + 32);
  for (let i = 0; i < block; i += 1) {
    inner[i] = k[i] ^ 0x36;
    outer[i] = k[i] ^ 0x5c;
  }
  inner.set(message, block);
  outer.set(sha256(inner), block);
  return [...sha256(outer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const raw = decode(item.body);
const headers = item.headers ?? {};
const timestamp = headers['x-proofcore-timestamp'];
const age = Math.abs(Date.now() / 1000 - Number(timestamp));
if (!Number.isFinite(age) || age > 300) throw new Error('stale webhook timestamp');
// `$env` est le seul chemin vers les variables d'environnement dans ce bac à sable.
const secret =
  (typeof $env !== 'undefined' ? $env.PROOFCORE_WEBHOOK_SECRET : undefined) ??
  (typeof process !== 'undefined' ? process.env.PROOFCORE_WEBHOOK_SECRET : undefined) ??
  '';
if (!secret) throw new Error('webhook secret not configured');
const expected = `sha256=${hmacHex(utf8(secret), utf8(`${timestamp}.${raw}`))}`;
const supplied = String(headers['x-proofcore-signature'] || '').toLowerCase();
// Comparaison à temps constant : s'arrêter au premier octet différent laisserait
// deviner la signature octet par octet.
let mismatch = expected.length !== supplied.length ? 1 : 0;
for (let index = 0; index < expected.length; index += 1)
  mismatch |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
if (mismatch !== 0) throw new Error('invalid webhook signature');
const event = JSON.parse(raw);
if (event.event !== 'payment.webhook.processed') throw new Error('unsupported event');
return [{ json: { verified: true, receivedAt: new Date().toISOString(), event } }];
