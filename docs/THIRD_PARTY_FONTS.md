# Third-Party Fonts

## LXGW WenKai

This project uses a subset of LXGW WenKai v1.530, distributed under the SIL Open Font License 1.1 (OFL-1.1). The upstream copyright notices are `Copyright 2021-2026 LXGW` and `Copyright 2020 The Klee Project Authors`; the upstream reserved font names remain reserved by their owners. The font is provided under OFL-1.1, without warranty; the license permits use, study, modification, and redistribution subject to its conditions. This modified subset does not use an upstream reserved font name. The application family name `HanmoKai` identifies this locally subsetted build.

The shipped WOFF2 subset contains all Unicode characters found in `apps/web/src/`, `packages/core-sim/src/`, and `apps/web/index.html`, printable ASCII, the requested Chinese punctuation and UI symbols, plus a curated set of common surnames, historical names, and character-name glyphs for custom faction input. It is generated from the v1.530 regular TTF release asset.

Reproduce from the repository root after placing the official `LXGWWenKai-Regular.ttf` release file at `research/rom-analysis/v3-3-1-font-build/LXGWWenKai-Regular.ttf` and generating the sorted, deduplicated UTF-8 `chars.txt` there:

```sh
uvx --with brotli --from fonttools pyftsubset research/rom-analysis/v3-3-1-font-build/LXGWWenKai-Regular.ttf --text-file=research/rom-analysis/v3-3-1-font-build/chars.txt --output-file=apps/web/public/fonts/lxgw-wenkai-subset.woff2 --flavor=woff2 --layout-features='*'
```

The copyright and license notices from the upstream font distribution apply to this subset. The upstream OFL text is available in the release distribution; this project does not modify or replace that license.
