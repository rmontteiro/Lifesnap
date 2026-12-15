const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '../..');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * Also watch the monorepo root so `@lifesnap/shared` resolves from ../../shared.
 */
const config = {
  watchFolders: [repoRoot],
  resolver: {
    extraNodeModules: new Proxy(
      {
        '@lifesnap/shared': path.resolve(repoRoot, 'shared'),
      },
      {
        get: (target, name) =>
          target[name] ?? path.join(repoRoot, 'node_modules', name),
      }
    ),
    nodeModulesPaths: [
      path.resolve(projectRoot, 'node_modules'),
      path.resolve(repoRoot, 'node_modules'),
    ],
  },
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
