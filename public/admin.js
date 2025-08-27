let ALL = [];
const tbody = document.getElementById('tbody');
const qEl = document.getElementById('q');
const jsonEl = document.getElementById('json');
const logoutBtn = document.getElementById('logout');
const refreshBtn = document.getElementById('refresh');
const countrySel = document.getElementById('country');
const sTotal = document.getElementById('sTotal');
const sLocated = document.getElementById('sLocated');
const sToday = document.getElementById('sToday');

logoutBtn?.addEventListener('click', async ()=>{
  await fetch('/admin/logout', { method:'POST' });
  location.href = '/login.html';
});
refreshBtn?.addEventListener('click', load);

function esc(s=''){return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
                   .replaceAll('"','&quot;').replaceAll("'",'&#39;')}

function metaCell(m){
  const loc = [m.city,m.region,m.country].filter(Boolean).join(', ') || '—';
  return `
    <div><span class="pill">${esc(loc)}</span></div>
    <div style="margin-top:6px;color:#aab0d0">IP: ${esc(m.ip||'—')}</div>
    <div style="margin-top:4px;color:#aab0d0">${new Date(m.created_at).toLocaleString()}</div>
  `;
}

function row(m){
  return `
    <tr class="row" data-id="${m.id}" style="cursor:pointer">
      <td><b>#${m.id}</b></td>
      <td>${esc(m.text)}</td>
      <td>${metaCell(m)}</td>
    </tr>
  `;
}

function fillCountryFilter(items){
  const set = new Set(items.map(x => x.country).filter(Boolean));
  countrySel.innerHTML = `<option value="">All countries</option>` +
    [...set].sort().map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
}

function stats(items){
  sTotal.textContent = items.length;
  sLocated.textContent = items.filter(m => m.lat != null && m.lon != null).length;
  const todayStr = new Date().toISOString().slice(0,10);
  sToday.textContent = items.filter(m => (m.created_at||'').slice(0,10) === todayStr).length;
}

function render(items){
  tbody.innerHTML = items.map(row).join('') || `<tr><td colspan="3" style="padding:12px;color:#aab0d0">No messages.</td></tr>`;
  [...tbody.querySelectorAll('.row')].forEach(tr=> tr.addEventListener('click', ()=>showDetail(tr.dataset.id)));
  stats(items);
}

function applyFilters(){
  const q = (qEl.value||'').toLowerCase().trim();
  const ctry = countrySel.value;
  let items = ALL;
  if (q) {
    items = items.filter(m =>
      (m.text||'').toLowerCase().includes(q) ||
      (m.ip||'').toLowerCase().includes(q) ||
      (m.city||'').toLowerCase().includes(q) ||
      (m.region||'').toLowerCase().includes(q) ||
      (m.country||'').toLowerCase().includes(q)
    );
  }
  if (ctry) items = items.filter(m => (m.country||'') === ctry);
  render(items);
}

qEl?.addEventListener('input', applyFilters);
countrySel?.addEventListener('change', applyFilters);

async function load(){
  const r = await fetch('/admin/api/messages');
  if (r.status === 401) { location.href = '/login.html'; return; }
  const j = await r.json();
  ALL = (j.data || []).sort((a,b)=>b.id-a.id);
  fillCountryFilter(ALL);
  applyFilters();
  // auto-select first row
  if (ALL[0]) showDetail(ALL[0].id);
}

let MAP, TILE;
function ensureMap(lat=27.7, lon=85.3, zoom=3){
  const el = document.getElementById('map');
  if (!MAP) {
    MAP = L.map(el, {zoomControl:true}).setView([lat, lon], zoom);
    TILE = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap'
    }).addTo(MAP);
  } else {
    MAP.setView([lat, lon], zoom);
  }
}

async function showDetail(id){
  const r = await fetch('/admin/api/messages/'+id);
  if (r.status === 401) { location.href = '/login.html'; return; }
  const j = await r.json();
  if (!j.ok) return;
  const d = j.data;
  jsonEl.textContent = JSON.stringify(d, null, 2);

  const el = document.getElementById('map');
  el.innerHTML = ''; // reset container before (re)building
  MAP = null;

  // if we have coords, draw a marker; otherwise center world
  if (d.lat != null && d.lon != null) {
    ensureMap(d.lat, d.lon, 6);
    L.marker([d.lat, d.lon]).addTo(MAP)
      .bindPopup(`${esc(d.city||'')}${d.city?', ':''}${esc(d.country||'')}`).openPopup();
  } else {
    ensureMap(20, 0, 2);
    L.popup().setLatLng([20,0]).setContent('No coordinates for this IP.').openOn(MAP);
  }
}

load();
