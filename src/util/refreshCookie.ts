import { Response } from "express";
import { SESSION_TTL_DAYS } from "../services/sessions";

// Set and clear must use identical options (apart from maxAge), or the browser won't match the cookie to remove.
// TODO(#10): add the Secure flag here.
const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/api/auth',
};

export const setRefreshCookie = (res: Response, token: string) =>
    res.cookie('_refresh_token', token, { ...cookieOptions, maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000 });

export const clearRefreshCookie = (res: Response) =>
    res.clearCookie('_refresh_token', cookieOptions);
