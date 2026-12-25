import config from '@book000/eslint-config'

export default [
  ...config,
  {
    files: ['**/*.ts'],
    languageOptions: {
      // tsconfig.json covers src/ only
      parserOptions: { project: ['tsconfig.test.json'] },
    },
  },
]
