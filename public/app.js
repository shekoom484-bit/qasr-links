const $ = (sel) => document.querySelector(sel);
const escapeHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let selected = null;

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(el.timer);
  el.timer = setTimeout(() => (el.hidden = true), 2500);
}

async function loadLinks() {
  const { links } = await fetch('/api/links').then((r) => r.json());
  $('#count').textContent = `${links.length} رابط`;
  $('#links').innerHTML = links
    .map(
      (l) => `
      <li data-code="${escapeHtml(l.code)}" class="${selected === l.code ? 'active' : ''} ${l.active ? '' : 'dead'}">
        <div class="link-main">
          <div class="code">/${escapeHtml(l.code)}</div>
          <div class="url">${escapeHtml(l.url)}</div>
        </div>
        <div class="counts">
          <div class="n">${l.humans}</div>
          <div class="l">نقرة بشرية${l.total > l.humans ? ` · ${l.total - l.humans} بوت` : ''}</div>
        </div>
      </li>`
    )
    .join('');
}

async function loadStats(code) {
  selected = code;
  const stats = await fetch(`/api/links/${code}/stats`).then((r) => r.json());
  if (stats.error) return toast('الرابط مش موجود');

  const max = Math.max(1, ...stats.perDay.map((d) => d.clicks));
  const days = [...stats.perDay].reverse();

  $('#stats-title').textContent = `/${stats.code}`;
  $('#close-stats').hidden = false;
  $('#stats-body').innerHTML = `
    <div class="cards">
      <div class="card"><div class="l">نقرات بشرية</div><div class="n">${stats.humans}</div></div>
      <div class="card"><div class="l">نقرات بوت</div><div class="n">${stats.bots}</div></div>
      <div class="card"><div class="l">إجمالي</div><div class="n">${stats.total}</div></div>
    </div>
    <div class="subhead">النقرات حسب اليوم</div>
    <div class="bars">
      ${days.map((d) => `<div class="bar" style="height:${Math.max(6, Math.round((d.clicks / max) * 100))}%"><span>${d.clicks}</span></div>`).join('')}
    </div>
    <div class="axis">${days.map((d) => `<div>${d.day.slice(5)}</div>`).join('')}</div>
    <div class="subhead">المصادر</div>
    <div class="rows">
      ${stats.referers.map((r) => `<div class="row"><span>${escapeHtml(r.source)}</span><strong>${r.clicks}</strong></div>`).join('') || '<div class="row muted">مفيش بيانات</div>'}
    </div>
    <div class="subhead">الأجهزة</div>
    <div class="rows">
      ${stats.devices.map((d) => `<div class="row"><span>${d.device === 'mobile' ? 'موبايل' : 'كمبيوتر'}</span><strong>${d.clicks}</strong></div>`).join('') || '<div class="row muted">مفيش بيانات</div>'}
    </div>`;
  await loadLinks();
}

$('#create').addEventListener('submit', async (event) => {
  event.preventDefault();
  const url = $('#url').value.trim();
  const slug = $('#slug').value.trim();
  const response = await fetch('/api/links', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, ...(slug ? { slug } : {}) }),
  });
  const data = await response.json();
  if (!response.ok) return toast(data.error === 'rate_limited' ? 'استنى شوية، في حد كتير' : `مشكلة: ${data.error}`);
  $('#url').value = '';
  $('#slug').value = '';
  toast(`اتعمل: ${data.shortUrl}`);
  await loadLinks();
  await loadStats(data.code);
});

$('#links').addEventListener('click', (event) => {
  const item = event.target.closest('li[data-code]');
  if (item) loadStats(item.dataset.code);
});

$('#close-stats').addEventListener('click', () => {
  selected = null;
  $('#stats-title').textContent = 'اختار رابط';
  $('#close-stats').hidden = true;
  $('#stats-body').innerHTML = '<p class="muted">اضغط على أي رابط في القائمة عشان تشوف تحليلاته.</p>';
  loadLinks();
});

await loadLinks();
if (location.hash.length > 1) loadStats(location.hash.slice(1));
