// @ts-check
import { defineConfig } from "astro/config";

export default defineConfig({
	site: "https://acak.gareth.my.id",
	vite: {
		build: {
			// the CSP in public/_headers allows no inline scripts, so page scripts always ship as files
			assetsInlineLimit: (file) => (file.endsWith(".js") ? false : undefined),
		},
	},
});
