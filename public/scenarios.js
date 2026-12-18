(() => {
  if (!window.gsap || !window.ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  const media = gsap.matchMedia();
  media.add("(prefers-reduced-motion: no-preference) and (min-height: 530px)", () => {
    const articles = document.querySelectorAll(".workflow");
    for (const article of articles) {
      const scene = article.querySelector(".scenario-scene");
      const intro = article.querySelector(".scenario-heading");
      const frame = article.querySelector(".workflow-visual");
      const details = article.querySelector(".workflow-details");
      article.classList.add("expands");
      const size = () => {
        const h=scene.clientHeight, w=scene.clientWidth;
        const inset=parseFloat(getComputedStyle(scene).paddingLeft);
        const gap=parseFloat(getComputedStyle(details).bottom);
        const top=intro.offsetTop + intro.offsetHeight + .065*h;
        const width=Math.min(w*(w < 760 ? .73 : .33), (h-top-.06*h)*1.77);
        // Keep both subjects of the landscape photos visible in portrait.
        const full=w-2*inset;
        const available=h-inset-2*gap-details.offsetHeight;
        const height=Math.min(available, full*.79);
        const extra=(available-height)/2;
        return {top,width,full,height,expandedTop:inset+extra,extra};
      };
      if (size().height<165 || size().width<140) {
        article.classList.remove("expands");
        continue;
      }
      // The final quarter of each track stays still so the brief can be read.
      const tl=gsap.timeline({scrollTrigger:{
        trigger:article, start:"top top", end:"bottom bottom", scrub:true,
        invalidateOnRefresh:true
      }});
      tl.fromTo(intro,{y:0},{y:()=>-intro.offsetHeight-intro.offsetTop-12,ease:"none",duration:.5},0)
        .fromTo(frame,{"--stipple":0,top:()=>size().top, width:()=>size().width, height:()=>size().width/1.77},
          {"--stipple":1,top:()=>size().expandedTop,width:()=>size().full,height:()=>size().height,ease:"power1.inOut",duration:.71},0)
        .fromTo(details,{opacity:0,y:()=>28-size().extra},{opacity:1,y:()=>-size().extra,duration:.22,ease:"power1.out"},.57)
        .to({}, {duration:.21},.79);
    }
    return () => articles.forEach(article => article.classList.remove("expands"));
  });
  document.fonts.ready.then(() => ScrollTrigger.refresh());
})();

// Keep the resting page readable. Only start a reveal at the visible edge,
// never pre-hide a section or compete with the scrubbed photo transforms.
(() => {
  if (!window.gsap || !window.ScrollTrigger) return;
  const media = gsap.matchMedia();
  media.add("(prefers-reduced-motion: no-preference)", context => {
    context.add("reveal", (elements, lift = 10, delay = 0) => {
      gsap.fromTo(elements, {opacity:0, y:lift}, {
        opacity:1, y:0, duration:.34, delay, ease:"power2.out", stagger:.038,
        clearProps:"transform,opacity", overwrite:"auto"
      });
    });

    const sheet = document.querySelector(".arrival");
    function hero(delay = 0) {
      if (!location.hash && scrollY < 2 && !document.hidden) {
        context.reveal(".hero-intro > :is(h1,p)", 12, delay);
      }
    }
    // Start while the loader still covers the heading to avoid a double flash.
    const exit = event => hero(event.detail * .34);
    if (sheet && !sheet.hidden) sheet.addEventListener("arrival-exit", exit, {once:true});
    else hero();

    const selectors = [
      ".approach-tag", ".stage-panels", ".scenario-heading", ".process-heading",
      ".process-story li", ".peak-copy", ".example-brief blockquote",
      ".contact-copy", ".faq-intro", ".questions summary", ".footer-name",
      ".workflow:not(.expands) .workflow-details"
    ];
    document.querySelectorAll(selectors.join(",")).forEach(block => {
      const card = block.matches(".process-story li");
      const lines = block.querySelectorAll(":scope > :is(h2,h3,p,.section-tag)");
      ScrollTrigger.create({
        trigger:card ? lines[0] : block, start:"top 99%", once:true,
        onEnter() {
          const rect = block.getBoundingClientRect();
          if (rect.bottom < 0 || rect.top < innerHeight*.35) return;
          // Particle sampling relies on stable line boxes inside each card.
          context.reveal(lines.length ? lines : block, card ? 0 : 10);
        }
      });
    });
    return () => sheet?.removeEventListener("arrival-exit", exit);
  });
})();
