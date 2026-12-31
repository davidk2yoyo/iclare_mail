import { readFileSync } from "node:fs";
import { build } from "vite";

const fonts = {
  roboto: "@fontsource-variable/roboto/files/roboto-latin-wght-normal",
  "open-sans":
    "@fontsource-variable/open-sans/files/open-sans-latin-wght-normal",
  montserrat:
    "@fontsource-variable/montserrat/files/montserrat-latin-wght-normal",
  lato: "@fontsource/lato/files/lato-latin-400-normal",
  "lato-bold": "@fontsource/lato/files/lato-latin-700-normal",
};

// Native packages have a separate entry. Do not initialize the example workspace.
await build({
  mode: "desktop",
  configFile: false,
  plugins: [
    {
      name: "mail-fonts",
      generateBundle() {
        for (const [name, path] of Object.entries(fonts))
          this.emitFile({
            type: "asset",
            fileName: "fonts/" + name + ".woff2",
            source: readFileSync("node_modules/" + path + ".woff2"),
          });
      },
    },
    {
      name: "desktop-entry",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          if (!html.includes('src="/src/main.tsx"'))
            throw Error("Missing app entry");
          return html.replace('src="/src/main.tsx"', 'src="/src/desktop.tsx"');
        },
      },
    },
  ],
  build: {
    rollupOptions: {
      output: { entryFileNames: "assets/desktop-[hash].js" },
    },
  },
});
