// The lens lives in the sticky slide grid. Only its viewing angle changes.
window.prismView = (() => {
  const holder = document.querySelector("[data-hero-lens]");
  const img = holder.querySelector("img");
  const canvas = holder.querySelector("canvas");
  let turn = 0, connected = false, loading, render, lost = false;
  function useBackup() {
    img.removeEventListener("error", useBackup);
    img.src = img.dataset.fallback;
  }
  img.addEventListener("error", useBackup);
  if (img.complete && !img.naturalWidth) useBackup();

  function poster() {
    canvas.hidden = true;
    holder.removeAttribute("data-hero-lens-active");
  }
  function draw() {
    if (!connected || lost || !render) return;
    try {
      render(turn);
      canvas.hidden = false;
      holder.setAttribute("data-hero-lens-active", "");
    } catch {
      render = null;
      poster();
    }
  }
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    lost = true;
    poster();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    requestAnimationFrame(draw);
  });

  function connect(active) {
    connected = active;
    if (!active) {
      poster();
      return;
    }
    if (!loading) {
      loading = import("./prism.js").then(({ createPrism }) => {
        if (!connected) { loading = null; return; }
        render = createPrism(canvas);
        draw();
      }).catch(poster);
    }
    draw();
  }

  function update(progress) {
    if (!connected) return;
    holder.dataset.turn = progress.toFixed(4);
    if (turn !== progress) {
      turn = progress;
      draw();
    }
  }
  return { connect, update };
})();
