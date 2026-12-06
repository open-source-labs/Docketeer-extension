const project = (name, options) => ({
  displayName: name,
  roots: [`<rootDir>/tests/jest/${name}`],
  testMatch: ['**/*.test.[jt]s?(x)'],
  transform: { '^.+\\.(?:[jt]sx?|mjs)$': '<rootDir>/tests/jest/support/transform.cjs' },
  clearMocks: true,
  ...options,
});

const nodeOptions = {
  testEnvironment: 'node',
  modulePaths: ['<rootDir>/backend/node_modules'],
  setupFilesAfterEnv: ['<rootDir>/tests/jest/support/backend-setup.cjs'],
};

module.exports = {
  projects: [
    project('backend', nodeOptions),
    project('ui', {
      testEnvironment: 'jsdom',
      // Exercise the ESM distributions used by routing and charts.
      transformIgnorePatterns: ['/node_modules/(?!react-router/|@remix-run/route-pattern/|cookie-es/|react-chartjs-2/)'],
      modulePaths: ['<rootDir>/ui/node_modules'],
      setupFilesAfterEnv: ['<rootDir>/tests/jest/support/ui-setup.cjs'],
      moduleNameMapper: {
        '^react($|/.*)': '<rootDir>/ui/node_modules/react$1',
        '^react-dom($|/.*)': '<rootDir>/ui/node_modules/react-dom$1',
        '\\.css$': '<rootDir>/tests/jest/support/styleMock.js',
        '\\.(png|svg|webp)(\\?no-inline)?$': '<rootDir>/tests/jest/support/fileMock.js',
      },
    }),
  ],
};
