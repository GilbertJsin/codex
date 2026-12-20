<script lang="ts">
    import { accessToken, mustChangePassword, user } from "../stores";
    import { axiosPublic } from '../axiosPublic';
    import { querystring, replace } from 'svelte-spa-router';
    import { onMount } from 'svelte';
    import Icon from '@iconify/svelte';
    import SimpleTextfield from "../components/SimpleTextfield.svelte";
    import SimpleButton from "../components/SimpleButton.svelte";
    import LoadingCircle from "../components/LoadingCircle.svelte";
    import SimpleSnackbar from "../components/SimpleSnackbar.svelte";
    import { MIN_PASSWORD_LENGTH } from "../util/passwordPolicy";
    import { returnPathFrom } from "../returnPath";

    let statusSnackbar: SimpleSnackbar;

    let username = "";
    let password = "";
    let honeypot = "";
    let passwordCheck = "";
    let loginActive = true;
    // hidden until the server says Sign-up is open; it refuses closed Sign-up with 403 either way
    let signupOpen = false;

    onMount(async () => {
        try {
            const response = await axiosPublic.get('/auth/config');
            signupOpen = response.data.signupOpen === true;
        }
        catch (err) {
            signupOpen = false;
        }
    });

    // reactive so the sign-in failure only suggests Sign-up while it is open
    $: snackbarMessages = {
        "login_fail": signupOpen ? "Login failed. Please try again or sign up." : "Login failed. Please try again.",
        "register_success": "Sign-up successful! You can login now.",
        "no_match": "Passwords don't match.",
        "user_exists": "User with this username already exists, please login.",
        "default": "Something went wrong."
    }

    let snackbarStatus: string = "default";
    // Shown when snackbarStatus is "server": the sign-up endpoint's own 400 or 403 message.
    let serverMessage = "";

    $: tooShort = password !== "" && password.length < MIN_PASSWORD_LENGTH;
    let registerInProgress = false;
    let loginInProgress = false;

    const loginUser = async () => {
        if (! password || ! username || loginInProgress){
            return;
        }

        try {
            loginInProgress = true;
            const response = await axiosPublic.post('/auth/signin', {
                username: username,
                password: password,
                salt: honeypot
            });

            if (response.status === 200) {
                accessToken.set(response.data.accessToken);
                mustChangePassword.set(response.data.mustChangePassword === true);
                // a Torchlit Sign-in sent the User here: go back to it, unless the forced
                // Password Change comes first (ChangePassword goes back once it's done)
                const returnPath = returnPathFrom($querystring);
                if (!returnPath) replace(`/${$querystring ? `?${$querystring}` : ''}`);
                else if (response.data.mustChangePassword !== true) window.location.assign(returnPath);
            }
        }
        catch (err) {
            // if login fails -> popup with 'login failed' appears
            snackbarStatus = "login_fail";
            statusSnackbar.open('error');
        }
        loginInProgress = false;
    }

    const registerNewUser = async () => {
        if (registerInProgress) {
            return;
        }

        if (! password || password !== passwordCheck){
            snackbarStatus = "no_match";
            statusSnackbar.open('error');
            return;
        }

        if (tooShort) return;

        try {
            registerInProgress = true;
            await axiosPublic.post('/auth/signup', {
                username: username,
                password: password,
                salt: honeypot
            });

            snackbarStatus = "register_success";
            statusSnackbar.open('success');
            // stays on /auth with the same querystring, so signing in next still follows its `return`
            switchAuthView();
        }
        catch (err) {
            const status = err?.response?.status;
            serverMessage = err?.response?.data || "";
            snackbarStatus = status === 409 ? "user_exists" : (status === 400 || status === 403) && serverMessage ? "server" : "default";
            statusSnackbar.open('error');
        }

        username = password = passwordCheck = "";
        registerInProgress = false;
    }

    const switchAuthView = () => {
        loginActive = !loginActive;
        username = password = passwordCheck = ""; 
    }

    const handleKeydown = (event: KeyboardEvent) => {
        if (event.key !== 'Enter' || loginInProgress || registerInProgress) return;
        loginActive ? loginUser() : registerNewUser();
    }

</script>

<svelte:window on:keydown={handleKeydown} />


<auth-main>
    <div class="auth-content">
        <div class="inner-auth-box">
            <h1 class="app-title">Codex</h1>
            <h3>{loginActive ? "Login": "Sign up"}</h3>
            {#if !registerInProgress && !loginInProgress}
                {#if loginActive}
                    <SimpleTextfield bind:value={username} placeholder="Username" icon="mdi:account"></SimpleTextfield>
                    <SimpleTextfield type="password" bind:value={password} placeholder="Password" icon="mdi:lock"></SimpleTextfield>
                {:else}
                    <SimpleTextfield bind:value={username} placeholder="Username" icon="mdi:account"></SimpleTextfield>
                    <SimpleTextfield type="password" bind:value={password} placeholder="Password" icon="mdi:lock-outline"></SimpleTextfield>
                    <SimpleTextfield type="password" bind:value={passwordCheck} placeholder="Confirm password" icon="mdi:lock"></SimpleTextfield>
                    {#if tooShort}
                        <span class="hint">Password must be at least {MIN_PASSWORD_LENGTH} characters.</span>
                    {/if}
                {/if}

                <div style="display: none;">
                    <SimpleTextfield type="password" bind:value={honeypot} placeholder="Password" icon="mdi:lock"></SimpleTextfield>
                </div>

                {#if signupOpen || !loginActive}
                    <div class="switch-auth">
                        <span class="color-text">{loginActive ? "Don't have an account?": "Already have an account?"}</span>
                        <span class="accent-text" on:click={() => switchAuthView()} on:keyup={() => {}}>
                            {loginActive ? "Sign up here.": "Login here."}
                        </span>
                    </div>
                {/if}

                <div class="button-container">
                    <SimpleButton 
                        value={loginActive ? "Login": "Sign up"} 
                        type='primary' 
                        onClickFn={loginActive ? loginUser: registerNewUser}>
                    </SimpleButton>
                </div>
                <div class="socials">
                    <sendable on:click={ () => window.open("https://github.com/GilbertJsin/codex")} on:keyup={() => {}}>
                        <Icon icon="mdi:github" /> 
                    </sendable>
                </div>
            {:else}
                <LoadingCircle></LoadingCircle>
            {/if}
        </div>
        <SimpleSnackbar bind:this={statusSnackbar} label={snackbarStatus === "server" ? serverMessage : snackbarMessages[snackbarStatus]}></SimpleSnackbar>
    </div>
</auth-main>


<style>
    auth-main {
        background: var(--bg-waves) no-repeat;
        background-size: 100%;
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
    }

    .auth-content {
        position: absolute;
        top: 0;
        left: 0;
        background-color: #212125A1;
        box-shadow: 0px 3px 1px -2px rgba(0, 0, 0, 0.2), 0px 2px 2px 0px rgba(0, 0, 0, 0.14), 0px 1px 5px 0px rgba(0, 0, 0, 0.12);
        width: 40vw;
        height: 100vh;
        display: flex;
        justify-content: center;
        align-items: center;
        backdrop-filter: blur(6px);
    }

    .inner-auth-box {
        display: flex;
		justify-content: flex-start;
		align-items: center;
        flex-direction: column;
        gap: 2.5em;
    }

    .app-title {
        font-size: 5em;
        font-weight: 400;
        font-family: Quicksand;
        text-align: center;
        color: var(--clr-accent-light);
        margin: 0;
    }

    h3 {
        font-size: 3.5em;
        font-weight: 400;
        font-family: Quicksand;
        margin-bottom: 1.5em;
        margin-top: -1em;
    }

    .hint {
        font-family: Quicksand;
        color: var(--clr-contrast-normal);
    }

    .switch-auth {
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 0.25em;
        font-family: Montserrat;
        font-size: 1rem;
        margin-top: 1em;
    }

    .switch-auth .color-text {
        color: #fcf7f8de;
    }

    .accent-text {
        color: var(--clr-accent-light);
        cursor: pointer;
        transition-duration: 200ms;
        transition-property: color;
    }

    .accent-text:active {
        color: var(--clr-accent-normal);
        transition-duration: 200ms;
        transition-property: color;
    }    

    .button-container {
        display: flex;
        margin: 1em 0em; 
    }

    :global(.button-container simple-button) {
        padding: 0.5em 1.5em !important;
    }

    .socials {
        position: absolute;
        left: 50%;
        transform: translate(-50%, 0);
        bottom: 2%;
        font-size: 3em;
    }
    
</style>