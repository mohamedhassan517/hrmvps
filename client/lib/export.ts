export interface Sheet {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number)[][];
}

const escapeHtml = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface Section {
  heading?: string;
  lines?: string[];
  table?: { headers: string[]; rows: (string | number)[][] };
}

/** A printable document such as a contract or a receipt. Everything is escaped. */
export function printDocument(title: string, header: string[], sections: Section[], signatures: string[] = []) {
  const win = window.open("", "_blank");
  if (!win) {
    window.alert("اسمح بالنوافذ المنبثقة للطباعة");
    return false;
  }
  const body = sections
    .map((s) => {
      const table = s.table
        ? `<table><thead><tr>${s.table.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${s.table.rows
            .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
        : "";
      return `${s.heading ? `<h2>${escapeHtml(s.heading)}</h2>` : ""}${(s.lines ?? []).map((l) => `<p>${escapeHtml(l)}</p>`).join("")}${table}`;
    })
    .join("");
  win.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>body{font-family:Arial,system-ui;padding:32px;line-height:1.8}header{border-bottom:2px solid #0f172a;margin-bottom:16px}
    header p{margin:0;color:#475569}h1{font-size:22px;text-align:center}h2{font-size:16px;margin-top:20px}p{margin:4px 0}
    table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:right}th{background:#f1f5f9}
    footer{display:flex;justify-content:space-between;margin-top:64px;break-inside:avoid}footer div{width:40%;border-top:1px solid #0f172a;text-align:center}</style>
    </head><body><header>${header.filter(Boolean).map((h, i) => (i ? `<p>${escapeHtml(h)}</p>` : `<h2>${escapeHtml(h)}</h2>`)).join("")}</header>
    <h1>${escapeHtml(title)}</h1>${body}<footer>${signatures.map((s) => `<div>${escapeHtml(s)}</div>`).join("")}</footer></body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}

/** Opens a printable page. Every value is escaped, so names cannot inject markup. */
export function printSheets(title: string, sheets: Sheet[]) {
  const win = window.open("", "_blank");
  if (!win) return false;
  const tables = sheets
    .map(
      (s) => `<h2>${escapeHtml(s.title)}</h2>${s.subtitle ? `<p>${escapeHtml(s.subtitle)}</p>` : ""}
      <table><thead><tr>${s.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
      <tbody>${s.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
    )
    .join("");
  win.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>body{font-family:Arial,system-ui;padding:24px}h1{font-size:22px}h2{font-size:16px;margin-top:24px}
    table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:8px;text-align:right}th{background:#f1f5f9}</style>
    </head><body><h1>${escapeHtml(title)}</h1>${tables}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}

/** CSV with a byte-order mark so Excel shows Arabic correctly. */
export function downloadCsv(sheet: Sheet) {
  const cell = (v: string | number) => {
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // no spreadsheet formulas
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [sheet.headers, ...sheet.rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sheet.title}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
