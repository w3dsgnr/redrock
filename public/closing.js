// The closing view is separate from the reversible turn in the slides.
// Render only as the scene enters the viewport. Still mode uses the same pose.
(() => {
  const view = document.querySelector(".footer-prism");
  const canvas = view.querySelector("canvas");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  let visible = false, frame, render, loading, failed = false, last = -1;
  function draw() {
    frame = 0;
    if (failed || !render || !visible || !motion.matches) return;
    const rect = view.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (innerHeight - rect.top) / (rect.height + innerHeight * .17)));
    if (Math.abs(t - last) < .0001) return;
    last = t;
    try {
      render(.092 + .068 * t * t * (3 - 2 * t));
      canvas.hidden = false;
    } catch {
      canvas.hidden = failed = true;
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function connect() {
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    if (!motion.matches || failed) {
      canvas.hidden = true;
      last = -1;
      return;
    }
    if (!visible) return;
    window.addEventListener("scroll", schedule, {passive:true});
    window.addEventListener("resize", schedule);
    if (!loading) {
      loading = import("./prism.js").then(({createPrism}) => {
        render = createPrism(canvas, {dusk:true});
        schedule();
      }).catch(() => { failed = true; });
    } else schedule();
  }
  if (!("IntersectionObserver" in window)) return;
  canvas.addEventListener("webglcontextlost", () => {
    canvas.hidden = failed = true;
    connect();
  });
  motion.addEventListener("change", connect);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    connect();
  }, {rootMargin:"120px 0px"}).observe(view);
})();

// The ink plate remains unchanged. Move a band of ordered dither through
// the highlights as the reader moves from the sample to their own draft.
(() => {
  const field = document.querySelector(".dither-stage");
  const canvas = field.querySelector("canvas");
  const image = field.querySelector("img");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  const ctx = canvas.getContext("2d");
  if (!ctx || !("IntersectionObserver" in window)) return;
  let visible = false, frame = 0, stamp = -1, plate, dots;
  function prepare() {
    const n = canvas.width = canvas.height = 384;
    ctx.drawImage(image, 0, 0, n, n);
    const source = ctx.getImageData(0, 0, n, n).data;
    const order = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
    plate = ctx.createImageData(n, n);
    const values = [];
    for (let y=0; y<n; y++) {
      const phase = 0.065 * Math.sin(y / 39);
      for (let x=0; x<n; x++) {
        const i = (y*n + x)*4;
        const light = source[i]/255;
        if (light < .03) continue;
        const cutoff = (order[(y%4)*4 + x%4] + .5)/16;
        values.push(i, light, cutoff, (x - y * .55) / n + phase);
      }
    }
    dots = new Float32Array(values);
  }
  function print() {
    frame = 0;
    // A partial WebP already has dimensions but would cache a blank plate.
    if (!visible || !motion.matches || !image.complete || !image.naturalWidth) return;
    if (!plate) prepare();
    const r = field.getBoundingClientRect();
    const distance = Math.max(0, Math.min(1, (innerHeight - r.top)/(innerHeight + r.height)));
    const step = Math.round(distance * 260);
    if (step === stamp) return;
    stamp = step;
    const at = step / 260 * 1.68 - .6;
    const pixels = plate.data;
    for (let j=0; j<dots.length; j+=4) {
      const i = dots[j], l = dots[j+1];
      const d = (dots[j+3] - at) * 3.6;
      const band = Math.max(0, 1 - d*d);
      const lit = l * (.84 + 1.8 * band) - dots[j+2];
      const a = Math.min(1, Math.max(0, lit * 7 + .45));
      pixels[i] = 206 + band*48;
      pixels[i+1] = 223 - band*38;
      pixels[i+2] = 255 - band*108;
      pixels[i+3] = a * (34 + 155 * band);
    }
    ctx.putImageData(plate, 0, 0);
    canvas.hidden = false;
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(print);
  }
  function sync() {
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    if (!motion.matches) canvas.hidden = true;
    if (!visible || !motion.matches) { stamp = -1; return; }
    window.addEventListener("scroll", schedule, {passive:true});
    window.addEventListener("resize", schedule);
    schedule();
  }
  image.addEventListener("load", sync);
  motion.addEventListener("change", sync);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(field);
})();
