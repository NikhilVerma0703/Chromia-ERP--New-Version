// STANDALONE: where a dispatch invoice's file is kept — the database, always.
//
// The main ERP can also keep files in Cloudflare R2 (its lib/fileStore). This
// is that module with R2 off, which is its own default: the bytes go in the
// row, the key is null, and the file is served from the row with the route's
// own headers. The signatures are the main ERP's, so the routes are unchanged.
import "server-only";
import { createHash } from "node:crypto";

export type PreparedFile = { bytes: Buffer | null; key: string | null; sha256: string };

export async function prepareStoredFile(_columnId: string, _rowId: string, data: Uint8Array | Buffer, _mime: string | null): Promise<PreparedFile> {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return { bytes, key: null, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export type ServeOptions = {
  mime: string | null;
  filename: string | null;
  disposition: "inline" | "attachment";
  bytesHeaders: HeadersInit;
  missing?: () => Response;
};

export async function storedFileResponse(_columnId: string, ref: { key?: string | null; bytes?: Uint8Array | Buffer | null }, o: ServeOptions): Promise<Response> {
  if (!ref.bytes) return o.missing ? o.missing() : Response.json({ error: "File not found" }, { status: 404 });
  return new Response(new Uint8Array(ref.bytes), { status: 200, headers: o.bytesHeaders });
}

/** Nothing is kept outside the database here, so there is nothing to remove. */
export async function deleteStoredObjects(_keys: ReadonlyArray<string | null | undefined>): Promise<void> {}
