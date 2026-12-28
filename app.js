const WORKER_URL = "";

const ENTRY_DEPTH = 40;
const ENTRY_SCROLL = 0.165;
const MAXD = 11000;

let DIVE_NUM = 1;
let PROMPTS = [
  // Fallback in case today.json isn't generated yet or you open via file://
  { q: "Name a river", hint: "river", re: /\b(river|stream|tributary)\b/i },
  { q: "Name a programming language", hint: "programming language", re: /\b(programming|scripting)\s+language\b/i },
  { q: "Name a board game", hint: "board game", re: /\b(board|card|tabletop|strategy)\s+game\b/i },
  { q: "Name a mountain or volcano", hint: "mountain", re: /\b(mountain|peak|volcano|summit|massif)\b/i },
  { q: "Name a fruit", hint: "fruit", re: /\b(fruit|berry|citrus|tropical\s+fruit|edible\s+fruit)\b/i },
  { q: "Name a planet or moon in the Solar System", hint: "astronomical", re: /\b(planet|moon|natural\s+satellite|dwarf\s+planet)\b/i },
  { q: "Name a musical instrument", hint: "musical instrument", re: /\b(musical\s+instrument|instrument)\b/i }
];

let MAX_SCORE = PROMPTS.length * 100;
let METERS_PER_PT = (MAXD - ENTRY_DEPTH) / MAX_SCORE;

async function loadDailyDive() {
  try {
    const r = await fetch("today.json?t=" + Date.now());
    if (!r.ok) return;
    const data = await r.json();
    if (!Array.isArray(data.prompts) || !data.prompts.length) return;
    DIVE_NUM = data.num || 1;
    PROMPTS = data.prompts.map(p => ({
      q: p.q,
      hint: p.hint || "",
      re: new RegExp(p.re || ".", "i")
    }));
    MAX_SCORE = PROMPTS.length * 100;
    METERS_PER_PT = (MAXD - ENTRY_DEPTH) / MAX_SCORE;
  } catch (e) {
    // Keep fallback PROMPTS if offline or running via file://
  }
}

const TIERS = [
  {minPts:0,  name:"Surface",   desc:"Very famous"},
  {minPts:20, name:"Shallows",  desc:"Well known"},
  {minPts:40, name:"Midwater",  desc:"Moderately known"},
  {minPts:60, name:"Deep",      desc:"Niche"},
  {minPts:80, name:"Abyssal",   desc:"Very rare"},
  {minPts:94, name:"Unindexed", desc:"Obscure"}
];
const TIER_COLORS=["#9fc4cc","#6fb3c4","#5aa0d6","#8a93e0","#c58be0","#ffd166"];
const TIER_EMOJIS=["⬜","🟦","🟩","🟪","🟫","🟨"];
const tierIndexForPts = pts => {
  let idx = 0;
  for(let i = 0; i < TIERS.length; i++) if(pts >= TIERS[i].minPts) idx = i;
  return idx;
};

// Calibrated log10 Pageviews + Backlinks rarity formula
const W_VIEWS = 0.80;
const W_LINKS = 0.20;
const V_MAX   = 2000000;
const B_MAX   = 500;
const CURVE_P = 0.9;

function calcRarityPoints(views, links){
  const normB = Math.max(0, Math.log10(Math.max(1, links)) - 0.8) / (Math.log10(B_MAX) - 0.8);
  let fame;
  if(views === null){
    fame = normB;
  } else {
    const normV = Math.max(0, Math.log10(Math.max(1, views)) - 1.5) / (Math.log10(V_MAX) - 1.5);
    fame = W_VIEWS * normV + W_LINKS * normB;
  }
  const rarity = Math.pow(1 - Math.max(0, Math.min(1, fame)), CURVE_P);
  return Math.max(1, Math.min(100, Math.round(100 * rarity)));
}

const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g,"");
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function lev(a,b){const m=[];for(let i=0;i<=a.length;i++)m[i]=[i];for(let j=0;j<=b.length;j++)m[0][j]=j;
for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)m[i][j]=Math.min(m[i-1][j]+1,m[i][j-1]+1,m[i-1][j-1]+(a[i-1]==b[j-1]?0:1));return m[a.length][b.length]}

async function wiki(params){
  const u = new URL("https://en.wikipedia.org/w/api.php");
  Object.entries({format:"json",origin:"*",...params}).forEach(([k,v]) => u.searchParams.set(k,v));
  const r = await fetch(u); if(!r.ok) throw new Error("Wikipedia "+r.status); return r.json();
}

// Helper to avoid duplicating the hint word in Wikipedia search queries
function buildSearchQuery(raw, hint){
  if(!hint) return raw.trim();
  const q = raw.trim();
  return norm(q).includes(norm(hint)) ? q : q + " " + hint;
}

// Live autocorrect guaranteed to match score()'s exact validation
const suggestCache = new Map();
async function getSuggestion(pi, raw){
  const q = raw.trim();
  if(q.length < 2) return null;
  const key = pi + "|" + q.toLowerCase();
  if(suggestCache.has(key)) return suggestCache.get(key);
  const p = PROMPTS[pi];
  try {
    const j = await wiki({
      action: "query",
      generator: "search",
      gsrsearch: buildSearchQuery(q, p.hint),
      gsrlimit: 8,
      prop: "description"
    });
    const pages = Object.values(j.query?.pages || {}).sort((x, y) => x.index - y.index);
    const valid = pages.find(pg => !/^list of /i.test(pg.title) && p.re.test(pg.description || ""));
    if(!valid){
      suggestCache.set(key, null);
      return null;
    }
    const clean = valid.title.replace(/\s*\([^)]*\)\s*$/, "").trim();
    const result = clean && norm(clean) !== norm(q) ? clean : null;
    suggestCache.set(key, result);
    return result;
  } catch(e){
    return null;
  }
}

function fmtDate(d){
  return d.getUTCFullYear() + String(d.getUTCMonth()+1).padStart(2,"0") + String(d.getUTCDate()).padStart(2,"0");
}
async function getPageviews(title){
  try {
    const end = new Date();
    end.setUTCDate(end.getUTCDate() - 1);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 29);
    const slug = encodeURIComponent(title.replace(/ /g, "_"));
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${slug}/daily/${fmtDate(start)}/${fmtDate(end)}`;
    const r = await fetch(url);
    if(!r.ok) return null;
    const data = await r.json();
    if(!Array.isArray(data.items)) return null;
    return data.items.reduce((sum, item) => sum + (item.views || 0), 0);
  } catch(e){
    return null;
  }
}

const cache = new Map();
async function score(pi, raw){
  const a = raw.trim(); if(!a) return {ok:false};
  const key = pi+"|"+norm(a); if(cache.has(key)) return cache.get(key);
  const p = PROMPTS[pi];
  const run = (async () => {
    if(WORKER_URL){const r=await fetch(`${WORKER_URL}/?p=${pi}&a=${encodeURIComponent(a)}`);return r.json()}
    const j = await wiki({
      action: "query",
      generator: "search",
      gsrsearch: buildSearchQuery(a, p.hint),
      gsrlimit: 8,
      prop: "description"
    });
    const pages = Object.values(j.query?.pages||{}).sort((x,y)=>x.index-y.index);
    const na = norm(a);
    const hit = pages.find(pg => {
      if(/^list of /i.test(pg.title)) return false;
      const t = norm(pg.title.replace(/\s*\(.*\)/,""));
      return p.re.test(pg.description||"") && t.length>1 && (t.includes(na) || na.includes(t) || lev(t,na)<=1);
    });
    if(!hit) return {ok:false};

    const [b, views] = await Promise.all([
      wiki({action:"query",list:"backlinks",bltitle:hit.title,bllimit:500,blnamespace:0}),
      getPageviews(hit.title)
    ]);
    const links = (b.query?.backlinks||[]).length;
    const pts = calcRarityPoints(views, links);
    return {ok:true, title:hit.title, desc:hit.description||"", links, views, pts};
  })();
  cache.set(key, run); return run;
}

const fishSVG=i=>{if(i==0)return `<svg viewBox="0 0 52 28"><g fill="currentColor"><circle cx="10" cy="9" r="3"/><circle cx="24" cy="19" r="2.4"/><circle cx="38" cy="9" r="3.4"/><circle cx="18" cy="23" r="1.6"/></g></svg>`;
  const rx=[0,9,12,14,14,13][i],ry=[0,5,7,8,6,10][i],x=30;let e="";
  if(i>=2)e+=`<path d="M${x-4} ${14-ry}l6-5 5 5z" fill="currentColor"/>`;
  if(i==3)e+=`<path d="M22 11v6M28 10.5v7" stroke="#06141f" stroke-opacity=".35" stroke-width="2"/>`;
  if(i==4)e+=`<g fill="#fff" opacity=".85"><circle cx="22" cy="19" r="1"/><circle cx="27" cy="19.5" r="1"/><circle cx="32" cy="19" r="1"/></g>`;
  if(i==5)e+=`<path d="M36 5q3-5 10-3" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="46" cy="2.5" r="2.2" fill="#ffd166"/>`;
  return `<svg viewBox="0 0 52 28"><ellipse cx="${x}" cy="14" rx="${rx}" ry="${ry}" fill="currentColor"/><path d="M${x-rx+2} 14l-9-6v12z" fill="currentColor"/>${e}<circle cx="${x+rx-5}" cy="12.5" r="1.6" fill="#06141f"/></svg>`};

document.body.insertAdjacentHTML("beforeend",`<div class="gauge" aria-hidden="true"><div class="gt">${[0,2000,4000,6000,8000,10000].map(v=>`<span class="gk" style="top:${v/11000*100}%">${v?v/1000+" km":"0 m"}</span>`).join("")}<i id="gm"><b id="gv">0 m</b></i></div></div>`);
let gv0=0;
const setGauge=(f,m)=>{
  document.getElementById("gm").style.top=(Math.min(1,f)*100)+"%";
  const a=gv0,t0=performance.now(),el=document.getElementById("gv");gv0=m;
  (function f2(t){const p=Math.min(1,(t-t0)/1600);el.textContent=Math.round(a+(m-a)*p).toLocaleString()+" m";const hd=document.getElementById("dv");if(hd)hd.textContent=el.textContent;if(p<1)requestAnimationFrame(f2)})(t0)
};
const countUp=(el,to,ms)=>{
  const t0=performance.now();
  (function f(t){const p=Math.min(1,(t-t0)/ms);el.textContent=Math.round(to*(1-Math.pow(1-p,3))).toLocaleString();if(p<1)requestAnimationFrame(f)})(t0)
};

const ZN=["Sunlit shelf","Twilight slope","Midnight seamount","Abyssal plain","Hadal trench"];
const WORLD_H = 2000;
const GL=[1,.55,.2,.04,0], SN=[0,.3,.55,.85,1], VEIL=[0,.1,.18,.26,.32];
const zoneFor=m=>m<200?0:m<1000?1:m<4000?2:m<6000?3:4;

let currentDepthRatio = 0;
const track = document.getElementById("ocean-track");
let camF=0;
function layoutWorld(animate){
  const k=Math.max(Math.round(Math.max(innerWidth,innerHeight*.62)/512),Math.ceil(innerWidth/512)),mw=512*k,mh=mw*WORLD_H/512;
  track.style.setProperty("--mw",mw+"px");track.style.setProperty("--mh",mh+"px");
  const ty=-Math.max(0,Math.min(mh-innerHeight,camF*mh-innerHeight/2));
  track.style.transition=animate?"":"none";
  track.style.transform=`translate(-50%,${ty}px)`;
  currentDepthRatio=camF;
}
function scrollWorld(f){camF=Math.max(0,Math.min(1,f));layoutWorld(true)}
addEventListener("resize",()=>layoutWorld(false));
function atmos(z){
  document.body.dataset.z = z;
  const b = document.body.style;
  b.setProperty("--glow", GL[z]);
  b.setProperty("--snow", SN[z]);
  b.setProperty("--veil", VEIL[z]);
}

function sinkTo(meters, cb, rush=true){
  const clamped = Math.max(0, Math.min(MAXD, meters));
  const z = zoneFor(clamped);
  const prev = gv0;
  setGauge(clamped / MAXD, clamped);
  atmos(z);

  const camTarget = clamped <= 0
    ? 0
    : ENTRY_SCROLL + (1 - ENTRY_SCROLL) * Math.max(0, (clamped - ENTRY_DEPTH) / (MAXD - ENTRY_DEPTH));
  scrollWorld(camTarget);

  if(rush && clamped >= prev){
    const r=document.createElement("div");
    r.className="rush";
    r.innerHTML=Array.from({length:24},()=>`<i class="sk" style="left:${Math.random()*100}%;height:${60+Math.random()*120}px;animation-duration:${.5+Math.random()*.5}s;animation-delay:-${Math.random()}s"></i>`).join("");
    document.body.appendChild(r);
    setTimeout(()=>r.remove(), 2000);
  }
  if(cb) setTimeout(cb, 2100);
}

/* --- LIVE 60FPS CANVAS (Bubbles & Bioluminescent Plankton) --- */
(function initOceanFX(){
  const canvas = document.getElementById("ocean-fx");
  const ctx = canvas.getContext("2d");
  let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize(){
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  const bubbles = Array.from({length:24}, () => ({
    xPct: Math.random(),
    y: Math.random() * 1000,
    r: 1.5 + Math.random() * 4.2,
    vy: 0.35 + Math.random() * 0.75,
    sway: Math.random() * Math.PI * 2
  }));

  const specks = Array.from({length:48}, () => ({
    xPct: Math.random(),
    y: Math.random() * 1000,
    r: 0.9 + Math.random() * 2.0,
    vy: 0.18 + Math.random() * 0.45,
    twinkle: Math.random() * Math.PI * 2
  }));

  function frame(now){
    const t = now * 0.001;
    const d = currentDepthRatio;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    bubbles.forEach(b => {
      b.y -= b.vy;
      if(b.y < -20){ b.y = h + 20; b.xPct = Math.random(); }
      const bx = b.xPct * w + Math.sin(t * 1.3 + b.sway) * 12;
      ctx.beginPath();
      ctx.arc(bx, b.y, b.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(190, 250, 255, ${0.28 * (1 - d * 0.55)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    });
    ctx.restore();

    ctx.save();
    const speckBase = 0.2 + d * 0.65;
    specks.forEach(s => {
      s.y += s.vy;
      if(s.y > h + 10){ s.y = -10; s.xPct = Math.random(); }
      const alpha = speckBase * (0.45 + 0.55 * Math.sin(t * 2.4 + s.twinkle));
      ctx.beginPath();
      ctx.arc(s.xPct * w, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = d > 0.35 ? `rgba(92, 238, 255, ${alpha})` : `rgba(220, 250, 255, ${alpha * 0.7})`;
      ctx.fill();
    });
    ctx.restore();

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

document.body.insertAdjacentHTML("beforeend",`<div id="hud"><div class="hbox" id="hd"><small>Depth</small><b id="dv">0 m</b></div><div class="hbox" id="hp"><div class="segs" id="segs"></div><small id="pl"></small></div><button class="hbox" id="hq">Quit</button></div>`);
function hudUpdate(){
  document.getElementById("segs").innerHTML=PROMPTS.map((_,i)=>`<i class="${i<S.i?"done":i==S.i?"cur":""}"></i>`).join("");
  document.getElementById("pl").textContent="Prompt "+(S.i+1)+" of "+PROMPTS.length;
}
document.getElementById("hq").onclick=()=>{clearInterval(timer);clearTimeout(suggestTimer);document.body.classList.remove("diving","playing");start()};
let canMask=false;try{CSS.registerProperty({name:"--r",syntax:"<percentage>",inherits:false,initialValue:"0%"});canMask=true}catch(e){}

/* --- SYSTEM INFO [?] MODAL --- */
const infoBtn = document.getElementById("info-btn");
const infoModal = document.getElementById("info-modal");
const infoClose = document.getElementById("info-close");
if(infoBtn && infoModal && infoClose){
  infoBtn.addEventListener("click", () => infoModal.classList.remove("hidden"));
  infoClose.addEventListener("click", () => infoModal.classList.add("hidden"));
  infoModal.addEventListener("click", e => {
    if(e.target === infoModal) infoModal.classList.add("hidden");
  });
  document.addEventListener("keydown", e => {
    if(e.key === "Escape") infoModal.classList.add("hidden");
  });
}

/* --- ILLUSTRATED CHARACTER ASSETS --- */
const OCT    = `<img class="art oct" src="assets/octopus.png" alt="">`;
const DIVER  = `<img class="art dv"  src="assets/diver.png"   alt="">`;
const ANGLER = `<img class="art ang" src="assets/angler.png"  alt="">`;
const SUB    = `<img class="art sub" src="assets/sub.png"     alt="">`;
const JELLY  = `<img class="art jel" src="assets/jelly.png"   alt="">`;

const words=q=>q.split(" ").map((w,i)=>`<span class="w" style="--i:${i}">${esc(w)}</span>`).join(" ");
const chars=q=>[...q].map(c=>c==" "?" ":`<span class="c" style="--r:${Math.floor(Math.random()*1400)}">${esc(c)}</span>`).join("");
function scene(k, q, eb){
  const art = [OCT, DIVER, ANGLER, SUB, JELLY][k % 5];
  return `${art}
    <div class="q-slam-card">
      <div class="q-slam-eb">${esc(eb)}</div>
      <div class="q-slam-text">${esc(q)}</div>
      <div class="q-slam-sub">▼ RARER ANSWERS SINK DEEPER ▼</div>
    </div>`;
}

function tierRowsHTML(){
  return TIERS.map((t,i)=>{
    const range = i === TIERS.length-1 ? `${t.minPts}–100` : `${t.minPts}–${TIERS[i+1].minPts-1}`;
    return `<li style="--c:${TIER_COLORS[i]}"><span class="fi" style="color:${TIER_COLORS[i]}">${fishSVG(i)}</span><b>${t.name}</b><span class="tiny">${t.desc}</span><span class="p">${range}</span></li>`;
  }).join("");
}

function openRules(){
  const m = document.createElement("div");
  m.className = "modal-bg";
  m.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Scoring and rules">
    <div class="modal-head"><h2>Scoring &amp; rules</h2><button class="modal-close" id="mclose">Close</button></div>
    <p class="tiny">${PROMPTS.length} prompts, 25 seconds each. Rarity blends <b>30-day Wikipedia pageviews (80%)</b> and <b>backlinks (20%)</b> on a log scale so obscure finds dive deep.</p>
    <ol class="ladder">${tierRowsHTML()}</ol>
    <p class="tiny" style="margin:0">Hit near ${MAX_SCORE} points to reach the sunken treasure in the Hadal trench.</p>
  </div>`;
  m.onclick = e => { if(e.target === m || e.target.id === "mclose") m.remove(); };
  document.body.appendChild(m);
}

function showReveal({color, icon, label, title, meta, addPts, addMeters}){
  const el = document.createElement("div");
  el.className = "reveal-card";
  el.innerHTML = `<div class="reveal-inner" style="--c:${color}">
    ${icon ? `<div class="rev-tag"><span class="fi" style="color:${color};width:30px;height:18px;margin:0">${icon}</span><span>${esc(label)}</span></div>` : `<div class="rev-tag"><span>${esc(label)}</span></div>`}
    <div class="rev-tier">${esc(title)}</div>
    <div class="rev-depth">${addPts > 0 ? `+${addPts} pts · +${addMeters.toLocaleString()} m` : `0 pts · +0 m`}</div>
    <div class="rev-meta">${meta}</div>
  </div>`;
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), 2250);
}

const $ = document.getElementById("app");
let S, timer, suggestTimer, currentSuggestion = null;

function start(){S={i:0,tot:0,ans:[]};intro()}
function intro(){
  document.body.classList.remove("playing","diving");
  document.body.classList.add("intro");
  atmos(0);
  scrollWorld(0);
  setGauge(0, 0);
  const diveTag = String(DIVE_NUM).padStart(2, "0");
  $.innerHTML=`<div class="arc-hero">
    <div class="arc-top-badges">
      <span class="arc-badge">[ DIVE #${diveTag} ]</span>
      <span class="arc-badge">[ ${PROMPTS.length}×25S ]</span>
    </div>
    <h1 class="arc-title">TRACE</h1>
    <p class="arc-sub">RARER WIKI ENTRIES SINK DEEPER</p>
    <div class="arc-actions">
      <button id="go" class="arc-btn">BEGIN DIVE</button>
      <button id="rules" class="arc-link" type="button">[ SCORING &amp; RULES ]</button>
    </div>
    <div class="arc-press">PRESS START TO DESCEND</div>
  </div>`;
  document.getElementById("rules").onclick = openRules;
  document.getElementById("go").onclick=()=>{
    document.body.classList.remove("intro");
    document.body.classList.add("diving");
    sinkTo(ENTRY_DEPTH, ()=>{
      ask();
      document.body.classList.remove("diving");
    }, true);
  };
}

function renderDockPill(type, html, onClick){
  const slot = document.getElementById("dock-alert");
  if(!slot) return;
  if(!type){ slot.innerHTML = ""; return; }
  slot.innerHTML = `<div class="dock-pill ${type}" id="dpill">${html}</div>`;
  if(onClick){
    document.getElementById("dpill").onclick = onClick;
  }
}

function ask(){
  let t=25; const p=PROMPTS[S.i], k=S.i%5;
  currentSuggestion = null;
  clearTimeout(suggestTimer);
  clearInterval(timer);
  const curDepth = Math.min(MAXD, ENTRY_DEPTH + Math.round(S.tot * METERS_PER_PT));
  document.body.classList.remove("intro");
  document.body.classList.add("playing");
  hudUpdate();
  setGauge(curDepth/MAXD, curDepth);

  const ebText = `${ZN[zoneFor(curDepth)]} · ${curDepth.toLocaleString()} m`;
  $.innerHTML=`<div class="scene s${k}">${scene(k, p.q, ebText)}</div>
  <div class="dock">
    <div class="dock-alert-slot" id="dock-alert" aria-live="polite"></div>
    <div class="row2">
      <div class="ring2"><svg viewBox="0 0 44 44"><circle class="rb" cx="22" cy="22" r="19"/><circle class="rfc" id="bf" cx="22" cy="22" r="19" pathLength="100"/></svg><b id="tm">25</b></div>
      <input id="in" class="ans" placeholder="Type one answer…" autocomplete="off" autocapitalize="off" aria-label="Your answer">
      <button id="pass" class="b2 pass">PASS</button><button id="ok" class="b2 dive">DIVE</button>
    </div>
  </div>`;

  const inp = document.getElementById("in");
  inp.focus();
  let busy = false, fin = false;

  const applySuggestion = () => {
    if(!currentSuggestion) return;
    inp.value = currentSuggestion;
    currentSuggestion = null;
    renderDockPill(null);
    inp.focus();
  };

  inp.addEventListener("input", () => {
    inp.classList.remove("miss");
    clearTimeout(suggestTimer);
    const val = inp.value;
    if(val.trim().length < 2){
      currentSuggestion = null;
      renderDockPill(null);
      return;
    }
    suggestTimer = setTimeout(async () => {
      const s = await getSuggestion(S.i, val);
      if(inp.value !== val || busy || fin) return;
      currentSuggestion = s;
      if(s){
        renderDockPill(
          "suggest",
          `Did you mean <b>${esc(s)}</b>? <span class="kbd">Tab</span>`,
          applySuggestion
        );
      } else {
        renderDockPill(null);
      }
    }, 220);
  });

  const updateTimerUI = () => {
    const tm = document.getElementById("tm");
    const dock = document.querySelector(".dock");
    const bf = document.getElementById("bf");
    const safeT = Math.max(0, t);
    if(tm) tm.textContent = safeT;
    if(dock) dock.classList.toggle("low", safeT <= 5);
    if(bf) bf.style.strokeDashoffset = 100 - (100 * safeT / 25);
  };

  const startTimer = () => {
    clearInterval(timer);
    updateTimerUI();
    timer = setInterval(() => {
      if(fin || busy) return;
      t--;
      updateTimerUI();
      if(t <= 0){
        clearInterval(timer);
        tryDive(false, true);
      }
    }, 1000);
  };

  const advance = (res, rawUsed) => {
    fin = true;
    clearInterval(timer);
    clearTimeout(suggestTimer);
    finishTurn(res, rawUsed);
  };

  const tryDive = async (isPass = false, isTimeout = false) => {
    if(fin || busy) return;
    if(isPass || isTimeout){
      advance({ok:false}, isPass ? "" : inp.value.trim());
      return;
    }
    const raw = inp.value.trim();
    if(!raw){
      inp.classList.remove("miss");
      void inp.offsetWidth;
      inp.classList.add("miss");
      renderDockPill("warn", `Type an answer first, or hit <b>PASS</b>`);
      inp.focus();
      return;
    }

    busy = true;
    clearInterval(timer);
    const okBtn = document.getElementById("ok");
    if(okBtn){ okBtn.disabled = true; okBtn.textContent = "…"; }

    let res;
    try { res = await score(S.i, raw); }
    catch(e){ res = {err:true}; }

    if(fin) return;

    if(!res.err && !res.ok){
      busy = false;
      if(okBtn){ okBtn.disabled = false; okBtn.textContent = "DIVE"; }
      inp.classList.remove("miss");
      void inp.offsetWidth;
      inp.classList.add("miss");
      const fallback = await getSuggestion(S.i, raw);
      currentSuggestion = fallback;
      if(fallback){
        renderDockPill(
          "warn",
          `"${esc(raw)}" didn't land — try <b>${esc(fallback)}</b>? <span class="kbd">Tab</span>`,
          applySuggestion
        );
      } else {
        renderDockPill("warn", `"${esc(raw)}" didn't land anything — try again`);
      }
      inp.focus();
      inp.select();
      startTimer();
      return;
    }

    advance(res, raw);
  };

  document.getElementById("ok").onclick = () => tryDive(false, false);
  document.getElementById("pass").onclick = () => tryDive(true, false);
  inp.onkeydown = e => {
    if(e.key === "Tab" && currentSuggestion){
      e.preventDefault();
      applySuggestion();
    } else if(e.key === "Enter"){
      e.preventDefault();
      tryDive(false, false);
    }
  };

  startTimer();
}

function finishTurn(res, raw){
  const i = S.i;
  let pts = 0;
  let cardData;
  if(res.err){
    cardData = {color:"#ff8e72", icon:"", label:"Connection error", title:"Couldn't reach Wiki", meta:"No depth gained on this turn.", addPts:0, addMeters:0};
  } else if(!res.ok){
    cardData = {color:"#9fb4c2", icon:"", label:raw ? "No match" : "Passed", title:"No dive", meta:PROMPTS[i].hint ? `No matching ${esc(PROMPTS[i].hint)} page found.` : `No matching Wikipedia page found.`, addPts:0, addMeters:0};
  } else {
    pts = res.pts;
    const ti = tierIndexForPts(pts);
    const t = TIERS[ti];
    const col = TIER_COLORS[ti];
    const viewsTxt = res.views === null ? "n/a views" : `${res.views.toLocaleString()} views/mo`;
    const linksTxt = res.links >= 500 ? "500+ links" : `${res.links} links`;
    cardData = {
      color: col,
      icon: fishSVG(ti),
      label: `${viewsTxt} · ${linksTxt}`,
      title: t.name,
      meta: `<b>${esc(res.title)}</b>`,
      addPts: pts,
      addMeters: Math.round(pts * METERS_PER_PT)
    };
  }

  S.tot += pts;
  S.ans.push({raw: raw || "", res, pts});
  S.i++;

  const newDepth = Math.min(MAXD, ENTRY_DEPTH + Math.round(S.tot * METERS_PER_PT));
  document.body.classList.add("diving");
  showReveal(cardData);
  sinkTo(newDepth, ()=>{
    if(S.i < PROMPTS.length){
      ask();
      document.body.classList.remove("diving");
    } else {
      end();
      document.body.classList.remove("diving");
    }
  }, pts > 0);
}

function end(){
  document.body.classList.remove("playing","intro");
  const tot = S.tot;
  const maxScore = MAX_SCORE;
  const isPerfect = tot >= Math.round(MAX_SCORE * 0.98);
  const dm = isPerfect ? MAXD : Math.min(MAXD, ENTRY_DEPTH + Math.round(tot * METERS_PER_PT));
  const zr = zoneFor(dm);
  const avg = Math.round(tot / PROMPTS.length);
  const best = S.ans.reduce((b, x) => x.pts > (b?.pts ?? -1) ? x : b, null);
  const bestLabel = best && best.pts > 0 ? `${best.pts} pts` : "—";

  const barsHTML = S.ans.map((entry, idx) => {
    const hPct = Math.max(8, entry.pts);
    const col = entry.pts > 0 ? TIER_COLORS[tierIndexForPts(entry.pts)] : "#39526b";
    return `<div class="bar-col"><div class="bar-fill" style="height:${hPct}%;--c:${col}"></div><span class="bar-lbl">Q${idx+1}</span></div>`;
  }).join("");

  const rows = S.ans.map((entry, i)=>{
    const r = entry.res, a = entry.raw || "(passed)";
    let pts = entry.pts, body, col = "#39526b";
    if(r.err){
      body = `<div class="tiny">Couldn't reach Wikipedia for this one.</div>`;
    } else if(!r.ok){
      body = `<div class="tiny">${PROMPTS[i].hint ? `No matching ${esc(PROMPTS[i].hint)} page found.` : `No matching Wikipedia page found.`}</div>`;
    } else {
      const ti = tierIndexForPts(pts);
      const t = TIERS[ti];
      col = TIER_COLORS[ti];
      const viewsTxt = r.views === null ? "n/a views" : `${r.views.toLocaleString()} views (30d)`;
      const linksTxt = r.links >= 500 ? "500+ links" : `${r.links} links`;
      body = `<div class="res-tierline"><span class="fi" style="color:${col}">${fishSVG(ti)}</span><b style="color:${col}">${esc(t.name)}</b> · <a href="https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g,"_"))}" target="_blank" rel="noopener">${esc(r.title)}</a></div>
      <div class="tiny">${esc(r.desc)}</div>
      <div class="res-stats">${viewsTxt} · ${linksTxt}</div>`;
    }
    return `<div class="res" style="--c:${col};--n:${i}">
      <div><div class="res-prompt">${esc(PROMPTS[i].q)}</div><div class="res-guess">${esc(a)}</div>${body}</div>
      <div class="pts-pill" style="--c:${col}"><span class="pts">${pts}</span><span class="pts-sub">pts</span></div>
    </div>`;
  }).join("");

  $.innerHTML=`<div class="end-wrap">
    <section class="end-hero">
      <div class="end-kicker">Dive #${DIVE_NUM} · ${ZN[zr]}</div>
      <h1 class="end-title">${isPerfect ? "Treasure found" : "Dive complete"}</h1>
      ${isPerfect ? `<div class="treasure-badge">${tot}/${maxScore} · Bottom reached</div>` : ""}
      <div class="end-depth"><span class="big" id="dn">0</span><span class="unit">m</span></div>
      <div class="end-stats">
        <div class="stat-box"><small>Score</small><b>${tot} / ${maxScore}</b></div>
        <div class="stat-box"><small>Rarest</small><b>${bestLabel}</b></div>
        <div class="stat-box"><small>Average</small><b>${avg} pts</b></div>
      </div>
      <div class="dive-bars" aria-label="Per-question rarity chart">${barsHTML}</div>
    </section>
    <div class="card">${rows}</div>
    <div class="end-actions">
      <button id="copy-result" type="button">[ Copy Result ]</button>
      <button id="again">Dive again</button>
    </div>
  </div>`;

  const copyBtn = document.getElementById("copy-result");
  copyBtn.onclick = async () => {
    const grid = S.ans.map(entry => entry.pts > 0 ? TIER_EMOJIS[tierIndexForPts(entry.pts)] : "⬛").join("");
    const text = [
      `Trace // Dive #${DIVE_NUM}`,
      `Depth: ${dm.toLocaleString()} m (${ZN[zr]}) · ${tot}/${maxScore} pts`,
      grid,
      `Play: https://arjunpawar2007ap-arch.github.io/trace/`
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "[ Copied! ]";
    } catch {
      copyBtn.textContent = "[ Copy failed ]";
    }
    setTimeout(() => { copyBtn.textContent = "[ Copy Result ]"; }, 1800);
  };

  document.getElementById("again").onclick=start;
  countUp(document.getElementById("dn"), dm, 1200);
}

loadDailyDive().then(() => start());