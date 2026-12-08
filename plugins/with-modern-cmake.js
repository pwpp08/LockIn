const { withAppBuildGradle } = require('expo/config-plugins');

// The app's autolinked C++ build writes object files whose relative paths alone pass
// Windows' 260-character limit. The ninja bundled with the SDK's default CMake (3.22.1)
// isn't long-path aware; the one in newer SDK CMake packages is. Gradle downloads the
// requested version on the first build. Only matters on Windows; harmless elsewhere.
const CMAKE_VERSION = '3.31.6';

module.exports = function withModernCmake(config) {
  return withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('externalNativeBuild {\n        cmake {\n            version')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /^android \{\n/m,
        `android {\n    externalNativeBuild {\n        cmake {\n            version "${CMAKE_VERSION}"\n        }\n    }\n`,
      );
    }
    return mod;
  });
};
