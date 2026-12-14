import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import security from 'eslint-plugin-security';

export default [
  { ignores: ['dist/**', 'coverage/**', 'functions/_lib/ssr/**', 'functions/_lib/template.js', 'playwright-report/**', 'node_modules/**'] },
  js.configs.recommended,
  security.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_|^[A-Z]', varsIgnorePattern: '^_|^[A-Z]', ignoreRestSiblings: true }],
      // Never render raw HTML from listings or users.
      'no-restricted-syntax': ['error', { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'dangerouslySetInnerHTML is banned: render Markdown with raw HTML disabled.' }],
      'no-restricted-properties': ['error', { property: 'innerHTML', message: 'innerHTML is banned.' }],
      // Object-injection warnings are noisy on plain lookups; keep the rest of eslint-plugin-security.
      'security/detect-object-injection': 'off',
      // Flags every `x === true`-style comparison; secrets are compared in constant time where it matters (requireCron).
      'security/detect-possible-timing-attacks': 'off',
      'jsx-a11y/no-autofocus': 'off',
      'jsx-a11y/label-has-associated-control': ['error', { assert: 'either', depth: 3 }],
    },
  },
  {
    files: ['supabase/functions/**/*.js'],
    languageOptions: { globals: { ...globals.browser, Deno: 'readonly' } },
  },
  { files: ['tests/**', '**/*.test.{js,jsx}'], languageOptions: { globals: { ...globals.node, ...globals.vitest } } },
];
