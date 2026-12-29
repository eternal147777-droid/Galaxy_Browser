(() => {
  "use strict";

  // The actual GalaxyPiB source is kept as a separate, unchanged file.
  // Inject it into the page's MAIN world as early as the document allows.
  const inject = () => {
    if (document.getElementById("galaxypib-original-loader")) return;
    const script = document.createElement("script");
    script.id = "galaxypib-original-loader";
    script.src = chrome.runtime.getURL("galaxypib.js");
    script.async = false;
    (document.documentElement || document).appendChild(script);
    script.addEventListener("load", () => script.remove(), { once: true });
    script.addEventListener("error", () => {
      console.error("[GalaxyPiB] Could not load galaxypib.js. Add the original source file to the extension folder.");
      script.remove();
    }, { once: true });
  };

  inject();
})();
