// Fetches the iOS SDK for build-windows.mjs and repairs what a Windows checkout breaks:
// symlinks arrive as small text files, and line endings get rewritten.
//   node ios/setup-sdk-windows.mjs
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { constants, createZstdDecompress } from 'node:zlib';

const SDK = 'iPhoneOS26.2.sdk';
const root = join(homedir(), 'socket-toolchain');
const repo = join(root, 'sdks');
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });

if (!existsSync(join(repo, '.git'))) {
  mkdirSync(root, { recursive: true });
  execFileSync('git', ['-c', 'core.longpaths=true', '-c', 'core.autocrlf=false', 'clone', '-q', '--depth', '1',
    '--filter=blob:none', '--sparse', 'https://github.com/xybp888/iOS-SDKs', repo], { stdio: 'inherit' });
}
git('config', 'core.longpaths', 'true');
git('config', 'core.autocrlf', 'false');
git('sparse-checkout', 'set', SDK);

let links = git('ls-files', '-s', SDK).split('\n').filter((l) => l.startsWith('120000')).map((l) => l.split('\t')[1]);
const total = links.length;
// A link may point at another link, so go round until a pass makes no progress.
for (let progressed = true; progressed && links.length;) {
  progressed = false;
  const left = [];
  for (const path of links) {
    const file = join(repo, path);
    if (lstatSync(file).isDirectory()) { progressed = true; continue; }
    const target = resolve(dirname(file), readFileSync(file, 'utf8').trim());
    if (!target.startsWith(join(repo, SDK)) || !existsSync(target)) { left.push(path); continue; }
    if (lstatSync(target).isFile() && links.includes(target.slice(repo.length + 1).replaceAll('\\', '/'))) { left.push(path); continue; }
    rmSync(file);
    cpSync(target, file, { recursive: true });
    progressed = true;
  }
  links = left;
}

function unix(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) unix(path);
    else if (/\.(swiftinterface|modulemap|apinotes|tbd|h)$/.test(entry.name)) {
      const text = readFileSync(path, 'latin1');
      if (text.includes('\r\n')) writeFileSync(path, text.replaceAll('\r\n', '\n'), 'latin1');
    }
  }
}
unix(join(repo, SDK));

// Two complete Swift library lists, from the Theos SDK (the big dump above leaves Swift functions out).
const ref = join(root, 'ref');
mkdirSync(ref, { recursive: true });
for (const name of ['libswiftUIKit.tbd', 'libswiftWebKit.tbd']) {
  const response = await fetch(`https://raw.githubusercontent.com/theos/sdks/master/iPhoneOS16.5.sdk/usr/lib/swift/${name}`);
  if (!response.ok) throw new Error(`could not fetch ${name}: ${response.status}`);
  writeFileSync(join(ref, name), (await response.text()).replaceAll('\r\n', '\n'));
}

// The linker: Swift's own lld cannot target iOS, so take LLVM's.
const llvm = join(root, 'llvm-dl');
const release = 'clang+llvm-23.1.7-x86_64-pc-windows-msvc';
if (!existsSync(join(llvm, release, 'bin', 'lld.exe'))) {
  mkdirSync(llvm, { recursive: true });
  const archive = join(llvm, 'llvm.tar.zst');
  execFileSync('curl.exe', ['-fL', '--retry', '3', '-o', archive,
    `https://github.com/llvm/llvm-project/releases/download/llvmorg-23.1.7/${release}.tar.zst`], { stdio: 'inherit' });
  const tar = spawn('tar.exe', ['-xf', '-', `${release}/bin/lld.exe`], { cwd: llvm, stdio: ['pipe', 'inherit', 'inherit'] });
  const unpack = createZstdDecompress({ params: { [constants.ZSTD_d_windowLogMax]: 31 } });
  await pipeline(createReadStream(archive), unpack, tar.stdin);
  rmSync(archive);
}
console.log(`SDK ready at ${join(repo, SDK)}: ${total - links.length} of ${total} links repaired`);
