import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

// Keep the two classic hook rules, switch off the React Compiler rules
// (they fight with Three.js code that updates objects every frame).
const KEEP = ['rules-of-hooks', 'exhaustive-deps']
const relaxedHooksRules = Object.fromEntries(
  Object.keys(reactHooks.rules ?? {})
    .filter((name) => !KEEP.includes(name))
    .map((name) => [`react-hooks/${name}`, 'off'])
)

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
      'no-useless-assignment': 'off',
      ...relaxedHooksRules,
    },
  },
])