/* ============================================================
   sw.js — service worker for «منصة مستر إسماعيل بيومي التعليمية»
   يخزّن هيكل التطبيق حتى يفتح من الشاشة الرئيسية على شبكة ضعيفة.
   ============================================================ */
var CACHE = 'edu-platform-v13';

var SHELL = [
  './',
  './index.html',
  './app.html',
  './css/styles.css',
  './js/theme.js',
  './js/config.js',
  './js/core.js',
  './js/views-teacher.js',
  './js/views-student.js',
  './js/whiteboard.js',
  './js/room.js',
  './js/app.js',
  './vendor/supabase.js',
  './vendor/pdf.min.js',
  './vendor/jspdf.umd.min.js',
  './vendor/xlsx.full.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './manifest.webmanifest'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // add individually so one failure does not abort the whole install
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  // Supabase / auth / realtime: never cache, always network
  if (url.origin !== self.location.origin) return;

  // Navigations: network first, fall back to the cached shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
          return res;
        }
        return caches.match('./app.html').then(function (hit) { return hit || res; });
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./app.html') || caches.match('./index.html');
        });
      })
    );
    return;
  }

  // Static assets: cache first, refresh in background
  event.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) {
        fetch(req).then(function (res) {
          if (res && res.ok) caches.open(CACHE).then(function (c) { c.put(req, res); });
        }).catch(function () {});
        return hit;
      }
      return fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('./app.html');
      });
    })
  );
});
