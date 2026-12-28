import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? './',
  plugins: [react(), {
    name: 'offline-react-output',
    apply: 'build',
    renderChunk: {
      order: 'post',
      handler(code) {
        // Keep React's diagnostic ID and arguments, without an external help link.
        const output = code.replace(/https:\/\/react\.dev\/errors\//g, 'React diagnostic #')
          .replace(/; visit /g, '; ')
          .replace(/ for the full message or use the non-minified dev environment/g, '; use the local development build');
        // These are DOM identifiers, not network resources. Preserve their exact
        // runtime values using JS escapes so the static artifact has no URLs.
        return output.replace(/http:\/\/www\.w3\.org\//g, 'http:\\x2f\\x2fwww.w3.org/');
      },
    },
  }],
});
