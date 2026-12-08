import "server-only";

export function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] || character);
}

export function brandedLayout(title: string, body: string, text: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f7f6f1;font-family:Inter,Arial,sans-serif;color:#14231e"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;border:1px solid #e3e0d6;overflow:hidden"><tr><td style="padding:24px 32px;background:linear-gradient(135deg,#166454,#14231e)"><div style="color:#ffffff;font-size:20px;font-weight:700">Leave Management System</div></td></tr><tr><td style="padding:32px"><h1 style="margin:0 0 16px;font-size:24px;color:#14231e">${escapeHtml(title)}</h1>${body}</td></tr><tr><td style="padding:20px 32px;background:#f7f6f1;border-top:1px solid #e3e0d6;font-size:12px;color:#726f66;text-align:center">Leave Management System · Automated notification</td></tr></table></td></tr></table></body></html>`;
  return { html, text };
}

export function actionButton(label: string, url: string) {
  return `<div style="margin-top:24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1a7d67;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700">${escapeHtml(label)}</a></div>`;
}

export function detailRows(rows: Array<[string, string]>) {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;border-collapse:collapse">${rows.map(([label, value]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e3e0d6;font-size:14px;color:#726f66">${escapeHtml(label)}</td><td style="padding:10px 0;border-bottom:1px solid #e3e0d6;font-size:14px;color:#14231e;text-align:right;font-weight:600">${escapeHtml(value)}</td></tr>`).join("")}</table>`;
}
