// The sky ends at the fold. The slide section owns the Three.js context.
// The poster is a still of this same shader. Failed contexts keep that still.
(() => {
  const box = document.querySelector(".mist");
  const canvas = box.querySelector("canvas");
  const button = document.querySelector(".mist-switch");
  const reduce = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  const narrow = matchMedia("(max-width: 840px)");
  const vertex = `#version 300 es
    out vec2 st;
    void main(){
      st=vec2((gl_VertexID << 1) & 2,gl_VertexID & 2);
      gl_Position=vec4(st*2.-1.,0.,1.);
    }`;
  const fragment = `#version 300 es
precision highp float;
uniform sampler2D field;
uniform float time;
uniform vec2 centre, size;
in vec2 st;
out vec4 pixel;

// Two independent, tileable velocity fields. Long, sheared eddies follow
// the clear centre instead of pushing a single sheet of texture across the page.
vec2 wind(vec2 p) {
  vec2 f = fract(p);
  f = f*f*(3.-2.*f);
  return texture(field, (floor(p)+f+.5)/128.).rg-.5;
}
float soft(float x) { return exp(-x*x); }
void main() {
  vec2 v = vec2(st.x,1.-st.y);
  vec2 p = (v-centre)/size;
  float radius=length(p);
  float t=time*.125;
  vec2 drift=vec2(.26*t,-.22*t);
  float twist = .36*sin(.51*t) + .48*t - 2.0*radius;
  mat2 spin = mat2(cos(twist),sin(twist),-sin(twist),cos(twist));
  vec2 u = spin*p;
  vec2 q = wind(u*2.2+drift);
  q += .42*wind(4.2*u+.86*q-.6*drift);
  vec2 flow = u + .20*q;
  vec2 d = wind(3.9*flow+drift + q*.50);
  float r = radius + .26*q.x + .105*d.x + .06*d.y;
  vec2 tangent = vec2(-flow.y,flow.x);
  vec2 w = 2.2*flow + tangent*(4.*r-4.5) + .20*d;
  float z = wind(w*2.5-drift).x;
  vec2 vorticity = wind(w*4.5+.88*d+.5*drift);
  float detail = wind(w*9.6+vorticity-.3*drift).x;
  float folds = r + .058*z + .026*vorticity.y + .015*detail;
  float veil = soft((folds-1.05)/.42)*.32 +
               soft((folds-.925)/.21)*.21 +
               soft((folds-1.16)/.135)*.11;
  vec2 weather=wind(vec2(10.*folds,4.*u.y)+d+.4*drift);
  float streaks = .5+weather.x;
  float wisps = wind(vec2(25.*folds,6.*u.x)+vorticity+.4*drift).y;
  float air = veil*(.83+.36*weather.y+.30*wisps+.58*d.y+.28*vorticity.x+.14*detail)
            + .16*soft((r-.92)/.59);
  // Feather the sky at the top right and the slate at the opposite edge.
  float polar = .5 + .5*sin(1.5*p.x - 1.36*p.y + .32*q.y);
  vec3 tint = mix(vec3(.175,.215,.283),vec3(.245,.312,.420),polar);
  float bank = (1.-.24*p.x*p.y)*(.74+.38*abs(p.y)+.28*d.x);
  float ring = smoothstep(.47,.83,radius)*(1.-smoothstep(1.15,1.75,radius));
  float stream = wind(vec2(16.*folds,2.2*u.y)+.38*vorticity+.55*drift).x;
  float light = (air + .085*soft((r-1.04)/.42))*bank*ring;
  light *= 1. + .52*stream + .16*q.y;
  // A slate-blue haze stays at the periphery. The last rows dissolve
  // into the exact black of the pinned section, including in portrait.
  vec3 c = vec3(.013,.019,.029) + tint * light;
  c *= .51+.49*smoothstep(.32,.78,radius);
  c *= 1.-smoothstep(.84,1.,v.y);
  c += (fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))))-.5)*.016;
  pixel=vec4(c,1.);
}`;

  function init() {
    const gl = canvas.getContext("webgl2", {
      antialias:false, alpha:false, depth:false, stencil:false, powerPreference:"low-power"
    });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const table = new Uint8Array(128*128*2);
    let seed = 3481;
    for (let i=0; i<table.length; i++) {
      seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
      table[i] = seed >>> 24;
    }
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,128,128,0,gl.RG,gl.UNSIGNED_BYTE,table);
    const time = gl.getUniformLocation(program,"time");
    const centre = gl.getUniformLocation(program,"centre");
    const size = gl.getUniformLocation(program,"size");
    return {
      resize() {
        const bounds = box.getBoundingClientRect();
        // Soft strands need no device-pixel multiplier. Cap even on 4K displays.
        const scale = Math.min(.68,Math.sqrt(195000/(bounds.width*bounds.height)));
        canvas.width = Math.max(1,Math.round(bounds.width*scale));
        canvas.height = Math.max(1,Math.round(bounds.height*scale));
        gl.viewport(0,0,canvas.width,canvas.height);
        gl.uniform2f(centre,.5,.5);
        gl.uniform2f(size,...(narrow.matches ? [.87,.43] : [.435,.432]));
      },
      draw(seconds) {
        gl.uniform1f(time,seconds);
        gl.drawArrays(gl.TRIANGLES,0,3);
      }
    };
  }

  let renderer, frame, previous, elapsed=0, visible=true, paused=false;
  function ready(mode) {
    box.dataset.ready=mode;
    box.dispatchEvent(new Event("painted"));
  }
  function tick(now) {
    if (scrollY<2 && now-previous >= 1000/24-1) {
      elapsed += Math.min(now-previous,100)/1000;
      previous = now;
      renderer.draw(elapsed);
    }
    frame=requestAnimationFrame(tick);
  }
  function schedule() {
    cancelAnimationFrame(frame);
    const active = renderer && !canvas.hidden && visible && !document.hidden && !paused && !reduce.matches;
    if (active) {
      previous=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  function fallback() {
    cancelAnimationFrame(frame);
    canvas.hidden=button.hidden=true;
    ready("poster");
  }
  function start() {
    if (reduce.matches || navigator.connection?.saveData) return fallback();
    try {
      renderer ||= init();
      if (!renderer) return fallback();
      renderer.resize();
      renderer.draw(elapsed);
      canvas.hidden=button.hidden=false;
      ready("live");
      schedule();
    } catch {
      renderer=null;
      fallback();
    }
  }
  button.addEventListener("click", () => {
    paused=!paused;
    button.toggleAttribute("data-still",paused);
    button.textContent=(paused ? "Play" : "Pause")+" background motion";
    schedule();
  });
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    renderer=null;
    fallback();
  });
  canvas.addEventListener("webglcontextrestored",start);
  reduce.addEventListener("change",start);
  document.addEventListener("visibilitychange",schedule);
  if (!("ResizeObserver" in window) || !("IntersectionObserver" in window)) return fallback();
  new IntersectionObserver(([entry]) => {
    visible=entry.isIntersecting;
    schedule();
  }).observe(box);
  const resize = new ResizeObserver(() => {
    if (!renderer || canvas.hidden) return;
    renderer.resize();
    renderer.draw(elapsed);
  });
  box.addEventListener("sample-sky",()=>renderer?.draw(elapsed));
  resize.observe(box);
  start();
})();
