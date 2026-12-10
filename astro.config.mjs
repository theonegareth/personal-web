// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

// https://astro.build/config
export default defineConfig({
	site: "https://theonegareth.com",
	integrations: [sitemap()],
	vite: {
		build: {
			// the CSP in public/_headers allows no inline scripts, so page scripts always ship as files
			assetsInlineLimit: (file) => (file.endsWith(".js") ? false : undefined),
		},
	},
	markdown: {
		shikiConfig: { themes: { light: "github-light", dark: "github-dark" } },
	},
});
