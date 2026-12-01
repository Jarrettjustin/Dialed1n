// Netlify source-deploy build: copy the static website into a clean publish directory.
// Netlify bundles the functions separately from netlify/functions.
import { cp, mkdir, rm, stat, access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publish = path.join(root, 'dist');
const siteFiles = [
  '_headers', '_redirects',
  'index.html', 'app.js', 'style.css',
  'assets', 'landing', 'clinical-demo', 'cms-demo', 'privacy',
  'hiring', 'training', 'portal', 'voice-roleplay'
];

async function mustExist(rel) {
  const file = path.join(root, rel);
  try { await access(file); } catch { throw new Error(`Required site asset is missing: ${rel}`); }
}

for (const file of siteFiles) await mustExist(file);
// Check the poster and backend before publishing any replacement deployment.
for (const file of [
  'assets/dialed1n-six-headshot-cover.png', 'assets/top-closer-v3c.jpg',
  'netlify/lib/modern-adapter.mjs', 'netlify/lib/call-import.mjs',
  'netlify/lib/usage.mjs', 'netlify/lib/assistant.mjs', 'hiring/assistant/assistant.js', 'hiring/usage/usage-admin.js'
]) await mustExist(file);
// Marketing videos are hosted on Cloudinary. Verify both playback and fallback links
// without requiring network access during the build.
for (const [page, count] of [['index.html', 2], ['landing/index.html', 1]]) {
  const html = await readFile(path.join(root, page), 'utf8');
  const media = [...html.matchAll(/<(?:video|source)\b[^>]*\bsrc="([^"]+\.mp4)"/g)].map(m => m[1]);
  if (media.length !== count || new Set(media).size !== count || media.some(url => {
    const u = new URL(url, 'https://invalid.example');
    return u.origin !== 'https://res.cloudinary.com' || !u.pathname.startsWith('/q4xhjiqi/video/upload/') || !html.includes(`href="${url}"`);
  })) throw new Error(`Invalid hosted marketing video or fallback link in ${page}`);
}
const functionFiles = (await readdir(path.join(root, 'netlify/functions')))
  .filter(file => file.endsWith('.mjs'));
if (!functionFiles.length) throw new Error('Netlify backend functions are missing');
await rm(publish, { recursive: true, force: true });
await mkdir(publish, { recursive: true });
for (const file of siteFiles) {
  await cp(path.join(root, file), path.join(publish, file), {recursive:true});
}
for (const file of [
  'index.html', 'landing/index.html', 'landing/thanks.html', 'training/login.html', 'training/manager.html',
  'hiring/index.html', 'hiring/approvals/index.html',
  'hiring/employee/index.html', 'hiring/employer/index.html',
  'voice-roleplay/index.html'
]) {
  await mustExist(file);
  await access(path.join(publish, file));
}
await access(path.join(root, 'netlify/functions/admin-update-role.mjs'));
// v51: a value unique to this deploy. portal/d1-session.js signs every browser
// out when it changes, so each redeploy starts everyone with a fresh sign-in.
{
  const { writeFile, readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const id = process.env.DEPLOY_ID || process.env.BUILD_ID || (process.env.COMMIT_REF ? process.env.COMMIT_REF.slice(0, 12) + '-' : '') + Date.now().toString(36);
  await writeFile(path.join(publish, 'd1-build.json'), JSON.stringify({ build: pkg.version + '-' + id, builtAt: new Date().toISOString() }) + '\n');
}
const list = await readdir(publish);
console.log(`DirectMe build complete: ${list.length} root publish entries. Backend functions are in netlify/functions (outside dist).`);
