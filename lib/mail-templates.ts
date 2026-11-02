import "server-only";

export function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] || character);
}

export function brandedLayout(title: string, body: string, text: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f8fafc;font-family:Inter,Arial,sans-serif;color:#0f172a"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden"><tr><td style="padding:24px 32px;background:linear-gradient(135deg,#4338ca,#2563eb)"><div style="color:#ffffff;font-size:20px;font-weight:700">Leave Management System</div></td></tr><tr><td style="padding:32px"><h1 style="margin:0 0 16px;font-size:24px;color:#0f172a">${escapeHtml(title)}</h1>${body}</td></tr><tr><td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;text-align:center">Leave Management System · Automated notification</td></tr></table></td></tr></table></body></html>`;
  return { html, text };
}

export function actionButton(label: string, url: string) {
  return `<div style="margin-top:24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700">${escapeHtml(label)}</a></div>`;
}

export function detailRows(rows: Array<[string, string]>) {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;border-collapse:collapse">${rows.map(([label, value]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b">${escapeHtml(label)}</td><td style="padding:10px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0f172a;text-align:right;font-weight:600">${escapeHtml(value)}</td></tr>`).join("")}</table>`;
}
