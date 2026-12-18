const menu = document.querySelector(".mobile-menu");
const menuButton = menu.querySelector("summary");

menu.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.open) {
    event.preventDefault();
    menu.open = false;
    menuButton.focus();
  }
});

document.addEventListener("click", (event) => {
  if (menu.open && !menu.contains(event.target)) {
    menu.open = false;
  }

  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  const target = document.getElementById(link.hash.slice(1));
  if (target) {
    if (menu.contains(link)) {
      menu.open = false;
    }
    target.focus({ preventScroll: true });
  }
});

const endpoint = "/api/inquiries";
const form = document.getElementById("inquiry-form");
const fieldset = form.querySelector("fieldset");
const availability = document.getElementById("inquiry-availability");
const status = document.getElementById("inquiry-status");
const feedback = document.getElementById("inquiry-error");
const submit = form.querySelector('button[type="submit"]');
const fields = ["name", "email", "company", "message"];
const unavailable = "We could not confirm receipt. Your details are still here. Please try again.";
let mode;
let attempt;
let busy = false;
let retryAt = 0;

// Keep the preview draft outside the inquiry form. It never enters a request.
const draftPanel = document.querySelector("#local-draft");
const draftText = document.querySelector("#local-brief");
const draftFeedback = document.querySelector("#draft-feedback");
const exampleLink = document.getElementById("copy-example");
const insertExample = document.getElementById("insert-example");
function syncExampleButton() {
  insertExample.hidden = Boolean(draftText.value.trim());
}
draftText.addEventListener("input", () => {
  syncExampleButton();
  draftFeedback.textContent = "";
});
window.addEventListener("pageshow", syncExampleButton);
function addExample() {
  if (draftPanel.hidden) return;
  if (!draftText.value.trim()) {
    draftText.value = document.getElementById("brief-sample").textContent.trim();
    draftFeedback.textContent = "Example added. Edit it to match your situation.";
  } else {
    draftFeedback.textContent = "Your existing draft has been kept.";
  }
  syncExampleButton();
}
insertExample.addEventListener("click", () => {
  addExample();
  draftText.focus();
});
exampleLink.addEventListener("click", event => {
  if (mode && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
    const message = form.elements.message;
    if (!message.value.trim()) message.value = document.getElementById("brief-sample").textContent.trim();
    return;
  }
  if (draftPanel.hidden || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  addExample();
  requestAnimationFrame(() => draftText.focus({ preventScroll: true }));
});

document.querySelector("#save-brief").addEventListener("click", () => {
  const body = draftText.value.trim();
  if (!body) {
    draftFeedback.textContent = "Add a short description before saving your draft.";
    draftText.focus();
    return;
  }
  const file = new Blob(["RedRock / Liquidity discussion\n\n" + body + "\n"], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "RedRock-brief.txt";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  draftFeedback.textContent = "Download requested. Nothing was sent to RedRock.";
});

async function setAvailability() {
  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    const config = await response.json();
    if (response.ok && config.enabled === false && config.mode === "off") {
      draftPanel.hidden = false;
      exampleLink.hidden = false;
      fieldset.hidden = true;
      return;
    }
    if (!response.ok || config.enabled !== true || !["test", "live", "preview"].includes(config.mode) || !globalThis.crypto?.randomUUID) {
      return;
    }
    mode = config.mode;
    availability.textContent = mode === "test" ? "Test mode. Use synthetic information only." : "";
    if (mode === "preview") availability.textContent = "Preview only. You can test the spam check. Your details stay on this device.";
    document.querySelector("#captcha-note").hidden = mode === "test";
    exampleLink.hidden = false;
    availability.hidden = mode === "live";
    fieldset.disabled = false;
  } catch {
    // The form stays closed when availability cannot be established.
  }
}

function showError(message, focus = true) {
  feedback.textContent = message;
  if (focus) {
    feedback.focus();
  }
}

function clearFieldError(field) {
  const error = document.getElementById(field.name + "-error");
  field.removeAttribute("aria-invalid");
  error.textContent = "";
  error.hidden = true;
}

function showFieldErrors(errors) {
  let first;
  for (const name of fields) {
    if (typeof errors?.[name] !== "string" || !errors[name]) {
      continue;
    }
    const field = form.elements[name];
    const error = document.getElementById(name + "-error");
    field.setAttribute("aria-invalid", "true");
    error.textContent = errors[name];
    error.hidden = false;
    first ??= field;
  }
  showError("Review the highlighted fields and try again.", !first);
  first?.focus();
}

form.addEventListener("input", (event) => {
  if (event.target.hasAttribute("aria-invalid")) {
    clearFieldError(event.target);
  }
});

async function checkSpam(id) {
  const res = await fetch(endpoint, {headers: {"X-RedRock-Challenge":id}, cache:"no-store", signal:AbortSignal.timeout(10000)});
  if (!res.ok) throw new Error("Challenge unavailable");
  const challenge = await res.json();
  const worker = new Worker("/captcha-worker.js", {type:"module"});
  let timer;
  try {
    const number = await new Promise((resolve,reject) => {
      timer = setTimeout(reject, 30000);
      worker.onerror = reject;
      worker.onmessage = ({data}) => Number.isInteger(data) ? resolve(data) : reject();
      worker.postMessage(challenge);
    });
    return {...challenge,number};
  } finally { clearTimeout(timer); worker.terminate(); }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!mode || busy || Date.now() < retryAt) {
    return;
  }

  const input = new FormData(form);
  const details = Object.fromEntries(fields.map((name) => [name, input.get(name).trim()]));
  details.website = input.get("website");
  const payload = JSON.stringify(details);
  if (attempt?.payload !== payload) {
    attempt = { payload, requestId: crypto.randomUUID() };
  }

  for (const name of fields) {
    clearFieldError(form.elements[name]);
  }
  busy = true;
  fieldset.disabled = true;
  fieldset.setAttribute("aria-busy", "true");
  feedback.textContent = "";
  status.textContent = "Checking for spam…";
  let checking = true;

  let response;
  let result;
  try {
    const requestId = attempt.requestId;
    const proof = mode === "test" ? undefined : await checkSpam(requestId);
    checking = false;
    if (mode !== "preview") status.textContent = "Sending inquiry…";
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "preview" ? {requestId, proof} : {...details, requestId, proof}),
      signal: AbortSignal.timeout(20000),
    });
    result = await response.json();
  } catch {
    // A timed-out request may have been recorded. Retry with the same request ID.
  } finally {
    busy = false;
    fieldset.disabled = false;
    fieldset.removeAttribute("aria-busy");
    status.textContent = "";
  }

  if (checking || response?.status === 403 || (mode === "preview" && result?.status !== "verified")) {
    showError("Spam check failed. Your details are still here. Please try again.");
  } else if (mode === "preview") {
    status.textContent = "Spam check passed. This preview did not send your inquiry.";
    status.focus();
    attempt = undefined;
  } else if (response?.status === 201 && result?.status === "accepted" && /^RR-[A-F0-9]{24}$/.test(result.reference)) {
    form.reset();
    attempt = undefined;
    const confirmation = mode === "test" ? "Test inquiry recorded." : "Inquiry received.";
    status.textContent = confirmation + " Reference " + result.reference + ".";
    status.focus();
  } else if (response?.status === 422) {
    showFieldErrors(result?.fields);
  } else if (response?.status === 429) {
    const seconds = Math.max(1, Math.min(900, Number(response.headers.get("Retry-After")) || 60));
    retryAt = Date.now() + seconds * 1000;
    submit.disabled = true;
    showError("Too many attempts. Your details are still here. Try again in " + Math.ceil(seconds) + " seconds.");
    window.setTimeout(() => { submit.disabled = false; }, seconds * 1000);
  } else if (response?.status === 409) {
    attempt = undefined;
    showError("We could not confirm this inquiry. Your details are still here. Please try again.");
  } else {
    showError(unavailable);
  }
});

setAvailability();

function setupApproach() {
  const approach = document.querySelector(".approach");
  const sticky = approach.querySelector(".approach-sticky");
  const rail = approach.querySelector(".stage-rail");
  const controls = [...rail.querySelectorAll("button")];
  const panels = controls.map((button) => document.getElementById(button.getAttribute("aria-controls")));
  const pinning = matchMedia("(prefers-reduced-motion: no-preference) and (min-height: 540px)");
  const timelineLength = 1000;
  let animations = [];
  let active = -1;
  let frame = 0;

  const copy = approach.querySelector(".stage-panels");
  let requested = -1;
  let change;

  function showStage(index) {
    if (requested === index) return;
    const previous = requested;
    requested = index;
    const rect = copy.getBoundingClientRect();
    const visible = rect.bottom > 0 && rect.top < innerHeight;
    const interrupted = change?.isActive();
    change?.kill();
    if (index < 0 || previous < 0 || !visible || !window.gsap) {
      copy.style.removeProperty("opacity");
      copy.style.removeProperty("transform");
      selectPanel(index);
      return;
    }
    // No queued slides. Reverse an unfinished exit if we cross back.
    const direction = index > previous ? 1 : -1;
    change = gsap.timeline({defaults:{overwrite:"auto"}});
    if (active !== index) {
      change.to(copy, {opacity:0, y:-5*direction, duration:interrupted ? .045 : .09, ease:"power1.in"})
        .call(() => selectPanel(index))
        .set(copy, {y:9*direction});
    }
    change.to(copy, {opacity:1, y:0, duration:interrupted ? .16 : .26,
      ease:"power2.out", clearProps:"transform,opacity"});
  }

  function selectPanel(index) {
    if (index === active) {
      return;
    }
    active = index;
    panels.forEach((panel, position) => {
      panel.hidden = index !== -1 && index !== position;
      if (index === position) {
        controls[position].setAttribute("aria-current", "step");
      } else {
        controls[position].removeAttribute("aria-current");
      }
    });
  }

  function scrollDistance() {
    return approach.offsetHeight - sticky.offsetHeight;
  }

  function paint() {
    frame = 0;
    if (!animations.length) {
      return;
    }
    const distance = scrollDistance();
    // Snap only the two subpixel boundaries, so a clicked endpoint and a
    // wheel-driven endpoint render the identical orientation.
    const dy = -approach.getBoundingClientRect().top;
    const progress = dy < .5 ? 0 : dy > distance-.5 ? 1 : dy/distance;
    showStage(Math.round(progress * (controls.length - 1)));
    window.prismView?.update(progress);
    animations.forEach((animation) => { animation.currentTime = progress * timelineLength; });
  }

  function sync() {
    animations.forEach((animation) => animation.cancel());
    animations = [];
    const pin = Boolean(window.gsap && window.ScrollTrigger && pinning.matches && window.innerWidth >= 310);
    approach.classList.toggle("is-pinned", pin);
    rail.hidden = !pin;
    window.prismView?.connect(pin);
    if (!pin) {
      showStage(-1);
      return;
    }

    const layers = [
      [".stage-progress-fill", [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }]],
      [".stage-progress-dot", [{ left: "0%" }, { left: "100%" }]],
    ];
    animations = layers.map(([selector, keyframes]) => {
      const animation = approach.querySelector(selector).animate(keyframes, { duration: timelineLength, fill: "both" });
      animation.pause();
      return animation;
    });
    paint();
  }

  controls.forEach((button, index) => {
    button.addEventListener("click", () => {
      const start = window.scrollY + approach.getBoundingClientRect().top;
      window.scrollTo(0, start + (index / (controls.length - 1)) * scrollDistance());
      paint();
    });
  });
  const schedule = () => {
    if (animations.length && !frame) {
      frame = requestAnimationFrame(paint);
    }
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", sync);
  pinning.addEventListener("change", sync);
  document.fonts.ready.then(schedule);
  sync();
}

if (Element.prototype.animate) {
  setupApproach();
}

function openLinkedDisclosure() {
  const linked = document.getElementById(location.hash.slice(1));
  if (linked instanceof HTMLDetailsElement) {
    linked.open = true;
  }
}

window.addEventListener("hashchange", openLinkedDisclosure);
openLinkedDisclosure();

// Three fixed dot fields. Scroll only changes their light and the path above.
function paintHalftone(canvas, index) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h || (canvas.width === w * 2 && canvas.height === h * 2)) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = w * 2;
  canvas.height = h * 2;
  ctx.scale(2, 2);
  const shades = ["#318efb", "#ff8969", "#ffb664"];
  const pitch = Math.max(9, w / [28, 33, 30][index]);
  const glow = ctx.createRadialGradient(.75 * w, 0, 0, .75 * w, 0, .84 * w);
  glow.addColorStop(0, shades[index] + "30");
  glow.addColorStop(1, shades[index] + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = shades[index];
  ctx.shadowColor = shades[index] + "bb";
  ctx.shadowBlur = 8;
  // Vary radius and luminance together. Preserve a quiet area under the copy.
  for (let y = 4; y < h; y += pitch) {
    for (let x = 4; x < w; x += pitch) {
      const u = x / w, v = y / h;
      const radius = Math.hypot((u - .22) * .84, v - .69);
      const contour = [
        (radius - .64) / .145,
        (v - .30 + .36 * u - .075 * Math.cos(5 * u)) / .22,
        (Math.hypot(u - .99, (v + .28) * 1.32) - .85) / .24
      ][index];
      const field = Math.exp(-contour * contour);
      const fade = Math.min(1, Math.max(.035, (.52 - v + .34 * Math.pow(u, 6)) / .26));
      const power = (.21 + .79 * field) * fade;
      ctx.globalAlpha = Math.pow(power, .84);
      ctx.beginPath();
      ctx.arc(x, y, pitch * (.084 + .157 * power), 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

function setupProcess() {
  const header = document.querySelector(".site-header");
  const track = document.querySelector("#first-conversation .process-track");
  if (!track) return;
  const section = track.closest(".process");
  const layout = track.querySelector(".process-layout");
  const graph = track.querySelector(".process-scene");
  const line = graph.querySelector(".lit-line");
  const head = graph.querySelector(".trace-head");
  const stops = [...graph.querySelectorAll(".route-stop")];
  const steps = [...track.querySelectorAll(".process-story li")];
  const fields = steps.map(step => step.querySelector("canvas"));
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  const wide = matchMedia("(min-width: 900px) and (min-height: 650px)");
  const lineLength = line.getTotalLength();
  // Measure the actual distances to the three leaders along the SVG curve.
  const nodes = stops.map(stop => {
    const x = parseFloat(getComputedStyle(stop).getPropertyValue("--node-x")) * 12;
    let lo = 0, hi = 1;
    for (let n = 0; n < 16; n++) {
      const mid = (lo + hi) / 2;
      if (line.getPointAtLength(mid * lineLength).x < x) lo = mid;
      else hi = mid;
    }
    return hi;
  });
  let pinned = false;
  let inset = 0;
  let frame = 0;
  let activeStep = -1;
  let lastDistance = -1;

  function setCurrent(active) {
    if (active === activeStep) return;
    steps[activeStep]?.removeAttribute("aria-current");
    if (active >= 0) {
      steps[active].setAttribute("aria-current", "step");
      track.dataset.step = active;
    } else delete track.dataset.step;
    activeStep = active;
    stops.forEach((stop, i) => {
      stop.style.opacity = active < 0 || active === i ? "1" : ".82";
    });
  }

  function tracePosition() {
    if (pinned) {
      const progress = (inset - track.getBoundingClientRect().top) / (track.offsetHeight - layout.offsetHeight);
      // Draw the approach to the first stop on entry, then scrub at a constant rate.
      return Math.max(0, Math.min(1, .14 + .86 * progress));
    }
    if (window.innerWidth >= 900) {
      // A wide but short viewport cannot pin the complete composition.
      const rect = graph.getBoundingClientRect();
      return Math.max(0, Math.min(1, (innerHeight - rect.top) / (innerHeight + rect.height)));
    }
    // Mobile keeps the curve above the reading column. Each card lights as
    // it reaches the space directly beneath it, even with larger type.
    const graphBottom = inset + graph.offsetHeight;
    const target = graphBottom + (window.innerHeight - graphBottom) * .48;
    const boxes = steps.map(step => step.getBoundingClientRect());
    const centers = boxes.map(box => box.top + box.height / 2);
    const offset = Math.min(110, boxes[0].height * .32);
    const marks = [centers[0] - .5 * boxes[0].height - graphBottom, ...centers, centers[2] + boxes[2].height * .63];
    const distances = [0, ...nodes, 1];
    const scan = target + offset;
    if (scan <= marks[0]) return 0;
    for (let i = 1; i < marks.length; i++) {
      if (scan <= marks[i]) {
        const t = (scan - marks[i-1]) / (marks[i] - marks[i-1]);
        return distances[i-1] + t * (distances[i] - distances[i-1]);
      }
    }
    return 1;
  }

  function paintProcess() {
    frame = 0;
    if (!motion.matches) return;
    const distance = tracePosition();
    if (lastDistance === distance) return;
    lastDistance = distance;
    line.style.strokeDashoffset = 1 - distance;
    const p = line.getPointAtLength(distance * lineLength);
    head.style.left = (100 * p.x / 1200) + "%";
    head.style.top = (100 * p.y / 260) + "%";
    head.style.display = distance > 0 && distance < 1 ? "block" : "none";
    head.style.opacity = Math.min(1, distance * 12, (1 - distance) * 12);
    setCurrent(nodes.filter(node => node <= distance + .00001).length - 1);
  }

  function syncProcess() {
    fields.forEach(paintHalftone);
    lastDistance = -1;
    const space = window.innerHeight - layout.offsetHeight;
    const clearance = Math.ceil(header.getBoundingClientRect().bottom) + 14;
    pinned = motion.matches && wide.matches && space >= clearance + 10;
    inset = pinned ? Math.floor((space + clearance) / 2) : clearance;
    section.style.setProperty("--process-inset", inset + "px");
    track.classList.toggle("is-scrubbing", pinned);
    if (motion.matches) paintProcess();
    else {
      setCurrent(-1);
      head.style.display = "none";
      line.style.removeProperty("stroke-dashoffset");
    }
  }

  window.addEventListener("scroll", () => {
    if (motion.matches && !frame) frame = requestAnimationFrame(paintProcess);
  }, { passive: true });
  window.addEventListener("resize", syncProcess);
  motion.addEventListener("change", syncProcess);
  if ("ResizeObserver" in window) new ResizeObserver(syncProcess).observe(layout);
  document.fonts?.ready.then(syncProcess);
  syncProcess();
}

setupProcess();

// Each disclosure keeps its native summary, keyboard handling and independent state.
if (window.gsap) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  for (const item of document.querySelectorAll(".questions details")) {
    const summary = item.querySelector("summary");
    const answer = item.querySelector("p");
    let animation;
    function finish() {
      if (!animation) return;
      animation.kill();
      animation = null;
      item.open = !item.classList.contains("closing");
      item.classList.remove("closing");
      item.style.removeProperty("height");
      item.style.removeProperty("overflow");
      answer.style.removeProperty("opacity");
    }
    summary.addEventListener("click", event => {
      if (reduced.matches || event.defaultPrevented) return;
      event.preventDefault();
      const expand = !item.open || item.classList.contains("closing");
      const start = item.getBoundingClientRect().height;
      animation?.kill();
      const alpha = item.open ? Number(getComputedStyle(answer).opacity) : 0;
      item.open = true;
      item.classList.toggle("closing", !expand);
      item.style.height = "auto";
      const end = expand ? item.getBoundingClientRect().height :
        summary.getBoundingClientRect().height + parseFloat(getComputedStyle(item).borderBottomWidth);
      item.style.overflow = "clip";
      const duration = expand ? .32 : .24;
      animation = gsap.timeline({onComplete:finish})
        .fromTo(item, {height:start}, {height:end, duration, ease:"power2.inOut"}, 0)
        .fromTo(answer, {opacity:alpha}, {opacity:expand ? 1 : 0, duration:duration*.82, ease:"power1.out"}, 0);
    });
    reduced.addEventListener("change", finish);
    window.addEventListener("resize", finish);
  }
}
