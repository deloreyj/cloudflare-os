import { PurgeCSS } from "purgecss";

// Scan dependency code as well as our TSX, so component variants are retained even
// when they are not visible in the initial screen. Never prune the app stylesheet.
export function pruneKumoCss() {
  return {
    name: "prune-kumo-css",
    async generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(item => item.type === "chunk");
      const ids = new Set(chunks.flatMap(chunk => Object.keys(chunk.modules)));
      const content = [...ids].filter(id => !id.includes(".css")).map(id => ({
        raw: this.getModuleInfo(id)?.code ?? "", extension: "js",
      }));
      let replaced = 0;
      for (const chunk of chunks) {
        const literals = [];
        const visit = node => {
          if (!node || typeof node !== "object") return;
          const text = node.type === "Literal" ? node.value :
            node.type === "TemplateLiteral" && node.expressions.length === 0 ? node.quasis[0].value.cooked : undefined;
          if (typeof text === "string" && text.includes("@layer properties") && text.includes("--color-kumo")) {
            literals.push({ start: node.start, end: node.end, value: text });
          }
          for (const value of Object.values(node)) {
            if (Array.isArray(value)) value.forEach(visit);
            else if (value && typeof value === "object") visit(value);
          }
        };
        visit(this.parse(chunk.code));
        for (const literal of literals.sort((a, b) => b.start - a.start)) {
          const [result] = await new PurgeCSS().purge({
            content,
            css: [{ raw: literal.value }],
            defaultExtractor: source => source.match(/[^<>"'`\s]+/g) ?? [],
            safelist: {
              standard: ["html", "body", "root", "host"],
              greedy: [/^data-/, /^aria-/, /:focus/, /:hover/, /:active/, /:disabled/],
            },
            // Preserve custom properties, fonts and animations used indirectly.
            variables: false, fontFace: false, keyframes: false,
          });
          chunk.code = chunk.code.slice(0, literal.start) + JSON.stringify(result.css) + chunk.code.slice(literal.end);
          replaced++;
        }
        if (chunk.code.length > 512 * 1024) {
          this.error(`${chunk.fileName} exceeds the Workshop file limit (${chunk.code.length} > 524288 UTF-16 code units).`);
        }
      }
      if (replaced !== 1) this.error(`Expected one standalone Kumo stylesheet, found ${replaced}. Review CSS pruning after dependency updates.`);
    },
  };
}
