/**
 * expo-sqlite compiles SQLite from source and downloads the amalgamation zip
 * from sqlite.org during the Gradle build. EAS builders cannot reach that host
 * (java.net.SocketException: Network is unreachable), which fails the build
 * after every other task has already compiled.
 *
 * Its download task sets overwrite(false), so placing the file at its
 * destination first makes it skip the request. The destination directory comes
 * from REACT_NATIVE_DOWNLOADS_DIR, which eas.json sets for every build profile;
 * with that unset, local builds download as usual and this does nothing.
 */

const fs = require('fs');
const path = require('path');

const downloadsDir = process.env.REACT_NATIVE_DOWNLOADS_DIR;
if (!downloadsDir) {
  console.log('[seed-sqlite] REACT_NATIVE_DOWNLOADS_DIR unset; leaving the download to Gradle.');
  process.exit(0);
}

const root = path.join(__dirname, '..');
const gradleFile = path.join(root, 'node_modules/expo-sqlite/android/build.gradle');

// Read the version expo-sqlite actually asks for, so an SDK upgrade that bumps
// it fails here with an explanation instead of silently going back to the net.
const version = fs.readFileSync(gradleFile, 'utf8').match(/SQLITE_VERSION\s*=\s*'(\d+)'/)?.[1];
if (!version) {
  throw new Error(`[seed-sqlite] Could not read SQLITE_VERSION from ${gradleFile}`);
}

const name = `sqlite-amalgamation-${version}.zip`;
const vendored = path.join(root, 'vendor', name);

if (!fs.existsSync(vendored)) {
  throw new Error(
    `[seed-sqlite] expo-sqlite now wants SQLite ${version}, but mobile/vendor/${name} `
    + `is missing. Download https://www.sqlite.org/2024/${name} into mobile/vendor/ and commit it.`
  );
}

fs.mkdirSync(downloadsDir, { recursive: true });
fs.copyFileSync(vendored, path.join(downloadsDir, name));
console.log(`[seed-sqlite] Placed ${name} in ${downloadsDir}`);
