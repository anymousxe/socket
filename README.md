<p align="center"><img src="docs/banner.svg" alt="Socket, a small black and white browser" width="100%"></p>

<p align="center">
A browser for Windows, Linux and iPhone with ad blocking, a history you can walk through like a map,<br>
site timers, page tools, games, and a wall socket that blinks at you.
</p>

<p align="center">
<a href="https://github.com/anymousxe/socket/releases/latest/download/Socket-windows-setup.exe"><img src="docs/get-windows.svg" alt="Download for Windows 10 and 11" height="70"></a>
<a href="https://github.com/anymousxe/socket/releases/latest/download/Socket-windows-portable.exe"><img src="docs/get-windows-portable.svg" alt="Download the portable Windows version" height="70"></a>
<br>
<a href="https://github.com/anymousxe/socket/releases/latest/download/Socket-linux-x64.AppImage"><img src="docs/get-linux-appimage.svg" alt="Download the Linux AppImage" height="70"></a>
<a href="https://github.com/anymousxe/socket/releases/latest/download/Socket-linux-x64.deb"><img src="docs/get-linux-deb.svg" alt="Download the deb package" height="70"></a>
<a href="https://github.com/anymousxe/socket/releases/latest/download/Socket-linux-x64.rpm"><img src="docs/get-linux-rpm.svg" alt="Download the rpm package" height="70"></a>
<br>
<a href="#iphone"><img src="docs/get-ios-blink.svg" alt="iPhone version on Blink, being tested" height="70"></a>
<a href="#iphone"><img src="docs/get-ios.svg" alt="iPhone version on WebKit" height="70"></a>
<a href="#android"><img src="docs/get-android.svg" alt="Android version, not started yet" height="70"></a>
<br>
<a href="#donate"><img src="docs/donate.svg" alt="Donate" height="70"></a>
</p>

<p align="center"><img src="docs/desktop.png" alt="Socket on a computer" width="100%"></p>

## What it does that others don't

| | |
| --- | --- |
| **Trace** | Your history as a tree. Go back three pages, take another link, and both paths stay. |
| **Breakers** | Ads, scripts, images, autoplay and cookie banners, each with its own switch for each site. |
| **Zap** | Tap anything on a page and it is gone, also next time. |
| **Fuse** | Give a site 20 minutes a day. When they are used up, the fuse blows. |
| **Unplug** | Pull the plug on the sites that eat your evening, until a time you pick. |
| **Rewire** | Dark mode, another font, bigger text or your own CSS, per site. |
| **Ask** | Answers with sources, using your own API key. Off until you add one. |
| **Arcade** | Snake with a power cord, chess, sudoku, minesweeper with live wires and more. Made for Socket, works offline. |

Also: tab groups, sleeping tabs, profiles, read later, highlights, site notes, video speed, start page widgets,
clean links without tracking, and a few things you only find by typing them. Try `mango`.

<p align="center"><img src="docs/desktop-trace.png" alt="Trace: the pages of one tab, drawn as a map" width="100%"></p>

On a computer you also get split view, a <kbd>Ctrl</kbd> <kbd>K</kbd> command bar, saved passwords and import from other browsers.

## Which version

| | Engine | State |
| --- | --- | --- |
| **Windows 10, 11** | Chromium | Ready to use. 64-bit |
| **Linux** | Chromium | Ready to use. 64-bit |
| **iPhone, WebKit** | Apple's WebKit | Works. Every feature, normal speed |
| **iPhone, Blink** | Chromium's Blink | **Experimental.** Pages load on a simulator; being checked on a real iPhone before there is a download |
| **Android** | | Not started |

Windows may say it does not know the app, because it is not signed: **More info**, then **Run anyway**.
On Ubuntu and its relatives take the `.deb`; the AppImage can be stopped there by a system rule about sandboxes.

**Not there yet:** browser extensions, sync between devices, and streaming sites that need DRM, such as Netflix.

## iPhone

<p align="center"><img src="docs/phone.png" alt="The start page, arcade and settings on an iPhone" width="88%"></p>

There is no App Store version. You install the file yourself with a tool such as [iloader](https://github.com/nab138/iloader):

1. Get [`Socket-iphone-webkit.ipa`](https://github.com/anymousxe/socket/releases/latest/download/Socket-iphone-webkit.ipa) (iOS 17 or newer).
2. Connect the phone, open iloader, sign in, choose **Import IPA**.
3. On the phone, trust yourself under **Settings → General → VPN & Device Management**, and turn on Developer Mode if it asks.

With a free Apple account the app has to be signed again every 7 days.

### How the Blink version is meant to work

**State:** an experiment. On a simulator pages load, tabs switch and page tools work. The same build still has to prove itself on a real iPhone.

Browsers on the iPhone normally have to draw pages with Apple's WebKit. This one brings Chromium's Blink along instead.

- The engine comes from [Chromium-iOS](https://github.com/Mr-Drinking/Chromium-iOS), a build of Chromium that runs in a single process
  and without fast JavaScript (JIT), because Apple only allows those to approved apps.
- Socket's own app is compiled into a library, placed inside, and takes over the whole screen. It uses the engine's tabs and
  page views and nothing of its interface.
- Private tabs still use WebKit, in a session that is thrown away.

What that costs: heavy sites are slow, and web pages are **not sandboxed** from the app.
So this will never be the version for banking. The WebKit version does not have this problem.

## Android

Not started. The phone interface is one HTML file that talks to a small native shell ([the contract](app/CONTRACT.md)),
so an Android shell would be a contained piece of work. Help is welcome.

## Privacy

Socket has no account, no server and no statistics. It contacts, on its own:

- `easylist.to` for the filter lists, at most every four days (computer versions)
- GitHub, when it looks for an update (computer versions)

Pages you open, searches and Ask questions go to the sites and providers you choose. API keys and passwords are encrypted with a key
your system keeps. On a Linux system without a keyring Socket refuses to store them instead of pretending.

## Build it

```sh
cd app
npm install
npm start          # run it
npm test           # logic tests
npm run test:shell # the real shell against a local test site
npm run dist:win   # or dist:linux
```

The iPhone apps build on Windows, without a Mac: see [docs/iphone-build.md](docs/iphone-build.md).

| Folder | |
| --- | --- |
| `app/core` | Tabs, history, search, blocking, profiles. No interface, no platform |
| `app/ui-desktop`, `app/ui-mobile` | The two interfaces |
| `app/pages` | Scripts that run in web pages: reader, zap, rewire |
| `app/games` | The arcade |
| `app/desktop` | Shell for Windows and Linux (Electron) |
| `app/ios` | Shell for the iPhone (Swift) |
| `engine` | An attempt at building Blink ourselves. Never finished |

## Donate

Socket is free, without ads or tracking. If it is useful to you, you can send something to this wallet:

```
0x40A75D0cF531722181237F8b9616Fece76938e21
```

<img src="docs/donate-qr.svg" alt="QR code of the wallet address" width="180">

It takes ETH and tokens such as USDC or USDT on Ethereum and compatible networks (Base, Arbitrum, Optimism, Polygon, BNB Chain).
**Do not send Bitcoin, Solana or Tron coins here: they would be lost.** Payments cannot be undone, so compare the address first.

## Licence

[MIT](LICENSE). Other people's work inside Socket is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
