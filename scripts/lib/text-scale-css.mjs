/**
 * Every font-size / fixed line-height of the app follows `--lvt-text` (src/lib/textSize.js), so the person's
 * own "Cỡ chữ" choice works and the phone's system font size (Android WebView textZoom) can be cancelled out.
 * CSS keeps plain px values: this PostCSS plugin wraps them at build time.
 */
const LENGTH = /(^|[\s(,+*/-])\d*\.?\d+(px|rem)\b/;

/** @param {string} prop @param {string} value */
export function scaleTextValue(prop, value) {
  if (prop !== 'font-size' && prop !== 'line-height') return value;
  if (value.includes('--lvt-text') || !LENGTH.test(value)) return value;
  return `calc((${value}) * var(--lvt-text, 1))`;
}

export function textScaleCss() {
  return {
    postcssPlugin: 'lvt-text-scale',
    /** @param {{ prop: string, value: string }} decl */
    Declaration(decl) {
      const next = scaleTextValue(decl.prop.toLowerCase(), decl.value);
      if (next !== decl.value) decl.value = next;
    },
  };
}
textScaleCss.postcss = true;
