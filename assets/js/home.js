/* Mika Be portfolio: lightweight homepage scroll progress bar + one-shot 3D paper-craft edge reveals.
   Zero per-frame layout reads: scroll progress runs on MB.loop (GPU scaleX only), and edge reveals fire
   once via IntersectionObserver and settle into flat GPU-composited transforms. */
(function () {
  "use strict";
  var MB = window.MB;
  if (!MB) return;

  var doc = document;
  var progBar = MB.$(".nav-progress i");

  if (progBar) {
    var docEl = doc.documentElement;
    var maxScroll = 1;
    var lastProgress = -1;

    function measureScroll() {
      maxScroll = Math.max(1, docEl.scrollHeight - (MB.vh || window.innerHeight || 1));
    }

    function tickProgress() {
      var p = MB.clamp((MB.scrollY || 0) / maxScroll, 0, 1);
      if (Math.abs(p - lastProgress) < 0.0008) return;
      lastProgress = p;
      progBar.style.transform = "scaleX(" + p.toFixed(4) + ")";
    }

    measureScroll();
    MB.onLayout(measureScroll);
    MB.loop.add(tickProgress);
  }

  var crafts = MB.$$("[data-craft]");
  var tabs = MB.$$("[data-craft-tab]");
  if (!crafts.length && !tabs.length) return;

  function revealCraft(el) {
    el.classList.add("craft-in");
  }

  if (MB.reduced() || !("IntersectionObserver" in window)) {
    crafts.forEach(revealCraft);
    tabs.forEach(revealCraft);
    return;
  }

  var vh = MB.vh || window.innerHeight || 900;
  var pendingCrafts = [];
  crafts.forEach(function (el) {
    if (el.getBoundingClientRect().top < vh * 1.02) {
      revealCraft(el);
    } else {
      pendingCrafts.push(el);
    }
  });

  if (pendingCrafts.length) {
    var craftIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting && entry.boundingClientRect.top >= vh) return;
        revealCraft(entry.target);
        craftIO.unobserve(entry.target);
      });
    }, { threshold: 0.05, rootMargin: "40px 0px -3% 0px" });

    pendingCrafts.forEach(function (el) {
      craftIO.observe(el);
    });
  }

  /* Observe each section for its edge index tab so off-screen tab transforms don't clip themselves. */
  var pendingTabs = [];
  tabs.forEach(function (tab) {
    var room = tab.parentElement;
    if (!room) return;
    if (room.getBoundingClientRect().top < vh * 0.96) {
      revealCraft(tab);
    } else {
      pendingTabs.push({ room: room, tab: tab });
    }
  });

  if (pendingTabs.length) {
    var tabIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting && entry.boundingClientRect.top >= vh) return;
        var item = pendingTabs.find(function (p) { return p.room === entry.target; });
        if (item) revealCraft(item.tab);
        tabIO.unobserve(entry.target);
      });
    }, { threshold: 0.04, rootMargin: "0px 0px -4% 0px" });

    pendingTabs.forEach(function (item) {
      tabIO.observe(item.room);
    });
  }
})();
