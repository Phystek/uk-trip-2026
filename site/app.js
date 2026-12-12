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
  hidePast.checked = store("hidePast") === "1";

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
      if (d.entries.length) {
        var dl = el("dl");
        d.entries.forEach(function (e) {
          dl.appendChild(el("dt", { text: e[0] }));
          dl.appendChild(el("dd", null, [valueNode(e[1], q)]));
        });
        body.appendChild(dl);
      } else {
        body.textContent = "Nothing planned yet.";
      }
      var art = el("article", { id: d.id, class: "day " + classesFor(d).join(" "), tabindex: "-1", "aria-labelledby": d.id + "-h" }, [h, body]);
      h.id = d.id + "-h";
      host.appendChild(art);
    });
    if (!shown) host.appendChild(el("p", { class: "empty-note", text: "No days match. Try a different search or untick the filters." }));
    var count = document.getElementById("filter-count");
    count.textContent = (q || hideEmpty.checked || hidePast.checked) ? "Showing " + shown + " of " + days.length + " days." : "";
  }

  var t;
  search.addEventListener("input", function () { clearTimeout(t); t = setTimeout(renderDays, 150); });
  hideEmpty.addEventListener("change", function () { store("hideEmpty", hideEmpty.checked ? "1" : "0"); renderDays(); });
  hidePast.addEventListener("change", function () { store("hidePast", hidePast.checked ? "1" : "0"); renderDays(); });

  function goToDay(date) {
    var node = document.getElementById("day-" + date);
    if (!node) { // hidden by a filter: clear filters so the day can be shown
      search.value = ""; hideEmpty.checked = false; hidePast.checked = false;
      store("hideEmpty", "0"); store("hidePast", "0");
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

  renderDays();
  fitHeader();
  var hash = location.hash.match(/^#day-(\d{4}-\d{2}-\d{2})$/);
  if (hash) goToDay(hash[1]);
})();
