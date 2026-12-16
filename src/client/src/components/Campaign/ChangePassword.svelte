<script lang="ts">
    import Dialog from '@smui/dialog';
    import axios from 'axios';
    import SimpleButton from '../SimpleButton.svelte';
    import SimpleSnackbar from '../SimpleSnackbar.svelte';
    import SimpleTextfield from '../SimpleTextfield.svelte';

    export let open: boolean;

    // Mirrors MIN_PASSWORD_LENGTH in src/util/passwordPolicy.ts on the server.
    const MIN_PASSWORD_LENGTH = 8;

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
            statusSnackbar.open('success');
        }
        catch (err) {
            // don't log err: its request config contains the passwords
            if (open) errorMessage = err.response?.data || "Something went wrong.";
        }
        saveInProgress = false;
    }

    const closeDialog = () => {
        clearFields();
        open = false;
    }

</script>

<Dialog
    bind:open
    fullscreen
    aria-labelledby="change-password-title"
    surface$style="padding: 0.5em 1em; width: 25em;"
>
    <!-- Title cannot contain leading whitespace due to mdc-typography-baseline-top() -->
    <h3 id="change-password-title">Change password</h3>
    <password-content>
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
            <SimpleButton value='Cancel' icon='mdi:close' iconClass="big-icon" type='default' onClickFn={() => closeDialog()}></SimpleButton>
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
