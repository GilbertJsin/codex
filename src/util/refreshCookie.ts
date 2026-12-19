import { Response } from "express";
import { SESSION_TTL_DAYS } from "../services/sessions";

// Explicit setting rather than per-request HTTPS detection, which fails quietly behind a misconfigured proxy.
// Read on every call so the flag always matches the current environment.
export const isCookieSecure = () => process.env.COOKIE_SECURE === 'true';

// Set and clear must use identical options (apart from maxAge), or the browser won't match the cookie to remove.
const buildCookieOptions = () => ({
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/api/auth',
    secure: isCookieSecure(),
});

export const setRefreshCookie = (res: Response, token: string) =>
    res.cookie('_refresh_token', token, { ...buildCookieOptions(), maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000 });

export const clearRefreshCookie = (res: Response) =>
    res.clearCookie('_refresh_token', buildCookieOptions());
