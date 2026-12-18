import * as THREE from "./vendor/three/three.module.min.js";
// Flat caps, a narrow polished bevel and a straight 0.34-unit girdle.
function crown() {
  const profile=[[0,.18],[.979,.18],[.985,.18],[.996,.171],[1,.164],
    [1,-.164],[.996,-.171],[.985,-.18],[.979,-.18],[0,-.18]];
  const geometry=new THREE.LatheGeometry(profile.reverse().map(([r,z])=>new THREE.Vector2(r,z)),256);
  return geometry.rotateX(Math.PI/2);
}

// Contour surveys, from the summit to the glacial apron. The alternating
// spurs meet different ridgelines on the north and south faces.
function massif() {
  const levels=[
    [.039,.048,.407,.004,0],[-.043,.098,.34,.035,.008],
    [-.176,.174,.207,.064,-.006],[-.217,.224,.09,.085,.015],
    [-.423,.291,-.054,.108,.019],[-.56,.558,-.21,.126,-.011],
    [-.81,.766,-.39,.135,-.016],[-.835,.837,-.49,.128,0],
    [-.723,.727,-.637,.11,0],[-.51,.51,-.804,.062,0],
    [-.285,.285,-.923,.023,0],[-.06,.06,-.975,.004,0]
  ];
  const rings=levels.map(([l,r,y,d,x],j)=>{
    const spine=[.6,.68,.55,.58,.52,.6,.55,.57,.48,.56,.5,.5][j];
    return [[0,0,0],[.18,.6,-.36],[.28,.49,-.52],[spine,1,-.13],
      [.69,.58,-.61],[.82,.65,-.35],[1,0,0],[.81,-.52,-.45],
      [.65,-.91,-.24],[.49,-.63,-.58],[.35,-1,-.27],[.13,-.43,-.5]]
      .map(([u,v,t],k)=>[l+(r-l)*u+x*Math.sin(k*7+j),y+d*(t+.32*Math.sin(j*2+k*4)),d*v*(.94+.19*Math.cos(j*4+k))]);
  });
  const points=[];
  rings.forEach((row,j)=>row.forEach((a,k)=>{
    const next=(k+1)%row.length,b=row[next];
    if(!j || j===rings.length-1) points.push(...row[0],...a,...b);
    if(j){
      const prev=rings[j-1];
      points.push(...a,...b,...prev[k],...b,...prev[next],...prev[k]);
    }
  }));
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.computeVertexNormals();
  return geo;
}

const vertexShader = `
  varying vec3 P,N;
  varying vec2 vLocal; varying vec3 stone;
  void main() {
    vLocal=position.xy; stone=position;
    P = (modelMatrix * vec4(position,1.)).xyz;
    N = normalMatrix * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }
`;
const exitSurface = `
  varying vec3 P,N;
  varying vec2 vLocal; varying vec3 stone;
  void main(){
    gl_FragColor=vec4(normalize(N)*.5+.5,P.z*.45+.5);
  }
`;
const field = `
  float bell(float x){return exp(-x*x);}
  uniform sampler2D inclusion;
  vec3 ridge(vec2 xy) {
    vec2 st=xy/2.10+.5;
    float lod=log2(float(textureSize(inclusion,0).x)/512.);
    vec4 sharp=textureLod(inclusion,st,lod+.55);
    vec4 air=textureLod(inclusion,st,lod+3.95);
    vec4 rock=mix(sharp,air,.36+.2*smoothstep(.23,.82,-xy.y));
    rock+=.12*textureLod(inclusion,st,lod+5.25);
    return vec3(.032+.026*bell((xy.y+.2)/.56)) + rock.rgb;
  }
`;
const crystal = `
  uniform sampler2D farFace;
  varying vec3 stone;
  float hash21(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float grain(vec2 p){
    vec2 i=floor(p),u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(hash21(i),hash21(i+vec2(1,0)),u.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),u.x),u.y);
  }
  varying vec3 P,N;
  float bell(float x){return exp(-x*x);}
  void main(){
    vec3 n=normalize(N);
    if(n.z<0.) n=-n;
    vec3 r=reflect(vec3(0,0,-1),n);
    vec3 t=refract(vec3(0,0,-1),n,1./1.28);
    float k=P.y-.54*P.x;
    float sky=.66*bell((r.x+.55-.26*r.y)/.215)+.36*bell((r.y-.52)/.18);
    float beam=.83*bell((k+1.1*t.y+.83*t.x-.07)/.128);
    float vein=.66*bell((k+.77*r.x-.35*r.y+.23)/.041);
    float frost=.35*bell((P.y-.39-.14*r.x)/.065);
    float plate=bell((P.y+.589+.09*r.x-.06*r.y)/.11);
    vec2 v=stone.xy+stone.z*vec2(.36,-.52);
    float fault=grain(v*9.)+.36*grain(v*24.)+.19*grain(v*91.);
    vec2 axis=vec2(v.x+.72*v.y,v.y-.83*v.x);
    if(stone.x<.06-.31*stone.y+.064*fault) axis=vec2(v.x-.43*v.y,v.y+.52*v.x);
    float quartz=grain(axis*vec2(73.,12.)+fault*3.);
    float strata=grain(axis.yx*vec2(162.,13.)+fault*2.);
    float split=bell((fault-.64)/.031)*(.28+quartz);
    float power=.014+sky+beam+vein+frost+plate*(.46+.35*r.y);
    vec3 c=vec3(.77,.864,1.)*power;
    #ifndef REAR
      vec3 bounce=texture2D(farFace,(P.xy+.21*r.xy)/2.10+.5).rgb;
      vec3 fold=texture2D(farFace,(P.xy-.13*r.yx)/2.10+.5).rgb;
      c=c*.81+bounce*.59+fold*.28;
      c+=vec3(.25,.095,.03)*bell((k-.26*r.x+.27)/.04);
      c+=.49*bell((P.y+.72+.14*r.x)/.08);
    #endif
    float shell=smoothstep(.60,1.11,fault);
    c=mix(c,vec3(dot(c,vec3(.3,.58,.12))),.65);
    c=c*(.36+.32*quartz+.13*strata)*(.17+.85*smoothstep(.36,.87,fault))+vec3(.30*split+.23*shell*strata*quartz);
    c+=vec3(.23)*bell((quartz-.8)/.06)*shell;
    #ifndef REAR
      // A garnet tint in the inclusion only. Retain neutral quartz glints.
      float tint = 1. - smoothstep(.48,1.22,dot(c,vec3(.30,.58,.12)));
      c *= mix(vec3(1.),vec3(1.36,.65,.62),tint);
    #endif
    gl_FragColor=vec4(c,1.);
  }
`;
// Evaluate the field only for fragments covered by the projected glass.
const glass = `
  varying vec3 P,N;
  varying vec2 vLocal; varying vec3 stone;
  uniform sampler2D rear;
${field}
  void main(){
    vec3 n=normalize(N), eye=vec3(0.,0.,-1.);
    vec3 inside=refract(eye,n,1./1.518);
    vec2 uv=P.xy/2.10+.5;
    vec4 exitData=texture2D(rear,uv);
    float thickness=max(0.,P.z-(exitData.a-.5)/.45);
    vec2 shift=inside.xy*thickness/max(.36,-inside.z);
    vec4 sampleB=texture2D(rear,uv+shift/2.10);
    if(sampleB.a>.01) exitData=sampleB;
    vec3 back=normalize(2.*exitData.rgb-1.);
    vec3 outside=refract(inside,-back,1.518);
    float slope=clamp(n.z,0.,1.);
    vec2 offset=shift*.19+outside.xy*.092;
    vec2 at=P.xy+offset/(1.+5.*length(offset));
    vec3 light=ridge(P.xy+(at-P.xy)*.44);
    vec3 R=reflect(eye,n);
    // Studio strips on opposite sides of the crown.
    vec2 Q=P.xy+.95*R.xy;
    float strip=Q.y-.78*Q.x;
    float key=bell((strip-1.21)/.308)*(1.-smoothstep(-.3,.54,Q.x));
    float low=bell((strip+1.53)/.224)*smoothstep(-.54,.57,Q.x);
    float fres=pow(1.-slope,3.);
    float rim=smoothstep(.981,.999,length(vLocal));
    float edge=.036+.34*bell((slope-.53)/.18)+.14*fres;
    float wall=.108+.14*bell((R.y+.42*R.x-.21)/.25)+.185*bell((P.y-.3*P.x+.43)/.25);
    vec3 c=mix(vec3(wall),light+.53*key+.39*low,smoothstep(.09,.47,slope));
    float side=smoothstep(.997,.99995,length(vLocal));
    c=mix(c,vec3(edge+.21*key+.22*low+wall*.38),rim);
    c=mix(c,light*.77+wall*.66,side);
    #ifdef DUSK
      // The footer has a separate light rig. Transmit its low horizon
      // through the crown and catch a sliver of the warm strip on the rim.
      float beam=at.y+.26*at.x+.45;
      vec3 sky=mix(vec3(.20,.235,.34),vec3(.065,.067,.10),smoothstep(-.6,.45,at.y));
      sky+=vec3(.36,.28,.27)*bell((beam-.07)/.24);
      sky+=vec3(.42,.23,.13)*bell(beam/.11);
      vec3 reflected=reflect(eye,n);
      float sideLight=bell((reflected.y-.48*reflected.x+.56)/.34);
      float stripe=bell((strip-1.41)/.39)*(1.-smoothstep(-.3,.68,Q.x));
      vec3 transmission=sky*.77+light*vec3(.71,.735,.79);
      vec3 softbox=vec3(.82,.9,1.)*stripe*.79+vec3(1.,.81,.63)*low*.65;
      float glint=bell((P.y-.31)/.16)*smoothstep(.27,.71,P.x);
      float reflectedRim=bell((slope-.41)/.23)*.59+.065+fres*.2;
      vec3 bevel=(.22+reflectedRim)*vec3(.67,.76,.87)+softbox*.62+glint*vec3(1.,.75,.46);
      vec3 thicknessLight=vec3(.13,.16,.19)+sideLight*vec3(.21,.21,.23)
        +vec3(.26,.32,.41)*bell((P.y-.82)/.42)
        +vec3(.55,.32,.17)*bell((P.y+.39+.28*P.x)/.33)+glint*vec3(.98,.77,.6);
      c=mix(thicknessLight,transmission+softbox,smoothstep(.12,.58,slope));
      c=mix(c,bevel,rim);
      c=mix(c,thicknessLight+light*.65,side);
      vec3 excess=max(c-.69,vec3(0.));
      c=min(c,vec3(.69))+.31*(1.-exp(-excess/.31));
    #endif
    gl_FragColor=vec4(c,1.);
  }
`;
export function createPrism(canvas, {dusk = false} = {}) {
  const context = canvas.getContext("webgl2", {alpha:true, antialias:true});
  if (!context) throw new Error("WebGL unavailable");
  const renderer = new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  const size = dusk ? 960 : Math.min(1024, Math.max(512, Math.round(Math.min(innerWidth*.8,innerHeight*.56)*devicePixelRatio)));
  renderer.setSize(size,size,false);
  renderer.setClearColor(0,0);
  const target = new THREE.WebGLRenderTarget(size,size);
  const camera = new THREE.OrthographicCamera(-1.05,1.05,1.05,-1.05,.1,10);
  camera.position.z=4;
  const scene=new THREE.Scene();
  const back=new THREE.ShaderMaterial({vertexShader,fragmentShader:exitSurface,side:THREE.BackSide});
  const inner=new THREE.Scene();
  const rearRock=new THREE.WebGLRenderTarget(size,size);
  const far=new THREE.ShaderMaterial({vertexShader,fragmentShader:crystal,side:THREE.DoubleSide,defines:{REAR:1},depthFunc:THREE.GreaterDepth});
  const peak=new THREE.Mesh(massif(),new THREE.ShaderMaterial({vertexShader,fragmentShader:crystal,side:THREE.DoubleSide,uniforms:{farFace:{value:rearRock.texture}}}));
  const near=peak.material;
  inner.add(peak);
  const relief=new THREE.WebGLRenderTarget(size,size,{generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
  const front=new THREE.ShaderMaterial({vertexShader,fragmentShader:glass,defines:dusk ? {DUSK:1} : {},uniforms:{rear:{value:target.texture},inclusion:{value:relief.texture}}});
  const mesh=new THREE.Mesh(crown(),front);
  if (dusk) mesh.rotation.order = "ZYX";
  scene.add(mesh);
  let captured=false, failed=false;
  renderer.debug.onShaderError=()=>{failed=true;};
  return progress => {
    mesh.rotation.y = 2*Math.PI*(progress%1);
    if (dusk) mesh.rotation.z = .205;
    peak.quaternion.copy(mesh.quaternion);
    peak.material=far;
    renderer.setRenderTarget(rearRock);
    renderer.state.buffers.depth.setClear(0);
    renderer.render(inner,camera);
    renderer.state.buffers.depth.setClear(1);
    peak.material=near;
    renderer.setRenderTarget(relief);
    renderer.render(inner,camera);
    mesh.material=back;
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    const snapshot=!dusk && !captured && progress===0 && window.captureCrown;
    if(snapshot){
      renderer.render(inner,camera);
      snapshot(canvas,'peak');
    }
    mesh.material=front;
    renderer.render(scene,camera);
    if(snapshot){snapshot(canvas,"disc");captured=true;}
    if (failed || context.isContextLost()) throw new Error("Prism unavailable");
  };
}
