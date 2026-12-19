import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  { ignores: [".next/**", "node_modules/**", "dist/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // The homelab worker bundles these files with esbuild and runs them in
    // plain Node: no Next.js runtime, no cookie-based Supabase clients.
    files: ["worker/**/*.ts", "lib/agent.ts", "lib/leancrawl.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["next", "next/*"], message: "Worker code runs outside Next.js." },
            { group: ["**/supabase/*", "@/lib/supabase/*"], message: "Use a service-role client from @supabase/supabase-js in the worker." },
          ],
        },
      ],
    },
  },
];

export default eslintConfig;
