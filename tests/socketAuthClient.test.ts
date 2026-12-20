import { createJoinRoomAckHandler, createSocketConnectErrorHandler, handshakeAuth } from '../src/client/src/socketAuth';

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

        createJoinRoomAckHandler({ onNotInCampaign })({ ok: false, code: 'not_in_campaign' });

        expect(onNotInCampaign).toHaveBeenCalledTimes(1);
    });

    it('stays on the Campaign screen when the join is accepted', () => {
        const onNotInCampaign = jest.fn();

        createJoinRoomAckHandler({ onNotInCampaign })({ ok: true });

        expect(onNotInCampaign).not.toHaveBeenCalled();
    });
});
