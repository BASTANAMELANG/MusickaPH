import fs from 'node:fs';
import path from 'node:path';

const [, , versionNameArg, versionCodeArg] = process.argv;

if (!versionNameArg || !/^\d+\.\d+\.\d+$/.test(versionNameArg)) {
  console.error('Usage: node scripts/bump-version.mjs <versionName> [versionCode]');
  console.error('Example: node scripts/bump-version.mjs 1.2.2 5');
  process.exit(1);
}

const versionJsonPath = path.resolve('public/version.json');
const gradlePath = path.resolve('android/app/build.gradle');

const versionJson = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
const nextCode = versionCodeArg ? Number.parseInt(versionCodeArg, 10) : Number(versionJson.versionCode || 0) + 1;

if (!Number.isFinite(nextCode) || nextCode <= 0) {
  console.error('Invalid versionCode:', versionCodeArg);
  process.exit(1);
}

versionJson.versionCode = nextCode;
versionJson.versionName = versionNameArg;
versionJson.minVersionCode = nextCode;
versionJson.apkUrl = `https://github.com/BASTANAMELANG/MusickaPH/releases/download/v${versionNameArg}/MusickaPH-v${versionNameArg}.apk`;

fs.writeFileSync(versionJsonPath, JSON.stringify(versionJson, null, 2) + '\n', 'utf8');

let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${nextCode}`);
gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionNameArg}"`);
fs.writeFileSync(gradlePath, gradle, 'utf8');

console.log(`Bumped to v${versionNameArg} (versionCode ${nextCode})`);
console.log(`- Updated ${versionJsonPath}`);
console.log(`- Updated ${gradlePath}`);
