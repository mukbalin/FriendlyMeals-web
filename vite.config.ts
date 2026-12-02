import tailwindcss from "@tailwindcss/vite"
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, loadEnv } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { cwd } from "node:process";
import { aiApiPlugin } from "./scripts/ai-api-plugin";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, cwd(), "");
  return {
    plugins: [tailwindcss(), reactRouter(), tsconfigPaths(), aiApiPlugin(env.GEMINI_API_KEY)],
  };
});
