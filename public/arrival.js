// One short entrance. Count first-screen milestones, never hold navigation
// for the gallery, inquiry endpoint, WebGL context or a slow dependency.
(() => {
  const sheet = document.querySelector(".arrival");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches || location.hash || scrollY || document.hidden ||
      performance.getEntriesByType("navigation")[0]?.type === "back_forward" ||
      performance.getEntriesByName("first-contentful-paint").length) return;
  const number = sheet.querySelector("span");
  const bar = sheet.querySelector("i");
  const abort = new AbortController();
  const opened = performance.now();
  let last = opened;
  let frame, exit, progress = 0, goal = 0;
  sheet.hidden = false;
  function close() {
    sheet.hidden = true;
    exit?.kill();
    cancelAnimationFrame(frame);
    clearTimeout(stop);
    abort.abort();
  }
  const stop = setTimeout(close, 1800);
  const listen = {signal:abort.signal, passive:true, once:true};
  for (const event of ["scroll", "wheel", "pointerdown", "keydown", "focusin", "pagehide"]) {
    window.addEventListener(event, close, listen);
  }
  motion.addEventListener("change", close, listen);
  document.addEventListener("visibilitychange", close, listen);

  function show(now) {
    // Smooth short cache hits as well as milestones that resolve in batches.
    progress = Math.min(goal, progress + Math.min(65, Math.max(0, now-last)) / 6.5);
    last=now;
    number.textContent = String(Math.floor(progress)).padStart(2, "0");
    bar.style.transform = "scaleX(" + progress/100 + ")";
    if (progress < 100) {
      frame = requestAnimationFrame(show);
    } else if (window.gsap && now-opened < 1570) {
      const duration = Math.min(.48, (1760 - (now-opened)) / 1000);
      sheet.dispatchEvent(new CustomEvent("arrival-exit", {detail:duration}));
      exit = gsap.to(sheet, { yPercent:-100, duration, ease:"power3.inOut", onComplete:close });
    } else close();
  }
  function measure() {
    const jobs = [
      document.fonts.load("400 16px Inter"),
      new Promise(done => {
        const mist = document.querySelector(".mist");
        if (mist.dataset.ready || document.readyState === "complete") done();
        else {
          mist.addEventListener("painted", done, listen);
          window.addEventListener("load", done, listen);
        }
      })
    ];
    goal = 20;
    const advance = () => { goal += 40; };
    for (const job of jobs) job.then(advance, advance);
  }
  frame = requestAnimationFrame(show);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", measure, listen);
  else measure();
})();
