/* BPM 트리플 믹서 — 서비스 워커 (오프라인 캐시)
   전략: 페이지 이동(index.html)은 network-first → 오프라인 시 캐시 폴백,
   그 외 정적 파일은 stale-while-revalidate (캐시 즉시 응답 + 백그라운드 갱신). */
const CACHE_NAME = 'bpm-mixer-cache-v10';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    // HTTP 캐시에 남은 이전 버전 index.html 이 새 캐시로 복사되지 않도록 reload 로 받아 새로 저장
    caches.delete(CACHE_NAME)
      .then(function () { return caches.open(CACHE_NAME); })
      .then(function (cache) {
        return Promise.all(PRECACHE_URLS.map(function (url) {
          var abs = new URL(url, self.registration.scope).href;
          return fetch(new Request(abs, { cache: 'reload' })).then(function (res) {
            if (!res || !res.ok) throw new Error('precache failed: ' + abs);
            return cache.put(abs, res);
          });
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(
          keys.filter(function (k) { return k !== CACHE_NAME; })
              .map(function (k) { return caches.delete(k); })
        );
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 페이지(index.html·루트)는 항상 네트워크에서 최신 버전을 받는다(HTTP 캐시 무시: no-store, reload와 같은 효과) → 실패하면 캐시된 index.html
  const isPage = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (isPage) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then(function (res) {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put('./index.html', copy);
            });
          }
          return res;
        })
        .catch(function () {
          return caches.match('./index.html').then(function (cached) {
            return cached || caches.match('./');
          });
        })
    );
    return;
  }

  // 정적 파일: stale-while-revalidate
  event.respondWith(
    caches.match(req).then(function (cached) {
      const network = fetch(req)
        .then(function (res) {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(req, copy);
            });
          }
          return res;
        })
        .catch(function () { return cached; });
      return cached || network;
    })
  );
});
