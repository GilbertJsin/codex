<script lang="ts">
    import Dialog from '@smui/dialog';
    import axios from 'axios';
    import { location, querystring, replace } from 'svelte-spa-router';
    import { axiosPublic } from '../../axiosPublic';
    import { accessToken, mustChangePassword } from '../../stores';
    import { logoutUser } from '../../util/logout';
    import { MIN_PASSWORD_LENGTH } from '../../util/passwordPolicy';
    import { returnPathFrom } from '../../returnPath';
    import SimpleButton from '../SimpleButton.svelte';
    import SimpleSnackbar from '../SimpleSnackbar.svelte';
    import SimpleTextfield from '../SimpleTextfield.svelte';

    export let open: boolean;
    export let forced = false;

    let statusSnackbar: SimpleSnackbar;
    let currentPassword = "";
    let newPassword = "";
    let confirmPassword = "";
    let errorMessage = "";
    let saveInProgress = false;

    $: tooShort = newPassword !== "" && newPassword.length < MIN_PASSWORD_LENGTH;
    $: mismatch = confirmPassword !== "" && confirmPassword !== newPassword;
    $: saveDisabled = !currentPassword || !newPassword || !confirmPassword
        || newPassword.length < MIN_PASSWORD_LENGTH || confirmPassword !== newPassword || saveInProgress;

    const clearFields = () => {
        currentPassword = newPassword = confirmPassword = errorMessage = "";
    }

    // covers every way of closing, including Escape and clicking outside the dialog
    $: if (!open) clearFields();

    const savePassword = async () => {
        // SimpleButton still handles Enter while disabled
        if (saveDisabled) return;

        saveInProgress = true;
        errorMessage = "";
        try {
            await axios.post('/api/auth/change-password', { currentPassword, newPassword });
            clearFields();
            open = false;
            // check the flag, not `forced`: the normal dialog can also be used while the token carries the claim
            if ($mustChangePassword) await replaceFlaggedToken();
            statusSnackbar.open('success');
        }
        catch (err) {
            // don't log err: its request config contains the passwords
            if (open) errorMessage = err.response?.data || "Something went wrong.";
        }
        saveInProgress = false;
    }

    // While mustChangePassword is set, the access token carries the claim, so every other request
    // would be refused. Refresh reads the cleared flag from the database and signs a token without it.
    const replaceFlaggedToken = async () => {
        try {
            const response = await axiosPublic.post('/auth/refresh-token');
            accessToken.set(response.data.accessToken);
            mustChangePassword.set(response.data.mustChangePassword === true);
            // the dashboard guard sent the user back to /auth while they were blocked, so carry on to it now,
            // or back to the Torchlit Sign-in that sent them to sign in
            if ($location === '/auth') {
                const returnPath = returnPathFrom($querystring);
                if (returnPath) window.location.assign(returnPath);
                else replace(`/${$querystring ? `?${$querystring}` : ''}`);
            }
        }
        catch {
            // without a clean token the user is stuck behind the dialog, so start over from sign-in
            await logoutUser();
        }
    }

    const closeDialog = () => {
        clearFields();
        open = false;
    }

</script>

<Dialog
    bind:open
    fullscreen
    scrimClickAction={forced ? '' : 'close'}
    escapeKeyAction={forced ? '' : 'close'}
    aria-labelledby="change-password-title"
    surface$style="padding: 0.5em 1em; width: 25em;"
>
    <!-- Title cannot contain leading whitespace due to mdc-typography-baseline-top() -->
    <h3 id="change-password-title">Change password</h3>
    <password-content>
        {#if forced}
            <span>Your password was reset by an admin. Enter the temporary password you were given as your current password, then choose a new one.</span>
        {/if}

        <SimpleTextfield type="password" bind:value={currentPassword} placeholder="Current password" icon="mdi:lock"></SimpleTextfield>
        <SimpleTextfield type="password" bind:value={newPassword} placeholder="New password" icon="mdi:lock-outline"></SimpleTextfield>
        <SimpleTextfield type="password" bind:value={confirmPassword} placeholder="Confirm new password" icon="mdi:lock"></SimpleTextfield>

        {#if tooShort}
            <span class="hint">New password must be at least {MIN_PASSWORD_LENGTH} characters.</span>
        {/if}
        {#if mismatch}
            <span class="hint">Passwords don't match.</span>
        {/if}
        {#if errorMessage}
            <span class="hint" role="alert">{errorMessage}</span>
        {/if}

        <div class="password-buttons">
            {#if forced}
                <SimpleButton value='Logout' icon='mdi:logout' iconClass="big-icon" type='delete' onClickFn={() => logoutUser()}></SimpleButton>
            {:else}
                <SimpleButton value='Cancel' icon='mdi:close' iconClass="big-icon" type='default' onClickFn={() => closeDialog()}></SimpleButton>
            {/if}
            <SimpleButton value='Save' icon='mdi:content-save-cog' iconClass="big-icon" type='green' disabled={saveDisabled} onClickFn={() => savePassword()}></SimpleButton>
        </div>
    </password-content>
</Dialog>

<SimpleSnackbar bind:this={statusSnackbar} label="Password changed. Other devices have been signed out."></SimpleSnackbar>


<style>
    #change-password-title {
        font-size: 1.5em;
        font-family: Montserrat;
        text-transform: uppercase;
        font-weight: 400;
    }

    password-content {
        display: flex;
        flex-direction: column;
        gap: 1em;
        padding-bottom: 0.5em;
    }

    .hint {
        font-family: Quicksand;
        color: var(--clr-contrast-normal);
    }

    .password-buttons {
        display: flex;
        justify-content: center;
        gap: 0.5em;
    }

</style>
