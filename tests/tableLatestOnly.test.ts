import { latestOnly } from '../src/table/src/latestOnly';

// a save that is answered by hand
const slowSave = () => {
    const saved: string[] = [];
    const answers: ((ok: boolean) => void)[] = [];
    const save = (value: string) => {
        saved.push(value);
        return new Promise<boolean>(resolve => { answers.push(resolve); });
    };
    return { saved, save, answer: async (ok = true) => { answers.shift()!(ok); await new Promise(setImmediate); } };
};

describe('saving only the latest of a run of changes', () => {
    it('saves the first at once, and of those made meanwhile only the last', async () => {
        const { saved, save, answer } = slowSave();
        const results: [boolean, string][] = [];
        const change = latestOnly(save, (ok, value) => results.push([ok, value]));

        ['a', 'b', 'c'].forEach(change);
        expect(saved).toEqual(['a']);

        await answer();
        expect(saved).toEqual(['a', 'c']);
        await answer();
        expect(saved).toEqual(['a', 'c']);
        expect(results).toEqual([[true, 'c']]);

        change('d');
        expect(saved).toEqual(['a', 'c', 'd']);
    });

    it('says whether the last one was saved, whatever became of those before it', async () => {
        const { save, answer } = slowSave();
        const results: [boolean, string][] = [];
        const change = latestOnly(save, (ok, value) => results.push([ok, value]));

        change('a');
        change('b');
        await answer(false);
        await answer(true);
        change('c');
        await answer(false);

        expect(results).toEqual([[true, 'b'], [false, 'c']]);
    });
});
