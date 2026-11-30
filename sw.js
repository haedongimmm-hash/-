/* 해동검도 출석체크 (시연 데모) — 서비스워커
 * 앱 화면(HTML)·매니페스트·아이콘을 기기에 저장해 두어
 * 인터넷이 끊겨도 출석부를 열 수 있게 한다.
 *
 * 캐시 전략
 *  · 화면 이동(navigate): Network-first → 실패하면 저장해 둔 index.html
 *    (새 버전이 있으면 바로 받고, 없으면 빠르게 캐시)
 *  · 아이콘·매니페스트 등: Stale-while-revalidate (캐시 먼저 보여 주고 뒤에서 갱신)
 */
'use strict';

const VERSION = 'v1';
const CACHE = 'haedong-attendance-demo-' + VERSION;   /* 도장용 캐시(haedong-attendance-)와 분리 */
const BASE = new URL('./', self.location.href).href;
const CORE = [
  BASE,
  BASE + 'index.html',
  BASE + 'manifest.webmanifest',
  BASE + 'icon-192.png',
  BASE + 'icon-512.png'
];

/* 설치: 핵심 파일을 미리 저장 */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 한 파일이 404여도 전체 설치가 깨지지 않도록 개별로 담는다
    await Promise.all(CORE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res.clone());
      } catch (e) { /* 오프라인이어도 설치 자체는 진행 */ }
    }));
    await self.skipWaiting();
  })());
});

/* 활성화: 예전 버전 캐시 정리 + 바로 화면 제어 */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (k !== CACHE && k.startsWith('haedong-attendance-demo-') ? caches.delete(k) : null)));
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.disable(); } catch (e) {}
    }
    await self.clients.claim();
  })());
});

/* 새 버전으로 넘어가기 */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      cache.put(fallbackUrl || request, res.clone());
    }
    return res;
  } catch (e) {
    const cached = await cache.match(fallbackUrl || request, { ignoreSearch: true });
    if (cached) return cached;
    const shell = await cache.match(BASE + 'index.html');
    if (shell) return shell;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>오프라인</title>' +
      '<body style="font-family:system-ui;padding:32px;text-align:center;color:#152238">' +
      '<h2>인터넷에 연결되지 않았어요</h2>' +
      '<p style="color:#6d788c">한 번 앱을 열어 두면 오프라인에서도 출석부가 열립니다.</p>' +
      '<p><button onclick="location.reload()" style="padding:12px 18px;border:0;border-radius:12px;background:#152238;color:#fff;font-weight:700">다시 시도</button></p></body>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return cached || (await network) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;          // 다른 사이트는 그대로 둔다

  // 화면 이동
  if (request.mode === 'navigate') {
    const isAppStart = url.pathname === new URL(BASE).pathname || url.pathname.endsWith('/index.html');
    event.respondWith(networkFirst(request, isAppStart ? BASE + 'index.html' : null));
    return;
  }

  // 핵심 파일 + 같은 앱 안의 파일
  if (url.pathname.startsWith(new URL(BASE).pathname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
