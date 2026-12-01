const project = (name, options) => ({
  displayName: name,
  roots: [`<rootDir>/__tests__/${name}`],
  testMatch: ['**/*.test.[jt]s?(x)'],
  transform: { '^.+\\.(?:[jt]sx?|mjs)$': '<rootDir>/test/transform.cjs' },
  clearMocks: true,
  ...options,
});

const nodeOptions = {
  testEnvironment: 'node',
  modulePaths: ['<rootDir>/backend/node_modules'],
  setupFilesAfterEnv: ['<rootDir>/test/backend-setup.cjs'],
};

module.exports = {
  projects: [
    project('backend', nodeOptions),
    project('ui', {
      testEnvironment: 'jsdom',
      // Exercise the ESM distributions used by routing and charts.
      transformIgnorePatterns: ['/node_modules/(?!react-router/|@remix-run/route-pattern/|cookie-es/|react-chartjs-2/)'],
      modulePaths: ['<rootDir>/ui/node_modules'],
      setupFilesAfterEnv: ['<rootDir>/test/ui-setup.cjs'],
      moduleNameMapper: {
        '^react($|/.*)': '<rootDir>/ui/node_modules/react$1',
        '^react-dom($|/.*)': '<rootDir>/ui/node_modules/react-dom$1',
        '\\.css$': '<rootDir>/__mocks__/styleMock.js',
        '\\.(png|svg)$': '<rootDir>/__mocks__/fileMock.js',
      },
    }),
  ],
};
