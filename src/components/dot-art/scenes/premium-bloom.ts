import { defineScene, type Camera, type OverlayCell, type Vec3 } from "../core/types";

/**
 * The invite page's flower, set in type. "Welcome to Coere Premium" types
 * itself, folds into a seed, buds and opens into a flower of Coere blue
 * whose petals carry the phrase and "sponsored by Coere". Then it only breathes: a slow turn, a light sweep and now and then a few
 * letters drifting off on the air. The opening plays once (`intro`); the
 * 30 second calm after it is what repeats. Started from the dot-art
 * skill's bloom scene.
 *
 * Beats (s): type 0.25 to 1.9 | fold 2.3 to 2.65 | bud 2.6 to 4.2 |
 * open 3.55 to 8.0 | calm 8.4 to 38.4, looping.
 */
const HELLO = "Welcome to Coere Premium";
const INTRO = 8.4;
const CALM = 30;
const DIM: Vec3 = [0.64, 0.69, 0.99];

/** Side on for the bud, tipping forward as it opens so the face reads. */
function bloomCamera(t: number): Camera {
  const k = Math.min(1, Math.max(0, (t - 3.1) / 3.2)), e = k * k * (3 - 2 * k);
  const el = 0.52 + 0.43 * e, d = 5.7, sway = Math.sin((t / CALM) * Math.PI * 2);
  return { eye: [sway * 0.3, 0.35 + Math.sin(el) * d, Math.cos(el) * d], target: [0, 0.5 - 0.22 * e, 0], minAspect: 1.3, fov: 31, near: 3, far: 8.5 };
}

export const premiumBloom = defineScene({
  id: "premiumBloom",
  title: "Coere Premium bloom",
  loop: INTRO + CALM,
  intro: INTRO,
  background: "#0b0a12",
  poster: 8.5,
  samples: 4,
  camera: bloomCamera,
  sources: [
    {
      type: "surface",
      count: 600000,
      uniforms: {},
      common: /* glsl */ `
        const int PETALS=19;
        const float CALM=${CALM.toFixed(1)};
        float grow(float t){ return eout(seg(t,2.6,4.2)); }
        // layer 0 = outer ring of 5, 1 = middle 5, 2 = inner 5, 3 = heart 4
        void petalInfo(int k,out float layer,out float az,out float len,out float wid,out float delay){
          if(k<5){ layer=0.; az=float(k)*TAU/5.; len=1.62; wid=.70; }
          else if(k<10){ layer=1.; az=float(k-5)*TAU/5.+.63; len=1.34; wid=.60; }
          else if(k<15){ layer=2.; az=float(k-10)*TAU/5.+.2; len=1.02; wid=.50; }
          else { layer=3.; az=float(k-15)*TAU/4.+.8; len=.74; wid=.40; }
          float h=hash11(float(k)*3.7+1.); az+=(h-.5)*.22; len*=.93+.14*h; delay=layer*.5+h*.28;
        }
        float openness(float t,float delay){ return eio(seg(t,3.55+delay,5.8+delay*1.25)); }
        // Point on petal k at (u across -1..1, v along 0..1).
        vec3 petal(int k,vec2 uv,float t){
          float layer,az,len,wid,delay; petalInfo(k,layer,az,len,wid,delay);
          float open=openness(t,delay);
          float breathe=.03*sin(TAU*t/5.+float(k));                      // 6 breaths a calm
          float full=layer<.5?1.:layer<1.5?.74:layer<2.5?.46:.26;         // inner layers never open all the way
          float o=sat(open*full+breathe*open);
          float u=uv.x, v=uv.y, r=.035+layer*.012, z=.02;
          const int N=10; float dv=v/float(N);
          for(int i=0;i<N;i++){
            float s=(float(i)+.5)*dv;
            float closed=mix(.98,-.86,smoothstep(0.,1.,s));               // egg profile
            float opened=mix(.55,1.38+.62*s*s*s,smoothstep(0.,.7,s));     // sweeps out, tip reflexes
            float a=mix(closed,opened,o);
            r+=sin(a)*dv*len; z+=cos(a)*dv*len;
          }
          float ou=(v-.64)/(v<.64?.70:.372);
          float outline=sqrt(max(0.,1.-pow(abs(ou),v<.64?1.7:2.5)));
          float x=u*wid*outline*mix(1.,1.16,o);
          float R=max(r,.0)+mix(.10,.42,o);
          float th=clamp(x/R,-1.55,1.55);
          float wrap=mix(1.,.36,o);
          vec2 flatP=vec2(r,x), wr=vec2(r*cos(th),(r+.10)*sin(th));
          vec2 P=mix(flatP,wr,wrap);
          float cup=(.46-.62*o*v)*u*u*outline*.6;
          float ruffle=.085*o*v*v*sin(u*4.6+float(k)*1.7+sin(v*5.))+.03*o*v*sin(u*11.+float(k));
          z+=cup*.6*o+ruffle;
          float c=cos(az),s=sin(az);
          return vec3(P.x*c-P.y*s, z, P.x*s+P.y*c);
        }
        const vec3 AIR=normalize(vec3(1.,.55,-.2));
      `,
      glsl: /* glsl */ `
        void surface(int i,int n,vec4 rnd,inout Pt p){
          float t=u_time, g=grow(t);
          if(t<2.58){ p.alpha=0.; return; }
          int core=int(float(n)*.07);
          vec3 pos,nrm,col; float tone; float loose=0.;
          vec3 L=normalize(vec3(-.55,.72,.42)), L2=normalize(vec3(.9,.2,-.3));
          // One whole turn per calm, so the calm loops.
          float spin=1.55+t*TAU/CALM;
          // A slow light sweep across the face, twice a calm.
          float sweepA=TAU*t/CALM*2.;
          bool isCore=i<core;
          float tipV=0.;
          if(isCore){ // a pale stamen dome
            float a=rnd.x*TAU, y=rnd.y*2.-1.; float rr=sqrt(1.-y*y);
            vec3 s=vec3(rr*cos(a),y*1.05,rr*sin(a));
            float bump=.05*sin(s.x*22.)*sin(s.z*22.+s.y*9.);
            // It waits inside the bud and rises as the petals part.
            pos=s*(.262+bump*.4)*mix(.05,1.,eout(seg(t,4.2,5.8)))+vec3(0.,.10,0.);
            nrm=normalize(s+vec3(0.,.2,0.));
            float d=wrapDiff(nrm,L,.5);
            col=mix(vec3(.55,.42,.20),vec3(1.,.90,.66),d); tone=.26+.62*d;
          } else {
            int k=i%PETALS; // every petal gets the same budget
            vec2 uv=vec2(rnd.x*2.-1.,pow(rnd.y,.8));
            tipV=uv.y;
            float e=.012;
            pos=petal(k,uv,t);
            // One sided differences: three petal() calls, not five, so the shader compiles and runs lighter.
            vec2 sd=vec2(uv.x>.98?-e:e,uv.y>.98?-e:e);
            vec3 du=(petal(k,uv+vec2(sd.x,0.),t)-pos)*sign(sd.x);
            vec3 dv=(petal(k,uv+vec2(0.,sd.y),t)-pos)*sign(sd.y);
            nrm=normalize(cross(du,dv)+1e-6);
            float layer,az,len,wid,delay; petalInfo(k,layer,az,len,wid,delay);
            float open=openness(t,delay);
            vec3 wn=nrm; wn.xz=rot(-spin)*wn.xz; vec3 wp=pos; wp.xz=rot(-spin)*wp.xz;
            wn=faceView(wn,wp);
            float d=wrapDiff(wn,L,.12), d2=wrapDiff(wn,L2,.1);
            float shelf=layer<2.5?mix(.10,.42,step(1.5,layer)):.05;      // the next ring in shades this one
            float ao=mix(.10,1.,smoothstep(shelf*.6,shelf+.52,uv.y+.35*(1.-open)));
            ao*=.86+.14*cos(uv.x*2.2);
            ao*=mix(1.,.80,open*smoothstep(.75,1.,abs(uv.x)));
            float rim=fresnel(wn,normalize(u_eye-wp),2.5);
            float vein=.5+.5*sin(uv.x*26.+sin(uv.y*7.)*1.2);
            float sweep=.5+.5*cos(atan(wp.z,wp.x)-sweepA);
            tone=(.05+.86*d*d*d+.16*d+.16*d2+.10*rim)*ao;
            tone*=mix(1.,.93,vein*open*uv.y);
            tone+=.16*smoothstep(.5,1.,uv.y)*d;
            tone*=mix(.86,1.08,sweep*open);
            // deep indigo throat, Coere blue, periwinkle, a near white tip
            float w=sat(uv.y*.80+.26*d-.12+(hash11(float(k))-.5)*.12);
            col=ramp4(w,vec3(.07,.08,.44),vec3(.22,.30,1.),vec3(.48,.56,1.),vec3(.86,.89,1.));
            col=mix(col*.7,col,smoothstep(0.,.55,tone))+vec3(.82,.85,1.)*.16*smoothstep(.72,1.,tone);
          }
          pos*=mix(.02,1.,g); pos.y+=mix(.16,0.,g);
          pos.xz=rot(-spin)*pos.xz;

          // Now and then a letter leaves a petal's outer half and drifts off.
          // Each leaves once a calm, inside it, and is gone 3 s later, so
          // nothing is in the air where the calm wraps.
          float hl=hash11(float(i)*.7311+3.);
          if(!isCore && t>8.6 && hl<.0034 && tipV>.45){
            float rel=8.6+(hl/.0034)*(CALM-3.4);
            float a=t-rel;
            if(a>0. && a<3.){
              loose=1.;
              // A cheap wander instead of curl noise: each letter sways on its own phase.
              float ph=rnd.z*6283.;
              vec3 c=vec3(sin(a*1.7+ph),sin(a*1.3+ph*1.7),cos(a*1.5+ph*.6))*.6;
              pos+=AIR*(a*.22+a*a*.16)*(.7+.6*rnd.z)+c*(.10*a);
              p.alpha=.85*(1.-smoothstep(1.6,3.,a));
              tone=max(tone*.9,.35);
            }
          }
          p.pos=pos; p.nrm=nrm; p.color=col; p.tone=tone; p.flag=loose; p.size=loose>.5?1.:1.25;
        }`,
    },
  ],
  overlay: (t, g) => {
    const out: OverlayCell[] = [];
    const row = Math.round(g.rows * 0.53), mid = Math.round(g.cols / 2);
    if (t < 0.25) return out;
    if (t < 2.3) {
      const n = Math.min(HELLO.length, Math.floor((t - 0.25) / 0.068));
      const left = mid - Math.floor(HELLO.length / 2);
      for (let i = 0; i < n; i++) out.push({ col: left + i, row, char: HELLO[i], color: [0.86, 0.89, 1] });
      if (Math.floor(t * 4) % 2 === 0) out.push({ col: left + n, row, char: "_", tone: 0.8 });
    } else if (t < 2.65) {
      const k = (t - 2.3) / 0.35, half = Math.ceil((HELLO.length / 2) * (1 - k));
      const G = "coerepremium+*";
      for (let i = -half; i <= half; i++) out.push({ col: mid + i, row, char: G[Math.abs((i * 7 + Math.floor(t * 30)) % G.length)], tone: 0.9, color: DIM });
    }
    return out;
  },
  style: {
    cell: [4, 7],
    mark: "glyph",
    gain: 1.08,
    gamma: 1.05,
    color: { by: "source", shade: 0.6 },
    glyph: {
      ramp: "  ..::;;~+iixccoollrrss#",
      message: "Welcome to Coere Premium  sponsored by Coere  ",
      fill: "hybrid",
      detail: 0.8,
      under: 0.2,
      messageAbove: 0.72,
      rowShift: 5,
      edges: 0.5,
      glitch: 0.34,
      glitchUntil: 6.7,
      looseChars: "welcometocoerepremium",
      weights: [400, 500, 700],
      fontScale: 1,
    },
  },
  bloom: { strength: 0.42 },
  pointer: { mode: "glow", radius: 110, strength: 0.45 },
});

/**
 * The same flower for a phone sized frame: no glow pass and no scramble,
 * so its shaders compile in less time and each frame does less. The edges
 * and the detail pass stay, since they keep the petals' outlines at a
 * phone's few rows of letters.
 */
export const premiumBloomPhone = defineScene({
  ...premiumBloom,
  id: "premiumBloomPhone",
  bloom: undefined,
  // Fewer, larger points: a tenth of the count still closes the petals.
  sources: premiumBloom.sources.map((s) => (s.type === "surface" ? { ...s, glsl: s.glsl.replace("p.size=loose>.5?1.:1.25;", "p.size=loose>.5?1.:1.7;") } : s)),
  style: { ...premiumBloom.style, gain: 1.15, gamma: 1.15, glyph: { ...premiumBloom.style.glyph, edges: 0, glitch: 0, under: 0.34 } },
});
