/* Ev Kütüphanesi — tamamen telefonda çalışan kitap takip uygulaması
 * Veriler cihazdaki IndexedDB'de durur. Yedek: JSON dosyası. Dışa aktarım: Excel.
 */
'use strict';

/* ======================= sabitler ======================= */
const TURLER = ['Roman', 'Çocuk', 'Öykü', 'Şiir', 'Tarih', 'Bilim', 'Kişisel Gelişim', 'Biyografi', 'Felsefe', 'Din', 'Ders/Eğitim', 'Çizgi Roman', 'Yabancı Dil', 'Diğer'];
const ST = { okuyor: 'Okuyor', okudu: 'Okudu', yarim: 'Yarım bıraktı', okumadi: 'Okumadı' };
const BACKUP_DAYS = 30;
const YAS = [
  { k: '0-7', l: '8 yaş altı', s: '<8', min: 0, max: 7 },
  { k: '8-11', l: '8–12 yaş', s: '8–12', min: 8, max: 11 },
  { k: '12-17', l: '12–18 yaş', s: '12–18', min: 12, max: 17 },
  { k: '18+', l: 'Yetişkin', s: 'Yetişkin', min: 18, max: 200 }
];
const yasOf = k => YAS.find(y => y.k === k);
const FIT = { uygun: 'Yaşına uygun', ileride: 'İleride', kucuk: 'Küçük kaldı' };

/* ======================= durum ======================= */
const S = {
  data: null,          // { v, people[], books[], reads[], moves[], settings{} }
  covers: {},          // bookId -> dataURL (çekilen kapak fotoğrafları)
  tab: 'home',
  q: '', who: 'all', what: 'all', age: 'all',
  openBook: null,
  form: null
};

function emptyData() {
  return { v: 1, people: [], books: [], reads: [], moves: [], settings: { defaultPerson: '', lastBackup: '', changes: 0 } };
}

/* ======================= depolama (IndexedDB) ======================= */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('ev-kutuphanesi', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('state'); d.createObjectStore('covers'); };
      r.onsuccess = () => { DB.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = DB.db.transaction(store, mode); const s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => res(req && 'result' in req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  get(store, key) { return DB.tx(store, 'readonly', s => s.get(key)); },
  put(store, key, val) { return DB.tx(store, 'readwrite', s => { s.put(val, key); }); },
  del(store, key) { return DB.tx(store, 'readwrite', s => { s.delete(key); }); },
  clear(store) { return DB.tx(store, 'readwrite', s => { s.clear(); }); },
  allCovers() {
    return new Promise((res, rej) => {
      const out = {}; const t = DB.db.transaction('covers', 'readonly'); const c = t.objectStore('covers').openCursor();
      c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  }
};

async function commit(msg) {
  S.data.settings.changes = (S.data.settings.changes || 0) + 1;
  await DB.put('state', 'main', S.data);
  render();
  if (S.openBook && bookById(S.openBook) && !S.keepModal) showBook(S.openBook);
  if (msg) toast(msg);
}

/* ======================= yardımcılar ======================= */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let _st = 0;
const stamp = () => { const n = Math.max(Date.now(), _st + 1); _st = n; return String(n).padStart(15, '0'); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function fmt(d) { if (!d) return ''; const p = d.split('-'); return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : d; }
function daysBetween(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600); }
let busy = 0;
function loading(on) { busy = Math.max(0, busy + (on ? 1 : -1)); $('loading').classList.toggle('show', busy > 0); }
function color(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; const p = ['#2f5d50', '#7a4b8a', '#b05a3c', '#2b6cb0', '#8a6d1f', '#3c7a7a', '#a3455f', '#4d6b2f']; return p[h % p.length]; }
function stars(n) { n = +n || 0; return n ? `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>` : ''; }
function trLower(s) { return String(s || '').toLocaleLowerCase('tr'); }

const bookById = id => S.data.books.find(b => b.id === id);
const personById = id => S.data.people.find(p => p.id === id);
const pname = id => (personById(id) || { name: '?' }).name;
const readsOf = bookId => S.data.reads.filter(r => r.bookId === bookId);
const movesOf = bookId => S.data.moves.filter(m => m.bookId === bookId).sort((a, b) => (a.date + a.ts).localeCompare(b.date + b.ts));

function coverSrc(b) { return S.covers[b.id] || b.coverUrl || ''; }
function coverHtml(b, cls) {
  const src = coverSrc(b);
  const ph = cls === 'mini' ? `<div class="miniph" style="background:${color(b.title)}"></div>` : `<div class="ph" style="background:${color(b.title)}">${esc(b.title)}</div>`;
  if (!src) return ph;
  return `<img class="${cls || 'cover'}" src="${esc(src)}" loading="lazy" alt="" onerror="this.replaceWith(phEl('${esc(b.title).replace(/'/g, '&#39;')}','${cls || ''}'))">`;
}
function phEl(title, cls) {
  const d = document.createElement('div');
  d.className = cls === 'mini' ? 'miniph' : 'ph'; d.style.background = color(title);
  if (cls !== 'mini') d.textContent = title;
  return d;
}

/** Bir kişinin bir kitaptaki durumu */
function statusOf(bookId, personId) {
  const rs = S.data.reads.filter(r => r.bookId === bookId && r.personId === personId).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  if (!rs.length) return { st: 'okumadi' };
  const last = rs[rs.length - 1];
  if (last.status === 'okuyor') return { st: 'okuyor', read: last };
  const done = rs.filter(r => r.status === 'okudu');
  if (done.length) return { st: 'okudu', read: done[done.length - 1], times: done.length };
  return { st: 'yarim', read: last };
}

/** Kişinin yaşı (doğum yılı girildiyse) */
function ageOf(p) { return p && p.birthYear ? (+today().slice(0, 4)) - (+p.birthYear) : null; }
/** Kitabın yaş grubu kişiye göre: uygun / ileride / kucuk (yetişkinler ve bilinmeyenler için null) */
function fitOf(b, p) {
  const a = ageOf(p), y = yasOf(b.age);
  if (a === null || a >= 18 || !y) return null;
  if (a < y.min) return 'ileride';
  if (a > y.max) return 'kucuk';
  return 'uygun';
}

/** Kitap şu an kimde */
function holderOf(bookId) {
  const ms = movesOf(bookId);
  const m = ms[ms.length - 1];
  if (!m || m.to === 'raf') return { type: 'raf', label: 'Rafta' };
  if (m.to.startsWith('p:')) return { type: 'person', id: m.to.slice(2), label: pname(m.to.slice(2)), move: m };
  const late = m.due && m.due < today();
  return { type: 'out', label: m.to.slice(2), move: m, due: m.due, late };
}
function holderText(h) { return h.type === 'raf' ? '📍 Rafta' : h.type === 'person' ? '👤 ' + h.label : '↗ ' + h.label + ' (ödünç)'; }

/* ======================= başlangıç ======================= */
async function init() {
  try {
    await DB.open();
    S.data = (await DB.get('state', 'main')) || null;
    S.covers = await DB.allCovers();
  } catch (e) {
    $('main').innerHTML = `<div class="empty">Veri deposu açılamadı. Gizli sekmede olabilirsin.<br><small>${esc(e && e.message)}</small></div>`;
    return;
  }
  if (!S.data) {
    S.data = emptyData();
    await DB.put('state', 'main', S.data);
  }
  migrate();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  render();
  if (!S.data.people.length) setupPeople();
}
function migrate() {
  const d = S.data;
  d.people = d.people || []; d.books = d.books || []; d.reads = d.reads || []; d.moves = d.moves || [];
  d.settings = Object.assign({ defaultPerson: '', lastBackup: '', changes: 0 }, d.settings || {});
}

/* ======================= sekmeler ======================= */
function go(tab) { S.tab = tab; render(); window.scrollTo(0, 0); }
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  const m = $('main');
  if (S.tab === 'home') m.innerHTML = viewHome();
  else if (S.tab === 'lib') m.innerHTML = viewLib();
  else if (S.tab === 'people') m.innerHTML = viewPeople();
  else m.innerHTML = viewSettings();
  if (S.tab === 'lib' && S.focusQ) { const i = $('q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
}

function backupBanner() {
  const s = S.data.settings;
  if (!S.data.books.length || !s.changes) return '';
  const first = S.data.books.reduce((m, b) => (!m || (b.added && b.added < m)) ? b.added : m, '');
  const age = s.lastBackup ? daysBetween(s.lastBackup, today()) : (first ? daysBetween(first, today()) : 0);
  if (age < (s.lastBackup ? BACKUP_DAYS : 7)) return '';
  return `<div class="banner"><div class="grow">💾 ${s.lastBackup ? age + ' gündür yedek alınmadı.' : 'Henüz hiç yedek alınmadı.'} Telefon değişirse ya da veriler silinirse kitap listen kaybolmasın.</div><button class="btn sm" onclick="backup()">Yedek al</button></div>`;
}

function bookRow(b, sub, right) {
  return `<div class="item" onclick="showBook('${b.id}')">${coverHtml(b, 'mini')}<div class="grow"><div class="ell"><b>${esc(b.title)}</b></div><div class="muted ell">${sub}</div></div>${right || ''}</div>`;
}

function viewHome() {
  const d = S.data;
  let h = backupBanner();
  if (!d.books.length) {
    return h + `<div class="empty"><div style="font-size:48px">📚</div><b>Kütüphanen boş</b><br><br>Sağ alttaki <b>＋</b> ile kitabın arkasındaki barkodu okut; adı, yazarı ve kapağı kendiliğinden gelir.</div>`;
  }
  const cur = d.reads.filter(r => r.status === 'okuyor');
  h += `<div class="sect">Şu an okunanlar</div>`;
  if (!cur.length) h += `<div class="card muted">Şu an okunan kitap yok. Bir kitaba dokunup kişinin yanındaki <b>Başladı</b>'ya bas.</div>`;
  else {
    h += `<div class="card list" style="padding:2px 14px">` + cur.sort((a, b) => pname(a.personId).localeCompare(pname(b.personId), 'tr')).map(r => {
      const b = bookById(r.bookId); if (!b) return '';
      const days = daysBetween(r.start, today());
      return bookRow(b, `<b style="color:var(--read)">${esc(pname(r.personId))}</b> · ${days === 0 ? 'bugün başladı' : days + ' gündür'}`,
        `<button class="btn sm" onclick="event.stopPropagation();finishRead('${r.id}')">Bitirdi</button>`);
    }).join('') + `</div>`;
  }
  const outs = d.books.map(b => ({ b, h: holderOf(b.id) })).filter(x => x.h.type === 'out');
  if (outs.length) {
    h += `<div class="sect">Evin dışında (ödünç)</div><div class="card list" style="padding:2px 14px">` + outs.map(x =>
      bookRow(x.b, `${esc(x.h.label)} · ${fmt(x.h.move.date)}${x.h.due ? ` · iade ${fmt(x.h.due)}` : ''}`,
        x.h.late ? `<span class="tag st-loan">Gecikti</span>` : '')).join('') + `</div>`;
  }
  const done = d.reads.filter(r => r.status === 'okudu' && r.end).sort((a, b) => b.end.localeCompare(a.end)).slice(0, 8);
  if (done.length) {
    h += `<div class="sect">Son bitirilenler</div><div class="card list" style="padding:2px 14px">` + done.map(r => {
      const b = bookById(r.bookId); if (!b) return '';
      return bookRow(b, `${esc(pname(r.personId))} · ${fmt(r.end)}`, stars(r.rating));
    }).join('') + `</div>`;
  }
  return h;
}

function viewLib() {
  const d = S.data;
  const q = trLower(S.q);
  let list = d.books.filter(b => !q || trLower([b.title, b.author, b.isbn, b.publisher, b.genre, b.location].join(' ')).includes(q));
  const who = S.who, what = S.what;
  if (who === 'all') {
    if (what === 'okuyor') list = list.filter(b => readsOf(b.id).some(r => r.status === 'okuyor'));
    else if (what === 'okudu') list = list.filter(b => readsOf(b.id).some(r => r.status === 'okudu'));
    else if (what === 'okumadi') list = list.filter(b => !readsOf(b.id).some(r => r.status === 'okudu' || r.status === 'okuyor'));
    else if (what === 'odunc') list = list.filter(b => holderOf(b.id).type === 'out');
  } else if (what === 'aday') {
    list = list.filter(b => statusOf(b.id, who).st === 'okumadi' && fitOf(b, personById(who)) === 'uygun');
  } else if (what === 'ileride' || what === 'kucuk') {
    list = list.filter(b => fitOf(b, personById(who)) === what);
  } else if (what !== 'all') {
    list = list.filter(b => statusOf(b.id, who).st === what);
  }
  if (S.age !== 'all') list = list.filter(b => (b.age || '') === (S.age === 'none' ? '' : S.age));
  list.sort((a, b) => (b.added || '').localeCompare(a.added || '') || a.title.localeCompare(b.title, 'tr'));

  const whoChips = [['all', 'Herkes']].concat(d.people.map(p => [p.id, p.name]));
  const whatChips = who === 'all'
    ? [['all', 'Tümü'], ['okuyor', 'Okunuyor'], ['okudu', 'Okunmuş'], ['okumadi', 'Kimse okumamış'], ['odunc', 'Ödünçte']]
    : (ageOf(personById(who)) !== null && ageOf(personById(who)) < 18 ? [['all', 'Tümü'], ['aday', '⭐ Sıradaki adaylar']] : [['all', 'Tümü']])
      .concat([['okumadi', 'Okumadı'], ['okuyor', 'Okuyor'], ['okudu', 'Okudu'], ['yarim', 'Yarım bıraktı']])
      .concat(ageOf(personById(who)) !== null && ageOf(personById(who)) < 18 ? [['ileride', 'İleride okuyacak'], ['kucuk', 'Küçük kaldı']] : []);
  const usedAges = YAS.filter(y => d.books.some(b => b.age === y.k));
  const ageChips = usedAges.length ? [['all', 'Her yaş']].concat(usedAges.map(y => [y.k, y.s])).concat(d.books.some(b => !b.age) ? [['none', 'Belirtilmemiş']] : []) : [];
  let h = `<div class="search"><input id="q" type="search" placeholder="Kitap, yazar, ISBN ara" value="${esc(S.q)}" oninput="S.q=this.value;S.focusQ=true;render()"></div>
    <div class="chips">${whoChips.map(([k, l]) => `<button class="chip ${S.who === k ? 'on' : ''}" onclick="S.who='${k}';S.what='all';S.focusQ=false;render()">${esc(l)}</button>`).join('')}</div>
    <div class="chips">${whatChips.map(([k, l]) => `<button class="chip sm ${S.what === k ? 'on' : ''}" onclick="S.what='${k}';S.focusQ=false;render()">${l}</button>`).join('')}</div>
    ${ageChips.length ? `<div class="chips">${ageChips.map(([k, l]) => `<button class="chip sm ${S.age === k ? 'on' : ''}" onclick="S.age='${k}';S.focusQ=false;render()">${l}</button>`).join('')}</div>` : ''}
    <div class="muted" style="margin:2px 2px 10px">${list.length} kitap${S.what === 'aday' ? ' · yaşına uygun ve henüz okumadığı' : ''}</div>`;
  if (!d.books.length) return h + `<div class="empty">Henüz kitap yok. Sağ alttaki <b>＋</b> ile ekle.</div>`;
  if (!list.length) return h + `<div class="empty">Bu seçimde kitap yok.</div>`;
  h += `<div class="grid">` + list.map(b => {
    let tags = '';
    if (who === 'all') {
      tags = d.people.map(p => ({ p, s: statusOf(b.id, p.id).st })).filter(x => x.s !== 'okumadi')
        .map(x => `<span class="tag st-${x.s}">${x.s === 'okudu' ? '✓' : x.s === 'okuyor' ? '▶' : '½'} ${esc(x.p.name)}</span>`).join('');
    } else {
      const s = statusOf(b.id, who).st; tags = `<span class="tag st-${s}">${ST[s]}</span>`;
      const ft = fitOf(b, personById(who)); if (ft && ft !== 'uygun') tags += `<span class="tag st-okumadi">${FIT[ft]}</span>`;
    }
    const hd = holderOf(b.id);
    if (hd.type === 'out') tags += `<span class="tag st-loan">↗ ${esc(hd.label)}</span>`;
    return `<button class="book" onclick="showBook('${b.id}')">${coverHtml(b)}<div class="bt">${esc(b.title)}</div><div class="ba">${esc(b.author)}</div><div class="tags">${tags}</div></button>`;
  }).join('') + `</div>`;
  return h;
}

function viewPeople() {
  const d = S.data, year = today().slice(0, 4);
  if (!d.people.length) return `<div class="empty">Henüz kişi yok.<br><br><button class="btn" onclick="setupPeople()">Kişileri ekle</button></div>`;
  return d.people.map(p => {
    const rs = d.reads.filter(r => r.personId === p.id);
    const done = rs.filter(r => r.status === 'okudu');
    const doneBooks = new Set(done.map(r => r.bookId));
    const thisYear = done.filter(r => (r.end || '').startsWith(year)).length;
    const pages = done.filter(r => (r.end || '').startsWith(year)).reduce((a, r) => a + (+((bookById(r.bookId) || {}).pages) || 0), 0);
    const reading = rs.filter(r => r.status === 'okuyor').map(r => (bookById(r.bookId) || {}).title).filter(Boolean);
    const unread = d.books.filter(b => statusOf(b.id, p.id).st === 'okumadi').length;
    const age = ageOf(p), kid = age !== null && age < 18;
    const aday = kid ? d.books.filter(b => statusOf(b.id, p.id).st === 'okumadi' && fitOf(b, p) === 'uygun').length : 0;
    const ileride = kid ? d.books.filter(b => fitOf(b, p) === 'ileride').length : 0;
    return `<div class="card"><div class="row"><div class="avatar" style="background:${color(p.name)}">${esc(p.name.slice(0, 1).toLocaleUpperCase('tr'))}</div>
      <div class="grow"><div class="h2" style="margin:0">${esc(p.name)}${age !== null ? ` <span class="muted" style="font-weight:400">· ${age} yaş</span>` : ''}</div><div class="muted ell">${reading.length ? '▶ ' + esc(reading.join(', ')) : 'Şu an okuduğu kitap yok'}</div></div></div>
      <div class="stat"><div><b>${doneBooks.size}</b><span>toplam okudu</span></div><div><b>${thisYear}</b><span>${year}'te</span></div><div><b>${pages.toLocaleString('tr')}</b><span>sayfa (${year})</span></div><div><b>${unread}</b><span>okumadığı</span></div></div>
      ${kid ? `<div class="btns"><button class="btn sm" onclick="S.who='${p.id}';S.what='aday';S.q='';S.age='all';go('lib')">⭐ Sıradaki adaylar (${aday})</button><button class="btn sec sm" onclick="S.who='${p.id}';S.what='ileride';S.q='';S.age='all';go('lib')">İleride (${ileride})</button></div>` : ''}
      <div class="btns"><button class="btn sec sm" onclick="S.who='${p.id}';S.what='okudu';S.q='';S.age='all';go('lib')">Okudukları</button><button class="btn sec sm" onclick="S.who='${p.id}';S.what='okumadi';S.q='';S.age='all';go('lib')">Okumadıkları</button></div></div>`;
  }).join('');
}

function viewSettings() {
  const d = S.data, s = d.settings;
  return `<div class="card"><div class="h2">Evdekiler</div><div class="list">` +
    d.people.map(p => `<div class="item"><div class="avatar" style="background:${color(p.name)};width:32px;height:32px;font-size:14px">${esc(p.name.slice(0, 1).toLocaleUpperCase('tr'))}</div><div class="grow">${esc(p.name)}${ageOf(p) !== null ? ` <span class="muted">· ${ageOf(p)} yaş</span>` : ''} ${p.id === s.defaultPerson ? '<span class="muted">· varsayılan</span>' : ''}</div><button class="btn ghost sm" onclick="editPerson('${p.id}')">Düzenle</button></div>`).join('') +
    `</div><div class="row" style="margin-top:10px"><input id="newPerson" placeholder="Yeni kişi adı" onkeydown="if(event.key==='Enter')addPerson()"><button class="btn" onclick="addPerson()">Ekle</button></div>
    <div class="muted" style="margin-top:8px">Çocuklar için <b>Düzenle</b>'den doğum yılını gir; kitapların yaş grubuna göre “sıradaki adaylar”, “ileride” ve “küçük kaldı” listeleri çıkar. “Varsayılan” kişi, yeni kitap eklerken “… başladı” düğmesinde seçili gelir.</div></div>

    <div class="card"><div class="h2">Yedek</div>
      <div class="muted">Son yedek: <b>${s.lastBackup ? fmt(s.lastBackup) : 'hiç alınmadı'}</b>. Yedek dosyasını iPhone'da <b>Dosyalar → iCloud Drive</b>'a kaydet. Telefon değişirse buradan geri yüklersin.</div>
      <div class="btns"><button class="btn" onclick="backup()">💾 Yedek al</button><button class="btn ghost" onclick="$('restoreInput').click()">Yedekten yükle</button></div></div>

    <div class="card"><div class="h2">Excel</div><div class="muted">Kitaplar, okumalar ve teslim kayıtları ayrı sayfalar halinde.</div>
      <div class="btns"><button class="btn sec" onclick="exportExcel()">⬇️ Excel'e aktar</button></div></div>

    <div class="card"><div class="h2">Google Books anahtarı</div><div class="muted">Kitap aramaları için kendi ücretsiz anahtarın (günde 1.000 arama). Girilmezse ortak kota kullanılır ve sık sık dolar. Yedek dosyasına eklenmez.</div>
      <div class="row" style="margin-top:8px"><input id="gbKey" value="${esc(s.gbKey || '')}" placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn" onclick="saveGbKey()">Kaydet</button></div>
      <div id="gbTest" class="muted" style="margin-top:6px">${s.gbKey ? 'Anahtar kayıtlı.' : 'Anahtar girilmedi.'}</div></div>

    <div class="card"><div class="h2">Başka bir telefona</div><div class="muted">Eşine ya da bir arkadaşına uygulamanın linkini gönder. Kendi telefonunda ayrı bir kütüphane olarak açılır. Senin listenle başlasın istersen <b>Yedek al</b> ile oluşan dosyayı da gönder; o da Ayarlar → <b>Yedekten yükle</b> ile açar.</div>
      <div class="btns"><button class="btn sec" onclick="shareApp()">🔗 Uygulama linkini paylaş</button></div></div>

    <div class="card muted">${d.books.length} kitap · ${d.reads.length} okuma kaydı · ${d.moves.length} teslim kaydı<br>Veriler yalnızca bu telefonda saklanır, hiçbir sunucuya gönderilmez. İnternet yalnızca kitap bilgisi aramak için kullanılır.</div>`;
}

/* ======================= modal ======================= */
function modal(title, body) {
  S.openBook = null;
  $('modal').innerHTML = `<div class="modal" onclick="if(event.target===this)closeModal()"><div class="sheet"><div class="top"><h3>${title}</h3><button class="x" onclick="closeModal()" aria-label="Kapat">✕</button></div>${body}</div></div>`;
}
function closeModal() { $('modal').innerHTML = ''; S.openBook = null; }

/* ======================= kişiler ======================= */
function setupPeople() {
  modal('Hoş geldin 👋', `<div class="muted">Önce evde kitap okuyanları ekleyelim. Virgülle ayırarak yaz (ör. <i>Burak, Ayşe, Elif</i>). Çocukların doğum yılını sonra Ayarlar → Düzenle'den girebilirsin; yaşa uygun kitap önerileri buna göre çıkar.</div>
    <label>Kişiler</label><input id="setupNames" placeholder="Burak, Ayşe, Elif">
    <div class="btns"><button class="btn" onclick="saveSetupPeople()">Devam</button></div>`);
}
async function saveSetupPeople() {
  const names = $('setupNames').value.split(',').map(s => s.trim()).filter(Boolean);
  if (!names.length) { toast('En az bir isim yaz'); return; }
  names.forEach(n => { if (!S.data.people.some(p => p.name === n)) S.data.people.push({ id: uid(), name: n }); });
  if (!S.data.settings.defaultPerson) S.data.settings.defaultPerson = S.data.people[0].id;
  closeModal(); await commit('Hazır! Şimdi ＋ ile ilk kitabı ekle.');
}
async function addPerson() {
  const n = $('newPerson').value.trim(); if (!n) return;
  if (S.data.people.some(p => trLower(p.name) === trLower(n))) { toast('Bu isim zaten var'); return; }
  S.data.people.push({ id: uid(), name: n });
  if (!S.data.settings.defaultPerson) S.data.settings.defaultPerson = S.data.people[0].id;
  await commit(n + ' eklendi');
}
function editPerson(id) {
  const p = personById(id); const used = S.data.reads.some(r => r.personId === id) || S.data.moves.some(m => m.to === 'p:' + id);
  modal('Kişiyi düzenle', `<label>Ad</label><input id="pName" value="${esc(p.name)}">
    <label>Doğum yılı (çocuklar için; yetişkinlerde boş bırak)</label><input id="pYear" inputmode="numeric" maxlength="4" value="${esc(p.birthYear || '')}" placeholder="2017">
    <div class="btns"><button class="btn" onclick="savePerson('${id}')">Kaydet</button></div>
    <div class="btns"><button class="btn sec" onclick="setDefault('${id}')">Varsayılan kişi yap</button></div>
    <div class="btns"><button class="btn danger" onclick="deletePerson('${id}')">Sil</button></div>
    ${used ? '<div class="muted" style="margin-top:8px">Bu kişinin okuma/teslim kayıtları var; silersen o kayıtlar da silinir.</div>' : ''}`);
}
async function savePerson(id) {
  const n = $('pName').value.trim(); if (!n) return;
  const y = $('pYear').value.replace(/\D/g, ''), cy = +today().slice(0, 4);
  if (y && (y.length !== 4 || +y > cy || +y < cy - 110)) { toast('Doğum yılını 4 haneli yaz (ör. 2017)'); return; }
  Object.assign(personById(id), { name: n, birthYear: y });
  closeModal(); await commit('Kaydedildi');
}
async function setDefault(id) { S.data.settings.defaultPerson = id; closeModal(); await commit(pname(id) + ' varsayılan'); }
async function deletePerson(id) {
  if (!confirm(pname(id) + ' ve tüm okuma kayıtları silinsin mi?')) return;
  S.data.people = S.data.people.filter(p => p.id !== id);
  S.data.reads = S.data.reads.filter(r => r.personId !== id);
  S.data.moves = S.data.moves.filter(m => m.to !== 'p:' + id);
  if (S.data.settings.defaultPerson === id) S.data.settings.defaultPerson = (S.data.people[0] || {}).id || '';
  closeModal(); await commit('Silindi');
}

/* ======================= kitap detayı ======================= */
function showBook(id) {
  const b = bookById(id); if (!b) { closeModal(); return; }
  const d = S.data;
  const meta = [['Yazar', b.author], ['Yayınevi', b.publisher], ['Sayfa', b.pages], ['Tür', b.genre], ['Yaş', (yasOf(b.age) || {}).l], ['Yeri', b.location], ['ISBN', b.isbn]].filter(x => x[1]);
  const hd = holderOf(id);
  let h = `<div class="detail">${coverHtml(b)}<div class="grow"><div style="font-size:17px;font-weight:700;line-height:1.25">${esc(b.title)}</div>
    <div class="kv">${meta.map(([k, v]) => `<span>${k}</span><span>${esc(v)}</span>`).join('')}</div>
    ${b.notes ? `<div class="muted" style="margin-top:6px">${esc(b.notes)}</div>` : ''}</div></div>
    <div class="holder"><div class="grow"><div class="muted" style="font-size:11.5px">ŞU AN KİMDE</div><b>${esc(holderText(hd))}</b>${hd.move ? `<span class="muted"> · ${fmt(hd.move.date)}'den beri</span>` : ''}${hd.due ? `<div class="muted" style="${hd.late ? 'color:var(--danger)' : ''}">İade: ${fmt(hd.due)}${hd.late ? ' (gecikti)' : ''}</div>` : ''}</div>
      <button class="btn sec sm" onclick="moveForm('${id}')">Teslim et</button></div>
    <div class="sect">Okuma durumu</div><div class="card" style="padding:2px 14px">`;
  if (!d.people.length) h += `<div class="pstat muted">Ayarlar'dan kişi ekle.</div>`;
  h += d.people.map(p => {
    const s = statusOf(id, p.id);
    let info = '', btns = '';
    if (s.st === 'okuyor') { info = `${fmt(s.read.start)}'den beri`; btns = `<button class="btn sm" onclick="finishRead('${s.read.id}')">Bitirdi</button><button class="btn ghost sm" onclick="dropRead('${s.read.id}')">Yarım</button>`; }
    else {
      if (s.st === 'okudu') info = `${fmt(s.read.end)} ${stars(s.read.rating)}${s.times > 1 ? ` · ${s.times}. kez` : ''}`;
      if (s.st === 'yarim') info = s.read.end ? fmt(s.read.end) : '';
      btns = `<button class="btn ${s.st === 'okumadi' ? '' : 'ghost'} sm" onclick="startRead('${id}','${p.id}')">${s.st === 'okumadi' ? 'Başladı' : 'Tekrar başladı'}</button>`;
      const ft = fitOf(b, p); if (s.st === 'okumadi' && ft && ft !== 'uygun') info = ft === 'ileride' ? 'Henüz yaşına büyük' : 'Yaşına küçük kalmış';
    }
    return `<div class="pstat"><div class="grow"><b>${esc(p.name)}</b> <span class="tag st-${s.st}">${ST[s.st]}</span><div class="muted">${info}</div></div>${btns}</div>`;
  }).join('') + `</div>`;

  // zaman çizelgesi
  const ev = [];
  ev.push({ date: b.added, ts: b.ts || '0', cls: 't-add', html: 'Kütüphaneye eklendi' });
  readsOf(id).forEach(r => {
    ev.push({ date: r.start, ts: r.ts || '1', cls: 't-okuyor', html: `<b>${esc(pname(r.personId))}</b> okumaya başladı`, read: r.id });
    if (r.status === 'okudu') ev.push({ date: r.end, ts: r.endTs || '2', cls: 't-okudu', html: `<b>${esc(pname(r.personId))}</b> bitirdi ${stars(r.rating)}${r.start && r.end ? ` <span class="muted">(${daysBetween(r.start, r.end) + 1} gün)</span>` : ''}${r.note ? `<div class="muted">“${esc(r.note)}”</div>` : ''}`, read: r.id });
    if (r.status === 'yarim') ev.push({ date: r.end || r.start, ts: r.endTs || '2', cls: 't-yarim', html: `<b>${esc(pname(r.personId))}</b> yarım bıraktı${r.note ? `<div class="muted">“${esc(r.note)}”</div>` : ''}`, read: r.id });
  });
  movesOf(id).forEach(m => {
    const to = m.to === 'raf' ? '📍 Rafa kondu' : m.to.startsWith('p:') ? `→ Kitap <b>${esc(pname(m.to.slice(2)))}</b> aldı` : `↗ Ödünç verildi: <b>${esc(m.to.slice(2))}</b>${m.due ? ` (iade ${fmt(m.due)})` : ''}`;
    ev.push({ date: m.date, ts: m.ts || '', cls: 't-move', html: to + (m.note ? `<div class="muted">${esc(m.note)}</div>` : ''), move: m.id });
  });
  ev.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.ts.localeCompare(a.ts));
  h += `<div class="sect">Geçmiş</div><div class="card"><div class="tl">` + ev.map(e =>
    `<div class="tli ${e.cls}" ${e.read ? `onclick="editRead('${e.read}')"` : e.move ? `onclick="editMove('${e.move}')"` : ''}><div class="d">${fmt(e.date)}</div><div>${e.html}</div></div>`).join('') +
    `</div><div class="muted" style="margin-top:6px;font-size:12px">Düzeltmek için kayda dokun.</div></div>`;
  h += `<div class="btns"><button class="btn ghost" onclick="bookForm('${id}')">✎ Bilgileri düzenle</button><button class="btn danger" onclick="deleteBook('${id}')">Sil</button></div>`;
  modal('Kitap', h);
  S.openBook = id;
}

/* ======================= okuma işlemleri ======================= */
async function startRead(bookId, personId) {
  const hd = holderOf(bookId);
  if (!(hd.type === 'person' && hd.id === personId)) addMove(bookId, 'p:' + personId, today(), '', '');
  S.data.reads.push({ id: uid(), ts: stamp(), bookId, personId, status: 'okuyor', start: today(), end: '', rating: '', note: '' });
  await commit(pname(personId) + ' okumaya başladı');
}
function addMove(bookId, to, date, due, note) {
  S.data.moves.push({ id: uid(), ts: stamp(), bookId, to, date: date || today(), due: due || '', note: note || '' });
}
function finishRead(rid) { readForm(rid, 'okudu'); }
function dropRead(rid) { readForm(rid, 'yarim'); }
function editRead(rid) { readForm(rid, null); }
function readForm(rid, target) {
  const r = S.data.reads.find(x => x.id === rid); if (!r) return;
  const back = S.openBook || r.bookId;
  const st = target || r.status;
  const b = bookById(r.bookId);
  const title = target === 'okudu' ? 'Bitirdi 🎉' : target === 'yarim' ? 'Yarım bıraktı' : 'Okuma kaydı';
  modal(title, `<div class="muted"><b>${esc(pname(r.personId))}</b> · ${esc(b ? b.title : '')}</div>
    ${target ? '' : `<label>Durum</label><select id="rSt" onchange="$('endWrap').classList.toggle('hidden',this.value==='okuyor');$('rateWrap').classList.toggle('hidden',this.value!=='okudu')">
      ${['okuyor', 'okudu', 'yarim'].map(k => `<option value="${k}" ${k === st ? 'selected' : ''}>${ST[k]}</option>`).join('')}</select>`}
    <div class="row"><div class="grow"><label>Başlama</label><input type="date" id="rStart" value="${esc(r.start)}"></div>
    <div class="grow ${st === 'okuyor' ? 'hidden' : ''}" id="endWrap"><label>${st === 'yarim' ? 'Bırakma' : 'Bitiş'}</label><input type="date" id="rEnd" value="${esc(r.end || today())}"></div></div>
    <div id="rateWrap" class="${st === 'okudu' ? '' : 'hidden'}"><label>Puan</label><div class="starpick" id="rRate" data-v="${esc(r.rating || '')}">${[1, 2, 3, 4, 5].map(i => `<button type="button" onclick="setStar(${i})">★</button>`).join('')}</div></div>
    <label>Not (isteğe bağlı)</label><textarea id="rNote" placeholder="Kısa yorum">${esc(r.note)}</textarea>
    ${target ? `<label style="display:flex;gap:8px;align-items:center;font-size:14px;color:var(--ink)"><input type="checkbox" id="rShelf" style="width:auto"> Kitap rafa geri kondu</label>` : ''}
    <div class="btns"><button class="btn" onclick="saveRead('${rid}','${target || ''}','${back}')">Kaydet</button></div>
    ${target ? '' : `<div class="btns"><button class="btn danger sm" onclick="deleteRead('${rid}','${back}')">Bu kaydı sil</button></div>`}`);
  setStar(+r.rating || 0, true);
}
function setStar(n, init) {
  const el = $('rRate'); if (!el) return;
  if (!init && +el.dataset.v === n) n = 0;
  el.dataset.v = n || '';
  [...el.children].forEach((b, i) => b.classList.toggle('on', i < n));
}
async function saveRead(rid, target, back) {
  const r = S.data.reads.find(x => x.id === rid); if (!r) return;
  const st = target || $('rSt').value;
  const start = $('rStart').value || r.start, end = st === 'okuyor' ? '' : ($('rEnd').value || today());
  if (end && start && end < start) { toast('Bitiş, başlamadan önce olamaz'); return; }
  if (st !== 'okuyor' && (r.status === 'okuyor' || !r.endTs)) r.endTs = stamp();
  Object.assign(r, { status: st, start, end, rating: st === 'okudu' ? ($('rRate').dataset.v || '') : '', note: $('rNote').value.trim() });
  if (target && $('rShelf') && $('rShelf').checked) addMove(r.bookId, 'raf', end || today(), '', '');
  S.openBook = back;
  await commit(st === 'okudu' && target ? 'Tebrikler! ✓' : 'Kaydedildi');
}
async function deleteRead(rid, back) {
  if (!confirm('Bu okuma kaydı silinsin mi?')) return;
  S.data.reads = S.data.reads.filter(r => r.id !== rid);
  S.openBook = back; await commit('Silindi');
}

/* ======================= teslim (kimde) ======================= */
function moveForm(bookId, mid) {
  const m = mid ? S.data.moves.find(x => x.id === mid) : null;
  const cur = m ? m.to : '';
  const isOut = cur.startsWith('x:');
  const opts = [['raf', '📍 Rafa koy']].concat(S.data.people.map(p => ['p:' + p.id, p.name])).concat([['out', '↗ Ev dışına ödünç']]);
  modal(m ? 'Teslim kaydı' : 'Kime teslim edildi?', `
    <div class="seg" id="mvTo" data-v="${esc(isOut ? 'out' : cur)}">${opts.map(([k, l]) => `<button type="button" class="chip ${(isOut ? 'out' : cur) === k ? 'on' : ''}" data-k="${esc(k)}" onclick="pickTo(this)">${esc(l)}</button>`).join('')}</div>
    <div id="outWrap" class="${isOut ? '' : 'hidden'}"><label>Kime? (ad)</label><input id="mvName" value="${esc(isOut ? cur.slice(2) : '')}" placeholder="Komşu Ahmet" list="outNames">
      <datalist id="outNames">${[...new Set(S.data.moves.filter(x => x.to.startsWith('x:')).map(x => x.to.slice(2)))].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>İade tarihi (isteğe bağlı)</label><input type="date" id="mvDue" value="${esc(m ? m.due : '')}"></div>
    <label>Tarih</label><input type="date" id="mvDate" value="${esc(m ? m.date : today())}">
    <label>Not (isteğe bağlı)</label><input id="mvNote" value="${esc(m ? m.note : '')}">
    <div class="btns"><button class="btn" onclick="saveMove('${bookId}','${mid || ''}')">Kaydet</button></div>
    ${m ? `<div class="btns"><button class="btn danger sm" onclick="deleteMove('${mid}','${bookId}')">Bu kaydı sil</button></div>` : ''}`);
}
function pickTo(el) {
  const box = $('mvTo'); box.dataset.v = el.dataset.k;
  [...box.children].forEach(c => c.classList.toggle('on', c === el));
  $('outWrap').classList.toggle('hidden', el.dataset.k !== 'out');
  if (el.dataset.k === 'out') setTimeout(() => $('mvName') && $('mvName').focus(), 50);
}
async function saveMove(bookId, mid) {
  let to = $('mvTo').dataset.v;
  if (!to) { toast('Kime teslim edildiğini seç'); return; }
  if (to === 'out') { const n = $('mvName').value.trim(); if (!n) { toast('Ödünç verilen kişinin adını yaz'); return; } to = 'x:' + n; }
  const date = $('mvDate').value || today(), due = to.startsWith('x:') ? $('mvDue').value : '', note = $('mvNote').value.trim();
  if (mid) Object.assign(S.data.moves.find(x => x.id === mid), { to, date, due, note });
  else addMove(bookId, to, date, due, note);
  S.openBook = bookId; await commit('Kaydedildi');
}
function editMove(mid) { const m = S.data.moves.find(x => x.id === mid); if (m) moveForm(m.bookId, mid); }
async function deleteMove(mid, bookId) {
  if (!confirm('Bu teslim kaydı silinsin mi?')) return;
  S.data.moves = S.data.moves.filter(m => m.id !== mid);
  S.openBook = bookId; await commit('Silindi');
}

/* ======================= kitap ekleme ======================= */
function openAdd() {
  if (!S.data.people.length) { setupPeople(); return; }
  modal('Kitap ekle', `<div class="addopts">
    <button class="addopt big" onclick="startScan()"><span class="i">▥</span><b>Barkodu okut</b><div class="muted">Kitabın arkasındaki ISBN barkodu</div></button>
    <button class="addopt" onclick="askIsbn()"><span class="i">#</span><b>ISBN yaz</b><div class="muted">Barkodun altındaki numara</div></button>
    <button class="addopt" onclick="askTitle()"><span class="i">⌕</span><b>Adıyla ara</b><div class="muted">İnternette bul</div></button>
    <button class="addopt" style="grid-column:1/3" onclick="closeModal();startCoverOcr('')"><b>📷 Kapaktan tanı</b><div class="muted">Barkodu olmayan ya da bulunamayan kitaplar: kapağı çek, adını okuyup internette arasın</div></button>
    <button class="addopt" style="grid-column:1/3" onclick="bookForm(null,{})"><b>✍️ Elle gir</b><div class="muted">İnternette bulunmayan kitaplar için; kapağını fotoğraflayabilirsin</div></button>
  </div>`);
}
function askIsbn(prefill) {
  modal('ISBN ile ekle', `<label>ISBN (genelde 978 ile başlayan 13 hane)</label><input id="isbnIn" inputmode="numeric" value="${esc(prefill || '')}" placeholder="9789750719387" onkeydown="if(event.key==='Enter')lookupIsbn($('isbnIn').value)">
    <div class="btns"><button class="btn" onclick="lookupIsbn($('isbnIn').value)">Bul</button></div>`);
  setTimeout(() => $('isbnIn') && $('isbnIn').focus(), 120);
}
function askTitle() {
  S.ocrMode = false; S.ocrEdit = '';
  modal('Adıyla ara', `<label>Kitap adı (istersen yazarıyla)</label><input id="titleIn" type="search" placeholder="Küçük Prens Saint-Exupéry" onkeydown="if(event.key==='Enter')searchTitle($('titleIn').value)">
    <div class="btns"><button class="btn" onclick="searchTitle($('titleIn').value)">Ara</button></div><div id="results" style="margin-top:12px"></div>`);
  setTimeout(() => $('titleIn') && $('titleIn').focus(), 120);
}
function cleanIsbn(s) { return String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase(); }
function isbn10to13(i) {
  if (i.length !== 10) return i;
  const core = '978' + i.slice(0, 9); let sum = 0;
  for (let k = 0; k < 12; k++) sum += +core[k] * (k % 2 ? 3 : 1);
  return core + ((10 - sum % 10) % 10);
}
async function lookupIsbn(raw) {
  let isbn = cleanIsbn(raw);
  if (isbn.length !== 10 && isbn.length !== 13) { toast('ISBN 10 ya da 13 haneli olmalı'); return; }
  isbn = isbn10to13(isbn);
  const ex = S.data.books.find(b => b.isbn && isbn10to13(cleanIsbn(b.isbn)) === isbn);
  if (ex) { toast('Bu kitap zaten kütüphanede'); showBook(ex.id); return; }
  if (!navigator.onLine) { toast('İnternet yok — bilgileri elle gir'); bookForm(null, { isbn }); return; }
  loading(true);
  let info = null;
  try { info = (await googleBooks('isbn:' + isbn))[0] || null; } catch (e) { }
  if (!info) { try { info = await openLibrary(isbn); } catch (e) { } }
  if (!info) { try { info = (await openLibrarySearch('isbn:' + isbn))[0] || null; } catch (e) { } }
  loading(false);
  if (!info) { isbnNotFound(isbn); return; }
  if (!info.coverUrl) info.coverUrl = `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
  bookForm(null, Object.assign({}, info || {}, { isbn }));
}
async function searchTitle(q) {
  q = (q || '').trim(); if (!q) return;
  loading(true);
  let res = [];
  try { res = await googleBooks(q); } catch (e) { }
  if (!res.length) { try { res = await openLibrarySearch(q); } catch (e) { toast('Arama yapılamadı, internet bağlantısını kontrol et'); } }
  if (!res.length && S.ocrMode && S.ocrBest && S.ocrBest !== q) { try { res = await googleBooks(S.ocrBest); } catch (e) { } }
  loading(false);
  S._res = res;
  const manual = `<button class="btn ghost full" style="margin-top:4px" onclick="ocrManual()">Listede yok, elle gir</button>`;
  S._q = q;
  $('results').innerHTML = (res.length ? res.map((r, i) => `<button class="result" onclick="pickResult(${i})">${r.coverUrl ? `<img class="mini" src="${esc(r.coverUrl)}" alt="">` : `<div class="miniph" style="background:${color(r.title)}"></div>`}<div class="grow"><b>${esc(r.title)}</b><div class="muted">${esc(r.author)}${r.publisher ? ' · ' + esc(r.publisher) : ''}${r.year ? ' · ' + esc(r.year) : ''}</div></div></button>`).join('') : `<div class="muted" style="margin-bottom:8px">Sonuç bulunamadı.</div>`) + manual;
}
function ocrExtra() { return S.ocrMode ? Object.assign({ coverData: S.ocrCover }, S.ocrIsbn ? { isbn: S.ocrIsbn } : {}) : {}; }
function pickResult(i) {
  const r = Object.assign({}, S._res[i], ocrExtra());
  const editId = S.ocrMode && S.ocrEdit ? S.ocrEdit : null;
  if (editId) { const eb = bookById(editId); if (eb && eb.isbn) r.isbn = eb.isbn; }
  if (r.isbn) { const ex = S.data.books.find(b => b.id !== editId && b.isbn && isbn10to13(cleanIsbn(b.isbn)) === isbn10to13(cleanIsbn(r.isbn))); if (ex) { toast('Bu kitap zaten kütüphanede'); showBook(ex.id); return; } }
  bookForm(editId, r);
}
function ocrManual() { if (S.ocrMode && S.ocrEdit) bookForm(S.ocrEdit, ocrExtra()); else bookForm(null, Object.assign({ title: S._q }, ocrExtra())); }
async function googleBooks(q) {
  const key = S.data.settings.gbKey ? '&key=' + encodeURIComponent(S.data.settings.gbKey) : '';
  const r = await fetch('https://www.googleapis.com/books/v1/volumes?maxResults=20&q=' + encodeURIComponent(q) + key);
  if (!r.ok) throw new Error('Google Books ' + r.status);
  const j = await r.json();
  return (j.items || []).map(it => {
    const v = it.volumeInfo || {}; const ids = v.industryIdentifiers || [];
    const isbn = (ids.find(x => x.type === 'ISBN_13') || ids.find(x => x.type === 'ISBN_10') || {}).identifier || '';
    const img = v.imageLinks ? (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail || '') : '';
    return {
      title: (v.title || '') + (v.subtitle ? ': ' + v.subtitle : ''), author: (v.authors || []).join(', '), publisher: v.publisher || '',
      pages: v.pageCount ? String(v.pageCount) : '', isbn: isbn ? cleanIsbn(isbn) : '', year: (v.publishedDate || '').slice(0, 4),
      coverUrl: img.replace('http://', 'https://').replace('&edge=curl', '')
    };
  }).filter(x => x.title);
}
async function openLibrarySearch(q) {
  const r = await fetch('https://openlibrary.org/search.json?limit=12&fields=title,subtitle,author_name,publisher,number_of_pages_median,isbn,cover_i,first_publish_year&q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('Open Library ' + r.status);
  const j = await r.json();
  return (j.docs || []).map(d => ({
    title: (d.title || '') + (d.subtitle ? ': ' + d.subtitle : ''), author: (d.author_name || []).join(', '), publisher: (d.publisher || [])[0] || '',
    pages: d.number_of_pages_median ? String(d.number_of_pages_median) : '', isbn: ((d.isbn || []).find(x => x.length === 13) || (d.isbn || [])[0] || ''),
    year: d.first_publish_year ? String(d.first_publish_year) : '', coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : ''
  })).filter(x => x.title);
}
async function openLibrary(isbn) {
  const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  if (!r.ok) return null;
  const j = await r.json(); const d = j['ISBN:' + isbn];
  if (!d) return null;
  return {
    title: d.title + (d.subtitle ? ': ' + d.subtitle : ''), author: (d.authors || []).map(a => a.name).join(', '),
    publisher: ((d.publishers || [])[0] || {}).name || '', pages: d.number_of_pages ? String(d.number_of_pages) : '',
    coverUrl: (d.cover && (d.cover.medium || d.cover.large)) || ''
  };
}

function bookForm(id, pre) {
  const b = id ? bookById(id) : null;
  const preClean = Object.fromEntries(Object.entries(pre || {}).filter(([k, x]) => x !== '' && x != null));
  const v = Object.assign({ title: '', author: '', publisher: '', pages: '', genre: '', age: '', location: '', isbn: '', notes: '', coverUrl: '' }, b || {}, preClean);
  S.form = { id: id || null, coverUrl: v.coverUrl, coverData: id ? (S.covers[id] || null) : null, coverChanged: false };
  if (pre && pre.coverData) { S.form.coverData = pre.coverData; S.form.coverChanged = true; }
  const curCover = S.form.coverData || v.coverUrl;
  const dp = S.data.settings.defaultPerson && personById(S.data.settings.defaultPerson) ? S.data.settings.defaultPerson : (S.data.people[0] || {}).id;
  const locs = [...new Set(S.data.books.map(x => x.location).filter(Boolean))];
  modal(id ? 'Bilgileri düzenle' : 'Yeni kitap', `
    <div class="row" style="align-items:flex-start"><div id="fCover" style="width:84px;flex:none">${curCover ? `<img class="cover" src="${esc(curCover)}" alt="">` : `<div class="ph" style="background:${color(v.title || 'Kapak')}">${esc(v.title || 'Kapak yok')}</div>`}</div>
      <div class="grow"><button class="btn sec sm full" onclick="$('coverInput').click()">📷 Kapağı fotoğrafla</button>
      ${id ? `<button class="btn sm full" style="margin-top:8px" onclick="closeModal();startCoverOcr('','${id}')">🔎 Kapaktan tanı, bilgileri doldur</button>` : `<div class="muted" style="margin-top:6px">${v.coverUrl ? 'Kapak internetten geldi. Farklıysa kendi fotoğrafını çek.' : 'Kapak bulunamadıysa fotoğrafını çekebilirsin.'}</div>`}</div></div>
    <label>Kitap adı *</label><input id="fTitle" value="${esc(v.title)}">
    <label>Yazar</label><input id="fAuthor" value="${esc(v.author)}">
    <div class="row"><div class="grow"><label>Yayınevi</label><input id="fPub" value="${esc(v.publisher)}"></div><div style="width:92px"><label>Sayfa</label><input id="fPages" inputmode="numeric" value="${esc(v.pages)}"></div></div>
    <div class="row"><div class="grow"><label>Tür</label><select id="fGenre"><option value=""></option>${TURLER.map(t => `<option ${t === v.genre ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="grow"><label>Yeri / rafı</label><input id="fLoc" value="${esc(v.location)}" placeholder="Salon, raf 2" list="locs"><datalist id="locs">${locs.map(l => `<option value="${esc(l)}">`).join('')}</datalist></div></div>
    <label>Yaş grubu</label><div class="seg" id="fAge" data-v="${esc(v.age || '')}">${YAS.map(y => `<button type="button" class="chip sm ${v.age === y.k ? 'on' : ''}" data-k="${y.k}" onclick="pickAge(this)">${y.s}</button>`).join('')}</div>
    <label>ISBN</label><input id="fIsbn" inputmode="numeric" value="${esc(v.isbn)}">
    <label>Not</label><input id="fNotes" value="${esc(v.notes)}" placeholder="Ör. imzalı, hediye, 2. cilt…">
    ${id ? `<div class="btns"><button class="btn" onclick="saveBook(null)">Kaydet</button></div>`
      : `<div class="btns"><button class="btn sec" onclick="saveBook(null)">Kütüphaneye ekle</button></div>
         ${S.data.people.length ? `<label>…ya da ekleyip hemen okumaya başlat</label><div class="row"><select id="fStartWho">${S.data.people.map(p => `<option value="${p.id}" ${p.id === dp ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
         <button class="btn" style="white-space:nowrap" onclick="saveBook($('fStartWho').value)">Ekle + başladı</button></div>` : ''}`}`);
}
async function saveBook(startWho) {
  const f = S.form;
  const v = { age: $('fAge').dataset.v || '', title: $('fTitle').value.trim(), author: $('fAuthor').value.trim(), publisher: $('fPub').value.trim(), pages: $('fPages').value.replace(/\D/g, ''), genre: $('fGenre').value, location: $('fLoc').value.trim(), isbn: cleanIsbn($('fIsbn').value), notes: $('fNotes').value.trim() };
  if (!v.title) { toast('Kitap adı gerekli'); $('fTitle').focus(); return; }
  if (v.isbn) {
    const dup = S.data.books.find(b => b.id !== f.id && b.isbn && isbn10to13(cleanIsbn(b.isbn)) === isbn10to13(v.isbn));
    if (dup) { toast('Bu ISBN zaten kayıtlı: ' + dup.title); return; }
  }
  let id = f.id;
  if (id) Object.assign(bookById(id), v, { coverUrl: f.coverUrl || bookById(id).coverUrl || '' });
  else { id = uid(); S.data.books.push(Object.assign({ id, ts: stamp(), added: today(), coverUrl: f.coverUrl || '' }, v)); }
  if (f.coverChanged && f.coverData) { S.covers[id] = f.coverData; await DB.put('covers', id, f.coverData); }
  S.openBook = id;
  if (startWho) { await startRead(id, startWho); return; }
  await commit(f.id ? 'Kaydedildi' : 'Kütüphaneye eklendi ✓');
}
async function deleteBook(id) {
  const b = bookById(id);
  if (!confirm(`“${b.title}” ve tüm kayıtları silinsin mi?`)) return;
  S.data.books = S.data.books.filter(x => x.id !== id);
  S.data.reads = S.data.reads.filter(r => r.bookId !== id);
  S.data.moves = S.data.moves.filter(m => m.bookId !== id);
  delete S.covers[id]; await DB.del('covers', id);
  closeModal(); await commit('Silindi');
}

/* ======================= görüntü ======================= */
function fileToImage(file) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = URL.createObjectURL(file); });
}
async function resizeToDataUrl(file, max) {
  const img = await fileToImage(file);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}
function pickAge(el) {
  const box = $('fAge'); const on = box.dataset.v === el.dataset.k;
  box.dataset.v = on ? '' : el.dataset.k;
  [...box.children].forEach(c => c.classList.toggle('on', !on && c === el));
}
function onCoverPicked(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || !S.form) return;
  resizeToDataUrl(f, 420).then(url => {
    S.form.coverData = url; S.form.coverChanged = true;
    if ($('fCover')) $('fCover').innerHTML = `<img class="cover" src="${url}" alt="">`;
  }).catch(() => toast('Fotoğraf okunamadı'));
}

/* ======================= kapaktan tanıma (OCR) ======================= */
function isbnNotFound(isbn) {
  modal('İnternette bulunamadı', `<div class="muted"><b>${esc(isbn)}</b> numaralı kitabı bulamadım. Kapağın fotoğrafını çek; üzerindeki adı okuyup kitabı adıyla arayayım.</div>
    <div class="btns"><button class="btn" onclick="closeModal();startCoverOcr('${esc(isbn)}')">📷 Kapağı çek</button></div>
    ${webLinks(isbn)}
    <div class="btns"><button class="btn ghost" onclick="bookForm(null,{isbn:'${esc(isbn)}'})">Elle gir</button></div>`);
}
function startCoverOcr(isbn, editId) {
  S.ocrIsbn = isbn || ''; S.ocrMode = true; S.ocrEdit = editId || '';
  let inp = $('ocrInput');
  if (!inp) {
    inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.id = 'ocrInput'; inp.className = 'hidden'; inp.addEventListener('change', onOcrPicked); document.body.appendChild(inp);
  }
  inp.click();
}
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; s.onload = res; s.onerror = () => rej(new Error('Okuma modülü yüklenemedi')); document.head.appendChild(s); });
}
let OCR_WORKER = null, OCR_PROGRESS = () => { };
async function ocrWorker() {
  await loadTesseract();
  if (!OCR_WORKER) OCR_WORKER = await Tesseract.createWorker(['tur', 'eng'], 1, { logger: m => OCR_PROGRESS(m) });
  return OCR_WORKER;
}
function cleanWord(t) { return String(t || '').replace(/^[^A-Za-zÇĞİÖŞÜçğıöşâîû0-9]+|[^A-Za-zÇĞİÖŞÜçğıöşâîû0-9'’.!?]+$/g, '').trim(); }
/** Görüntüyü iki şekilde hazırlar: kontrastı açılmış gri ve renkli yazıyı koyulaştıran siyah-beyaz */
async function ocrImages(dataUrl) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), px = id.data, n = px.length / 4;
  const gray = new Uint8ClampedArray(n), mn = new Uint8ClampedArray(n), hist = new Array(256).fill(0);
  for (let i = 0, j = 0; j < n; i += 4, j++) { gray[j] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8; mn[j] = Math.min(px[i], px[i + 1], px[i + 2]); hist[gray[j]]++; }
  let lo = 0, hi = 255, acc = 0; const cut = n * 0.02;
  while (lo < 255 && (acc += hist[lo]) < cut) lo++; acc = 0; while (hi > 0 && (acc += hist[hi]) < cut) hi--;
  const sc = 255 / Math.max(1, hi - lo);
  const out = (fn) => { const d = g.createImageData(c.width, c.height); for (let j = 0, i = 0; j < n; j++, i += 4) { const v = fn(j); d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); return c.toDataURL('image/png'); };
  return [out(j => Math.max(0, Math.min(255, (gray[j] - lo) * sc))), out(j => mn[j] > 140 ? 255 : 0)];
}
function ocrWords(results) {
  const all = [];
  results.forEach(data => (data.words || []).forEach(w => {
    const t = cleanWord(w.text);
    if (w.confidence > 55 && t.length >= 3 && /[A-Za-zÇĞİÖŞÜçğıöş]{3}/.test(t)) all.push({ t, c: w.confidence, h: w.bbox.y1 - w.bbox.y0, y: w.bbox.y0, x: w.bbox.x0 });
  }));
  all.sort((a, b) => b.t.length - a.t.length || b.c - a.c);
  const kept = [];
  all.forEach(w => { const k = trLower(w.t); if (!kept.some(o => trLower(o.t).includes(k))) kept.push(w); });
  return kept.sort((a, b) => a.y - b.y || a.x - b.x).slice(0, 14);
}
async function onOcrPicked(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  modal('Kapak okunuyor', `<div class="row"><div id="ocrPrev" style="width:84px;flex:none"></div><div class="grow"><div id="ocrStatus"><b>Hazırlanıyor…</b></div><div class="muted" style="margin-top:6px">İlk seferde okuma modülü indirildiği için biraz sürebilir; sonrakiler daha hızlı.</div></div></div>`);
  let big;
  try { S.ocrCover = await resizeToDataUrl(f, 420); big = await resizeToDataUrl(f, 1300); } catch (err) { toast('Fotoğraf okunamadı'); closeModal(); return; }
  $('ocrPrev').innerHTML = `<img class="cover" src="${S.ocrCover}" alt="">`;
  const st = t => { const el = $('ocrStatus'); if (el) el.innerHTML = `<b>${t}</b>`; };
  let pass = 1;
  OCR_PROGRESS = m => { if (m.status === 'recognizing text') st(`Yazılar okunuyor (${pass}/2)… %` + Math.round(m.progress * 100)); else if (/traineddata/.test(m.status)) st('Dil verisi indiriliyor…'); };
  let words = [];
  try {
    const w = await ocrWorker();
    await w.setParameters({ tessedit_pageseg_mode: '11' });
    const imgs = await ocrImages(big), res = [];
    for (const im of imgs) { res.push((await w.recognize(im)).data); pass++; }
    words = ocrWords(res);
  } catch (err) { toast('Kapak okunamadı: ' + (err.message || err)); }
  showOcrResults(words);
}
function webLinks(q) {
  const e = encodeURIComponent(q);
  return `<div class="btns"><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/search?q=${e}+kitap">🔎 Google'da ara</a><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.kitapyurdu.com/index.php?route=product/search&filter_name=${e}">📚 Kitapyurdu'da ara</a></div>`;
}
function showOcrResults(words) {
  S.ocrLines = words.map(w => w.t);
  S.ocrSel = words.map((w, i) => ({ w, i })).filter(x => x.w.c >= 85).slice(0, 5).map(x => x.i);
  if (!S.ocrSel.length) S.ocrSel = words.slice(0, 3).map((w, i) => i);
  const q = S.ocrSel.map(i => S.ocrLines[i]).join(' ');
  S.ocrBest = words.filter(w => w.t.length >= 4).sort((a, b) => b.c - a.c).slice(0, 2).sort((a, b) => a.y - b.y || a.x - b.x).map(w => w.t).join(' ');
  modal('Kapaktan tanı', `<div class="row" style="align-items:flex-start"><div style="width:64px;flex:none"><img class="cover" src="${S.ocrCover}" alt=""></div>
      <div class="grow muted">${words.length ? 'Kapakta okuduğum kelimeler. Yanlış olanları kapat, eksikse kutuya yaz; sonuçlardan doğru kitabı seç.' : 'Kapaktaki yazıyı okuyamadım. Kitabın adını yazıp arayabilirsin.'}</div></div>
    <div class="seg" id="ocrChips" style="margin-top:10px">${S.ocrLines.map((t, i) => `<button type="button" class="chip sm ${S.ocrSel.includes(i) ? 'on' : ''}" onclick="toggleOcr(${i})">${esc(t)}</button>`).join('')}</div>
    <label>Aranacak</label><input id="ocrQ" type="search" value="${esc(q)}" oninput="$('ocrLinks').innerHTML=webLinks(this.value)" onkeydown="if(event.key==='Enter')searchTitle($('ocrQ').value)">
    <div class="btns"><button class="btn" onclick="searchTitle($('ocrQ').value)">Ara</button></div>
    <div id="ocrLinks">${webLinks(q)}</div>
    <div id="results" style="margin-top:12px"></div>`);
  S.ocrMode = true;
  if (q) searchTitle(q);
  else setTimeout(() => $('ocrQ') && $('ocrQ').focus(), 120);
}
function toggleOcr(i) {
  S.ocrSel = S.ocrSel.includes(i) ? S.ocrSel.filter(x => x !== i) : S.ocrSel.concat(i).sort((a, b) => a - b);
  [...$('ocrChips').children].forEach((c, k) => c.classList.toggle('on', S.ocrSel.includes(k)));
  $('ocrQ').value = S.ocrSel.map(k => S.ocrLines[k]).join(' ');
  $('ocrLinks').innerHTML = webLinks($('ocrQ').value);
  clearTimeout(toggleOcr.t); toggleOcr.t = setTimeout(() => { if ($('ocrQ').value.trim()) searchTitle($('ocrQ').value); }, 700);
}
async function saveGbKey() {
  const k = $('gbKey').value.trim();
  S.data.settings.gbKey = k; await DB.put('state', 'main', S.data);
  const out = $('gbTest');
  if (!k) { out.textContent = 'Anahtar silindi.'; return; }
  out.textContent = 'Deneniyor…';
  try {
    const r = await fetch('https://www.googleapis.com/books/v1/volumes?maxResults=1&q=isbn:9789750719387&key=' + encodeURIComponent(k));
    const j = await r.json();
    out.innerHTML = r.ok ? '<b style="color:var(--done)">✓ Anahtar çalışıyor.</b>' : '<b style="color:var(--danger)">Çalışmadı:</b> ' + esc((j.error && j.error.message) || r.status);
  } catch (e) { out.textContent = 'Denenemedi (internet?)'; }
}

/* ======================= barkod okuma ======================= */
const SCAN = { stream: null, timer: null, reader: null, busy: false, detector: null };
function zxingReader(tryHarder) {
  const Z = window.ZXing; if (!Z) return null;
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A]);
  if (tryHarder) hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const r = new Z.MultiFormatReader(); r.setHints(hints); return r;
}
function decodeCanvas(reader, canvas) {
  const Z = window.ZXing;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
  const lum = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) lum[j] = (px[i] * 306 + px[i + 1] * 601 + px[i + 2] * 117) >> 10;
  try { const res = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(lum, canvas.width, canvas.height)))); return res && res.getText(); }
  catch (e) { return null; } finally { try { reader.reset(); } catch (e) { } }
}
const isIsbnLike = c => /^(97[89]\d{10}|\d{9}[\dX])$/.test(c);

async function startScan() {
  closeModal();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('photoScan').click(); return; }
  $('scanner').innerHTML = `<div class="scan"><video id="scanVideo" playsinline muted autoplay></video><div class="frame"></div>
    <div class="hint">Barkodu çerçevenin içine al<br><small style="opacity:.8">Okununca kendiliğinden devam eder</small></div>
    <div class="bar"><button class="btn ghost" onclick="stopScan();askIsbn()">ISBN yaz</button><button class="btn ghost" onclick="stopScan();$('photoScan').click()">Fotoğraftan</button><button class="btn danger" onclick="stopScan()">Vazgeç</button></div></div>`;
  try {
    SCAN.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) {
    stopScan(); toast('Kameraya izin verilmedi — fotoğrafla deneyelim'); $('photoScan').click(); return;
  }
  const v = $('scanVideo'); v.srcObject = SCAN.stream;
  try { await v.play(); } catch (e) { }
  try { if ('BarcodeDetector' in window) SCAN.detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] }); } catch (e) { SCAN.detector = null; }
  SCAN.reader = zxingReader(false);
  const canvas = document.createElement('canvas');
  const tick = async () => {
    if (!SCAN.stream) return;
    if (!SCAN.busy && v.videoWidth) {
      SCAN.busy = true;
      let code = null;
      try {
        if (SCAN.detector) { const r = await SCAN.detector.detect(v); const hit = r.find(x => isIsbnLike(x.rawValue)); code = hit ? hit.rawValue : null; }
        if (!code && SCAN.reader) {
          // çerçeve bölgesini (orta şerit) kırp
          const vw = v.videoWidth, vh = v.videoHeight;
          const cw = Math.round(vw * 0.9), ch = Math.round(vh * 0.4), sx = Math.round((vw - cw) / 2), sy = Math.round((vh - ch) / 2);
          const k = Math.min(1, 1100 / cw);
          canvas.width = Math.round(cw * k); canvas.height = Math.round(ch * k);
          canvas.getContext('2d', { willReadFrequently: true }).drawImage(v, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
          const c = decodeCanvas(SCAN.reader, canvas);
          if (c && isIsbnLike(c)) code = c;
        }
      } catch (e) { }
      SCAN.busy = false;
      if (code) { if (navigator.vibrate) navigator.vibrate(80); stopScan(); lookupIsbn(code); return; }
    }
    SCAN.timer = setTimeout(tick, 160);
  };
  tick();
}
function stopScan() {
  clearTimeout(SCAN.timer);
  if (SCAN.stream) SCAN.stream.getTracks().forEach(t => t.stop());
  SCAN.stream = null; $('scanner').innerHTML = '';
}
async function scanPhoto(file) {
  const img = await fileToImage(file);
  if ('BarcodeDetector' in window) {
    try { const r = await new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] }).detect(img); const hit = r.find(x => isIsbnLike(x.rawValue)); if (hit) return hit.rawValue; } catch (e) { }
  }
  const reader = zxingReader(true); if (!reader) return null;
  const canvas = document.createElement('canvas');
  for (const size of [1400, 900, 2000]) {
    for (const rot of [0, 90]) {
      const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      canvas.width = rot ? h : w; canvas.height = rot ? w : h;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.save(); if (rot) { g.translate(canvas.width / 2, canvas.height / 2); g.rotate(Math.PI / 2); g.drawImage(img, -w / 2, -h / 2, w, h); } else g.drawImage(img, 0, 0, w, h); g.restore();
      const c = decodeCanvas(reader, canvas);
      if (c && isIsbnLike(c)) return c;
    }
  }
  return null;
}
async function onPhotoScan(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  loading(true);
  let code = null;
  try { code = await scanPhoto(f); } catch (err) { }
  loading(false);
  if (!code) { toast('Barkod okunamadı — numarayı yazabilirsin'); askIsbn(); return; }
  lookupIsbn(code);
}

/* ======================= yedek / Excel ======================= */
async function saveFile(blob, name) {
  try {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
  } catch (e) { if (e && e.name === 'AbortError') return false; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return true;
}
async function backup() {
  const payload = { app: 'ev-kutuphanesi', exported: new Date().toISOString(), data: Object.assign({}, S.data, { settings: Object.assign({}, S.data.settings, { gbKey: '' }) }), covers: S.covers };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const ok = await saveFile(blob, `kutuphane-yedek-${today()}.json`);
  if (ok) { S.data.settings.lastBackup = today(); S.data.settings.changes = 0; await DB.put('state', 'main', S.data); render(); toast('Yedek hazır ✓'); }
}
async function onRestorePicked(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  let p;
  try { p = JSON.parse(await f.text()); } catch (err) { toast('Dosya okunamadı'); return; }
  if (!p || p.app !== 'ev-kutuphanesi' || !p.data || !Array.isArray(p.data.books)) { toast('Bu bir Ev Kütüphanesi yedeği değil'); return; }
  if (!confirm(`Yedekte ${p.data.books.length} kitap var (${(p.exported || '').slice(0, 10)}).\nTelefondaki mevcut veriler bununla DEĞİŞTİRİLECEK. Devam edilsin mi?`)) return;
  const keepKey = S.data.settings.gbKey || '';
  S.data = p.data; migrate(); S.covers = p.covers || {};
  if (!S.data.settings.gbKey) S.data.settings.gbKey = keepKey;
  S.data.settings.lastBackup = S.data.settings.lastBackup || today(); S.data.settings.changes = 0;
  await DB.put('state', 'main', S.data); await DB.clear('covers');
  for (const [k, v] of Object.entries(S.covers)) await DB.put('covers', k, v);
  closeModal(); go('home'); toast('Yedek yüklendi ✓');
}
async function exportExcel() {
  if (!window.XLSX) { toast('Excel modülü yüklenemedi'); return; }
  const d = S.data;
  const books = d.books.map(b => {
    const row = { 'Kitap': b.title, 'Yazar': b.author, 'Yayınevi': b.publisher, 'Sayfa': b.pages ? +b.pages : '', 'Tür': b.genre, 'Yaş grubu': (yasOf(b.age) || {}).s || '', 'Yeri': b.location, 'ISBN': b.isbn, 'Eklenme': fmt(b.added), 'Şu an kimde': holderText(holderOf(b.id)).replace(/^\S+\s/, ''), 'Not': b.notes };
    d.people.forEach(p => { row[p.name] = ST[statusOf(b.id, p.id).st]; });
    return row;
  });
  const reads = d.reads.slice().sort((a, b) => (a.start || '').localeCompare(b.start || '')).map(r => ({ 'Kişi': pname(r.personId), 'Kitap': (bookById(r.bookId) || {}).title, 'Durum': ST[r.status === 'okuyor' ? 'okuyor' : r.status === 'okudu' ? 'okudu' : 'yarim'], 'Başlama': fmt(r.start), 'Bitiş': fmt(r.end), 'Gün': r.start && r.end ? daysBetween(r.start, r.end) + 1 : '', 'Puan': r.rating ? +r.rating : '', 'Not': r.note }));
  const moves = d.moves.slice().sort((a, b) => (a.date + a.ts).localeCompare(b.date + b.ts)).map(m => ({ 'Tarih': fmt(m.date), 'Kitap': (bookById(m.bookId) || {}).title, 'Kime': m.to === 'raf' ? 'Raf' : m.to.startsWith('p:') ? pname(m.to.slice(2)) : m.to.slice(2) + ' (ödünç)', 'İade tarihi': fmt(m.due), 'Not': m.note }));
  const wb = XLSX.utils.book_new();
  const add = (rows, name, widths) => { const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]); ws['!cols'] = widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
  add(books, 'Kitaplar', [34, 24, 18, 7, 12, 10, 14, 15, 11, 16, 20].concat(d.people.map(() => 12)));
  add(reads, 'Okumalar', [14, 34, 13, 11, 11, 6, 6, 30]);
  add(moves, 'Teslimler', [11, 34, 20, 11, 30]);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  await saveFile(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `kutuphane-${today()}.xlsx`);
}

async function shareApp() {
  const url = location.href.split('#')[0].split('?')[0];
  const text = 'Ev Kütüphanesi — kitap takip uygulaması. Linki Safari/Chrome ile aç, sonra "Ana Ekrana Ekle" de: ';
  try { if (navigator.share) { await navigator.share({ title: 'Ev Kütüphanesi', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link kopyalandı'); } catch (e) { prompt('Linki kopyala:', url); }
}

/* ======================= bağlantılar ======================= */
document.addEventListener('DOMContentLoaded', () => {
  $('photoScan').addEventListener('change', onPhotoScan);
  $('coverInput').addEventListener('change', onCoverPicked);
  $('restoreInput').addEventListener('change', onRestorePicked);
  init();
});
if (document.readyState !== 'loading' && !window.__started) { window.__started = true; document.dispatchEvent(new Event('DOMContentLoaded')); }
