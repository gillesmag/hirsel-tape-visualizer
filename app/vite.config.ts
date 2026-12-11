import tailwindcss from "@tailwindcss/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	// Served on the tailnet by `tailscale serve --https=5180` in front of 127.0.0.1:5180.
	server: { allowedHosts: [".ts.net"] },
});
