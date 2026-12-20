// konbi: EdenText inside Bulwark runs in an inherited sandbox (opaque origin, no
// allow-same-origin), where reading localStorage or sessionStorage (and Web Locks) throws and stops
// the app before it draws. Embed mode keeps no document there anyway, only reader
// preferences, so an in-memory store for this page is enough. Loaded first.
(function () {
  function memoryStorage() {
    var data = new Map();
    return {
      get length() { return data.size; },
      key: function (i) { return Array.from(data.keys())[i] ?? null; },
      getItem: function (k) { k = String(k); return data.has(k) ? data.get(k) : null; },
      setItem: function (k, v) { data.set(String(k), String(v)); },
      removeItem: function (k) { data.delete(String(k)); },
      clear: function () { data.clear(); },
    };
  }
  var sandboxed = false;
  ['localStorage', 'sessionStorage'].forEach(function (name) {
    try { void window[name].length; } catch (e) {
      sandboxed = true;
      try { Object.defineProperty(window, name, { value: memoryStorage(), configurable: true }); } catch (e2) { /* leave it */ }
    }
  });
  // The Web Locks API is denied there too (EdenText uses it to notice other tabs).
  // One page, one editor: grant every lock at once.
  if (sandboxed && navigator.locks) {
    var locks = {
      request: function (name, opts, cb) { var fn = typeof opts === 'function' ? opts : cb; return Promise.resolve().then(function () { return fn({ name: name, mode: 'exclusive' }); }); },
      query: function () { return Promise.resolve({ held: [], pending: [] }); },
    };
    try { Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); } catch (e) { /* leave it */ }
  }
})();
