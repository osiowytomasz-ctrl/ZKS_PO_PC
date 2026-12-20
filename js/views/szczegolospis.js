/**
 * Wyszukiwarka zapisów w szczegółospisach (pliki Excel zleceń, tylko odczyt) – przycisk „Szczegółospisy” w oknie „+ Dodaj detale” (Mistrz → Lista detali).
 * Pochodzi z gałęzi claude/wyszukiwarka-szczegolospisow (wyszukiwarka-szczegolospisow/src/index.html); tu działa w oknie programu, w shadow DOM
 * (style nie mieszają się z programem). Folder: File System Access (tylko odczyt) – folder roku > zlecenia > „03. Szczegółospis” > pliki Excel.
 * Biblioteka SheetJS 0.18.5 (Apache-2.0): vendor/xlsx.full.min.js, wczytywana przy pierwszym otwarciu.
 */

import { SPEC_FIELDS, SPECIAL_SOURCES, DEFAULT_MAP, mapSpecRow, specKey, cleanCfg, takeShared, linkKeyOf, resultsFromAoa, komisList, komisCmp } from '../logic/specMap.js';
import { SLOT_FILTERS, slotKind } from '../logic/specList.js';
import { LABELS as FIELD_LABELS } from '../logic/detailDraft.js';
import { resizableColumns } from './colResize.js';
import { specDbAvailable, openSpecDbDialog, loadDb } from './specDbView.js';
import { searchList as dbSearchList } from '../logic/specDb.js';
import { columnFilterDialog } from '../ui.js';
import { visibleRows, filterOptions } from '../logic/tableFilter.js';
import { myViewsButton } from './myViews.js';   // 👁 Moje widoki: kolumny widoczne i filtry kolumn pod jedną nazwą

const CSS = `.app{padding:0 2px}
.tb{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;margin:0 0 5px}
.tb label{display:flex;align-items:center;gap:4px}
.tb input[type=text],.tb input[type=number],.tb select{width:auto}
.status{font-size:12px}
.drop{display:inline-flex;align-items:center;min-height:28px}
.ov{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:flex-start;justify-content:center;padding-top:60px;z-index:10}
.dlg{background:var(--bg);border:1px solid var(--ink);padding:8px 10px;width:min(880px,96vw);max-height:85vh;overflow:auto;box-shadow:0 8px 30px rgba(0,0,0,.35)}
.dh{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}
.dh .x{width:28px;border:0}
.sec{font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;margin:6px 0 3px;border-top:1px solid var(--ln);padding-top:4px}
.off{opacity:.45}
.more{margin:6px 4px;font-size:12px;color:var(--mut)}
.df{display:flex;justify-content:flex-end;margin-top:6px}

:host{color-scheme:light;--bg:light-dark(#ffffff,#1a1a19);--ink:light-dark(#111110,#ecece8);--mut:light-dark(#5d5d58,#a9a9a2);--pl:light-dark(#ececea,#262624);--ln:light-dark(#cfcfca,#3a3a37);--yl:#ffe600;--bad:light-dark(#b3261e,#ff8a80)}
*{box-sizing:border-box;min-width:0}
.app{background:var(--bg);color:var(--ink);font:13px/1.35 "Segoe UI",system-ui,sans-serif;height:100%;overflow:auto}
.band{padding:8px 10px}
.wrap{margin:0}
h1{font-size:clamp(30px,4vw,44px);line-height:1.05;letter-spacing:-.02em;font-weight:500;margin:0 0 8px;text-wrap:balance}
h2{font-size:20px;font-weight:700;margin:0 0 12px}
p{margin:0 0 8px;max-width:70ch}
.mut{color:var(--mut)}
.top{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:12px;align-items:start}
.src{background:var(--pl);padding:8px 10px;display:flex;flex-direction:column;gap:6px}
.src .btns{display:flex;flex-wrap:wrap;gap:8px}
.drop{border:2px dashed var(--ln);padding:4px 10px;cursor:pointer}
.drop.on{border-color:var(--ink)}
.status{font-size:12px}
.status b{font-weight:700}
.bar{height:6px;background:var(--ln)}
.bar i{display:block;height:100%;width:0;background:var(--ink);transition:width .2s}
.panel{}
.crit{display:grid;grid-template-columns:4.5em 10em minmax(0,1fr) 30px;gap:4px;margin-bottom:4px;align-items:center}
input,select,button{font:inherit;font-size:13px;color:var(--ink)}
input[type=text],input[type=number],select{background:var(--bg);border:1px solid var(--ln);padding:3px 6px;min-height:28px;width:100%}
input:focus-visible,select:focus-visible,button:focus-visible,.drop:focus-visible{outline:3px solid var(--yl);outline-offset:1px}
button{min-height:28px;padding:0 10px;border:1px solid var(--ink);background:var(--bg);cursor:pointer}
button:hover{background:var(--pl)}
button.pri{background:var(--ink);color:var(--bg)}
button.pri:hover{opacity:.88}
button.x{padding:0;border-color:var(--ln)}
.row{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:6px 0}
.row label{display:flex;align-items:center;gap:8px}
.row input[type=text],.row input[type=number],.row select{width:auto}
.sm{width:4.5em!important}
.md{width:13em!important}
[hidden]{display:none!important}
details{margin-top:6px}
summary{cursor:pointer;min-height:22px}
.sheets{display:flex;flex-wrap:wrap;gap:4px 16px}
.sum{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin-bottom:4px}
.hit{background:var(--yl);color:#111;font-size:22px;font-weight:700;padding:0 10px;line-height:1.3;white-space:nowrap}
.scroll{overflow:scroll;flex:1;min-height:0;border:1px solid var(--ln)}
.app{display:flex;flex-direction:column}
.split{display:flex;gap:0;flex:1;min-height:0}
.lp{flex:0 0 var(--lw,46%);min-width:0;display:flex;flex-direction:column}
.rp{flex:1;min-width:0;display:flex;flex-direction:column}
.rp .empty{padding:6px}
thead th{height:38px;box-sizing:border-box;vertical-align:bottom;white-space:nowrap}
tbody td{height:24px;box-sizing:border-box;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:22em;padding:2px 6px}
td.ar,th.ar{width:30px;padding:0 2px;text-align:center}
td.ar button{min-height:0;height:20px;width:26px;padding:0;font-weight:700;color:#e65100;border-color:#e65100}
td.ar button.on{background:#e65100;color:#fff}
td.ar button.in{background:#2e7d32;border-color:#2e7d32;color:#fff}
td.ar button.pend{background:#c8e6c9;border-color:#2e7d32;color:#1b5e20;border-style:dashed}
th.ar select{width:28px;min-height:0;height:22px;padding:0;font-size:11px;border-color:var(--ink);cursor:pointer}
th.ar select.f{background:#ffe082}
th .cf{float:right;border:0;background:transparent;padding:0 2px;min-height:0;height:16px;line-height:14px;font-size:10px;cursor:pointer;color:var(--mut)}
th .cf.on{background:#ffe082;color:#111;border-radius:2px}
tr[draggable=true]{cursor:grab}
tr.ex.over td{background:#bbdefb;outline:2px dashed #1565c0;outline-offset:-2px}
tr.ex td{background:repeating-linear-gradient(135deg,transparent 0 6px,var(--pl) 6px 12px)}
.sp{flex:0 0 7px;cursor:col-resize;background:var(--pl);border-left:1px solid var(--ln);border-right:1px solid var(--ln)}
.sp:hover{background:var(--ln)}
.solo .lp,.solo .sp,.solo .ar{display:none}
.kom{max-height:60vh;overflow:auto;border:1px solid var(--ln);padding:4px 6px}
.kom .yr{font-weight:700;margin:6px 0 2px;display:flex;gap:6px;align-items:center}
.kom .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.5em,1fr));gap:1px 8px}
.kom label{display:flex;gap:5px;align-items:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.kom label.on{font-weight:700}
.picks{display:grid;grid-template-columns:repeat(auto-fill,minmax(15em,1fr));gap:2px 12px}
.picks label{display:flex;gap:6px;align-items:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mapg{display:grid;grid-template-columns:9em minmax(0,1fr);gap:4px 8px;align-items:center}
.note{font-size:12px;color:var(--mut);margin:4px 0}
table{border-collapse:collapse;font-size:12px;width:max-content;min-width:100%}
th,td{border:1px solid var(--ln);padding:2px 6px;text-align:left;vertical-align:top}
td{white-space:pre-line;max-width:28em}
th{position:sticky;top:0;background:var(--pl);font-weight:700;z-index:1}
th small{display:block;font-weight:400;color:var(--mut)}
td.n{color:var(--mut);white-space:nowrap}
td.m{background:color-mix(in srgb,var(--yl) 35%,transparent)}
tr.grp td{background:var(--ink);color:var(--bg);font-weight:700}
tr.grp td span{font-weight:400;opacity:.8}
.empty{padding:0}
.msg{min-height:1.2em;font-size:12px}
.errs{color:var(--bad);font-size:12px;margin:0;padding-left:18px}
@media(max-width:860px){.top{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){.crit{grid-template-columns:4.5em minmax(0,1fr) 44px}.crit .v{grid-column:1/3}}
@media (prefers-reduced-motion:no-preference){.hit{transition:transform .2s}.hit.pop{transform:scale(1.08)}}
`;

const HTML = `<div class="app">
  <div class="tb">
    <button id="back">← Tabela detali</button>
    <button id="cond" class="pri">⚙ Warunki przeglądania</button>
    <button id="colsBtn" title="Które kolumny szczegółospisu pokazywać">☰ Kolumny</button>
    <button id="mapBtn" title="Które informacje ze szczegółospisu strzałka ← wpisuje do pozycji (zapis do bazy)">⇦ Zapis do bazy</button>
    <button id="pub" hidden title="Zapisuje obecne ustawienia (warunki, kolumny, zapis do bazy) jako wspólne – inne komputery przyjmą je przy otwarciu">📤 Ustaw dla wszystkich</button>
    <slot name="tools"></slot>
    <button id="resume" hidden></button>
    <button id="rescan" hidden title="Przeszukaj pliki jeszcze raz (pliki nie są trzymane w pamięci)">Przeszukaj ponownie</button>
    <button id="halt" hidden title="Zatrzymaj przeszukiwanie – zostają wyniki już znalezione">⏹ Zatrzymaj</button>
    <span class="status mut" id="status" role="status"></span>
  </div>
  <div class="tb">
    <span class="hit" id="hit">0</span>
    <button id="dbBtn" class="pri" hidden title="Okno bazy szczegółospisów: baza z wielu lat (folder zleceń, np. Z:\\zlecenia – zaznaczasz lata), aktualizacja, przeszukiwanie bazy, wybór folderu ze zleceniami (przeszukiwanie plików) i ostatnie przeszukanie">🗄 Baza szczegółospisów</button>
    <button id="komBtn" hidden title="Przeglądarka komisów: rok/nr po kolei, zaznaczone komisy są przeszukiwane">📁 Komisy</button>
    <label class="drop" id="drop" tabindex="0"><span>Albo upuść tutaj pojedyncze pliki Excel (także zapisane wyniki)</span>
      <input type="file" id="fi" accept=".xlsx,.xlsm,.xls,.xlsb,.ods" multiple hidden></label>
    <span id="sumtxt" class="mut"></span>
  </div>
  <div class="bar" id="bar" hidden><i id="barI"></i></div>
  <ul class="errs" id="errs"></ul>
  <div class="tb">
    <select id="zfilter" aria-label="Zlecenie"><option value="">Wszystkie zlecenia</option></select>
    <input type="text" id="q" placeholder="Zawęź, np. nr rysunku" style="max-width:20em">
    <button id="dl" hidden>Zapisz wyniki .xlsx</button>
    <button id="cfClear" hidden title="Usuwa filtry kolumn obu tabel (▾ w nagłówkach)">✕ Filtry kolumn</button>
    <span class="msg mut" id="msg"></span>
  </div>
  <div class="split" id="split"><div class="lp"><slot name="left"></slot></div><div class="sp" id="sp" title="Przeciągnij: szerokość tabeli pozycji (zapamiętywana)"></div><div class="rp" id="out"></div></div>

  <div class="ov" id="ov" hidden><div class="dlg" role="dialog" aria-label="Warunki przeglądania">
    <div class="dh"><b>Warunki przeglądania</b><button id="close" class="x" aria-label="Zamknij">✕</button></div>
    <div class="sec">Kolumny i wartości</div>
    <div id="crits"></div>
    <div class="tb">
      <button id="add">+ Warunek</button>
      <button id="addAny" title="Szuka ciągu znaków w każdej kolumnie wiersza (kolumna „*”); trafione komórki są podświetlone">+ We wszystkich kolumnach</button>
      <select id="logic"><option value="and">wszystkie warunki</option><option value="or">dowolny warunek</option></select>
      <label><input type="checkbox" id="ci" checked> bez wielkości liter</label>
      <button id="preset">Przywróć: ##PO + Do wykonania</button>
    </div>
    <div class="sec">Foldery <span class="dbnote" style="text-transform:none;font-weight:400">– tylko przy przeszukiwaniu folderu; baza 🗄 zawiera wszystkie wiersze wszystkich szczegółospisów (bez filtrów), a warunki powyżej działają na niej</span></div>
    <div class="tb" data-dirmode>
      <label>Folder w zleceniu od <input type="text" id="pref" class="sm" value="03"></label>
      <label>Nazwa pliku zawiera <input type="text" id="fname" class="md" value="" placeholder="dowolna"></label>
      <label><input type="checkbox" id="sub"> z podfolderami</label>
    </div>
    <div class="sec">Arkusz i kolumny</div>
    <div class="tb">
      <label>Nagłówek <input type="text" id="hdr" class="sm" value="2-4" inputmode="numeric"></label>
      <label>Dane od wiersza <input type="number" id="from" class="sm" value="5" min="1"></label>
      <label>Kolumny <select id="colmode"><option value="filled">niepuste w wynikach</option><option value="range">zakres</option><option value="all">wszystkie</option></select></label>
      <label id="rangeL" hidden>zakres <input type="text" id="range" class="sm" value="A-S"></label>
      <label><input type="checkbox" id="parent" checked> zespół nadrzędny (Lp.)</label>
    </div>
    <div class="tb" id="sheetRow" hidden><span>Arkusze:</span><div class="sheets" id="sheets"></div></div>
    <div class="df"><button id="ok" class="pri">OK</button></div>
  </div></div>

  <div class="ov" id="ovKom" hidden><div class="dlg" role="dialog" aria-label="Komisy">
    <div class="dh"><b>Komisy do przeszukania</b><button class="x" data-close aria-label="Zamknij">✕</button></div>
    <div class="tb"><input type="text" id="komQ" placeholder="Szukaj, np. 26/83" style="max-width:12em"><button id="komAll">Wszystkie</button><button id="komNone">Żaden</button><button id="komInv">Odwróć</button>
      <label>ostatnie <input type="number" id="komLastN" class="sm" value="20" min="1" style="width:5em"></label><button id="komLast">Zaznacz ostatnie</button><span class="note" id="komCnt"></span></div>
    <div class="kom" id="komList"></div>
    <div class="df" style="gap:6px"><button id="komAllOut" title="Wszystkie wiersze wszystkich szczegółospisów zaznaczonych komisów (np. całego roku – zaznacz rok) w jednym pliku Excel, bez warunków. Plik można potem wczytać tu jak zapisane wyniki.">📚 Zbiorczy szczegółospis zaznaczonych</button><span style="flex:1"></span><button data-close>Anuluj</button><button class="pri" id="komGo">Przeszukaj zaznaczone</button></div>
  </div></div>

  <div class="ov" id="ovCols" hidden><div class="dlg" role="dialog" aria-label="Kolumny">
    <div class="dh"><b>Kolumny szczegółospisu</b><button class="x" data-close aria-label="Zamknij">✕</button></div>
    <div class="tb"><button id="colsAll">Wszystkie</button><button id="colsNone">Żadna</button><span class="note">Lista obejmuje kolumny z obecnych wyników. Wybór jest zapamiętywany.</span></div>
    <div class="picks" id="colPicks"></div>
    <div class="df"><button class="pri" data-close>OK</button></div>
  </div></div>

  <div class="ov" id="ovMap" hidden><div class="dlg" role="dialog" aria-label="Zapis do bazy">
    <div class="dh"><b>Zapis do bazy – co strzałka ← wpisuje do pozycji</b><button class="x" data-close aria-label="Zamknij">✕</button></div>
    <p class="note">Dla każdego pola pozycji wybierz informację ze szczegółospisu. Po kliknięciu ← pozycja po lewej dostaje te wartości; potem można ją poprawić (szczegółospis zostaje bez zmian). Do bazy trafia pozycja po „Dodaj do listy”.</p>
    <div class="mapg" id="mapRows"></div>
    <div class="df" style="gap:6px"><button id="mapDef">Domyślne</button><button class="pri" data-close>OK</button></div>
  </div></div>
</div>`;

let libLoading = null;
/** SheetJS (window.XLSX) – skrypt z vendor/, raz na sesję programu. */
function loadXlsx() {
  if (window.XLSX) return Promise.resolve();
  if (!libLoading) libLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = () => res(); s.onerror = () => { libLoading = null; rej(new Error('Nie wczytano biblioteki Excela.')); };
    document.head.append(s);
  });
  return libLoading;
}

/** Montuje wyszukiwarkę w [host] (shadow DOM); [opts.onBack] – „← Tabela detali”. Zwraca funkcję sprzątającą (odświeżanie, nasłuch). */
export async function mountSzczegolospis(host, opts = {}) {
  const R = host.shadowRoot || host.attachShadow({ mode: 'open' });
  R.innerHTML = '<style>' + CSS + '</style>' + HTML;
  try { await loadXlsx(); } catch (e) { R.getElementById('status').textContent = e.message; }
  return run(R, opts);
}

function run(R, opts = {}) {

const $=id=>R.getElementById(id);
// uprawnienia (tabela uprawnień: Mistrz › „+ Dodaj detale” albo 🔎 Wyszukiwarka › Szczegółospisy): base – okno bazy, edit – aktualizacja i ustawienia bazy,
// folder – „Wybierz folder ze zleceniami”, export – „Zapisz wyniki .xlsx”
const ACC={base:true,edit:true,folder:true,export:true,...(opts.access||{})};
// tryb samodzielny (moduł 🔎 Wyszukiwarka): bez tabeli pozycji (Lista detali), strzałek ←, „← Tabela detali” i „Zapis do bazy”
if(opts.standalone){$('split').classList.add('solo');$('back').hidden=true;$('mapBtn').hidden=true}
// okno „Warunki przeglądania” (warunki, foldery, arkusz i kolumny) i powrót do tabeli detali
const ov=R.getElementById('ov'),closeOv=()=>{ov.hidden=true};
R.getElementById('cond').onclick=()=>{ov.hidden=false};
R.getElementById('close').onclick=closeOv;R.getElementById('ok').onclick=closeOv;
ov.addEventListener('mousedown',e=>{if(e.target===ov)closeOv()});
R.getElementById('back').onclick=()=>{closeOv();opts.onBack&&opts.onBack()};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const OPS=[['contains','zawiera'],['eq','równa się'],['starts','zaczyna się od'],['ncontains','nie zawiera'],['filled','niepusta'],['blank','pusta']];
const PRESET=[{col:'Q',op:'contains',val:'##PO'},{col:'S',op:'eq',val:'Do wykonania'}];
const KEY='excel-filtr-v3';
const XL=/\.(xlsx|xlsm|xls|xlsb|ods)$/i;
const nrm=s=>String(s).normalize('NFC').toLowerCase();

// Przeszukiwanie partiami: pliki czytane po kilka, z każdego zostają tylko pasujące wiersze (arkusze nie są trzymane w pamięci),
// wyniki dopisywane do tabeli po każdej partii; bez stałego powiązania z plikami (bez automatycznego odświeżania).
// src – skąd czytać: { kind:'dir', root } (folder) albo { kind:'files', list:[{ f, path }] } (pojedyncze pliki, także zapisane wyniki)
let src=null,found=null,gen=0,busy=false;
let result=null,dl=null,root=null;
const BATCH=12;

// ustawienia: warunki, foldery, arkusz, kolumny pokazywane (hide) i zapis do bazy (map) – zapamiętywane na tym komputerze;
// GOD może je ustawić dla wszystkich (opts.shared – mp_meta/spec), inne komputery przyjmują nowsze ustawienia wspólne przy otwarciu
let crits=PRESET.map(c=>({...c})),hide=new Set(),map={...DEFAULT_MAP};
const IN={logic:'value',ci:'checked',pref:'value',fname:'value',sub:'checked',hdr:'value',from:'value',colmode:'value',range:'value',parent:'checked'};
function getCfg(){const c={crits,hide:[...hide],map};for(const [k,p] of Object.entries(IN))c[k]=$(k)[p];return cleanCfg(c)}
function applyCfg(raw){
  const c=cleanCfg(raw);
  if(c.crits&&c.crits.length)crits=c.crits;
  for(const [k,p] of Object.entries(IN))if(c[k]!==undefined)$(k)[p]=c[k];
  if(c.hide)hide=new Set(c.hide);
  if(c.map)map=c.map;
  $('rangeL').hidden=$('colmode').value!=='range';
}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(getCfg()))}catch(e){}};
try{applyCfg(JSON.parse(localStorage.getItem(KEY))||{crits:JSON.parse(localStorage.getItem('excel-filtr-v2'))?.crits})}catch(e){}
const SEEN='szs-shared-at';
const sharedReady=opts.shared?opts.shared.load().then(sh=>{
  if(!takeShared(sh,localStorage.getItem(SEEN)))return;
  applyCfg(sh.cfg);try{localStorage.setItem(SEEN,String(sh.at))}catch(e){}
  save();drawCrits();run();
  $('msg').textContent='Przyjęto ustawienia wspólne'+(sh.by?' ('+sh.by+')':'')+'.';
}).catch(()=>{}):Promise.resolve();
if(opts.shared&&opts.shared.canPublish){
  $('pub').hidden=false;
  $('pub').onclick=async()=>{
    try{const at=await opts.shared.save(getCfg());try{localStorage.setItem(SEEN,String(at))}catch(e){}$('msg').textContent='Ustawienia zapisane dla wszystkich – inne komputery przyjmą je przy otwarciu.'}
    catch(e){$('msg').textContent='Nie zapisano ustawień wspólnych: '+(e.message||e)}
  };
}

// ---------- criteria UI ----------
function drawCrits(){
  $('crits').innerHTML=crits.map((c,i)=>`<div class="crit" data-i="${i}">
    <input type="text" aria-label="Kolumna" data-k="col" value="${esc(c.col)}" placeholder="Kol." title="Litera kolumny (np. Q) albo * – wszystkie kolumny">
    <select aria-label="Warunek" data-k="op">${OPS.map(([v,t])=>`<option value="${v}"${v===c.op?' selected':''}>${t}</option>`).join('')}</select>
    <input class="v" type="text" aria-label="Wartość" data-k="val" value="${esc(c.val)}" placeholder="tekst"${c.op==='filled'||c.op==='blank'?' disabled':''}>
    <button class="x" aria-label="Usuń warunek" data-del="${i}">✕</button></div>`).join('');
}
$('crits').addEventListener('input',e=>{
  const k=e.target.dataset.k;if(!k)return;
  const i=+e.target.closest('.crit').dataset.i;
  crits[i][k]=k==='col'?e.target.value.toUpperCase().trim():e.target.value;
  if(k==='op')drawCrits();
  save();run();
});
$('crits').addEventListener('click',e=>{
  const d=e.target.dataset.del;if(d===undefined)return;
  crits.splice(+d,1);if(!crits.length)crits.push({col:'',op:'contains',val:''});
  save();drawCrits();run();
});
$('add').onclick=()=>{crits.push({col:'',op:'contains',val:''});save();drawCrits();$('crits').lastElementChild.querySelector('input').focus()};
// warunek we wszystkich kolumnach (kolumna „*”): ciąg znaków w dowolnej komórce wiersza
$('addAny').onclick=()=>{crits.push({col:'*',op:'contains',val:''});save();drawCrits();$('crits').lastElementChild.querySelector('input.v').focus()};
$('preset').onclick=()=>{crits=PRESET.map(c=>({...c}));save();drawCrits();run()};
['logic','ci','hdr','from','range','parent'].forEach(id=>$(id).addEventListener('input',()=>{save();run()}));
$('colmode').addEventListener('input',()=>{$('rangeL').hidden=$('colmode').value!=='range';save();run()});
let qT=null;$('q').addEventListener('input',()=>{clearTimeout(qT);qT=setTimeout(()=>{limit=PAGE;render()},250)});
$('zfilter').addEventListener('input',()=>{limit=PAGE;render()});
$('sheets').addEventListener('input',run);
['pref','fname','sub'].forEach(id=>$(id).addEventListener('change',()=>{save();run()}));

// ---------- okna: Kolumny i Zapis do bazy ----------
const SPECIAL_COLS=[['@zlec','Zlecenie'],['@sheet','Arkusz'],['@row','Wiersz'],['@parent','Zespół nadrzędny']];
for(const id of ['ovCols','ovMap','ovKom']){const o=$(id);o.addEventListener('mousedown',e=>{if(e.target===o)o.hidden=true});o.addEventListener('click',e=>{if(e.target.closest('[data-close]'))o.hidden=true})}
const resultCols=()=>result&&result.cols&&result.cols.length?result.cols:Array.from({length:19},(_,i)=>i);
function drawColPicks(){
  const items=[...SPECIAL_COLS,...resultCols().map(i=>[colName(i),colName(i)+(result&&result.headers[i]?' – '+result.headers[i]:'')])];
  $('colPicks').innerHTML=items.map(([k,t])=>`<label title="${esc(t)}"><input type="checkbox" data-col="${esc(k)}"${hide.has(k)?'':' checked'}> ${esc(t)}</label>`).join('');
}
$('colsBtn').onclick=()=>{drawColPicks();$('ovCols').hidden=false};
$('colPicks').addEventListener('change',e=>{const k=e.target.dataset.col;if(!k)return;e.target.checked?hide.delete(k):hide.add(k);save();render()});
$('colsAll').onclick=()=>{hide.clear();save();drawColPicks();render()};
$('colsNone').onclick=()=>{for(const [k] of SPECIAL_COLS)hide.add(k);for(const i of resultCols())hide.add(colName(i));save();drawColPicks();render()};
function drawMap(){
  const opt=(v,t,cur)=>`<option value="${esc(v)}"${v===cur?' selected':''}>${esc(t)}</option>`;
  const letters=resultCols().map(i=>[colName(i),'Kolumna '+colName(i)+(result&&result.headers[i]?' – '+result.headers[i]:'')]);
  $('mapRows').innerHTML=SPEC_FIELDS.map(f=>{
    const cur=map[f]||'',all=[['','— puste (do wpisania) —'],...SPECIAL_SOURCES,...letters];
    if(cur&&!all.some(([v])=>v===cur))all.push([cur,'Kolumna '+cur]);
    return `<label for="map_${f}">${esc(FIELD_LABELS[f]||f)}</label><select id="map_${f}" data-f="${f}">${all.map(([v,t])=>opt(v,t,cur)).join('')}</select>`;
  }).join('');
}
$('mapBtn').onclick=()=>{drawMap();$('ovMap').hidden=false};
$('mapRows').addEventListener('change',e=>{const f=e.target.dataset.f;if(!f)return;map={...map,[f]:e.target.value};map=cleanCfg({map}).map;save()});
$('mapDef').onclick=()=>{map={...DEFAULT_MAP};save();drawMap()};

// ---------- parsing ----------
function parseFile(buf){
  const wb=XLSX.read(buf,{type:'array',cellDates:true,cellFormula:false,cellHTML:false,cellStyles:false,bookVBA:false});
  return wb.SheetNames.map(n=>{const ws=wb.Sheets[n];return {name:n,aoa:ws['!ref']?XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:'',blankrows:true}):[]}});
}
const pause=()=>new Promise(r=>setTimeout(r,0));
function progress(done,total){$('bar').hidden=!total||done>=total;$('barI').style.width=(total?done/total*100:0)+'%'}

// ---------- folder mode (File System Access API) ----------
const canFS=!!window.showDirectoryPicker;
async function* walk(dir,path,depth,max){
  for await(const [name,h] of dir.entries()){
    if(h.kind==='directory'){if(depth<max)yield* walk(h,path+'/'+name,depth+1,max)}
    else yield {name,h,path:path+'/'+name};
  }
}
function wantFile(name){
  if(name.startsWith('~$')||!XL.test(name))return false;
  const f=nrm($('fname').value.trim());
  return !f||nrm(name).includes(f);
}
const isSpec=n=>{const p=nrm($('pref').value.trim());return !!p&&nrm(n).startsWith(p)};
// Fixed layout: [folder z latami >] ROK > ZLECENIE > "03. Szczegółospis" > pliki.
// Only these folders are ever opened: the chosen folder, (years), each order's own list
// of folders, and its "03…" folder. Nothing else inside an order is entered.
async function dirs(dir){const a=[];for await(const [n,h] of dir.entries())if(h.kind==='directory')a.push([n,h]);return a.sort((x,y)=>x[0].localeCompare(y[0],'pl',{numeric:true}))}
const hasYear=n=>/(^|\D)(19|20)\d\d(\D|$)/.test(n);
async function listFolder(){
  const out=[],miss=[],max=$('sub').checked?3:1;
  const take=async(dir,path,zlec)=>{for await(const f of walk(dir,path,1,max))if(wantFile(f.name))out.push({...f,zlec})};
  // chosen folder is itself "03. Szczegółospis"
  if(isSpec(root.name)||!$('pref').value.trim()){await take(root,root.name,root.name);return {out,miss,orders:1}}
  const kids=await dirs(root);
  // chosen folder is one order
  const own=kids.filter(([n])=>isSpec(n));
  if(own.length){for(const [n,h] of own)await take(h,root.name+'/'+n,root.name);return {out,miss,orders:1}}
  let orders=await ordersOf(kids);
  lastOrders={root,orders};
  // przeglądarka komisów: tylko zaznaczone (brak wyboru = wszystkie)
  const sel=komSel();if(sel)orders=orders.filter(([n])=>sel.has(n));
  let done=0;
  await pool(orders,6,async([n,h,path])=>{
    const spec=(await dirs(h)).filter(([d])=>isSpec(d));
    if(!spec.length)miss.push(n);
    for(const [d,dh] of spec)await take(dh,path+'/'+d,n);
    $('status').textContent=`Zlecenie ${++done} z ${orders.length}: ${n}`;
  });
  return {out,miss,orders:orders.length};
}
// chosen folder holds years -> orders are one level lower; otherwise its subfolders are the orders
async function ordersOf(kids){
  let orders=kids.map(([n,h])=>[n,h,root.name+'/'+n]);
  if(!hasYear(root.name)&&kids.length&&kids.filter(([n])=>hasYear(n)).length>=kids.length/2){
    orders=[];
    for(const [y,yh] of kids){$('status').textContent='Otwieram '+y;for(const [n,h] of await dirs(yh))orders.push([n,h,root.name+'/'+y+'/'+n])}
  }
  return orders;
}
// ---------- przeglądarka komisów: rok/nr po kolei (litery z przodu nazwy bez znaczenia), zaznaczone – przeszukiwane ----------
let lastOrders=null,komDraft=null;
const komKey=()=>'szs-kom:'+(root?root.name:'');
function komSel(){try{const v=JSON.parse(localStorage.getItem(komKey()));return Array.isArray(v)?new Set(v):null}catch(e){return null}}
function komPaint(){const sel=komSel(),n=lastOrders&&lastOrders.root===root?lastOrders.orders.length:0;
  $('komBtn').hidden=!root;$('komBtn').textContent='📁 Komisy'+(sel?` (${n?[...sel].filter(x=>lastOrders.orders.some(([o])=>o===x)).length:sel.size} z ${n||'?'})`:n?` (wszystkie ${n})`:'')}
// lista zleceń folderu (bez otwierania folderów „03…”); null – wybrany folder to jedno zlecenie albo sam szczegółospis
async function listOrders(){
  if(!root)return null;
  if(lastOrders&&lastOrders.root===root)return lastOrders.orders;
  if(isSpec(root.name)||!$('pref').value.trim())return null;
  const kids=await dirs(root);if(kids.some(([n])=>isSpec(n)))return null;
  const orders=await ordersOf(kids);lastOrders={root,orders};return orders;
}
function komDraw(){
  const all=komisList(lastOrders.orders.map(([n])=>n)),q=$('komQ').value.trim().toLowerCase();
  const vis=q?all.filter(x=>x.komis.toLowerCase().includes(q)||String(x.name).toLowerCase().includes(q)):all;
  const by=new Map();for(const x of vis){const k=x.y===null?'inne':'20'+String(x.y).padStart(2,'0');if(!by.has(k))by.set(k,[]);by.get(k).push(x)}
  $('komList').innerHTML=[...by].map(([y,xs])=>`<div class="yr"><label><input type="checkbox" data-yr="${esc(y)}"${xs.every(x=>komDraft.has(x.name))?' checked':''}> ${esc(y)}</label><span class="note">${xs.filter(x=>komDraft.has(x.name)).length} z ${xs.length}</span></div>`+
    `<div class="g">${xs.map(x=>`<label title="${esc(x.name)}"${komDraft.has(x.name)?' class="on"':''}><input type="checkbox" data-kom="${esc(x.name)}"${komDraft.has(x.name)?' checked':''}> ${esc(x.komis)}</label>`).join('')}</div>`).join('')||'<p class="note">Brak komisów.</p>';
  $('komCnt').textContent=`zaznaczone: ${komDraft.size} z ${all.length}`;
  $('komList')._vis=vis;
}
async function openKom(){
  $('status').textContent='Czytam listę komisów…';
  let orders=null;try{orders=await listOrders()}catch(e){}
  $('status').textContent='';
  if(!orders){$('status').textContent='Wybrany folder to jedno zlecenie – przeglądarka komisów niepotrzebna.';return false}
  const sel=komSel();komDraft=new Set(sel?[...sel]:orders.map(([n])=>n));
  $('komQ').value='';komDraw();komPaint();$('ovKom').hidden=false;$('komQ').focus();return true;
}
$('komBtn').onclick=openKom;
$('komQ').addEventListener('input',komDraw);
$('komList').addEventListener('change',e=>{const t=e.target,k=t.dataset.kom,y=t.dataset.yr;
  if(k!==undefined)t.checked?komDraft.add(k):komDraft.delete(k);
  if(y!==undefined)for(const x of $('komList')._vis.filter(x=>(x.y===null?'inne':'20'+String(x.y).padStart(2,'0'))===y))t.checked?komDraft.add(x.name):komDraft.delete(x.name);
  komDraw()});
$('komAll').onclick=()=>{for(const x of $('komList')._vis)komDraft.add(x.name);komDraw()};
$('komNone').onclick=()=>{for(const x of $('komList')._vis)komDraft.delete(x.name);komDraw()};
$('komInv').onclick=()=>{for(const x of $('komList')._vis)komDraft.has(x.name)?komDraft.delete(x.name):komDraft.add(x.name);komDraw()};
$('komLast').onclick=()=>{const v=$('komList')._vis,n=Math.max(1,+$('komLastN').value||20);komDraft=new Set(v.filter(x=>x.y!==null).slice(-n).map(x=>x.name));komDraw()};
$('komGo').onclick=()=>{
  if(!komDraft.size){$('komCnt').textContent='Zaznacz co najmniej jeden komis.';return}
  const all=lastOrders.orders.length===komDraft.size;
  try{all?localStorage.removeItem(komKey()):localStorage.setItem(komKey(),JSON.stringify([...komDraft]))}catch(e){}
  $('ovKom').hidden=true;komPaint();src={kind:'dir',root};setMode('dir');dbPaint();search();
};
// ---------- zbiorczy szczegółospis: wszystkie wiersze szczegółospisów zaznaczonych komisów (np. całego roku) w jednym pliku ----------
// Format jak zapisane wyniki (Zlecenie, Plik, Arkusz, Wiersz, Zespół nadrzędny, Komis, kolumny A…) – plik da się wczytać z powrotem.
// Pliki czytane partiami i od razu zwalniane; w pamięci zostają tylko wiersze.
$('komAllOut').onclick=async()=>{
  if(!komDraft.size){$('komCnt').textContent='Zaznacz komisy (np. cały rok – pole przy roku).';return}
  const pick=new Set(komDraft),kl=new Map(komisList([...pick]).map(x=>[x.name,x]));
  const orders=lastOrders.orders.filter(([n])=>pick.has(n)).sort((a,b)=>komisCmp(a[0],b[0]));
  $('ovKom').hidden=true;
  const my=++gen;busy=true;$('halt').hidden=false;$('rescan').hidden=true;
  const live=()=>my===gen,errs=[],miss=[],files=[],max=$('sub').checked?3:1;
  try{
    if(await root.queryPermission({mode:'read'})!=='granted'){showResume();return}
    let k=0;
    for(const [n,h,path] of orders){
      if(!live())return;
      $('status').textContent=`Zbiorczy: szukam plików – zlecenie ${++k} z ${orders.length}: ${n}`;
      const spec=(await dirs(h)).filter(([d])=>isSpec(d));if(!spec.length)miss.push(n);
      for(const [d,dh] of spec)for await(const f of walk(dh,path+'/'+d,1,max))if(wantFile(f.name))files.push({...f,zlec:n});
    }
    const from=Math.max(1,+$('from').value||1),hdrRows=parseRows($('hdr').value),headers={},rows=[];let maxC=0,skipped=0;
    for(let b=0;b<files.length;b+=BATCH){
      const part=files.slice(b,b+BATCH),outs=new Array(part.length);
      await pool(part.map((x,i)=>[x,i]),3,async([x,i])=>{
        try{
          const sheets=parseFile(await (await x.h.getFile()).arrayBuffer());if(!live())return;
          if(sheets.length&&resultsFromAoa(sheets[0].aoa)){skipped++;return}   // plik zapisanych wyników – nie dublujemy wierszy
          const o=[],kom=(kl.get(x.zlec)||{}).komis||x.zlec;
          for(const sh of sheets){
            const aoa=sh.aoa;let any=false;
            for(let r=from-1;r<aoa.length;r++){
              const cells=aoa[r]||[];if(!cells.some(v=>String(v??'').trim()!==''))continue;
              any=true;maxC=Math.max(maxC,cells.length);
              o.push([x.zlec,x.path,sh.name,r+1,findParent(aoa,r,from),kom,...cells]);
            }
            if(any)[...hdrRows].reverse().forEach(hr=>(aoa[hr-1]||[]).forEach((v,j)=>{v=String(v).trim().replace(/\s+/g,' ');if(v&&!headers[j])headers[j]=v}));
          }
          outs[i]=o;
        }catch(e){errs.push(x.path+': '+(e.name==='NotReadableError'?'plik zablokowany lub niedostępny':'nie udało się odczytać'))}
        await pause();
      });
      if(!live())return;
      for(const o of outs)if(o)for(const r of o)rows.push(r);
      progress(Math.min(files.length,b+BATCH),files.length);
      $('status').textContent=`Zbiorczy: przeczytano ${Math.min(files.length,b+BATCH)} z ${files.length} ${pl(files.length,'pliku','plików','plików')} · wierszy: ${rows.length}`;
    }
    if(!rows.length){$('status').textContent='Zbiorczy: brak wierszy w szczegółospisach zaznaczonych komisów.';return}
    const head=['Zlecenie','Plik','Arkusz','Wiersz','Zespół nadrzędny','Komis',...Array.from({length:maxC},(_,i)=>colName(i)+(headers[i]?' – '+headers[i]:''))];
    const years=[...new Set(orders.map(([n])=>(kl.get(n)||{}).y).filter(y=>y!=null))];
    const d=new Date(),p2=v=>String(v).padStart(2,'0');
    const name=`szczegolospis_${years.length===1?'rok_20'+p2(years[0]):orders.length+'_komisow'}_${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}.xlsx`;
    $('status').textContent=`Zbiorczy: zapisuję ${rows.length} ${pl(rows.length,'wiersz','wiersze','wierszy')}…`;await pause();
    const wb=XLSX.utils.book_new(),PER=1000000;   // limit Excela ~1 048 576 wierszy na arkusz – dłuższe dane w kolejnych arkuszach
    for(let i=0,s=1;i<rows.length;i+=PER,s++){
      const ws=XLSX.utils.aoa_to_sheet([head,...rows.slice(i,i+PER)]);
      ws['!cols']=head.map((h,j)=>({wch:j===1?40:j<6?12:20}));
      XLSX.utils.book_append_sheet(wb,ws,rows.length>PER?'Szczegółospis '+s:'Szczegółospis');
    }
    await saveBook(wb,name);
    $('status').innerHTML=`<b>Zbiorczy szczegółospis</b>: ${orders.length} ${pl(orders.length,'komis','komisy','komisów')}, ${files.length} ${pl(files.length,'plik','pliki','plików')}, ${rows.length} ${pl(rows.length,'wiersz','wiersze','wierszy')} → ${esc(name)}`+
      (skipped?` · pominięte pliki zapisanych wyników: ${skipped}`:'')+
      (miss.length?`<br><span class="mut">${miss.length} ${pl(miss.length,'komis','komisy','komisów')} bez folderu „${esc($('pref').value)}…”: ${esc(miss.slice(0,15).join(', '))}${miss.length>15?' …':''}</span>`:'');
  }catch(e){if(live())$('status').textContent='Zbiorczy: nie udało się – '+(e.message||e.name)}
  finally{if(live()){busy=false;progress(0,0);$('halt').hidden=true;$('rescan').hidden=!src;
    $('errs').innerHTML=errs.slice(0,10).map(t=>`<li>${esc(t)}</li>`).join('')+(errs.length>10?`<li>… i ${errs.length-10} więcej</li>`:'')}}
};
async function pool(items,k,fn){let i=0;await Promise.all(Array.from({length:Math.min(k,items.length)},async()=>{while(i<items.length)await fn(items[i++])}))}
// jeden plik: wiersze spełniające warunki (z zespołem nadrzędnym i trafionymi kolumnami), nagłówki, nazwy arkuszy; albo plik zapisanych wyników
function searchFile(file,sheets,c){
  const res=sheets.length?resultsFromAoa(sheets[0].aoa):null;
  if(res){
    // zapisane wyniki: warunki działają na literach kolumn ORYGINAŁU (komórki stoją w swoich kolumnach, np. Q, S – nie w kolumnach pliku wyników);
    // warunek na kolumnę, której nie ma w pliku, jest pomijany (c.skip)
    const have=new Set(res.cols),act=c.act.filter(k=>k.i===ANY||have.has(k.i));
    c.act.filter(k=>k.i!==ANY&&!have.has(k.i)).forEach(k=>c.skip.add(k.col));
    const rows=[];
    for(const x of res.rows){
      if(c.off.has(x.sheet))continue;
      const r2=act.map(k=>testCrit(k,x.cells,c.ci));
      if(act.length&&!(c.and?r2.every(t=>t.ok):r2.some(t=>t.ok)))continue;
      rows.push({f:{key:'wyniki:'+x.path,zlec:x.zlec,path:x.path,name:x.path.split(/[\\/]/).pop()||file.name},sheet:x.sheet,r:x.r,cells:x.cells,parent:x.parent,hit:new Set(r2.flatMap(t=>t.ok?t.hit:[]))});
    }
    return {restored:true,cols:res.cols,headers:res.headers,sheets:[...new Set(res.rows.map(x=>x.sheet))],rows};
  }
  const f={key:file.path,zlec:file.zlec,path:file.path,name:file.name},rows=[],headers={};
  if(c.act.length)for(const sh of sheets){
    if(c.off.has(sh.name))continue;
    const aoa=sh.aoa,before=rows.length;
    for(let r=c.from-1;r<aoa.length;r++){
      const cells=aoa[r]||[];
      const res2=c.act.map(k=>testCrit(k,cells,c.ci));
      if(c.and?res2.every(t=>t.ok):res2.some(t=>t.ok))
        rows.push({f,sheet:sh.name,r:r+1,cells,parent:findParent(aoa,r,c.from),hit:new Set(res2.flatMap(t=>t.ok?t.hit:[]))});
    }
    if(rows.length>before)[...c.hdrRows].reverse().forEach(hr=>(aoa[hr-1]||[]).forEach((v,i)=>{v=String(v).trim().replace(/\s+/g,' ');if(!v||headers[i])return;headers[i]=v}));
  }
  return {rows,headers,sheets:sheets.map(s=>s.name)};
}
function critsNow(){
  return {ci:$('ci').checked,and:$('logic').value==='and',
    act:crits.map(c=>({...c,i:colIdx(c.col)})).filter(c=>(c.i>=0||c.i===ANY)&&(c.op==='filled'||c.op==='blank'||String(c.val).trim()!=='')),
    hdrRows:parseRows($('hdr').value),from:Math.max(1,+$('from').value||1),
    off:new Set([...R.querySelectorAll('[data-sheet]')].filter(x=>!x.checked).map(x=>x.dataset.sheet)),skip:new Set()};
}
// przeszukanie od nowa (folder albo pojedyncze pliki), partiami po BATCH plików; nowsze wywołanie przerywa starsze
async function search(){
  const my=++gen;
  if(!src||!window.XLSX){found=null;busy=false;$('halt').hidden=true;publish();return}
  if(src.kind==='dir'&&await src.root.queryPermission({mode:'read'})!=='granted'){if(my===gen)showResume();return}
  if(my!==gen)return;
  const c=critsNow(),errs=[];
  limit=PAGE;
  found={rows:[],headers:{},rcols:new Set(),sheets:new Set(),maxC:0,files:0,total:0,restored:[],miss:null,noCrit:!c.act.length,c};
  busy=true;$('halt').hidden=false;$('rescan').hidden=true;
  const live=()=>my===gen;
  try{
    let list;
    if(src.kind==='dir'){
      $('status').textContent='Szukam szczegółospisów w '+src.root.name+'…';
      const L=await listFolder();if(!live())return;
      found.miss=L;list=L.out.map(x=>({get:()=>x.h.getFile(),path:x.path,name:x.name,zlec:x.zlec}));
    }else if(src.kind==='db'){
      $('status').textContent='Wczytuję bazę szczegółospisów…';
      const db=await loadDb();if(!live())return;
      const L=dbSearchList(db,src.years);
      found.miss={miss:L.miss,orders:L.orders,db:true};list=L.list;
    }else list=src.list.map(({f,path})=>({get:async()=>f,path,name:f.name,zlec:orderOf(path)}));
    list.sort((a,b)=>komisCmp(a.zlec,b.zlec)||a.path.localeCompare(b.path,'pl',{numeric:true}));   // rok/nr po kolei, jak w przeglądarce komisów
    found.total=list.length;publish();
    for(let b=0;b<list.length;b+=BATCH){
      const part=list.slice(b,b+BATCH),outs=new Array(part.length);
      await pool(part.map((x,k)=>[x,k]),3,async([x,k])=>{
        try{if(x.sheets){outs[k]=searchFile(x,x.sheets,c)}else{const file=await x.get();if(!live())return;outs[k]=searchFile(x,parseFile(await file.arrayBuffer()),c)}}
        catch(e){errs.push(x.path+': '+(e.name==='NotReadableError'?'plik zablokowany lub niedostępny':'nie udało się odczytać'))}
        await pause();
      });
      if(!live())return;
      for(const o of outs){if(!o)continue;
        for(const x of o.rows){found.rows.push(x);found.maxC=Math.max(found.maxC,x.cells.length)}
        for(const i in o.headers)if(!found.headers[i])found.headers[i]=o.headers[i];
        o.sheets.forEach(n=>found.sheets.add(n));
        if(o.restored){o.cols.forEach(i=>found.rcols.add(i));found.restored.push(o)}
      }
      if(found.restored.length)found.rows.sort((a,b)=>komisCmp(a.f.zlec,b.f.zlec));   // zapisane wyniki też rok/nr po kolei (sortowanie stabilne)
      found.files=Math.min(list.length,b+BATCH);
      progress(found.files,list.length);
      $('status').textContent=`Przeszukano ${found.files} z ${list.length} ${pl(list.length,'pliku','plików','plików')} · znalezione: ${found.rows.length}`;
      publish(found.files<list.length);
    }
  }catch(e){
    if(live())$('status').textContent='Nie udało się przeczytać: '+(e.message||e.name);
  }finally{
    if(live()){
      busy=false;progress(0,0);$('halt').hidden=true;$('rescan').hidden=!src;
      $('errs').innerHTML=errs.slice(0,10).map(t=>`<li>${esc(t)}</li>`).join('')+(errs.length>10?`<li>… i ${errs.length-10} więcej</li>`:'');
      if(found&&found.total!==undefined&&!/^Nie udało/.test($('status').textContent))doneStatus();
      sheetsUI();publish();
    }
  }
}
let lastSum='';   // podsumowanie ostatniego przeszukania (HTML) – w oknie „🗄 Baza szczegółospisów”, nie w pasku
function doneStatus(){
  komPaint();
  const F=found,zl=new Set(F.rows.map(x=>x.f.zlec)).size,t=new Date().toLocaleTimeString('pl-PL');
  const name=src&&src.kind==='dir'?`<b>${esc(src.root.name)}</b>: `:src&&src.kind==='db'?`<b>Baza</b> (${esc((src.years||[]).join(', ')||'wszystkie lata')}): `:'';
  const nr=F.restored.reduce((a,o)=>a+o.rows.length,0),sk=F.c?[...F.c.skip]:[];
  lastSum=`${name}${F.files} z ${F.total} ${pl(F.total,'pliku','plików','plików')} przeszukane · ${F.rows.length} ${pl(F.rows.length,'wiersz','wiersze','wierszy')} z ${zl} ${pl(zl,'zlecenia','zleceń','zleceń')}`+
    (nr?` · z zapisanych wyników: ${nr}`:'')+` · ${t}`+
    (sk.length?`<br><span class="mut">Zapisane wyniki nie mają kolumn ${esc(sk.join(', '))} – te warunki pominięto przy nich.</span>`:'');
  const L=F.miss;
  if(L&&L.miss.length)lastSum+=`<br><span class="mut">${L.miss.length} z ${L.orders} ${pl(L.orders,'zlecenia','zleceń','zleceń')} bez folderu „${esc(L.db?'3.':$('pref').value)}…”${L.db?' (brak danych)':''}: ${esc(L.miss.slice(0,15).join(', '))}${L.miss.length>15?' …':''}</span>`;
  // w pasku tylko wskazówka, gdy nic nie znaleziono (pełne podsumowanie – okno bazy)
  const hint=L&&L.db&&!F.total?'W bazie nie ma szczegółospisów z tych lat – zaznacz lata i kliknij „Aktualizuj bazę” (🗄 Baza szczegółospisów).'
    :L&&!F.total?`Nie znaleziono plików. Sprawdź, czy w zleceniach jest folder zaczynający się od „${esc($('pref').value)}” i czy pasuje fragment nazwy pliku.`:'';
  if(hint)lastSum+='<br>'+hint;
  $('status').innerHTML=hint;
}
$('halt').onclick=()=>{if(!busy)return;gen++;busy=false;progress(0,0);$('halt').hidden=true;$('rescan').hidden=!src;
  if(found)$('status').textContent=`Zatrzymano: przeszukano ${found.files} z ${found.total} plików · znalezione: ${found.rows.length}.`;sheetsUI();publish()};

// remember folder between visits (IndexedDB)
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open('excel-filtr',1);r.onupgradeneeded=()=>r.result.createObjectStore('h');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function putRoot(h){try{const d=await idb();d.transaction('h','readwrite').objectStore('h').put(h,'root')}catch(e){}}
async function getRoot(){try{const d=await idb();return await new Promise(r=>{const q=d.transaction('h').objectStore('h').get('root');q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)})}catch(e){return null}}
function showResume(){$('resume').hidden=false;$('resume').textContent='Wznów dostęp: '+root.name;$('status').textContent='Kliknij „Wznów dostęp”, aby przeglądarka znów pozwoliła czytać folder '+root.name+'.'}

const pickFolder=async()=>{
  if(!canFS){$('status').textContent='Ten program nie obsługuje odczytu folderów.';return}
  try{
    root=await window.showDirectoryPicker({id:'szczegolospisy',mode:'read'});
  }catch(e){
    if(e.name==='AbortError')return;
    $('status').textContent='Nie udało się otworzyć folderu: '+(e.message||e);return;
  }
  lastOrders=null;putRoot(root);komPaint();setMode('dir');
  if(!(await openKom())){src={kind:'dir',root};dbPaint();search()}   // najpierw wybór komisów, przeszukanie po „Przeszukaj zaznaczone”
};
// baza szczegółospisów (kilka lat naraz): okno bazy, „Przeszukaj bazę” – warunki działają na wierszach z bazy zamiast na plikach
// Tryb pracy zapamiętany (szs-src): 'db' – baza (domyślnie, gdy jest plik bazy), 'dir' – folder. Baza zawiera WSZYSTKIE wiersze szczegółospisów
// (tworzona bez filtrów) – warunki, kolumny i filtry tego okna działają dopiero na wierszach z bazy.
const SRCK='szs-src',srcMode=()=>{try{return localStorage.getItem(SRCK)||''}catch(e){return ''}},setMode=v=>{try{localStorage.setItem(SRCK,v)}catch(e){}};
function dbPaint(){const on=src&&src.kind==='db';$('dbBtn').classList.toggle('pri',!!on);const ys=on?(src.years||[]):[];$('dbBtn').textContent=on?'🗄 Baza: '+(!ys.length?'wszystkie lata':ys.length>2?ys.length+' foldery':ys.join(', ')):src&&src.kind==='dir'?'🗄 Baza · 📁 '+src.root.name:'🗄 Baza szczegółospisów';$('dbBtn').title=on?'Przeszukiwana baza: '+(ys.join(', ')||'wszystkie lata')+' – kliknij: okno bazy (lata, aktualizacja)':$('dbBtn').title;
  R.querySelectorAll('[data-dirmode]').forEach(x=>x.classList.toggle('off',!!on))}
const useDb=years=>{src={kind:'db',years};setMode('db');dbPaint();search()};
if(ACC.base&&(specDbAvailable()||(canFS&&ACC.folder))){$('dbBtn').hidden=false;$('dbBtn').onclick=()=>openSpecDbDialog({onSearch:useDb,canEdit:ACC.edit,
  folder:canFS&&ACC.folder?{name:root?root.name:'',active:!!(src&&src.kind==='dir'),pick:pickFolder}:null,lastSearch:()=>lastSum})}
$('resume').onclick=async()=>{
  if(root&&await root.requestPermission({mode:'read'})==='granted'){src={kind:'dir',root};dbPaint();$('resume').hidden=true;search()}
};
$('rescan').onclick=()=>search();

// ---------- one-off files / folder (no auto refresh) ----------
const fi=$('fi'),drop=$('drop');
drop.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fi.click()}});
fi.onchange=()=>loadFiles([...fi.files].map(f=>({f,path:f.name})));
drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('on')});
drop.addEventListener('dragleave',()=>drop.classList.remove('on'));
const onDrop=async e=>{
  e.preventDefault();e.stopPropagation();drop.classList.remove('on');
  // pliki i uchwyty trzeba wziąć od razu – po pierwszym await przeglądarka czyści dataTransfer (wtedy było „0 plików”)
  const files=[...e.dataTransfer.files],items=[...e.dataTransfer.items];
  const pend=items.map(i=>i.kind==='file'&&i.getAsFileSystemHandle?i.getAsFileSystemHandle().catch(()=>null):null);
  const hs=await Promise.all(pend);
  const dir=hs.find(h=>h&&h.kind==='directory');
  if(dir){root=dir;lastOrders=null;putRoot(root);komPaint();if(!(await openKom())){src={kind:'dir',root};search()}return}
  const xl=files.filter(f=>XL.test(f.name));
  if(!xl.length){$('status').textContent=files.length?'To nie są pliki Excel (.xlsx, .xlsm, .xls, .xlsb, .ods).':'Nie odebrano plików – przeciągnij je jeszcze raz albo kliknij pole, aby wybrać.';return}
  loadFiles(xl.map(f=>({f,path:f.name})));
};
drop.addEventListener('drop',onDrop);
// upuszczenie w dowolnym miejscu narzędzia (poza polem) – tak samo; bez tego Electron otworzyłby plik zamiast programu
const appEl=R.querySelector('.app');
appEl.addEventListener('dragover',e=>{if(e.dataTransfer&&[...e.dataTransfer.types].includes('Files'))e.preventDefault()});
appEl.addEventListener('drop',e=>{if(e.dataTransfer&&e.dataTransfer.files.length)onDrop(e)});
function orderOf(path){
  const parts=path.split('/');
  if(parts.length<2)return '';
  const i=parts.slice(0,-1).findIndex(isSpec);
  return i>0?parts[i-1]:i===0?parts[0]:parts[parts.length-2];
}
function loadFiles(list){
  if(!window.XLSX){$('status').textContent='Biblioteka do czytania Excela się nie wczytała.';return}
  root=null;$('resume').hidden=true;komPaint();
  src={kind:'files',list};search();   // pliki czytane przy każdym przeszukaniu, nie trzymane w pamięci
}

function sheetsUI(){
  const prev=new Map([...R.querySelectorAll('[data-sheet]')].map(x=>[x.dataset.sheet,x.checked]));
  const names=found?[...found.sheets]:[];
  $('sheets').innerHTML=names.map(n=>`<label><input type="checkbox" data-sheet="${esc(n)}"${prev.get(n)===false?'':' checked'}> ${esc(n)}</label>`).join('');
  $('sheetRow').hidden=!names.length;
}

// ---------- search ----------
function parseRows(s){
  const out=new Set();
  for(const part of String(s).split(/[,; ]+/)){
    const m=part.match(/^(\d+)(?:-(\d+))?$/);if(!m)continue;
    const a=+m[1],b=+(m[2]||m[1]);for(let r=Math.min(a,b);r<=Math.max(a,b)&&r<a+50;r++)out.add(r);
  }
  return [...out].sort((x,y)=>x-y);
}
const ANY=-2;   // kolumna „*” – wszystkie kolumny
const colIdx=l=>l==='*'?ANY:/^[A-Z]{1,3}$/.test(l)?XLSX.utils.decode_col(l):-1;
// warunek na wiersz: jedna kolumna albo „*” – zawiera / równa się / zaczyna się / niepusta: w dowolnej komórce (podświetlone wszystkie trafione);
// nie zawiera / pusta: w żadnej komórce
function testCrit(k,cells,ci){
  if(k.i!==ANY){const ok=test(k,cells[k.i],ci);return {ok,hit:ok?[k.i]:[]}}
  if(k.op==='ncontains'||k.op==='blank'){for(let i=0;i<cells.length;i++)if(!test(k,cells[i],ci))return {ok:false,hit:[]};return {ok:true,hit:[]}}
  const hit=[];for(let i=0;i<cells.length;i++)if(test(k,cells[i],ci))hit.push(i);
  return {ok:hit.length>0,hit};
}
const colName=i=>XLSX.utils.encode_col(i);
const pl=(n,a,b,c)=>n===1?a:(n%10>=2&&n%10<=4&&(n%100<10||n%100>=20))?b:c;

function test(c,val,ci){
  let v=String(val??'').trim(),t=String(c.val??'').trim();
  if(c.op==='filled')return v!=='';
  if(c.op==='blank')return v==='';
  if(ci){v=v.toLowerCase();t=t.toLowerCase()}
  v=v.replace(/\s+/g,' ');t=t.replace(/\s+/g,' ');
  if(c.op==='eq')return v===t;
  if(c.op==='starts')return v.startsWith(t);
  if(c.op==='ncontains')return !v.includes(t);
  return v.includes(t);
}

// zmiana warunków / folderów / arkuszy – przeszukanie od nowa (z opóźnieniem, aby nie czytać plików przy każdym znaku)
let runT=null;
function run(){clearTimeout(runT);runT=setTimeout(()=>{runT=null;if(src)search();else publish()},src&&src.kind==='dir'?700:300)}
// wyniki znalezione do tej pory → tabela (po każdej partii plików)
let lastPub=0,pubT=null,lastDur=0;
function publish(partial){
  clearTimeout(pubT);
  if(partial&&src&&src.kind==='db')return;   // baza: wyniki od razu w całości – tabela raz, na końcu
  const gap=Math.max(1200,3*lastDur);
  if(partial&&Date.now()-lastPub<gap){pubT=setTimeout(()=>publish(false),gap);return}   // podczas przeszukiwania – nie częściej niż co ~1 s (dłużej, gdy tabela rysuje się długo)
  lastPub=Date.now();
  if(!found){result=null;render();return}
  const rows=found.rows,headers=found.headers,maxC=found.maxC;
  const mode=$('colmode').value;let cols=[];
  if(mode==='range'){
    const m=$('range').value.toUpperCase().replace(/\s/g,'').match(/^([A-Z]{1,3})[-:]([A-Z]{1,3})$/);
    const a=m?colIdx(m[1]):0,z=m?colIdx(m[2]):18;for(let i=Math.min(a,z);i<=Math.max(a,z);i++)cols.push(i);
  }else for(let i=0;i<maxC;i++){if(mode==='all'||rows.some(x=>String(x.cells[i]??'').trim()!==''))cols.push(i)}
  if(found.rcols.size)cols=[...new Set([...cols,...found.rcols])].sort((a,b)=>a-b);
  result={cols,headers,rows,noCrit:found.noCrit&&!found.rcols.size&&!busy};
  const cnt=new Map();for(const x of rows)cnt.set(x.f.zlec,(cnt.get(x.f.zlec)||0)+1);
  const zs=komisList([...cnt.keys()]),cur=$('zfilter').value;   // rok/nr po kolei
  $('zfilter').innerHTML='<option value="">Wszystkie zlecenia</option>'+zs.map(({name:z,komis})=>`<option${z===cur?' selected':''} value="${esc(z)}" title="${esc(z)}">${esc(z?komis:'(bez folderu)')} (${cnt.get(z)})</option>`).join('');
  render();
}

// Lp. like 3.1.8 -> nearest row above whose Lp is 3.1.0 (or 3.0.0)
function findParent(aoa,r,from){
  const lp=String((aoa[r]||[])[0]||'').trim();
  const parts=lp.split('.');if(parts.length<2)return '';
  const want=[];
  for(let k=parts.length-1;k>=1;k--){const p=parts.slice(0,k);while(p.length<Math.max(3,k))p.push('0');want.push(p.join('.'))}
  for(let j=r-1;j>=from-1;j--){
    const v=String((aoa[j]||[])[0]||'').trim();
    if(v!==lp&&want.includes(v)){const c=aoa[j];return `${v} ${String(c[2]||'').trim()} ${String(c[4]||'').trim()}`.replace(/\s+/g,' ').trim()}
  }
  return '';
}

function visible(){
  const q=$('q').value.trim().toLowerCase(),z=$('zfilter').value;
  return result.rows.filter(x=>(!z||x.f.zlec===z)&&(!q||x.cells.join(' ').toLowerCase().includes(q)||x.parent.toLowerCase().includes(q)||x.f.path.toLowerCase().includes(q)));
}
let shown=[];
// Tabela pokazuje najwyżej [limit] wierszy (reszta po „Pokaż kolejne”): przy bazie z wielu lat (dziesiątki tysięcy wierszy) rysowanie wszystkich
// – tu i w tabeli pozycji obok – blokowało program. Licznik, filtry ▾ i zapis do .xlsx obejmują wszystkie wiersze.
const PAGE=500,ALL_MAX=5000;let limit=PAGE;
const specRow=x=>({zlec:x.f.zlec,sheet:x.sheet,r:x.r,path:x.f.path,parent:x.parent,cells:x.cells,headers:result?result.headers:{}});
const keyOf=x=>x._k||(x._k=specKey(specRow(x)));   // klucz wiersza – liczony raz
// wiersze obok tabeli pozycji: każdy wiersz wyniku ma po lewej swoją pozycję (opts.onRows), strzałka ← tworzy ją z szczegółospisu (opts.onArrow)
// sloty: wiersz szczegółospisu ({key}) albo detal z Listy detali bez wiersza szczegółospisu ({key:null, ex}) – opts.arrange (Mistrz)
let slots=[],slotFilter='all';
try{const f=localStorage.getItem('szs-arf');if(SLOT_FILTERS.some(([k])=>k===f))slotFilter=f}catch(e){}
function emit(){opts.onRows&&opts.onRows(slots)}
const stateOf=k=>(k&&opts.state?opts.state(k):'');
// ---------- filtry kolumn: klucze '@zlec' / '@sheet' / '@row' / '@parent' / litera (prawa tabela), 'L:pole' (lewa tabela – opts.leftValue) ----------
let colF={},cfBase=[],cfByKey=new Map();
function cfVal(sl,c){
  const k=c.key;
  if(k.startsWith('L:'))return String((opts.leftValue?opts.leftValue(sl,k.slice(2)):'')??'').trim();
  const x=sl.key?cfByKey.get(sl.key):null;if(!x)return '';
  const v=k==='@zlec'?(x.f.zlec||x.f.name):k==='@sheet'?x.sheet:k==='@row'?x.r:k==='@parent'?x.parent:x.cells[colIdx(k)];
  return String(v??'').trim();
}
const cfCols=()=>Object.keys(colF).map(key=>({key}));
function openCF(key,title){
  const cols=[...new Set([...cfCols().map(c=>c.key),key])].map(k=>({key:k}));
  columnFilterDialog({title:'Filtr: '+title,noSort:true,dateRange:false,options:filterOptions(cfBase,cols,colF,cfVal,{key,cmp:/^@zlec$|^L:komis$|zlec|komis/i.test(key+' '+title)?komisCmp:undefined}),activeFilter:colF[key],
    onApply:(f)=>{if(f&&!f.range)colF[key]=f;else delete colF[key];render();opts.onFilters&&opts.onFilters()}});
}
$('cfClear').onclick=()=>{colF={};render();opts.onFilters&&opts.onFilters()};
// 👁 Moje widoki (views/myViews.js, jak w innych tabelach): kolumny widoczne (hide), filtry kolumn prawej tabeli i pole „Szukaj”; bez sortowania.
// Filtry lewej tabeli ('L:…') zostają, jak są – widok ich nie zmienia.
const vCols=()=>[...SPECIAL_COLS.map(([key,title])=>({key,title,isDate:false})),...resultCols().map(i=>({key:colName(i),title:colName(i)+(result&&result.headers[i]?' – '+result.headers[i]:''),isDate:false}))];
const leftF=()=>Object.fromEntries(Object.entries(colF).filter(([k])=>k.startsWith('L:')));
const myViews=myViewsButton({key:'szs',columns:vCols,noSort:true,
  get:()=>({filters:Object.fromEntries(Object.entries(colF).filter(([k])=>!k.startsWith('L:'))),sorts:[],q:$('q').value,cols:vCols().map(c=>c.key).filter(k=>!hide.has(k))}),
  set:(x)=>{const known=new Set(vCols().map(c=>c.key));colF={...x.filters,...leftF()};$('q').value=x.q||'';
    if(x.cols){const on=new Set(x.cols);hide=new Set([...[...hide].filter(k=>!known.has(k)),...[...known].filter(k=>!on.has(k))]);save()}
    limit=PAGE;render();opts.onFilters&&opts.onFilters()},
  reset:()=>{colF=leftF();$('q').value='';hide.clear();save();limit=PAGE;render();opts.onFilters&&opts.onFilters()},
  options:(c,f)=>{const cols=[...new Set([...Object.keys(f),c.key])].map(k=>({key:k}));return filterOptions(cfBase,cols,f,cfVal,{key:c.key,cmp:/^@zlec$|zlec|komis/i.test(c.key+' '+c.title)?komisCmp:undefined})}});
myViews.el.id='viewsBtn';$('colsBtn').after(myViews.el);
function render(){const t0=performance.now();try{render0()}finally{lastDur=performance.now()-t0;try{myViews.refresh()}catch(e){}}}
function render0(){
  const out=$('out');
  const prevTop=(R.querySelector('.scroll')||{}).scrollTop||0;
  shown=[];slots=[];
  if(!result){$('hit').textContent='0';$('sumtxt').textContent='';$('dl').hidden=true;out.innerHTML='';emit();return}
  if(result.noCrit){$('hit').textContent='0';$('sumtxt').textContent='Podaj co najmniej jeden warunek z literą kolumny (albo * – wszystkie kolumny).';out.innerHTML='';emit();return}
  const rows=visible(),par=$('parent').checked;
  const hit=$('hit');hit.textContent=rows.length;hit.classList.add('pop');setTimeout(()=>hit.classList.remove('pop'),200);
  const nf=new Set(rows.map(x=>x.f.key)).size,nz=new Set(rows.map(x=>x.f.zlec)).size;
  $('sumtxt').textContent=`${pl(rows.length,'pozycja spełnia','pozycje spełniają','pozycji spełnia')} warunki · ${nz} ${pl(nz,'zlecenie','zlecenia','zleceń')}, ${nf} ${pl(nf,'plik','pliki','plików')}`;
  $('dl').hidden=!(dl||location.protocol==='file:')||!rows.length||!ACC.export;
  if(!rows.length){out.innerHTML=busy?'<div class="empty">Przeszukiwanie trwa…</div>':'<div class="empty">Żadna pozycja nie spełnia warunków. Sprawdź litery kolumn i pisownię.</div>';emit();return}
  shown=rows;
  const byKey=new Map(shown.map(x=>[keyOf(x),x]));
  const items=shown.map(x=>{if(!x._it||x._map!==map){x._map=map;x._it={key:keyOf(x),link:linkKeyOf(specRow(x)),fields:mapSpecRow(specRow(x),map)}}return x._it});   // liczone raz na wiersz (do zmiany „Zapisu do bazy”)
  const all=opts.arrange?opts.arrange(items):items.map(it=>({key:it.key}));
  const isDraft=k=>stateOf(k)==='draft',cnt={};for(const sl of all){const k=slotKind(sl,isDraft);cnt[k]=(cnt[k]||0)+1}
  slots=slotFilter==='all'?all:all.filter(sl=>slotKind(sl,isDraft)===slotFilter);
  // filtry kolumn (▾ w nagłówkach obu tabel, bez sortowania – kolejność zostaje): wiersz zostaje, gdy pasuje do każdego filtra
  cfBase=slots;cfByKey=byKey;
  if(Object.keys(colF).length)slots=visibleRows(slots,cfCols(),colF,cfVal);
  const total=slots.length;if(total>limit)slots=slots.slice(0,limit);
  $('cfClear').hidden=!Object.keys(colF).length;$('cfClear').textContent=`✕ Filtry kolumn (${Object.keys(colF).length})`;
  const show=k=>!hide.has(k),cols=result.cols.filter(i=>show(colName(i)));
  const extra=[['@zlec','Zlecenie',x=>x.f.zlec||x.f.name,x=>x.f.path],['@sheet','Arkusz',x=>x.sheet],['@row','Wiersz',x=>x.r],...(par?[['@parent','Zespół nadrzędny',x=>x.parent]]:[])].filter(([k])=>show(k));
  const arBtn=(n,sl)=>{const k=slotKind(sl,isDraft);
    if(k==='saved')return `<button data-ar="${n}" class="in" title="Dopasowanie zapisane w bazie – kliknij: porównanie, ponowne przepisanie danych do Listy detali albo odłączenie">✓</button>`;
    if(k==='pair')return `<button data-ar="${n}" class="pend" title="${sl.how==='manual'?'Dopasowane ręcznie (przeciągnięte)':'Dopasowane automatycznie (komis, nr rysunku, nr poz.)'}; kliknij: porównanie, ponowne przepisanie albo odłączenie; zapis: „💾 Zapisz dopasowania”">✓</button>`;
    return `<button data-ar="${n}"${k==='draft'?' class="on"':''} title="Utwórz pozycję z tego wiersza (albo przeciągnij wiersz na pusty wiersz obok detalu z listy)">←</button>`};
  const fsel=`<select id="arf" class="${slotFilter==='all'?'':'f'}" title="Filtr: ← / ✓">${SLOT_FILTERS.map(([k,t])=>`<option value="${k}"${k===slotFilter?' selected':''}>${esc(t)}${k==='all'?'':' ('+(cnt[k]||0)+')'}</option>`).join('')}</select>`;
  const cfb=(k,t)=>`<button class="cf${colF[k]?' on':''}" data-cf="${esc(k)}" data-cft="${esc(t)}" title="Filtr kolumny (bez sortowania)">▾</button>`;
  const th=`<th class="ar">${fsel}</th>`+extra.map(([k,t])=>`<th>${cfb(k,t)}${t}</th>`).join('')+cols.map(i=>`<th>${cfb(colName(i),colName(i)+(result.headers[i]?' – '+result.headers[i]:''))}${colName(i)}<small>${esc(result.headers[i]||'')}</small></th>`).join('');
  const blank=`<td class="ar"></td>`+'<td></td>'.repeat(extra.length+cols.length);
  const body=slots.map((sl,n)=>{
    const x=sl.key?byKey.get(sl.key):null;
    if(!x)return `<tr class="ex" data-drop="${n}" title="Detal z Listy detali bez wiersza w szczegółospisie – przeciągnij tu wiersz szczegółospisu, aby go dopasować">${blank}</tr>`;
    return `<tr draggable="true" data-drag="${n}"${sl.ex?` data-drop="${n}" title="Przeciągnij wiersz na inny detal (ręczne przypisanie) albo upuść tu inny wiersz szczegółospisu"`:''}><td class="ar">${arBtn(n,sl)}</td>`+
    extra.map(([,,v,t])=>{const s=String(v(x)??'');return `<td class="n" title="${esc(t?t(x):s)}">${esc(s)}</td>`}).join('')+
    cols.map(i=>{const s=String(x.cells[i]??'');return `<td${x.hit.has(i)?' class="m"':''} title="${esc(s)}">${esc(s)}</td>`}).join('')+'</tr>'}).join('');
  const more=total>slots.length?`<p class="more">Pokazano ${slots.length} z ${total} wierszy – zawęź warunkami, polem „Zawęź” albo filtrami ▾. <button data-more="${PAGE}">Pokaż kolejne ${PAGE}</button>`+
    (total-slots.length>PAGE?` <button data-more="${Math.min(total,ALL_MAX)-slots.length}" title="Duża tabela rysuje się dłużej">Pokaż ${total<=ALL_MAX?'wszystkie ('+total+')':'do '+ALL_MAX}</button>`:'')+'</p>':'';
  out.innerHTML=`<div class="scroll"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>${more}</div>`+(busy?`<p class="mut">Przeszukiwanie trwa – kolejne wiersze są dopisywane…</p>`:'');
  const sc=R.querySelector('.scroll');
  resizableColumns(sc.querySelector('table'),['ar',...extra.map(([k])=>k),...cols.map(colName)],'szs-widths');
  sc.scrollTop=prevTop;
  sc.addEventListener('scroll',()=>opts.onScroll&&opts.onScroll(sc.scrollTop));
  emit();
}
$('out').addEventListener('change',e=>{if(e.target.id!=='arf')return;slotFilter=e.target.value;try{localStorage.setItem('szs-arf',slotFilter)}catch(er){}render()});
// przeciągnięcie wiersza szczegółospisu na detal z listy (pusty wiersz albo już dopasowany – zmiana przypisania) – ręczne dopasowanie (opts.onPair)
let dragKey=null;
$('out').addEventListener('dragstart',e=>{const tr=e.target.closest&&e.target.closest('tr[data-drag]');if(!tr)return;const sl=slots[+tr.dataset.drag];dragKey=sl&&sl.key;e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain','zks-spec')}catch(er){}});
$('out').addEventListener('dragend',()=>{dragKey=null;R.querySelectorAll('tr.over').forEach(t=>t.classList.remove('over'))});
$('out').addEventListener('dragover',e=>{const tr=e.target.closest&&e.target.closest('tr[data-drop]');if(!tr||!dragKey)return;e.preventDefault();R.querySelectorAll('tr.over').forEach(t=>t!==tr&&t.classList.remove('over'));tr.classList.add('over')});
$('out').addEventListener('dragleave',e=>{const tr=e.target.closest&&e.target.closest('tr[data-drop]');if(tr&&!tr.contains(e.relatedTarget))tr.classList.remove('over')});
$('out').addEventListener('drop',e=>{const tr=e.target.closest&&e.target.closest('tr[data-drop]');if(!tr||!dragKey)return;e.preventDefault();e.stopPropagation();const sl=slots[+tr.dataset.drop],k=dragKey;dragKey=null;if(sl&&sl.ex&&sl.key!==k&&opts.onPair)opts.onPair(k,sl.ex)});
$('out').addEventListener('click',e=>{
  const mo=e.target.closest('button[data-more]');if(mo){limit=Math.min(Math.max(limit,slots.length)+(+mo.dataset.more||PAGE),Math.max(ALL_MAX,limit));render();return}
  const cf=e.target.closest('button[data-cf]');if(cf){e.stopPropagation();openCF(cf.dataset.cf,cf.dataset.cft);return}
  const b=e.target.closest('button[data-ar]');if(!b)return;
  const sl0=slots[+b.dataset.ar];
  if(sl0&&sl0.ex){(opts.onPairClick||opts.onUnpair)&&(opts.onPairClick||opts.onUnpair)(sl0);return}
  const sl=sl0,x=sl&&sl.key?shown.find(y=>keyOf(y)===sl.key):null;if(!x||!opts.onArrow)return;
  opts.onArrow({key:sl.key,fields:mapSpecRow(specRow(x),map)});
});

function aoaOut(){
  const par=$('parent').checked,cols=result.cols.filter(i=>!hide.has(colName(i)));
  const head=['Zlecenie','Plik','Arkusz','Wiersz',...(par?['Zespół nadrzędny']:[]),...cols.map(i=>colName(i)+(result.headers[i]?' – '+result.headers[i]:''))];
  return [head,...visible().map(x=>[x.f.zlec,x.f.path,x.sheet,x.r,...(par?[x.parent]:[]),...cols.map(i=>x.cells[i]??'')])];
}
$('dl').onclick=async()=>{
  const data=aoaOut(),wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(data);
  ws['!cols']=data[0].map((h,i)=>({wch:i===1?40:i<4?12:24}));
  ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:data.length-1,c:data[0].length-1}})};
  XLSX.utils.book_append_sheet(wb,ws,'Wyniki');
  const d=new Date(),p=n=>String(n).padStart(2,'0');
  const name=`wyniki_${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.xlsx`;
  await saveBook(wb,name);
};
async function saveBook(wb,name){
  const buf=XLSX.write(wb,{type:'array',bookType:'xlsx',compression:true});
  if(dl){
    try{await dl.save({filename:name,data:new Uint8Array(buf)});$('msg').textContent='Zapisano '+name}
    catch(e){$('msg').textContent=e&&e.code==='declined'?'Anulowano zapis.':'Zapis niedostępny, użyj „Kopiuj do Excela”.'}
  }else{
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([buf]));a.download=name;a.click();
    $('msg').textContent='Zapisano '+name+' w folderze Pobrane.';
  }
};

drawCrits();
// szerokość tabeli pozycji (lewa) – przeciąganie paska między tabelami, zapamiętywana na tym komputerze
{const sp=$('sp'),split=$('split');try{const w=+localStorage.getItem('szs-lw');if(w>80)split.style.setProperty('--lw',w+'px')}catch(e){}
sp.addEventListener('mousedown',e=>{e.preventDefault();const x0=e.clientX,w0=R.querySelector('.lp').getBoundingClientRect().width,max=split.getBoundingClientRect().width-120;let w=w0;
  const mv=ev=>{w=Math.max(80,Math.min(max,w0+ev.clientX-x0));split.style.setProperty('--lw',w+'px')};
  const up=()=>{document.removeEventListener('mousemove',mv);document.removeEventListener('mouseup',up);try{localStorage.setItem('szs-lw',String(Math.round(w)))}catch(e){}};
  document.addEventListener('mousemove',mv);document.addEventListener('mouseup',up)})}
// zapis .xlsx: okno zapisu programu (Electron)
dl={save:async({filename,data})=>{let b='';for(let i=0;i<data.length;i+=0x8000)b+=String.fromCharCode.apply(null,data.subarray(i,i+0x8000));if(!(await window.zks.saveFile(filename,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',btoa(b)))){const e=new Error('declined');e.code='declined';throw e}}};
// reopen: restore the remembered folder
(async()=>{
  await sharedReady;
  if(ACC.base&&specDbAvailable()&&srcMode()!=='dir'){
    try{const A=window.zks.specDb,st=await A.stat();if(st.exists){const c=await A.cfg();useDb(c.years||[]);return}}catch(e){}
  }
  if(!canFS||!ACC.base||!ACC.folder)return;
  const h=await getRoot();if(!h)return;
  root=h;
  try{
    komPaint();
    if(await h.queryPermission({mode:'read'})==='granted'){src={kind:'dir',root};dbPaint();search()}else showResume();
  }catch(e){root=null}
})();

const stop=()=>{gen++;clearTimeout(runT);clearTimeout(pubT);src=null;found=null;result=null};   // zamknięcie: przerwanie przeszukiwania, zwolnienie wyników
// przewinięcie tabeli (równo z tabelą pozycji) i odświeżenie znaczników strzałek (pozycja utworzona)
stop.scrollTo=t=>{const sc=R.querySelector('.scroll');if(sc&&Math.abs(sc.scrollTop-t)>1)sc.scrollTop=t};
stop.marks=()=>R.querySelectorAll('button[data-ar]').forEach(b=>{const sl=slots[+b.dataset.ar];if(sl&&!sl.ex)b.classList.toggle('on',stateOf(sl.key)==='draft')});
stop.refresh=()=>render();
// filtr kolumny lewej tabeli (pozycje): ▾ w jej nagłówku; czy filtr aktywny
stop.filterLeft=(key,title)=>openCF('L:'+key,title);
stop.leftFiltered=(key)=>!!colF['L:'+key];   // np. po dodaniu do Listy detali – ponowne dopasowanie detali z listy
return stop;

}
