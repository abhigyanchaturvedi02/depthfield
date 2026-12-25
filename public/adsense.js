/* AdSense switch for Depthfield.
   Leave ADSENSE_CLIENT empty until AdSense approves the site. While it's empty,
   this file does nothing: no Google code loads and no ad space appears. */
(function () {
  var ADSENSE_CLIENT = "ca-pub-1842409043275755"; // like "ca-pub-1234567890123456"
  var SLOTS = { main: "" }; // slot IDs from AdSense, Ads, By ad unit
  if (!/^ca-pub-\d{10,20}$/.test(ADSENSE_CLIENT)) return;
  document.documentElement.classList.add("ads-on");
  var tag = document.createElement("script");
  tag.async = true;
  tag.crossOrigin = "anonymous";
  tag.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + ADSENSE_CLIENT;
  document.head.appendChild(tag);
  function fill() {
    document.querySelectorAll(".ad-slot[data-slot]").forEach(function (box) {
      var id = SLOTS[box.getAttribute("data-slot")];
      if (!id || box.firstChild) return;
      var ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", ADSENSE_CLIENT);
      ins.setAttribute("data-ad-slot", id);
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      box.hidden = false;
      box.appendChild(ins);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* a blocker stopped it */ }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fill);
  else fill();
})();
