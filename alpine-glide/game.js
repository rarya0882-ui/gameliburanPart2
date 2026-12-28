/* Alpine Glide: Endless December. Plain JavaScript + three.js r128, no build step.
   World layout: the skier travels down -Z. Everything on the hill is stored as
   (u, d): u = metres right of the trail centre, d = metres down the trail.
   Because of that the whole mountain can be reshaped live from the sliders. */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
const TAU = Math.PI * 2;
const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches || Q.has('touch');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (isTouch) document.body.classList.add('touch');
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const store = {
  get(k, d) { try { const v = localStorage.getItem('alpineglide.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('alpineglide.' + k, JSON.stringify(v)); } catch (e) {} }
};

/* ---------------------------------------------------------------- sound */
const audio = {
  ctx: null, muted: store.get('muted', false),
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try {
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 1;
      const comp = c.createDynamicsCompressor(); this.master.connect(comp); comp.connect(c.destination);
      const n = c.sampleRate * 2, buf = c.createBuffer(1, n, c.sampleRate), a = buf.getChannelData(0);
      let b = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = .97 * b + w * .1; a[i] = b + w * .25; }
      this.noise = buf;
      const loop = (type, f, q) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.master); s.start(0, Math.random()); return { f: fl.frequency, g: g.gain }; };
      this.carve = loop('bandpass', 1200, .8); this.wind = loop('lowpass', 300, .7); this.rumble = loop('lowpass', 90, 1);
      this.music = c.createGain(); this.music.gain.value = .5; this.music.connect(this.master);
      this.next = c.currentTime + .1; this.step = 0;
      setInterval(() => this.schedule(), 90);
    } catch (e) { this.ctx = null; }
  },
  setMuted(m) { this.muted = m; store.set('muted', m); if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, .05); },
  loops(speed, carve, ground, wind, rumble, on) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.carve.g.setTargetAtTime(on && ground ? .05 + speed * .1 + carve * .22 : 0, t, .06);
    this.carve.f.setTargetAtTime(900 + carve * 1500 + speed * 700, t, .06);
    this.wind.g.setTargetAtTime(on ? .05 + speed * .12 + wind * .35 + (ground ? 0 : .1) : .03, t, .2);
    this.wind.f.setTargetAtTime(260 + wind * 700 + speed * 350, t, .2);
    this.rumble.g.setTargetAtTime(on ? rumble * 1.6 : 0, t, .2);
  },
  tone(type, f0, f1, dur, vol, when, out) {
    if (!this.ctx || this.muted) return; const c = this.ctx, t = (when || c.currentTime), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * .8);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(out || this.master); o.start(t); o.stop(t + dur + .02);
  },
  hit(f, dur, vol) {
    if (!this.ctx || this.muted) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; fl.type = 'lowpass'; fl.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur);
  },
  chime(n) { const s = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21][Math.min(n, 9)]; const f = 523.25 * Math.pow(2, s / 12); this.tone('sine', f, f, .5, .14); this.tone('sine', f * 2, f * 2, .3, .05); },
  jump(big) { this.tone('triangle', 200, big ? 620 : 420, .28, .13); this.hit(1800, .2, .2); },
  land(p) { this.tone('sine', 130, 46, .2, .1 + p * .16); this.hit(900, .25, .2 + p * .3); },
  crash() { this.tone('triangle', 170, 48, .3, .22); this.hit(1300, .5, .7); },
  trick() { [0, 4, 7, 12].forEach((s, i) => this.tone('triangle', 523 * Math.pow(2, s / 12), 523 * Math.pow(2, s / 12), .35, .1, this.ctx && this.ctx.currentTime + i * .05)); },
  fanfare() { [0, 4, 7, 12, 16].forEach((s, i) => { const f = 523 * Math.pow(2, s / 12); this.tone('triangle', f, f, 1.3, .14, this.ctx && this.ctx.currentTime + i * .1); }); },
  schedule() { // small generated tune: bass, bells, brushed shaker
    const c = this.ctx; if (!c || c.state !== 'running') return;
    if (this.next < c.currentTime) this.next = c.currentTime + .05;
    const { prog, bpm } = TR.music, spb = 60 / bpm / 2;
    while (this.next < c.currentTime + .25) {
      const i = this.step++, bar = (i >> 3) % 8, ch = prog[bar >> 1], e = i & 7, hz = s => 261.63 * Math.pow(2, s / 12), t = this.next;
      if (e === 0 || e === 5) this.tone('triangle', hz(ch[0] - 24), hz(ch[0] - 24), .7, .22, t, this.music);
      const pat = [0, 2, 1, 3, 2, 3, 1, 2][(e + bar * 3) & 7];
      if ((i * 7 + bar) % 5 !== 0) this.tone('sine', hz(ch[pat] + 12), hz(ch[pat] + 12), .6, .07, t, this.music);
      if (e === 4 || (bar === 7 && e > 4)) this.tone('sine', hz(ch[(e + bar) & 3] + 24), hz(ch[(e + bar) & 3] + 24), .8, .035, t, this.music);
      this.next += spb;
    }
  }
};

/* ---------------------------------------------------------------- tracks */
// zones: [id, start, end]. defs: gen = which obstacle layout, env = the weather it drifts to.
const TRACKS = [
  { name: 'December Mountain', short: 'December', line: 'One mountain, one long December day.', run: '1,800 m, sunrise to northern lights', look: 0, seed: 77, trees: ['tree0', 'tree1', 'tree2'], buddy: 'snowman', lamp: 'lamp', lampC: 0xffb45e, house: 'cabin', gates: ['gateR', 'gateB'], lift: true, ice: 0,
    rock: '#4d6394', tint: '#ffffff', tintK: 0, labels: { snow: 'Snowfall', trees: 'Forest' }, music: { bpm: 112, prog: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]] },
    zones: [['cruise', 0, 280], ['slalom', 280, 640], ['jumps', 640, 1020], ['pines', 1020, 1360], ['storm', 1360, 1600], ['sprint', 1600, 1800]],
    defs: { cruise: { name: 'Morning Mile', gen: 'cruise', env: { time: 8.6, snow: .08, wind: 0, fog: .05 } }, slalom: { name: 'Slalom', gen: 'slalom', env: { time: 12.5, snow: 0, wind: .08, fog: .02 } }, jumps: { name: 'Jump Park', gen: 'jumps', env: { time: 17.35, snow: .05, wind: .1, fog: .08 } },
      pines: { name: 'Pine Alley', gen: 'pines', env: { time: 18.9, snow: .55, wind: -.15, fog: .22 } }, storm: { name: 'Blizzard Ridge', gen: 'storm', gust: 1, env: { time: 20.5, snow: 1, wind: .9, fog: .55 } }, sprint: { name: 'Northern Lights', gen: 'sprint', env: { time: 22.6, snow: .05, wind: .05, fog: 0 } } } },
  { name: 'Cherry Blossom Valley', short: 'Blossom', line: 'The last snow of spring.', run: '1,800 m, morning petals to lantern night', look: 1, seed: 412, trees: ['sak0', 'sak1', 'sak0', 'sak1', 'tree2'], buddy: 'snowman', lamp: 'chochin', lampC: 0xff8a52, house: 'shrine', gates: ['torii', 'torii'], lift: false, ice: 0,
    rock: '#5f8478', tint: '#ffcfdc', tintK: .34, labels: { snow: 'Petals', trees: 'Cherry trees' }, music: { bpm: 96, prog: [[0, 2, 7, 9], [9, 12, 14, 19], [5, 9, 12, 14], [7, 12, 14, 19]] },
    zones: [['lane', 0, 300], ['torii', 300, 680], ['bamboo', 680, 1000], ['leap', 1000, 1360], ['petals', 1360, 1600], ['night', 1600, 1800]],
    defs: { lane: { name: 'Blossom Lane', gen: 'cruise', env: { time: 8.4, snow: .3, wind: .05, fog: .05 } }, torii: { name: 'Torii Slalom', gen: 'slalom', env: { time: 11.5, snow: .22, wind: .1, fog: 0 } }, bamboo: { name: 'Bamboo Grove', gen: 'pines', trees: ['bam'], env: { time: 14.8, snow: .08, wind: -.12, fog: .22 } },
      leap: { name: 'Sunset Leap', gen: 'jumps', env: { time: 17.4, snow: .35, wind: .1, fog: .06 } }, petals: { name: 'Petal Storm', gen: 'storm', gust: 1, env: { time: 18.8, snow: 1, wind: .85, fog: .12 } }, night: { name: 'Lantern Night', gen: 'sprint', env: { time: 21.4, snow: .3, wind: .08, fog: 0 } } } },
  { name: 'Blue Glacier', short: 'Glacier', line: 'Ice caves, crevasses and penguins.', run: '1,800 m, through the ice to the polar lights', look: 2, seed: 903, trees: ['ice0', 'ice1', 'ice0'], buddy: 'penguin', lamp: 'crystal', lampC: 0x48c8ff, house: 'igloo', gates: ['gateR', 'gateB'], lift: false, ice: 1,
    rock: '#3f7ea6', tint: '#b8f0f5', tintK: .3, labels: { snow: 'Snowfall', trees: 'Ice spires' }, music: { bpm: 88, prog: [[0, 7, 11, 14], [4, 11, 14, 19], [9, 12, 16, 23], [5, 12, 16, 19]] },
    zones: [['flats', 0, 280], ['cave', 280, 600], ['crystal', 600, 920], ['crev', 920, 1290], ['deep', 1290, 1580], ['polar', 1580, 1800]],
    defs: { flats: { name: 'Penguin Flats', gen: 'cruise', env: { time: 7.6, snow: .1, wind: .05, fog: .04 } }, cave: { name: 'Blue Cave', gen: 'cave', cave: 1, env: { time: 11, snow: 0, wind: 0, fog: .04 } }, crystal: { name: 'Crystal Slalom', gen: 'slalom', env: { time: 13.5, snow: .05, wind: .12, fog: 0 } },
      crev: { name: 'Crevasse Field', gen: 'crev', env: { time: 17.35, snow: .08, wind: -.15, fog: .08 } }, deep: { name: 'Crystal Cave', gen: 'cave', cave: 2, env: { time: 20.6, snow: 0, wind: 0, fog: .04 } }, polar: { name: 'Polar Lights', gen: 'sprint', env: { time: 22.8, snow: .08, wind: .1, fog: 0 } } } }
];
let trackNo = 0, TR = TRACKS[0], easy = store.get('easy', true), guest = -1;
if (store.get('best.run', 0) && !store.get('best.run.0.real', 0)) store.set('best.run.0.real', store.get('best.run', 0)); // keep bests from the first version
if (store.get('best.endless', 0) && !store.get('best.endless.0.real', 0)) store.set('best.endless.0.real', store.get('best.endless', 0));
const bestKey = m => 'best.' + m + '.' + trackNo + '.' + (easy ? 'easy' : 'real');
const topRun = t => Math.max(store.get('best.run.' + t + '.easy', 0), store.get('best.run.' + t + '.real', 0));
const isOpen = t => t === 0 || t === guest || Q.has('unlock') || Q.has('film') || topRun(t - 1) >= BRONZE;
const BRONZE = 1600;

/* ---------------------------------------------------------------- environment */
// T = where the sliders say the mountain should be, E = where it is right now.
const DEF = { time: 8.6, snow: .08, wind: 0, fog: .05, trees: .6, width: 13, curves: 1, hills: 1 };
const E = Object.assign({}, DEF), T = Object.assign({}, DEF);
const TRACK = ['trees', 'width', 'curves', 'hills'];
let auto = true, mapVer = 1;
const isCustom = () => !auto || TRACK.some(k => Math.abs(T[k] - DEF[k]) > .001);
const PRESETS = [
  ['Whole day', null],
  ['Bluebird', { time: 11, snow: 0, wind: .05, fog: 0 }],
  ['Golden hour', { time: 17.35, snow: .06, wind: .12, fog: .1 }],
  ['Snowfall', { time: 14.5, snow: .7, wind: .12, fog: .3 }],
  ['Blizzard', { time: 15.5, snow: 1, wind: -.95, fog: .75 }],
  ['Northern lights', { time: 22.5, snow: .05, wind: .05, fog: 0 }]
];
const K = [ // hour, sky top, horizon, sun colour, sun power, ambient sky, ambient ground, ambient power
  [0, '#0a1436', '#2f4c86', '#b4ccff', .34, '#7f9cec', '#46589c', .52],
  [5, '#0d1a44', '#3c5490', '#b4ccff', .3, '#7f9cec', '#46589c', .52],
  [6.4, '#4468b4', '#ffbf9c', '#ffae84', .52, '#b8c2f0', '#8a86ba', .56],
  [8.6, '#2f7fd0', '#cbe6f7', '#ffeccb', .58, '#bfd8ff', '#8fb0dc', .55],
  [12.5, '#1f70c8', '#cfe9f8', '#fff4df', .52, '#b9d4fb', '#8aaedb', .52],
  [15.8, '#3f88d0', '#ffe9c6', '#ffdca4', .6, '#c4d4fa', '#94a9d6', .53],
  [17.4, '#4f6fc0', '#ffb477', '#ffa05c', .66, '#b9b2ea', '#837cbc', .54],
  [18.8, '#27377e', '#d9838f', '#ff8f7c', .34, '#8a92da', '#5a5ca4', .56],
  [20.2, '#0d1a44', '#34508c', '#b4ccff', .3, '#7f9cec', '#46589c', .52],
  [24, '#0a1436', '#2f4c86', '#b4ccff', .34, '#7f9cec', '#46589c', .52]
].map(k => k.map((v, i) => typeof v === 'string' ? new THREE.Color(v) : v));

/* ---------------------------------------------------------------- hill shape */
const S = .25; // average steepness
const cx = d => E.curves * (Math.sin(d * .0115) * 16 + Math.sin(d * .0048 + 1.1) * 14);
const cxd = d => E.curves * (Math.cos(d * .0115) * .184 + Math.cos(d * .0048 + 1.1) * .0672);
function H(u, d) {
  const hw = E.width; let y = -S * d + E.hills * (Math.sin(d * .025) * 1.8 + Math.cos(d * .052) * .6);
  const a = Math.abs(u) - hw;
  if (a > 0) y += .5 + Math.pow(a * .115, 1.45) + Math.sin(d * .06 + u * .13) * Math.min(1.6, a * .09) + Math.sin(d * .023 - u * .05) * Math.min(4, a * .1);
  else { const n = u / hw; y += n * n * .5; }
  return y;
}
const kicks = [];
function ground(u, d) {
  let y = H(u, d);
  for (const k of kicks) { const s = d - k.d; if (s > 0 && s < k.L && Math.abs(u - k.n * E.width) < k.w / 2) y += k.h * (s / k.L) * (s / k.L); }
  return y;
}

/* ---------------------------------------------------------------- renderer */
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: !isTouch || devicePixelRatio < 2, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('dev') }); }
catch (e) { $('fail').hidden = false; return; }
$('stage').appendChild(renderer.domElement);
let ratio = Math.min(devicePixelRatio || 1, isTouch ? 1.75 : 2);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .4, 1500);
scene.fog = new THREE.FogExp2(0xffffff, .004);
const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight();
sun.castShadow = true; sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 60, bottom: -40, near: 1, far: 260 });
sun.shadow.bias = -.0008; sun.shadow.normalBias = .05;
scene.add(hemi, sun, sun.target);
const U = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3(0, 1, 0) }, night: { value: 0 }, clear: { value: 1 }, time: { value: 0 }, wind: { value: 0 }, amb: { value: new THREE.Color() }, cam: { value: new THREE.Vector3() }, px: { value: 1 }, spark: { value: 1 }, rock: { value: new THREE.Color() }, snowline: { value: 0 } };
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(w, h);
  camera.aspect = w / h; U.px.value = h * ratio; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const NOISE = 'float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}';
const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 20), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
  vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'precision highp float;varying vec3 v;uniform vec3 top,hor,sunC,sunD;uniform float night,clear,time;' + NOISE + `
  void main(){vec3 n=normalize(v);float e=max(n.y,0.);vec3 c=mix(hor,top,pow(smoothstep(0.,.62,e),.72));
   float s=max(dot(n,sunD),0.);float vis=clear;
   c+=sunC*(pow(s,9.)*.28*(1.-night)+pow(s,90.)*.35)*vis;
   c=mix(c,mix(sunC,vec3(1.),.6),smoothstep(.9985,.9990,s)*vis);
   if(night>.01){vec2 g=vec2(atan(n.x,-n.z)*70.,n.y*80.);vec2 id=floor(g);float r=h1(id);vec2 o=fract(g)-.5-(vec2(h1(id+3.),h1(id+7.))-.5)*.6;
     c+=vec3(.9,.95,1.)*smoothstep(.14,.0,length(o))*step(.86,r)*(.5+.5*sin(time*2.+r*90.))*night*vis*smoothstep(.03,.25,n.y);
     float a=atan(n.x,-n.z);float w=ns(vec2(a*2.2+time*.05,time*.06))*.22;float y=n.y-.035-w*.8;
     float cur=smoothstep(0.,.035,y)*exp(-max(y,0.)*7.);float ray=.35+.65*ns(vec2(a*34.+w*30.,time*.35));
     c+=mix(vec3(.15,.95,.55),vec3(.55,.3,.95),clamp(y*3.4,0.,1.))*cur*ray*night*vis*.75;}
   float cl=ns(n.xz/(n.y+.18)*1.5+vec2(time*.012,0.));cl=smoothstep(.55,.95,cl)*smoothstep(.04,.3,n.y);c=mix(c,mix(hor,vec3(1.),.25*(1.-night)),cl*.5*(1.-night*.8));
   gl_FragColor=vec4(c,1.);}` }));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

// distant ranges
function range(dist, hMin, hMax, seed) {
  const r = rng(seed), N = 84, R = 6, P = [], pos = [];
  const f1 = r() * 9, f2 = r() * 9;
  for (let j = 0; j <= R; j++) { P.push([]); for (let i = 0; i <= N; i++) {
    const a = lerp(-1.9, 1.9, i / N), rid = Math.pow(1 - Math.abs(Math.sin(a * 3.1 + f1)), 1.5) * .6 + (1 - Math.abs(Math.sin(a * 7.3 + f2))) * .28 + r() * .14;
    const top = hMin + (hMax - hMin) * rid, t = j / R, q = dist * (1 - .32 * (1 - t));
    P[j].push([Math.sin(a) * q + (r() - .5) * dist * .02 * (j < R ? 1 : 0), lerp(-dist * .42, top, Math.pow(t, 1.25)) + (r() - .5) * dist * .035 * (j < R ? 1 : 0), -Math.cos(a) * q]);
  } }
  for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) pos.push(...P[j][i], ...P[j][i + 1], ...P[j + 1][i + 1], ...P[j][i], ...P[j + 1][i + 1], ...P[j + 1][i]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return hill(g, -dist * .16, hMax * 1.15, dist / 1000);
}
function hill(g, lo, hi, far) {
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: Object.assign({ hz: { value: new THREE.Vector2(lo, hi) }, far: { value: far } }, U),
    vertexShader: 'varying vec3 n;varying float y;void main(){n=normal;y=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `precision highp float;varying vec3 n;varying float y;uniform vec3 hor,top,sunC,sunD,amb,rock;uniform vec2 hz;uniform float far,clear,snowline;
    void main(){vec3 N=normalize(n);if(N.z<0.)N=-N;float l=max(dot(N,normalize(sunD+vec3(0.,.2,.35))),0.);float t=clamp((y-hz.x)/(hz.y-hz.x),0.,1.);
    vec3 alb=mix(rock,vec3(.96,.98,1.),smoothstep(.2+snowline,.55+snowline,t+N.y*.3));vec3 c=alb*(amb*1.05+sunC*l*.75);
    float hazeA=1.-smoothstep(.05,.62,t)*(.95-far*.25)*mix(.25,1.,clear);gl_FragColor=vec4(mix(c,hor,hazeA),1.);}` }));
  m.frustumCulled = false; m.renderOrder = -5; return m;
}
const ranges = new THREE.Group(); ranges.add(range(1000, 10, 230, 11), range(700, -30, 105, 29)); scene.add(ranges);
const volcano = (() => { const pts = [], r = rng(5); for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(46 + Math.pow(1 - t, 1.55) * 640, -300 + 525 * t)); } pts.push(new THREE.Vector2(.1, 212)); const g0 = new THREE.LatheGeometry(pts, 40), a = g0.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) + (r() - .5) * 9); const g = g0.toNonIndexed(); g.computeVertexNormals(); g.translate(-170, 0, -960); return hill(g, -190, 265, .72); })(); volcano.renderOrder = -6; ranges.add(volcano);

/* ---------------------------------------------------------------- snow surface */
const HC = 20, COLS = HC * 2 + 1, ROWS = 112, STEP = 3;
const rowD = []; for (let i = 0, d = -33; i < ROWS; i++) { rowD.push(d); d += i < 74 ? STEP : STEP + (i - 73) * .55; }
const tG = new THREE.BufferGeometry(), tP = new Float32Array(ROWS * COLS * 3), tN = new Float32Array(ROWS * COLS * 3), tU = new Float32Array(ROWS * COLS * 2), tI = [];
for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) { const a = r * COLS + c, b = a + COLS; tI.push(a, a + 1, b, a + 1, b + 1, b); }
[['position', tP, 3], ['normal', tN, 3], ['tu', tU, 2]].forEach(([n, a, s]) => tG.setAttribute(n, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage)));
tG.setIndex(tI);
const tM = new THREE.MeshLambertMaterial({ color: 0xffffff });
const uW = { value: 13 }, uLook = { value: 0 };
tM.onBeforeCompile = s => {
  Object.assign(s.uniforms, { uW, uLook, uTime: U.time, uSpark: U.spark, uSunC: U.sunC });
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 tu;varying vec2 vTu;varying float vDist;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvTu=tu;vDist=-mvPosition.z;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTu;varying float vDist;uniform float uW,uTime,uSpark,uLook;uniform vec3 uSunC;' + NOISE)
    .replace('#include <color_fragment>', `float near=1.-smoothstep(12.,58.,vDist);float on=1.-smoothstep(uW-.7,uW+.5,abs(vTu.x));
      float cord=sin(vTu.x*13.)*.5+.5;float drift=ns(vTu*vec2(.16,.05))*.6+ns(vTu*vec2(.7,.22))*.4;
      vec3 sc=mix(vec3(.955,.975,1.),vec3(.86,.915,.985),on*(cord*.55*near+drift*.32));
      sc=mix(sc,vec3(.9,.94,1.)*(.93+.1*drift),1.-on);
      sc*=1.-.1*smoothstep(1.3,0.,abs(abs(vTu.x)-uW));
      if(uLook>.5&&uLook<1.5){float gn=ns(vTu*vec2(.13,.09)+9.);vec3 grass=mix(vec3(.45,.66,.36),vec3(.66,.8,.45),ns(vTu*.9));sc=mix(sc,grass,(1.-on)*smoothstep(.3,.55,gn+smoothstep(uW,uW+14.,abs(vTu.x))*.3));
        vec2 pc=floor(vTu*3.4);float pr=h1(pc+5.);vec2 pq=fract(vTu*3.4)-.5-(vec2(h1(pc+1.),h1(pc+2.))-.5)*.5;pq=mat2(cos(pr*40.),sin(pr*40.),-sin(pr*40.),cos(pr*40.))*pq;sc=mix(sc,vec3(1.,.66,.77),step(mix(.86,.6,1.-on),pr)*smoothstep(.17,.12,length(pq*vec2(1.,1.8)))*near);
        sc=mix(sc,vec3(1.,.8,.86),(1.-near)*mix(.1,.22,1.-on));}
      if(uLook>1.5){float bl=ns(vTu*vec2(.09,.05)+3.);sc*=mix(vec3(.74,.93,.99),vec3(.97,1.,1.),smoothstep(.25,.75,bl));float ck=abs(ns(vTu*vec2(.35,.22))-.5);float c2=abs(ns(vTu*vec2(.8,.6)+20.)-.5);float cr=smoothstep(.022,.0,ck)+.5*smoothstep(.02,0.,c2);sc=mix(sc,vec3(.28,.66,.84),min(1.,cr)*.55*(1.-smoothstep(40.,130.,vDist)));sc=mix(sc,vec3(.6,.86,.96),(1.-on)*.45);}
      diffuseColor.rgb*=sc;`)
    .replace('#include <envmap_fragment>', `vec2 gp=floor(vTu*9.);float gr=h1(gp);float tw=step(.985,gr)*pow(max(0.,sin(gr*4000.+vDist*1.7+uTime*1.5)),8.);
      outgoingLight+=uSunC*tw*near*uSpark*.55*(1.-smoothstep(.1,.45,length(fract(vTu*9.)-.5)));`);
};
const terrain = new THREE.Mesh(tG, tM); terrain.receiveShadow = true; terrain.frustumCulled = false; scene.add(terrain);
let tSnap = 1e9, tVer = 0;
function updateTerrain(d) {
  const snap = Math.floor(d / STEP) * STEP; if (snap === tSnap && tVer === mapVer) return; tSnap = snap; tVer = mapVer;
  const hw = E.width; uW.value = hw; let i = 0, j = 0;
  for (let r = 0; r < ROWS; r++) { const dd = snap + rowD[r], c0 = cx(dd);
    for (let c = 0; c < COLS; c++) { const k = c - HC, a = Math.abs(k), u = Math.sign(k) * (a <= 8 ? hw * a / 8 : hw + Math.pow((a - 8) / 12, 1.6) * 100);
      tP[i++] = c0 + u; tP[i++] = H(u, dd); tP[i++] = -dd; tU[j++] = u; tU[j++] = dd % 4096; } }
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const o = (r * COLS + c) * 3, l = c ? o - 3 : o, q = c < COLS - 1 ? o + 3 : o, b = r ? o - COLS * 3 : o, f = r < ROWS - 1 ? o + COLS * 3 : o;
    const ax = tP[q] - tP[l], ay = tP[q + 1] - tP[l + 1], bx = tP[f] - tP[b], by = tP[f + 1] - tP[b + 1], bz = tP[f + 2] - tP[b + 2];
    const nx = ay * bz, ny = -ax * bz, nz = ax * by - ay * bx, L = Math.hypot(nx, ny, nz) || 1; // cross(a,b), az = 0
    tN[o] = nx / L; tN[o + 1] = ny / L; tN[o + 2] = nz / L;
  }
  for (const n of ['position', 'normal', 'tu']) tG.attributes[n].needsUpdate = true;
}

/* ---------------------------------------------------------------- models (merged, so each kind is one draw call) */
const M4 = new THREE.Matrix4();
function part(geo, color, x, y, z, rx, ry, rz, sx, sy, sz) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(M4.compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(sx || 1, sy || sx || 1, sz || sx || 1)));
  g.userData.c = new THREE.Color(color); return g;
}
function merge(list, flat) {
  let n = 0; list.forEach(g => n += g.attributes.position.count);
  const p = new Float32Array(n * 3), nn = new Float32Array(n * 3), c = new Float32Array(n * 3); let o = 0;
  for (const g of list) { if (flat) g.computeVertexNormals(); p.set(g.attributes.position.array, o); nn.set(g.attributes.normal.array, o); const k = g.userData.c;
    for (let i = 0; i < g.attributes.position.count; i++) { c[o + i * 3] = k.r; c[o + i * 3 + 1] = k.g; c[o + i * 3 + 2] = k.b; } o += g.attributes.position.array.length; }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(p, 3)); r.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); r.setAttribute('color', new THREE.BufferAttribute(c, 3)); return r;
}
const cyl = (a, b, h, s) => new THREE.CylinderGeometry(a, b, h, s || 7), cone = (r, h, s) => new THREE.ConeGeometry(r, h, s || 8), box = (x, y, z) => new THREE.BoxGeometry(x, y, z), ball = (r, a, b) => new THREE.SphereGeometry(r, a || 12, b || 9);
const SNOWC = '#f4f8ff';
function pine(tiers, w, seed) {
  const r = rng(seed), L = [part(cyl(.2, .34, 1.8, 6), '#5d4030', 0, .8, 0)], greens = ['#17513f', '#1c6048', '#22704f', '#2a7d57'];
  for (let i = 0; i < tiers; i++) { const t = i / tiers, rad = w * (1 - t * .72), h = 2.5 - t * .7, y = 1.5 + i * 1.28 + h / 2, a = r() * 6, ox = (r() - .5) * .16;
    L.push(part(cone(rad, h, 9), greens[Math.min(3, i)], ox, y, 0, 0, a));
    L.push(part(cone(rad * .66, h * .64, 9), SNOWC, ox, y + h * .2, 0, 0, a)); }
  return merge(L, true);
}
const swayMat = new THREE.MeshLambertMaterial({ vertexColors: true }), blossomMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x55283a });
swayMat.onBeforeCompile = blossomMat.onBeforeCompile = s => { s.uniforms.uTime = U.time; s.uniforms.uWind = U.wind;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime,uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
   float s2=dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz);vec3 wx=vec3(instanceMatrix[0].x,0.,instanceMatrix[2].x)/max(s2,.0001);
   float ph=instanceMatrix[3].x*.31+instanceMatrix[3].z*.17;float k=position.y*position.y*.018;
   transformed+=wx*k*(uWind*(1.+.35*sin(uTime*3.1+ph))+.1*sin(uTime*1.3+ph))*sqrt(s2);
  #endif`); };
const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.42)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();

function cherry(seed, w) {
  const r = rng(seed), L = [part(cyl(.17, .36, 2.6, 6), '#4b3330', 0, 1.1, 0, 0, 0, .1)], pinks = ['#f7a8c0', '#fbbfd0', '#ffd3de', '#f493b2'];
  for (let i = 0; i < 4; i++) { const a = i * 1.7 + r(); L.push(part(cyl(.07, .15, 2.1, 5), '#4b3330', Math.cos(a) * .55, 2.9, Math.sin(a) * .55, Math.sin(a) * .6, 0, -Math.cos(a) * .6)); }
  for (let i = 0; i < 8; i++) { const a = i * 2.4, q = i ? w * (.45 + r() * .5) : 0, k = i ? .95 + r() * .5 : 1.6; L.push(part(new THREE.IcosahedronGeometry(1, 1), pinks[i % 4], Math.cos(a) * q, (i ? 3.7 + r() * 1.5 : 4.9), Math.sin(a) * q, r() * 3, r() * 3, 0, k, k * .78, k)); }
  return merge(L, true);
}
function bamboo() { const r = rng(31), L = []; for (let i = 0; i < 6; i++) { const a = i * 1.1, q = i ? .3 + r() * .6 : 0, x = Math.cos(a) * q, z = Math.sin(a) * q, h = 7 + r() * 3.5, t = (r() - .5) * .1; L.push(part(cyl(.07, .1, h, 6), i & 1 ? '#6f9c45' : '#86b155', x, h / 2 - .3, z, t, 0, t)); for (let j = 1; j < 6; j++) L.push(part(cyl(.115, .115, .06, 6), '#d8dfa6', x, j * h / 6 - .3, z)); for (let j = 0; j < 5; j++) { const b = r() * 6; L.push(part(cone(.42, 1.7, 4), ['#4f8a3c', '#6ba548', '#86bb58'][j % 3], x + Math.cos(b) * .6, h - .4 - j * .75, z + Math.sin(b) * .6, Math.sin(b) * 1.9, 0, -Math.cos(b) * 1.9, 1, 1, .4)); } } return merge(L, true); }
function spire(n, seed) { const r = rng(seed), L = []; for (let i = 0; i < n; i++) { const a = i * 2.3, q = i ? .6 + r() * .8 : 0, h = i ? 1.8 + r() * 2.4 : 6.2, w = i ? .45 + r() * .3 : .95; L.push(part(cyl(w * .62, w, h * .7, 6), i & 1 ? '#8fdcf2' : '#6cc6e8', Math.cos(a) * q, h * .33, Math.sin(a) * q, Math.sin(a) * .25 * (i ? 1 : 0), r(), -Math.cos(a) * .25 * (i ? 1 : 0))); L.push(part(cone(w * .64, h * .42, 6), '#d9f8ff', Math.cos(a) * (q + h * .13 * (i ? 1 : 0)), h * .88, Math.sin(a) * (q + h * .13 * (i ? 1 : 0)), Math.sin(a) * .25 * (i ? 1 : 0), r(), -Math.cos(a) * .25 * (i ? 1 : 0))); } return merge(L, true); }
const iceMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0d3f5c }), glowMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1c6f96 });
function kickerGeo() { // unit kicker: width 1, length 1 along -z, height 1
  const n = 10, L = [], tri = (a, b, c, col) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3)); g.computeVertexNormals(); g.userData.c = new THREE.Color(col); L.push(g); };
  const quad = (a, b, c, d, col) => { tri(a, b, c, col); tri(a, c, d, col); };
  for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, ya = a * a, yb = b * b, c = i === n - 1 ? '#d9352b' : '#f7faff', e = '#2f7bd0';
    quad([-.5, ya, -a], [-.42, ya, -a], [-.42, yb, -b], [-.5, yb, -b], e); quad([-.42, ya, -a], [.42, ya, -a], [.42, yb, -b], [-.42, yb, -b], c); quad([.42, ya, -a], [.5, ya, -a], [.5, yb, -b], [.42, yb, -b], e);
    quad([-.5, -.6, -a], [-.5, ya, -a], [-.5, yb, -b], [-.5, -.6, -b], '#c6d8f0'); quad([.5, ya, -a], [.5, -.6, -a], [.5, -.6, -b], [.5, yb, -b], '#c6d8f0'); }
  quad([-.5, -.6, -1], [-.5, 1, -1], [.5, 1, -1], [.5, -.6, -1], '#a9c0e2'); return merge(L);
}
const star = (() => { const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + Math.PI / 2, r = i & 1 ? .36 : .78; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } return new THREE.ExtrudeGeometry(sh, { depth: .16, bevelEnabled: true, bevelSize: .06, bevelThickness: .06, bevelSegments: 1, steps: 1 }); })();
const G = {
  tree0: [pine(4, 2.05, 3), 260, swayMat], tree1: [pine(5, 1.75, 8), 260, swayMat], tree2: [pine(3, 1.7, 5), 200, swayMat],
  rock: [merge([part(new THREE.DodecahedronGeometry(1, 0), '#66738f', 0, .45, 0, .3, .4, 0, 1.3, .9, 1.05), part(new THREE.DodecahedronGeometry(1, 0), SNOWC, 0, .98, 0, .3, .9, 0, .92, .34, .78)], true), 60],
  snowman: [merge([part(ball(.95), SNOWC, 0, .8), part(ball(.68), SNOWC, 0, 2), part(ball(.48), SNOWC, 0, 2.9), part(new THREE.TorusGeometry(.46, .13, 6, 14), '#d9352b', 0, 2.5, 0, Math.PI / 2), part(box(.2, .7, .1), '#d9352b', .28, 2.2, .62),
    part(cone(.1, .6, 6), '#f28a1e', 0, 2.88, .68, Math.PI / 2), part(ball(.07, 6, 5), '#16203a', -.18, 3.04, .42), part(ball(.07, 6, 5), '#16203a', .18, 3.04, .42), part(cyl(.58, .58, .08, 12), '#16203a', 0, 3.26), part(cyl(.36, .4, .55, 12), '#16203a', 0, 3.55), part(cyl(.41, .41, .12, 12), '#ffc542', 0, 3.36),
    part(cyl(.04, .05, 1.2, 5), '#5d4030', -1, 2.3, 0, 0, 0, 1), part(cyl(.04, .05, 1.2, 5), '#5d4030', 1, 2.5, 0, 0, 0, -.7)]), 50],
  log: [merge([part(cyl(.42, .46, 6, 9), '#7a4a28', 0, .42, 0, 0, 0, Math.PI / 2), part(cyl(.47, .47, .5, 9), '#d9352b', -1.6, .43, 0, 0, 0, Math.PI / 2), part(cyl(.47, .47, .5, 9), '#d9352b', 1.6, .43, 0, 0, 0, Math.PI / 2), part(box(5.4, .12, .5), SNOWC, 0, .86, 0)]), 24],
  gateR: [gate('#d9352b'), 24], gateB: [gate('#1f73c9'), 24],
  star: [merge([part(star, '#ffc542', 0, 0, -.08)]), 80, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x9a6200 })],
  kicker: [kickerGeo(), 12], flagR: [flag('#d9352b'), 60], flagY: [flag('#ffc542'), 60],
  lamp: [merge([part(cyl(.09, .13, 3.6, 6), '#4a3428', 0, 1.8), part(box(.1, .1, .8), '#4a3428', 0, 3.6, .3), part(box(.44, .56, .44), '#ffe2a0', 0, 3.2, .6), part(cone(.42, .3, 4), '#4a3428', 0, 3.62, .6, 0, .78)]), 60],
  pylon: [merge([part(cyl(.28, .42, 15, 8), '#54678f', 0, 6), part(box(7, .4, .5), '#54678f', 0, 13.4, 0), part(box(.8, .5, 1.6), '#2b3b60', -3, 13.1, 0), part(box(.8, .5, 1.6), '#2b3b60', 3, 13.1, 0)]), 14],
  chair: [merge([part(cyl(.05, .05, 2.6, 5), '#2b3b60', 0, -1.3), part(box(2.2, .12, .8), '#d9352b', 0, -2.8, 0), part(box(2.2, .9, .12), '#d9352b', 0, -2.3, .4), part(box(2.2, .08, .08), '#2b3b60', 0, -1.6, .2)]), 60],
  cable: [merge([part(box(.07, .07, 1), '#2b3b60')]), 30],
  cabin: [merge([part(box(7, 3.4, 6), '#7a4a28', 0, 1.6), part(box(7.1, .25, 6.1), '#5d3820', 0, 1.2), part(cyl(.1, 5.4, 3, 4), SNOWC, 0, 4.7, 0, 0, .785, 0, 1.12, 1, 1), part(box(.9, 1.8, .9), '#66738f', 2, 5.6, -1), part(box(1.1, 2, .1), '#3f2716', 0, .9, 3.05), ...[-2.2, 2.2].map(x => part(box(1.3, 1.1, .12), '#ffd77a', x, 1.9, 3.05)), ...[-1.5, 1.5].map(z => part(box(.12, 1.1, 1.3), '#ffd77a', -3.55, 1.9, z)), ...[-1.5, 1.5].map(z => part(box(.12, 1.1, 1.3), '#ffd77a', 3.55, 1.9, z))]), 8],
  dash: [merge([part(box(.55, .05, 2.6), '#ff8a5c', 0, .06)]), 60, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: .75 })],
  sak0: [cherry(4, 1.9), 260, blossomMat], sak1: [cherry(9, 1.5), 260, blossomMat], bam: [bamboo(), 300, swayMat], ice0: [spire(4, 2), 260, iceMat], ice1: [spire(6, 7), 260, iceMat], pillar: [merge([part(cyl(.7, 1.15, 6, 7), '#7fd0ec', 0, 2.6), part(cone(1.6, 2, 7), '#c9f3fd', 0, .6)], true), 40, iceMat],
  crystal: [merge([part(cone(.34, 2.6, 5), '#b9f4ff', 0, 1.2), part(cone(.24, 1.7, 5), '#7fe3ff', .42, .7, .1, 0, 0, -.4), part(cone(.22, 1.5, 5), '#7fe3ff', -.38, .6, .1, 0, 0, .45)], true), 60, glowMat],
  torii: [merge([...[-1, 1].flatMap(q => [part(cyl(.24, .3, 5.2, 10), '#d9352b', q * 3.6, 2.4, 0, 0, 0, q * .05), part(cyl(.36, .42, .5, 10), '#22243a', q * 3.72, .1)]), part(box(9.6, .42, .62), '#d9352b', 0, 5.15), part(box(10.2, .22, .8), '#22243a', 0, 5.46), part(box(7.9, .34, .36), '#d9352b', 0, 4.15), part(box(.5, .7, .3), '#ffc542', 0, 4.65), ...[-1, 1].map(q => part(box(1.1, .22, .8), '#22243a', q * 5.4, 5.6, 0, 0, 0, q * .3))]), 26],
  chochin: [merge([part(cyl(.08, .11, 3.6, 6), '#3a2620', 0, 1.8), part(box(.08, .08, 1), '#3a2620', 0, 3.6, .35), part(ball(.44, 10, 8), '#ff6b4a', 0, 2.95, .72, 0, 0, 0, 1, 1.25, 1), part(cyl(.24, .24, .1, 10), '#22243a', 0, 3.5, .72), part(cyl(.24, .24, .1, 10), '#22243a', 0, 2.4, .72)]), 60],
  toro: [merge([part(cyl(.6, .72, .4, 6), '#8a8f9c', 0, .15), part(cyl(.24, .3, 1.2, 6), '#9aa0ad', 0, .9), part(cyl(.6, .4, .3, 6), '#8a8f9c', 0, 1.6), part(cyl(.4, .4, .55, 6), '#ffdf9a', 0, 2), part(cone(.95, .6, 6), '#7b808e', 0, 2.55), part(ball(.16, 8, 6), '#8a8f9c', 0, 2.95)], true), 40],
  shrine: [merge([part(box(7, .8, 6), '#8a8f9c', 0, .2), ...[0, 1, 2].flatMap(i => [part(box(5.4 - i * 1.2, 2, 4.8 - i * 1.1), i & 1 ? '#fff1dc' : '#d9352b', 0, 1.6 + i * 2.9, 0), part(cyl(.5, 5.6 - i * 1.15, 1.1, 4), '#2f3b52', 0, 3 + i * 2.9, 0, 0, .785, 0)]), part(cyl(.07, .1, 2.2, 6), '#ffc542', 0, 10.3), ...[-1.3, 1.3].map(x => part(box(1, 1.2, .1), '#ffd77a', x, 1.6, 2.44))]), 8],
  igloo: [merge([part(new THREE.SphereGeometry(3.4, 12, 6, 0, TAU, 0, Math.PI / 2), '#e8f8ff', 0, 0, 0), part(cyl(1.35, 1.35, 2.4, 10), '#d3eefa', 0, .3, 3.4, Math.PI / 2), part(cyl(1, 1, 2.5, 10), '#ffcf7a', 0, .3, 3.42, Math.PI / 2)], true), 8],
  penguin: [merge([part(ball(.5, 12, 9), '#1d2740', 0, .72, 0, 0, 0, 0, 1, 1.35, .95), part(ball(.42, 12, 9), '#fbfdff', 0, .66, .14, 0, 0, 0, .95, 1.3, .9), part(ball(.33, 12, 9), '#1d2740', 0, 1.5, 0), part(ball(.2, 8, 6), '#fbfdff', -.12, 1.5, .19), part(ball(.2, 8, 6), '#fbfdff', .12, 1.5, .19), part(ball(.05, 6, 5), '#0b1020', -.12, 1.55, .38), part(ball(.05, 6, 5), '#0b1020', .12, 1.55, .38), part(cone(.09, .3, 6), '#f28a1e', 0, 1.44, .44, Math.PI / 2), part(box(.12, .75, .3), '#1d2740', -.55, .85, 0, 0, 0, -.35), part(box(.12, .75, .3), '#1d2740', .55, .85, 0, 0, 0, .35), part(box(.26, .08, .4), '#f28a1e', -.2, .04, .15), part(box(.26, .08, .4), '#f28a1e', .2, .04, .15), part(new THREE.TorusGeometry(.3, .09, 6, 12), '#d9352b', 0, 1.24, .02, Math.PI / 2)]), 60],
  crev: [crevGeo(), 90, new THREE.MeshBasicMaterial({ vertexColors: true })],
  puff: [merge([part(new THREE.IcosahedronGeometry(1, 1), '#f4f8ff')], true), 110]
};
function crevGeo() { const L = [], strip = (z0, z1, c0, c1) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, z0, .5, 0, z0, .5, 0, z1, -.5, 0, z0, .5, 0, z1, -.5, 0, z1], 3)); g.computeVertexNormals(); g.userData.c = new THREE.Color(c0); L.push(g); }; const q = ['#e6fbff', '#7fdcf2', '#2f9fce', '#155a92', '#0b2f5c', '#071f40', '#0b2f5c', '#16629a', '#8fe4f6'], w = [0, .06, .14, .24, .36, .5, .72, .86, .95, 1]; for (let i = 0; i < 9; i++) strip(-w[i], -w[i + 1], q[i]); return merge(L); }
function gate(col) { const L = []; for (const s of [-1, 1]) L.push(part(cyl(.11, .11, 4.6, 7), '#fff6e6', s * 3.6, 2.2), part(box(1.35, 1.5, .08), col, s * 2.88, 3.3), part(cyl(.42, .55, .3, 9), col, s * 3.6, .12)); L.push(part(box(7.2, .4, .1), col, 0, 4.4)); return merge(L); }
function flag(col) { return merge([part(cyl(.07, .07, 3.6, 6), '#fff6e6', 0, 1.8), part(box(1.1, .75, .06), col, .6, 3.15)]); }
const inst = {};
for (const k in G) { const [g, cap, m] = G[k], im = new THREE.InstancedMesh(g, m || mat, cap); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.castShadow = !['dash', 'cable', 'star', 'puff', 'crev'].includes(k); im.receiveShadow = ['kicker'].includes(k); im.count = 0; im.userData.cap = cap; inst[k] = im; scene.add(im); }
// pools of lantern light lying on the snow
const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0xffb45e }), 44);
pool.frustumCulled = false; pool.renderOrder = 2; scene.add(pool); inst.pool = pool; pool.userData.cap = 44;
const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0xffc06a }), 44);
halo.frustumCulled = false; halo.renderOrder = 6; scene.add(halo); inst.halo = halo; halo.userData.cap = 44;
const beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xfff0cc, opacity: 0 })); beam.renderOrder = 2; beam.matrixAutoUpdate = false; beam.frustumCulled = false; scene.add(beam);

// write one instance. gy/gx tilt it to the snow, tx skews it along the trail
function put(kind, x, y, z, yaw, sx, sy, sz, gy, gx, tx) {
  const m = inst[kind]; if (m.count >= m.userData.cap) return; const e = m.instanceMatrix.array, o = m.count++ * 16, c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
  if (sy === undefined) { sy = sx; sz = sx; }
  e[o] = c * sx; e[o + 1] = (gx || 0) * sx; e[o + 2] = -s * sx; e[o + 3] = 0; e[o + 4] = 0; e[o + 5] = sy; e[o + 6] = 0; e[o + 7] = 0;
  e[o + 8] = s * sz - (tx || 0) * sz; e[o + 9] = -(gy || 0) * sz; e[o + 10] = c * sz; e[o + 11] = 0; e[o + 12] = x; e[o + 13] = y; e[o + 14] = z; e[o + 15] = 1;
}

/* ---------------------------------------------------------------- finish arch */
const RUN = 1800;
const arch = new THREE.Group();
(() => {
  const L = []; for (const s of [-1, 1]) { L.push(part(cyl(.55, .75, 11, 8), '#7a4a28', s * 12.5, 5)); L.push(part(cone(1.1, 1.8, 8), SNOWC, s * 12.5, 11.2)); }
  const f = new THREE.Mesh(merge(L), mat); f.castShadow = true; arch.add(f);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 176; const x = c.getContext('2d');
  const paint = () => { x.fillStyle = '#d9352b'; x.fillRect(0, 0, 1024, 176); for (let i = 0; i < 44; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) & 1 ? '#fff6e6' : '#14284b'; x.fillRect(i * 24, j * 14, 24, 14); x.fillRect(i * 24, 148 + j * 14, 24, 14); }
    x.fillStyle = '#fff6e6'; x.font = 'italic 800 116px "Barlow Condensed", "Arial Narrow", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('FINISH', 512, 93); };
  paint(); const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  if (document.fonts) document.fonts.load('italic 800 116px "Barlow Condensed"').then(() => { paint(); t.needsUpdate = true; }).catch(() => {});
  const b = new THREE.Mesh(new THREE.PlaneGeometry(24, 4.1), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); b.position.y = 8.6; arch.add(b);
  const cols = ['#ffc542', '#7fd3ff', '#ff8a7a', '#8fe3a8']; for (let i = 0; i <= 14; i++) { const m = new THREE.Mesh(ball(.24, 8, 6), new THREE.MeshBasicMaterial({ color: cols[i % 4], fog: false })); m.position.set(-11.6 + i / 14 * 23.2, 6.2 - Math.sin(i / 14 * Math.PI) * .8, .1); arch.add(m); }
})(); scene.add(arch);

/* ---------------------------------------------------------------- skier */
const skier = new THREE.Group(); scene.add(skier);
const SK = (() => {
  const L = c => new THREE.MeshLambertMaterial({ color: c }), red = L('#d9352b'), navy = L('#1d2f57'), cream = L('#fff6e6'), skin = L('#f2b78c'), dark = L('#1a2136'), sunY = L('#ffc542'), lens = new THREE.MeshLambertMaterial({ color: '#46b4e8', emissive: 0x123a55, side: THREE.DoubleSide });
  const mesh = (g, m, p, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); o.castShadow = true; p.add(o); return o; };
  const tilt = new THREE.Group(); skier.add(tilt);
  const legs = [-1, 1].map(s => { const foot = new THREE.Group(); foot.position.x = s * .25; tilt.add(foot);
    mesh(box(.17, .05, 2.1), sunY, foot, 0, .04, -.12); const tip = mesh(box(.17, .05, .4), red, foot, 0, .13, -1.32); tip.rotation.x = .45; mesh(box(.2, .26, .38), dark, foot, 0, .18, 0);
    const shin = new THREE.Group(); shin.position.y = .26; foot.add(shin); mesh(cyl(.13, .11, .46, 8), navy, shin, 0, .21, 0);
    const thigh = new THREE.Group(); thigh.position.y = .42; shin.add(thigh); mesh(cyl(.17, .14, .46, 8), navy, thigh, 0, .21, 0); return { foot, shin, thigh, s }; });
  const hip = new THREE.Group(); tilt.add(hip); mesh(ball(.27, 12, 8), navy, hip, 0, .04, 0).scale.set(1.1, .8, .95);
  const chest = new THREE.Group(); hip.add(chest); mesh(cyl(.31, .27, .56, 12), red, chest, 0, .36, 0); mesh(ball(.31, 12, 8), red, chest, 0, .62, 0).scale.set(1, .6, .95); mesh(cyl(.32, .305, .12, 12), cream, chest, 0, .42, 0); mesh(box(.36, .42, .18), navy, chest, 0, .42, .3);
  const head = new THREE.Group(); head.position.y = .96; chest.add(head); mesh(ball(.25, 16, 12), skin, head); mesh(new THREE.SphereGeometry(.285, 16, 8, 0, TAU, 0, Math.PI * .5), cream, head, 0, .07, .015).scale.y = 1.05; mesh(cyl(.3, .3, .11, 16), red, head, 0, .085, .015); mesh(ball(.1, 8, 6), red, head, 0, .42, .02);
  mesh(new THREE.CylinderGeometry(.285, .285, .15, 14, 1, true, Math.PI - 1.05, 2.1), lens, head, 0, -.035, 0); mesh(new THREE.CylinderGeometry(.268, .268, .07, 16, 1, true), dark, head, 0, -.035, 0); mesh(ball(.045, 6, 5), skin, head, 0, -.12, -.25);
  mesh(new THREE.TorusGeometry(.2, .075, 6, 14), sunY, chest, 0, .76, 0).rotation.x = Math.PI / 2;
  const arms = [-1, 1].map(s => { const a = new THREE.Group(); a.position.set(s * .32, .6, 0); chest.add(a); mesh(cyl(.105, .09, .42, 8), red, a, 0, -.2, 0); const f = new THREE.Group(); f.position.y = -.4; a.add(f); mesh(cyl(.09, .075, .36, 8), red, f, 0, -.17, 0); mesh(ball(.1, 8, 6), dark, f, 0, -.37, 0);
    const pole = new THREE.Group(); pole.position.y = -.37; f.add(pole); mesh(cyl(.02, .015, 1.15, 5), dark, pole, 0, -.45, 0); mesh(cyl(.08, .08, .02, 8), sunY, pole, 0, -.93, 0); return { a, f, pole, s }; });
  const scarf = []; let par = chest; for (let i = 0; i < 5; i++) { const g = new THREE.Group(); g.position.set(i ? 0 : .08, i ? 0 : .76, i ? .24 : .2); par.add(g); mesh(box(.17, .05, .26), sunY, g, 0, 0, .13); scarf.push(g); par = g; }
  skier.scale.setScalar(1.12);
  return { tilt, legs, hip, chest, head, arms, scarf, c: .4, lean: 0, arm: 0 };
})();
function poseSkier(dt, t) {
  const P = state, air = !P.grounded, crash = P.tumble > 0, tuck = P.tuck && !air && !crash, k = 1 - Math.exp(-dt * 11);
  const tg = crash ? 1.15 : air ? (P.trick ? 1 : .55) : tuck ? 1.02 : .5 + Math.abs(P.h) * .35 + P.squash;
  SK.c = lerp(SK.c, tg, k); const c = SK.c;
  SK.legs.forEach(l => { l.shin.rotation.x = -c; l.thigh.rotation.x = c * 2; const e = l.s * SK.lean * .35; l.foot.position.y = Math.max(0, e * .5); l.foot.position.x = l.s * (.25 + (air ? .02 : 0)); l.foot.rotation.x = air ? .12 : 0; });
  SK.hip.position.set(0, .26 + .84 * Math.cos(c) + .08, .02);
  const bend = crash ? -.5 : tuck ? -1.12 : air ? -.55 : -.42 - Math.abs(P.h) * .2; SK.chest.rotation.x = lerp(SK.chest.rotation.x, bend, k); SK.head.rotation.x = -SK.chest.rotation.x * .75;
  SK.lean = lerp(SK.lean, clamp(P.h * 1.15, -.8, .8) * (air ? .2 : 1), k); SK.chest.rotation.z = SK.lean * .45; SK.chest.rotation.y = -P.h * .5;
  const grab = P.trick && P.trick.kind === 'grab' ? 1 : 0;
  SK.arms.forEach(a => { const s = a.s, want = tuck ? [1.5, .05, 1.1] : crash ? [2.4 + Math.sin(t * 22 + s) * .5, 1, .3] : air ? (grab && s > 0 ? [.5, .1, .1] : [.9, 1.05, .3]) : [.95 + s * P.h * .7, .42, .55];
    a.a.rotation.x = lerp(a.a.rotation.x, want[0], k); a.a.rotation.z = lerp(a.a.rotation.z, s * want[1], k); a.f.rotation.x = lerp(a.f.rotation.x, want[2], k); a.pole.rotation.x = lerp(a.pole.rotation.x, tuck ? -4 : -2.5 , k); });
  const sp = P.speed / 40; SK.scarf.forEach((g, i) => { g.rotation.x = (i ? .05 : .45 * (1 - sp) - SK.chest.rotation.x * .55) + Math.sin(t * (9 + sp * 8) - i * 1.1) * (.12 + sp * .16); g.rotation.y = Math.sin(t * 7 - i) * .12 + E.wind * .18; });
}

/* ski tracks */
const TN = 150, trP = new Float32Array(TN * 4 * 3), trG = new THREE.BufferGeometry(), trI = [];
for (let i = 0; i < TN - 1; i++) for (const s of [0, 2]) { const a = i * 4 + s, b = a + 4; trI.push(a, a + 1, b, a + 1, b + 1, b); }
trG.setAttribute('position', new THREE.BufferAttribute(trP, 3).setUsage(THREE.DynamicDrawUsage)); trG.setIndex(trI);
const tracks = new THREE.Mesh(trG, new THREE.MeshBasicMaterial({ color: 0x5f86bd, transparent: true, opacity: .42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); tracks.frustumCulled = false; tracks.renderOrder = 1; scene.add(tracks);
let trPts = [];
function drawTracks() {
  const n = trPts.length; for (let i = 0; i < n; i++) { const p = trPts[i], c0 = cx(p.d), o = i * 12; for (let j = 0; j < 4; j++) { const du = (j < 2 ? -.28 : .28) + (j & 1 ? .1 : -.1) * (1 + Math.abs(p.h) * 1.5), k = p.gap ? 0 : 1; trP[o + j * 3] = c0 + p.u + du * k; trP[o + j * 3 + 1] = H(p.u + du, p.d) + (k ? .05 : -1); trP[o + j * 3 + 2] = -p.d; } }
  trG.setDrawRange(0, Math.max(0, n - 1) * 12); trG.attributes.position.needsUpdate = true;
}

/* ---------------------------------------------------------------- particles */
const PN = 420, pP = new Float32Array(PN * 3), pC = new Float32Array(PN * 4), pS = new Float32Array(PN), pD = []; let pI = 0;
for (let i = 0; i < PN; i++) pD.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, max: 1, g: 9 });
const pG = new THREE.BufferGeometry(); pG.setAttribute('position', new THREE.BufferAttribute(pP, 3)); pG.setAttribute('col', new THREE.BufferAttribute(pC, 4)); pG.setAttribute('size', new THREE.BufferAttribute(pS, 1));
const pMesh = new THREE.Points(pG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: U.px }, vertexShader: 'attribute vec4 col;attribute float size;varying vec4 c;uniform float px;void main(){c=col;vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=min(size*px/max(1.,-m.z),px*.2);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec4 c;void main(){float r=length(gl_PointCoord-.5);float a=smoothstep(.5,.15,r)*c.a;if(a<.01)discard;gl_FragColor=vec4(c.rgb,a);}' }));
pMesh.frustumCulled = false; pMesh.renderOrder = 5; scene.add(pMesh);
const CONF = ['#ffc542', '#d9352b', '#7fd3ff', '#8fe3a8', '#fff6e6'].map(c => new THREE.Color(c)), WHITE = new THREE.Color('#f4f8ff');
function emit(n, x, y, z, spread, up, vz, col, size, life, g) { for (let i = 0; i < n; i++) { const j = pI = (pI + 1) % PN, p = pD[j], c = col === 'mix' ? CONF[i % 5] : col, r = Math.random; p.x = x + (r() - .5) * .8; p.y = y + r() * .3; p.z = z + (r() - .5) * .8; p.vx = (r() - .5) * spread; p.vy = up * (.35 + r() * .8); p.vz = vz + (r() - .5) * spread; p.life = p.max = life * (.6 + r() * .7); p.s = size * (.6 + r() * .8); p.g = g === undefined ? 9 : g; const l = c === WHITE ? snowLit : 1; pC[j * 4] = c.r * l.r || c.r; pC[j * 4 + 1] = c.g * l.g || c.g; pC[j * 4 + 2] = c.b * l.b || c.b; } }
const snowLit = new THREE.Color(1, 1, 1);
function updateParticles(dt) { for (let i = 0; i < PN; i++) { const p = pD[i]; if (p.life > 0) { p.life -= dt; p.vy -= p.g * dt; p.x += (p.vx + E.wind * 5) * dt; p.y += p.vy * dt; p.z += p.vz * dt; const k = Math.max(0, p.life / p.max); pP[i * 3] = p.x; pP[i * 3 + 1] = p.y; pP[i * 3 + 2] = p.z; pC[i * 4 + 3] = Math.min(1, k * 1.6) * .9; pS[i] = p.s * (1.5 - k * .5); } else pC[i * 4 + 3] = 0; } pG.attributes.position.needsUpdate = pG.attributes.col.needsUpdate = pG.attributes.size.needsUpdate = true; }

// falling snow, moved entirely on the GPU
const FN = isTouch ? 1800 : 3200, fB = new Float32Array(FN * 3), fR = new Float32Array(FN); for (let i = 0; i < FN; i++) { fB[i * 3] = Math.random(); fB[i * 3 + 1] = Math.random(); fB[i * 3 + 2] = Math.random(); fR[i] = i / FN; }
const flake = { off: { value: new THREE.Vector3() }, amt: { value: .1 }, tint: { value: new THREE.Color(1, 1, 1) }, petal: { value: 0 }, uT: U.time, px: U.px, cam: U.cam };
const WRAP = 'uniform vec3 off,cam;const vec3 B=vec3(70.,40.,70.);vec3 wrap(vec3 b){vec3 p=b*B+off;return cam+mod(p-cam+B*.5,B)-B*.5+vec3(0.,0.,-26.);}';
const fG = new THREE.BufferGeometry(); fG.setAttribute('position', new THREE.BufferAttribute(fB, 3)); fG.setAttribute('r', new THREE.BufferAttribute(fR, 1));
const flakes = new THREE.Points(fG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: flake, vertexShader: WRAP + 'attribute float r;uniform float amt,px,petal,uT;varying float a;varying float an;void main(){vec4 m=viewMatrix*vec4(wrap(position),1.);float z=-m.z;a=smoothstep(amt,amt-.04,r)*smoothstep(1.5,5.,z)*smoothstep(60.,35.,z);an=r*70.+uT*(1.+fract(r*37.)*3.);gl_PointSize=a>0.?clamp((.09+.1*fract(r*91.)+petal*.1)*px/max(z,.1),1.6,px*(.016+petal*.014)):0.;gl_Position=projectionMatrix*m;}', fragmentShader: 'uniform vec3 tint;uniform float petal;varying float a;varying float an;void main(){vec2 c=gl_PointCoord-.5;c=mat2(cos(an),sin(an),-sin(an),cos(an))*c;c.y*=1.+petal*(.9+.8*sin(an*1.7));float l=length(c);float q=mix(smoothstep(.5,.2,l),smoothstep(.48,.42,l),petal);if(q*a<.02)discard;gl_FragColor=vec4(tint*(1.-petal*.12*step(0.,c.x)),q*a*.95);}' }));
flakes.frustumCulled = false; flakes.renderOrder = 7; scene.add(flakes);
const LN = 260, lB = new Float32Array(LN * 6), lE = new Float32Array(LN * 2); for (let i = 0; i < LN; i++) { const a = [Math.random(), Math.random(), Math.random()]; lB.set(a, i * 6); lB.set(a, i * 6 + 3); lE[i * 2 + 1] = 1; }
const lG = new THREE.BufferGeometry(); lG.setAttribute('position', new THREE.BufferAttribute(lB, 3)); lG.setAttribute('e', new THREE.BufferAttribute(lE, 1));
const gust = { off: { value: new THREE.Vector3() }, cam: U.cam, len: { value: 0 }, tint: flake.tint, op: { value: 0 } };
const gusts = new THREE.LineSegments(lG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: gust, vertexShader: WRAP + 'attribute float e;uniform float len;varying float a;void main(){vec3 p=wrap(position);p.x-=e*len;p.y+=e*abs(len)*.12;a=1.-e;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}', fragmentShader: 'uniform vec3 tint;uniform float op;varying float a;void main(){gl_FragColor=vec4(tint,a*op);}' }));
gusts.frustumCulled = false; gusts.renderOrder = 7; scene.add(gusts);

/* ---------------------------------------------------------------- course */
let objs = [], zones = [], genTo = 0, R = rng(1), lap = 0;
const add = (k, d, o) => { const q = Object.assign({ k, d, n: null, off: 0, yaw: 0, s: 1, ver: 0, done: false }, o); objs.push(q); return q; };
const uOf = o => o.n !== null ? o.n * E.width : Math.sign(o.off) * E.width + o.off; // on the trail: share of its width. Beside it: metres past the edge
function genZone(id, a, b, final) {
  const def = TR.defs[id], type = def ? def.gen : 'plain', kinds = (def && def.trees) || TR.trees, pick = () => kinds[R() * kinds.length | 0], BUD = TR.buddy, cave = def && def.cave; zones.push({ type, def, a, b }); const hard = Math.min(1, lap * .3);
  for (let d = a; d < b; d += 4) for (const side of [-1, 1]) for (let j = 0; j < 3; j++) { // forest on both sides
    const off = [2.4 + R() * 7, 9 + R() * 18, 24 + R() * 44][j]; if ((TR.lift && side < 0 && off > 13 && off < 22) || (cave && off < 30)) continue;
    add(pick(), d + R() * 4, { off: side * off, yaw: R() * 6, s: .75 + R() * .75, r: R() * (j ? 1 : 1.25), tree: 1 }); }
  for (let d = Math.ceil(a / 60) * 60; d < b; d += 60) { if (TR.lift) add('pylon', d, { off: -17 }); if (d % 180 === 0 && !cave) add(TR.house, d + 24, { off: R() > .5 ? 17 : 25, yaw: -.5 - R() * .5 }); }
  for (let d = Math.ceil(a / 30) * 30; d < b; d += 30) for (const s of [-1, 1]) add(TR.lamp, d, { off: s * 1.2, yaw: 0, lamp: 1 });
  const st = (d, n, h) => add('star', d, { n, hgt: h === undefined ? 1.25 : h, yaw: 0 }), arc = (d, n0, n1, c, gap) => { for (let i = 0; i < c; i++) st(d + i * gap, lerp(n0, n1, (1 - Math.cos(i / (c - 1) * Math.PI)) / 2)); };
  const clash = (d, n) => objs.some(o => o.n !== null && Math.abs(o.d - d) < 7 && Math.abs(o.n - n) < .3);
  const drop = (k, d, n, o) => { const thin = R() < .4; if (easy && thin && k !== BUD) return; if (!clash(d, n)) add(k, d, Object.assign({ n }, o)); };
  const kick = (d, n, h) => { const L = 9; add('kicker', d, { n, L, w: 7, h: h || 2.5 }); // stars follow the flight path at cruising speed
    const v = 31, rel = 2 * (h || 2.5) / L * v; for (const s of [13, 24, 35]) st(d + L + s, n, (h || 2.5) + rel * s / v - 11 * (s / v) * (s / v) + .9); };
  if (type === 'cruise') { let s = R() > .5 ? 1 : -1; for (let d = a + 45; d < b - 25; d += 62) { arc(d, 0, s * .55, 6, 6); drop(BUD, d + 22, -s * .4, { yaw: 0 }); if (d > a + 90 || lap) drop(TR.look === 1 ? 'toro' : 'rock', d + 46, s * .3, { yaw: R() * 6, s: 1.1 }); if (lap) drop('rock', d + 14, -s * .62, { s: 1.2 }); s = -s; } }
  if (type === 'slalom') { let s = 1, pn = 0, pd = a + 10; for (let d = a + 40, i = 0; d < b - 12; d += 33 - hard * 4, i++) { const n = s * (.4 + (i % 3) * .06); add(TR.gates[s > 0 ? 0 : 1], d, { n, gate: 1 }); for (let q = 1; q < 5; q++) { const t = q / 5; add('dash', lerp(pd, d, t), { n: lerp(pn, n, t), tx: (n - pn) / (d - pd) }); } if (i > 1) drop(i % 2 ? BUD : 'rock', d + 3, -s * .5, { yaw: i % 2 ? 0 : 2 }); pn = n; pd = d; s = -s; } }
  if (type === 'jumps') { let i = 0; for (let d = a + 35; d < b - 75; d += 88, i++) { const n = [0, .42, -.42, .1][i % 4]; kick(d, n, 2.4 + (i % 3) * .3); drop(BUD, d + 4, n > .2 ? -.35 : .75); add('log', d + 66, { n: [-.3, .3, .1][i % 3] }); st(d + 66, [-.3, .3, .1][i % 3], 2.6); } }
  if (type === 'pines') { let s = 1; for (let d = a + 26; d < b - 10; d += 25 - hard * 4) { add(pick(), d, { n: s * (.12 + R() * .3), yaw: R() * 6, s: .85, r: -1, tree: 1, mid: 1 }); st(d, -s * .5); st(d + 8, -s * .3); if (R() > .45) drop('rock', d + 12, -s * (.72 + R() * .15), { s: 1 }); s = -s; } }
  if (type === 'storm') { let s = -1; for (let d = a + 26; d < b - 14; d += 34 - hard * 5) { arc(d, s * .5, -s * .5, 4, 7); drop('rock', d + 4, -s * .3, { s: 1.35 }); drop('rock', d + 20, s * .35, { s: 1.1 }); s = -s; } }
  if (type === 'cave') { let s = 1; for (let d = a + 34; d < b - 22; d += 46 - hard * 8) { drop('pillar', d, s * .34, { s: .9 + R() * .3, yaw: R() * 6 }); arc(d - 8, -s * .1, -s * .5, 3, 7); drop(R() > .5 ? 'penguin' : 'rock', d + 23, s * .66, { s: 1 }); st(d + 23, s * .2); st(d + 30, s * .1); s = -s; } }
  if (type === 'crev') { let i = 0; for (let d = a + 40; d < b - 60; d += 82, i++) { const n = [0, .38, -.38, .1][i % 4]; kick(d, n, 2.2); add('crev', d + 11, { n: 0, L: 7 + (i % 2) * 1.5, crev: 1 }); for (const s of [-1, 1]) add('flagR', d + 9, { n: s * .96, yaw: s > 0 ? Math.PI : 0 }); drop('penguin', d + 62, -.45, {}); drop('rock', d + 60, .5, { s: 1.2 }); } }
  if (type === 'sprint') { for (let d = a + 12; d < b; d += 14) for (const s of [-1, 1]) add((d / 14 | 0) & 1 ? 'flagR' : 'flagY', d, { n: s * .93, yaw: s > 0 ? Math.PI : 0 });
    if (final) { kick(b - 118, 0, 3.1); arc(a + 14, .4, -.4, 6, 7); for (let d = b - 34; d < b + 24; d += 7) for (const s of [-1, 1]) add(BUD, d, { off: s * 2.2, yaw: -s * .9, fan: 1 }); }
    else { arc(a + 20, .5, -.5, 8, 7); kick(a + 95, 0, 2.8); } }
}
function newCourse(mode) {
  objs = []; zones = []; kicks.length = 0; lap = 0; R = rng(mode === 'run' ? TR.seed : (Math.random() * 1e9)); genTo = 0;
  if (mode === 'run') { TR.zones.forEach((z, i) => genZone(z[0], z[1], z[2], i === 5)); genTo = RUN; genPlain(RUN, RUN + 420); genTo = 1e9; objs.sort((a, b) => a.d - b.d); }
  else extend(0);
  arch.visible = mode === 'run'; head = 0; tSnap = 1e9;
}
function genPlain(a, b) { const f = zones.length; genZone('plain', a, b); zones.length = f; }
function extend(d) { let ch = false; while (genTo < d + 480) { const z = TR.zones[zoneCount % 6]; if (zoneCount && zoneCount % 6 === 0) lap++; genZone(z[0], genTo, genTo + 260); genTo += 260; zoneCount++; ch = true; } if (ch) { objs = objs.filter(o => o.d > d - 60).sort((a, b) => a.d - b.d); head = 0; while (zones.length && zones[0].b < d - 60) zones.shift(); } }
let zoneCount = 0, head = 0;

/* ---------------------------------------------------------------- ice caves: a tube of ice wrapped around the trail */
const CN = 15, CS = 68, caves = [0, 1].map(() => { const n = (CS - 1) * (CN - 1) * 6 + (CN - 1) * 12, g = new THREE.BufferGeometry(); for (const k of ['position', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x06283e })); m.frustumCulled = false; m.castShadow = true; m.visible = false; scene.add(m); return m; });
function buildCave(m, z) {
  const P = [], hw = E.width, p = m.geometry.attributes.position.array, c = m.geometry.attributes.color.array, step = (z.b - z.a - 12) / (CS - 1), R0 = hw + 4.2; let o = 0;
  const j = (a, b) => { const q = Math.sin(a * 12.99 + b * 78.23) * 43758.5; return q - Math.floor(q); };
  const pt = (d, i, k, q) => { const a = lerp(-.22, Math.PI + .22, i / (CN - 1)), jr = 1 + (j(q, i) - .5) * .16; return [cx(d) + Math.cos(a) * R0 * jr * k, H(0, d) + Math.sin(a) * 12.5 * jr * k, -d - (j(i, q) - .5) * 2]; };
  for (let r = 0; r < CS; r++) { P.push([]); for (let i = 0; i < CN; i++) P[r].push(pt(z.a + 6 + r * step, i, 1, r)); }
  const face = (a, b, e, h, v) => { const deep = z.def && z.def.cave === 2; for (const q of [a, b, e, b, h, e]) { p[o] = q[0]; p[o + 1] = q[1]; p[o + 2] = q[2]; const w = v * v * 1.1; c[o] = lerp(.08, .85, w) * (deep ? 1.15 : 1); c[o + 1] = lerp(.4, 1, w) * (deep ? .74 : 1); c[o + 2] = lerp(.62, 1.05, w); o += 3; } };
  for (let r = 0; r < CS - 1; r++) for (let i = 0; i < CN - 1; i++) face(P[r][i], P[r][i + 1], P[r + 1][i], P[r + 1][i + 1], j(r + 3, i) * .6 + .4 * Math.sin(i / (CN - 2) * Math.PI));
  for (const e of [0, CS - 1]) { const d = z.a + 6 + e * step; for (let i = 0; i < CN - 1; i++) face(P[e][i], P[e][i + 1], pt(d + (e ? -3 : 3), i, 1.75, 90 + e), pt(d + (e ? -3 : 3), i + 1, 1.75, 90 + e), .75 + j(i, e) * .25); }
  m.geometry.attributes.position.needsUpdate = m.geometry.attributes.color.needsUpdate = true; m.geometry.computeVertexNormals(); m.userData.z = z; m.userData.v = mapVer;
}
let inCave = 0;
function updateCaves(d, dt) { let k = 0, want = 0; for (const z of zones) if (z.def && z.def.cave && z.b > d - 20 && z.a < d + 340 && k < 2) { const m = caves[k++]; if (m.userData.z !== z || m.userData.v !== mapVer) buildCave(m, z); m.visible = true; if (d > z.a + 4 && d < z.b - 4) want = 1; } for (; k < 2; k++) caves[k].visible = false; inCave = lerp(inCave, want, 1 - Math.exp(-dt * 4)); }

/* ---------------------------------------------------------------- game state */
const state = { mode: 'menu', playing: false, paused: false, over: false, u: 0, d: 0, y: 0, vy: 0, h: 0, speed: 20, grounded: true, tumble: 0, safe: 0, squash: 0, tuck: false, trick: null, spin: 0, flip: 0, airT: 0, jumpBuf: 0, score: 0, combo: 0, comboT: 0, t: 0, top: 0, stars: 0, gates: 0, gatesAll: 0, tricks: 0, lat: 0, ava: -70, zone: '', auto: false, custom: false };
const input = { left: 0, right: 0, tuckK: 0, tuckT: 0, jx: 0, jy: 0, joy: false };
let clock = 0;
const mult = () => Math.min(5, 1 + (state.combo / 4 | 0));
const wx = (u, d) => cx(d) + u;
let toastT = 0, popN = 0; function toast(s, ms) { const e = $('toast'); e.textContent = s; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), ms || 1300); }
function pop(s) { const e = document.createElement('div'); e.className = 'pop'; e.textContent = s; e.style.top = (popN = $('pops').children.length ? popN + 1 : 0) % 3 * 30 + 'px'; $('pops').appendChild(e); while ($('pops').children.length > 3) $('pops').firstChild.remove(); setTimeout(() => e.remove(), 900); }
function score(p, label, quiet) { if (state.mode === 'free' || !state.playing) return; state.combo++; state.comboT = 5; const v = p * mult(); state.score += v; if (!quiet) pop((label ? label + ' ' : '') + '+' + v); }

function start(mode) {
  if (mode !== 'menu') audio.init(); zoneCount = 0; newCourse(mode);
  Object.assign(state, { mode, playing: mode !== 'menu', paused: false, over: false, u: 0, d: 0, vy: 0, h: 0, lat: 0, speed: 14, grounded: true, tumble: 0, safe: 1, squash: 0, trick: null, spin: 0, flip: 0, airT: 0, jumpBuf: 0, score: 0, combo: 0, comboT: 0, t: 0, top: 0, stars: 0, gates: 0, gatesAll: 0, tricks: 0, ava: -75, zone: '', custom: isCustom(), endT: 0 });
  state.y = ground(0, 0); trPts = []; if (auto) { Object.assign(T, TR.defs[TR.zones[0][0]].env); Object.assign(E, T); mapVer++; }
  document.body.classList.toggle('menu', mode === 'menu'); $('s-menu').hidden = mode !== 'menu'; $('s-pause').hidden = $('s-end').hidden = true; if (mode !== 'free') closePanel(true);
  $('h-track').classList.toggle('ava', mode === 'endless'); $('h-track').style.visibility = mode === 'free' ? 'hidden' : ''; document.querySelector('.h-score').style.visibility = mode === 'free' ? 'hidden' : ''; $('h-dot').style.display = mode === 'run' ? '' : 'none';
  $('b-mtn').style.display = mode === 'free' ? '' : 'none'; $('white').style.opacity = 0; lastH = {};
  $('keys').style.opacity = 1; clearTimeout(start.k); start.k = setTimeout(() => $('keys').style.opacity = 0, 7000);
  if (mode === 'menu') bests(); snapCam = true;
  if (mode === 'endless') toast('Avalanche! Go!'); if (mode === 'free' && !Q.has('film')) openPanel();
}
function jump() {
  const P = state; if (!P.playing || P.paused || P.over || P.tumble > 0) return;
  if (P.grounded) { launch(8.6); audio.jump(false); return; }
  if (P.trick || P.airT < .12) { P.jumpBuf = .16; return; }
  const kind = P.tuck ? 'flip' : Math.abs(steer()) > .3 ? 'spin' : 'grab', dur = { flip: .85, spin: .72, grab: .55 }[kind];
  const rel = P.vy + gSlope() * P.speed * -1, hgt = P.y - H(P.u, P.d), left = (rel + Math.sqrt(Math.max(0, rel * rel + 2 * GRAV * hgt))) / GRAV;
  if (left < dur * .6) { P.jumpBuf = .16; return; }
  P.trick = { kind, t: 0, dur, dir: Math.sign(steer()) || 1 };
}
const GRAV = 22, gSlope = () => (H(state.u, state.d + 2) - H(state.u, state.d)) / 2;
function launch(v) { const P = state; P.vy = P.gv + v; P.grounded = false; P.airT = 0; emit(10, wx(P.u, P.d), P.y + .1, -P.d, 5, 3.5, -P.speed * .5, WHITE, .5, .5); }
function crash(msg, hard) {
  const P = state; if (P.safe > 0 || P.auto) return; P.tumble = (hard ? 1.05 : .5) * (easy ? .65 : 1); P.safe = P.tumble + 1.1; P.speed *= hard ? (easy ? .5 : .3) : .62; P.trick = null; P.combo = 0; P.jumpBuf = 0;
  emit(38, wx(P.u, P.d), P.y + .4, -P.d, 11, 7, -P.speed * .4, WHITE, .9, .9); audio.crash(); toast(msg); if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {} shake = .5;
}
let shake = 0;
const steer = () => state.auto ? bot.s : clamp(input.joy ? input.jx * 1.15 : input.right - input.left, -1, 1);

/* autopilot: used behind the menu, while the mountain panel is open, and in ?film mode */
const bot = { s: 0, tuck: false, target: 0 };
function runBot() {
  const P = state, w = E.width; let best = 1e9, tg = 0, danger = false;
  for (let i = -8; i <= 8; i++) { const n = i / 9; let c = Math.abs(n) * 1.2 + Math.abs(n * w - P.u) * .1 + Math.abs(n * w - bot.target) * .12;
    for (let j = head; j < objs.length; j++) { const o = objs[j], dd = o.d - P.d; if (dd < 1) continue; if (dd > 58) break; if (o.n === null || o.done || o.crev) continue; const du = Math.abs(o.n * w - n * w), near = 1 - dd / 62;
      if (o.gate) c += du < 2.4 ? -14 * near : 5 * near; else if (o.k === 'star') c += du < 1.6 ? -5 * near : 0; else if (o.k === 'kicker') c += du < 2 ? -9 * near : du < 5 ? 5 : 0; else if (o.k === 'log') c += du < 4 ? 1 : 0; else if (o.k === 'dash' || o.k[0] === 'f') continue; else { c += du < 3.4 ? 30 * near : 0; if (dd < 40) danger = true; } }
    if (c < best) { best = c; tg = n * w; } }
  bot.target = tg; const need = clamp((tg - P.u) / 16, -.55, .55); bot.s = clamp((need - P.h) * 3 + need * 1.5, -1, 1); bot.tuck = !danger && Math.abs(tg - P.u) < 1.5 && P.playing;
  for (let j = head; j < objs.length; j++) { const o = objs[j], dd = o.d - P.d; if (dd > 9) break; if ((o.k === 'log' || o.crev) && dd > (o.crev ? 1 : 4) && dd < (o.crev ? 3 : 9) && (o.crev || Math.abs(uOf(o) - P.u) < 4) && P.grounded && P.playing) jump(); }
  if (!P.grounded && !P.trick && P.airT > .15 && P.playing && P.y - H(P.u, P.d) > 2.5) { bot.n = (bot.n || 0) + 1; bot.s = bot.n % 2 ? 1 : 0; const was = P.tuck; P.tuck = bot.n % 3 === 0; jump(); P.tuck = was; }
}

function sim(dt) {
  const P = state; if (P.auto) runBot();
  const st = steer(); P.tuck = !P.over && (P.auto ? bot.tuck : !!(input.tuckK || input.tuckT || (input.joy && input.jy < -.62)));
  if (P.playing && !P.over) { P.t += dt; if (P.comboT > 0 && (P.comboT -= dt) <= 0) P.combo = 0; }
  P.safe = Math.max(0, P.safe - dt); P.tumble = Math.max(0, P.tumble - dt); P.jumpBuf = Math.max(0, P.jumpBuf - dt); P.squash *= Math.exp(-dt * 7);
  const w = E.width, off = Math.max(0, Math.abs(P.u) - w - .5);
  let base = P.mode === 'endless' ? 29 + Math.min(9, P.d / 600) : P.mode === 'menu' ? 19 : 30, want = base + (P.tuck ? 11 : 0) - Math.abs(P.h) * 5 - (P.grounded ? Math.min(easy ? 9 : 15, off * (easy ? 2 : 4)) : 0);
  if (P.tumble > 0) want = 8; if (P.over) want = 0;
  P.speed += (want - P.speed) * (1 - Math.exp(-dt * (P.over ? 1.5 : P.tumble > 0 ? 3 : want > P.speed ? 1.15 : 1.9)));
  const maxH = P.tuck ? (easy ? .48 : .38) : .62, tgt = P.tumble > 0 ? 0 : (P.over ? (P.grounded ? 1.25 : 0) : st * maxH);
  // quick to answer, and quicker still when you change direction
  const snap = (P.grounded ? (easy ? 15 : 12) : 6) * (tgt * P.h < 0 ? 1.5 : 1); P.h += (tgt - P.h) * (1 - Math.exp(-dt * (P.over ? 4 : snap)));
  let drift = -cxd(P.d) * P.speed * (easy ? .06 : .22) + E.wind * (1 - inCave) * (easy ? 1.3 : 4.2) * (.7 + .3 * Math.sin(clock * 1.5)) * (P.grounded ? 1 : 1.35);
  if (easy && P.playing && !P.auto) for (let i = head; i < objs.length; i++) { const o = objs[i], dd = o.d - P.d; if (dd > 26) break; if (dd < 2 || o.done || !(o.gate || o.k === 'kicker')) continue; const q = uOf(o) - P.u; if (Math.abs(q) < 5.5 && st * q >= 0) drift += clamp(q * .9, -3, 3); break; } // Easy: a gentle pull into gates and ramps
  const side = P.speed * Math.sin(P.over ? P.h * .25 : P.h); P.lat = TR.ice && P.grounded ? lerp(P.lat, side, 1 - Math.exp(-dt * (easy ? 11 : 5))) : side; // ice slides
  P.u += (P.lat + (P.playing && !P.auto && !P.over ? drift : 0)) * dt;
  const lim = w + 11; if (Math.abs(P.u) > lim) { P.u = Math.sign(P.u) * lim; P.h *= .5; }
  P.d += P.speed * Math.cos(P.over ? P.h * .8 : P.h * .8) * dt;
  // height, kickers and air
  const g = ground(P.u, P.d), gv = P.grounded ? (g - P.y) / dt : 0;
  if (P.grounded) { const fall = P.y + (P.gvS - GRAV * dt) * dt; if (fall - g > .25 && P.gvS > P.gvBase + 4) { P.grounded = false; P.vy = P.gvS; P.airT = 0; P.y = fall; P.big = true; if (P.playing) { audio.jump(true); } emit(14, wx(P.u, P.d), P.y, -P.d, 5, 4, -P.speed * .5, WHITE, .6, .6); }
    else { P.y = g; P.gvBase = gSlope() * P.speed; P.gvS = clamp(gv, P.gvBase - 5, P.gvBase + 26); P.gv = P.gvBase; if (P.jumpBuf > 0 && P.playing && !P.over) { P.jumpBuf = 0; launch(8.6); audio.jump(false); } } }
  else { P.vy -= GRAV * dt; P.y += P.vy * dt; P.airT += dt; if (P.y <= g) land(g); }
  if (P.trick) { const k = P.trick; k.t += dt; const e = smooth(0, 1, k.t / k.dur); if (k.kind === 'spin') P.spin = -k.dir * e * TAU; if (k.kind === 'flip') P.flip = e * TAU; if (k.t >= k.dur) finishTrick(); }
  else { P.spin = P.flip = 0; }
  P.top = Math.max(P.top, P.speed);
  if (P.grounded && P.tumble <= 0) { const l = trPts[trPts.length - 1]; if (!l || P.d - l.d > .8) { trPts.push({ u: P.u, d: P.d, h: P.h, gap: l && P.d - l.d > 3 }); if (trPts.length > TN) trPts.shift(); }
    const e = Math.abs(P.h); if (e > .16 && Math.random() < e * 90 * dt) emit(2, wx(P.u, P.d) - Math.sign(P.h) * .5, P.y + .05, -P.d + .4, 2.6, 3.2, 1.5, WHITE, .5, .5); if (off > .5 && Math.random() < 30 * dt) emit(2, wx(P.u, P.d), P.y, -P.d, 4, 3, -P.speed * .3, WHITE, .8, .6); }
  touchObjects();
  if (P.mode !== 'run') extend(P.d);
  if (P.playing && !P.over) {
    if (P.mode === 'run' && P.d >= RUN) finish();
    if (P.mode === 'endless') { P.ava = Math.max(P.ava + (base - (easy ? 5 : 3) + Math.min(6, P.t * .04)) * dt, P.d - 95); if (P.t < 3) P.ava = Math.min(P.ava, P.d - 60); P.score += P.speed * dt * .5; if (P.d - P.ava < 1.5) finish(); }
  } else if (P.over && P.mode === 'endless') P.ava += 26 * dt;
}
function finishTrick() { const P = state, k = P.trick; P.trick = null; P.spin = P.flip = 0; P.tricks++; const v = { spin: 100, flip: 150, grab: 60 }[k.kind]; score(v, { spin: '360 Spin', flip: 'Backflip', grab: 'Grab' }[k.kind]); audio.trick(); }
function land(g) {
  const P = state, hit = Math.max(0, (gSlope() * P.speed - P.vy)); P.y = g; P.grounded = true; P.gvS = P.gvBase = P.gv = gSlope() * P.speed; P.squash = Math.min(.5, hit * .03);
  if (P.trick) { if (P.trick.t / P.trick.dur > .8) finishTrick(); else { P.spin = P.flip = 0; P.trick = null; crash('Landed too early!', true); } }
  if (hit > 6 && P.tumble <= 0) { emit(Math.min(26, 6 + hit | 0), wx(P.u, P.d), P.y + .1, -P.d, 7, 4, -P.speed * .4, WHITE, .7, .7); if (P.playing) audio.land(Math.min(1, hit / 20)); }
  if (P.airT > 1.15 && P.playing && P.tumble <= 0 && !P.over) score(Math.round(P.airT * 20), 'Air ' + P.airT.toFixed(1) + 's');
}
function touchObjects() {
  const P = state; while (head < objs.length && objs[head].d < P.d - 34) head++;
  kicks.length = 0;
  for (let i = head; i < objs.length; i++) { const o = objs[i], dd = o.d - P.d; if (dd > 14) break; if (o.k === 'kicker') { kicks.push(o); continue; }
    if (o.crev && !o.done && P.playing && !P.over && dd < 0) { if (-dd < o.L) { if (P.grounded && Math.abs(P.u) < E.width + 1.5) { o.done = true; if (!P.auto) { P.safe = 0; crash('Jump the crevasse!', true); P.d = o.d + o.L + .5; P.y = ground(P.u, P.d); launch(7); } } } else { o.done = true; score(40, 'Crevasse'); } }
    if (o.done || dd > 3 || dd < -3) continue; const du = P.u - uOf(o), a = Math.abs(du), hgt = P.y - H(P.u, P.d);
    if (o.k === 'star') { if (Math.abs(dd) < 1.7 && a < (easy ? 2.4 : 1.9) && Math.abs(P.y + 1 - H(uOf(o), o.d) - o.hgt) < 2.5) { o.done = true; if (P.playing) { P.stars++; score(10, '', true); audio.chime(P.combo % 10); emit(9, wx(uOf(o), o.d), P.y + 1.2, -o.d - 1, 6, 4, -P.speed * .8, CONF[0], .35, .5); } } continue; }
    if (!P.playing || P.over) continue;
    if (o.gate) { if (dd < 0) { o.done = true; P.gatesAll++; if (a < 3.9 && hgt < 5) { P.gates++; score(25, 'Gate'); audio.chime(P.combo % 10); emit(16, wx(uOf(o), o.d), P.y + 2, -o.d - 2, 8, 6, -P.speed * .8, 'mix', .35, .8); } else { P.combo = 0; pop('Missed gate'); } } continue; }
    if (o.crev) continue;
    if (o.k === 'log') { if (Math.abs(dd) < .8 && a < 3.4) { if (hgt < .85) { o.done = true; crash('Jump the logs!', true); } else if (dd < 0) { o.done = true; score(30, 'Log hop'); } } continue; }
    const rad = o.tree ? (treeScale(o) > .5 ? .75 * o.s : 0) : o.k === 'rock' ? 1.25 * o.s : o.k === 'snowman' ? 1.05 : o.k === 'penguin' ? .75 : o.k === 'toro' ? .7 : o.k === 'pillar' ? 1.1 * o.s : o.k === 'cabin' || o.k === 'shrine' ? 5 : o.k === 'igloo' ? 3.6 : o.k === 'pylon' ? .6 : 0; if (!rad) continue; const hitR = rad * (easy ? .75 : 1);
    const tall = o.tree || o.k === 'pylon' || o.k === 'pillar' || o.k === 'shrine' ? 7 : o.k === 'snowman' || o.k === 'toro' ? 3 : 1.4;
    if (Math.abs(dd) < hitR + .3 && a < hitR + .4 && hgt < tall) { if (P.safe > 0) continue; if (o.k === 'penguin') { o.done = true; o.flee = clock; o.fd = du > 0 ? -1 : 1; emit(14, wx(uOf(o), o.d), P.y + .5, -o.d, 6, 4, -P.speed * .5, WHITE, .7, .7); crash('Sorry, penguin!', false); continue; } o.done = o.k === 'snowman'; if (o.k === 'snowman') { emit(30, wx(uOf(o), o.d), P.y + 1.5, -o.d, 9, 7, -P.speed * .6, WHITE, 1.1, .9); o.gone = true; crash('Sorry, snowman!', false); } else { crash(TR.look === 2 && (o.tree || o.k === 'pillar') ? 'Hit the ice!' : o.tree ? 'Hugged a tree!' : o.k === 'toro' ? 'Bonk! Stone lantern' : 'Ouch!', true); P.h = Math.sign(du || 1) * .5; } }
    else if (dd < -rad - .3 && !o.near && a < rad + 1.7 && P.tumble <= 0 && hgt < tall) { o.near = true; score(15, 'Close!'); }
  }
}
const treeScale = o => o.r < 0 ? 1 : clamp((E.trees * 1.3 - o.r) * 6, 0, 1);

/* ---------------------------------------------------------------- end of a run */
const MEDAL = [[7000, 'Gold', '#ffc542'], [3800, 'Silver', '#c9d3e6'], [BRONZE, 'Bronze', '#d99a62']];
function finish() {
  const P = state; if (P.over) return; P.over = true; P.trick = null; P.spin = P.flip = 0;
  const run = P.mode === 'run'; if (run) { const tb = Math.max(0, Math.round((75 - P.t) * 40)); P.timeBonus = tb; P.score += tb; audio.fanfare(); fire = 3.2; } else { audio.crash(); }
  P.score = Math.round(P.score); const wasOpen = trackNo > 1 || isOpen(trackNo + 1), old = store.get(bestKey(P.mode), 0), rec = !P.custom && P.score > old; if (rec) store.set(bestKey(P.mode), P.score); const news = !wasOpen && isOpen(trackNo + 1);
  const md = run ? MEDAL.find(m => P.score >= m[0]) : null, up = run ? [...MEDAL].reverse().find(m => P.score < m[0]) : null;
  $('e-medal').textContent = md ? md[1][0] : ''; if (md) $('e-medal').style.background = md[2];
  $('e-title').textContent = run ? (md ? md[1] + ' medal' : 'You made it down') : 'Buried!';
  $('e-sub').textContent = run ? (up ? (up[0] - P.score).toLocaleString('en') + ' more points for ' + up[1].toLowerCase() + '.' : 'That is the top medal. Now beat yourself.') : 'The snow caught you after ' + Math.round(P.d).toLocaleString('en') + ' m.';
  $('e-score').textContent = P.score.toLocaleString('en'); $('e-best').textContent = P.custom ? 'Custom mountain, best not saved' : rec ? 'New best!' : 'Best ' + old.toLocaleString('en');
  const rows = run ? [['Time', P.t.toFixed(1) + ' s'], ['Time bonus', '+' + P.timeBonus.toLocaleString('en')], ['Gates', P.gates + ' of ' + P.gatesAll]] : [['Time', P.t.toFixed(0) + ' s']];
  rows.push(['Stars', P.stars], ['Tricks', P.tricks], ['Top speed', Math.round(P.top * 2.4) + ' km/h']);
  $('e-next').hidden = !news; if (news) $('e-next').textContent = 'New track open: ' + TRACKS[trackNo + 1].name;
  $('e-stats').innerHTML = rows.map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('');
  if (Q.has('film')) return; clearTimeout(finish.t); finish.t = setTimeout(() => { if (state.over) { document.body.classList.add('menu'); $('s-end').hidden = false; $('e-again').focus({ preventScroll: true }); } }, run ? 1900 : 1500);
}
let fire = 0;
function setTrack(i) {
  trackNo = i; TR = TRACKS[i]; uLook.value = TR.look; volcano.visible = TR.look === 1; U.rock.value.set(TR.rock); U.snowline.value = TR.look === 1 ? .32 : 0; pool.material.color.set(TR.lampC); halo.material.color.set(TR.lampC); for (const k in TR.labels) slEl[k].n.textContent = TR.labels[k];
  [...$('presets').children].forEach((b, q) => b.firstChild.textContent = TR.look === 1 ? [, , , 'Petal shower', 'Petal storm'][q] || PRESETS[q][0] : TR.look === 2 && q === 0 ? 'Whole day' : PRESETS[q][0]);
  if (isOpen(i)) store.set('track', i); inCave = 0;
}
function drawMenu() {
  $('m-line').textContent = TR.line; $('m-run').textContent = TR.run; const open = isOpen(trackNo); $('m-lock').hidden = open; $('m-modes').hidden = !open;
  if (!open) $('m-lock').innerHTML = '<b>' + TR.name + '</b><span>Win a bronze medal in the ' + TRACKS[trackNo - 1].name + ' Day Run to open this track.</span>';
  [...$('m-tracks').children].forEach((b, i) => { b.setAttribute('aria-pressed', i === trackNo); b.classList.toggle('locked', !isOpen(i)); }); $('d-easy').setAttribute('aria-pressed', easy); $('d-real').setAttribute('aria-pressed', !easy); $('m-diff').textContent = easy ? 'Light wind, helpful steering' : 'Full wind, wide curves';
}
function bests() { drawMenu(); $('m-custom').hidden = !isCustom(); for (const m of ['run', 'endless']) { const b = store.get(bestKey(m), 0); $('best-' + m).textContent = b ? 'Best ' + b.toLocaleString('en') : ''; } }
async function share(text, url) { const data = { title: 'Alpine Glide', text, url }; try { if (isTouch && navigator.share) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(text + ' ' + url); toast2('Copied. Paste it anywhere.'); } catch (e) { prompt('Copy this:', text + ' ' + url); } }
function toast2(s) { const m = document.body.classList.contains('menu'); $('toast').style.zIndex = 60; $('toast').style.position = 'fixed'; toast(s, 1800); return m; }
const pageUrl = () => location.origin === 'null' || location.protocol === 'file:' ? location.href.split(/[?#]/)[0] : location.origin + location.pathname;

/* ---------------------------------------------------------------- update environment */
const cA = new THREE.Color(), grey = new THREE.Color();
function updateEnv(dt) {
  const P = state;
  let z = null; for (const q of zones) if (P.d >= q.a && P.d < q.b) z = q; if (!z && P.mode === 'run') z = zones[zones.length - 1];
  if (z && z.def) { if (auto) { Object.assign(T, z.def.env); if (z.def.gust && ((z.a / 1560 | 0) & 1)) T.wind = -T.wind; }
    if (P.zone !== z.a) { P.zone = z.a; P.zoneName = z.def.name; $('h-zone').textContent = P.mode === 'free' ? '' : z.def.name; if (P.playing && !P.over && P.mode !== 'free' && P.d > 5) toast(z.def.name); } }
  let ch = false; const k = 1 - Math.exp(-dt * (auto ? .75 : 2.4));
  for (const n in DEF) { if (n === 'time') { let df = ((T.time - E.time) % 24 + 24) % 24; if (!auto && df > 12) df -= 24; if (Math.abs(df) > .002) E.time = (E.time + df * k + 24) % 24; continue; } const df = T[n] - E[n]; if (Math.abs(df) < .0004) { if (df) { E[n] = T[n]; if (n !== 'snow' && n !== 'wind' && n !== 'fog') ch = true; } continue; } const tr = TRACK.includes(n); E[n] += df * (tr ? 1 - Math.exp(-dt * 3.2) : k); if (tr && n !== 'trees') ch = true; }
  if (ch) mapVer++;
  let i = 0; while (K[i + 1][0] < E.time) i++; const a = K[i], b = K[i + 1], f = (E.time - a[0]) / (b[0] - a[0]), mix = (o, n) => o.copy(a[n]).lerp(b[n], f);
  const night = 1 - smooth(5, 6.4, E.time) * (1 - smooth(18.6, 20.2, E.time)), petal = TR.look === 1, dull = clamp(Math.max(E.snow * (petal ? .12 : .85), E.fog), 0, 1); mix(U.top.value, 1); mix(U.hor.value, 2); mix(U.sunC.value, 3);
  const lum = U.hor.value.r * .3 + U.hor.value.g * .55 + U.hor.value.b * .15; grey.setRGB(lum * .84, lum * .9, lum * .98); U.hor.value.lerp(grey, dull * .72); cA.copy(U.hor.value).multiplyScalar(.86); U.top.value.lerp(cA, dull * .85);
  cA.set(TR.tint).multiplyScalar(.3 + lum * .75); U.hor.value.lerp(cA, TR.tintK * (1 - night * .5) * (1 - inCave)); if (inCave > .01) U.hor.value.lerp(cA.setRGB(.2, .52, .72).multiplyScalar(.45 + .55 * (1 - night)), inCave * .75);
  const sp = lerp(a[4], b[4], f) * (1 - dull * .62); U.night.value = night; U.clear.value = 1 - smooth(.15, .7, dull); U.spark.value = (1 - dull) * (1 - night * .4);
  const te = E.time; let el, az; if (te > 5.6 && te < 19.4) { const q = (te - 5.6) / 13.8; el = Math.sin(q * Math.PI) * .95 + .04; az = lerp(1.15, -.42, q); } else { el = .5; az = .42; }
  U.sunD.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  sun.color.copy(U.sunC.value); const swap = te > 5.6 && te < 19.4 ? Math.min(smooth(5.6, 6.2, te), 1 - smooth(19, 19.4, te)) : Math.max(smooth(19.4, 19.8, te), 1 - smooth(5.2, 5.6, te)); sun.intensity = sp * 1.18 * swap * (sun.castShadow ? 1 : 1 - inCave * .85);
  mix(hemi.color, 5); mix(hemi.groundColor, 6); hemi.intensity = lerp(a[7], b[7], f) * (1 + dull * .22) * 1.12; blossomMat.emissiveIntensity = .25 + .75 * (1 - night); if (inCave > .01) { hemi.color.lerp(cA.setRGB(.55, .88, 1), inCave * .7); hemi.groundColor.lerp(cA.setRGB(.2, .55, .8), inCave * .7); hemi.intensity = lerp(hemi.intensity, .8, inCave); } U.amb.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  scene.fog.color.copy(U.hor.value); scene.fog.density = .0042 + E.fog * E.fog * .022 + E.snow * (petal ? .0008 : .0062);
  snowLit.copy(hemi.color).multiplyScalar(hemi.intensity).add(cA.copy(U.sunC.value).multiplyScalar(sp)); snowLit.setRGB(Math.min(1, snowLit.r), Math.min(1, snowLit.g), Math.min(1, snowLit.b));
  flake.tint.value.copy(snowLit).lerp(WHITE, .45); flake.petal.value = petal ? 1 : 0; if (petal) flake.tint.value.multiply(cA.setRGB(1, .7, .8)); flake.amt.value = E.snow * 1.04 * (1 - inCave); gust.op.value = smooth(.3, 1, Math.abs(E.wind)) * .4 * (1 - inCave);
  gust.len.value = E.wind * 5; U.wind.value = E.wind;
  if (!P.paused || P.mode === 'free') { flake.off.value.x += (E.wind * 26 + 1) * dt; flake.off.value.y -= (petal ? 2.2 + E.snow : 3 + E.snow * 6) * dt; gust.off.value.x += E.wind * 60 * dt; gust.off.value.y -= 4 * dt; }
  lampOn = smooth(.25, .8, Math.max(night, E.time > 17.8 ? .6 : 0, dull * .75, inCave));  pool.material.opacity = .5 * lampOn; halo.material.opacity = .85 * lampOn; beam.material.opacity = .34 * Math.max(night, inCave * .5);
}
let lampOn = 0;

/* ---------------------------------------------------------------- draw the visible slice of the hill */
const flat = { chairs: 0 };
function drawObjects() {
  for (const k in inst) inst[k].count = 0; const P = state, D = P.d; let prev = null;
  for (let i = head; i < objs.length; i++) { const o = objs[i], dd = o.d - D; if (dd > 330) break; if (dd < -30) { if (o.k === 'pylon') prev = o; continue; }
    if (o.gone || (o.k === 'star' && (o.done || dd < -4))) continue; const u = uOf(o);
    if (o.crev) { if (dd > 200) continue; const n = 14, w = (E.width + 1) * 2 / n; for (let q = 0; q < n; q++) { const uu = (q + .5) * w - E.width - 1, z = Math.sin(q * 2.1 + o.d) * .9, dz = o.d + z, y = H(uu, dz); put('crev', wx(uu, dz), y + .1, -dz, 0, w * 1.02, 1, o.L, (H(uu, dz + o.L) - y) / o.L, (H(uu + .5, dz) - H(uu - .5, dz)), cxd(o.d)); } continue; }
    if (o.ver !== mapVer) { o.ver = mapVer; o.x = wx(u, o.d); o.y = H(u, o.d); }
    if (o.tree) { const s = treeScale(o) * o.s; if (s > .02) put(o.k, o.x, o.y - .25, -o.d, o.yaw, s); }
    else if (o.k === 'star') put('star', o.x, o.y + o.hgt + Math.sin(clock * 3 + o.d) * .1, -o.d, clock * 2.4 + o.d * .2, 1.05);
    else if (o.k === 'kicker') { const g = (H(u, o.d + o.L) - H(u, o.d)) / o.L; put('kicker', o.x, o.y + .02, -o.d, 0, o.w, o.h, o.L, g, 0, cxd(o.d + 4)); }
    else if (o.k === 'dash') put('dash', o.x, o.y, -o.d, 0, 1, 1, 1, (H(u, o.d + 1) - o.y), 0, cxd(o.d) + o.tx * E.width);
    else if (o.lamp) { put(o.k, o.x, o.y, -o.d, o.yaw, 1); const lh = o.k === 'crystal' ? 1.3 : 3; if (lampOn > .02 && dd < 230) { put('pool', o.x, o.y + .35, -o.d + .6, 0, 11, 1, 11, -S, 0, cxd(o.d)); put('halo', o.x, o.y + lh, -o.d + .9, 0, 3.4); } }
    else if (o.k === 'snowman') put('snowman', o.x, o.y + (o.fan && state.over ? Math.abs(Math.sin(clock * 7 + o.d)) * .8 : 0), -o.d, o.yaw, 1);
    else if (o.k === 'penguin') { const f = o.flee ? clock - o.flee : 0; if (f > 2.5) continue; put('penguin', o.x + (o.fd || 0) * f * 9, o.y + Math.abs(Math.sin(clock * (o.fan ? 7 : 4) + o.d)) * (f || (o.fan && state.over) ? .7 : .08), -o.d - f * 14, o.yaw + Math.sin(clock * 4 + o.d) * .18 + f * 9, o.fan ? 1.35 : 1.15); }
    else if (o.k === 'pylon') { put('pylon', o.x, o.y, -o.d, -cxd(o.d), 1); if (prev) span(prev, o); prev = o; }
    else put(o.k, o.x, o.y, -o.d, o.yaw - (o.gate || o.k === 'log' ? cxd(o.d) : 0), o.s);
  }
  if (P.mode === 'endless') { const f = P.ava, gap = P.d - f; if (gap < 34 || P.over) for (let i = 0; i < 100; i++) { const a = (i * .618) % 1, u = (a * 2 - 1) * (E.width + 16), b = Math.sin(clock * 3 + i * 1.7), dd = f - (i % 5) * 3 + b * 1.5 + Math.abs(u) * -.05, s = 2 + (i % 4) * .8 + b * .4; if (Math.abs(wx(u, dd) - camera.position.x) < 4 + s * 1.3 && dd > -camera.position.z - 6) continue; put('puff', wx(u, dd), H(u, dd) + (i % 5) * 1.4 + b * .8, -dd, i, s); } }
  for (const k in inst) { inst[k].visible = inst[k].count > 0; inst[k].instanceMatrix.needsUpdate = inst[k].visible; }
}
function span(a, b) { // chairlift between two pylons
  const ya = a.y !== undefined && a.ver === mapVer ? a.y : H(uOf(a), a.d), xa = wx(uOf(a), a.d), L = b.d - a.d, t = (clock * 2.2 % 20) / 20;
  for (const s of [-3, 3]) { const m = inst.cable; if (m.count < m.userData.cap) { put('cable', (xa + b.x) / 2 + s, (ya + b.y) / 2 + 13.4, -(a.d + b.d) / 2, 0, 1, 1, L, (b.y - ya) / L, 0, (b.x - xa) / L); }
    for (let i = 0; i < 3; i++) { const q = ((i + (s < 0 ? 1 - t : t)) / 3); put('chair', lerp(xa, b.x, q) + s, lerp(ya, b.y, q) + 13.3, -lerp(a.d, b.d, q), E.wind * .1, 1); } }
}

/* ---------------------------------------------------------------- camera */
const camP = new THREE.Vector3(), look = new THREE.Vector3(), lookS = new THREE.Vector3(); let snapCam = true, fov = 60, orbit = 0;
function updateCam(dt) {
  const P = state, port = camera.aspect < 1, menu = P.mode === 'menu', back = (port ? 10.5 : 8.6) + (menu ? 1 : 0), up = (port ? 4.9 : 3.9), x = wx(P.u, P.d), c = cxd(P.d), z = -P.d;
  const panelR = !$('panel').hidden && !port;
  camP.set(lerp(x, cx(P.d), .16) - c * back * .8, 0, z + back); camP.y = Math.max(P.y + up + (P.grounded ? 0 : .8), ground(P.u, P.d) + up * .8);
  look.set(lerp(x, cx(P.d + 14), .3) + c * 7, P.y + (port ? .1 : .9) - (P.grounded ? 0 : (P.y - H(P.u, P.d)) * .25), z - 11);
  if (menu) { camP.x += port ? 0 : 1.6; look.x += port ? 0 : (innerHeight < 480 ? 3.4 : 2); look.y += port ? -3.4 : .5; }
  if (panelR) { look.x += 2.6; camP.x += 1; } else if (!$('panel').hidden) { look.y -= 5.4; }
  if (P.over && P.mode === 'run') { orbit = Math.min(1, orbit + dt * .35); const q = smooth(0, 1, orbit) * 1.1; camP.x = x + Math.sin(q) * 9; camP.z = z + Math.cos(q) * 9; camP.y = P.y + 3.2; look.lerp(new THREE.Vector3(x, P.y + 1.4, z), smooth(0, 1, orbit)); } else orbit = 0;
  if (snapCam) { camera.position.copy(camP); lookS.copy(look); snapCam = false; }
  const k = 1 - Math.exp(-dt * 7), dz = camP.z - camera.position.z; camera.position.x += (camP.x - camera.position.x) * k; camera.position.y += (camP.y - camera.position.y) * (1 - Math.exp(-dt * 9)); camera.position.z += dz * (P.over ? k : 1);
  lookS.x += (look.x - lookS.x) * k; lookS.y += (look.y - lookS.y) * (1 - Math.exp(-dt * 9)); lookS.z = P.over ? lookS.z + (look.z - lookS.z) * k : look.z;
  if (!P.over) { const m = port ? 1.1 : 2.6, sl = c * back * .8, off0 = menu || panelR ? 3 : 0; camera.position.x = clamp(camera.position.x, x - sl - m - off0, x - sl + m + off0); lookS.x = clamp(lookS.x, x + c * 7 - m * 1.6 - off0, x + c * 7 + m * 1.6 + off0 * 1.4); }
  const h0 = H(camera.position.x - cx(-camera.position.z), -camera.position.z) + 1.3; if (camera.position.y < h0) camera.position.y = h0;
  shake = Math.max(0, shake - dt * 1.4); const gap = P.mode === 'endless' && P.playing ? smooth(38, 6, P.d - P.ava) * .22 : 0, sh = calm ? 0 : shake * .5 + gap + Math.max(0, Math.abs(E.wind) - .5) * .05;
  camera.lookAt(lookS.x + Math.sin(clock * 41) * sh, lookS.y + Math.sin(clock * 53) * sh, lookS.z); camera.rotateZ(calm ? 0 : -P.h * .07);
  const want = calm ? 60 : 58 + clamp(P.speed - 28, 0, 16) * .85 + (P.grounded ? 0 : 3); fov += (want - fov) * k; const hf = Math.tan(fov * Math.PI / 360);
  camera.fov = port ? Math.min(80, 2 * Math.atan(Math.max(hf, .52 * hf / .554 / camera.aspect)) * 180 / Math.PI) : fov; camera.updateProjectionMatrix();
  U.cam.value.copy(camera.position); sky.position.copy(camera.position); ranges.position.copy(camera.position);
  sun.target.position.set(x, P.y, z - 24); sun.position.copy(sun.target.position).addScaledVector(U.sunD.value, 120); if (U.sunD.value.y < .3) sun.position.y = sun.target.position.y + 38;
}

/* ---------------------------------------------------------------- readouts */
let lastH = {}; const setT = (id, v) => { if (lastH[id] !== v) { lastH[id] = v; $(id).textContent = v; } };
function updateHud() {
  const P = state; if (P.mode === 'menu') return; setT('h-score', Math.round(P.score).toLocaleString('en')); setT('h-combo', mult() > 1 ? '×' + mult() : ''); setT('h-speed', Math.round(P.speed * 2.4));
  if (P.mode === 'run') { const f = clamp(P.d / RUN, 0, 1); $('h-fill').style.transform = 'scaleX(' + f.toFixed(3) + ')'; $('h-dot').style.left = (f * 100).toFixed(1) + '%'; }
  if (P.mode === 'endless') { const gap = Math.max(0, P.d - P.ava), f = 1 - clamp(gap / 95, 0, 1); $('h-fill').style.transform = 'scaleX(' + f.toFixed(3) + ')'; setT('h-zone', Math.round(P.d).toLocaleString('en') + ' m, snow ' + Math.round(gap) + ' m behind'); $('white').style.opacity = (P.over ? 1 : smooth(30, 2, gap) * .7).toFixed(2); }
}

/* ---------------------------------------------------------------- frame */
let last = 0, slow = 0, cnt = 0, acc = 0, shadowsOn = true;
function frame(dt) {
  const P = state; clock += dt; U.time.value = clock; P.auto = P.mode === 'menu' || !$('panel').hidden || Q.has('film') || Q.has('bot');
  const live = !P.paused; updateEnv(dt); if (live) { const n = Math.ceil(dt / .0175); for (let i = 0; i < n; i++) sim(dt / n); } else if (P.grounded) P.y = ground(P.u, P.d);
  updateTerrain(P.d); updateCaves(P.d, dt);
  const x = wx(P.u, P.d), g = gSlope(), yaw = Math.atan(cxd(P.d)) + P.h * (P.over ? 1 : 1.05);
  skier.position.set(x, P.y, -P.d); skier.rotation.set(0, 0, 0); skier.rotation.order = 'YXZ'; skier.rotation.y = -yaw + P.spin; let pit = P.grounded ? Math.atan((ground(P.u, P.d + .6) - ground(P.u, P.d - .6)) / 1.2) : clamp(P.vy / Math.max(12, P.speed) * .7, -.6, .4); if (!P.grounded) pit = lerp(poseP, pit, 1 - Math.exp(-dt * 6)); poseP = pit; skier.rotation.x = pit + P.flip;
  if (P.flip || P.tumble > 0) { SK.tilt.position.y = 0; } SK.tilt.rotation.z = P.tumble > 0 ? Math.sin(P.tumble * 9) * .7 : -SK.lean * .62; SK.tilt.rotation.x = P.tumble > 0 ? Math.sin(P.tumble * 6) * .5 : 0;
  if (live) poseSkier(dt, clock);
  if (beam.material.opacity > .01) { const bd = P.d + 11, bu = P.u + Math.sin(P.h) * 9; beam.matrix.set(9, 0, -cxd(bd) * 22, wx(bu, bd), 0, 1, -(H(bu, bd + 6) - H(bu, bd - 6)) / 12 * 22, H(bu, bd) + .3, 0, 0, 22, -bd, 0, 0, 0, 1); }
  if (P.mode === 'run') { arch.position.set(cx(RUN), H(0, RUN), -RUN); arch.rotation.y = -Math.atan(cxd(RUN)); const s = (E.width + 1.5) / 12.5; arch.scale.set(s, Math.min(1.2, s), 1); }
  if (fire > 0) { fire -= dt; if (Math.random() < dt * 7) { const a = (Math.random() - .5) * 26; emit(34, x + a, P.y + 8 + Math.random() * 9, -P.d - 12 + Math.random() * 10, 15, 6, 0, 'mix', .5, 1.3, 7); audio.hit(700, .4, .15); } }
  if (P.mode === 'endless' && P.playing) { const gap = P.d - P.ava; if (gap < 30 && Math.random() < dt * 60) emit(3, x + (Math.random() - .5) * 22, P.y + 1 + Math.random() * 4, camera.position.z + 1, 5, 3, -P.speed - 7, WHITE, 2, .8, 3); }
  if (live) { updateParticles(dt); } drawTracks(); drawObjects(); updateCam(dt); updateHud();
  audio.loops(clamp(P.speed / 42, 0, 1), clamp(Math.abs(P.h) * 1.7, 0, 1), P.grounded, Math.abs(E.wind), P.mode === 'endless' ? smooth(70, 5, P.d - P.ava) : 0, P.playing && live && !(P.over && P.speed < 1));
  renderer.render(scene, camera);
}
let poseP = 0;
function loop(now) {
  requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; if (document.hidden) return; frame(clamp(raw, .001, .05));
  // keep it smooth on slower phones: lower the resolution first, then drop shadows
  if (raw < .2 && !Q.has('hq')) { acc += raw; if (++cnt >= 50) { const avg = acc / cnt; acc = cnt = 0; if (avg > .0225) { if (++slow >= 2) { slow = 0; if (ratio > 1) { ratio = Math.max(1, ratio - .3); resize(); } else if (shadowsOn) { shadowsOn = false; sun.castShadow = false; } else if (ratio > .7) { ratio -= .15; resize(); } } } else slow = 0; } }
}

/* ---------------------------------------------------------------- mountain panel */
const SL = [
  ['time', 'Time of day', 0, 23.9, .1, v => { const h = v | 0, m = Math.round((v - h) * 60 / 6) * 6; return String(h).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }],
  ['snow', 'Snowfall', 0, 1, .01, v => v < .01 ? 'none' : Math.round(v * 100) + '%'],
  ['wind', 'Wind', -1, 1, .01, v => Math.abs(v) < .03 ? 'calm' : (v < 0 ? '← ' : '') + Math.round(Math.abs(v) * 100) + '%' + (v > 0 ? ' →' : '')],
  ['fog', 'Fog', 0, 1, .01, v => v < .01 ? 'none' : Math.round(v * 100) + '%'],
  ['trees', 'Forest', 0, 1, .01, v => v < .01 ? 'bare' : Math.round(v * 100) + '%'],
  ['width', 'Trail width', 7, 24, .5, v => Math.round(v * 2) + ' m'],
  ['curves', 'Curves', 0, 2, .05, v => v < .05 ? 'straight' : Math.round(v * 100) + '%'],
  ['hills', 'Hills', 0, 3, .05, v => v < .05 ? 'smooth' : Math.round(v * 100) + '%']
];
const slEl = {};
SL.forEach(([k, name, a, b, s, f]) => { const l = document.createElement('label'); l.innerHTML = '<span>' + name + '</span><output></output><input type="range" min="' + a + '" max="' + b + '" step="' + s + '">'; $('sliders').appendChild(l); const i = l.querySelector('input'); slEl[k] = { i, o: l.querySelector('output'), f, n: l.querySelector('span') };
  i.addEventListener('input', () => { if (!TRACK.includes(k) && auto) { auto = false; for (const n of ['time', 'snow', 'wind', 'fog']) T[n] = E[n]; } T[k] = +i.value; syncPanel(k); }); });
PRESETS.forEach(([n, v]) => { const b = document.createElement('button'); b.textContent = n; b.addEventListener('click', () => { if (v) { auto = false; Object.assign(T, v); } else { auto = true; } state.preset = n; syncPanel(); }); $('presets').appendChild(b); });
function syncPanel(skip) { for (const k in slEl) { const e = slEl[k]; if (k !== skip) e.i.value = T[k]; e.o.textContent = e.f(T[k]); }
  const hit = auto ? 0 : PRESETS.findIndex(p => p[1] && Object.keys(p[1]).every(k => Math.abs(p[1][k] - T[k]) < .001)); [...$('presets').children].forEach((b, q) => b.classList.toggle('on', q === hit)); if (isCustom()) state.custom = true; }
let pauseBack = false;
function openPanel() { $('panel').hidden = false; syncPanel(); if (state.mode === 'free') document.body.classList.add('menu'); }
function closePanel(q) { if ($('panel').hidden) return; $('panel').hidden = true; if (state.mode === 'free') document.body.classList.remove('menu'); if (!q && pauseBack) $('s-pause').hidden = false; pauseBack = false; state.safe = 1.5; }
setInterval(() => { if (!$('panel').hidden && auto) syncPanel(); }, 400);
const link = () => pageUrl() + '#m=' + (auto ? 'a,0,0,0' : ['time', 'snow', 'wind', 'fog'].map(k => +T[k].toFixed(2)).join(',')) + ',' + TRACK.map(k => +T[k].toFixed(2)).join(',') + ',' + trackNo;
function readLink() { const m = /^#m=([a0-9.,-]+)$/.exec(location.hash); if (!m) return; const v = m[1].split(','); if (v.length !== 8 && v.length !== 9) return; const tk = +v[8] || 0; if (TRACKS[tk]) { guest = tk; setTrack(tk); } auto = v[0] === 'a'; ['time', 'snow', 'wind', 'fog', ...TRACK].forEach((k, i) => { if (auto && i < 4) return; const n = parseFloat(v[i]), s = SL.find(q => q[0] === k); if (isFinite(n)) T[k] = clamp(n, s[2], s[3]); }); Object.assign(E, T); mapVer++; }

/* ---------------------------------------------------------------- controls */
function pause(on) { const P = state; if (!P.playing || P.over || P.paused === on) return; P.paused = on; $('s-pause').hidden = !on; document.body.classList.toggle('menu', on); if (on) { closePanel(true); release(); $('p-resume').focus({ preventScroll: true }); } }
function release() { input.left = input.right = input.tuckK = input.tuckT = 0; input.joy = false; input.jx = input.jy = 0; $('knob').style.transform = ''; $('t-tuck').classList.remove('on'); joyId = null; }
function soundLabel() { $('p-sound').textContent = audio.muted ? 'Sound off' : 'Sound on'; $('m-sound').setAttribute('aria-pressed', !audio.muted); $('m-sound').classList.toggle('off', audio.muted); }
const flipSound = () => { audio.init(); audio.setMuted(!audio.muted); soundLabel(); }; soundLabel();
TRACKS.forEach((t, i) => { const b = document.createElement('button'); b.innerHTML = '<i></i>' + t.short; b.className = 'trk k' + i; b.setAttribute('aria-label', t.name); b.addEventListener('click', () => { setTrack(i); start('menu'); }); $('m-tracks').appendChild(b); });
for (const [i, v] of [['d-easy', true], ['d-real', false]]) $(i).addEventListener('click', () => { easy = v; store.set('easy', v); bests(); });
$('e-next').addEventListener('click', () => { setTrack(trackNo + 1); start('run'); });
document.querySelectorAll('.run').forEach(b => b.addEventListener('click', () => start(b.dataset.mode)));
$('b-pause').addEventListener('click', () => pause(true)); $('p-resume').addEventListener('click', () => pause(false)); $('p-retry').addEventListener('click', () => start(state.mode)); $('p-menu').addEventListener('click', () => start('menu'));
$('p-sound').addEventListener('click', flipSound); $('m-sound').addEventListener('click', flipSound); $('e-again').addEventListener('click', () => start(state.mode)); $('e-menu').addEventListener('click', () => start('menu'));
$('p-mtn').addEventListener('click', () => { if (state.mode === 'free') { pause(false); openPanel(); } else { $('s-pause').hidden = true; openPanel(); pauseBack = true; } }); $('b-mtn').addEventListener('click', openPanel); $('m-reset').addEventListener('click', () => { auto = true; TRACK.forEach(k => T[k] = DEF[k]); start('menu'); }); $('pn-close').addEventListener('click', () => closePanel());
$('pn-reset').addEventListener('click', () => { auto = true; TRACK.forEach(k => T[k] = DEF[k]); syncPanel(); }); $('pn-share').addEventListener('click', () => share('Ski the mountain I made in Alpine Glide:', link()));
$('e-share').addEventListener('click', () => { const P = state; share(P.mode === 'run' ? 'I scored ' + P.score.toLocaleString('en') + ' in Alpine Glide, ' + TR.name + (easy ? '' : ' (Real)') + '. Can you beat it?' : 'I outran the Alpine Glide avalanche for ' + Math.round(P.d).toLocaleString('en') + ' m. Can you beat it?', P.custom ? link() : pageUrl()); });
const root = document.documentElement; if (!root.requestFullscreen) $('m-full').hidden = true; else $('m-full').addEventListener('click', () => { (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {}); });
const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'tuckK', KeyS: 'tuckK', ShiftLeft: 'tuckK', ShiftRight: 'tuckK' };
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const P = state, inUi = document.body.classList.contains('menu'); if (e.code === 'KeyM' && !e.repeat) flipSound(); if (e.code === 'KeyH' && !e.repeat) document.body.classList.toggle('clean');
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { if (!$('panel').hidden) closePanel(); else pause(!P.paused); return; } if (e.code === 'KeyR' && !e.repeat && P.playing && !$('panel').matches(':focus-within')) { start(P.mode); return; }
  if (inUi) return; if (KEY[e.code]) { input[KEY[e.code]] = 1; e.preventDefault(); } if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) { e.preventDefault(); if (!e.repeat) jump(); } });
addEventListener('keyup', e => { if (KEY[e.code]) input[KEY[e.code]] = 0; });
let joyId = null, joyC = [0, 0]; const JR = 40;
const stage = $('stage'); function joyMove(e) { let x = e.clientX - joyC[0], y = e.clientY - joyC[1]; const l = Math.hypot(x, y); if (l > JR) { x *= JR / l; y *= JR / l; } input.jx = Math.abs(x) < 3 ? 0 : Math.sign(x) * Math.pow(Math.abs(x) / JR, .8); input.jy = y / JR; $('knob').style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
stage.addEventListener('pointerdown', e => { audio.init(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); if (e.pointerType === 'mouse' && !isTouch) return; e.preventDefault(); if (!isTouch) { document.body.classList.add('touch'); }
  if (e.clientX < innerWidth * .55 && joyId === null) { joyId = e.pointerId; const j = $('joy'); joyC = [Math.max(66, e.clientX), Math.min(innerHeight - 66, e.clientY)]; j.style.left = joyC[0] - 62 + 'px'; j.style.top = joyC[1] - 62 + 'px'; j.style.bottom = 'auto'; input.joy = true; joyMove(e); try { stage.setPointerCapture(e.pointerId); } catch (x) {} } else if (e.pointerId !== joyId) jump(); });
stage.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
const joyEnd = e => { if (e.pointerId !== joyId) return; joyId = null; input.joy = false; input.jx = input.jy = 0; $('knob').style.transform = ''; const j = $('joy'); j.style.left = j.style.top = j.style.bottom = ''; }; stage.addEventListener('pointerup', joyEnd); stage.addEventListener('pointercancel', joyEnd);
$('t-jump').addEventListener('pointerdown', e => { e.preventDefault(); $('t-jump').classList.add('on'); jump(); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) $('t-jump').addEventListener(n, () => $('t-jump').classList.remove('on'));
$('t-tuck').addEventListener('pointerdown', e => { e.preventDefault(); input.tuckT = 1; $('t-tuck').classList.add('on'); try { $('t-tuck').setPointerCapture(e.pointerId); } catch (x) {} }); for (const n of ['pointerup', 'pointercancel']) $('t-tuck').addEventListener(n, () => { input.tuckT = 0; $('t-tuck').classList.remove('on'); });
document.addEventListener('contextmenu', e => e.preventDefault()); for (const n of ['touchmove', 'gesturestart']) document.addEventListener(n, e => { if (!e.target.closest || !e.target.closest('.p-body,.card')) e.preventDefault(); }, { passive: false });
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(true); if (audio.ctx) audio.ctx.suspend(); } else { last = performance.now(); if (audio.ctx) audio.ctx.resume().catch(() => {}); } }); addEventListener('blur', release);
renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); pause(true); });

/* ---------------------------------------------------------------- go */
setTrack(clamp(Q.has('track') ? (+Q.get('track') || 1) - 1 : store.get('track', 0), 0, 2)); resize(); readLink(); if (Q.has('film')) document.body.classList.add('clean'); start('menu'); state.d = 0;
if (Q.has('film')) start(Q.get('film') === 'free' ? 'free' : 'run'); if (location.hash.startsWith('#m=')) setTimeout(() => toast2("You're on a friend's mountain"), 600);
if (Q.has('dev')) window.AG = { setTrack, setEasy: v => easy = v, zones: () => zones, isOpen, bot, runBot, SK, camera, skier, crash, state, E, T, frame, start, renderer, input, jump, setAuto: v => auto = v, finish, openPanel, pause, sim, objs: () => objs, updateEnv };
if (!Q.has('dev')) { last = performance.now(); requestAnimationFrame(loop); }
})();
