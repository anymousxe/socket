# Building the iPhone apps on Windows

You need Node 24, [Swift for Windows](https://www.swift.org/install/windows/) and, for the Blink version, [uv](https://docs.astral.sh/uv/).

```sh
cd app
npm install
node ios/setup-sdk-windows.mjs   # once: a linker and a copy of the iOS SDK
node ios/build-windows.mjs       # ios/build/Socket-unsigned.ipa, on WebKit
node ios/build-blink.mjs         # ios/build-blink/Socket-Blink.ipa, on Blink
```

The SDK copy is hosted by the community, not by Apple, whose licence limits it to Apple hardware. On a Mac, use Xcode instead:
`.github/workflows/ios-app.yml` shows how.

The Blink build starts from one exact file, `Chromium-160.0.8184.0-sideload-1.ipa` from
[Chromium-iOS](https://github.com/Mr-Drinking/Chromium-iOS/releases/tag/chromium-160.0.8184.0-sideload-1). Point `SOCKET_BLINK_IPA` at it.
`ios/Blink/engine.json` holds the places of the engine functions Socket calls in that file. For another build, make it again with
`ios/blink-symbols.py`; Socket checks the build's id and falls back to a simpler way of working when it does not match.

Neither file is signed. Tools such as iloader sign them with your own Apple account while installing.
