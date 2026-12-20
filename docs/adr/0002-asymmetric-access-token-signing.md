# Codex signs access tokens with its own auto-generated RSA keys

Torchlit has to check who a User is without being able to sign anyone in. A shared secret can't do that, because anything that can verify an HS256 token can also mint one. So Codex signs access tokens with RS256 and a private key that never leaves it, and it publishes the public keys at `/.well-known/jwks.json`. On first start Codex generates the key pair into a mounted key directory, which holds at most a `current` key (the one that signs) and a `previous` key (still published, so tokens signed before a rotation stay valid). Each key's `kid` is its JWK thumbprint. Claims follow OIDC conventions (`sub`, `preferred_username`, `iss`, `aud`, `iat`, `exp`), with `sid` and `mustChangePassword` as private claims, so an OIDC provider such as Authentik could take over from Codex later without Torchlit changing how it verifies tokens.

The switch from HS256 is a hard cutover. Access tokens live 600 s and the refresh Session is an opaque token unrelated to JWT, so tokens in flight recover through one refresh (this needs #39).

## Considered Options

- **Keep HS256 and share `JWT_SECRET` with Torchlit**: simplest, but Torchlit could then mint tokens for any User.
- **Operator supplies the keys (openssl and a mount)**: more control, but it's another setup step that's easy to get wrong on a self-hosted install, and Codex would refuse to start without it.
- **Keys in environment variables**: hard to rotate, and PEMs in env files tend to leak into logs and backups.
- **ES256 or EdDSA**: smaller tokens, but RS256 is the one algorithm every OIDC consumer must support.
- **Accept both HS256 and RS256 during a transition**: unnecessary given 10-minute tokens, and it keeps the algorithm-confusion risk open.
