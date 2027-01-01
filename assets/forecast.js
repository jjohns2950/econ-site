// The site is rebuilt only when something changes, so the page itself notices that a release
// date has gone by: from 8:30 on that day in New York it shows the "not added yet" note.
(function () {
  var note = document.querySelector(".fc-note[data-release]");
  if (!note) return;
  var parts = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
  }).formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
  var now = parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
  if (now >= note.dataset.release + "T08:30") note.hidden = false;
})();

// The specification is closed until it is opened. A link to one of its sections or references, from here or
// from another site, opens it first; not every browser does that by itself.
(function () {
  var full = document.querySelector(".spec-full");
  if (!full) return;
  function reveal() {
    var el = document.getElementById(location.hash.slice(1));
    if (!el || full.open || !full.contains(el)) return;
    full.open = true;
    el.scrollIntoView();
  }
  addEventListener("hashchange", reveal);
  reveal();
})();
