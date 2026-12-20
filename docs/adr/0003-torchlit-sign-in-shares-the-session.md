# A Torchlit Sign-in joins the device's Session, and Torchlit learns of sign-outs by refreshing

Torchlit sends a person to Codex (`/api/auth/authorize`, authorization code with PKCE `S256`) and swaps the one-time code at `/api/auth/token`. Instead of making a Session of its own, the sign-in joins the Session the browser already holds with Codex (or the one the sign-in form creates), so `sid` is the same in both apps' access tokens and a Session still means one device. Torchlit's backend gets its own refresh token, stored on that Session and rotated on every use like Codex's cookie. Each refresh extends the Session, and a refresh fails once the Session has ended. So signing out of Codex, a Password Reset or signing out everywhere reaches Torchlit at its next refresh, at most 10 minutes later (the access token's lifetime), and Codex never has to call Torchlit. Signing out of Torchlit revokes the Session through `/api/auth/revoke`, because otherwise `/authorize` would sign the person straight back in.

The endpoints follow RFC 6749 and 7636 names and shapes, but Codex issues no `id_token` and publishes no discovery document: Torchlit reads identity from the access token (`aud=torchlit`, same claims and keys as ADR 0002). An OIDC provider taking over later would add those, without changing how Torchlit checks tokens.

## Considered Options

- **Back-channel logout (Codex calls Torchlit when a Session ends)**: sign-outs land at once, but Codex would need to reach Torchlit and retry failed calls, and a missed call leaves someone signed in to Torchlit with no way to notice.
- **A separate Session for Torchlit**: two Sessions for one device would make "Session = one signed-in device" false, and signing out of Codex would leave Torchlit signed in on the same laptop.
- **Re-run `/authorize` every 10 minutes instead of a refresh token**: no new token type, but a browser redirect loop every 10 minutes, and it breaks in a background tab.
- **Full OIDC now (`id_token`, `/.well-known/openid-configuration`)**: nothing uses them yet.
