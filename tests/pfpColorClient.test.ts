import { safePfpColor } from '../src/client/src/pfpColor';

describe('the colour a client puts into a style attribute', () => {
    it.each(['1a2b3c', 'ABCDEF'])('is the stored one when it is a hex colour: %s', color => {
        expect(safePfpColor(color)).toBe(color);
    });

    it.each([
        'ff0000; background-image: url(//evil.test)', 'ff0000\n', '#ff0000', 'ff000', '', undefined, null, 123456,
    ])('is the fallback colour when the stored one is %j', color => {
        expect(safePfpColor(color)).toBe('808080');
    });
});
