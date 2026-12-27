// Saving files: through the Claude page when it offers that, with a normal browser download everywhere else.
let cap; export const inClaude = () => !!window.claude?.use;
export const ready = inClaude() ? window.claude.use('downloads').then(d => cap = d).catch(() => null) : Promise.resolve(null);
export async function save(filename, data, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (inClaude()) { await ready; if (!cap) throw Error('Downloads are only available to people signed in to this page in Claude. The copy on GitHub has no such limit.'); await cap.save({ filename, data: blob }); return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
