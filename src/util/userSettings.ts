import UserSettings from "../interfaces/UserSettings";

const FALLBACK_SETTINGS: UserSettings = { pfpID: 'default', pfpColor: '808080' };

// A profile picture colour as clients store it: six hex digits without the '#', which they add where they show it.
// They write it into a style attribute, so nothing else may get through.
export const isPfpColor = (color: unknown): color is string =>
    typeof color === 'string' && /^[0-9a-f]{6}$/i.test(color);

// Stored settings, fit to send to other Users: ones saved before the colour was checked may hold anything.
export const safeUserSettings = (settings: Partial<Record<keyof UserSettings, unknown>> | null | undefined): UserSettings => ({
    pfpID: typeof settings?.pfpID === 'string' ? settings.pfpID : FALLBACK_SETTINGS.pfpID,
    pfpColor: isPfpColor(settings?.pfpColor) ? settings!.pfpColor : FALLBACK_SETTINGS.pfpColor,
});
