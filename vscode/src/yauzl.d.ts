declare module 'yauzl' {
  interface Entry {
    fileName: string;
    uncompressedSize: number;
    externalFileAttributes: number;
  }
  export function fromBufferPromise(bytes: Buffer, options: {strictFileNames: true}): Promise<{
    eachEntry(): AsyncIterable<Entry>;
    openReadStreamPromise(entry: Entry): Promise<NodeJS.ReadableStream>;
    close(): void;
  }>;
}
