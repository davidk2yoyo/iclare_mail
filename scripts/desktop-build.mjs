import { build } from "vite";

// Native packages have a separate entry. Do not initialize the example workspace.
await build({
  mode: "desktop",
  configFile: false,
  plugins: [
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
