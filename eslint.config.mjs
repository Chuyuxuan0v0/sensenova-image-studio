// eslint.config.mjs — ESLint flat config
// package.json 没有 "type" 字段：.js 视为 CommonJS，.mjs 为 ESM，归属必须显式声明。
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';

export default [
  // 全局忽略（与 .gitignore 保持一致）
  {
    ignores: [
      'node_modules/',
      'dist/',
      'output/',
      '.verify/',
      'logs/',
      'coverage/',
      'test-results/',
      'playwright-report/',
    ],
  },

  // 核心推荐规则，作用于所有被 lint 的文件
  js.configs.recommended,

  // Node 侧 CommonJS：serve.js / proxy.js / lib/ / tests/
  // flat config 下 .js 默认按 "module" 解析，必须显式指回 commonjs，
  // 否则 require / __dirname / module 会全部报 no-undef。
  {
    files: ['**/*.js', '**/*.cjs'],
    ignores: ['web/**'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      // 容忍 _ 前缀占位与未使用的 catch 形参，避免为 lint 而改语义
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },

  // ESM + Node：vite.config.mjs 与本文件
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },

  // 浏览器 JSX：web/src（React 19 + Vite）
  // 注意：ESLint 默认只 lint .js/.mjs/.cjs —— 正是这个 files glob 把 .jsx 拉进来；
  // espree 还需要 ecmaFeatures.jsx 才能解析 JSX 语法。
  {
    files: ['web/src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },

  // 必须最后：关闭与 Prettier 冲突的风格规则
  prettier,
];
