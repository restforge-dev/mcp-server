/**
 * Aturan nilai `--payload` milik CLI platform untuk endpoint create dan processor
 * create (generators/lib/validators/argument-validator.js `validatePayloadName`).
 *
 * Sejak platform issue-226, subfolder di dalam `payload/` boleh ditulis dan menjadi
 * segmen URL: `mobile/v1/asset-type.json` -> `/api/<project>/mobile/v1/<endpoint>`.
 * Segmen folder memakai huruf kecil, angka, dash, dan underscore. Folder `query` dan
 * `processor` ditolak karena dipakai untuk file SQL dan handler processor.
 */

/** Pola nama file setelah ekstensi `.json` dibuang. */
export const CLI_PAYLOAD_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}$/;

/** Pola satu segmen subfolder setelah di-lowercase. */
const SUBFOLDER_SEGMENT = /^[a-z0-9][a-z0-9_-]*$/;

/** Nama folder yang tidak boleh menjadi subfolder payload. */
export const RESERVED_SUBFOLDERS = ['query', 'processor'];

/**
 * Meniru normalisasi CLI: `\` menjadi `/`, awalan `./` dan `payload/` dibuang,
 * segmen folder di-lowercase, `.json` dibuang dari nama file lalu nama di-lowercase
 * dan `.json` ditambahkan kembali.
 */
export function cliPayloadFileName(payload: string): string {
  const parts = payload.trim().replace(/\\/g, '/').replace(/^\.\//, '').split('/');
  if (parts.length > 1 && parts[0].toLowerCase() === 'payload') parts.shift();
  const file = parts.pop() ?? '';
  const base = file.endsWith('.json') ? file.slice(0, -5) : file;
  return [...parts.map((p) => p.toLowerCase()), `${base.toLowerCase()}.json`].join('/');
}

/** Subfolder payload (`mobile/v1/asset-type.json` -> `mobile/v1`), atau '' untuk payload root. */
export function payloadSubfolder(payload: string): string {
  const parts = cliPayloadFileName(payload).split('/');
  return parts.slice(0, -1).join('/');
}

/**
 * Pesan penolakan bila nilai `--payload` tidak diterima CLI, atau null bila diterima.
 */
export function payloadShapeError(payload: string): string | null {
  const parts = payload.trim().replace(/\\/g, '/').replace(/^\.\//, '').split('/');
  if (parts.length > 1 && parts[0].toLowerCase() === 'payload') parts.shift();
  const file = parts.pop() ?? '';
  for (const segment of parts) {
    if (segment === '' || segment === '.' || segment === '..') {
      return 'the payload path must stay inside the payload/ folder (no empty, . or .. segments)';
    }
    const lower = segment.toLowerCase();
    if (RESERVED_SUBFOLDERS.includes(lower)) {
      return `subfolder '${segment}' is reserved; 'query' and 'processor' cannot become URL segments`;
    }
    if (!SUBFOLDER_SEGMENT.test(lower) || lower.endsWith('-') || lower.endsWith('_')) {
      return `subfolder '${segment}' may only contain letters, numbers, dash, and underscore`;
    }
  }
  const base = file.endsWith('.json') ? file.slice(0, -5) : file;
  if (!CLI_PAYLOAD_NAME.test(base) || base.endsWith('-') || base.endsWith('_')) {
    return 'the file name must start with a letter or number, use only letters, numbers, dash, and underscore, and be at most 50 characters before .json';
  }
  return null;
}
