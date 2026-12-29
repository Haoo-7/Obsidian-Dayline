/** The sponsor tip code, inlined as a data URL so it ships inside main.js. */
declare module '*.jpg' {
  const value: string;
  export default value;
}

/** Inlined PNG assets (e.g. QR codes) shipped inside main.js as data URLs. */
declare module '*.png' {
  const value: string;
  export default value;
}

declare module '*.svg' {
  const value: string;
  export default value;
}

/** Raw SVG markup; both esbuild (`text` loader) and vitest resolve this to the file's source. */
declare module '*.svg?raw' {
  const value: string;
  export default value;
}

/** Raw Markdown source; esbuild (`text` loader) and Vitest resolve this to the file's contents. */
declare module '*.md?raw' {
  const value: string;
  export default value;
}
