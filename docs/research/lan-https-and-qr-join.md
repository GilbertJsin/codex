# Which browser features need HTTPS on the LAN, and joining by QR code

Research for [#57](https://github.com/GilbertJsin/codex/issues/57) (map [#52](https://github.com/GilbertJsin/codex/issues/52)). Researched 2026-12-22.

## Answer in one paragraph

Serve both apps over **real HTTPS on a hostname you own, with a Let's Encrypt wildcard certificate obtained through the DNS-01 challenge in Nginx Proxy Manager**, and point that hostname at zeus's LAN address with a local DNS record. This is the plan Torchlit #20 already describes. Plain `http://192.168.x.x` is not a secure context, so `crypto.subtle`, Screen Wake Lock, the async Clipboard API (which Codex's invite "copy" button already uses), Service Workers, Web Share and device orientation are all unavailable there. Fullscreen, WebGL and vibration do not need a secure context, but iPhones block them for other reasons. Players join by pointing the phone's built-in camera at a QR code of the `https://` join URL, with nothing to install. A local CA such as mkcert also works, but every Player's phone would need a root certificate installed and trusted by hand, so it does not suit guests.

## 1. What is a secure context on a LAN

- An origin is "potentially trustworthy" only if its scheme is `https`, `wss` or `file`, or its host is loopback (`127.0.0.0/8`, `::1`) or `localhost` / `*.localhost`. ([MDN: Secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts))
- Private LAN addresses are **not** on that list. A Player's phone opening `http://192.168.1.10/play` or `http://zeus.lan/play` is **not** in a secure context. Only the machine running the server can use `http://localhost`, and the phones are never that machine.
- The check is `window.isSecureContext`. ([MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts))

## 2. The APIs this effort needs

| API | Secure context required? | Source | Android Chrome | iOS Safari (iPhone) |
|---|---|---|---|---|
| `crypto.subtle` (SHA-256 for PKCE) | **Yes**: `[SecureContext] readonly attribute SubtleCrypto subtle` | [W3C Web Crypto IDL](https://w3c.github.io/webcrypto/) | yes | yes (Safari 11+) |
| `crypto.getRandomValues` | **No**: no `[SecureContext]` on it | [W3C Web Crypto IDL](https://w3c.github.io/webcrypto/) | yes | yes |
| `crypto.randomUUID` | **Yes** | [W3C Web Crypto IDL](https://w3c.github.io/webcrypto/) | yes | 15.4+ |
| Screen Wake Lock (`navigator.wakeLock`) | **Yes**: `[SecureContext]` on `WakeLock` and the `Navigator` partial. The permissions-policy feature is `screen-wake-lock`, default allowlist `'self'` | [W3C Screen Wake Lock](https://w3c.github.io/screen-wake-lock/) | Chrome 84+ | 16.4+ in Safari. In Home Screen web apps it works only from **18.4** ([WebKit bug 254545](https://webkit.org/b/254545)) |
| Fullscreen (`requestFullscreen`) | **No**, but it **needs transient user activation** (a tap) | [WHATWG Fullscreen](https://fullscreen.spec.whatwg.org/) | Chrome 71+ | **Not on iPhone.** iPad only (16.4 unprefixed, 12 with `webkit` prefix), with an overlay button that cannot be hidden, and a swipe down exits |
| WebGL / WebGL2 (3D dice) | **No** (not on MDN's list) | [MDN list](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts) | WebGL2 58+ | WebGL2 15+ |
| Vibration (`navigator.vibrate`) | **No** (`partial interface Navigator { boolean vibrate(...) }` has no `[SecureContext]`) | [W3C Vibration](https://w3c.github.io/vibration/) | Chrome 32+. Needs a user gesture since Chrome 60, and is blocked in cross-origin iframes | **Not supported at all** |
| Async Clipboard (`navigator.clipboard`) | **Yes** | [MDN list](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts) | yes | yes |
| Service Workers (offline / installable PWA) | **Yes** | same | yes | yes |
| Web Share (`navigator.share`) | **Yes** | same | yes | yes |
| Device orientation / motion | **Yes** | same | yes | yes (needs a permission prompt) |
| `getUserMedia` (scanning a QR code inside the page) | **Yes** | same | yes | yes |

Browser version columns come from [MDN browser-compat-data](https://github.com/mdn/browser-compat-data) (`api/Crypto.json`, `api/WakeLock.json`, `api/Element.json`, `api/Navigator.json`, `api/WebGL2RenderingContext.json`).

Consequences for the design:

- **Player phones, iPhone.** There is no Fullscreen API and no vibration, whatever the protocol. The phone view has to look right in normal Safari with its toolbars, and haptic feedback has to be optional decoration. A Home Screen bookmark (standalone display mode) is the only way to hide Safari's toolbars, and Wake Lock works there only from iOS 18.4.
- **Player phones, Android.** Everything works over HTTPS. Fullscreen and vibrate must be called from a tap handler.
- **Tabletop Display.** The browser on the TV (or on the machine feeding it) needs Wake Lock so the screen does not sleep, and Fullscreen, which needs one click or tap after each load. Wake Lock needs HTTPS there too, unless that browser runs on zeus itself and opens `localhost`.
- **Mixed content.** Once the pages are HTTPS, every `http://` subresource or `fetch()` is blocked ([MDN: Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content)). Socket.IO in Codex connects same-origin (`io({...})` in `src/client/src/routes/Game.svelte`), so it switches to `wss://` on its own, provided NPM proxies WebSockets ("Websockets Support" on the proxy host). Torchlit's realtime connection must also be same-origin or `wss://`.

## 3. What Codex's client uses today

A grep of `src/client/src` for `crypto.subtle|getRandomValues|randomUUID|wakeLock|requestFullscreen|webgl|vibrate|isSecureContext|serviceWorker|clipboard`:

- `crypto.getRandomValues` in `src/client/src/components/Campaign/AdminUsers.svelte` (temporary password generation). It does **not** need a secure context, so it works over HTTP.
- `navigator.clipboard.writeText`, through `svelte-copy-to-clipboard@0.2.5` (its whole implementation is `navigator.clipboard.writeText(text).then(...)`), in `CreateInviteCode.svelte` and `Cairn/SpecificSettingsCairn.svelte`. Over plain HTTP on a LAN address `navigator.clipboard` is `undefined`, so the **invite-link copy button throws today**. That alone shows HTTPS is needed now, not just for the new views.
- **No `crypto.subtle` in the browser.** PKCE for Torchlit Sign-in is checked on Codex's server with Node's `crypto` (`src/controllers/Routes/OAuth/TokenController.ts`, S256 only). Per ADR 0003 the `code_verifier` and challenge are made by Torchlit's **backend**, which also holds the client secret, so Torchlit Sign-in itself does not need browser `crypto.subtle`. If a later browser-side client (a SPA doing its own PKCE) is added, it will need HTTPS.
- Refresh cookies set `Secure` from `COOKIE_SECURE=true` (`src/util/refreshCookie.ts`). Browsers drop `Secure` cookies on `http://` non-localhost origins, so production on the LAN needs HTTPS for sign-in to persist (the reason Torchlit #20 gives).
- No Wake Lock, Fullscreen, WebGL, vibration or Service Worker code yet. Torchlit (dungeon-revealer) uses WebGL through three.js, which works over HTTP.

## 4. Options for trusted HTTPS on the LAN

### Option A (recommended): a real domain, Let's Encrypt DNS-01, and local DNS

- DNS-01 proves control by putting a TXT record at `_acme-challenge.<domain>`. It "can validate domain names whose webservers aren't exposed to the public internet" and is the only challenge that issues **wildcard** certificates. ([Let's Encrypt: Challenge types](https://letsencrypt.org/docs/challenge-types/))
- Downsides from the same page: the DNS provider needs an API, and "putting your full DNS API credentials on your web server significantly increases the impact if that web server is hacked". Use a token scoped to DNS edits on that one zone. DNS-01 cannot validate IP addresses, so the certificate has to be for a hostname.
- Nginx Proxy Manager supports "Free SSL using Let's Encrypt or provide your own custom SSL certificates" ([NPM guide](https://nginxproxymanager.com/guide/)), and it ships certbot DNS plugins for 92 providers, Cloudflare (`certbot-dns-cloudflare`, set up with `dns_cloudflare_api_token=...`) among them ([NPM `backend/certbot/dns-plugins.json`](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/develop/backend/certbot/dns-plugins.json)). This matches Torchlit #20 ("NPM certificates issued via Cloudflare DNS challenge; HTTP redirects to HTTPS").
- Name resolution: add local DNS records (router, Pi-hole or similar) such as `codex.<domain>` and `torchlit.<domain>` pointing to zeus's LAN IP, or put the A record with the private IP in public DNS. Either way **no port is opened to the internet**, which keeps the effort LAN only.
- Gotcha: routers running dnsmasq with `--stop-dns-rebind` "reject (and log) addresses from upstream nameservers which are in the private ranges". A public record pointing to `192.168.x.x` is then dropped unless the domain is exempted with `--rebind-domain-ok`. ([dnsmasq man page](https://thekelleys.org.uk/dnsmasq/docs/dnsmasq-man.html)) A local DNS override avoids this.
- Privacy note: publicly trusted certificates are logged in Certificate Transparency logs ([RFC 6962](https://datatracker.ietf.org/doc/html/rfc6962/)). A wildcard `*.<domain>` keeps the individual hostnames out of the logs.
- Result: every phone trusts the certificate with no setup, so it works for guests and young Players.

### Option B: a local CA (mkcert or your own)

- Each device must install and trust the root. On iOS this is a profile install followed by **Settings > General > About > Certificate Trust Settings > "Enable full trust for root certificates"** ([Apple: Trust manually installed certificate profiles](https://support.apple.com/en-us/102390)).
- On Android, apps targeting 7.0+ trust only system CAs by default; user-added CAs are trusted by default only by apps targeting 6.0 and lower ([Android: Network security configuration](https://developer.android.com/privacy-and-security/security-config)). Whether Chrome for Android honours user-installed roots was **not confirmed from a primary source** here. Chrome's verifier does take local trust decisions into account for TCP TLS (not QUIC) ([Chrome Root Store FAQ](https://chromium.googlesource.com/chromium/src/+/main/net/data/ssl/chrome_root_store/faq.md)), but Android is not covered explicitly.
- Fine for the Campaign Owner's own devices. Not acceptable for Players who join on their own phones.

### Option C: plain HTTP and browser flags

- Chrome's `unsafely-treat-insecure-origin-as-secure` flag is per device and does not exist on iOS. Not viable for Players' phones.

## 5. Joining by QR code, with nothing to install

- **iPhone/iPad:** open Camera (or the Code Scanner control in Control Center) and point it at the code. A link appears to tap, and it opens in the default browser. ([Apple: Scan a QR code with your iPhone or iPad](https://support.apple.com/en-us/102680), [iPhone User Guide](https://support.apple.com/guide/iphone/scan-a-qr-code-iphe8bda8762/ios))
- **Android:** the built-in Camera scans QR codes (Android 9+, with "Camera scan suggestions" turned on). Google Lens and the "Scan QR code" Quick Settings tile are alternatives. ([Pixel Help: Scan QR codes](https://support.google.com/pixelphone/answer/16561572?hl=en), [Chrome Help: Google Lens](https://support.google.com/chrome/answer/15086890?hl=en&co=GENIE.Platform%3DAndroid))
- So the page only has to **display** a QR code. It never scans one, which would need `getUserMedia` and HTTPS. Generate the code in the browser (or on the server) with a QR library, never through a third-party QR web service, so the join token never leaves the LAN.
- What to encode: the `https://<host>/play...` URL with a join or invite token. Codex already builds an invite link in `CreateInviteCode.svelte` from `window.location.href`. If the Campaign Owner opened Codex by IP or `localhost`, the QR code would carry that origin, which is useless to a phone or fails certificate checks. Build the join URL from a **configured public origin** (for example `PUBLIC_URL`), not from the current page's location.
- Show the code on the Tabletop Display (large, high contrast, with a quiet zone) or on the Campaign Owner's `/dm` screen. Make the token short-lived or single-campaign so a photo of the table does not grant lasting access.
- After joining, Players can "Add to Home Screen" for a full-screen-like view. That is optional and not required to play.

## Open points for later tickets

- Pick the domain and DNS provider, and where local DNS lives (router or Pi-hole).
- Whether the Tabletop Display browser runs on zeus (`localhost`, a secure context with no certificate) or on a separate device (needs the HTTPS hostname).
- Join-token lifetime and whether scanning the code also signs the Player in or only opens the sign-in page.
