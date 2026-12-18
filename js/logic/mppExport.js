// Udostępnianie harmonogramu z MPP (Przeglądarka MPP): MS Project XML (MSPDI – otwiera się w MS Project i można go zapisać jako .mpp), Excel, HTML i PDF (HTML do druku).
// Czysta logika (bez DOM) – testy: test/mpp-export.test.js. Daty w modelu to ms „czasu ściennego jak UTC”.
import { buildXlsx } from './xlsx.js';

const pad = (n) => String(n).padStart(2, '0');
export const isoDt = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
export const plDt = (ms) => { if (ms == null) return ''; const d = new Date(ms); return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const xmlEsc = (t) => String(t ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const MSPDI_TYPE = { FF: 0, FS: 1, SF: 2, SS: 3 };
const dur = (h) => { const m = Math.round((h || 0) * 60); return `PT${Math.floor(m / 60)}H${m % 60}M0S`; };

/** MS Project XML (MSPDI) z wierszy [rows] harmonogramu [sched]: konspekt, daty, czas, % ukończenia, kamienie milowe, zadania sumaryczne i powiązania. */
export function mspdiXml(sched, rows, { title = '' } = {}) {
  const uids = new Set(rows.map((r) => r.uid)), name = title || (sched && sched.title) || 'Harmonogram';
  const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', '<Project xmlns="http://schemas.microsoft.com/project">',
    `<Name>${xmlEsc(name)}</Name><Title>${xmlEsc(name)}</Title><SaveVersion>12</SaveVersion><MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>2400</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>`,
    '<DurationFormat>7</DurationFormat><WorkFormat>2</WorkFormat><ScheduleFromStart>1</ScheduleFromStart>', '<Tasks>'];
  rows.forEach((r, i) => {
    const t = [`<UID>${r.uid}</UID>`, `<ID>${i + 1}</ID>`, `<Name>${xmlEsc(r.name)}</Name>`, '<Active>1</Active>', '<Type>0</Type>', `<WBS>${xmlEsc(r.lp)}</WBS>`, `<OutlineNumber>${xmlEsc(r.outline || r.lp)}</OutlineNumber>`, `<OutlineLevel>${r.level || 1}</OutlineLevel>`];
    if (r.start != null) t.push(`<Start>${isoDt(r.start)}</Start>`);
    if (r.end != null) t.push(`<Finish>${isoDt(r.end)}</Finish>`);
    t.push(`<Duration>${dur(r.hours != null ? r.hours : r.start != null && r.end != null ? (r.end - r.start) / 3600000 : 0)}</Duration>`, '<DurationFormat>7</DurationFormat>', `<Milestone>${r.milestone ? 1 : 0}</Milestone>`, `<Summary>${r.summary ? 1 : 0}</Summary>`, `<PercentComplete>${Math.max(0, Math.min(100, Math.round(r.pct || 0)))}</PercentComplete>`);
    for (const l of r.preds || []) {
      if (!uids.has(l.from)) continue;
      t.push(`<PredecessorLink><PredecessorUID>${l.from}</PredecessorUID><Type>${MSPDI_TYPE[l.type] ?? 1}</Type><LinkLag>${Math.round((l.lagMs || 0) / 60000 * 10)}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`);
    }
    const notes = [r.resourceText ? 'Zasoby: ' + r.resourceText : '', r.station ? 'Stanowisko: ' + r.station : '', r.notes || ''].filter(Boolean).join('\n');
    if (notes) t.push(`<Notes>${xmlEsc(notes)}</Notes>`);
    out.push(`<Task>${t.join('')}</Task>`);
  });
  out.push('</Tasks>', '</Project>');
  return out.join('\n');
}

/** Arkusz Excela: wybrane kolumny [cols] ({ key, title, isDate }) i wiersze; [val](wiersz, kolumna) → tekst jak na ekranie. Zadania sumaryczne pogrubione, wcięcie nazwy wg poziomu. */
export function xlsxSheet(rows, cols, val, { title = 'Harmonogram' } = {}) {
  const head = cols.map((c) => ({ v: c.title, style: { bold: true, bg: '#e4e4e4', border: true, wrap: true } }));
  const body = rows.map((r) => cols.map((c) => {
    const style = { border: true, bold: !!r.summary, bg: r.summary ? '#f0f0f0' : undefined };
    if (c.isDate) return r[c.key] != null ? { v: r[c.key], style: { ...style, date: true } } : { v: '', style };
    let text = val(r, c);
    if (c.key === 'name') text = '  '.repeat(Math.max(0, (r.level || 1) - 1)) + text;
    return { v: text, style };
  }));
  return { name: title.slice(0, 28) || 'Harmonogram', rows: [[{ v: title, style: { bold: true, size: 14 } }], [], head, ...body], colWidths: cols.map((c) => (c.key === 'name' ? 60 : c.isDate ? 17 : Math.max(8, Math.min(30, Math.round((c.w || 60) / 7))))), freeze: { row: 3, col: 0 } };
}
export const xlsxBytes = (rows, cols, val, opts) => buildXlsx(xlsxSheet(rows, cols, val, opts));

/** Samodzielny HTML (też do PDF): tabela kolumn + wykres Gantta z kolorami pasków. */
export function reportHtml(rows, cols, val, { title = 'Harmonogram', subtitle = '' } = {}) {
  const dated = rows.filter((r) => r.start != null);
  const t0 = dated.length ? Math.min(...dated.map((r) => r.start)) : 0, t1 = dated.length ? Math.max(...dated.map((r) => r.end ?? r.start)) : 1, span = Math.max(1, t1 - t0);
  const pct = (ms) => ((ms - t0) / span * 100).toFixed(3);
  // podziałka: miesiące
  const ticks = []; { const d = new Date(t0); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); for (let i = 0; i < 400 && d.getTime() <= t1; i++) { if (d.getTime() >= t0) ticks.push([d.getTime(), `${pad(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).slice(2)}`]); d.setUTCMonth(d.getUTCMonth() + 1); } }
  const thead = `<tr>${cols.map((c) => `<th>${esc(c.title)}</th>`).join('')}<th class="g">${ticks.map(([ms, l]) => `<span style="left:${pct(ms)}%">${l}</span>`).join('')}</th></tr>`;
  const trs = rows.map((r) => {
    const tds = cols.map((c) => `<td${c.key === 'name' ? ` style="padding-left:${4 + ((r.level || 1) - 1) * 10}px"` : ''}>${esc(c.key === 'name' && r.milestone ? '◆ ' + val(r, c) : val(r, c))}</td>`).join('');
    let bar = '';
    if (r.start != null) {
      const e = r.end ?? r.start, w = Math.max(0.15, (e - r.start) / span * 100);
      bar = r.summary ? `<i class="s" style="left:${pct(r.start)}%;width:${w.toFixed(3)}%"></i>` : r.milestone ? `<i class="m" style="left:${pct(r.start)}%"></i>` : `<i style="left:${pct(r.start)}%;width:${w.toFixed(3)}%;background:${esc(r.color || '#4e79a7')}"><b style="width:${Math.max(0, Math.min(100, r.pct || 0))}%"></b></i>`;
    }
    return `<tr${r.summary ? ' class="sum"' : ''}>${tds}<td class="g">${bar}</td></tr>`;
  }).join('');
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:11px Calibri,Arial,sans-serif;margin:12px;color:#000}h1{font-size:16px;margin:0 0 2px}.sub{color:#555;margin-bottom:8px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:1px 4px;white-space:nowrap}th{background:#e4e4e4;font-weight:700;text-align:left}
tr.sum td{background:#f0f0f0;font-weight:700}td.g,th.g{position:relative;min-width:520px;width:60%;padding:0}th.g{height:18px}th.g span{position:absolute;top:2px;font-size:9px;border-left:1px solid #888;padding-left:2px;height:14px}
td.g{height:15px}td.g i{position:absolute;top:3px;height:9px;border:1px solid #333;box-sizing:border-box;overflow:hidden}td.g i b{display:block;height:100%;background:rgba(0,0,0,.4)}
td.g i.s{background:#000;height:5px;top:5px;border:0}td.g i.m{width:9px;height:9px;transform:rotate(45deg);background:#000;border:0;top:3px;margin-left:-4px}
@media print{body{margin:0}tr{page-break-inside:avoid}thead{display:table-header-group}}</style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div><table><thead>${thead}</thead><tbody>${trs}</tbody></table></body></html>`;
}
