import globals from "globals";

export default [
  { ignores: ["node_modules/"] },
  {
    files: ["js/**/*.js"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.browser, pdfjsLib: "readonly", PDFLib: "readonly", Tesseract: "readonly", JSZip: "readonly" }
    },
    rules: { "no-unused-vars": "warn", "no-undef": "error", "no-empty": "error", "no-shadow": "warn" }
  },
  { files: ["js/pwa.js"], languageOptions: { sourceType: "script", globals: globals.browser } },
  { files: ["sw.js"], languageOptions: { globals: globals.serviceworker } },
  { files: ["test/**/*.js", "scripts/**/*.mjs", "eslint.config.js"], languageOptions: { globals: globals.node } }
];
