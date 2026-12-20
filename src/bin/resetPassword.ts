import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import { closeConnection, initConnection } from '../db/Mongo';
import { resetPassword } from '../services/passwordReset';
import { findUserByUsername } from '../services/users';
import { validateNewPassword } from '../util/passwordPolicy';

// `yarn reset-password <username>`: a Password Reset done on the host, for when no other Admin can do it (such as a
// sole Admin who forgot their password). Being on the host, with the database's MONGO_URL, is the authority.
// It prints a new Temporary Password once; it never takes one as an argument, so none lands in shell history.
dotenv.config();

const fail = (message: string) => {
    console.error(message);
    process.exitCode = 1;
};

const main = async (username: string | undefined) => {
    if (!username) return fail('usage: yarn reset-password <username>');

    await initConnection(<string>process.env.MONGO_URL);
    try {
        const user = await findUserByUsername(username);
        if (!user) return fail(`no User is named '${username}'; nothing was changed`);

        // 18 random bytes: 24 base64url characters. Checked against the password policy all the same, so a stricter policy can't be missed.
        const temporaryPassword = randomBytes(18).toString('base64url');
        const policyError = validateNewPassword(temporaryPassword);
        if (policyError) return fail(`the generated Temporary Password breaks the password policy (${policyError}); nothing was changed`);
        if (!await resetPassword(user._id, temporaryPassword)) return fail(`User '${user.username}' no longer exists; nothing was changed`);

        console.log(`reset the password of '${user.username}' and ended all of their Sessions`);
        console.log(`Temporary Password: ${temporaryPassword}`);
        console.log('they must make a Password Change when they next sign in; any socket they still have open closes when their access token expires, within 10 minutes');
    } finally {
        await closeConnection();
    }
};

main(process.argv[2]).catch(err => fail(`cannot reset the password: ${(err as Error).message}`));
