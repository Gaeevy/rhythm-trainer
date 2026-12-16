import globals from "globals";

export default [
    { ignores: [".venv/", ".venv-backend/", "_site/", "_backend_site/", "generated/", "assets/"] },
    {
        files: ["**/*.{js,mjs}"],
        rules: {
            "no-const-assign": "error",
            "no-dupe-keys": "error",
            "no-duplicate-imports": "error",
            "no-unreachable": "error",
            "no-undef": "error",
            "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true }],
        },
    },
    {
        files: ["src/**/*.js"],
        languageOptions: { globals: globals.browser },
    },
    {
        files: ["eslint.config.js", "scripts/**/*.{js,mjs}", "test/**/*.js"],
        languageOptions: { globals: globals.nodeBuiltin },
    },
    {
        // Playwright evaluates callbacks in the page as part of these scripts.
        files: ["scripts/browser/*.mjs"],
        languageOptions: { globals: globals.browser },
    },
];
