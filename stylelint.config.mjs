/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  ignoreFiles: [
    'dist/**',
    'dist-lib/**',
    'coverage/**',
    'node_modules/**',
    '**/*.sf.css',
    '**/*.sf',
  ],
};
