// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The generated native projects (android/, ios/) hold hundreds of thousands of build
// files (C++ objects under .cxx, Gradle output). Metro never needs them, and crawling
// them stalls startup. Library sources in node_modules stay visible; only their build output is skipped.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nativeBuild = [
  ...['android', 'ios'].map((dir) => new RegExp(`^${escape(path.join(__dirname, dir))}[\\\\/]`)),
  // Gradle also builds each native library in place: node_modules/<lib>/android/build, .cxx, .gradle.
  /[\\/]android[\\/](build|\.cxx|\.gradle)[\\/]/,
];
const existing = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(existing) ? existing : existing ? [existing] : []), ...nativeBuild];

module.exports = config;
