// Usage: node scripts/smoke.mjs <url>
// Checks that a deployed site serves the app: SPA routes, its JS bundle and the PWA manifest. Read-only.
const base = process.argv[2]?.replace(/\/$/, '');
if (!base) throw new Error('Uso: node scripts/smoke.mjs <url>');

async function get(path) {
  const res = await fetch(base + path, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return { body: await res.text(), type: res.headers.get('content-type') ?? '' };
}

async function check() {
  let html = '';
  for (const path of ['/', '/login', '/worker']) {
    html = (await get(path)).body;
    if (!html.includes('id="root"')) throw new Error(`${path}: não é a página do app`);
  }
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  if (!script) throw new Error('bundle JS não encontrado no HTML');
  const js = await get(script);
  // The SPA rewrite answers 200 with HTML for missing files, so the type matters.
  if (!js.type.includes('javascript')) throw new Error(`${script}: veio como ${js.type}`);
  if (!/https:\/\/[a-z0-9]{20}\.supabase\.co/.test(js.body)) throw new Error('bundle sem URL do Supabase (variáveis VITE_* ausentes no build?)');
  JSON.parse((await get('/manifest.webmanifest')).body);
}

const ATTEMPTS = 4;
for (let attempt = 1; ; attempt++) {
  try {
    await check();
    console.log(`✓ ${base} no ar`);
    break;
  } catch (error) {
    console.log(`tentativa ${attempt}/${ATTEMPTS}: ${error.message}`);
    if (attempt === ATTEMPTS) process.exit(1);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
}
