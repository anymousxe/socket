# Socket: build contract

One shared core, two interfaces, two native shells. Everyone codes against this file.
If something here cannot work, make the smallest change that does, and say so in your final report.

## Product

A small indie browser. Black and white only. No glow, no neon, no wallet, no news feed. AI is opt-in: nothing AI shows until the user adds their own key.
Lots of motion and direct manipulation (springs, gestures, things you can grab), never at the cost of speed.
Design reference: `../concept/index.html` (the user loved it). Signature: a wall-socket face that blinks,
plugs and cords, a dot field that runs from the pointer, 1-bit dithering for sleeping or placeholder imagery.

## Layout and owners

Only edit what you own.

| Path | Contents |
| --- | --- |
| `core/index.js` + `test/core*.test.js` | pure logic, no DOM, no Node APIs |
| `host/mock.js` | fake host so an interface runs in a plain browser |
| `pages/index.js` + `test/pages*.test.js` | scripts injected into web pages |
| `ui-mobile/{index.html,style.css,main.js,...}` | phone interface |
| `ui-desktop/{index.html,style.css,main.js,...}` | desktop interface |
| `desktop/{main.js,preload.cjs,...}` | Electron shell |
| `ios/` + `../.github/workflows/ios-app.yml` | Swift shell and its free CI build |
| `assets/` | icons |

`build.mjs` and `package.json` are shared and already written (`npm run build`, `npm start`, `npm test`).
Dependencies are installed (electron, esbuild). Do not add dependencies or run npm install.
`ui-*/index.html` contains the literal markers `<!--CSS-->` and `<!--JS-->`; the build inlines into them.
ES modules everywhere in source.

## Host API (`window.socketHost`)

Each interface does `const host = window.socketHost ?? createMockHost()` (from `../host/mock.js`).

**Native page views are always drawn ABOVE the interface inside the rectangle they are given.**
So the interface never draws over a live page. Before opening any overlay, menu or transition that
covers the page area: `const img = await host.snapshot(id)`, show that image in the same rectangle,
then `host.show([])`. Afterwards call `host.show(...)` again and drop the image once it has painted.

```ts
host.platform: 'desktop' | 'ios' | 'mock'
host.createTab(id: string, opts?: { private?: boolean }): Promise<void>   // no-op if it exists
host.destroyTab(id): Promise<void>
host.navigate(id, url): Promise<void>        // http(s) URLs only; creates the view if missing
host.back(id) / host.forward(id) / host.reload(id) / host.stop(id): Promise<void>
host.show(views: {id, rect: {x, y, width, height}, radius?: number}[]): Promise<void>  // CSS px; [] hides all
host.snapshot(id): Promise<string | null>    // data: URL of the visible page
host.sleep(id): Promise<void>                // free the page's memory; a later navigate() revives it
host.evaluate(id, source: string): Promise<any>   // run JS in the page; a returned promise is awaited
host.setBlocking(config: { rules: BlockRule[], sites: Record<hostname, Breakers>, defaults: Breakers }): Promise<void>
host.load(): Promise<string | null>          // persisted JSON
host.save(json: string): Promise<void>
host.copy(text): Promise<void>
host.share(url, title): Promise<void>        // desktop may just copy
host.haptic(kind: 'light'|'medium'|'success'): void
host.on(event, callback): () => void         // returns unsubscribe
```

Events (payload always an object with `id` where it concerns a tab):

| event | payload |
| --- | --- |
| `url` | `{id, url, replace}` (`replace` true for redirects and history.replaceState) |
| `title` | `{id, title}` |
| `loading` | `{id, loading, progress}` (progress 0..1) |
| `nav` | `{id, canBack, canForward}` |
| `blocked` | `{id, count, url}` (count is the running total for the current page) |
| `newtab` | `{url, fromId, background}` |
| `error` | `{id, url, message}` main-frame load failure |
| `scroll` | `{id, y}` (mobile only) |
| `pull` | `{id, distance, state: 'move'|'end'|'cancel'}` overscroll at the top (iOS only) |
| `command` | `{name}` keyboard shortcut caught by the desktop shell while a page has focus: `new-tab`, `close-tab`, `reopen-tab`, `focus-address`, `reload`, `back`, `forward`, `next-tab`, `prev-tab`, `command-bar`, `reader`, `zap`, `trace`, `split`, `find` |

`Breakers = { ads: boolean, js: boolean, images: boolean, autoplay: boolean, cookies: boolean }`.
`true` means that thing is ALLOWED (it has power). Defaults: ads false, js true, images true, autoplay false, cookies false.
`BlockRule = { domain: string }` blocks third-party requests to that domain and its subdomains, only when the page's `ads` is false.

Bridge transport on iOS and Electron is the shell owner's business; the interface only sees the object above.

## Core API (`core/index.js`)

```ts
createStore(savedJson?: string | null): Store     // tolerates null and corrupt input
store.state = { tabs: Tab[], nodes: Record<string, Node>, currentId, history: {url,title,time}[],
                pins: {url,title}[], bookmarks: {url,title}[], settings: {engine, theme, defaults: Breakers, maxAwake, setupDone},
                sites: Record<hostname, Partial<Breakers>>, zaps: Record<hostname, string[]>, timers: Record<hostname, minutes> }
Tab  = { id, rootId, atId, asleep, private, lastUsed }
Node = { id, tabId, url, title, parent: string|null, kids: string[] }   // url '' is the start page
store.newTab({url?, private?}): Tab           // selects it
store.closeTab(id): () => void                // returns undo; always leaves at least one tab
store.reopenTab(): Tab | null
store.selectTab(id)
store.tab(id?): Tab      store.node(tabId?): Node
store.visit(tabId, url, {replace?}): Node     // Trace: parent url -> move up; child url -> move down; else new child
store.setTitle(tabId, title)
store.canBack(tabId) / store.back(tabId): string|null      // returns the url to load
store.canForward(tabId) / store.forward(tabId): string|null
store.jump(tabId, nodeId): string
store.tree(tabId): { node: Node, children: Tree[] }
store.sleepTab(id) / store.wakeTab(id)        // wakeTab returns ids that must now sleep (LRU over maxAwake)
store.breakersFor(url): Breakers     store.setBreaker(url, key, value)     store.resetSite(url)
store.setSetting(key, value)   store.togglePin(url,title)   store.toggleBookmark(url,title)
store.addZap(url, selector)    store.clearZaps(url)         store.setTimer(url, minutes|null)
store.clearHistory()
store.subscribe(fn): () => void               // called after every change
store.serialize(): string                     // private tabs, their nodes and history are never included

ENGINES: {id, name, template}[]               // duckduckgo (default), brave, startpage, google, kagi, mojeek, qwant, ecosia
settings.engines: {id, name, template, key?}[] // added by the user; validated by customEngine()
resolveInput(text, engineId): {type: 'url'|'search', url}
suggest(text, state, {limit}?): {kind: 'calc'|'convert'|'tab'|'shortcut'|'history'|'bookmark'|'url'|'search'|'action', title, detail, url?, tabId?, value?, action?}[]
calc(text): number | null                     // real parser. NO eval / new Function (CSP)
cleanUrl(url): string                         // strips tracking parameters
BLOCK_RULES: BlockRule[]
isBlocked(requestUrl, pageUrl): boolean
hostnameOf(url): string
```
Shortcuts for suggest/resolveInput: `w`, `yt`, `gh`, `r`, `m` (maps), followed by a space.

## Page scripts (`pages/index.js`)

Each export returns a source **string** for `host.evaluate`. Every script is self-contained, safe to run twice,
uses `textContent`/DOM building (never injects page text as HTML), and works under strict page CSP
(no external resources; if inline styles are needed, set `element.style` properties).

```ts
readerScript(theme: 'light'|'dark')   // toggles a clean reading view; resolves {active: boolean}
zapScript()                           // lets the user tap/click one element to remove it; resolves {selector} or null on Escape/cancel
applyZapsScript(selectors: string[])  // hides them, also when added later (MutationObserver)
cookieScript()                        // hides common consent banners and restores scrolling
autoplayScript()                      // pauses media that starts without a user gesture
fuseBlownScript(hostname, minutes)    // full-page "the fuse blew" cover; resolves 'more' (5 more minutes) or 'close'
pipScript()                           // picture in picture for the largest playing video
pageTextScript()                      // resolves {title, description, wordCount}
```

## Security rules (not optional)

- Web pages are hostile. Page views get no bridge to the host, no Node, sandboxed, context isolated.
- Page titles and URLs are attacker-controlled: in interface code use `textContent` or escape them. Never raw `innerHTML`.
- Interfaces carry a CSP: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:`.
- Only `http:` and `https:` may be navigated to from page content or the address bar.

## Features both interfaces ship

Start page (dot field, pins), setup on first run, command bar/address entry with suggestions, Trace,
Breakers (working blocking), sleeping tabs (six awake), close with undo, reader, zap, fuse timer,
clean-link copy, private tab, bookmarks and history, light/dark.
Desktop also: vertical power-strip sidebar, split view (two pages side by side), Ctrl+K command bar, keyboard shortcuts.
Honor `prefers-reduced-motion`. Animate with transform/opacity.

## Version 2 (phone): settings, profiles, Ask

### Extra host calls
A host may lack these; hide what depends on a missing one. All return promises.

```ts
host.engine?: 'blink'                        // page scripts work; private tabs run on WebKit; ads is all sites, from the next launch; JavaScript and images switches only in private tabs
host.aiKeys(): Promise<Record<provider, true>>       // which providers have a key. Never returns a key
host.setAiKey(provider, key, base?): Promise<void>   // Keychain. base: https origin+path prefix, 'custom' only
host.clearAiKey(provider): Promise<void>
host.ai(provider, {path, method, body?}): Promise<{status: number, body: string}>
   // path starts with '/'. body is a JSON string. The shell picks the host and adds the key; rejects on network failure, 90 s limit
host.unlock(reason): Promise<boolean>        // Face ID or passcode
host.clearSiteData(): Promise<{restart: boolean}>    // cookies, logins, cache. restart: done at next launch
host.paste(): Promise<string>
```
Providers and the origin the shell uses: `gemini` https://generativelanguage.googleapis.com, `openai` https://api.openai.com,
`anthropic` https://api.anthropic.com, `openrouter` https://openrouter.ai, `groq` https://api.groq.com, `custom` the saved base.

Keys go straight from the input to `setAiKey`: never into the store, saved JSON, backups, logs or the DOM afterwards.
AI answers and source titles are untrusted text: escape everything, only http(s) links.

## Desktop, version 2

The desktop interface uses the same profile file, Ask, games, jokes, widgets and site tools as the phone.
Extra host calls on desktop (all promises; a host may lack them, then hide what depends on them):

```ts
host.aiKeys / setAiKey / clearAiKey / ai / paste          // exactly as on the phone
host.clearSiteData(): {restart: false}
host.info(): {version: string, os: 'win32'|'linux'|'darwin', packaged: boolean, secrets: boolean}   // secrets: the system can encrypt keys and passwords
host.zoom(id, step: 1|-1|0): number                       // percent after the change; kept per site by the shell
host.print(id): void
host.savePage(id): boolean                                // asks where; false when cancelled
host.capture(id): boolean                                 // picture of the visible page, asks where
host.isDefault(): boolean      host.makeDefault(): void   // opens the system's own choice where it must
host.openFile('bookmarks'|'backup'): {name, text} | null  // file dialog; text up to 32 MB
host.saveFile(name, text): boolean                        // file dialog
host.logins.list(id): {id, username}[]                    // saved for the site this tab is on
host.logins.all(): {id, site, username}[]                 // never contains passwords
host.logins.fill(tabId, loginId): boolean                 // the shell checks the site itself
host.logins.save(tabId): {site, username, updated} | null // takes what is typed in the page's login form
host.logins.copy(loginId): void                           // password to the clipboard, cleared after 30 s
host.logins.remove(loginId): void
host.logins.import(): {added, skipped} | null             // CSV from Chrome, Edge, Firefox, Bitwarden; read by the shell
host.update.check(): {state: 'current'|'available'|'ready'|'unsupported'|'error', version?: string}
host.update.install(): void                               // downloads if needed, then restarts
```
Events: `update {state, version, percent?}`, `login {id, site, username}` (a login form was just sent and is not saved yet).
`audio {id, playing, muted}` with `host.mute(id, on)`.
Commands added: `zoom-in`, `zoom-out`, `zoom-reset`, `print`, `save-page`, `fill-login`, `new-window` is not supported.
Passwords never enter the interface. Show only site and username.
