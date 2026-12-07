'use strict';
// Home web — service worker.
//
// الوظيفة: فتحة تانية للتطبيق تشتغل على نت ضعيف أو من غيره، وأي بناء جديد
// يبان من أول فتحة بدل ما يقعد ورا كاش قديم.
//
// القاعدة اللي بيمشي عليها:
//  • ملفات الدخول (index.html، main.dart.js، canvaskit، المنافيست) بتتجاب من
//    الشبكة الأول دايمًا. لو الشبكة رجعت بايظة، بنقدم آخر نسخة محفوظة — عشان
//    الشاشة تبقى التطبيق مش صفحة بيضة.
//  • الباقي (صور الإيموجي، الخطوط، الأيقونات) بيتقدّم من الكاش الأول.
//  • اسم الكاش فيه رقم البناء. أول ما التطبيق يقوم على بناء جديد، الكاشات
//    القديمة بتتمسح — عشان مفيش بناء قديم يفضل معلّق للأبد.
//  • طلبات الـAPI والتخزين (نطاق تاني) مش بتلمسها خالص: مفيش أي بيانات شات
//    بتتخزن هنا.

const META = 'home-meta-v1';
const PREFIX = 'home-assets-';
const BUILD_KEY = '/__home_build';

// أسماء ملفات ثابتة بين كل بناء، فمينفعش تتقدّم من الكاش وهي قديمة.
const ENTRY = [
  '/',
  '/index.html',
  '/flutter_bootstrap.js',
  '/flutter.js',
  '/main.dart.js',
  '/version.json',
  '/manifest.json',
  '/dahab_call_filter.js',
  '/assets/AssetManifest.bin',
  '/assets/AssetManifest.bin.json',
  '/assets/FontManifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // رقم البناء من أول لحظة: أول زيارة بتطلب main.dart.js قبل ما الصفحة
    // تلحق تقول للـSW رقم البناء، فبنقراه هنا بنفسنا عشان الملفات تتخزن في
    // كاش البناء الصح من أول طلب، مايتخزنوش في كاش بلا رقم ويتشالوا بعدين.
    try {
      const r = await fetch('/version.json', { cache: 'no-store' });
      if (r && r.ok) {
        const v = await r.json();
        if (v && v.build_number) await writeBuild(String(v.build_number));
      }
    } catch (_) {}
    await self.clients.claim();
  })());
});

async function readBuild() {
  try {
    const c = await caches.open(META);
    const r = await c.match(BUILD_KEY);
    if (r) {
      const b = (await r.text()).trim();
      if (b) return b;
    }
  } catch (_) {}
  return '0';
}

async function writeBuild(b) {
  const c = await caches.open(META);
  await c.put(BUILD_KEY, new Response(b, { headers: { 'Content-Type': 'text/plain' } }));
}

async function pruneExcept(build) {
  const keep = PREFIX + build;
  // مش بنمسح كاش البناء القديم غير لما الجديد يبقى فيه اللي بيفتح التطبيق
  // فعلًا. غير كده ممكن نمسح القديم ونسيب المستخدم من غير حاجة يفتح بيها.
  try {
    const kc = await caches.open(keep);
    const boot = await kc.match('/main.dart.js');
    if (!boot) return [];
  } catch (_) {}
  const names = await caches.keys();
  const dead = names.filter((n) => n.startsWith(PREFIX) && n !== keep);
  await Promise.all(dead.map((n) => caches.delete(n)));
  return dead;
}

self.addEventListener('message', (event) => {
  const d = event.data || {};
  const port = event.ports && event.ports[0];
  const reply = (m) => { if (port) { try { port.postMessage(m); } catch (_) {} } };
  if (d.type === 'build' && d.build) {
    const b = String(d.build);
    event.waitUntil(
      writeBuild(b)
        .then(() => pruneExcept(b))
        .then((dead) => reply({ build: b, removed: dead.length }))
        .catch(() => reply({ build: null }))
    );
  } else if (d.type === 'booted' && d.build) {
    const b = String(d.build);
    event.waitUntil(
      writeBuild(b)
        .then(() => pruneExcept(b))
        .then((dead) => reply({ kept: b, removed: dead.length }))
        .catch(() => reply({ kept: null }))
    );
  } else if (d.type === 'which') {
    event.waitUntil(readBuild().then((b) => reply({ build: b })));
  }
});

async function anyCacheMatch(path) {
  const names = await caches.keys();
  for (const n of names) {
    if (n === META) continue;
    try {
      const c = await caches.open(n);
      const m = await c.match(path, { ignoreSearch: true });
      if (m) return m;
    } catch (_) {}
  }
  return null;
}

async function networkFirst(path, cache, nav) {
  const netP = fetch(path, { cache: 'no-store' }).then((res) => {
    if (res && res.ok) cache.put(path, res.clone()).catch(() => {});
    return res;
  });
  if (!nav) {
    try {
      return await netP;
    } catch (err) {
      const hit = await cache.match(path, { ignoreSearch: true }) || (await anyCacheMatch(path));
      if (hit) return hit;
      throw err;
    }
  }
  // صفحة كاملة: بنستنى الشبكة ٦ ثواني بالكتير، وبعدها بنقدّم المحفوظ فورًا
  // بدل ما الشاشة تفضل واقفة على أبيض.
  let timer;
  const slow = new Promise((r) => { timer = setTimeout(() => r(null), 6000); });
  const first = await Promise.race([netP.catch(() => null), slow]);
  clearTimeout(timer);
  if (first) return first;
  const hit =
    (await cache.match(path, { ignoreSearch: true })) ||
    (await cache.match('/index.html')) ||
    (await anyCacheMatch('/index.html'));
  if (hit) return hit;
  const late = await netP.catch(() => null);
  if (late) return late;
  throw new Error('home: offline with nothing cached');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  // النطاق التاني = الـAPI والتخزين. مبنلمسهاش.
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;
  if (req.headers.has('range')) return;

  const path = url.pathname;
  const nav = req.mode === 'navigate';
  const entry = nav || ENTRY.indexOf(path) !== -1;

  event.respondWith((async () => {
    const build = await readBuild();
    const cache = await caches.open(PREFIX + build);
    // رقم البناء مصدره version.json نفسه: أول ما الـSW يقراه، بيحطه في
    // اسم الكاش. لو الصفحة ماوصلتش تقوله (اتأخرت أو اتقفلت)، هو بيعرف لوحده.
    if (path === '/version.json') {
      try {
        const res = await fetch(path, { cache: 'no-store' });
        if (res && res.ok) {
          const copy = res.clone();
          cache.put(path, copy.clone()).catch(() => {});
          copy.json().then((v) => {
            if (v && v.build_number) return writeBuild(String(v.build_number));
          }).catch(() => {});
          return res;
        }
        return res;
      } catch (err) {
        const hit = (await cache.match(path)) || (await anyCacheMatch(path));
        if (hit) return hit;
        throw err;
      }
    }
    if (entry) return networkFirst(path, cache, nav);
    const hit = await cache.match(path, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) cache.put(path, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const any = await anyCacheMatch(path);
      if (any) return any;
      throw err;
    }
  })());
});
