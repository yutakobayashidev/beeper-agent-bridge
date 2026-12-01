import { configDefaults, defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  test: {
    exclude: [...configDefaults.exclude, ".direnv/**"],
  },
  fmt: {
    ignorePatterns: ["**/*.md", ".direnv/**"],
    printWidth: 120,
  },
  lint: {
    categories: {
      correctness: "error",
      suspicious: "warn",
    },
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    ignorePatterns: ["node_modules", ".direnv"],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
  },
});
