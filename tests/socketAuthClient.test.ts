import { createJoinRoomAckHandler, createSocketConnectErrorHandler, handshakeAuth, JOIN_RETRY_MS, JoinRoomAck, wireCampaignSocket } from '../src/client/src/socketAuth';

// Shaped like the Error socket.io-client hands to 'connect_error' when the server's middleware refuses it.
const refusedWith = (code: string) => Object.assign(new Error(code), { data: { code } });

describe('client socket handshake', () => {
    it('sends the current access token as auth: { token } on every (re)connect', () => {
        let token = 'first';
        const auth = handshakeAuth(() => token);
        const sent: object[] = [];

        auth(data => sent.push(data));
        token = 'refreshed';
        auth(data => sent.push(data));

        expect(sent).toEqual([{ token: 'first' }, { token: 'refreshed' }]);
    });
});

describe('client socket connect_error', () => {
    it('opens the forced password dialog on password_change_required', () => {
        const onPasswordChangeRequired = jest.fn();

        createSocketConnectErrorHandler({ onPasswordChangeRequired })(refusedWith('password_change_required'));

        expect(onPasswordChangeRequired).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['invalid_token', refusedWith('invalid_token')],
        ['a transport error', new Error('websocket error')],
    ])('leaves the password dialog alone on %s', (_, error) => {
        const onPasswordChangeRequired = jest.fn();

        createSocketConnectErrorHandler({ onPasswordChangeRequired })(error);

        expect(onPasswordChangeRequired).not.toHaveBeenCalled();
    });
});

describe("client join-room acknowledgement", () => {
    it('sends the User back to the dashboard on not_in_campaign', () => {
        const onNotInCampaign = jest.fn();

        createJoinRoomAckHandler({ onNotInCampaign, onFailed: () => {} })({ ok: false, code: 'not_in_campaign' });

        expect(onNotInCampaign).toHaveBeenCalledTimes(1);
    });

    it('stays on the Campaign screen when the join is accepted', () => {
        const onNotInCampaign = jest.fn();

        createJoinRoomAckHandler({ onNotInCampaign, onFailed: () => {} })({ ok: true });

        expect(onNotInCampaign).not.toHaveBeenCalled();
    });
});

describe("the Campaign client when the server could not check a join", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    // A stand-in for socket.io-client's Socket: `fire` is an event arriving, `answer` the server's to the latest join-room.
    const campaignScreen = () => {
        const listeners = new Map<string, (...args: any[]) => void>();
        const joins: { data: object, ack: (answer: JoinRoomAck) => void }[] = [];
        const onNotInCampaign = jest.fn();
        const game = wireCampaignSocket({
            on: (event, listener) => listeners.set(event, listener),
            emit: (event, data, ack) => { if (event === 'join-room') joins.push({ data, ack }); },
            connect: () => {},
            disconnect: () => {},
        }, { roomID: 'barrowmaze', refresh: async () => true, onSignedOut: () => {}, onPasswordChangeRequired: () => {}, onNotInCampaign });
        const fire = (event: string, ...args: unknown[]) => listeners.get(event)!(...args);
        const answer = (ack: JoinRoomAck) => joins[joins.length - 1].ack(ack);
        fire('connect');
        return { joins, onNotInCampaign, game, fire, answer };
    };

    it('stays on the Campaign screen and joins again after a wait, until it is let in', () => {
        const { joins, onNotInCampaign, answer } = campaignScreen();

        answer({ ok: false, code: 'failed' });
        expect(joins).toHaveLength(1);
        jest.advanceTimersByTime(JOIN_RETRY_MS);
        expect(joins).toHaveLength(2);
        answer({ ok: false, code: 'failed' });
        jest.advanceTimersByTime(JOIN_RETRY_MS);
        expect(joins).toHaveLength(3);
        answer({ ok: true });
        jest.advanceTimersByTime(JOIN_RETRY_MS * 5);

        expect(joins.map(join => join.data)).toEqual(Array(3).fill({ roomID: 'barrowmaze' }));
        expect(onNotInCampaign).not.toHaveBeenCalled();
    });

    it('does not join again once the screen has closed, before or after the answer', () => {
        const before = campaignScreen();
        before.game.close();
        before.answer({ ok: false, code: 'failed' });
        const after = campaignScreen();
        after.answer({ ok: false, code: 'failed' });
        after.game.close();

        jest.advanceTimersByTime(JOIN_RETRY_MS * 5);

        expect(before.joins).toHaveLength(1);
        expect(after.joins).toHaveLength(1);
    });

    it('leaves it to the next connect when the socket disconnects meanwhile, so it joins only once', () => {
        const { joins, fire, answer } = campaignScreen();
        answer({ ok: false, code: 'failed' });

        fire('disconnect', 'transport close');
        jest.advanceTimersByTime(JOIN_RETRY_MS * 5);
        expect(joins).toHaveLength(1);

        fire('connect');
        answer({ ok: true });
        jest.advanceTimersByTime(JOIN_RETRY_MS * 5);
        expect(joins).toHaveLength(2);
    });
});
