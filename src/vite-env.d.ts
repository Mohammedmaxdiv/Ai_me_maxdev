/// <reference types="vite/client" />

declare module 'seek-bzip' {
  const bzip: {
    decode: (input: Uint8Array) => Uint8Array;
  };
  export default bzip;
}

declare module 'node-unrar-js/esm/js/unrar.wasm?url' {
  const src: string;
  export default src;
}
