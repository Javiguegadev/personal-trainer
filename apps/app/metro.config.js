// Metro (every JavaScript bundle: dev server, web export, EAS builds and updates).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const { assertReleaseEnv } = require('./scripts/release-env');

// A release bundle without the production values, or with the mock backend, fails here (spec 018 AC3).
assertReleaseEnv(process.env);

// Expo's default config plus Sentry's serializer, which gives each bundle and its source map the same
// Debug ID, so error reports point at the TypeScript lines (spec 018 AC13).
module.exports = getSentryExpoConfig(__dirname);
