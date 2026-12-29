// Builds Socket on Blink, on Windows. Socket's own shell is compiled into a library and put inside a
// prebuilt Blink app (github.com/Mr-Drinking/Chromium-iOS, BSD-3), which supplies only the engine.
//   node ios/build-blink.mjs
// Needs the toolchain from build-windows.mjs, and uv. SOCKET_BLINK_IPA points at the downloaded base.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK_RULES } from '../core/block.js';

const ios = fileURLToPath(new URL('.', import.meta.url));
const app = join(ios, '..');
const out = join(ios, 'build-blink');
const toolchain = join(homedir(), 'socket-toolchain');
const base = process.env.SOCKET_BLINK_IPA
  ?? join(homedir(), 'Downloads', 'Chromium-blink', 'Chromium-160.0.8184.0-sideload-1.ipa');
const BASE_SHA256 = 'e35d0d084e6114cd611766fec3b0d92ecd06dd3216f00d1c3483b3cd28bee130';

if (!existsSync(base)) throw new Error(`Blink base app not found at ${base}`);
if (createHash('sha256').update(readFileSync(base)).digest('hex') !== BASE_SHA256) throw new Error('The base app is not the expected release');

const chains = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Swift', 'Toolchains');
const swift = process.env.SOCKET_SWIFT ?? readdirSync(chains).sort().reverse().map((n) => join(chains, n, 'usr', 'bin')).find((d) => existsSync(join(d, 'swiftc.exe')));
const sdk = process.env.SOCKET_SDK ?? join(toolchain, 'sdks', 'iPhoneOS26.2.sdk');
const llvm = join(toolchain, 'llvm-dl');
const linker = process.env.SOCKET_LLD ?? readdirSync(llvm).map((d) => join(llvm, d, 'bin', 'lld.exe')).find(existsSync);
const run = (exe, args) => execFileSync(exe, args, { cwd: app, stdio: 'inherit' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

console.log('1/4 interface');
run(process.execPath, ['build.mjs']);
run(process.execPath, ['ios/prepare.mjs']);
for (const file of ['mobile.html', 'autoplay.js', 'cookies.js']) copyFileSync(join(ios, 'Generated', file), join(out, file));
// Tells the interface which engine it is on.
const hostScript = readFileSync(join(ios, 'Socket', 'host.js'), 'utf8');
if (!hostScript.includes("platform: 'ios',")) throw new Error('host.js changed: cannot mark it as Blink');
writeFileSync(join(out, 'host.js'), hostScript.replace("platform: 'ios',", "platform: 'ios', engine: 'blink',"));
writeFileSync(join(out, 'blocked.txt'), BLOCK_RULES.map((rule) => rule.domain).join('\n'));
copyFileSync(join(app, 'assets', 'icon-1024.png'), join(out, 'icon.png'));
copyFileSync(join(ios, 'Blink', 'engine.json'), join(out, 'engine.json'));

console.log('2/4 compiling');
// Socket's shell, minus its own app entry. WebKit stays for private tabs.
const skipped = new Set(['App.swift']);
const sources = readdirSync(join(ios, 'Socket')).filter((f) => f.endsWith('.swift') && !skipped.has(f)).map((f) => join(ios, 'Socket', f));
run(join(swift, 'swiftc.exe'), [
  '-target', 'arm64-apple-ios17.0', '-sdk', sdk, '-swift-version', '5', '-module-name', 'SocketBlink',
  '-parse-as-library', '-O', '-wmo', '-emit-object', '-runtime-compatibility-version', 'none',
  '-module-cache-path', join(toolchain, 'mc'), ...sources, join(ios, 'Blink', 'BlinkEngine.swift'), join(ios, 'Blink', 'EngineCalls.swift'), '-o', join(out, 'socket.o'),
]);
run(join(swift, 'clang.exe'), ['-target', 'arm64-apple-ios17.0', '-isysroot', sdk, '-O2', '-c', join(ios, 'Blink', 'start.m'), '-o', join(out, 'start.o')]);

console.log('3/4 linking');
run(linker, [
  '-flavor', 'ld64.lld', '-dylib', '-install_name', '@executable_path/Frameworks/SocketBlink.dylib',
  '-arch', 'arm64', '-platform_version', 'ios', '17.0', '26.2', '-syslibroot', sdk,
  '-L', join(toolchain, 'ref'), '-lswiftUIKit', '-lswiftWebKit',
  '-L', join(sdk, 'usr', 'lib'), '-L', join(sdk, 'usr', 'lib', 'swift'), '-F', join(sdk, 'System', 'Library', 'Frameworks'),
  '-lSystem', '-lobjc', '-framework', 'Foundation', '-framework', 'UIKit', '-framework', 'WebKit', '-framework', 'Security', '-framework', 'LocalAuthentication',
  '-rpath', '/usr/lib/swift',
  '-U', '_$sSo8UIActionC5UIKitE5title8subtitle5image13selectedImage10identifier20discoverabilityTitle10attributes5state7handlerABSS_SSSgSo7UIImageCSgAPSo0A10IdentifieraSgAMSo23UIMenuElementAttributesVSo0pQ5StateVyABctcfC',
  '-dead_strip', '-adhoc_codesign', join(out, 'socket.o'), join(out, 'start.o'), '-o', join(out, 'SocketBlink.dylib'),
]);

console.log('4/4 packing (the engine is large, this takes a minute)');
run('uv', ['run', '--quiet', '--no-project', '--python', '3.12', '--with', 'pillow', 'python', '-I',
  join(ios, 'blink-pack.py'), base, join(out, 'Socket-Blink.ipa'), out]);
