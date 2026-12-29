// Builds Socket-unsigned.ipa on Windows, no Mac and no Xcode: the Swift for Windows compiler,
// LLVM's lld linker, and a copy of the iOS SDK. iloader signs the result while installing it.
//   node ios/build-windows.mjs
// SOCKET_SDK overrides the SDK folder, SOCKET_SWIFT the folder that holds swiftc.exe.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ios = fileURLToPath(new URL('.', import.meta.url));
const app = join(ios, '..');
const out = join(ios, 'build');
const bundle = join(out, 'Socket.app');
const MIN_IOS = '17.0';
const BUNDLE_ID = 'app.socket.browser';

function findSwift() {
  if (process.env.SOCKET_SWIFT) return process.env.SOCKET_SWIFT;
  for (const root of [join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Swift'), 'C:\\Program Files\\Swift']) {
    const chains = join(root, 'Toolchains');
    if (!existsSync(chains)) continue;
    for (const name of readdirSync(chains).sort().reverse()) {
      const bin = join(chains, name, 'usr', 'bin');
      if (existsSync(join(bin, 'swiftc.exe'))) return bin;
    }
  }
  throw new Error('Swift for Windows not found. Install it with: winget install Swift.Toolchain');
}

const swift = findSwift();
const sdk = process.env.SOCKET_SDK ?? join(homedir(), 'socket-toolchain', 'sdks', 'iPhoneOS26.2.sdk');
if (!existsSync(join(sdk, 'SDKSettings.json'))) throw new Error(`iOS SDK not found at ${sdk}`);

const run = (exe, args, cwd = app) => execFileSync(exe, args, { cwd, stdio: 'inherit' });

console.log('1/4 interface');
run(process.execPath, ['build.mjs']);
run(process.execPath, ['ios/prepare.mjs']);

console.log('2/4 compiling Swift');
rmSync(out, { recursive: true, force: true });
mkdirSync(bundle, { recursive: true });
const sources = readdirSync(join(ios, 'Socket')).filter((f) => f.endsWith('.swift')).map((f) => join(ios, 'Socket', f));
const object = join(out, 'Socket.o');
run(join(swift, 'swiftc.exe'), [
  '-target', `arm64-apple-ios${MIN_IOS}`, '-sdk', sdk, '-swift-version', '5',
  '-module-name', 'Socket', '-parse-as-library', '-O', '-wmo', '-emit-object',
  '-runtime-compatibility-version', 'none', '-module-cache-path', join(homedir(), 'socket-toolchain', 'mc'),
  ...sources, '-o', object,
]);

console.log('3/4 linking');
// The lld that ships with Swift for Windows refuses to target iOS, so use the one from LLVM itself.
const llvm = join(homedir(), 'socket-toolchain', 'llvm-dl');
const linker = process.env.SOCKET_LLD ?? readdirSync(llvm).map((d) => join(llvm, d, 'bin', 'lld.exe')).find(existsSync);
if (!linker) throw new Error('LLVM linker not found. Run: node ios/setup-sdk-windows.mjs');
run(linker, [
  '-flavor', 'ld64.lld',
  '-arch', 'arm64', '-platform_version', 'ios', MIN_IOS, '26.2', '-syslibroot', sdk,
  // This SDK copy lists no Swift functions for UIKit and WebKit; these two complete lists come first.
  '-L', join(homedir(), 'socket-toolchain', 'ref'), '-lswiftUIKit', '-lswiftWebKit',
  '-L', join(sdk, 'usr', 'lib'), '-L', join(sdk, 'usr', 'lib', 'swift'),
  '-F', join(sdk, 'System', 'Library', 'Frameworks'),
  '-lSystem', '-lobjc', '-framework', 'Foundation', '-framework', 'UIKit', '-framework', 'WebKit', '-framework', 'Security', '-framework', 'LocalAuthentication',
  '-rpath', '/usr/lib/swift',
  // UIAction's iOS 17 initialiser is in neither library list, so the phone resolves it at launch.
  '-U', '_$sSo8UIActionC5UIKitE5title8subtitle5image13selectedImage10identifier20discoverabilityTitle10attributes5state7handlerABSS_SSSgSo7UIImageCSgAPSo0A10IdentifieraSgAMSo23UIMenuElementAttributesVSo0pQ5StateVyABctcfC', '-dead_strip', '-adhoc_codesign', object, '-o', join(bundle, 'Socket'),
]);

console.log('4/4 packing the app');
const generated = join(ios, 'Generated');
for (const file of ['mobile.html', 'autoplay.js', 'cookies.js']) copyFileSync(join(generated, file), join(bundle, file));
copyFileSync(join(ios, 'Socket', 'host.js'), join(bundle, 'host.js'));

// No asset compiler here, so the icons ship as plain PNGs.
const source = join(app, 'assets', 'icon-1024.png');
for (const [name, size] of [['AppIcon60x60@2x.png', 120], ['AppIcon60x60@3x.png', 180]]) {
  run('powershell.exe', ['-NoProfile', '-Command',
    'Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Image]::FromFile($env:SRC); ' +
    '$b=New-Object System.Drawing.Bitmap([int]$env:SIZE,[int]$env:SIZE); $g=[System.Drawing.Graphics]::FromImage($b); ' +
    "$g.InterpolationMode='HighQualityBicubic'; $g.DrawImage($i,0,0,[int]$env:SIZE,[int]$env:SIZE); " +
    '$b.Save($env:DST,[System.Drawing.Imaging.ImageFormat]::Png)',
  ], (Object.assign(process.env, { SRC: source, DST: join(bundle, name), SIZE: String(size) }), app));
}

const values = {
  EXECUTABLE_NAME: 'Socket', PRODUCT_NAME: 'Socket', PRODUCT_MODULE_NAME: 'Socket',
  PRODUCT_BUNDLE_IDENTIFIER: BUNDLE_ID, MARKETING_VERSION: '0.1.0', CURRENT_PROJECT_VERSION: '1',
};
const extra = `	<key>MinimumOSVersion</key><string>${MIN_IOS}</string>
	<key>CFBundleSupportedPlatforms</key><array><string>iPhoneOS</string></array>
	<key>DTPlatformName</key><string>iphoneos</string>
	<key>UIDeviceFamily</key><array><integer>1</integer></array>
	<key>CFBundleIcons</key><dict><key>CFBundlePrimaryIcon</key><dict>
		<key>CFBundleIconFiles</key><array><string>AppIcon60x60</string></array></dict></dict>
</dict>
</plist>`;
const plist = readFileSync(join(ios, 'Socket', 'Info.plist'), 'utf8')
  .replace(/\$\((\w+)\)/g, (all, key) => values[key] ?? all)
  .replace(/<\/dict>\s*<\/plist>\s*$/, () => extra);
if (plist.includes('$(')) throw new Error('Info.plist still has an unfilled variable');
writeFileSync(join(bundle, 'Info.plist'), plist);
writeFileSync(join(bundle, 'PkgInfo'), 'APPL????');

/* A small zip writer, so the program keeps its "executable" bit, which Windows zip tools drop. */
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const { name, data, mode } of files) {
    const id = Buffer.from(name), packed = deflateRawSync(data), sum = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(sum, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(id.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE((3 << 8) | 20, 4); head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE((mode << 16) >>> 0, 38); entry.writeUInt32LE(offset, 42);
    parts.push(head, id, packed);
    central.push(entry, id);
    offset += head.length + id.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const ipa = join(out, 'Socket-unsigned.ipa');
writeFileSync(ipa, zip(readdirSync(bundle).map((name) => ({
  name: `Payload/Socket.app/${name}`, data: readFileSync(join(bundle, name)), mode: name === 'Socket' ? 0o100755 : 0o100644,
}))));
console.log(`built ${ipa} (${(readFileSync(ipa).length / 1024).toFixed(0)} KB)`);
