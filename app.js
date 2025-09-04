/* =========================
   UTIL & AUDIO
========================= */
const clamp = (x,a,b)=>Math.max(a,Math.min(b,x));
const normalizeDeg = a => ((a % 360) + 360) % 360;
const ensureArray = x => x ? (Array.isArray(x) ? x : [x]) : [];

let SOUND_ON = true;
let audioCtx;
function ensureAudio(){ if(!audioCtx) audioCtx = new (window.AudioContext||window.webkitAudioContext)(); }

function blip({freq=800, dur=0.04, type='square', gain=0.04}={}) {
  if (!SOUND_ON) return;
  ensureAudio();
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.value = freq; g.gain.value = gain;
  o.connect(g); g.connect(audioCtx.destination);
  const now = audioCtx.currentTime;
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  o.start(now); o.stop(now + dur);
}
function whoosh({dur=0.3, start=200, end=800}={}) {
  if (!SOUND_ON) return;
  ensureAudio();
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type='sawtooth'; o.connect(g); g.connect(audioCtx.destination);
  const now = audioCtx.currentTime;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.06, now+0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, now+dur);
  o.frequency.setValueAtTime(start, now);
  o.frequency.exponentialRampToValueAtTime(end, now+dur);
  o.start(now); o.stop(now+dur);
}
function chime(){
  if (!SOUND_ON) return;
  ensureAudio();
  const notes=[880,1174,1568]; let t=audioCtx.currentTime;
  notes.forEach((f)=>{
    const o=audioCtx.createOscillator(), g=audioCtx.createGain();
    o.type='sine'; o.frequency.value=f; o.connect(g); g.connect(audioCtx.destination);
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(0.07,t+0.02);
    g.gain.exponentialRampToValueAtTime(0.0001,t+0.22);
    o.start(t); o.stop(t+0.24); t+=0.12;
  });
}
window.addEventListener('touchstart',()=>{ try{ if(audioCtx&&audioCtx.state==='suspended') audioCtx.resume(); }catch{} },{once:true});

/* =========================
   ELEMENTS & STATE
========================= */
const wheelWrapper = document.getElementById('currentWheel');
const wheelTitle = document.getElementById('wheelTitle');
const canvas = document.getElementById('wheelCanvas');
const ctx = canvas.getContext('2d');
const wheel = document.getElementById('wheel');
const spinBtn = document.getElementById('spinBtn');
const nextBtn = document.getElementById('nextBtn');
const resultDisplay = document.getElementById('resultDisplay');
const stepCounter = document.getElementById('stepCounter');
const progressFill = document.getElementById('progressFill');
const toggleSoundBtn = document.getElementById('toggleSoundBtn');

const colors = ['#10e070','#21b8ff','#ff3b6b','#ffd166','#6c5ce7','#00d1b2','#ff9f1c','#2ec4b6','#c77dff','#ef476f'];

let currentStep = 0;
let results = {};
let currentRotation = 0; // deg (we keep continuity between steps)
let segments = []; // [{label,start,end,midDeg}]

/* =========================
   CANVAS SIZING (crisp & symmetric)
========================= */
function resizeCanvasToWheel(){
  let w = wheel.clientWidth, h = wheel.clientHeight;
  if (!w || !h) { w = h = 452; } // fallback if hidden
  const size = Math.min(w, h);
  const dpr = window.devicePixelRatio || 1;

  canvas.style.width  = size + 'px';
  canvas.style.height = size + 'px';

  canvas.width  = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS pixels
  ctx.imageSmoothingEnabled = false;
  ctx.lineJoin = 'round';
  ctx.lineCap  = 'round';
}

/* =========================
   SCHEMA (weighted, story order)
========================= */
const SCHEMA = (()=>{

  // helpers
  const range = (a,b,step=1)=>{ const out=[]; for(let v=a; v<=b; v+=step) out.push(v); return out; };
  const weigh = (arr, fn)=> arr.map(v=>({label:String(v), weight:Math.max(0.001, Number(fn(v))||0.001)}));
  const lerpMap = (v, inA, inB, outA, outB)=>{ const t = (v-inA)/(inB-inA); return outA + clamp(t,0,1)*(outB-outA); };
  const scaleGaussian = (x, mu, sigma, base=0.2)=> base + Math.exp(-0.5 * Math.pow((x-mu)/sigma,2));

  return [
    /* ===== EARLY ===== */
    { key: "Start Age", options: range(14,21),
      weightsFn: () => weigh(range(14,21), v => lerpMap(v,14,21,1.2,0.8))
    },
    { key: "Career Length (years)", options: [5,7,9,11,13,15,17,19,21,23],
      weightsFn: (r)=>{
        const start=r["Start Age"]||17;
        const maxLen = Math.max(5, 42 - start);
        return [5,7,9,11,13,15,17,19,21,23].map(y=>({label:String(y), weight: y<=maxLen ? (0.9 + (y-5)*(0.3/18)) : 0.02}));
      }
    },
    { key: "Dominant Foot", options: ["Right","Left"],
      weightsFn: ()=> [{label:"Right",weight:0.8},{label:"Left",weight:0.2}]
    },
    { key: "Primary Position", options: ["GK","CB","FB/WB","DM","CM","AM","Winger","Striker"],
      weightsFn: ()=> weigh(["GK","CB","FB/WB","DM","CM","AM","Winger","Striker"], v => ({
        "GK":0.12,"CB":0.15,"FB/WB":0.15,"DM":0.13,"CM":0.18,"AM":0.1,"Winger":0.1,"Striker":0.07
      }[v] || 0.1))
    },
    { key: "Height (cm)", options: range(165,203),
      weightsFn: (r) => {
        const pos=r["Primary Position"];
        return weigh(range(165,203), h=>{
          if(pos==="GK") return scaleGaussian(h,192,6, 0.25);
          if(pos==="CB") return scaleGaussian(h,188,6, 0.22);
          if(pos==="Striker") return scaleGaussian(h,184,7, 0.2);
          if(pos==="Winger"||pos==="AM") return scaleGaussian(h,176,6, 0.2);
          return scaleGaussian(h,180,7, 0.2);
        });
      }
    },
    { key: "Youth Academy", options: ["Local Grassroots","Regional Academy","Big Club Academy","Late Discovery","Street Football"],
      weightsFn: (r)=> {
        const age=r["Start Age"]||16;
        const bigBias = age <= 15 ? 1.4 : 1.0;
        return weigh(["Local Grassroots","Regional Academy","Big Club Academy","Late Discovery","Street Football"], v => ({
          "Local Grassroots": 1.0,
          "Regional Academy": 1.1,
          "Big Club Academy": 0.9*bigBias,
          "Late Discovery": age>=18?1.3:0.7,
          "Street Football": 1.0
        }[v]));
      }
    },
    { key: "Debut League Tier", options: ["Top Division","2nd Division","3rd Division","Non-League/Lower"],
      weightsFn: (r)=>{
        const ya=r["Youth Academy"];
        const base={"Top Division":0.25,"2nd Division":0.4,"3rd Division":0.25,"Non-League/Lower":0.1};
        if(ya==="Big Club Academy"){ base["Top Division"]+=0.12; base["2nd Division"]-=0.07; }
        if(ya==="Late Discovery"){ base["Top Division"]-=0.08; base["3rd Division"]+=0.06; base["Non-League/Lower"]+=0.05; }
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.05, base[k])}));
      }
    },
    { key: "First Club Type", options: ["Big Club","Mid-Table","Yo-Yo Club","Feeder Club","Small Local"],
      weightsFn: (r)=>{
        const dlt=r["Debut League Tier"];
        const base={ "Big Club":0.18, "Mid-Table":0.34, "Yo-Yo Club":0.18, "Feeder Club":0.18, "Small Local":0.12 };
        if(dlt==="Top Division"){ base["Big Club"]+=0.12; base["Small Local"]-=0.08; }
        if(dlt==="Non-League/Lower"){ base["Small Local"]+=0.12; base["Big Club"]-=0.08; }
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.05, base[k])}));
      }
    },

    /* ===== ATTRIBUTES ===== */
    { key: "Playstyle Archetype", options: ["Shot-Stopper","Ball-Playing CB","Destroyer DM","Box-to-Box","Deep-Lying Playmaker","Advanced Playmaker","Inside Forward","Traditional Winger","Target Man","Poacher","Complete Forward","Wing-Back Engine"],
      weightsFn: (r)=>{
        const pos=r["Primary Position"];
        const map={
          GK:["Shot-Stopper"],
          CB:["Ball-Playing CB","Destroyer DM"],
          "FB/WB":["Wing-Back Engine","Traditional Winger","Box-to-Box"],
          DM:["Destroyer DM","Deep-Lying Playmaker"],
          CM:["Box-to-Box","Deep-Lying Playmaker"],
          AM:["Advanced Playmaker","Inside Forward"],
          Winger:["Traditional Winger","Inside Forward"],
          Striker:["Poacher","Target Man","Complete Forward"]
        };
        const fav = (map[pos]||[]);
        return ["Shot-Stopper","Ball-Playing CB","Destroyer DM","Box-to-Box","Deep-Lying Playmaker","Advanced Playmaker","Inside Forward","Traditional Winger","Target Man","Poacher","Complete Forward","Wing-Back Engine"]
          .map(v=>({label:v, weight: fav.includes(v)?1.35:0.7}));
      }
    },
    { key: "Traits (2 picks)", options: ["Leader","Flair","Tireless Runner","Set-Piece Specialist","Dribbler","Aerial Dominance","Long-Shot Taker","Tactical Intelligence","Press-Resistant","Aggressive Interceptor","Playmaker Vision","Clutch Mentality"],
      weightsFn: (r)=>{
        const pos=r["Primary Position"];
        const bias = {
          "GK": ["Aerial Dominance","Clutch Mentality"],
          "CB": ["Aerial Dominance","Aggressive Interceptor","Leader"],
          "FB/WB": ["Tireless Runner","Dribbler","Set-Piece Specialist"],
          "DM": ["Tactical Intelligence","Aggressive Interceptor","Leader"],
          "CM": ["Playmaker Vision","Tireless Runner","Tactical Intelligence"],
          "AM": ["Flair","Playmaker Vision","Long-Shot Taker"],
          "Winger": ["Dribbler","Flair","Tireless Runner"],
          "Striker": ["Clutch Mentality","Aerial Dominance","Long-Shot Taker"]
        }[pos] || [];
        return ["Leader","Flair","Tireless Runner","Set-Piece Specialist","Dribbler","Aerial Dominance","Long-Shot Taker","Tactical Intelligence","Press-Resistant","Aggressive Interceptor","Playmaker Vision","Clutch Mentality"]
          .map(v=>({label:v, weight:bias.includes(v)?1.35:0.85}));
      }
    },
    { key: "Injury Proneness", options: ["Low","Medium","High"],
      weightsFn: ()=> [{label:"Low",weight:1.1},{label:"Medium",weight:1.0},{label:"High",weight:0.85}]
    },
    { key: "Stamina Tier", options: ["Average","Good","Great","Elite"],
      weightsFn: (r)=> {
        const pos=r["Primary Position"];
        const bump = (pos==="FB/WB"||pos==="CM"||pos==="Winger")?0.2:0;
        const base={"Average":0.9,"Good":1.0,"Great":1.05+bump,"Elite":0.85+bump};
        return Object.keys(base).map(k=>({label:k, weight:base[k]}));
      }
    },
    { key: "Pace Tier", options: ["Below Avg","Average","Fast","Explosive"],
      weightsFn: (r)=>{
        const pos=r["Primary Position"];
        const boost = (pos==="Winger"||pos==="Striker"||pos==="FB/WB")?1.25:1.0;
        const nerf = (pos==="CB"||pos==="GK")?0.85:1.0;
        const base={"Below Avg":0.9*nerf,"Average":1.05,"Fast":1.0*boost,"Explosive":0.85*boost};
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.05, base[k])}));
      }
    },
    { key: "Technical Focus", options: ["Finishing","Passing","Dribbling","Defending","Shot-Stopping","Set-Pieces"],
      weightsFn: (r)=>{
        const pos=r["Primary Position"];
        const map={
          GK:{ "Shot-Stopping":1.5, "Passing":1.1, "Set-Pieces":0.7 },
          CB:{ "Defending":1.5, "Passing":1.1 },
          "FB/WB":{ "Dribbling":1.2, "Passing":1.2, "Defending":1.1 },
          DM:{ "Defending":1.3, "Passing":1.3 },
          CM:{ "Passing":1.4, "Dribbling":1.1 },
          AM:{ "Passing":1.3, "Dribbling":1.3, "Finishing":1.1 },
          Winger:{ "Dribbling":1.5, "Finishing":1.1, "Set-Pieces":1.1 },
          Striker:{ "Finishing":1.6, "Dribbling":1.1 }
        }[pos]||{};
        return ["Finishing","Passing","Dribbling","Defending","Shot-Stopping","Set-Pieces"].map(v=>({label:v, weight:map[v]||0.9}));
      }
    },

    /* ===== CLUB CAREER & STATS ===== */
    { key: "Peak Overall (rating band)", options: ["76-80","81-84","85-88","89-92","93-96"],
      weightsFn: (r)=>{
        const pos=r["Primary Position"]; const academy=r["Youth Academy"];
        let shift=0; if(academy==="Big Club Academy") shift+=0.15; if(pos==="GK"||pos==="CB") shift+=0.05;
        const base={"76-80":0.28,"81-84":0.32,"85-88":0.24+shift,"89-92":0.12+shift*0.6,"93-96":0.04+shift*0.3};
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.03, base[k])}));
      }
    },
    { key: "Major Club Trophies", options: ["0-1","2-4","5-8","9-14","15+"],
      weightsFn: (r)=>{
        const peak=r["Peak Overall (rating band)"]||"81-84";
        const boost = {"76-80":-0.1,"81-84":0,"85-88":0.15,"89-92":0.3,"93-96":0.45}[peak]||0;
        const base={"0-1":0.34,"2-4":0.28,"5-8":0.2,"9-14":0.12,"15+":0.06};
        Object.keys(base).forEach(k=> base[k]+=boost*(k==="15+"?0.6:(k==="9-14"?0.4:(k==="5-8"?0.2:-0.1))));
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.04, base[k])}));
      }
    },
    { key: "Transfer Record Fee", options: ["None","< €10m","€10-30m","€30-70m","€70-120m","€120m+"],
      weightsFn: (r)=>{
        const peak=r["Peak Overall (rating band)"];
        const trophy=r["Major Club Trophies"];
        let bump=0; if(peak==="89-92"||peak==="93-96") bump+=0.25;
        if(trophy==="15+"||trophy==="9-14") bump+=0.15;
        const base={"None":0.24,"< €10m":0.2,"€10-30m":0.2,"€30-70m":0.18,"€70-120m":0.12,"€120m+":0.06+bump};
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.03, base[k])}));
      }
    },
    { key: "Discipline (cards/season peak)", options: ["Very Clean","Clean","Average","Spiky","Hot-Head"],
      weightsFn: ()=> ["Very Clean","Clean","Average","Spiky","Hot-Head"]
        .map(v=>({label:v, weight:({"Very Clean":0.18,"Clean":0.28,"Average":0.3,"Spiky":0.17,"Hot-Head":0.07}[v])}))
    },
    { key: "Club Loyalty", options: ["One-Club","Few Clubs","Journeyman"],
      weightsFn: (r)=>{
        const fee=r["Transfer Record Fee"];
        const base={"One-Club":0.22,"Few Clubs":0.48,"Journeyman":0.3};
        if(fee==="€120m+"||fee==="€70-120m"){ base["Few Clubs"]+=0.12; base["One-Club"]-=0.1; }
        if(fee==="None"){ base["One-Club"]+=0.08; base["Journeyman"]-=0.05; }
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.05, base[k])}));
      }
    },

    /* ===== INTERNATIONAL ===== */
    { key: "National Team Tier", options: ["Minnow","Mid-Tier","Strong","Powerhouse"],
      weightsFn: ()=> ["Minnow","Mid-Tier","Strong","Powerhouse"]
        .map(v=>({label:v, weight:({"Minnow":0.22,"Mid-Tier":0.38,"Strong":0.26,"Powerhouse":0.14}[v])}))
    },
    { key: "International Caps", options: ["0-9","10-29","30-59","60-99","100+"],
      weightsFn: (r)=>{
        const peak=r["Peak Overall (rating band)"]; const tier=r["National Team Tier"];
        let bias=0; if(peak==="89-92"||peak==="93-96") bias+=0.25; if(tier==="Powerhouse"||tier==="Strong") bias+=0.1;
        const base={"0-9":0.2,"10-29":0.28,"30-59":0.25,"60-99":0.18,"100+":0.09+bias};
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.04, base[k])}));
      }
    },
    { key: "International Trophies", options: ["None","Regional","World Cup/Euro/Copa"],
      weightsFn: (r)=>{
        const tier=r["National Team Tier"];
        const base={"None":0.62,"Regional":0.28,"World Cup/Euro/Copa":0.10};
        if(tier==="Powerhouse"){ base["World Cup/Euro/Copa"]+=0.08; base["None"]-=0.06; }
        if(tier==="Minnow"){ base["Regional"]-=0.08; }
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.03, base[k])}));
      }
    },
    { key: "Ballon d'Or Count", options: [0,1,2,3,4,5],
      weightsFn: (r)=>{
        const peak=r["Peak Overall (rating band)"]; const cups=r["International Trophies"]; const trophies=r["Major Club Trophies"];
        let bump = (peak==="93-96"?0.35:(peak==="89-92"?0.2:0));
        if(cups==="World Cup/Euro/Copa") bump+=0.15;
        if(trophies==="15+"||trophies==="9-14") bump+=0.1;
        const base={0:0.72, 1:0.16, 2:0.07, 3:0.03, 4:0.015, 5:0.005+bump};
        return [0,1,2,3,4,5].map(v=>({label:String(v), weight:Math.max(0.002, base[v])}));
      }
    },

    /* ===== SKILL / SPECIAL ===== */
    { key: "Weak Foot (★)", options: [2,3,4,5],
      weightsFn: (r)=>{
        const foot=r["Dominant Foot"];
        const base={2:0.28,3:0.38,4:0.24,5:0.10 + (foot==="Left"?0.02:0)};
        return [2,3,4,5].map(v=>({label:String(v), weight:base[v]}));
      }
    },
    { key: "Skill Moves (★)", options: [2,3,4,5],
      weightsFn: (r)=>{
        const pos=r["Primary Position"];
        let bump=(pos==="Winger"||pos==="AM"||pos==="Striker")?0.08:0;
        const base={2:0.26,3:0.34,4:0.28+bump,5:0.12+bump*0.6};
        return [2,3,4,5].map(v=>({label:String(v), weight:base[v]}));
      }
    },
    { key: "Preferred Formation", options: ["4-3-3","4-2-3-1","3-5-2","4-4-2","4-1-4-1","5-2-3"],
      weightsFn: (r)=>{
        const pos=r["Primary Position"];
        const base={"4-3-3":0.28,"4-2-3-1":0.28,"3-5-2":0.14,"4-4-2":0.14,"4-1-4-1":0.10,"5-2-3":0.06};
        if(pos==="Winger") base["4-3-3"]+=0.12;
        if(pos==="Striker") base["4-4-2"]+=0.08;
        if(pos==="CB"||pos==="FB/WB") base["3-5-2"]+=0.06;
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.04, base[k])}));
      }
    },
    { key: "Captaincy", options: ["Never","Occasional","Regular Captain"],
      weightsFn: (r)=>{
        const leader = ensureArray(r["Traits (2 picks)"]).includes("Leader") ? 1.6 : 1.0;
        const base={"Never":0.48/leader,"Occasional":0.36*leader,"Regular Captain":0.16*leader};
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.06, base[k])}));
      }
    },
    { key: "Signature Celebration", options: ["Knee Slide","Backflip","Arms Out","Phone Call","Meditation","Mask"],
      weightsFn: ()=> ["Knee Slide","Backflip","Arms Out","Phone Call","Meditation","Mask"].map(v=>({label:v, weight:1}))
    },
    { key: "Media Persona", options: ["Low-Key","Balanced","Charismatic","Spicy"],
      weightsFn: (r)=> {
        const trophies=r["Major Club Trophies"];
        const base={"Low-Key":0.32,"Balanced":0.36,"Charismatic":0.22,"Spicy":0.10};
        if(trophies==="15+"||trophies==="9-14"){ base["Charismatic"]+=0.06; base["Spicy"]+=0.04; base["Low-Key"]-=0.06; }
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.04, base[k])}));
      }
    },

    /* ===== ENDGAME ===== */
    { key: "Post-Retirement Path", options: ["Pundit","Manager","Academy Director","Entrepreneur","Humanitarian","National Team Coach"],
      weightsFn: (r)=>{
        const cap=r["Captaincy"];
        const base={"Pundit":0.24,"Manager":0.26,"Academy Director":0.14,"Entrepreneur":0.14,"Humanitarian":0.12,"National Team Coach":0.10};
        if(cap==="Regular Captain"){ base["Manager"]+=0.1; base["National Team Coach"]+=0.05; base["Pundit"]-=0.06; }
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.04, base[k])}));
      }
    },
    { key: "Legacy", options: ["Cult Hero","Fan Favorite","Domestic Legend","International Icon","All-Time Great"],
      weightsFn: (r)=>{
        const bo=Number(r["Ballon d'Or Count"]||0);
        const cups=r["International Trophies"];
        const trophies=r["Major Club Trophies"];
        let bump=0;
        if(bo>=2) bump+=0.25;
        if(cups==="World Cup/Euro/Copa") bump+=0.2;
        if(trophies==="15+") bump+=0.15;
        const base={"Cult Hero":0.28,"Fan Favorite":0.32,"Domestic Legend":0.22,"International Icon":0.14,"All-Time Great":0.04+bump};
        return Object.keys(base).map(k=>({label:k, weight:Math.max(0.03, base[k])}));
      }
    }
  ];
})();

/* =========================
   WEIGHT BUILD + DRAW (weighted slices, perfect symmetry)
========================= */
function buildWeightedOptions(schemaEntry){
  const base = schemaEntry.options.slice ? schemaEntry.options.slice() : [];
  return schemaEntry.weightsFn ? schemaEntry.weightsFn(results, base) : base.map(v=>({label:String(v),weight:1}));
}

function drawWheel(weighted){
  ctx.clearRect(0,0,canvas.width,canvas.height);

  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  const size = Math.min(cw, ch);
  const cx = Math.floor(size/2);
  const cy = Math.floor(size/2);

  const rimWidth   = 6;                         // replaces CSS border
  const outerRadius= Math.floor(size/2 - 2);    // a touch inside canvas
  const innerRadius= Math.max(54, Math.floor(outerRadius * 0.28));

  // rim
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius, 0, Math.PI*2);
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#10e070';
  ctx.lineWidth = rimWidth;
  ctx.stroke();

  const totalW = weighted.reduce((s,o)=>s+o.weight,0);
  let angle = -Math.PI/2; // start at top under the pointer
  segments = [];

  for (let i=0;i<weighted.length;i++){
    const opt = weighted[i];
    const frac = opt.weight / totalW;
    let span = frac * Math.PI * 2;
    if (i === weighted.length - 1){
      // close exact circle (avoid gaps)
      span = (-Math.PI/2 + Math.PI*2) - angle;
    }

    const start = angle;
    const end   = angle + span;
    const mid   = start + span/2;

    // annulus sector
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius - rimWidth/2, start, end, false);
    ctx.lineTo(cx + Math.cos(end)*innerRadius, cy + Math.sin(end)*innerRadius);
    ctx.arc(cx, cy, innerRadius, end, start, true);
    ctx.closePath();

    ctx.fillStyle = colors[i % colors.length];
    ctx.fill();

    // separators
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // label
        // label (place text closer to center so it stays inside)
    const rText = (innerRadius + outerRadius) / 2;  // halfway between inner/outer
    const tx = cx + Math.cos(mid) * rText;
    const ty = cy + Math.sin(mid) * rText;

    ctx.save();
    ctx.translate(Math.round(tx), Math.round(ty));
    let rot = mid;
    if (mid > Math.PI/2 && mid < 3*Math.PI/2) rot += Math.PI;
    ctx.rotate(rot);

    const label = String(opt.label);
    // smaller font scale to prevent overlap
    const fontSize = Math.max(11, Math.min(16, (outerRadius - innerRadius) / (label.length * 0.6)));
    ctx.font = `bold ${fontSize}px "Segoe UI", Arial, sans-serif`;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 3;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, 0, 0);
    ctx.restore();


    const midDeg = normalizeDeg(mid * 180/Math.PI);
    segments.push({ label: opt.label, start, end, midDeg });

    angle = end;
  }

  // inner hub ring
  ctx.beginPath();
  ctx.arc(cx, cy, innerRadius, 0, Math.PI*2);
  ctx.fillStyle = '#1a1a1a';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0f0f0f';
  ctx.stroke();

  // neon inner circle
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(18, innerRadius*0.33), 0, Math.PI*2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#10e070';
  ctx.stroke();
}

/* =========================
   FLOW
========================= */
const propertyKeys = SCHEMA.map(s=>s.key);
const totalSteps = propertyKeys.length;

function setupWheel(){
  if (currentStep >= totalSteps) return showFinalResults();

  const schemaEntry = SCHEMA[currentStep];
  const weighted = buildWeightedOptions(schemaEntry);

  wheelTitle.textContent = schemaEntry.key;
  stepCounter.textContent = `Step ${currentStep + 1} of ${totalSteps}`;
  progressFill.style.width = `${((currentStep + 1) / totalSteps) * 100}%`;

  // Unhide then size + draw
  wheelWrapper.classList.remove('hidden');
  resizeCanvasToWheel();
  drawWheel(weighted);

  resultDisplay.classList.add('hidden');
  resultDisplay.classList.remove('show');
  spinBtn.classList.remove('hidden');
  nextBtn.classList.add('hidden');
  spinBtn.disabled = false;

  // keep orientation continuity; don't reset to 0
  wheel.style.transition = 'none';
  wheel.style.transform = `rotate(${currentRotation}deg)`;
  wheel.offsetHeight; // reflow
  wheel.style.transition = 'transform 4s cubic-bezier(0.25, 0.46, 0.45, 0.94)';

  wheel.dataset.weighted = JSON.stringify(weighted);
}

let tickTimer=null;
function startTicks(){
  let interval=70, elapsed=0;
  if(tickTimer) clearInterval(tickTimer);
  function go(){
    blip({freq:900, dur:0.02, type:'square', gain:0.03});
    elapsed+=interval;
    if(elapsed<1200) interval=Math.max(40, interval-2);
    else if(elapsed>2600) interval=Math.min(120, interval+3);
    clearInterval(tickTimer); tickTimer=setInterval(go, interval);
  }
  tickTimer=setInterval(go, interval);
}
function stopTicks(){ if(tickTimer){ clearInterval(tickTimer); tickTimer=null; } }

/* =========================
   SPIN — deterministic: pick winner, rotate to pointer
========================= */
function spinWheel(){
  const schemaEntry = SCHEMA[currentStep];
  const weighted = JSON.parse(wheel.dataset.weighted||"[]");
  if (!weighted.length) return;

  spinBtn.disabled = true;
  spinBtn.textContent = '🎲 Spinning...';
  wheel.classList.add('spinning');

  whoosh({dur:0.35});
  startTicks();

  // 1) choose winner by weight
  const totalW = weighted.reduce((s,o)=>s+o.weight,0);
  let r = Math.random()*totalW, idx = 0;
  for (let i=0;i<weighted.length;i++){ if (r < weighted[i].weight){ idx=i; break; } r -= weighted[i].weight; }
  const winner = segments[idx];                 // geometry currently drawn
  const selectedValue = winner.label;

  // 2) rotate so that the winner's MID = pointer (top = -90° = 270°)
  const desiredFinal = normalizeDeg(270 - winner.midDeg);
  const deltaToDesired = normalizeDeg(desiredFinal - normalizeDeg(currentRotation));
  const fullSpins = 5;                          // flair
  const newRotation = currentRotation + fullSpins*360 + deltaToDesired;

  wheel.style.transform = `rotate(${newRotation.toFixed(3)}deg)`;

  // 3) after animation ends, commit the pre-picked winner
  setTimeout(()=>{
    stopTicks();
    wheel.classList.remove('spinning');

    results[schemaEntry.key] = commitResult(schemaEntry.key, selectedValue);
    currentRotation = desiredFinal;             // cache clean orientation

    // special: Traits gets 2 distinct picks (weighted second draw from remaining)
    if (schemaEntry.key === "Traits (2 picks)") {
      const already = new Set(ensureArray(results["Traits (2 picks)"] ?? selectedValue));
      const left = weighted.filter(w=>!already.has(w.label));
      if(left.length){
        const total2 = left.reduce((s,o)=>s+o.weight,0);
        let r2=Math.random()*total2, second=left[0].label;
        for(const o of left){ if(r2<o.weight){ second=o.label; break; } r2-=o.weight; }
        results["Traits (2 picks)"] = ensureArray(results["Traits (2 picks)"]).concat([selectedValue]).filter(Boolean);
        if(!results["Traits (2 picks)"].includes(second)) results["Traits (2 picks)"].push(second);
      }
    }

    const shownVal = Array.isArray(results[schemaEntry.key]) ? results[schemaEntry.key].join(", ") : results[schemaEntry.key];
    resultDisplay.textContent = `${schemaEntry.key}: ${shownVal}`;
    resultDisplay.classList.remove('hidden');
    resultDisplay.classList.add('show');
    chime();

    if (currentStep < SCHEMA.length - 1) nextBtn.classList.remove('hidden');
    else setTimeout(showFinalResults, 900);
  }, 4000);
}

/* =========================
   CONSISTENCY TWEAKS
========================= */
function commitResult(key, value){
  // Cap career length based on start age
  if(key==="Career Length (years)"){
    const start = Number(results["Start Age"]||18);
    const maxLen = Math.max(5, 42 - start);
    const v = Number(value);
    return String(Math.min(v, maxLen));
  }
  return value;
}

/* =========================
   NEXT / SUMMARY / RESTART
========================= */
function nextStep(){
  currentStep++;
  setupWheel();
}

function showFinalResults(){
  // Mild narrative polish
  const peak = results["Peak Overall (rating band)"];
  const bo = Number(results["Ballon d'Or Count"]||0);
  const trophies = results["Major Club Trophies"];
  if((peak==="93-96"||peak==="89-92") && bo===0 && (trophies==="0-1"||trophies==="2-4")){
    if(results["Legacy"]==="Cult Hero") results["Legacy"]="Fan Favorite";
  }

  wheelWrapper.classList.add('hidden');
  resultDisplay.classList.add('hidden');
  document.querySelector('.controls').classList.add('hidden');
  stepCounter.classList.add('hidden');
  document.querySelector('.progress-bar').classList.add('hidden');

  const summaryDiv = document.getElementById('summary');
  summaryDiv.style.display = 'block';

  // Grouped summary (sections)
  const sections = [
    { title: "Early Career", keys: ["Start Age","Career Length (years)","Dominant Foot","Primary Position","Height (cm)","Youth Academy","Debut League Tier","First Club Type"] },
    { title: "Attributes", keys: ["Playstyle Archetype","Traits (2 picks)","Injury Proneness","Stamina Tier","Pace Tier","Technical Focus"] },
    { title: "Club Career", keys: ["Peak Overall (rating band)","Major Club Trophies","Transfer Record Fee","Discipline (cards/season peak)","Club Loyalty"] },
    { title: "International", keys: ["National Team Tier","International Caps","International Trophies","Ballon d'Or Count"] },
    { title: "Style & Persona", keys: ["Weak Foot (★)","Skill Moves (★)","Preferred Formation","Captaincy","Signature Celebration","Media Persona"] },
    { title: "Legacy", keys: ["Post-Retirement Path","Legacy"] }
  ];

  let html = '<h2>🏆 Your Complete Soccer Career Profile</h2>';
  sections.forEach(sec=>{
    html += `<h3 style="margin:12px 0 8px; color:#a7ffd4; font-weight:800; font-size:1.1rem;">${sec.title}</h3>`;
    html += '<div class="summary-grid">';
    sec.keys.forEach(k=>{
      let v = results[k];
      if(Array.isArray(v)) v = v.join(", ");
      html += `
        <div class="summary-item">
          <strong>${k}</strong>
          <div class="value">${v ?? "—"}</div>
        </div>
      `;
    });
    html += '</div>';
  });

  html += '<div style="text-align:center;"><button class="btn btn-primary restart-btn" onclick="restartGenerator()">🔄 Generate New Career</button></div>';

  summaryDiv.innerHTML = html;
  summaryDiv.scrollIntoView({behavior:'smooth', block:'start'});
}

function restartGenerator() {
  currentStep = 0;
  results = {};
  // keep currentRotation so first spin starts from where you left off? Reset for clean: 
  currentRotation = 0;
  document.getElementById('summary').style.display = 'none';
  document.querySelector('.controls').classList.remove('hidden');
  stepCounter.classList.remove('hidden');
  document.querySelector('.progress-bar').classList.remove('hidden');
  progressFill.style.width = '0%';
  setupWheel();
}

/* =========================
   EVENTS & INIT
========================= */
spinBtn.addEventListener('click', spinWheel);
nextBtn.addEventListener('click', nextStep);
toggleSoundBtn.addEventListener('click', ()=>{
  SOUND_ON = !SOUND_ON;
  toggleSoundBtn.textContent = SOUND_ON ? '🔊 Sound: On' : '🔈 Sound: Off';
  if (SOUND_ON) whoosh({dur:0.2, start:300, end:900});
});

window.addEventListener('resize', () => { resizeCanvasToWheel(); setupWheel(); });
resizeCanvasToWheel();
setupWheel();
