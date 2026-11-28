// What Bulwark's upload refuses (konbi-bulwark lib/extension-package.ts and
// app/api/admin/plugins), so that packaging fails here rather than at upload.
export const MAX_ZIP_BYTES = 5 * 1024 * 1024;
const REFUSED = {
  'eval()': /\beval\s*\(/, 'new Function()': /\bnew\s+Function\s*\(/, 'document.cookie': /document\.cookie/,
  'document.write': /document\.write/, 'innerHTML assignment': /innerHTML\s*=/,
};
export const refused = (code) => Object.keys(REFUSED).filter((name) => REFUSED[name].test(code));
