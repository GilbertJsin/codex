const FALLBACK_COLOR = '808080';

// The profile picture colour to write after the '#' in a style attribute. The server checks it when it is saved (see its
// util/userSettings.ts), but colours stored before that may hold any CSS.
export const safePfpColor = (color: unknown): string =>
    typeof color === 'string' && /^[0-9a-f]{6}$/i.test(color) ? color : FALLBACK_COLOR;
