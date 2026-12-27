// The English pages arrive already written. Somebody who reads French would see English for a
// moment before the app takes over: the page stays blank for them until then, or 4 seconds.
(() => {
  const root = document.documentElement;
  if (root.lang === "fr") return;
  try {
    const wanted = localStorage.getItem("proofcore.locale") || navigator.language;
    if (!/^fr/i.test(wanted)) return;
    root.dataset.wait = "language";
    setTimeout(() => delete root.dataset.wait, 4000);
  } catch {
    // Private mode: the English page stays visible.
  }
})();
