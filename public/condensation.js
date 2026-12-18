// Sample the live sky and the two front-facing passes once, never on each scroll.
(() => {
  const mist=document.querySelector('.mist'), hero=mist.parentElement;
  const lens=document.querySelector('.hero-lens'), intro=hero.querySelector('.hero-intro');
  const reduce=matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
  function surface(w,h=w) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c.getContext('2d');
  }
  const out=surface(1);
  if (!out || !window.gsap || !window.ScrollTrigger) return;
  const layer=out.canvas;
  layer.setAttribute('aria-hidden','true');
  layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:1;width:100%;height:100%';
  layer.hidden=true;
  document.body.append(layer);
  const ease=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)};
  let stone,disc,points,raf=0;
  window.captureCrown=(canvas,part)=>{
    const copy=surface(canvas.width);
    copy.drawImage(canvas,0,0);
    if(part==='peak') stone=copy;
    else {disc=copy; points=null; schedule()}
  };
  function sample(ctx,w,h=w){
    const s=surface(w,h);
    s.drawImage(ctx.canvas,0,0,w,h);
    return s.getImageData(0,0,w,h).data;
  }
  function seed(w,h){
    const sky=surface(192,128);
    mist.dispatchEvent(new Event('sample-sky'));
    sky.drawImage(mist.querySelector('canvas'),0,0,192,128);
    const fog=sky.getImageData(0,0,192,128).data;
    const rock=sample(stone,192), glass=sample(disc,192);
    let state=4051;
    const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
    const list=[];
    for(let i=0;i<Math.min(32000,w*h/23);i++){
      const x=rand(),y=rand(),v=fog[4*(Math.floor(y*128)*192+Math.floor(x*192))+2];
      if(v<9 || rand()>v/105) continue;
      const core=rand()<.62;
      let u,j,k;
      for(let tries=0;tries<50;tries++){
        u=rand();j=rand(); k=4*(Math.floor(j*192)*192+Math.floor(u*192));
        if(core ? rock[k+3]>100 && rock[k+1]+32>rand()*130 :
          glass[k+3]>100 && !rock[k+3] && glass[k+1]+5>rand()*108) break;
      }
      if(!(core?rock:glass)[k+3]) continue;
      list.push({x,y,u,j,core,delay:.13*rand()+.055*y,light:v/145,
        bend:rand()-.5,r:.6+1.35*rand(),tone:glass[k+1]});
    }
    return list;
  }
  function reset(){
    if(layer.hidden) return;
    layer.hidden=true; lens.style.opacity=mist.style.opacity=intro.style.opacity=intro.style.translate='';
  }
  function paint(){
    raf=0;
    if(scrollY<=0) points=null;
    const rect=hero.getBoundingClientRect(),p=-rect.top/rect.height;
    if(!(p>0 && p<1) || reduce.matches || !disc || !stone ||
       mist.dataset.ready!=='live' || !lens.hasAttribute('data-hero-lens-active')) return reset();
    const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio,1.6);
    const box=lens.getBoundingClientRect(),s=box.width;
    if(!points) points=seed(w,h);
    if(layer.width!==Math.round(w*dpr)||layer.height!==Math.round(h*dpr)){
      layer.width=Math.round(w*dpr);layer.height=Math.round(h*dpr);
    }
    out.setTransform(dpr,0,0,dpr,0,0);out.clearRect(0,0,w,h);
    const left=box.left,top=box.top-.23*h*Math.sin(Math.PI*p)**2;
    const peak=ease((p-.47)/.24),shell=ease((p-.72)/.235);
    out.globalAlpha=peak*(1-shell);
    out.drawImage(stone.canvas,left,top,s,s);
    // Add weighted passes so the peak stays luminous during the hand-off.
    out.globalCompositeOperation='lighter';
    out.globalAlpha=shell;
    out.drawImage(disc.canvas,left,top,s,s);
    out.globalCompositeOperation='source-over';
    out.fillStyle='#c9dfff';
    for(const a of points){
      const t=ease((p-.045-a.delay)/(a.core ? .445 : .68));
      const alpha=ease((p-a.delay*.4)/.17)*(1-ease((p-(a.core ? .53 : .75)-a.delay*.34)/.15));
      if(!alpha)continue;
      const wave=4*t*(1-t);
      const x=a.x*w*(1-t)+(left+s*a.u)*t+
        wave*w*(.095*Math.sin(7*a.y+4*t)+a.bend*.11);
      const y=(a.y*rect.height+rect.top)*(1-t)+(top+s*a.j)*t+
        wave*h*(.26+.09*Math.cos(6*a.x+3*t)+a.bend*.17);
      out.globalAlpha=Math.min(1,alpha*((1-t)*a.light+t*(.13+a.tone/320)));
      out.fillRect(x,y,a.r,a.r);
    }
    layer.hidden=false;
    lens.style.opacity='0';
    mist.style.opacity=1-ease((p-.035)/.32);
    intro.style.translate='0 '+(-p*h*.28)+'px';
    intro.style.opacity=1-ease((p-.12)/.29);
  }
  function schedule(){if(!raf) raf=requestAnimationFrame(paint)}
  addEventListener('scroll',schedule,{passive:true});
  addEventListener('resize',()=>{points=null;schedule()});
  reduce.addEventListener('change',schedule);
  mist.addEventListener('painted',schedule);
  new MutationObserver(schedule).observe(lens,{attributeFilter:['data-hero-lens-active']});
  ScrollTrigger.addEventListener('refresh',schedule);

  // Source-coloured ordered stippling, clipped by the existing photo frame.
  gsap.matchMedia().add('(prefers-reduced-motion: no-preference) and (forced-colors: none)',()=>{
    const clean=[];
    document.querySelectorAll('#workflows .workflow-visual img').forEach(img=>{
      const frame=img.parentElement,ctx=surface(1),c=ctx.canvas;
      c.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:var(--stipple,0)';
      c.hidden=true; c.setAttribute('aria-hidden','true');frame.append(c);
      const matrix=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
      function draw(){
        const {width:w,height:h}=frame.getBoundingClientRect();
        if(!w || !h || !img.naturalWidth || mist.dataset.ready!=='live'){
          if(!c.hidden)c.hidden=true;
          return;
        }
        // Anchor the matrix to the centre. Even cell counts keep its phase
        // fixed and integer cell pitch avoids beating as the photo stretches.
        const nx=2*Math.ceil(w/4),ny=2*Math.ceil(h/4),scale=Math.max(w/img.naturalWidth,h/img.naturalHeight);
        const ox=parseFloat(getComputedStyle(img).objectPosition)/100;
        c.width=nx;c.height=ny;
        c.style.width=nx*2+'px';c.style.height=ny*2+'px';
        c.style.left=(w/2-nx)+'px';c.style.top=(h/2-ny)+'px';
        ctx.drawImage(img,(img.naturalWidth-w/scale)*ox+(w/2-nx)/scale,(img.naturalHeight-2*ny/scale)/2,2*nx/scale,2*ny/scale,0,0,nx,ny);
        const data=ctx.getImageData(0,0,nx,ny),px=data.data;
        for(let i=0;i<nx*ny;i++){
          const x=i%nx-nx/2,y=Math.floor(i/nx)-ny/2;
          // Omit one eighth of cells, independent of time and canvas size.
          let hash=Math.imul(x,73856093)^Math.imul(y,19349663);
          hash=Math.imul(hash^(hash>>>16),0x45d9f3b);
          if(((hash^(hash>>>16))&7)===0){px[4*i+3]=0;continue}
          const threshold=matrix[(x&3)+4*(y&3)]/16;
          const gain=px[i*4+1]/255>threshold?1.65:.35;
          for(let k=0;k<3;k++)px[4*i+k]*=gain;
          px[4*i+3]=210;
        }
        ctx.putImageData(data,0,0);c.style.imageRendering='pixelated';c.hidden=false;
      }
      // GSAP drives opacity with the exact same easing as width and height.
      const observer=new ResizeObserver(draw);
      observer.observe(frame);draw();
      img.addEventListener('load',draw);mist.addEventListener('painted',draw);
      clean.push(()=>{observer.disconnect();img.removeEventListener('load',draw);mist.removeEventListener('painted',draw);c.remove()});
    });
    return ()=>clean.forEach(fn=>fn());
  });
})();
