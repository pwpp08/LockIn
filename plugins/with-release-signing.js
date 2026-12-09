// Signs release APKs with keys/lockin.keystore (kept outside the generated android/
// folder). Every version must carry the same signature, or Android refuses to
// install an update over the app that's already on the phone.
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            storeFile file('../../keys/lockin.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let gradle = mod.modResults.contents;
    if (!gradle.includes("keys/lockin.keystore")) {
      gradle = gradle.replace(/signingConfigs\s*\{/, (m) => m + SIGNING);
      gradle = gradle.replace(
        /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
        '$1signingConfig signingConfigs.release',
      );
    }
    mod.modResults.contents = gradle;
    return mod;
  });
};
