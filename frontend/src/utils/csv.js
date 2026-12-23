// Quote every field and prevent spreadsheet software from evaluating formulas.
export function cell(value) {
  const raw = String(value ?? '');
  const safe = raw.replace(/^[\s\p{Cc}]*[=+@-]/u, "'$&");
  return '"' + safe.replaceAll('"', '""') + '"';
}
