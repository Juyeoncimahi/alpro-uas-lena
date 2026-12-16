/* ===== KONFIGURASI (ubah di sini) ===== */
const CONFIG = {
  SUPABASE_BASE: "https://qnnjfcdmeukjjixmcjax.supabase.co",
  TABLE: "Alpro IoT",
  SUPABASE_KEY: "sb_publishable_p7hb0XCwCYgfuwNzCp4AHA_pGMfcnKc", // publishable key, aman dipakai di front-end
  LIMIT: 30,            // jumlah data terakhir yang diambil
  POLL_MS: 5000,        // cadangan: ambil ulang tiap 5 detik jika realtime terputus
  TZ: "Asia/Jakarta",   // zona waktu tampilan (WIB)
  PH_MIN: 6.0, PH_MAX: 7.5,
  TDS_MIN: 200, TDS_MAX: 800,
  AIR_MIN: 10,          // cm; di bawah ini dianggap air terlalu sedikit
  MAX_DEPTH: 6000       // angka "meter" di meter kedalaman (hiasan)
};

const $ = id => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const num = v => (v === null || v === undefined || isNaN(v)) ? null : Number(v);
const validTime = iso => { const d = new Date(iso); return iso && !isNaN(d) && d.getFullYear() >= 2024 && d.getTime() <= Date.now() + 3600e3; };
const fmt = (iso, o) => validTime(iso) ? new Date(iso).toLocaleString("id-ID", {timeZone: CONFIG.TZ, ...o}) : "waktu tidak valid";
const fmtShort = iso => fmt(iso, {day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false});
const fmtClock = iso => fmt(iso, {hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false});
let chart = null, latestRows = [], realtimeOn = false, loading = false;

function ago(iso){
  if (!validTime(iso)) return "stempel waktu dari perangkat tidak valid";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return s + " detik yang lalu";
  if (s < 3600) return Math.floor(s/60) + " menit yang lalu";
  if (s < 86400) return Math.floor(s/3600) + " jam yang lalu";
  return Math.floor(s/86400) + " hari yang lalu";
}

/* =====================================================
   DATA: ambil dari Supabase (REST API)
   ===================================================== */
async function fetchData(){
  if (new URLSearchParams(location.search).has("demo")) return demoData();
  // urut berdasarkan id (bukan created_at) supaya data tetap berurutan walau ada stempel waktu yang salah
  const url = `${CONFIG.SUPABASE_BASE}/rest/v1/${encodeURIComponent(CONFIG.TABLE)}?select=*&order=id.desc&limit=${CONFIG.LIMIT}`;
  const res = await fetch(url, { headers: { apikey: CONFIG.SUPABASE_KEY }, cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function demoData(){ // buka index.html?demo=1 untuk melihat tampilan dengan data contoh
  const out = [];
  for (let i = 0; i < 24; i++){
    const ph = 6.8 + Math.sin(i/3)*0.6 + (i === 0 ? 0.9 : 0);
    out.push({ id:100-i, PH:+ph.toFixed(2), TDS:500+Math.round(Math.random()*80), Air:+(35-Math.random()*2).toFixed(1),
      status: (ph > CONFIG.PH_MAX || ph < CONFIG.PH_MIN) ? "KRITIS" : "NORMAL",
      created_at:new Date(Date.now()-i*60000).toISOString() });
  }
  return out;
}

function phState(ph){
  if (ph < CONFIG.PH_MIN) return {key:"low", label:"terlalu asam"};
  if (ph > CONFIG.PH_MAX) return {key:"high", label:"terlalu basa"};
  return {key:"normal", label:"normal"};
}

/* =====================================================
   RENDER
   ===================================================== */
function setConn(state, text){
  $("conn").className = "conn " + state;
  $("connText").textContent = text;
}

function renderPh(ph){
  const p = Math.min(14, Math.max(0, ph));
  $("phBig").textContent = ph.toFixed(2);
  const m = $("marker"); m.hidden = false; m.style.left = (p/14*100) + "%";
  $("markerVal").textContent = ph.toFixed(2);
  const st = phState(ph);
  $("phState").textContent = st.label;
  $("phState").className = "ph-state " + st.key;
}

function setReading(key, value, note){
  const el = $("read-" + key);
  el.querySelector(".r-value").textContent = value;
  el.querySelector(".r-note").textContent = note;
}

function renderReadings(d){
  const tds = num(d.TDS), air = num(d.Air);
  const status = (d.status || "–").toUpperCase();

  setReading("tds", tds === null ? "–" : tds.toFixed(0) + " ppm",
    tds === null ? "Tidak ada data" : tds < CONFIG.TDS_MIN ? "Nutrisi terlalu rendah" : tds > CONFIG.TDS_MAX ? "Nutrisi terlalu tinggi" : "Dalam rentang aman");

  setReading("air", air === null ? "–" : air.toFixed(1) + " cm",
    air === null ? "Tidak ada data" : air >= CONFIG.AIR_MIN ? "Volume air cukup" : "Air hampir habis, segera isi");

  setReading("status", status, status === "NORMAL" ? "Semua parameter aman" : status === "–" ? "Tidak ada data" : "Ada parameter di luar batas aman");

  updateClock();
  $("updatedAt").textContent = "Diperbarui " + fmt(d.created_at, {day:"numeric", month:"long", year:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false}) + " WIB";
}

function updateClock(){ // waktu relatif berjalan tiap detik
  if (!latestRows.length) return;
  const d = latestRows[0];
  setReading("waktu", fmtClock(d.created_at), ago(d.created_at));
}

function renderAdvice(ph){
  const box = $("advice"), st = phState(ph);
  if (st.key === "normal"){
    box.className = "advice normal";
    $("adviceTitle").textContent = `pH ${ph.toFixed(2)} sudah aman`;
    $("adviceText").textContent = "Tidak perlu menambahkan bahan apa pun. Pertahankan kondisi ini dan tetap lakukan pengecekan berkala agar pH tidak bergeser perlahan.";
  } else if (st.key === "low"){
    box.className = "advice bad";
    $("adviceTitle").textContent = `pH ${ph.toFixed(2)} terlalu rendah, naikkan secara bertahap`;
    $("adviceText").textContent = `Targetnya di atas ${CONFIG.PH_MIN}. Ikuti langkah “pH terlalu rendah” di bawah: ganti sebagian air, lalu tambahkan buffer basa sedikit demi sedikit.`;
  } else {
    box.className = "advice bad";
    $("adviceTitle").textContent = `pH ${ph.toFixed(2)} terlalu tinggi, turunkan secara bertahap`;
    $("adviceText").textContent = `Targetnya di bawah ${CONFIG.PH_MAX}. Ikuti langkah “pH terlalu tinggi” di bawah: teteskan asam food-grade yang encer sedikit demi sedikit.`;
  }
}

function renderTable(rows){
  const body = $("rows");
  if (!rows.length){ body.innerHTML = '<tr><td colspan="5" class="empty">Belum ada data</td></tr>'; return; }
  body.innerHTML = rows.slice(0, 12).map(r => {
    const ok = (r.status || "").toUpperCase() === "NORMAL";
    return `<tr><td>${fmtShort(r.created_at)}</td><td>${num(r.PH)?.toFixed(2) ?? "–"}</td>
      <td>${num(r.TDS)?.toFixed(0) ?? "–"}</td><td>${num(r.Air)?.toFixed(1) ?? "–"}</td>
      <td><span class="pill ${ok ? "ok" : "bad"}">${(r.status ?? "–").toLowerCase()}</span></td></tr>`;
  }).join("");
}

function renderChart(rows){
  if (typeof Chart === "undefined") return;
  const data = [...rows].reverse();
  const labels = data.map(r => fmt(r.created_at, {hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false}));
  Chart.defaults.color = "#a9d6ee";
  Chart.defaults.font.family = '"Space Mono", monospace';
  Chart.defaults.font.size = 11;
  const grid = "rgba(207,233,247,.10)";
  const ds = (label, key, color, axis) => ({ label, data:data.map(r => num(r[key])), borderColor:color, backgroundColor:color,
    tension:.35, pointRadius:0, pointHoverRadius:4, borderWidth:2, yAxisID:axis });
  const cfg = {
    type:"line",
    data:{ labels, datasets:[ ds("pH","PH","#ff8ad4","y"), ds("TDS (ppm)","TDS","#6be7ff","y1") ] },
    options:{ responsive:true, maintainAspectRatio:false, interaction:{mode:"index", intersect:false},
      plugins:{ legend:{ labels:{ boxWidth:10, boxHeight:10, usePointStyle:true } } },
      scales:{
        x:{ grid:{color:grid}, ticks:{maxTicksLimit:6} },
        y:{ grid:{color:grid}, suggestedMin:4, suggestedMax:10, title:{display:true, text:"pH"} },
        y1:{ position:"right", grid:{drawOnChartArea:false}, title:{display:true, text:"TDS (ppm)"} }
      } }
  };
  if (chart){ chart.data = cfg.data; chart.update("none"); } else { chart = new Chart($("chart"), cfg); }
}

const connLabel = () => realtimeOn ? "Terhubung langsung ke database (realtime)" : "Terhubung ke database, data diperbarui tiap " + CONFIG.POLL_MS/1000 + " detik";

async function load(){
  if (loading) return; loading = true;
  try {
    const rows = await fetchData();
    if (!Array.isArray(rows)) throw new Error("respons tidak valid");
    latestRows = rows;
    if (!rows.length){ setConn("ok", "Terhubung, tetapi tabel masih kosong. Silakan nyalakan perangkat IoT."); return; }
    const latest = rows[0];
    setConn("ok", connLabel());
    const ph = num(latest.PH);
    if (ph !== null){ renderPh(ph); renderAdvice(ph); }
    renderReadings(latest);
    renderTable(rows);
    renderChart(rows);
  } catch (e){
    console.error(e);
    setConn("err", "Gagal mengambil data (" + e.message + "). Periksa koneksi internet dan policy Supabase.");
  } finally { loading = false; }
}

/* =====================================================
   REALTIME: Supabase mengirim data baru begitu masuk
   (cadangan: polling berkala bila realtime terputus)
   ===================================================== */
function startRealtime(){
  if (!window.supabase || new URLSearchParams(location.search).has("demo")) return;
  try {
    const sb = window.supabase.createClient(CONFIG.SUPABASE_BASE, CONFIG.SUPABASE_KEY);
    sb.channel("alpro-live")
      .on("postgres_changes", { event:"*", schema:"public", table:CONFIG.TABLE }, () => load())
      .subscribe(status => {
        realtimeOn = status === "SUBSCRIBED";
        if (latestRows.length) setConn("ok", connLabel());
      });
  } catch (e){ console.warn("Realtime tidak aktif, memakai polling.", e); }
}

/* =====================================================
   INTERAKSI
   ===================================================== */
// zona aman di skala pH
$("safeRange").textContent = `pH ${CONFIG.PH_MIN} sampai ${CONFIG.PH_MAX}`;
const sz = $("safeZone");
sz.style.left = (CONFIG.PH_MIN/14*100) + "%";
sz.style.width = ((CONFIG.PH_MAX - CONFIG.PH_MIN)/14*100) + "%";

// buka peti harta karun
const chest = $("chest"), treasure = $("treasure");
chest.addEventListener("click", () => {
  const open = !chest.classList.contains("open");
  chest.classList.toggle("open", open);
  treasure.classList.toggle("open", open);
  chest.setAttribute("aria-expanded", String(open));
  $("chestHint").classList.toggle("gone", open);
  if (open) setTimeout(() => treasure.scrollIntoView({behavior: reduceMotion ? "auto" : "smooth", block:"nearest"}), 450);
});

$("refreshBtn").addEventListener("click", load);
$("swimUp").addEventListener("click", () => window.scrollTo({top:0, behavior: reduceMotion ? "auto" : "smooth"}));

/* ===== meter kedalaman ===== */
const depthPos = $("depthPos"), depthText = $("depthText"), depthTrack = depthPos.parentElement;
let ticking = false;
function updateDepth(){
  const max = document.documentElement.scrollHeight - innerHeight;
  const p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
  depthPos.style.top = (p * depthTrack.clientHeight) + "px";
  depthText.textContent = (Math.round(p * CONFIG.MAX_DEPTH / 10) * 10) + " m";
  ticking = false;
}
addEventListener("scroll", () => { if (!ticking){ ticking = true; requestAnimationFrame(updateDepth); } }, {passive:true});
addEventListener("resize", updateDepth);

/* ===== gelembung udara di latar ===== */
(function ambientBubbles(){
  const cv = $("bubbles"), cx = cv.getContext("2d");
  let W, H, dpr, list = [], last = performance.now(), t = 0;
  const make = initial => ({ x:Math.random()*W, y: initial ? Math.random()*H : H + 20,
    r:1.5 + Math.random()*6.5, v:12 + Math.random()*34, ph:Math.random()*6.28, sw:6 + Math.random()*16 });
  function size(){
    dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
    cv.width = W*dpr; cv.height = H*dpr; cx.setTransform(dpr,0,0,dpr,0,0);
    const n = Math.round(Math.min(46, Math.max(22, W/22)));
    list = Array.from({length:n}, () => make(true));
  }
  function draw(){
    cx.clearRect(0,0,W,H);
    for (const b of list){
      cx.beginPath(); cx.arc(b.x, b.y, b.r, 0, 6.283);
      cx.strokeStyle = "rgba(255,255,255,.38)"; cx.lineWidth = 1; cx.stroke();
      cx.fillStyle = "rgba(255,255,255,.06)"; cx.fill();
      cx.beginPath(); cx.arc(b.x - b.r*.35, b.y - b.r*.35, b.r*.28, 0, 6.283);
      cx.fillStyle = "rgba(255,255,255,.55)"; cx.fill();
    }
  }
  function frame(now){
    const dt = Math.min(.05, (now - last)/1000); last = now; t += dt;
    for (const b of list){
      b.y -= b.v*dt; b.x += Math.sin(t*1.2 + b.ph) * b.sw * dt * .6;
      if (b.y < -20){ Object.assign(b, make(false)); }
    }
    draw(); requestAnimationFrame(frame);
  }
  size(); addEventListener("resize", size);
  if (reduceMotion) draw(); else requestAnimationFrame(frame);
})();

updateDepth();
load();
startRealtime();
setInterval(load, CONFIG.POLL_MS);
setInterval(updateClock, 1000);
