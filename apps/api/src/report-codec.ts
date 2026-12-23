/**
 * Compression of stored report payloads.
 *
 * A web scan's run JSON is about 70 KB and is the single largest row the queue writes.
 * Storing it plain costs disk on every scan and appends the same pages to the WAL again
 * and again. The payload is repetitive JSON (module ids, control ids, reproduction
 * text), so gzip takes it down by an order of magnitude.
 *
 * The format is portable on purpose: `CompressionStream`/`DecompressionStream` and
 * `btoa`/`atob` exist both in Node and in the Worker runtime, so a row written by the
 * local server stays readable from the Worker (and the reverse) during the migration.
 * Rows written before this change have no prefix and are returned untouched.
 */

const GZIP_PREFIX = "gz1:";

interface GzipStream {
  readable: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
    };
  };
  writable: {
    getWriter(): {
      write(chunk: Uint8Array): Promise<void>;
      close(): Promise<void>;
    };
  };
}

type GzipCtor = new (format: "gzip") => GzipStream;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function collect(stream: GzipStream, input: string | Uint8Array): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  await writer.write(typeof input === "string" ? new TextEncoder().encode(input) : input);
  await writer.close();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value !== undefined) {
      chunks.push(value);
      size += value.length;
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Serialize a report, gzip+base64 when that is smaller than the plain JSON. */
export async function encodeReport(report: unknown): Promise<string> {
  const plain = JSON.stringify(report);
  const Ctor = (globalThis as { CompressionStream?: GzipCtor }).CompressionStream;
  if (Ctor === undefined) return plain;
  try {
    const compressed = `${GZIP_PREFIX}${toBase64(await collect(new Ctor("gzip"), plain))}`;
    return compressed.length < plain.length ? compressed : plain;
  } catch {
    return plain;
  }
}

/** Read a payload written by `encodeReport`, or a legacy plain-JSON row. */
export async function decodeReport(payload: string): Promise<string> {
  if (!payload.startsWith(GZIP_PREFIX)) return payload;
  const Ctor = (globalThis as { DecompressionStream?: GzipCtor }).DecompressionStream;
  if (Ctor === undefined) {
    throw new Error("A stored report is compressed but this runtime cannot decompress it.");
  }
  const bytes = await collect(new Ctor("gzip"), fromBase64(payload.slice(GZIP_PREFIX.length)));
  return new TextDecoder().decode(bytes);
}
