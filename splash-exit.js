/* How the opening picture gives way to the app (Walid 2026-12-27): calm ways, a random one each time, none twice before all were seen.
   Rules: the picture is never bent, cut or scattered. It always goes as a whole, into light, into the night or behind a door,
   and no piece of a pattern may be left alone on the screen (it could look like a sign that has no place here).
   The splash is drawn once into a picture, and that is shown on a see-through WebGL canvas over the app.
   run() answers false when anything is missing or slow (no WebGL, reduced motion, picture not loaded), and splDone() in index.html uses its plain fade. */
(function () {
'use strict';
const WAIT = 700;                    // longest wait for the picture, in ms
const KEY = 'qa_spexit';

/* every fx() answers a premultiplied colour: alpha 0 shows the app underneath */
const VERT = `attribute vec2 p; varying vec2 v; void main(){ v = p*.5+.5; v.y = 1.-v.y; gl_Position = vec4(p,0.,1.); }`;
const HEAD = `
precision highp float;
varying vec2 v;
uniform sampler2D uSplash;
uniform float uTime, uEnd, uTall;
const vec3 GOLD = vec3(.91,.73,.40), LIGHT = vec3(1.,.93,.74), NIGHT = vec3(.040,.085,.135);
const float TAU = 6.28318;
vec3 splashAt(vec2 q){ return texture2D(uSplash, clamp(vec2(q.x,q.y/uTall),0.,1.)).rgb; }
/* a place in the picture (0..1 both ways) on the screen: the picture is 9:16, as tall as the screen, in the middle */
vec2 place(vec2 a){ return vec2(.5+(a.x-.5)*uTall*.5625, a.y*uTall); }
float hash(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 q){
  vec2 i = floor(q), f = fract(q); f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x), mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x), f.y);
}
/* noise around a circle, without a seam */
float around(float a, float n, float s){ return noise(vec2(cos(a),sin(a))*n+20.+s); }
float ease(float k){ k = clamp(k,0.,1.); return k*k*(3.-2.*k); }
float line(float d, float w){ return smoothstep(w, w*.35, abs(d)); }
float box(vec2 p, vec2 b, float r){ vec2 d = abs(p)-b+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
/* the eight-pointed star: two squares, one turned; below 0 inside */
float star8(vec2 p, float r){ p = abs(p); return min(max(p.x,p.y),(p.x+p.y)*.70711)-r; }
/* stars and crosses, the old tiling; answers how much gold line there is here */
float girih(vec2 p, float w){
  vec2 g = fract(p)-.5; float s = star8(g,.3535), t = star8(g,.20), m = min(abs(s),abs(t));
  vec2 h = fract(p+.5)-.5; m = min(m, abs(star8(h,.135)));
  return line(m,w);
}
vec3 stars(vec2 q, float n){
  vec3 c = vec3(0.);
  for (int i = 0; i < 2; i++) {
    float f = float(i); vec2 g = q*(n+f*8.), id = floor(g), at = vec2(hash(id+f),hash(id+5.))*.7+.15;
    c += vec3(1.,.95,.84)*smoothstep(.075,0.,length(fract(g)-at))*step(.66,hash(id*2.1+f))*(.55+.45*sin(uTime*3.+hash(id)*40.));
  }
  return c;
}
`;
const MAIN = `
void main(){
  vec2 q = vec2(v.x, v.y*uTall); float k = clamp(uTime/uEnd,0.,1.);
  vec4 c = k <= 0. ? vec4(splashAt(q),1.) : clamp(fx(q,k),0.,1.);
  gl_FragColor = vec4(c.rgb, max(c.a, max(c.r, max(c.g, c.b))));
}`;
const STYLES = [
/* light rises from the open mushaf, fills the screen, and the app comes out of it */
{ name: 'light', end: 2.3, src: `
vec4 fx(vec2 q, float k){
  vec2 c = place(vec2(.5,.575)), p = q-c; float r = length(p), a = atan(p.x,-p.y);
  float far = length(vec2(.5,.6*uTall));
  float rays = .5+.5*around(a,7.,uTime*.25), fine = around(a,23.,8.-uTime*.4);
  float up = .55+.45*smoothstep(-.6,.8,cos(a));
  float grow = ease(k/.54), R = grow*far*1.75;
  float veil = smoothstep(R, R-far*.75, r)*ease(k/.10);
  float beam = pow(rays*.7+fine*.3,2.)*exp(-r*1.4/(.25+grow))*up*ease(k/.22)*(1.-ease((k-.45)/.4));
  vec3 pic = splashAt(q);
  pic += pic*beam*1.1 + GOLD*beam*.55;
  vec3 light = mix(LIGHT, GOLD*.95, clamp(r/far*.9,0.,1.))*(.90+.14*(rays-.5)+.08*(fine-.5));
  vec4 col = vec4(mix(pic, light, veil),1.);
  /* the light thins out from the middle */
  float open = ease((k-.40)/.56), S = open*far*1.9, clear_ = smoothstep(S, S-far*.8, r);
  col *= 1.-clear_;
  /* motes of light drift upward */
  for (int i = 0; i < 2; i++) {
    float n = float(i); vec2 g = vec2(q.x,q.y+uTime*(.10+.05*n))*(11.+n*8.), id = floor(g), at = vec2(hash(id+n),hash(id+3.))*.7+.15;
    col.rgb += LIGHT*smoothstep(.10,0.,length(fract(g)-at))*step(.74,hash(id*1.7+n))*ease(k/.2)*(1.-ease((k-.6)/.35))*.75;
  }
  return col;
}` },
/* the arch of the picture lights up, the app shines through it, and we walk in */
{ name: 'arch', end: 2.3, src: `
/* the arch of the picture itself; p.x from its middle, p.y from its tip, for an arch of half width 1; above 0 inside */
float rise(float u){ u = min(u,.9995); return 1.07*(1.-sqrt(1.-u*u)+.155*(1.-exp(-u*8.))*(1.-u*u*u*u)); }
float arch(vec2 p){
  float x = abs(p.x), e = .004, s = (rise(x+e)-rise(max(0.,x-e)))/(e+min(x,e));
  return min(1.-x, x < 1. ? (p.y-rise(x))/sqrt(1.+s*s) : 0.);
}
vec4 fx(vec2 q, float k){
  float w = .390*.5625*uTall; vec2 tip = place(vec2(.5,.041)), mid = place(vec2(.5,.56));
  float go = pow(clamp((k-.54)/.46,0.,1.),2.2), z = 1.+go*4.;
  vec2 b = mid+(q-mid)/z, p = (b-tip)/w; float d = arch(p)*w*z;                /* the whole doorway comes nearer */
  float lit = ease(k/.10), foot = (uTall-tip.y)/w, drawn = mix(foot,-.15,ease(k/.30));
  float seen = smoothstep(drawn-.05,drawn+.12,p.y);
  float shine = ease((k-.16)/.30), clear_ = ease((k-.44)/.40);
  vec3 pic = splashAt(b);
  float inside = smoothstep(-.002,.002,d);
  /* outside: the wall of the picture, a little darker; inside: the picture melts into light, the light into the app */
  vec3 wall = pic*(1.-.35*shine) + GOLD*exp(-max(-d,0.)*13.)*.38*seen*lit;
  float y = (q.y/uTall-.1);
  vec3 light = mix(LIGHT, GOLD*.92, clamp(length((b-place(vec2(.5,.45)))*vec2(1.1,.75))*1.5,0.,1.));
  vec4 in_ = vec4(mix(pic+GOLD*.10*lit, light, shine),1.)*(1.-clear_);
  in_.rgb += GOLD*exp(-max(d,0.)*16./z)*.42*seen*(1.-go);
  vec4 col = mix(vec4(wall,1.), in_, inside);
  float th = .0050*(1.+go*3.);
  col = mix(col, vec4(LIGHT,1.), line(d,th)*seen*lit);
  col = mix(col, vec4(GOLD,1.), line(d+.020*z,th*.55)*seen*lit*.9);
  return col*(1.-ease((k-.93)/.07));
}` },
/* the picture sinks into the night, gold geometry is drawn over it, its stars fill with light, and only the
   gold lines stay over the app for a moment. No piece of the pattern is ever left alone on the screen. */
{ name: 'girih', end: 2.4, src: `
vec4 fx(vec2 q, float k){
  vec2 c = vec2(.5,.5*uTall), p = q-c; float r = length(p), far = length(c), n = 4.;
  vec2 g = p*n+.5, id = floor(g), f = fract(g)-.5;
  float dusk = ease(k/.30), wait = length(id/n)/far, near = star8(f,.3535);
  float drawn = smoothstep(0.,.18, ease((k-.15)/.26)*1.25-r/far);
  float warm = ease((k-.28-wait*.20)/.18);
  float clear_ = smoothstep(0.,.45, ease((k-.44)/.36)*1.5-r/far);          /* the night leaves from the middle outward */
  float gone = smoothstep(0.,.40, ease((k-.62)/.34)*1.45-r/far);           /* and the lines after it */
  vec4 col = vec4(mix(splashAt(q), NIGHT*(1.35-.75*r/far), dusk),1.);
  float core = smoothstep(.02,-.34,near);
  col.rgb += (GOLD*(exp(-abs(near)*14.)*.16+smoothstep(.01,-.12,near)*.45*warm) + LIGHT*core*.55*warm)*drawn;
  col *= 1.-clear_;
  float ln = girih(g, mix(.016,.026,clear_)*(1.-.6*gone))*drawn*(1.-gone);
  vec3 gold = mix(GOLD, vec3(.80,.58,.22), clear_);                         /* deeper gold, so it reads on the bright app */
  col = mix(col, vec4(gold,1.), ln*.96);
  col.rgb += LIGHT*exp(-pow((ease((k-.44)/.36)*1.5-r/far-.12)*7.,2.))*.22*step(.44,k);
  return col;
}` },
/* night falls, a lantern comes down, and its light finds the app */
{ name: 'lantern', end: 2.6, src: `
float wide(float y){                    /* half the lantern's width at height y (0 its middle, -1 top, 1 bottom) */
  if (y < -.98) return 0.;
  if (y < -.86) return .045;
  if (y < -.42) { float t = (y+.86)/.44; return mix(.05,.40,sqrt(t)*(.55+.45*t)); }          /* dome */
  if (y < -.34) return .47;
  if (y < .52) { float t = (y+.34)/.86; return .40+.07*sin(t*3.14159)-.05*t; }              /* glass */
  if (y < .60) return .43;
  if (y < .76) return mix(.30,.20,(y-.60)/.16);
  if (y < .84) return .32;
  return 0.;
}
vec4 lantern(vec2 p, float glow){       /* premultiplied */
  float ring = abs(length(p-vec2(0.,-1.06))-.085)-.018;
  float w = wide(p.y), in_ = smoothstep(.0,.02,w-abs(p.x))*step(.001,w);
  float u = clamp(p.x/max(w,.001),-1.,1.), a = asin(u*.995), lit = .30+.70*cos(a-.45);
  vec3 metal = mix(vec3(.24,.14,.05), vec3(1.,.82,.48), lit*lit);
  bool glass = p.y > -.33 && p.y < .51;
  vec3 c = metal;
  if (glass) {
    float cell = a/3.14159*5.+.5, id = floor(cell), f = fract(cell)-.5, y = (p.y+.33)/.84;
    float rib = max(smoothstep(.40,.45,abs(f)), max(smoothstep(.05,.03,y),smoothstep(.95,.97,y)));
    vec2 s = vec2(f*1.1, (fract(y*3.)-.5)*.95); float st = min(line(star8(s,.27),.045), 1.);
    vec3 pane = mod(id+floor(y*3.),2.) < .5 ? vec3(1.,.66,.24) : vec3(.98,.84,.52);
    float fire = exp(-dot(p-vec2(0.,.12),p-vec2(0.,.12))*5.);
    pane *= (.45+.75*fire)*glow; pane += vec3(1.,.9,.65)*fire*.45*glow;
    c = mix(pane, metal, max(rib,st*.85));
  } else c *= .8+.2*sin(p.y*70.);
  float r = smoothstep(.012,-.006,ring);
  float al = max(in_,r);
  return vec4(mix(vec3(1.,.82,.48)*.8,c,in_)*al, al);
}
vec4 fx(vec2 q, float k){
  float night = ease(k/.34), come = 1.-pow(1.-clamp((k-.06)/.36,0.,1.),3.), away = ease((k-.72)/.28);
  float S = .15, swing = sin(uTime*3.6)*.075*(1.-ease(k*1.5-.2));
  vec2 top = vec2(.5,-.10*uTall), c = vec2(0.,mix(-.26,.44,come)*uTall+.10*uTall*0.) ;
  c.y -= away*.75*uTall;
  mat2 m = mat2(cos(swing),sin(swing),-sin(swing),cos(swing));
  vec2 l = m*(q-top)-(c-vec2(0.,top.y)), p = l/S;       /* it hangs from above the screen */
  vec2 at = top+(c-vec2(0.,top.y))*m; at = vec2(top.x+sin(swing)*(c.y-top.y), top.y+cos(swing)*(c.y-top.y));
  float r = length(q-vec2(at.x,mix(at.y,.44*uTall,away)));
  float flame = .94+.06*noise(vec2(uTime*7.,2.));
  vec4 col = vec4(mix(splashAt(q), NIGHT*.62, night)+stars(q,9.)*.45*night,1.);
  float R = pow(clamp((k-.36)/.60,0.,1.),1.7)*uTall*1.25, soft = .12+R*.45;
  float pool = smoothstep(R+soft*.25, R-soft, r)*step(.36,k);
  col.rgb += vec3(1.,.66,.28)*exp(-r*4.2)*.55*come*flame*(1.-pool);
  col = mix(col, vec4(vec3(1.,.70,.34)*.20*(1.-ease((k-.55)/.35)),0.), pool);
  col.rgb += vec3(1.,.72,.36)*exp(-r*7.)*.38*come*(1.-away);
  /* soft beams through the star holes */
  float a = atan(q.x-at.x,q.y-at.y);
  col.rgb += GOLD*pow(around(a+swing*.7,6.,1.),3.)*exp(-r*3.)*.42*come*(1.-ease((k-.5)/.3));
  float chain = step(p.y,-1.13)*smoothstep(.030,.018,abs(p.x))*(.65+.35*sin(p.y*42.));
  col = mix(col, vec4(GOLD*.75,1.), step(.01,chain)*smoothstep(0.,.5,chain));
  vec4 L = lantern(p, flame); col = col*(1.-L.a)+vec4(L.rgb,L.a);
  return col;
}` },
/* the picture gives way to the last of the night; dawn comes up behind a mosque and brings the app */
{ name: 'dawn', end: 2.6, src: `
float dome(vec2 p, float r){            /* p from the middle of its foot; below 0 inside */
  float tip = max(0.,-p.y/r); float x = abs(p.x)/r;
  float w = tip < .25 ? 1.02+.06*sin(tip*12.) : tip < 1.25 ? 1.06*sqrt(max(0.,1.-pow((tip-.25)/1.0,2.)))*.94+.06*(1.25-tip) : -1.;
  float d = (x-w)*r*.7; d = max(d,p.y);
  float pin = max(abs(p.x)-.006*(1.-.5*smoothstep(1.2,1.6,tip)), max(p.y, -p.y-r*1.62));
  vec2 m = p+vec2(0.,r*1.74); float moon = max(length(m)-r*.13, -(length(m-vec2(r*.055,-r*.035))-r*.11));
  return min(min(d,pin),moon);
}
float minaret(vec2 p, float w, float h){
  float d = box(p+vec2(0.,h*.5),vec2(w,h*.5),0.);
  d = min(d, box(p+vec2(0.,h*.66),vec2(w*1.75,h*.018),.002)); d = min(d, box(p+vec2(0.,h),vec2(w*1.75,h*.016),.002));
  d = min(d, box(p+vec2(0.,h*1.07),vec2(w*.72,h*.07),0.));
  return min(d, dome(p+vec2(0.,h*1.13),w*1.15));
}
float mosque(vec2 p){                   /* p.x from the middle, p.y from the ground, up is minus */
  float d = -p.y-.075-.010*smoothstep(.0,.004,sin(p.x*95.));
  d = min(d, box(p+vec2(0.,.10),vec2(.24,.07),0.));
  d = min(d, dome(p+vec2(0.,.17),.135));
  p.x = abs(p.x);
  d = min(d, dome(p+vec2(-.20,.17),.055)); d = min(d, dome(p+vec2(-.37,.075),.050));
  d = min(d, minaret(p-vec2(.285,0.),.017,.40));
  return min(d, minaret(p-vec2(.455,0.),.013,.27));
}
vec4 fx(vec2 q, float k){
  float night = ease(k/.30), day = ease((k-.22)/.50), y = 1.-q.y/uTall;           /* y: 0 ground, 1 sky */
  float ground = uTall*(1.+.20*(1.-ease((k-.04)/.34))+.55*pow(clamp((k-.70)/.30,0.,1.),2.));
  vec2 sun = vec2(.5, uTall*(1.02-.26*day)); float r = length((q-sun)*vec2(1.,1.15));
  vec3 dark = mix(NIGHT*1.5, NIGHT*.45, y);
  vec3 dawn = mix(vec3(1.,.72,.40), vec3(.80,.42,.36), smoothstep(0.,.30,y));
  dawn = mix(dawn, vec3(.28,.25,.46), smoothstep(.22,.58,y)); dawn = mix(dawn, vec3(.07,.13,.27), smoothstep(.50,1.,y));
  vec3 sky = mix(dark, dawn, day);
  sky += stars(q,9.)*(1.-day*.95)*smoothstep(.12,.4,y);
  sky += vec3(1.,.80,.48)*exp(-r*3.2)*.75*day;
  vec4 col = vec4(mix(splashAt(q), sky, night),1.);
  /* the day clears the sky from the sun outward */
  float R = pow(clamp((k-.52)/.44,0.,1.),1.5)*uTall*1.7, clear_ = smoothstep(R, R-uTall*.62, r)*step(.52,k);
  col *= 1.-clear_;
  col.rgb += vec3(1.,.82,.52)*exp(-r*4.5)*.30*day*(1.-ease((k-.72)/.26));
  float d = mosque(vec2(q.x-.5, q.y-ground)), s = smoothstep(.0022,-.0022,d)*ease((k-.04)/.16);
  vec3 wall = mix(NIGHT*.55, vec3(.16,.085,.09), day)+vec3(1.,.62,.30)*exp(d*70.)*.22*day;
  col = mix(col, vec4(wall,1.), s);
  return col;
}` },
/* two carved doors close softly over the picture, and open on the app */
{ name: 'doors', end: 2.5, src: `
vec3 leaf(vec2 u, float lit){           /* u.x 0 hinge .. 1 middle, u.y screen height in door widths */
  float H = uTall*2., grain = noise(vec2(u.x*46.,u.y*3.))*.5+noise(vec2(u.x*120.,u.y*7.))*.5;
  vec3 wood = mix(vec3(.150,.070,.032), vec3(.330,.170,.080), grain*.75+.12);
  vec2 m = vec2(.5,H*.5); float big = box(u-m,vec2(.40,H*.5-.12),.02);
  vec3 c = wood*(.85+.15*smoothstep(0.,.03,abs(big)));
  vec3 brass = GOLD*(.80+.35*noise(u*9.));
  if (big < -.03) {
    vec2 g = (u-m)*2.6+.5;
    float s = min(star8(fract(g)-.5,.3535), star8(fract(g+.5)-.5,.135)), ln = girih(g,.034);
    c = mix(vec3(.030,.105,.125), wood*1.15, smoothstep(-.01,.01,s));                       /* teal inlay in the stars */
    c *= .82+.18*smoothstep(0.,.06,abs(s));
    c = mix(c, brass, ln*.92);
  }
  c = mix(c, brass, line(big,.016)); c = mix(c, brass*.85, line(big+.03,.008));
  c = mix(c, brass*.9, line(box(u-m,vec2(.47,H*.5-.03),.01),.010));
  /* studs along the frame, and the ring to pull */
  vec2 st = vec2(min(u.x,1.-u.x)-.065, mod(u.y,.21)-.105); float b = length(st);
  c = mix(c, brass*(1.25-22.*max(0.,st.y+.012)), smoothstep(.020,.015,b));
  vec2 h = u-vec2(.865,H*.5); float rg = abs(length(h-vec2(0.,.075))-.070);
  float plate = star8(h,.050);
  c = mix(c, vec3(0.), .45*smoothstep(.035,0.,abs(length(h-vec2(-.012,.095))-.070)));
  c = mix(c, brass, smoothstep(.004,-.002,plate)); c = mix(c, brass*(1.15-.4*step(.0,h.x)), smoothstep(.016,.011,rg));
  return c*lit;
}
vec4 fx(vec2 q, float k){
  float shut = ease(k/.36), open = pow(clamp((k-.46)/.54,0.,1.),1.8);
  float th = (k < .46 ? 1.-shut : ease(open))*1.5708;
  float side = q.x < .5 ? q.x : 1.-q.x, deep = .62;
  float s = sin(th), co = cos(th), u = side/max(.0001,.5*co-side*s*deep);
  bool on = side < .5*co/(1.+s*deep) && u >= 0. && u <= 1.;
  float z = 1.+u*s*deep, y = (q.y-.5*uTall)*z+.5*uTall;
  on = on && y > -.001 && y < uTall+.001;
  float before = step(k,.46);
  vec4 back = before > .5 ? vec4(splashAt(q)*(1.-.45*shut),1.) : vec4(0.,0.,0.,.35*(1.-open));
  /* light comes through the opening */
  float gap = .5*co/(1.+s*deep), light = (1.-before)*(1.-ease((k-.62)/.34));
  back.rgb += LIGHT*light*(.75*exp(-abs(q.x-.5)*7.)+.25);
  vec4 col = back;
  if (on) {
    vec3 c = leaf(vec2(u,y*2.), 1.-.62*s);
    c += LIGHT*exp(-(1.-u)*9.)*.32*light*(1.-s*.5);
    col = mix(vec4(c,1.), col, ease((k-.86)/.12));
  }
  /* the seam glows before they open */
  float seam = exp(-abs(q.x-.5)*70.)*ease((k-.32)/.12)*(1.-ease((k-.48)/.14));
  col.rgb += LIGHT*seam*.95 + GOLD*exp(-abs(q.x-.5)*10.)*.22*ease((k-.32)/.12)*(1.-ease((k-.50)/.2));
  return col;
}` }
];

/* ---------- the picture ---------- */
/* The splash is drawn again on a canvas from its own parts: the colours behind, the picture and the full loading bar. */
async function photograph(sp) {
  const img = sp.querySelector('.zfrm img'); if (!img || !img.complete || !img.naturalWidth) throw new Error('no picture');
  const W = sp.clientWidth, H = sp.clientHeight, d = Math.min(2, window.devicePixelRatio || 1), base = sp.getBoundingClientRect();
  const at = e => { const r = e.getBoundingClientRect(); return [r.left - base.left, r.top - base.top, r.width, r.height]; };
  const cv = document.createElement('canvas'); cv.width = Math.round(W * d); cv.height = Math.round(H * d);
  const x = cv.getContext('2d'); x.scale(cv.width / W, cv.height / H);
  const back = x.createLinearGradient(0, 0, 0, H), stops = [...getComputedStyle(sp).backgroundImage.matchAll(/(rgba?\([^)]*\))(?:\s+([\d.]+)%)?/g)];
  if (!stops.length) throw new Error('no colours');
  stops.forEach((s, i) => back.addColorStop(s[2] ? s[2] / 100 : i / Math.max(1, stops.length - 1), s[1]));
  x.fillStyle = back; x.fillRect(0, 0, W, H);
  const [ix, iy, iw, ih] = at(img);
  if (iw < W - 1) {                                                          // a wide screen: the sides of the picture melt away, like the mask in index.html
    const c = document.createElement('canvas'); c.width = Math.round(iw * d); c.height = Math.round(ih * d);
    const y = c.getContext('2d'), g = y.createLinearGradient(0, 0, c.width, 0);
    [[0, 0], [.14, 1], [.86, 1], [1, 0]].forEach(([o, a]) => g.addColorStop(o, 'rgba(0,0,0,' + a + ')'));
    y.drawImage(img, 0, 0, c.width, c.height); y.globalCompositeOperation = 'destination-in'; y.fillStyle = g; y.fillRect(0, 0, c.width, c.height);
    x.drawImage(c, ix, iy, iw, ih);
  } else x.drawImage(img, ix, iy, iw, ih);
  const bar = sp.querySelector('.zbar');
  if (bar) {
    const orn = bar.querySelector('.zo'), src = orn && getComputedStyle(orn).backgroundImage.match(/^url\("(data:[^"]+)"\)$/);
    if (src) { const o = new Image(); o.src = src[1]; await o.decode(); x.drawImage(o, ...at(orn)); }
    const [tx, ty, tw, th] = at(bar.querySelector('.zt')), [fx, fy, fw, fh] = at(bar.querySelector('.zt i'));
    x.beginPath(); x.roundRect(tx + .75, ty + .75, tw - 1.5, th - 1.5, 9); x.fillStyle = '#0b1626b0'; x.fill(); x.strokeStyle = '#b2985c'; x.lineWidth = 1.5; x.stroke();
    const g = x.createLinearGradient(fx, 0, fx + fw, 0); g.addColorStop(0, '#c9983c'); g.addColorStop(.6, '#e6bf62'); g.addColorStop(1, '#fff0a8');
    x.beginPath(); x.roundRect(fx, fy, fw, fh, 9); x.fillStyle = g; x.fill();
    const word = bar.querySelector('b'), s = getComputedStyle(word), [wx, wy, ww, wh] = at(word);
    x.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily; x.fillStyle = s.color; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.direction = s.direction;
    x.shadowColor = '#000a'; x.shadowBlur = 4 * d; x.shadowOffsetY = d;
    const m = x.measureText(word.textContent), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
    x.fillText(word.textContent, wx + ww / 2, wy + (wh - up - down) / 2 + up);
  }
  return cv;
}

/* ---------- drawing ---------- */
function engine(style) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:101;pointer-events:none;display:block';
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) throw new Error('no webgl');
  const prog = gl.createProgram();
  [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, HEAD + style.src + MAIN]].forEach(([type, src]) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  });
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('shader ' + gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U = n => gl.getUniformLocation(prog, n), uTime = U('uTime');
  const texture = (unit, pic) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    [['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE'], ['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR']].forEach(([k, val]) => gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl[val]));
  };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.uniform1f(U('uEnd'), style.end); gl.uniform1i(U('uSplash'), 0);
  return {
    canvas,
    load(pic) {
      canvas.width = pic.width; canvas.height = pic.height; gl.viewport(0, 0, pic.width, pic.height);
      texture(0, pic); gl.uniform1f(U('uTall'), pic.height / pic.width);
      if (gl.getError()) throw new Error('texture');
    },
    draw(t) { gl.uniform1f(uTime, t); gl.drawArrays(gl.TRIANGLES, 0, 3); },
    free() { canvas.remove(); try { gl.getExtension('WEBGL_lose_context').loseContext(); } catch (e) { /* the browser frees it later */ } }
  };
}

/* a shuffled deck, so none comes back before all have been seen */
function next() {
  const n = STYLES.length, mix = () => { const d = STYLES.map((_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; };
  let s = null; try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* no storage */ }
  if (!s || !Array.isArray(s.d) || s.d.length !== n || new Set(s.d).size !== n || !s.d.every(x => STYLES[x])) s = { d: mix(), p: 0 };
  if (!(s.p >= 0 && s.p < n)) { const last = s.d[n - 1]; s = { d: mix(), p: 0 }; if (s.d[0] === last) s.d.reverse(); }
  const pick = s.d[s.p]; s.p++;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* no storage */ }
  return pick;
}

const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
let made = null;                     // the engine, built while the opening screen is still standing
const make = i => { const style = STYLES[i === undefined ? next() : i]; made = { style, gl: engine(style) }; };
function prepare(i) { if (made || calm()) return; try { make(i); } catch (e) { /* run() will say no */ } }

/* answers true when the screen has gone, false when splDone() should fade it itself. half() is called when the app has become the brighter part */
async function run(sp, half) {
  if (calm() || document.hidden || !sp.isConnected) { if (made) made.gl.free(); made = null; return false; }
  let timer = 0;
  try {
    if (!made) make();
    const { style, gl } = made;
    const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('slow')), WAIT); });
    const pic = await Promise.race([photograph(sp), limit]); clearTimeout(timer);
    if (!sp.isConnected) throw new Error('gone');
    gl.load(pic); gl.draw(0);
    document.body.appendChild(gl.canvas);
    await new Promise((ok, no) => {
      let start = 0, told = false;
      const stop = setTimeout(ok, style.end * 1000 + 1200);   // never stay longer, even if frames stop
      const frame = now => {
        try {
          if (!start) { start = now; sp.style.display = 'none'; }
          const t = (now - start) / 1000;
          if (t >= style.end) { clearTimeout(stop); ok(); return; }
          if (!told && t > style.end * .6) { told = true; if (half) half(); }
          gl.draw(Math.max(.0001, t)); requestAnimationFrame(frame);
        } catch (e) { clearTimeout(stop); no(e); }
      };
      requestAnimationFrame(frame);
    });
    gl.free(); made = null;
    return true;
  } catch (e) {
    clearTimeout(timer); if (made) made.gl.free(); made = null; sp.style.display = '';
    return false;
  }
}

window.SplashExit = { prepare, run, photograph, engine, STYLES };
})();
