/// <reference types="vite/client" />
import { FONT_MANIFEST } from './assets/fontManifest.js';

export const FONT_STACK = "'HanmoKai', 'LXGW WenKai', 'Kaiti SC', 'STKaiti', 'KaiTi', 'Songti SC', 'Noto Serif CJK SC', serif";

export function loadHanmoFont() {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !('fonts' in document)) return;
  const fontUrl = `${import.meta.env.BASE_URL}${FONT_MANIFEST.file}`;
  const face = new FontFace(FONT_MANIFEST.family, `url(${fontUrl}) format('woff2')`, {
    weight: '400 700',
    style: 'normal',
    display: 'swap',
  });
  (document.fonts as FontFaceSet & { add(font: FontFace): FontFace }).add(face);
  void face.load().then(() => {
    window.dispatchEvent(new CustomEvent('hanmokai-loaded'));
  }).catch(() => {});
}
