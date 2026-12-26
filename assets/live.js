// Draws each chart in the browser with TradingView's Lightweight Charts, from the chart's own
// package: data.csv for the values, metadata.json for the series (names, colors, frequency,
// transform, number format), vegalite.json for econviz's ranges and line weights, chartspec.json
// for bars or lines. Nothing here is set per chart. The static chart.svg stays in the page: it is
// what shows until the drawing succeeds, if anything fails, and in print.
(function () {
  "use strict";
  const frames = document.querySelectorAll(".exhibit-frame[data-live]");
  const LWC = window.LightweightCharts;
  if (!frames.length || !LWC || !window.fetch) return;

  // ---------------------------------------------------------------- what the controls offer

  // Averages offered for each frequency; a reader can add any other length.
  const PRESETS = { D: [20, 50, 200], W: [4, 13, 52], M: [3, 6, 12], Q: [4, 8] };
  const UNIT = { D: "day", W: "week", M: "month", Q: "quarter" };
  const PLURAL = { D: "Days", W: "Weeks", M: "Months", Q: "Quarters" };
  const YEAR = { W: 52, M: 12, Q: 4 }; // periods in a year, as econviz's yoy transforms count them
  // Spreads offered when a chart plots both series as levels: [long, short].
  const SPREADS = [["DGS10", "DGS2"]];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAY = 864e5, YEAR_MS = 365.25 * DAY;

  // ---------------------------------------------------------------- reading the package

  // data.csv as econviz writes it (Python's csv module): quoted fields may hold commas, doubled
  // quotes and line breaks.
  function parseCsv(text) {
    const rows = [];
    let row = [], field = "", i = 0, quoted = false;
    while (i < text.length) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
        if (c === '"') { quoted = false; i++; continue; }
        field += c; i++; continue;
      }
      if (c === '"') { quoted = true; i++; continue; }
      if (c === ",") { row.push(field); field = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
      field += c; i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    const head = rows.shift() || [];
    return rows.map((r) => Object.fromEntries(head.map((name, k) => [name, r[k] === undefined ? "" : r[k]])));
  }

  const number = (text) => (text === "" ? null : Number(text));
  const ms = (date) => Date.parse(date + "T00:00:00Z");
  const iso = (t) => new Date(t).toISOString().slice(0, 10);

  function step(date, freq, n) {
    const d = new Date(ms(date));
    if (freq === "M" || freq === "Q") d.setUTCMonth(d.getUTCMonth() + n * (freq === "Q" ? 3 : 1));
    else d.setUTCDate(d.getUTCDate() + n * (freq === "W" ? 7 : 1));
    return iso(d.getTime());
  }

  // [date, value] rows on a complete period index, so a period with no value stays a hole. A day
  // with no value is a market holiday, not a hole, and is dropped (econviz's transforms.py).
  function regular(rows, freq) {
    const sorted = rows.slice().sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (freq === "D") return sorted.filter((r) => r[1] !== null);
    const out = [];
    for (const r of sorted) {
      while (out.length) {
        const next = step(out[out.length - 1][0], freq, 1);
        if (next >= r[0]) break;
        out.push([next, null]);
      }
      out.push(r);
    }
    return out;
  }

  // ---------------------------------------------------------------- house formats

  // The number format econviz used, read back from a value and the text it wrote for it:
  // 181000 and "181k" give a scale of 0.001, no decimals and a "k".
  function ruleFrom(examples, transform) {
    let rule = null, plus = false, positive = false;
    for (const { value, display } of examples) {
      const m = /^([+\u2212-]?)([^\d]*)([\d,]+(?:\.(\d+))?)(.*)$/.exec(display || "");
      if (!m || typeof value !== "number") continue;
      const shown = Number(m[3].replace(/,/g, "")), decimals = (m[4] || "").length;
      if (value > 0 && shown > 0) { positive = true; plus = plus || m[1] === "+"; }
      if (rule && (rule.sure || !shown)) continue;
      const scale = [1, 1e-3, 1e-6, 1e-9, 100].find((s) => Math.abs(Math.abs(value) * s - shown) <= 0.5000001 * 10 ** -decimals);
      if (scale === undefined) throw new Error("can't read the number format of " + display);
      rule = { decimals, scale, prefix: m[2], suffix: m[5], sure: shown !== 0 };
    }
    if (!rule) throw new Error("no value to read a number format from");
    // a sign shows on positive values only, so without one the transform decides: changes carry it
    rule.signed = positive ? plus : /change|^ann_pct|^diff$/.test(transform || "");
    return rule;
  }

  const grouped = (v, min, max) =>
    v.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

  // As econviz's fmt_number writes a value: an exact tie rounds to even, a true minus sign, and no
  // sign on zero.
  function fmt(value, rule) {
    if (value === null || value === undefined) return "\u2013";
    const d = rule.decimals, x = value * rule.scale, a = Math.abs(x), k = Math.floor(a * 10 ** d);
    const r = (a * 2 ** (d + 1)) % 2 === 1 ? (k + (k % 2)) / 10 ** d : Number(a.toFixed(d));
    const sign = r === 0 ? "" : x < 0 ? "\u2212" : rule.signed ? "+" : "";
    return sign + rule.prefix + grouped(r, d, d) + rule.suffix;
  }

  // Axis labels: no plus sign, no trailing zeros, and as many decimals as the steps need.
  function ticks(values, rule) {
    const xs = values.map((v) => v * rule.scale);
    let d = 0;
    while (d < 6 && xs.some((x) => Math.abs(x - Number(x.toFixed(d))) > 1e-7 * Math.max(1, Math.abs(x)))) d++;
    return xs.map((x) => {
      const a = Number(Math.abs(x).toFixed(d));
      return a === 0 ? "0" : (x < 0 ? "\u2212" : "") + rule.prefix + grouped(a, 0, d) + rule.suffix;
    });
  }

  // A change in a percent series: basis points where econviz quotes the level to two decimals
  // (interest rates), percentage points otherwise. A change in anything else is a percentage.
  const PCT = { decimals: 1, scale: 1, prefix: "", suffix: "%", signed: false };
  const PP = { decimals: 1, scale: 1, prefix: "", suffix: "pp", signed: true };
  const BP = { decimals: 0, scale: 100, prefix: "", suffix: "bp", signed: true };
  const isPercent = (rule) => rule.suffix === "%";
  const changeRule = (rule) => (!isPercent(rule) ? PCT : rule.decimals >= 2 ? BP : PP);

  // "Oct 2026", "Q3 2026", "21 Nov 2026"
  function period(date, freq) {
    const y = date.slice(0, 4), m = Number(date.slice(5, 7)) - 1;
    if (freq === "Q") return "Q" + (Math.floor(m / 3) + 1) + " " + y;
    if (freq === "M") return MONTHS[m] + " " + y;
    return Number(date.slice(8)) + " " + MONTHS[m] + " " + y;
  }

  // ---------------------------------------------------------------- the reader's own lines

  // The mean of the last n periods, as [date, mean, periods with a value]. It is drawn when at least
  // 80% of them have one, and is then the mean of those. Daily rows hold trading days only, so a
  // daily average counts those.
  function average(rows, n) {
    return rows.map((r, i) => {
      if (i < n - 1) return [r[0], null, 0];
      let sum = 0, have = 0;
      for (let j = i - n + 1; j <= i; j++) if (rows[j][1] !== null) { sum += rows[j][1]; have++; }
      return [r[0], have * 5 >= n * 4 ? sum / have : null, have];
    });
  }

  // "11 of 12 months"
  const coverage = (have, n, freq) => have + " of " + n + " " + UNIT[freq] + "s";

  // Where an average is short of periods, in words: "11 of 12 months, Oct 2025 to Sep 2026".
  function shortfall(rows, n, freq) {
    const runs = [];
    rows.forEach(([date, value, have], i) => {
      if (value === null || have === n) return;
      const run = runs[runs.length - 1];
      if (run && run.end === i - 1 && run.have === have) { run.end = i; run.to = date; } else runs.push({ have, from: date, to: date, end: i });
    });
    const texts = runs.slice(-3).map((r) => coverage(r.have, n, freq) + ", " + period(r.from, freq) + (r.to === r.from ? "" : " to " + period(r.to, freq)));
    if (runs.length > 3) texts.push("and " + (runs.length - 3) + " earlier");
    return texts.join("; ");
  }

  // From a year earlier: 12 months, 4 quarters or 52 weeks back, or for daily series the latest
  // value on or up to a week before the same date.
  function changeOnYear(rows, freq, percent) {
    const change = (now, then) => (percent ? now - then : then > 0 ? 100 * (now / then - 1) : null);
    let j = -1;
    return rows.map((r, i) => {
      let then = null;
      if (freq === "D") {
        const y = Number(r[0].slice(0, 4)) - 1;
        const target = y + r[0].slice(4).replace("02-29", "02-28");
        while (j + 1 < rows.length && rows[j + 1][0] <= target) j++;
        if (j >= 0 && ms(target) - ms(rows[j][0]) <= 7 * DAY) then = rows[j][1];
      } else if (i >= YEAR[freq]) then = rows[i - YEAR[freq]][1];
      return [r[0], r[1] === null || then === null ? null : change(r[1], then)];
    });
  }

  function difference(a, b) {
    const other = new Map(b);
    return a.filter((r) => other.has(r[0]))
      .map((r) => [r[0], r[1] === null || other.get(r[0]) === null ? null : r[1] - other.get(r[0])]);
  }

  // ---------------------------------------------------------------- the package as a chart

  // How econviz drew a series (weight and opacity), from its line's layer in vegalite.json.
  function drawnLine(spec, key) {
    let found = {};
    (function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object") return;
      const mark = node.mark, own = JSON.stringify(node.transform || "").includes(JSON.stringify(JSON.stringify(key)).slice(1, -1));
      if (mark && mark.type === "line" && own) found = mark;
      ["vconcat", "hconcat", "layer"].forEach((k) => walk(node[k]));
    })(spec);
    return { width: Math.max(1, Math.round(found.strokeWidth || 2)), opacity: found.opacity === undefined ? 1 : found.opacity };
  }

  function read(frame, meta, chartspec, spec, csv) {
    const table = parseCsv(csv), values = {}, context = {};
    for (const r of table) {
      const into = r.layer === "series" ? values : context;
      (into[r.key] = into[r.key] || []).push(r);
    }
    const kv = meta.key_values || {};
    const series = meta.series.map((s) => {
      const key = s.series_id + ":" + s.transform;
      if (!values[key]) throw new Error("data.csv has no " + key);
      const known = [...(kv.latest || []), ...(kv.prior || [])].filter((k) => k.key === key);
      const smooth = /(^|_)(ma|avg)(_|$)/.test(s.transform);
      return {
        key, id: s.series_id, name: s.name, color: s.color, freq: s.frequency, shift: s.shift || 0,
        rule: ruleFrom(known, s.transform),
        rows: regular(values[key].map((r) => [r.date, number(r.value)]), s.frequency),
        level: s.transform === "level", smooth, line: drawnLine(spec, key)
      };
    });

    const out = { series, bars: chartspec.chart_type === "bar", averages: [], spans: [], breaks: [], fed: null, zero: false };
    for (const [key, rows] of Object.entries(context)) {
      const [kind, ...rest] = key.split(":");
      if (kind === "zero_line") out.zero = true;
      else if (kind === "long_run_average") out.averages.push({ of: rest.join(":"), name: rows[0].name, value: number(rows[0].value) });
      else if (kind === "distortion") {
        const dates = rows.map((r) => r.date).sort();
        out.spans.push([dates[0], dates[dates.length - 1]]);
      } else if (kind === "break") out.breaks.push({ date: rows[0].date, label: rows[0].label || "Break" });
      else if (kind === "fed_target") {
        const known = (kv.context || []).find((k) => k.key === key);
        const rule = ruleFrom([{ value: known.value, display: known.display.split("\u2013").pop() }], "level");
        // the days it moves are enough to draw a step
        const all = rows.map((r) => [r.date, number(r.value), r.value2 === "" ? number(r.value) : number(r.value2)])
          .sort((a, b) => (a[0] < b[0] ? -1 : 1));
        const steps = all.filter((r, i) => !i || r[1] !== all[i - 1][1] || r[2] !== all[i - 1][2]);
        out.fed = { steps, end: all[all.length - 1][0], rule, name: rows[0].name };
      } else throw new Error("unknown context layer " + key);
    }

    // Where one place shows several charts in turn (the Inflation page), the line to read first is
    // always red and the others black, then grey, whatever house color each series has.
    const first = series.find((s) => s.key.endsWith(":" + frame.getAttribute("data-first")));
    if (first && series.length <= 3) {
      const others = [COLORS.ink, color("plot-grey")];
      series.forEach((s) => { s.color = s === first ? COLORS.red : others.shift(); });
    }
    if (frame.hasAttribute("data-goal")) out.goal = Number(frame.getAttribute("data-goal"));

    const view = ((spec.usermeta || {}).econviz || {}).view;
    if (view && view.ranges && view.ranges.length) {
      out.ranges = view.ranges;
      out.opening = view.ranges.find((r) => r.id === view.opening) || view.ranges[0];
    } else {
      out.ranges = [];
      out.opening = { domain: meta.window.map(ms) };
    }
    out.dates = [...new Set(series.flatMap((s) => s.rows.map((r) => r[0])))].sort();
    out.times = out.dates.map(ms);
    return out;
  }

  // ---------------------------------------------------------------- drawing

  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue("--" + name).trim();
  const COLORS = {
    ink: color("ink"), paper: color("paper"), text: color("plot-text"), grid: color("plot-grid"), axis: color("plot-axis"),
    reference: color("plot-reference"), band: color("plot-band"), zero: color("plot-zero"),
    red: color("plot-red"),
    // for lines a reader adds, in this order, less the colors the chart's own series use
    extra: ["plot-blue", "ink", "plot-violet", "plot-green", "plot-red", "plot-grey"].map(color)
  };
  const FONT = '"Archivo", Arial, sans-serif';

  function rgba(hex, alpha) {
    const n = parseInt(hex.slice(1), 16);
    return "rgba(" + [n >> 16, (n >> 8) & 255, n & 255, alpha].join(",") + ")";
  }

  // The library joins a line over missing points. Its color runs from each point to the next, so
  // the last point before a hole is made clear and the line breaks there.
  function points(rows, hex, isLine) {
    return rows.map(([time, value], i) => {
      if (value === null) return { time };
      const next = rows[i + 1];
      return isLine && next && next[1] === null ? { time, value, color: rgba(hex, 0) } : { time, value };
    });
  }

  // A value with no neighbors has no line to show it, so it gets a dot, as in the static chart.
  function dots(rows, hex) {
    const alone = rows.filter((r, i) => r[1] !== null && !(rows[i - 1] && rows[i - 1][1] !== null) && !(rows[i + 1] && rows[i + 1][1] !== null));
    if (!alone.length) return null;
    let at;
    const renderer = {
      draw(target) {
        target.useMediaCoordinateSpace(({ context: c }) => {
          c.fillStyle = hex;
          for (const [time, value] of alone) {
            const x = at.chart.timeScale().timeToCoordinate(time), y = at.series.priceToCoordinate(value);
            if (x === null || y === null) continue;
            c.beginPath();
            c.arc(x, y, 2.6, 0, 2 * Math.PI);
            c.fill();
          }
        });
      }
    };
    return { attached(p) { at = p; }, paneViews: () => [{ renderer: () => renderer }] };
  }

  // Shading, the Fed band and break markers, under the data. The library spaces points evenly, so
  // a date between two points sits between them in proportion.
  function underlay(plot, main) {
    const at = (date) => {
      const t = ms(date), T = plot.data.times, n = T.length, scale = plot.chart.timeScale();
      const x0 = scale.logicalToCoordinate(0);
      if (n < 2 || x0 === null) return null;
      let lo = 0, hi = n - 1, i;
      if (t <= T[0]) i = 0;
      else if (t >= T[hi]) i = hi;
      else {
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
        i = lo + (t - T[lo]) / (T[hi] - T[lo]);
      }
      return x0 + i * (scale.logicalToCoordinate(1) - x0);
    };
    const renderer = {
      draw(target) {
        target.useMediaCoordinateSpace(({ context: c, mediaSize: size }) => {
          c.fillStyle = rgba(COLORS.band, 0.45);
          for (const [from, to] of plot.data.spans) {
            const a = at(from), b = at(to);
            if (a !== null && b > a) c.fillRect(a, 0, b - a, size.height);
          }
          if (!main) return;
          const fed = plot.state.fed && plot.data.fed, y = (v) => plot.anchor().priceToCoordinate(v);
          if (fed && y(fed.steps[0][1]) !== null) {
            const ends = fed.steps.map((s, i) => at(i + 1 < fed.steps.length ? fed.steps[i + 1][0] : fed.end));
            const low = new Path2D(), high = new Path2D();
            c.fillStyle = rgba(COLORS.band, 0.75);
            fed.steps.forEach(([date, lo, hi], i) => {
              const a = at(date), b = ends[i], top = y(hi), bottom = y(lo);
              c.fillRect(a, top, b - a, bottom - top);
              high.lineTo(a, top); high.lineTo(b, top);
              low.lineTo(a, bottom); low.lineTo(b, bottom);
            });
            c.strokeStyle = COLORS.zero;
            c.lineWidth = 0.75;
            c.stroke(high);
            c.stroke(low);
          }
          c.fillStyle = COLORS.reference;
          c.font = "10.5px " + FONT;
          c.textBaseline = "top";
          for (const b of plot.data.breaks) {
            const x = at(b.date);
            if (x === null) continue;
            c.fillRect(x - 0.5, 0, 1, size.height);
            c.fillText(b.label, x + 4, 3);
          }
        });
      }
    };
    return { paneViews: () => [{ zOrder: () => "bottom", renderer: () => renderer }] };
  }

  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  const OWN = "own"; // an average drawn in its series' color

  class Plot {
    constructor(frame, data, meta) {
      this.frame = frame;
      this.data = data;
      this.solo = frame.hasAttribute("data-solo");
      this.brief = frame.hasAttribute("data-brief"); // the home page: ranges and values only
      this.lines = new Map();   // what is drawn, by key: {api, series, name, color, rule, rows}
      this.panes = new Map();   // extra panes by id
      this.colors = new Map();  // the extra colors in use, by line
      this.state = {
        hidden: new Set(), averages: [], change: false, spread: false,
        fed: !!data.fed && !this.brief, longRun: data.averages.length > 0 && !this.brief
      };
      const taken = new Set(data.series.map((s) => s.color.toUpperCase()));
      this.palette = COLORS.extra.filter((c) => !taken.has(c.toUpperCase()));

      this.box = el("div", "plot");
      this.head = el("div", "plot-head");
      if (!this.solo) {
        this.head.append(el("p", "plot-title", frame.getAttribute("data-title") || meta.title));
        this.box.append(this.head);
      }
      this.legend = el("div", "plot-legend");
      this.canvas = el("div", "plot-canvas");
      this.canvas.setAttribute("role", "img");
      this.canvas.setAttribute("aria-label", (meta.title + ". " + (meta.subtitle || "")).trim());
      this.gaps = el("div", "plot-gaps"); // which averages are short of periods
      this.controls = el("div", "plot-controls");
      // under the chart, only what explains a mark on it; the rest of the footer is in About these numbers
      this.key = el("p", "plot-key", [
        (meta.flags || []).includes("known_gap:shutdown_2025_10") ? "Gap: October 2025 was never published (government shutdown)." : "",
        ...(meta.footer || []).filter((line) => line.startsWith("Shaded: "))].filter(Boolean).join(" "));
      this.box.append(this.legend, this.canvas);
      if (this.brief) return;
      if (this.key.textContent) this.box.append(this.key);
      this.box.append(this.gaps);
      if (this.solo) this.box.append(this.controls);
      else { // in a note the chart comes first and its controls open on request
        const more = el("details", "plot-more");
        more.append(el("summary", "", "Change the range, add averages and more"), this.controls);
        this.box.append(more);
      }
    }

    draw() {
      const { data } = this;
      this.chart = LWC.createChart(this.canvas, {
        autoSize: true,
        layout: {
          background: { color: COLORS.paper }, textColor: COLORS.text, fontFamily: FONT, fontSize: 13, attributionLogo: true,
          panes: { separatorColor: COLORS.axis, separatorHoverColor: rgba(COLORS.band, 0.6) }
        },
        grid: { vertLines: { visible: false }, horzLines: { color: COLORS.grid } },
        crosshair: {
          mode: LWC.CrosshairMode.Normal,
          vertLine: { color: COLORS.zero, labelBackgroundColor: COLORS.ink },
          horzLine: { color: COLORS.zero, labelBackgroundColor: COLORS.ink }
        },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.08 } },
        timeScale: {
          borderColor: COLORS.axis, minBarSpacing: 0.001, fixLeftEdge: true, fixRightEdge: true,
          lockVisibleTimeRangeOnResize: true, allowBoldLabels: false, tickMarkMaxCharacterLength: 11
        },
        localization: { timeFormatter: (t) => period(String(t), data.series[0].freq) },
        handleScroll: { vertTouchDrag: false }, // see gestures()
        handleScale: { axisDoubleClickReset: { time: false, price: true } }
      });
      this.dateTicks(true);
      for (const s of data.series) this.add(s.key, s.name, s.color, s.rule, s.rows, { series: s, bars: data.bars });
      for (const a of data.averages) {
        const owner = this.lines.get(a.of);
        if (owner) a.line = owner.api.createPriceLine({
          price: a.value, color: COLORS.reference, lineWidth: 1, lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: true
        });
      }
      if (data.goal !== undefined) {
        this.anchor().createPriceLine({
          price: data.goal, color: COLORS.reference, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: false
        });
      }
      if (data.zero) this.zeroLine(this.anchor());
      this.chart.panes()[0].attachPrimitive(underlay(this, true));

      this.buildControls();
      this.show(data.opening);
      this.gestures();
      this.setActive(this.solo);
      this.chart.timeScale().subscribeVisibleLogicalRangeChange(() => { this.press(); this.dateTicks(); });
      this.chart.subscribeCrosshairMove((p) => this.values(p));
      window.addEventListener("resize", () => this.values());
      this.values();
    }

    anchor() { return this.lines.get(this.data.series[0].key).api; }

    add(key, name, hex, rule, rows, { series, bars = false, pane = 0, dashed = 0, width, over } = {}) {
      const own = series ? series.line : { width: width || 2, opacity: 1 };
      const kind = bars ? LWC.HistogramSeries : LWC.LineSeries;
      const api = this.chart.addSeries(kind, {
        color: own.opacity < 1 ? rgba(hex, own.opacity) : hex,
        priceLineVisible: false, lastValueVisible: true,
        priceFormat: {
          type: "custom", formatter: (v) => fmt(v, rule), tickmarksFormatter: (vs) => ticks(vs, rule),
          minMove: Math.min(1, 10 ** -rule.decimals / rule.scale)
        },
        ...(bars ? { base: 0 } : {
          lineWidth: own.width, lineStyle: dashed, crosshairMarkerRadius: 4, crosshairMarkerBackgroundColor: hex, crosshairMarkerBorderColor: COLORS.paper
        }),
        ...(pane === 0 ? { autoscaleInfoProvider: (original) => this.fit(original()) } : {})
      }, pane);
      api.setData(points(rows, hex, !bars));
      const lone = bars ? null : dots(rows, hex);
      if (lone) api.attachPrimitive(lone);
      let last = rows.length - 1;
      while (last >= 0 && rows[last][1] === null) last--;
      this.lines.set(key, { api, name, color: hex, opacity: own.opacity, swatch: own.opacity < 1 ? rgba(hex, own.opacity) : hex, rule, rows, last: rows[last] || null, freq: series ? series.freq : null, shift: series ? series.shift : 0, dashed,
      over, have: over && new Map(rows.filter((r) => r[1] !== null && r[2] < over.n).map((r) => [r[0], r[2]])) });
      return api;
    }

    drop(key) {
      const line = this.lines.get(key);
      if (!line) return;
      this.chart.removeSeries(line.api);
      this.lines.delete(key);
    }

    zeroLine(api) {
      api.createPriceLine({ price: 0, color: COLORS.zero, lineWidth: 1, lineStyle: LWC.LineStyle.Solid, axisLabelVisible: false });
    }

    // The price axis takes in the Fed's inflation goal, and the long-run average and the Fed target while they show.
    fit(info) {
      const { data, state } = this;
      if (!info || !info.priceRange) return info;
      let { minValue, maxValue } = info.priceRange;
      const take = (v) => { minValue = Math.min(minValue, v); maxValue = Math.max(maxValue, v); };
      if (state.longRun) data.averages.forEach((a) => { if (!state.hidden.has(a.of)) take(a.value); });
      if (data.goal !== undefined) take(data.goal);
      const range = state.fed && this.chart.timeScale().getVisibleLogicalRange();
      if (range) {
        const n = data.dates.length - 1, clamp = (i) => Math.max(0, Math.min(n, Math.round(i)));
        const from = data.dates[clamp(range.from)], to = data.dates[clamp(range.to)], steps = data.fed.steps;
        steps.forEach((s, i) => {
          if (s[0] <= to && (i + 1 < steps.length ? steps[i + 1][0] : data.fed.end) >= from) { take(s[1]); take(s[2]); }
        });
      }
      return { ...info, priceRange: { minValue, maxValue } };
    }

    // An extra line keeps its color until it goes, and the next one takes the first free color. The
    // first average takes the color of the series it averages, whose own line fades behind it.
    colorFor(key, series) {
      if (!this.colors.has(key)) {
        const used = [...this.colors.values()], palette = series ? [OWN, ...this.palette] : this.palette;
        const count = (c) => used.filter((u) => u === c).length;
        this.colors.set(key, palette.reduce((best, c) => (count(c) < count(best) ? c : best)));
      }
      const c = this.colors.get(key);
      return c === OWN ? series.color : c;
    }

    // Fade the lines being averaged while their averages are drawn.
    fade() {
      for (const s of this.data.series) {
        const line = this.lines.get(s.key), faded = [...this.lines.keys()].some((k) => k.startsWith("average:") && k.endsWith(":" + s.key));
        const opacity = faded ? Math.min(line.opacity, 0.38) : line.opacity;
        line.swatch = opacity < 1 ? rgba(s.color, opacity) : s.color;
        line.api.applyOptions({ color: line.swatch });
      }
    }

    // Bring the drawing in line with the controls. The view stays where the reader left it.
    update() {
      const { data, state } = this;
      const shown = data.series.filter((s) => !state.hidden.has(s.key));
      data.series.forEach((s) => this.lines.get(s.key).api.applyOptions({ visible: !state.hidden.has(s.key) }));
      for (const a of data.averages) if (a.line) a.line.applyOptions({ lineVisible: state.longRun, axisLabelVisible: state.longRun });

      const wanted = new Map();
      for (const { n, freq } of state.averages) {
        const slot = "average:" + freq + n;
        shown.filter((s) => s.freq === freq && !s.smooth).forEach((s) => {
          wanted.set(slot + ":" + s.key, () => this.add(slot + ":" + s.key, s.name + ", " + n + "-" + UNIT[freq] + " average",
            this.colorFor(slot, s), s.rule, average(s.rows, n), {
              dashed: this.colors.get(slot) !== OWN && data.series.indexOf(s) ? LWC.LineStyle.Dashed : 0,
              width: s.line.width, over: { n, freq }
            }));
        });
      }
      const panes = new Map();
      if (state.change) {
        const some = shown.filter((s) => s.level);
        if (some.length) panes.set("change", { title: "Change on year", keys: some.map((s) => "change:" + s.key) });
        some.forEach((s) => wanted.set("change:" + s.key, (pane) => this.add("change:" + s.key, s.name + ", change on year", s.color,
          changeRule(s.rule), changeOnYear(s.rows, s.freq, isPercent(s.rule)), { pane, width: 1 })));
      }
      if (state.spread) {
        const { long, short, name } = this.spread;
        panes.set("spread", { title: name, keys: ["spread"] });
        wanted.set("spread", (pane) => this.add("spread", name, this.colorFor("spread"), changeRule(long.rule),
          difference(long.rows, short.rows), { pane, width: 1 }));
      }

      const own = new Set(data.series.map((s) => s.key));
      for (const key of [...this.lines.keys()]) if (!own.has(key) && !wanted.has(key)) this.drop(key);
      for (const key of [...this.colors.keys()]) if (![...wanted.keys()].some((k) => k === key || k.startsWith(key + ":"))) this.colors.delete(key);
      for (const id of [...this.panes.keys()]) if (!panes.has(id)) this.panes.delete(id);
      const paneOf = new Map();
      for (const [id, p] of panes) p.keys.forEach((k) => paneOf.set(k, id));
      for (const [key, make] of wanted) {
        if (this.lines.has(key)) continue;
        const id = paneOf.get(key);
        if (!id) { make(); continue; }
        const open = this.panes.get(id);
        const api = make(open ? open.paneIndex() : this.chart.panes().length);
        if (!open) this.openPane(id, panes.get(id).title, api);
      }
      this.fade();
      this.frame.style.setProperty("--extra-panes", this.panes.size);
      const short = [...this.lines.values()].filter((l) => l.over && l.have.size);
      this.gaps.replaceChildren(...short.map((l) => el("p", "", l.name + ": averages the periods that have data (" + shortfall(l.rows, l.over.n, l.over.freq) + ").")));
      this.press();
      this.values();
    }

    openPane(id, title, api) {
      const pane = api.getPane();
      this.panes.set(id, pane);
      this.zeroLine(api);
      pane.attachPrimitive(underlay(this, false));
      LWC.createTextWatermark(pane, {
        horzAlign: "left", vertAlign: "top", lines: [{ text: title, color: COLORS.text, fontSize: 11, fontFamily: FONT }]
      });
      this.chart.panes().forEach((p, i) => p.setStretchFactor(i ? 1 : 2.2));
    }

    // ------------------------------------------------------------ the view

    span(domain) {
      const T = this.data.times;
      let from = T.findIndex((t) => t >= domain[0]), to = T.length - 1;
      while (to > 0 && T[to] > domain[1]) to--;
      if (from < 0) from = 0;
      return { from: Math.min(from, to), to };
    }

    show(range) {
      this.chart.panes().forEach((p, i) => this.chart.priceScale("right", i).applyOptions({ autoScale: true }));
      this.chart.timeScale().setVisibleLogicalRange(this.span(range.domain));
      this.press();
    }

    press() {
      const now = this.chart.timeScale().getVisibleLogicalRange();
      for (const { button, range } of this.rangeButtons || []) {
        const want = this.span(range.domain), slack = 0.02 + (want.to - want.from) / 1000;
        const on = !!now && Math.abs(now.from - want.from) < slack && Math.abs(now.to - want.to) < slack;
        button.setAttribute("aria-pressed", String(on));
      }
    }

    // House axis dates: years when three or more are in view, months otherwise, days when closer.
    // The library remembers its labels, so the rule is handed over again when it changes.
    dateTicks(first) {
      const T = this.data.times, r = first ? null : this.chart.timeScale().getVisibleLogicalRange();
      const at = (i) => T[Math.max(0, Math.min(T.length - 1, Math.round(i)))];
      const years = r ? (at(r.to) - at(r.from)) / YEAR_MS >= 2.9 : true;
      if (!first && years === this.years) return;
      this.years = years;
      const type = LWC.TickMarkType;
      this.chart.timeScale().applyOptions({
        tickMarkFormatter: (time, kind) => {
          const date = String(time);
          if (years) return kind === type.Year ? date.slice(0, 4) : "";
          return kind === type.Year || kind === type.Month ? period(date, "M") : period(date, "D");
        }
      });
    }

    zoom(clientX, factor, base) {
      const scale = this.chart.timeScale(), r = base || scale.getVisibleLogicalRange();
      if (!r) return;
      const share = Math.max(0, Math.min(1, (clientX - this.canvas.getBoundingClientRect().left) / scale.width()));
      const last = this.data.times.length - 1, length = Math.max(1, Math.min(last, (r.to - r.from) * factor));
      let from = r.from + share * (r.to - r.from - length);
      from = Math.max(0, Math.min(last - length, from));
      scale.setVisibleLogicalRange({ from, to: from + length });
    }

    gestures() {
      const box = this.canvas;
      // A trackpad pinch: Chrome, Edge and Firefox send it as a wheel with Ctrl held, Safari on a
      // Mac as gesture events. It zooms the chart whether or not the chart has been clicked.
      box.addEventListener("wheel", (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        const delta = Math.max(-25, Math.min(25, e.deltaY * (e.deltaMode ? 16 : 1)));
        this.zoom(e.clientX, Math.exp(delta * 0.01));
      }, { capture: true, passive: false });
      if (!navigator.maxTouchPoints) {
        let base = null;
        box.addEventListener("gesturestart", (e) => { e.preventDefault(); base = this.chart.timeScale().getVisibleLogicalRange(); });
        box.addEventListener("gesturechange", (e) => { e.preventDefault(); if (base && e.scale) this.zoom(e.clientX, 1 / e.scale, base); });
        box.addEventListener("gestureend", (e) => { e.preventDefault(); base = null; });
      }

      // On a touch screen one finger up or down scrolls the page over the plot and rescales over the
      // price axis; the library has one switch for both.
      box.addEventListener("touchstart", (e) => {
        const onPrices = e.touches[0].clientX > box.getBoundingClientRect().left + this.chart.timeScale().width();
        this.chart.applyOptions({ handleScroll: { vertTouchDrag: onPrices } });
      }, { capture: true, passive: true });

      // Double-click (or double-tap) the date axis: back to the opening view. The library resets
      // the price axis itself, but its own date reset knows nothing of econviz's opening range.
      const onDates = (e) => {
        const r = box.getBoundingClientRect(), scale = this.chart.timeScale();
        return e.clientY > r.bottom - scale.height() && e.clientX < r.left + scale.width();
      };
      box.addEventListener("dblclick", (e) => { if (onDates(e)) this.show(this.data.opening); });
      let tap = null;
      box.addEventListener("pointerup", (e) => {
        if (e.pointerType !== "touch") return;
        const near = tap && e.timeStamp - tap.time < 500 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30;
        if (near && onDates(e)) this.show(this.data.opening);
        tap = near ? null : { time: e.timeStamp, x: e.clientX, y: e.clientY };
      });

      if (this.solo) return;
      // Beside text or other charts, scrolling belongs to the page until the reader picks a chart.
      box.addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch") this.setActive(true); }, true);
      this.frame.addEventListener("click", (e) => { if (e.target.closest(".plot-canvas")) this.setActive(true); });
      document.addEventListener("pointerdown", (e) => { if (!this.frame.contains(e.target)) this.setActive(false); }, true);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") this.setActive(false); });
    }

    setActive(on) {
      this.frame.toggleAttribute("data-active", on);
      this.chart.applyOptions({ handleScroll: { mouseWheel: on }, handleScale: { mouseWheel: on } });
    }

    // ------------------------------------------------------------ values and controls

    // The values under the crosshair, or each line's latest.
    values(param) {
      if (!param) { this.legendHeight = 0; this.legend.style.minHeight = ""; }
      const { data, state } = this, time = param && param.time !== undefined && param.point ? String(param.time) : null;
      const freq = data.series[0].freq;
      const visible = [...this.lines].filter(([key]) => !state.hidden.has(key)).map(([, line]) => line)
        .sort((a, b) => (b.swatch === COLORS.red) - (a.swatch === COLORS.red)); // the line to read first
      const latest = visible.reduce((d, l) => (l.last && l.last[0] > d ? l.last[0] : d), "");
      const when = el("span", "plot-when", time ? period(time, freq) : "Latest, " + period(latest, freq));
      const items = visible.map((line) => {
        let value = null, date = time;
        if (time) {
          const point = param.seriesData.get(line.api);
          value = point && point.value !== undefined ? point.value : null;
        } else if (line.last) [date, value] = line.last;
        // its own period, where that isn't the one named: a series drawn shifted, or one that ends sooner
        const f = line.freq || freq, other = line.shift ? step(date || latest, f, -line.shift) : !time && date !== latest ? date : null;
        const notes = [];
        if (other) notes.push(period(other, f));
        if (line.over && line.have.has(date)) notes.push(coverage(line.have.get(date), line.over.n, line.over.freq));
        return this.item(line.swatch, line.name, fmt(value, line.rule) + (notes.length ? " (" + notes.join(", ") + ")" : ""), line.dashed ? "dashed" : "");
      });
      if (state.longRun) {
        for (const a of data.averages.filter((x) => x.line && !state.hidden.has(x.of))) {
          const owner = this.lines.get(a.of);
          items.push(this.item(COLORS.reference, (data.series.length > 1 ? owner.name + ": " : "") + a.name,
            fmt(a.value, owner.rule), "dashed"));
        }
      }
      if (data.goal !== undefined) items.push(this.item(COLORS.reference, "Fed\u2019s goal", data.goal + "%", "dashed"));
      if (state.fed) {
        const day = time || latest;
        const at = data.fed.steps.filter((s) => s[0] <= day).pop();
        const text = !at ? "\u2013" : at[1] === at[2] ? fmt(at[1], data.fed.rule)
          : fmt(at[1], { ...data.fed.rule, suffix: "" }) + "\u2013" + fmt(at[2], data.fed.rule);
        items.push(this.item(COLORS.band, data.fed.name, text, "band"));
      }
      this.legend.replaceChildren(when, ...items);
      // values change width under the crosshair; the rows they took are kept, so the chart below stays put
      const height = this.legend.offsetHeight;
      if (height > (this.legendHeight || 0)) this.legend.style.minHeight = (this.legendHeight = height) + "px";
    }

    item(hex, name, value, kind) {
      const item = el("span", "plot-item"), swatch = el("i", kind);
      swatch.style.setProperty("--swatch", hex);
      item.append(swatch, el("span", "plot-name", name), el("b", "", value));
      return item;
    }

    row(label) {
      const row = el("div", "plot-row");
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", label);
      row.append(el("span", "plot-row-label", label));
      this.controls.append(row);
      return row;
    }

    chip(row, text, on, press) {
      const b = el("button", "chip", text);
      b.type = "button";
      if (on !== null) b.setAttribute("aria-pressed", String(on));
      b.addEventListener("click", () => press(b));
      row.append(b);
      return b;
    }

    toggle(row, text, key) {
      this.chip(row, text, this.state[key], (b) => {
        this.state[key] = !this.state[key];
        b.setAttribute("aria-pressed", String(this.state[key]));
        this.update();
      });
    }

    buildControls() {
      const { data, state } = this;
      const ranges = this.row("Range");
      ranges.classList.add("ranges");
      this.rangeButtons = data.ranges.map((range) => ({ range, button: this.chip(ranges, range.label, false, () => this.show(range)) }));
      if (this.brief) {
        ranges.firstChild.remove();
        this.head.append(ranges);
        return;
      }
      this.chip(ranges, "Reset", null, () => this.show(data.opening));

      if (data.series.length > 1) {
        const row = this.row("Show"), chips = [];
        const sync = () => chips.forEach(([b, s]) => {
          const on = !state.hidden.has(s.key);
          b.setAttribute("aria-pressed", String(on));
          b.disabled = on && state.hidden.size === data.series.length - 1; // one series always shows
        });
        for (const s of data.series) {
          chips.push([this.chip(row, s.name, true, () => {
            if (state.hidden.has(s.key)) state.hidden.delete(s.key); else state.hidden.add(s.key);
            sync();
            this.update();
          }), s]);
        }
      }

      const freqs = [...new Set(data.series.filter((s) => !s.smooth && PRESETS[s.freq]).map((s) => s.freq))];
      for (const freq of freqs) this.averageRow(freq, freqs.length > 1);

      const long = (id) => data.series.find((s) => s.id === id && s.level);
      const pair = SPREADS.map(([a, b]) => [long(a), long(b)]).find(([a, b]) => a && b);
      if (pair) this.spread = { long: pair[0], short: pair[1], name: pair[0].name + " minus " + pair[1].name };
      const change = data.series.some((s) => s.level);
      if (change || pair || data.fed || data.averages.length) {
        const row = this.row("Views");
        if (change) this.toggle(row, "Change on year", "change");
        if (pair) this.toggle(row, this.spread.name, "spread");
        if (data.fed) this.toggle(row, "Fed target", "fed");
        if (data.averages.length) this.toggle(row, "Long-run average", "longRun");
      }

      if (this.solo) return; // the chart's page explains the gestures in About these numbers
      const help = el("p", "plot-help");
      help.append(
        el("span", "for-mouse until-active", "Click the chart first: until then, scrolling moves the page. "), el("span", "for-touch until-active", "Tap the chart first: until then, swiping moves the page. "),
        el("span", "for-mouse", "Scroll up or down to zoom, sideways to move, or drag the chart. Drag an axis to rescale it; double-click it to reset."),
        el("span", "for-touch", "Pinch to zoom, drag sideways to move, press and hold for values. Drag an axis to rescale it; double-tap it to reset."));
      this.controls.append(help);
    }

    averageRow(freq, several) {
      const { data, state } = this;
      const row = this.row(several ? "Average, " + UNIT[freq] + "s" : "Average"), chips = el("span", "plot-chips");
      const most = Math.max(...data.series.filter((s) => s.freq === freq && !s.smooth).map((s) => s.rows.filter((r) => r[1] !== null).length));
      const has = (n) => state.averages.some((a) => a.freq === freq && a.n === n);
      const none = this.chip(row, "None", true, () => {
        state.averages = state.averages.filter((a) => a.freq !== freq);
        render();
        this.update();
      });
      const render = () => {
        none.setAttribute("aria-pressed", String(!state.averages.some((a) => a.freq === freq)));
        const focused = chips.contains(document.activeElement) ? document.activeElement.textContent : null;
        chips.replaceChildren();
        const lengths = new Set([...PRESETS[freq], ...state.averages.filter((a) => a.freq === freq).map((a) => a.n)]);
        [...lengths].sort((a, b) => a - b).forEach((n) => {
          const b = this.chip(chips, n + "-" + UNIT[freq], has(n), () => {
            state.averages = has(n) ? state.averages.filter((a) => !(a.freq === freq && a.n === n)) : [...state.averages, { freq, n }];
            render();
            this.update();
          });
          if (b.textContent === focused) b.focus();
        });
      };
      const form = el("form", "plot-custom"), input = el("input");
      input.type = "number";
      input.inputMode = "numeric";
      input.min = 2;
      input.max = most;
      input.step = 1;
      input.required = true;
      input.placeholder = PLURAL[freq];
      input.setAttribute("aria-label", "Average over how many " + PLURAL[freq].toLowerCase());
      const add = el("button", "chip", "Add");
      form.append(input, add);
      form.addEventListener("submit", (e) => { // the browser has checked the number by now
        e.preventDefault();
        const n = Number(input.value);
        input.value = "";
        if (has(n)) return;
        state.averages = [...state.averages, { freq, n }];
        render();
        this.update();
      });
      render();
      row.append(chips, form);
    }
  }

  // ---------------------------------------------------------------- start

  function get(url, as) {
    return fetch(url, { credentials: "same-origin" }).then((r) => {
      if (!r.ok) throw new Error(url + ": " + r.status);
      return r[as]();
    });
  }

  async function start(frame) {
    const base = frame.getAttribute("data-live");
    const [meta, chartspec, spec, csv] = await Promise.all([
      get(base + "metadata.json", "json"), get(base + "chartspec.json", "json"), get(base + "vegalite.json", "json"), get(base + "data.csv", "text"),
      document.fonts && document.fonts.load ? document.fonts.load('13px "Archivo"') : null
    ]);
    const plot = new Plot(frame, read(frame, meta, chartspec, spec, csv), meta);
    frame.append(plot.box);
    try {
      plot.draw();
    } catch (err) {
      plot.box.remove();
      if (plot.chart) plot.chart.remove();
      throw err;
    }
    frame.econPlot = plot; // for tests/test_live.py
  }

  function begin(frame) {
    if (frame.hasAttribute("data-live-state")) return;
    frame.setAttribute("data-live-state", "drawing"); // site.css holds the drawn chart's height from here
    start(frame).then(() => {
      frame.setAttribute("data-live-state", "drawn");
    }, (err) => {
      frame.setAttribute("data-live-state", "static");
      if (window.console) console.warn("Chart kept static:", err && err.message ? err.message : err);
    });
  }
  // a chart in a hidden panel has no size to draw at; it starts when the panel first shows (site.js)
  frames.forEach((frame) => { if (!frame.closest("[hidden]")) begin(frame); });
  document.addEventListener("econ:show", (e) => e.target.querySelectorAll(".exhibit-frame[data-live]").forEach(begin));
})();
