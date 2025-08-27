// Get public client IP for local dev fallback (spoofable, used only if server sees private IP)
let CLIENT_PUBLIC_IP = null;
(async () => {
  try {
    const r = await fetch('https://api.ipify.org?format=json');
    if (r.ok) {
      const j = await r.json();
      CLIENT_PUBLIC_IP = j.ip || null;
    }
  } catch { /* ignore */ }
})();

// Particles
(() => {
  const c = document.getElementById('fx');
  if (!c) return;
  const ctx = c.getContext('2d', { alpha: true });
  let w, h, dpr, dots = [], tick = 0;

  function resize(){
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = c.width = Math.floor(innerWidth * dpr);
    h = c.height = Math.floor(innerHeight * dpr);
  }
  window.addEventListener('resize', resize, { passive:true });
  resize();

  const COUNT = 80;
  for (let i=0;i<COUNT;i++){
    dots.push({
      x: Math.random()*w, y: Math.random()*h,
      vx: (Math.random()*2-1)*0.15*dpr, vy:(Math.random()*2-1)*0.15*dpr,
      r: (Math.random()*1.6+0.6)*dpr
    });
  }

  function step(){
    tick++;
    ctx.clearRect(0,0,w,h);
    for (let i=0;i<COUNT;i++){
      for (let j=i+1;j<COUNT;j++){
        const a=dots[i], b=dots[j];
        const dx=a.x-b.x, dy=a.y-b.y, dist=Math.hypot(dx,dy);
        if (dist<120*dpr){
          const alpha = (1 - dist/(120*dpr)) * 0.35;
          ctx.beginPath();
          ctx.strokeStyle = `rgba(111,124,255,${alpha})`;
          ctx.moveTo(a.x,a.y);
          ctx.lineTo(b.x,b.y);
          ctx.stroke();
        }
      }
    }
    for (const p of dots){
      p.x+=p.vx; p.y+=p.vy;
      if (p.x<0||p.x>w) p.vx*=-1;
      if (p.y<0||p.y>h) p.vy*=-1;
      ctx.beginPath();
      ctx.arc(p.x,p.y,p.r,0,Math.PI*2);
      const pulse = (Math.sin((tick+p.x)*0.002)+1)/2*0.4 + 0.6;
      ctx.fillStyle = `rgba(33,212,253,${0.55*pulse})`;
      ctx.fill();
    }
    requestAnimationFrame(step);
  }
  step();
})();

// Form
const form = document.getElementById('msgForm');
const textEl = document.getElementById('text');
const statusEl = document.getElementById('status');
const clearBtn = document.getElementById('clear');

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = (textEl?.value || '').trim();
  if (!text || text.length < 2) {
    if (statusEl) { statusEl.textContent = 'Message too short.'; statusEl.className = 'status err'; }
    return;
  }
  if (statusEl) { statusEl.textContent = 'Sending…'; statusEl.className = 'status'; }

  try {
    const r = await fetch('/api/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, clientIp: CLIENT_PUBLIC_IP })
    });
    const j = await r.json();
    if (j.ok) {
      if (textEl) textEl.value = '';
      if (statusEl) { statusEl.textContent = 'Sent. Thanks!'; statusEl.className = 'status ok'; }
    } else {
      if (statusEl) { statusEl.textContent = j.error || 'Failed to send.'; statusEl.className = 'status err'; }
    }
  } catch {
    if (statusEl) { statusEl.textContent = 'Network error.'; statusEl.className = 'status err'; }
  }
});
clearBtn?.addEventListener('click', () => {
  if (textEl) textEl.value = '';
  if (statusEl) { statusEl.textContent = ''; statusEl.className = 'status'; }
});
