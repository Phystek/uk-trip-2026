/* Offline support for the itinerary page.
 *
 * - Everything the page needs is saved on the phone the first time it opens.
 * - With a connection, the newest page is always loaded (and saved again).
 * - With no connection (or a very slow one), the last saved copy opens instead.
 * - Where the phone allows it (installed app on Android Chrome), the saved copy
 *   is also refreshed in the background a few times a day.
 */
var CACHE = "itinerary-v1";
var FILES = ["./", "app.js", "style.css", "trip.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];
var NETWORK_WAIT_MS = 5000;

function refreshAll() {
  return caches.open(CACHE).then(function (cache) {
    return Promise.all(FILES.map(function (f) {
      return fetch(new Request(f, { cache: "no-store" })).then(function (r) {
        if (r.ok) return cache.put(f, r);
      }).catch(function () {});
    }));
  });
}

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Network first, saved copy as the fallback.
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // weather etc. go straight to the network
  var scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.indexOf(scopePath) !== 0) return;
  var rel = url.pathname.slice(scopePath.length);
  var key = req.mode === "navigate" || rel === "" || rel === "index.html" ? "./" : rel; // query strings ignored
  e.respondWith(caches.open(CACHE).then(function (cache) {
    var network = fetch(req, { cache: "no-store" }).then(function (r) {
      if (r.ok) cache.put(key, r.clone());
      return r;
    });
    var timeout = new Promise(function (resolve) { setTimeout(resolve, NETWORK_WAIT_MS); });
    var fallback = function () {
      return cache.match(key).then(function (hit) { return hit || cache.match(req, { ignoreSearch: true }); });
    };
    // Whichever comes first: a network answer, or (after a few seconds) the saved copy.
    return Promise.race([network.catch(function () { return null; }), timeout.then(function () { return "slow"; })]).then(function (r) {
      if (r && r !== "slow") return r;
      return fallback().then(function (hit) { return hit || network; });
    });
  }));
});

// Background refresh (Chrome on Android, installed app).
self.addEventListener("periodicsync", function (e) {
  if (e.tag === "refresh-itinerary") e.waitUntil(refreshAll());
});
// The page asks for a refresh whenever it is opened or comes back online.
self.addEventListener("message", function (e) {
  if (e.data === "refresh") e.waitUntil(refreshAll());
});
