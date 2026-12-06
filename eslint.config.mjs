import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The live demos build on their own from coere-v2's source (demos/build.mjs).
    "demos/**",
    "public/preview/live/**",
    // coere-v2's apps/cloud, built and copied in by npm run sync:cloud.
    "vendor/**",
    "public/app-assets/**",
  ]),
]);

export default eslintConfig;
