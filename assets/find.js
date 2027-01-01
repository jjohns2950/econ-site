// The search box for PCE components. The list (inflation/pce/search.json) loads when the reader first
// uses the box. It looks through the bureau's names and everyday ones (sitegen/everyday.py).
(function () {
  "use strict";
  const box = document.querySelector(".find");
  if (!box || !window.fetch) return;
  const input = box.querySelector("input"), list = box.querySelector("ul"), MOST = 6;
  let index = null, loading = null, failed = false, hits = [], on = 0;

  const singular = (w) => (w.length > 3 ? w.replace(/ies$/, "y").replace(/([^s])s$/, "$1") : w);
  const split = (text) => text.toLowerCase().replace(/['\u2019]/g, "").split(/[^a-z0-9]+/).filter(Boolean).map(singular);

  function load() {
    if (loading) return;
    loading = fetch(box.dataset.index).then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then((rows) => {
      index = rows.map((row) => ({ row, name: split(row.name), words: row.words.map((w) => [w, split(w)]) }));
    }).catch(() => { failed = true; }).then(paint);
  }

  // How well these words fit: the whole name, then whole words, then beginnings of words.
  function fit(asked, words, scores) {
    if (words.join(" ") === asked.join(" ")) return scores[0];
    const first = words[0].startsWith(asked[0]) ? 8 : 0;
    if (asked.every((a) => words.includes(a))) return scores[1] + first;
    return asked.every((a) => words.some((w) => w.startsWith(a))) ? scores[2] + first : 0;
  }

  function search(text) {
    const asked = split(text);
    if (!asked.length || !index) return [];
    const found = [];
    for (const { row, name, words } of index) {
      let score = fit(asked, name, [110, 70, 45]), said = "";
      for (const [word, parts] of words) {
        const s = fit(asked, parts, [100, 60, 50]);
        if (s > score) { score = s; said = word; }
      }
      // of two equal matches, the one people spend more on comes first
      if (score) found.push({ row, said, score: score + Math.min(9, Math.max(0, row.share)) / 2 });
    }
    return found.sort((a, b) => b.score - a.score).slice(0, MOST);
  }

  function el(tag, text, className) {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    if (className) e.className = className;
    return e;
  }

  function option(hit, i) {
    const li = el("li"), what = el("span"), rate = el("span", hit.row.rate, "found-rate");
    what.append(el("strong", hit.row.name), el("small", hit.said ? "Matches \u201c" + hit.said + "\u201d" : "In " + hit.row.in));
    rate.append(el("small", "12 months"));
    li.append(what, rate);
    li.id = "found-" + i;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === on));
    li.addEventListener("click", () => go(i));
    return li;
  }

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function paint() {
    const text = input.value.trim();
    if (!text || document.activeElement !== input) return close();
    hits = search(text);
    on = Math.min(on, Math.max(0, hits.length - 1));
    if (hits.length) list.replaceChildren(...hits.map(option));
    else {
      const none = el("li", failed ? "The search list did not load. Reload the page to try again."
        : !index ? "Loading the list" : "No component matches \u201c" + text + "\u201d. Try a broader word, such as food or travel.", "found-none");
      none.setAttribute("role", "option");
      none.setAttribute("aria-disabled", "true");
      list.replaceChildren(none);
    }
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (hits.length) input.setAttribute("aria-activedescendant", "found-" + on);
    else input.removeAttribute("aria-activedescendant");
  }

  function go(i) {
    if (hits[i]) location.assign(box.dataset.pce + hits[i].row.to);
  }

  input.addEventListener("focus", () => { load(); paint(); });
  input.addEventListener("input", () => { load(); on = 0; paint(); });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!hits.length || list.hidden) return;
      e.preventDefault();
      on = (on + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      paint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!list.hidden) go(on);
    } else if (e.key === "Escape") close();
  });
  list.addEventListener("pointerdown", (e) => e.preventDefault()); // a click keeps the box in use
  box.hidden = false;
})();
