<script lang="ts">
    import { safePfpColor } from '../../pfpColor';
    import Dialog from '@smui/dialog';
    import axios from 'axios';
    import ANIMALS from '../../enum/SVGAnimals';
    import type UserSettings from '../../interfaces/UserSettings';
    import { user } from '../../stores';
    import { MIN_PASSWORD_LENGTH } from '../../util/passwordPolicy';
    import LoadingCircle from '../LoadingCircle.svelte';
    import SimpleButton from '../SimpleButton.svelte';
    import SimpleChip from '../SimpleChip.svelte';
    import SimpleSnackbar from '../SimpleSnackbar.svelte';
    import SimpleTextfield from '../SimpleTextfield.svelte';

    export let open: boolean;

    interface AdminUser {
        _id: string,
        username: string,
        settings: UserSettings,
        isAdmin: boolean,
        mustChangePassword: boolean
    }

    // no look-alikes: 0/O/o and 1/l/I
    const PASSWORD_CHARS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const GENERATED_LENGTH = 10;

    let statusSnackbar: SimpleSnackbar;
    let snackbarMessage = "";
    let users: AdminUser[] = [];
    let loading = false;
    let loadError = "";
    let latestLoad = 0;

    let expandedID: string | null = null;
    let temporaryPassword = "";
    let rowError = "";
    let saveInProgress = false;
    let adminToggleID: string | null = null;
    // changes whenever a row expands or collapses, so a late response can't touch a newer form
    let formVersion = 0;

    $: saveDisabled = temporaryPassword.length < MIN_PASSWORD_LENGTH || saveInProgress;

    // Account Creation form, above the list
    let newUsername = "";
    let newTemporaryPassword = "";
    let createError = "";
    let createInProgress = false;

    $: createDisabled = newUsername.trim() === "" || newTemporaryPassword.length < MIN_PASSWORD_LENGTH || createInProgress;

    const errorText = (err: any): string => err.response?.data || "Something went wrong.";

    const setExpanded = (id: string | null) => {
        formVersion++;
        expandedID = id;
        temporaryPassword = rowError = "";
    }

    const loadUsers = async () => {
        const load = ++latestLoad;
        loading = true;
        loadError = "";
        users = [];
        try {
            const response = await axios.get('/api/admin/users');
            if (load === latestLoad) users = response.data.users;
        }
        catch (err) {
            if (load === latestLoad) loadError = errorText(err);
        }
        if (load === latestLoad) loading = false;
    }

    // covers every way of opening and closing, including Escape and clicking outside the dialog
    $: if (open) {
        loadUsers();
    }
    else {
        setExpanded(null);
        newUsername = newTemporaryPassword = createError = "";
    }

    const generatePassword = (): string => {
        // skip values that would make some characters more likely than others
        const limit = 256 - (256 % PASSWORD_CHARS.length);
        let password = "";
        while (password.length < GENERATED_LENGTH) {
            const [value] = crypto.getRandomValues(new Uint8Array(1));
            if (value < limit) password += PASSWORD_CHARS[value % PASSWORD_CHARS.length];
        }
        return password;
    }

    const createUser = async () => {
        // SimpleButton still handles Enter while disabled
        if (createDisabled) return;

        const username = newUsername.trim();
        createInProgress = true;
        createError = "";
        try {
            const response = await axios.post('/api/admin/users', { username, temporaryPassword: newTemporaryPassword });
            users = [...users, response.data.user];
            newUsername = newTemporaryPassword = "";
            snackbarMessage = `Created ${username}. They'll be asked to change the temporary password at first sign-in.`;
            statusSnackbar.open('success');
        }
        catch (err) {
            // don't log err: its request config contains the password
            createError = errorText(err);
        }
        createInProgress = false;
    }

    const resetPassword = async (target: AdminUser) => {
        // SimpleButton still handles Enter while disabled
        if (saveDisabled) return;

        const version = formVersion;
        saveInProgress = true;
        rowError = "";
        try {
            await axios.post(`/api/admin/users/${target._id}/reset-password`, { temporaryPassword });
            users = users.map(u => u._id === target._id ? { ...u, mustChangePassword: true } : u);
            if (version === formVersion) setExpanded(null);
            snackbarMessage = `Password reset for ${target.username}. They'll be asked to change it at next sign-in.`;
            statusSnackbar.open('success');
        }
        catch (err) {
            // don't log err: its request config contains the password
            if (version === formVersion) rowError = errorText(err);
        }
        saveInProgress = false;
    }

    const toggleAdmin = async (target: AdminUser) => {
        // SimpleButton still handles Enter while disabled; the server refuses a change to your own rights too
        if (adminToggleID || target._id === $user._id) return;

        const isAdmin = !target.isAdmin;
        adminToggleID = target._id;
        try {
            await axios.put(`/api/admin/users/${target._id}/admin`, { isAdmin });
            users = users.map(u => u._id === target._id ? { ...u, isAdmin } : u);
            snackbarMessage = isAdmin ? `${target.username} is now an Admin.` : `${target.username} is no longer an Admin.`;
            statusSnackbar.open('success');
        }
        catch (err) {
            snackbarMessage = errorText(err);
            statusSnackbar.open('error');
        }
        adminToggleID = null;
    }

</script>

<Dialog
    bind:open
    fullscreen
    aria-labelledby="admin-users-title"
    surface$style="padding: 0.5em 1em; width: 35em;"
>
    <!-- Title cannot contain leading whitespace due to mdc-typography-baseline-top() -->
    <h3 id="admin-users-title">Users</h3>
    <users-content>
        <create-user>
            <span class="form-title">Create a user</span>
            <SimpleTextfield bind:value={newUsername} placeholder="Username" icon="mdi:account"></SimpleTextfield>
            <SimpleTextfield bind:value={newTemporaryPassword} placeholder="Temporary password" icon="mdi:lock-outline"></SimpleTextfield>
            {#if newTemporaryPassword !== "" && newTemporaryPassword.length < MIN_PASSWORD_LENGTH}
                <span class="hint">Password must be at least {MIN_PASSWORD_LENGTH} characters.</span>
            {/if}
            {#if createError}
                <span class="hint" role="alert">{createError}</span>
            {/if}
            <div class="row-buttons">
                <SimpleButton value='Generate' icon='mdi:dice-multiple' iconClass="big-icon" type='default' onClickFn={() => newTemporaryPassword = generatePassword()}></SimpleButton>
                <SimpleButton value='Create' icon='mdi:account-plus' iconClass="big-icon" type='green' disabled={createDisabled} onClickFn={() => createUser()}></SimpleButton>
            </div>
        </create-user>

        {#if loading}
            <LoadingCircle></LoadingCircle>
        {:else if loadError}
            <span class="hint" role="alert">{loadError}</span>
        {:else}
            {#each users as row (row._id)}
                <user-row>
                    <div class="user-summary">
                        <pfp style="background-color: #{safePfpColor(row.settings.pfpColor)};">
                            {@html `${ANIMALS[row.settings.pfpID] ?? ANIMALS['default']}`}
                        </pfp>
                        <span class="username">{row.username}</span>
                        {#if row.isAdmin}
                            <SimpleChip value="Admin"></SimpleChip>
                        {/if}
                        {#if row.mustChangePassword}
                            <SimpleChip value="Must change password"></SimpleChip>
                        {/if}
                        <div class="row-actions">
                            <!-- shown but turned off on your own row: you can't change your own Admin rights -->
                            <SimpleButton value={row.isAdmin ? 'Remove Admin' : 'Make Admin'} icon={row.isAdmin ? 'mdi:shield-off-outline' : 'mdi:shield-account'} iconClass="big-icon" type='default' disabled={adminToggleID !== null || row._id === $user._id} onClickFn={() => toggleAdmin(row)}></SimpleButton>
                            {#if row._id !== $user._id && row._id !== expandedID}
                                <SimpleButton value='Reset password' icon='mdi:lock-reset' iconClass="big-icon" type='default' onClickFn={() => setExpanded(row._id)}></SimpleButton>
                            {/if}
                        </div>
                    </div>

                    {#if row._id === expandedID}
                        <SimpleTextfield bind:value={temporaryPassword} placeholder="Temporary password" icon="mdi:lock-outline"></SimpleTextfield>
                        {#if rowError}
                            <span class="hint" role="alert">{rowError}</span>
                        {/if}
                        <div class="row-buttons">
                            <SimpleButton value='Generate' icon='mdi:dice-multiple' iconClass="big-icon" type='default' onClickFn={() => temporaryPassword = generatePassword()}></SimpleButton>
                            <SimpleButton value='Cancel' icon='mdi:close' iconClass="big-icon" type='default' onClickFn={() => setExpanded(null)}></SimpleButton>
                            <SimpleButton value='Save' icon='mdi:content-save-cog' iconClass="big-icon" type='green' disabled={saveDisabled} onClickFn={() => resetPassword(row)}></SimpleButton>
                        </div>
                    {/if}
                </user-row>
            {/each}
        {/if}

        <div class="row-buttons">
            <SimpleButton value='Close' icon='mdi:close' iconClass="big-icon" type='default' onClickFn={() => open = false}></SimpleButton>
        </div>
    </users-content>
</Dialog>

<SimpleSnackbar bind:this={statusSnackbar} label={snackbarMessage}></SimpleSnackbar>


<style>
    #admin-users-title {
        font-size: 1.5em;
        font-family: Montserrat;
        text-transform: uppercase;
        font-weight: 400;
    }

    users-content {
        display: flex;
        flex-direction: column;
        gap: 1em;
        padding-bottom: 0.5em;
        overflow-y: auto;
        scrollbar-width: thin;
    }

    create-user, user-row {
        display: flex;
        flex-direction: column;
        gap: 0.75em;
        padding: 0.5em;
        background-color: var(--clr-box-bg-normal);
        border-radius: 4px;
    }

    .user-summary {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.75em;
    }

    .user-summary pfp {
        border-radius: 15%;
        width: 2.5em;
        height: 2.5em;
    }

    .form-title {
        font-family: Montserrat;
    }

    .username {
        font-family: Montserrat;
        overflow-wrap: anywhere;
    }

    .row-actions {
        margin-left: auto;
        display: flex;
        gap: 0.5em;
    }

    .row-actions :global(simple-button) {
        padding: 0.2em 0.75em;
    }

    .row-buttons {
        display: flex;
        justify-content: center;
        gap: 0.5em;
    }

    .hint {
        font-family: Quicksand;
        color: var(--clr-contrast-normal);
    }

</style>
