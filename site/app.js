(function () {
  "use strict";

  var data = JSON.parse(document.getElementById("trip-data").textContent);
  var S = data.sections;
  var TZ = data.homeTimeZone || "Europe/London";

  // ---------- helpers ----------
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else if (k === "text") n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function isoToDate(iso) { return new Date(iso + "T12:00:00Z"); }
  function fmt(iso, opts) {
    return isoToDate(iso).toLocaleDateString("en-GB", Object.assign({ timeZone: "UTC" }, opts));
  }
  function addDays(iso, n) { var d = isoToDate(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((isoToDate(b) - isoToDate(a)) / 86400000); }
  function todayISO() {
    // Today's date where the family is (UK), whatever device's clock zone.
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function blank(v) { return !v || /^[-–—\s]*$/.test(v); }
  function find(cols, re) { for (var i = 0; i < cols.length; i++) if (re.test(cols[i])) return cols[i]; return null; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  // Text with optional search highlighting, built with DOM nodes (no innerHTML).
  function textWithMarks(text, query) {
    var frag = document.createDocumentFragment();
    if (!query) { frag.appendChild(document.createTextNode(text)); return frag; }
    var lower = text.toLowerCase(), q = query.toLowerCase(), i = 0, j;
    while ((j = lower.indexOf(q, i)) !== -1) {
      frag.appendChild(document.createTextNode(text.slice(i, j)));
      frag.appendChild(el("mark", { text: text.slice(j, j + q.length) }));
      i = j + q.length;
    }
    frag.appendChild(document.createTextNode(text.slice(i)));
    return frag;
  }
  function valueNode(text, query) {
    if (/^https?:\/\/\S+$/.test(text)) return el("a", { href: text, rel: "noopener", target: "_blank" }, ["Open link", el("span", { class: "visually-hidden", text: " (opens in a new tab)" })]);
    return textWithMarks(text, query);
  }

  // ---------- days ----------
  var daily = S.daily;
  var cols = daily.columns;
  var C = {
    date: daily.dateColumn,
    day: find(cols, /^day$/i),
    base: find(cols, /location|base/i),
  };
  var shownCols = cols.filter(function (c) { return c !== C.date && c !== C.day && c !== C.base; });
  var days = daily.days;
  var first = days[0].date, last = days[days.length - 1].date;
  var today = todayISO();

  var TRAVEL_RE = /\b(flight|flying|fly home|depart|arrive|airport)\b/i;
  var HOLIDAY_RE = /(public holiday|bank holiday|christmas|boxing day|new year)/i;

  days.forEach(function (d) {
    var f = d.fields;
    var all = Object.keys(f).map(function (k) { return f[k]; }).join(" \n ");
    var dow = isoToDate(d.date).getUTCDay();
    d.weekend = dow === 0 || dow === 6;
    d.travel = TRAVEL_RE.test(all);
    d.holiday = HOLIDAY_RE.test(all);
    d.base = C.base && !blank(f[C.base]) ? f[C.base] : "";
    d.entries = shownCols.filter(function (c) { return !blank(f[c]); }).map(function (c) { return [c, f[c]]; });
    d.planned = d.entries.length > 0 || !!d.base;
    d.search = all.toLowerCase() + " " + fmt(d.date, { weekday: "long", day: "numeric", month: "long" }).toLowerCase();
    d.id = "day-" + d.date;
  });
  var dayByDate = {};
  days.forEach(function (d) { dayByDate[d.date] = d; });

  function classesFor(d) {
    var c = [];
    if (d.weekend) c.push("weekend");
    if (d.holiday) c.push("holiday");
    if (d.travel) c.push("travel");
    if (d.date === today) c.push("today");
    else if (d.date < today) c.push("past");
    if (!d.planned) c.push("empty");
    return c;
  }
  function describe(d) {
    var bits = [];
    if (d.date === today) bits.push("today");
    if (d.travel) bits.push("travel day");
    if (d.holiday) bits.push("holiday or key date");
    if (d.weekend) bits.push("weekend");
    if (d.planned) bits.push("plans added"); else bits.push("nothing planned yet");
    return bits.join(", ");
  }

  // ---------- settings, time helpers ----------
  var SET = data.settings || {};
  var GIDS = SET.tabGids || {};
  function sheetLink(tab, row) {
    if (!SET.sheetUrl) return null;
    var h = GIDS[tab] ? "#gid=" + GIDS[tab] + (row ? "&range=A" + row : "") : "";
    return SET.sheetUrl + h;
  }
  // Minutes east of UTC for TZ at a given instant.
  function tzOffsetMin(ms) {
    var p = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    var asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
    return Math.round((asUTC - Math.floor(ms / 60000) * 60000) / 60000);
  }
  // A wall-clock time in the trip's time zone (UK) -> real instant (ms).
  function zoned(iso, h, m) {
    var guess = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), h, m);
    var t = guess - tzOffsetMin(guess) * 60000;
    return guess - tzOffsetMin(t) * 60000;
  }
  function clock(ms) {
    return new Date(ms).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, " ").toUpperCase();
  }
  // "9:10 AM", "9.10am", "21:10" -> [h, m] (24-hour), or null.
  function parseTime(text) {
    var m = /(\d{1,2})[:.](\d{2})\s*([ap])\.?m?\b/i.exec(text || "") || /\b(\d{1,2})[:.](\d{2})\b/.exec(text || "");
    if (!m) return null;
    var h = +m[1], min = +m[2];
    if (m[3]) { h = h % 12; if (/p/i.test(m[3])) h += 12; }
    return h < 24 && min < 60 ? [h, min] : null;
  }
  function untilText(ms) {
    var mins = Math.round(ms / 60000);
    if (mins < 1) return "now";
    if (mins < 60) return "in " + mins + " min";
    var h = Math.floor(mins / 60), mm = mins % 60;
    if (h < 48) return "in " + h + " h" + (mm ? " " + mm + " min" : "");
    return "in " + Math.round(ms / 86400000) + " days";
  }
  function agoText(iso) {
    var mins = Math.round((Date.now() - new Date(iso)) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var h = Math.round(mins / 60);
    if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
    var dd = Math.round(h / 24);
    return dd === 1 ? "yesterday" : dd + " days ago";
  }

  // ---------- flights ----------
  var flights = [];
  (function () {
    var sec = S.transport;
    if (!sec || !sec.rows) return;
    var cols = sec.columns;
    var cType = find(cols, /^type$/i), cDep = find(cols, /depart/i), cFrom = find(cols, /^from$/i), cTo = find(cols, /^to$/i);
    var cNo = find(cols, /flight.*no|number/i), cCarrier = find(cols, /carrier|airline|operator/i);
    sec.rows.forEach(function (r) {
      if (!r._date || !/flight|fly/i.test(r[cType] || "")) return;
      var t = parseTime(r[cDep]);
      if (!t && dayByDate[r._date]) { // fall back to "FLIGHT: 9:10AM" in the daily plan
        var f = dayByDate[r._date].fields;
        Object.keys(f).some(function (k) { var m = /flight\W*(\d{1,2}[:.]\d{2}\s*[ap]?\.?m?)/i.exec(f[k]); if (m) t = parseTime(m[1]); return !!t; });
      }
      flights.push({
        date: r._date, time: t, at: t ? zoned(r._date, t[0], t[1]) : null,
        from: blank(r[cFrom]) ? "" : r[cFrom], to: blank(r[cTo]) ? "" : r[cTo],
        no: cNo && !blank(r[cNo]) ? r[cNo].replace(/\s+/g, "").toUpperCase() : "",
        carrier: cCarrier && !blank(r[cCarrier]) ? r[cCarrier] : "",
      });
    });
  })();
  var flightByDate = {};
  flights.forEach(function (f) { flightByDate[f.date] = f; });
  var airportHours = +SET.airportHoursBefore || 3;
  function beAtAirport(f) { return f.at ? f.at - airportHours * 3600000 : null; }

  function renderFlightPanel() {
    var host = document.getElementById("flight-panel");
    var now = Date.now();
    // Next flight that hasn't left yet (kept for 2 hours after take-off).
    var next = flights.filter(function (f) { return f.at ? f.at + 7200000 > now : f.date >= today; })[0];
    host.textContent = "";
    if (!next) { host.hidden = true; return; }
    host.hidden = false;
    var title = "✈ Next flight: " + fmt(next.date, { weekday: "short", day: "numeric", month: "short" }) +
      (next.at ? ", " + clock(next.at) : "") + (next.from || next.to ? " · " + (next.from || "?") + " → " + (next.to || "?") : "");
    var count = next.at ? (next.at > now ? "Takes off " + untilText(next.at - now) : "Departed") :
      (next.date === today ? "Today" : "In " + daysBetween(today, next.date) + " days");
    host.appendChild(el("p", { class: "flight-title" }, [el("strong", { text: title }), " ", el("span", { class: "badge travel", text: count })]));
    var ul = el("ul");
    var by = beAtAirport(next);
    if (by) ul.appendChild(el("li", { text: "Be at the airport by " + clock(by) + " (" + airportHours + " hours before)" + (by > now && by - now < 172800000 ? ", " + untilText(by - now) : "") + "." }));
    else ul.appendChild(el("li", { text: "Add the departure time to the Flights & Transport tab to see when to be at the airport." }));
    if (next.at && next.at - now < 3 * 86400000 && next.at > now)
      ul.appendChild(el("li", { text: "Online check-in usually opens 24–48 hours before take-off. Check the airline's app." }));
    if (next.no) {
      ul.appendChild(el("li", null, [el("a", { href: "https://www.flightaware.com/live/flight/" + encodeURIComponent(next.no), target: "_blank", rel: "noopener" },
        ["Live status for " + (next.carrier ? next.carrier + " " : "") + next.no, el("span", { class: "visually-hidden", text: " (opens in a new tab)" })])]));
    } else {
      var link = sheetLink("transport");
      ul.appendChild(el("li", null, ["Add the flight number to the ", link ? el("a", { href: link, target: "_blank", rel: "noopener", text: "Flights & Transport tab" }) : "Flights & Transport tab", " to get a live flight status link."]));
    }
    host.appendChild(ul);
  }

  // ---------- weather (Open-Meteo, free, no key) ----------
  var WX_CODES = {
    0: ["☀️", "Clear"], 1: ["🌤️", "Mostly clear"], 2: ["⛅", "Partly cloudy"], 3: ["☁️", "Cloudy"],
    45: ["🌫️", "Fog"], 48: ["🌫️", "Freezing fog"], 51: ["🌦️", "Light drizzle"], 53: ["🌦️", "Drizzle"], 55: ["🌧️", "Heavy drizzle"],
    56: ["🌧️", "Freezing drizzle"], 57: ["🌧️", "Freezing drizzle"], 61: ["🌦️", "Light rain"], 63: ["🌧️", "Rain"], 65: ["🌧️", "Heavy rain"],
    66: ["🌧️", "Freezing rain"], 67: ["🌧️", "Freezing rain"], 71: ["🌨️", "Light snow"], 73: ["🌨️", "Snow"], 75: ["❄️", "Heavy snow"],
    77: ["🌨️", "Snow grains"], 80: ["🌦️", "Showers"], 81: ["🌧️", "Showers"], 82: ["⛈️", "Heavy showers"], 85: ["🌨️", "Snow showers"],
    86: ["❄️", "Heavy snow showers"], 95: ["⛈️", "Thunderstorms"], 96: ["⛈️", "Thunderstorms with hail"], 99: ["⛈️", "Thunderstorms with hail"],
  };
  var WX = SET.weather && isFinite(SET.weather.latitude) ? SET.weather : null;
  var weather = {};
  function loadWeatherCache() {
    try { var c = JSON.parse(store("weather") || "null"); if (c && c.key === wxKey()) { weather = c.days || {}; return c.at; } } catch (e) {}
    return 0;
  }
  function wxKey() { return WX ? WX.latitude + "," + WX.longitude : ""; }
  function weatherLine(date) {
    var w = weather[date];
    if (!w) return null;
    var c = WX_CODES[w.code] || ["🌡️", "Forecast"];
    var bits = [c[1], Math.round(w.max) + "° / " + Math.round(w.min) + "°"];
    if (w.rain != null) bits.push(w.rain + "% chance of rain");
    if (w.sunset) bits.push("dark from " + clock(new Date(w.sunset).getTime()));
    return el("p", { class: "weather" }, [
      el("span", { "aria-hidden": "true", text: c[0] + " " }),
      el("span", { class: "visually-hidden", text: "Weather forecast for " + WX.place + ": " }),
      bits.join(" · "),
      el("span", { class: "wx-place", text: " (" + (WX.place || "forecast") + ")" }),
    ]);
  }
  function fillWeather() {
    document.querySelectorAll(".wx-slot").forEach(function (slot) {
      slot.textContent = "";
      var line = weatherLine(slot.getAttribute("data-date"));
      if (line) slot.appendChild(line);
    });
  }
  function fetchWeather() {
    if (!WX || !window.fetch) return;
    var at = loadWeatherCache();
    if (Date.now() - at < 3600000) return; // refresh at most hourly
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + WX.latitude + "&longitude=" + WX.longitude +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunset" +
      "&timezone=" + encodeURIComponent(TZ) + "&forecast_days=16&timeformat=unixtime";
    fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.daily) return;
      var d = j.daily, out = {};
      d.time.forEach(function (t, i) {
        var iso = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(t * 1000));
        out[iso] = { code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i],
          rain: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null,
          sunset: d.sunset && d.sunset[i] ? d.sunset[i] * 1000 : null };
      });
      weather = out;
      store("weather", JSON.stringify({ key: wxKey(), at: Date.now(), days: out }));
      fillWeather();
    }).catch(function () { /* offline: keep the cached forecast */ });
  }

  // ---------- today & tomorrow ----------
  var TIME_RE = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\b\.?|\b(\d{1,2})[:.](\d{2})\b/ig;
  function timesIn(text, col) {
    var out = [], m;
    TIME_RE.lastIndex = 0;
    while ((m = TIME_RE.exec(text))) {
      var h, min;
      if (m[3]) { h = +m[1] % 12 + (/p/i.test(m[3]) ? 12 : 0); min = +(m[2] || 0); }
      else { h = +m[4]; min = +m[5]; if (h < 12 && /afternoon|evening/i.test(col)) h += 12; }
      if (h < 24 && min < 60) out.push([h, min]);
    }
    return out;
  }
  function renderToday() {
    var host = document.getElementById("today-panel");
    if (!host) return;
    host.textContent = "";
    var t = todayISO();
    if (!dayByDate[t]) { host.hidden = true; return; }
    host.hidden = false;
    host.appendChild(el("h2", { id: "today-h", class: "visually-hidden", text: "Today and tomorrow" }));
    var now = Date.now(), nextMarked = false;
    [[t, "Today"], [addDays(t, 1), "Tomorrow"]].forEach(function (pair) {
      var d = dayByDate[pair[0]];
      if (!d) return;
      var card = el("article", { class: "now-card" + (pair[1] === "Today" ? " is-today" : "") });
      var h = el("h3", null, [el("span", { class: "now-label", text: pair[1] }), " ",
        el("span", { class: "now-date", text: fmt(d.date, { weekday: "long", day: "numeric", month: "long" }) })]);
      if (d.base) h.appendChild(el("span", { class: "badge base", text: d.base }));
      card.appendChild(h);
      var fl = flightByDate[d.date];
      if (fl && fl.at) card.appendChild(el("p", { class: "flight-note", text: "✈ Flight " + clock(fl.at) + ". Be at the airport by " + clock(beAtAirport(fl)) + "." }));
      if (d.entries.length) {
        var ul = el("ul", { class: "now-list" });
        d.entries.forEach(function (e) {
          var text = e[1].split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean).join(" · ");
          var li = el("li", null, [el("span", { class: "now-col", text: e[0] }), " ", el("span", { text: text })]);
          var times = timesIn(e[1], e[0]);
          if (times.length) {
            var at = zoned(d.date, times[0][0], times[0][1]);
            if (at > now) {
              var cls = "badge when";
              if (!nextMarked) { cls += " next"; nextMarked = true; li.className = "is-next"; }
              li.appendChild(el("span", { class: cls, text: (li.className ? "Next · " : "") + untilText(at - now) }));
            } else if (pair[1] === "Today") li.className = "done";
          }
          ul.appendChild(li);
        });
        card.appendChild(ul);
      } else if (!d.base) {
        card.appendChild(el("p", { class: "nothing", text: "Nothing planned yet." }));
      }
      if (WX) card.appendChild(el("div", { class: "wx-slot", "data-date": d.date }));
      var more = el("a", { href: "#" + d.id, class: "now-more", text: "See the full day" });
      more.addEventListener("click", function (ev) { ev.preventDefault(); goToDay(d.date); });
      card.appendChild(more);
      host.appendChild(card);
    });
    fillWeather();
  }

  // ---------- freshness: "updated X ago", edit link, new-version check ----------
  (function () {
    var edit = document.getElementById("edit-sheet");
    var link = sheetLink("daily");
    if (link) { edit.href = link; edit.hidden = false; }
    var fresh = document.getElementById("fresh");
    function tick() {
      var txt = data.lastChanged ? "Last sheet change: " + agoText(data.lastChanged) : "";
      if (!navigator.onLine) txt = "📴 Offline, showing the saved copy. " + txt;
      fresh.textContent = txt;
      renderFlightPanel();
      renderToday();
    }
    tick();
    setInterval(tick, 60000);

    // Every few minutes, ask for the latest trip.json; offer a reload when the sheet changed.
    var banner = document.getElementById("new-version");
    document.getElementById("reload").addEventListener("click", function () { location.reload(); });
    function check() {
      if (!window.fetch || document.hidden || !banner.hidden) return;
      fetch("trip.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j && j.contentHash && j.contentHash !== data.contentHash) banner.hidden = false; })
        .catch(function () {});
    }
    setInterval(check, 5 * 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { tick(); check(); refreshOffline(); } });
    window.addEventListener("online", function () { tick(); check(); refreshOffline(); });
    window.addEventListener("offline", tick);

    // ---------- offline copy (service worker) ----------
    function refreshOffline() {
      if (navigator.onLine && navigator.serviceWorker && navigator.serviceWorker.controller)
        navigator.serviceWorker.controller.postMessage("refresh");
    }
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        // Ask Android Chrome to refresh the saved copy in the background (installed app only; best effort).
        if (reg.periodicSync) {
          navigator.permissions.query({ name: "periodic-background-sync" }).then(function (p) {
            if (p.state === "granted") reg.periodicSync.register("refresh-itinerary", { minInterval: 3 * 3600000 }).catch(function () {});
          }).catch(function () {});
        }
      }).catch(function () {});
    }
  })();

  // ---------- header status ----------
  (function () {
    var status = document.getElementById("trip-status");
    var total = daysBetween(first, last) + 1;
    var range = fmt(first, { day: "numeric", month: "long", year: "numeric" }) + " – " + fmt(last, { day: "numeric", month: "long", year: "numeric" });
    var msg;
    if (today < first) {
      var n = daysBetween(today, first);
      msg = n === 1 ? "We leave tomorrow! " : n + " days to go. ";
      msg += range;
    } else if (today > last) {
      msg = "The trip is over. " + range;
    } else {
      var dn = daysBetween(first, today) + 1;
      var d = dayByDate[today];
      msg = "Today is day " + dn + " of " + total + " (" + fmt(today, { weekday: "long", day: "numeric", month: "long" }) + ")";
      if (d && d.base) msg += " · " + d.base;
      msg += ".";
    }
    status.textContent = msg;
    var jump = document.getElementById("jump-today");
    if (today < first || today > last) { jump.textContent = today < first ? "Go to day one" : "Go to last day"; }
    jump.addEventListener("click", function () {
      var target = today < first ? first : today > last ? last : today;
      goToDay(target);
    });
  })();

  // ---------- calendar ----------
  (function () {
    var host = document.getElementById("calendar");
    var m = first.slice(0, 7);
    var end = last.slice(0, 7);
    var labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    var full = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    while (m <= end) {
      var start = m + "-01";
      var box = el("div", { class: "month" });
      var title = fmt(start, { month: "long", year: "numeric" });
      box.appendChild(el("h3", { text: title }));
      var table = el("table");
      table.appendChild(el("caption", { class: "visually-hidden", text: title + " calendar. Trip days are links to that day." }));
      var thr = el("tr");
      labels.forEach(function (l, i) { thr.appendChild(el("th", { scope: "col" }, [el("abbr", { title: full[i], text: l.slice(0, 2) })])); });
      table.appendChild(el("thead", null, [thr]));
      var tbody = el("tbody");
      var offset = (isoToDate(start).getUTCDay() + 6) % 7;
      var cur = addDays(start, -offset);
      do {
        var tr = el("tr");
        for (var i = 0; i < 7; i++) {
          var td = el("td");
          var num = String(parseInt(cur.slice(8), 10));
          var d = dayByDate[cur];
          if (cur.slice(0, 7) !== m) {
            td.appendChild(el("span", { class: "out", "aria-hidden": "true", text: num }));
          } else if (d) {
            var mark = d.travel ? "✈" : d.holiday ? "★" : d.planned ? "•" : "";
            var a = el("a", {
              href: "#" + d.id, class: classesFor(d).join(" "),
              "aria-label": fmt(cur, { weekday: "long", day: "numeric", month: "long" }) + ": " + describe(d),
            }, [el("span", { text: num, "aria-hidden": "true" }), el("span", { class: "mark", "aria-hidden": "true", text: mark || " " })]);
            if (d.date === today) a.setAttribute("aria-current", "date");
            a.addEventListener("click", (function (date) { return function (e) { e.preventDefault(); goToDay(date); }; })(cur));
            td.appendChild(a);
          } else {
            td.appendChild(el("span", { class: "out", text: num }));
          }
          tr.appendChild(td);
          cur = addDays(cur, 1);
        }
        tbody.appendChild(tr);
      } while (cur.slice(0, 7) === m);
      table.appendChild(tbody);
      box.appendChild(table);
      host.appendChild(box);
      m = addDays(m + "-28", 7).slice(0, 7);
    }
  })();

  // ---------- day list ----------
  var search = document.getElementById("search");
  var hideEmpty = document.getElementById("hide-empty");
  var hidePast = document.getElementById("hide-past");
  hideEmpty.checked = store("hideEmpty") === "1";
  hidePast.checked = store("showPast") !== "1"; // past days hidden unless someone chose to show them

  function renderDays() {
    var host = document.getElementById("day-list");
    var q = search.value.trim();
    var ql = q.toLowerCase();
    host.textContent = "";
    var shown = 0, lastWeek = null;
    days.forEach(function (d) {
      if (ql && d.search.indexOf(ql) === -1) return;
      if (hideEmpty.checked && !d.planned) return;
      if (hidePast.checked && d.date < today) return;
      shown++;
      var monday = addDays(d.date, -((isoToDate(d.date).getUTCDay() + 6) % 7));
      if (monday !== lastWeek) {
        host.appendChild(el("h3", { class: "week-heading", text: "Week of " + fmt(monday, { weekday: "short", day: "numeric", month: "short" }) }));
        lastWeek = monday;
      }
      var n = daysBetween(first, d.date) + 1;
      var h = el("h3", null, [
        el("span", { text: fmt(d.date, { weekday: "long", day: "numeric", month: "long" }) }),
        el("span", { class: "num", text: "Day " + n }),
      ]);
      if (d.date === today) h.appendChild(el("span", { class: "badge today", text: "Today" }));
      if (d.travel) h.appendChild(el("span", { class: "badge travel", text: "✈ Travel" }));
      if (d.holiday) h.appendChild(el("span", { class: "badge holiday", text: "★ Holiday / key date" }));
      if (d.base) h.appendChild(el("span", { class: "badge base" }, [textWithMarks(d.base, q)]));
      var body = el("div", { class: "day-body" });
      var fl = flightByDate[d.date], by = fl && beAtAirport(fl);
      if (by) body.appendChild(el("p", { class: "flight-note", text: "✈ Flight " + clock(fl.at) + ". Be at the airport by " + clock(by) + "." }));
      if (d.entries.length) {
        var dl = el("dl");
        d.entries.forEach(function (e) {
          dl.appendChild(el("dt", { text: e[0] }));
          dl.appendChild(el("dd", null, [valueNode(e[1], q)]));
        });
        body.appendChild(dl);
      } else {
        body.appendChild(el("p", { class: "nothing", text: "Nothing planned yet." }));
      }
      if (WX && d.date >= today) body.appendChild(el("div", { class: "wx-slot", "data-date": d.date }));
      var editHref = sheetLink("daily", d.row);
      if (editHref) body.appendChild(el("p", { class: "edit-day" }, [el("a", { href: editHref, target: "_blank", rel: "noopener" },
        ["✎ Edit this day", el("span", { class: "visually-hidden", text: " in the spreadsheet (opens in a new tab)" })])]));
      var art = el("article", { id: d.id, class: "day " + classesFor(d).join(" "), tabindex: "-1", "aria-labelledby": d.id + "-h" }, [h, body]);
      h.id = d.id + "-h";
      host.appendChild(art);
    });
    fillWeather();
    if (!shown) host.appendChild(el("p", { class: "empty-note", text: "No days match. Try a different search or untick the filters." }));
    var count = document.getElementById("filter-count");
    count.textContent = (q || hideEmpty.checked || hidePast.checked) ? "Showing " + shown + " of " + days.length + " days." : "";
  }

  var t;
  search.addEventListener("input", function () { clearTimeout(t); t = setTimeout(renderDays, 150); });
  hideEmpty.addEventListener("change", function () { store("hideEmpty", hideEmpty.checked ? "1" : "0"); renderDays(); });
  hidePast.addEventListener("change", function () { store("showPast", hidePast.checked ? "0" : "1"); renderDays(); });

  function goToDay(date) {
    var node = document.getElementById("day-" + date);
    if (!node) { // hidden by a filter: clear filters so the day can be shown
      search.value = ""; hideEmpty.checked = false; hidePast.checked = false;
      // Only for this visit: next time the page opens, past days are hidden again.
      renderDays();
      node = document.getElementById("day-" + date);
    }
    if (!node) return;
    node.scrollIntoView({ block: "start" });
    node.focus({ preventScroll: true });
    history.replaceState(null, "", "#day-" + date);
  }

  // ---------- generic sections ----------
  function renderCards(key, opts) {
    var sec = S[key];
    var host = document.getElementById(key + "-list");
    if (!sec || !sec.rows.length) {
      host.appendChild(el("p", { class: "empty-note", text: opts.empty }));
      return;
    }
    var list = el("div", { class: "cards" });
    sec.rows.forEach(function (r) {
      var used = {};
      var titleText = opts.title(r, used, sec.columns);
      var card = el("article", { class: "card" + (r._date && r._date < today ? " past" : "") });
      card.appendChild(el("h3", { text: titleText }));
      var dl = el("dl");
      sec.columns.forEach(function (c) {
        if (used[c] || blank(r[c])) return;
        dl.appendChild(el("dt", { text: c }));
        dl.appendChild(el("dd", null, [valueNode(r[c])]));
      });
      if (dl.childNodes.length) card.appendChild(dl);
      list.appendChild(card);
    });
    host.appendChild(list);
  }
  function datePart(r, used, sec) {
    if (r._date) { used[sec.dateColumn] = true; return fmt(r._date, { weekday: "short", day: "numeric", month: "short" }); }
    return "";
  }
  function pick(r, used, cols, re) {
    var c = find(cols, re);
    if (c && !blank(r[c])) { used[c] = true; return r[c]; }
    return "";
  }

  renderCards("transport", {
    empty: "No flights or transport added yet. Add them in the spreadsheet's “Flights & Transport” tab.",
    title: function (r, used, cols) {
      var when = datePart(r, used, S.transport);
      var type = pick(r, used, cols, /^type$/i) || "Journey";
      var from = pick(r, used, cols, /^from$/i), to = pick(r, used, cols, /^to$/i);
      return [when, type + (from || to ? ": " + (from || "?") + " → " + (to || "?") : "")].filter(Boolean).join(" · ");
    },
  });
  renderCards("accommodation", {
    empty: "No places to stay added yet. Add them in the spreadsheet's “Accommodation” tab.",
    title: function (r, used, cols) {
      var when = datePart(r, used, S.accommodation);
      var name = pick(r, used, cols, /property/i) || pick(r, used, cols, /location/i) || "Stay";
      return [when, name].filter(Boolean).join(" · ");
    },
  });
  renderCards("activities", {
    empty: "No activities added yet. Add them in the spreadsheet's “Activities & Bookings” tab.",
    title: function (r, used, cols) {
      var when = datePart(r, used, S.activities);
      var time = pick(r, used, cols, /^time$/i);
      var name = pick(r, used, cols, /activity|event/i) || "Activity";
      return [when, time, name].filter(Boolean).join(" · ");
    },
  });

  // ---------- to-do ----------
  (function () {
    var sec = S.todo, host = document.getElementById("todo-list");
    if (!sec || !sec.rows.length) { host.appendChild(el("p", { class: "empty-note", text: "No to-do items." })); return; }
    var done = 0;
    var ul = el("ul", { class: "todo-list" });
    sec.rows.forEach(function (r) {
      var isDone = /^(true|yes|y|x|✓|done)$/i.test(r[sec.doneColumn] || "");
      if (isDone) done++;
      var meta = sec.columns.filter(function (c) { return c !== sec.doneColumn && c !== sec.taskColumn && !blank(r[c]); })
        .map(function (c) { return c + ": " + r[c]; }).join(" · ");
      ul.appendChild(el("li", { class: isDone ? "done" : "" }, [
        el("span", { class: "tick", "aria-hidden": "true", text: isDone ? "✅" : "⬜" }),
        el("div", null, [
          el("span", { class: "visually-hidden", text: isDone ? "Done: " : "Not done: " }),
          el("span", { class: "task", text: r[sec.taskColumn] }),
          meta ? el("div", { class: "meta", text: meta }) : null,
        ]),
      ]));
    });
    host.appendChild(el("p", { class: "progress", text: done + " of " + sec.rows.length + " done." }));
    host.appendChild(ul);
  })();

  // ---------- footer ----------
  (function () {
    var p = document.getElementById("updated");
    if (!data.lastChanged) return;
    var when = new Date(data.lastChanged).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    p.textContent = "Last change picked up from the spreadsheet: " + when + ".";
  })();

  // ---------- text size ----------
  (function () {
    var steps = [0.85, 1, 1.15, 1.3, 1.5];
    var idx = steps.indexOf(parseFloat(store("fontScale"))); if (idx < 0) idx = 1;
    function apply() { document.documentElement.style.setProperty("--font-scale", steps[idx]); store("fontScale", String(steps[idx])); fitHeader(); }
    document.querySelectorAll("[data-size]").forEach(function (b) {
      b.addEventListener("click", function () { idx = Math.max(0, Math.min(steps.length - 1, idx + parseInt(b.dataset.size, 10))); apply(); });
    });
    apply();
  })();

  // Keep only the section links pinned while scrolling.
  function fitHeader() {
    var header = document.querySelector("body > header"), nav = document.querySelector(".section-nav");
    document.documentElement.style.setProperty("--header-top", (header.offsetHeight - nav.offsetHeight) + "px");
  }
  window.addEventListener("resize", fitHeader);

  loadWeatherCache();
  renderDays();
  fetchWeather();
  document.addEventListener("visibilitychange", function () { if (!document.hidden) fetchWeather(); });
  fitHeader();
  var hash = location.hash.match(/^#day-(\d{4}-\d{2}-\d{2})$/);
  if (hash) goToDay(hash[1]);
})();
