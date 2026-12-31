import pino from 'pino';
import logger from '../src/logger';

describe('logger', () => {
    const level = logger.level;

    afterEach(() => {
        logger.level = level;
        jest.restoreAllMocks();
    });

    it("writes out the message and stack of an error logged as 'error'", () => {
        const lines: string[] = [];
        jest.spyOn((<any> logger)[pino.symbols.streamSym], 'write').mockImplementation(line => lines.push(<string> line));
        logger.level = 'error';

        logger.error({ error: new Error('database unavailable') }, 'a read failed');

        expect(JSON.parse(lines[0])).toMatchObject({
            msg: 'a read failed',
            error: { type: 'Error', message: 'database unavailable', stack: expect.stringContaining('logger.test.ts') },
        });
    });
});
