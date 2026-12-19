import { replace } from 'svelte-spa-router';
import { axiosPublic } from '../axiosPublic';
import { accessToken, mustChangePassword } from '../stores';

export const logoutUser = async () => {
    try {
        await axiosPublic.post('/auth/signout');
        accessToken.set(undefined);
        mustChangePassword.set(false);
        replace('/auth');
    }
    catch (err) {
        console.log(err);
    }
}
