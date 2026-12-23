// 質感。標準の物理ベース材質に、鱗の凹凸と光る割れ目を足す。
import * as THREE from 'three';
export const time = { value: 0 };
export const NOISE = `
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+1.),f.x),f.y),f.z);}
float fbm(vec3 p){return n3(p)*.55+n3(p*2.1+7.)*.3+n3(p*4.3+3.)*.15;}`;
const BUMP = `
vec3 bumpN(vec3 P,vec3 N,float h){vec3 a=dFdx(P),b=dFdy(P);vec3 r1=cross(b,N),r2=cross(N,a);float d=dot(a,r1);vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(d)*N-g);}`;

/** 鱗の皮膚。style 0=鱗 1=岩と溶岩 2=骨 */
export function skin(o) {
  const m = new THREE.MeshStandardMaterial({ color: o.color, roughness: o.rough ?? .5, metalness: o.metal ?? .2, side: o.side ?? THREE.FrontSide, envMapIntensity: o.env ?? 1, flatShading: !!o.flat });
  const u = m.userData.u = { uT: time, uTip: { value: new THREE.Color(o.tip ?? o.color) }, uBelly: { value: new THREE.Color(o.belly ?? o.color) }, uGlow: { value: new THREE.Color(o.glow ?? 0) }, uAmt: { value: o.amt ?? 0 }, uSize: { value: o.size ?? .3 }, uDeep: { value: o.deep ?? .07 } };
  m.defines = { STYLE: o.style ?? 0, FLOOR: o.floor ? 1 : 0 };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aK;varying vec2 vQ;varying vec2 vK;varying vec3 vO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=uv;vK=aK;vO=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vQ;varying vec2 vK;varying vec3 vO;uniform float uT,uAmt,uSize,uDeep;uniform vec3 uTip,uBelly,uGlow;float gH,gGlow,gFade;${NOISE}${BUMP}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 q=vec3(cos(vQ.x*6.2832)*1.1,sin(vQ.x*6.2832)*1.1,vQ.y*.45); if(vK.x<.5||vK.y<-.5) q=vO*.9; float nr=1.;
#if FLOOR==1
q=vO*.16; nr=smoothstep(.045,.006,length(fwidth(q))); 
#endif

  float big=fbm(q*1.6); vec2 p=vec2(vQ.x*vK.x,vQ.y/uSize); float fw=length(fwidth(p)); gFade=smoothstep(.85,.2,fw);
  float a=p.x+p.y*.5,b=p.x-p.y*.5; vec2 f=fract(vec2(a,b)); float ed=min(min(f.x,1.-f.x),min(f.y,1.-f.y));
  float sc=smoothstep(0.,.32,ed)*.75+(1.-f.x+f.y)*.22; float id=h31(vec3(floor(a),floor(b),3.)); float e2=1.-smoothstep(0.,.1,ed);
  float bm=max(0.,vK.y)*smoothstep(.17,.13,min(vQ.x,1.-vQ.x)); float bf=fract(vQ.y/(uSize*1.9)); float bs=smoothstep(0.,.16,bf)*(1.-.35*bf);
  gGlow=0.; gH=0.;
#if STYLE==0
  if(vK.x<.5){ gH=big*.25; sc=.6; id=.5; e2=0.; }
  else gH=mix(sc,bs*1.3,bm);
  diffuseColor.rgb=mix(diffuseColor.rgb*(.55+.6*id),uTip,smoothstep(.45,1.,sc)*.5*gFade+.12*big); diffuseColor.rgb=mix(diffuseColor.rgb,uBelly*(.5+.6*bs),bm);
  diffuseColor.rgb*=.55+.75*big; gGlow=(e2*gFade*(1.-bm)+bm*(1.-smoothstep(0.,.12,bf))*1.4)*smoothstep(.5,.78,n3(q*1.1+vec3(0,0,-uT*.5)));
#elif STYLE==1
  float w=fbm(q*2.2+fbm(q*1.3)*1.2); float c1=abs(w-.47); float c2=abs(fbm(q*4.4+9.)-.5); float ck=1.-smoothstep(0.,.032,c1); ck=max(ck,(1.-smoothstep(0.,.014,c2))*.35); ck*=smoothstep(.36,.62,n3(q*.7+4.));
  gH=(smoothstep(0.,.09,c1)*1.3+fbm(q*9.)*.7*nr+smoothstep(0.,.06,c2)*.5)*nr; diffuseColor.rgb=mix(uTip,diffuseColor.rgb,smoothstep(.1,.9,big))*(.6+.6*fbm(q*7.));
  gGlow=ck*(.45+.9*smoothstep(.3,.75,n3(q*.9+vec3(0,uT*.25,-uT*.7)))); gGlow=max(gGlow,bm*(1.-smoothstep(0.,.16,bf))*.9);
#else
  float s=fbm(vec3(q.xy*2.5,q.z*7.)); gH=s*1.1+big*.6; diffuseColor.rgb=mix(uTip,diffuseColor.rgb,smoothstep(.25,.65,s*.6+big*.5)); gGlow=smoothstep(.62,.8,n3(q*2.+vec3(0,0,-uT*.6)))*.35;
#endif
}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpN(-vViewPosition,normal,gH*uDeep*mix(STYLE==0?.12:.6,1.,gFade));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uGlow*gGlow*uAmt;');
  };
  return m;
}
/** 翼膜。逆光で透け、血管が浮き、端が破れる */
export function membrane(o) {
  const m = new THREE.MeshStandardMaterial({ color: o.color, roughness: .62, metalness: .05, side: THREE.DoubleSide });
  const u = m.userData.u = { uT: time, uLit: { value: new THREE.Color(o.lit) }, uAmt: { value: o.amt ?? .5 }, uTear: { value: o.tear ?? .1 } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ;uniform float uT,uAmt,uTear;uniform vec3 uLit;float gV,gB;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float t=fract(vQ.x),s=vQ.y,i=floor(vQ.x); vec3 q=vec3(vQ.x*3.,s*5.,1.); float w=fbm(q*1.4);
  float hole=n3(vec3(vQ.x*5.,s*7.,4.)); if(hole<uTear*smoothstep(.25,1.,s)) discard; if(s>1.-uTear*.55*n3(vec3(vQ.x*13.,2.,1.))) discard;
  float v=abs(fract((t-.5)*5.*(.35+s)+w*1.1)-.5); gV=(1.-smoothstep(.0,.09,v))*(1.-s*.6); gV=max(gV,(1.-smoothstep(0.,.05,abs(fbm(q*2.2)-.5)))*.6);
  gB=(1.-gV*.75)*(.35+.65*w)*smoothstep(-.1,.7,s); diffuseColor.rgb*=.5+.8*w; }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uLit*gB*uAmt;');
  };
  m.customProgramCacheKey = () => 'membrane';
  return m;
}
