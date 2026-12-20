// The claims of a Codex access token (docs/adr/0002): OIDC standard claims plus sid and mustChangePassword.
export type UserJwt = {
    sub: string,
    preferred_username: string,
    iss: string,
    aud: 'codex',
    iat: number,
    exp: number,
    sid: string,
    // Only present, and then true, while the User holds a Temporary Password.
    mustChangePassword?: true,
}
