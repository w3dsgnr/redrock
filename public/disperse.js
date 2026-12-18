// The glassy horizon is the stationary edge. Only material that has crossed
// that edge is replaced by pixels. All coordinates come from the scroll pose.
(() => {
  const graph = document.querySelector(".process-scene");
  if (!graph || !window.gsap || !window.ScrollTrigger || !window.ResizeObserver ||
      !CSS.supports("clip-path", "inset(1px)")) return;
  const story = graph.nextElementSibling;
  const cards = [...story.children];
  const colors = ["78,156,255", "255,131,94", "255,180,90"];
  const trail = 100;
  const pad = 18;

  // Sample the plate, including its dark substrate, perimeter and real
  // line breaks. The live, selectable DOM stays intact below the cut.
  function sample(card, index) {
    const rect = card.getBoundingClientRect();
    const sheet = document.createElement("canvas");
    const w = sheet.width = card.offsetWidth, h = sheet.height = card.offsetHeight;
    const ctx = sheet.getContext("2d", {willReadFrequently:true});
    const style = getComputedStyle(card);
    const radius = parseFloat(style.borderRadius);
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, radius);
    ctx.clip();
    ctx.fillStyle = style.backgroundColor;
    ctx.fill();
    ctx.drawImage(card.querySelector(".halftone"), 0, 0, w, h);
    ctx.strokeStyle = "#999";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#dedede";
    ctx.font = "13px " + style.fontFamily;
    ctx.fillText("0" + (index + 1), parseFloat(style.paddingLeft), parseFloat(style.paddingTop) + 10);
    const range = document.createRange();
    for (const el of card.querySelectorAll("h3,p")) {
      const css = getComputedStyle(el);
      ctx.font = css.fontWeight + " " + css.fontSize + " " + css.fontFamily;
      ctx.fillStyle = css.color;
      ctx.letterSpacing = css.letterSpacing;
      const text = el.firstChild;
      for (const match of text.data.matchAll(/\S+/g)) {
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        const box = range.getBoundingClientRect();
        ctx.fillText(match[0], box.left - rect.left, box.top + box.height / 2 - rect.top);
      }
    }
    const pixels = ctx.getImageData(0, 0, w, h).data;
    // The same locations, speeds and lifetimes in either direction.
    let seed = 907 + index;
    const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
    const rows = [];
    for (let y = 1; y < h; y += 3) {
      const grains = [];
      for (let x = 1; x < w; x += 3) {
        const at = (y * w + x) * 4;
        if (!pixels[at + 3]) continue;
        const light = Math.max(pixels[at], pixels[at+1], pixels[at+2]) / 255;
        const drift = Math.sin(x * .039 + y * .025) * 12 + (random() - .5) * 53;
        grains.push({x, light, drift, life:random(), speed:.6 + random() * .86, size:random()});
      }
      rows.push({y, grains});
    }
    return {rows, w, h, radius};
  }

  // Bake one paused GSAP timeline into a lookup table. A row is initially a
  // tight matrix, then detaches and disperses. No per-particle running tweens.
  function profile() {
    const row = {spread:0, opacity:1, size:1, density:1, heat:1};
    const tl = gsap.timeline({paused:true})
      .to(row, {heat:0, duration:12, ease:"power2.out"}, 0)
      .to(row, {spread:1, duration:trail, ease:"power1.inOut"}, 0)
      .to(row, {size:.4, duration:trail, ease:"sine.out"}, 0)
      .to(row, {density:.05, duration:trail-6, ease:"power1.out"}, 6)
      .to(row, {opacity:0, duration:trail-2, ease:"sine.out"}, 2);
    const result = Array.from({length:trail + 1}, (_, t) => {
      tl.time(t);
      return { ...row };
    });
    tl.kill();
    return result;
  }

  // An independent layer spanning the entire seam. While the reader pauses,
  // only these motes move; the card, breakup pattern and chart stay fixed.
  function makeCurrent() {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    canvas.className = "card-current";
    canvas.setAttribute("aria-hidden", "true");
    graph.append(canvas);
    // Jitter within evenly spaced lanes so both ends stay alive. Stagger
    // neighbouring phases to avoid a travelling wave across the card.
    let motes = [];
    function distribute(count) {
      return Array.from({length:count}, (_, i) => {
        const lane = (i + .2 + Math.random() * .6) / count;
        const arch = 4 * lane * (1 - lane);
        return {
          lane, arch,
          phase: (i * .61803398875) % 1,
          period: 1.85 + Math.random() * 1.15,
          bend: Math.random() * Math.PI * 2,
          size: .8 + Math.random() * 1.05,
          gain: .29 + Math.random() * .46
        };
      });
    }
    let w, h, timer, ink, start, lastPaint;

    function rise(time) {
      if (time - lastPaint < 1 / 32) return;
      lastPaint = time;
      const t = time - start;
      ctx.clearRect(0, 0, w, h);
      for (const m of motes) {
        const age = (t / m.period + m.phase) % 1;
        const drift = 6*Math.sin(1.65*t - 5*age + 12*m.lane) + 5*Math.sin(m.bend + 4*age);
        const x = w*m.lane + age*drift*Math.min(1, 3*m.arch);
        // Let the plume follow the rising arc, leaving its labels clear.
        const y = h*(1 - age*(.46 + .54*m.arch));
        const size = m.size*(1 - .32*age);
        ctx.fillStyle = m.bend < 2.2 ? ink : "#f0f6ff";
        ctx.globalAlpha = m.gain * Math.sin(Math.PI * age);
        ctx.fillRect(x-size/2, y-size/2, size, size*1.25);
      }
    }
    function stop() {
      clearTimeout(timer);
      gsap.ticker.remove(rise);
      canvas.classList.remove("flowing");
    }
    function settle(index) {
      stop();
      if (index < 0 || document.hidden) return;
      timer = setTimeout(() => {
        ink = "rgb("+colors[index]+")";
        start = gsap.ticker.time;
        lastPaint = -1;
        rise(start);
        canvas.classList.add("flowing");
        gsap.ticker.add(rise);
      }, 230);
    }
    function resize(scale) {
      stop();
      w = graph.clientWidth;
      const count = Math.ceil(w / 2);
      if (motes.length !== count) motes = distribute(count);
      h = graph.clientHeight * .56;
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      ctx.setTransform(scale,0,0,scale,0,0);
    }
    return {resize, settle, stop, destroy() { stop(); canvas.remove(); }};
  }

  gsap.registerPlugin(ScrollTrigger);
  const media = gsap.matchMedia();
  media.add("(max-width:899px) and (min-height:490px) and (prefers-reduced-motion:no-preference)", () => {
    const dust = document.createElement("canvas");
    const ctx = dust.getContext("2d", {willReadFrequently:true});
    if (!ctx || !ctx.roundRect) return;
    dust.className = "card-dust";
    dust.setAttribute("aria-hidden", "true");
    dust.hidden = true;
    graph.append(dust);
    graph.classList.add("has-dust");
    const current = makeCurrent();
    const states = profile();
    const plates = [];
    let last = null, frame = 0, visible = false;

    function scatter(plate, cut, color) {
      const {w,h,radius,rows} = plate;
      const lineY = trail;
      const alpha = Math.min(1, cut / 9, (h - cut) / 10);
      if (alpha > 0) {
        const corner = Math.max(0, radius - Math.min(cut, h - cut));
        const start = radius - Math.sqrt(radius * radius - corner * corner);
        const band = ctx.createLinearGradient(0,lineY-20,0,lineY+16);
        band.addColorStop(0,"rgba("+color+",0)");
        band.addColorStop(.43,"rgba("+color+",.44)");
        band.addColorStop(.55,"rgba("+color+",.82)");
        band.addColorStop(.63,"rgba("+color+",.26)");
        band.addColorStop(1,"rgba("+color+",0)");
        ctx.globalAlpha = alpha;
        ctx.fillStyle = band;
        ctx.fillRect(start,lineY-20,w-2*start,36);
        ctx.fillStyle = "#fff";
        ctx.shadowColor = "rgb("+color+")";
        ctx.shadowBlur = 9;
        ctx.fillRect(start,lineY-.85,w-2*start,1.7);
        ctx.shadowBlur = 0;
      }
      const ink = "rgb("+color+")";
      for (const {y,grains} of rows) {
        const depth = cut - y;
        if (depth > trail) continue;
        if (depth < -3) break;
        const state = states[Math.max(0, Math.round(depth))];
        for (const g of grains) {
          if (g.life > state.density + g.light * .17) continue;
          const dx = state.spread * g.drift;
          const dy = depth * (1 + (g.speed - 1) * Math.min(1, Math.abs(depth)/22));
          const size = (.7 + 1.05*g.size + 1.05*g.light + state.heat * g.life * 2.4) * state.size;
          ctx.fillStyle = state.heat > g.life * .72 || g.light > .5 || g.size > .83 ? "#f5f8ff" : ink;
          ctx.globalAlpha = state.opacity * Math.min(1,.32 + .38 * g.size + .63 * g.light + .54 * state.heat);
          ctx.fillRect(g.x+dx-size/2,lineY-dy-size/2,size,size);
          if (state.heat > .2 && g.size > .6) {
            ctx.globalAlpha *= .38;
            ctx.fillRect(g.x-1,lineY-dy-4*g.life,1.6,4+g.life*6);
          }
        }
      }
    }

    function draw() {
      frame = 0;
      const edge = graph.getBoundingClientRect().bottom;
      const boxes = cards.map(card => card.getBoundingClientRect());
      const key = edge - boxes[0].top;
      if (key === last) return;
      last = key;
      ctx.clearRect(-pad, 0, dust.width, dust.height);
      let active = false, crossing = -1;
      boxes.forEach((rect,i) => {
        const depth = edge - rect.top;
        const card = cards[i];
        if (depth <= 0) {
          card.style.removeProperty("clip-path");
          return;
        }
        card.style.clipPath = depth >= rect.height ? "inset(100% 0 0)" : "inset("+depth+"px 0 0)";
        if (depth >= rect.height + trail) return;
        active = true;
        if (depth > 10 && depth < rect.height - 10) crossing = i;
        plates[i] ??= sample(card,i);
        scatter(plates[i],depth,colors[i]);
      });
      dust.hidden = !active;
      current?.settle(visible ? crossing : -1);
    }

    function schedule() {
      if (visible && !frame) frame = requestAnimationFrame(draw);
    }
    function reset() {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      current?.resize(scale);
      const width = graph.clientWidth + 2 * pad;
      dust.width = Math.round(width * scale);
      dust.height = Math.round((trail + pad) * scale);
      dust.style.width = width + "px";
      dust.style.height = (trail + pad) + "px";
      dust.style.left = dust.style.bottom = -pad + "px";
      ctx.setTransform(scale,0,0,scale,pad*scale,0);
      ctx.globalCompositeOperation = "lighter";
      plates.length = 0;
      last = null;
      schedule();
    }

    function visibilityChanged() {
      current?.stop();
      last = null;
      if (!document.hidden) schedule();
    }
    document.addEventListener("visibilitychange", visibilityChanged);
    const observer = new ResizeObserver(reset);
    observer.observe(story);
    observer.observe(graph);
    const trigger = ScrollTrigger.create({
      trigger:story, start:"top bottom", end:"bottom top",
      onToggle(self) { visible = self.isActive; visibilityChanged(); },
      onRefresh(self) { visible = self.isActive; reset(); },
      onUpdate(self) { visible = self.isActive; schedule(); }
    });
    visible = trigger.isActive;
    reset();
    document.fonts.addEventListener("loadingdone",reset);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibilityChanged);
      current?.destroy();
      cancelAnimationFrame(frame);
      document.fonts.removeEventListener("loadingdone",reset);
      graph.classList.remove("has-dust");
      cards.forEach(card => card.style.removeProperty("clip-path"));
      dust.remove();
    };
  });
})();
