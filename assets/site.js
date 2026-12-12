// Chart index filters: a text search and one-indicator chips. Without JavaScript every chart
// is listed and the filters stay hidden.
(function () {
  var grid = document.getElementById("chart-grid");
  var filters = document.querySelector(".filters");
  if (!grid || !filters) return;
  filters.hidden = false;

  var input = document.getElementById("chart-search");
  var chips = Array.prototype.slice.call(filters.querySelectorAll(".chip"));
  var cards = Array.prototype.slice.call(grid.querySelectorAll(".card"));
  var none = document.getElementById("no-match");
  var series = "";

  var params = new URLSearchParams(window.location.search);
  if (params.get("series")) series = params.get("series");
  if (params.get("q")) input.value = params.get("q");

  function apply() {
    var q = input.value.trim().toLowerCase();
    var shown = 0;
    cards.forEach(function (card) {
      var okSeries = !series || (" " + card.dataset.series + " ").indexOf(" " + series + " ") !== -1;
      var okText = !q || card.dataset.text.indexOf(q) !== -1;
      card.hidden = !(okSeries && okText);
      if (!card.hidden) shown++;
    });
    chips.forEach(function (chip) {
      chip.setAttribute("aria-pressed", String(chip.dataset.series === series));
    });
    none.hidden = shown !== 0;
    var url = new URL(window.location.href);
    if (series) url.searchParams.set("series", series); else url.searchParams.delete("series");
    if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  }

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () { series = chip.dataset.series; apply(); });
  });
  input.addEventListener("input", apply);
  apply();
})();
