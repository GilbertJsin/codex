<script lang="ts">
    import axios from "axios";
    import io from 'socket.io-client';
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import { user, socket, formatModifier, sendSkillCheck, messageMode, accessToken, mustChangePassword, refreshAccessToken } from '../stores';
    import { handshakeAuth, wireCampaignSocket } from '../socketAuth';
    import { push, replace } from "svelte-spa-router";
    import Chat from "../components/Game/Chat/Chat.svelte";
    import GameInfo from "../components/Game/GameInfo.svelte";
    import { nanoid } from "nanoid/non-secure";
    import LoadingCircle from "../components/LoadingCircle.svelte";
    import GameRouterOwner from "../components/Game/GameRouterOwner.svelte";
    import GameRouterPlayer from "../components/Game/GameRouterPlayer.svelte";

    export let params: { id?: string } = {};

    // initialises socket; the server refuses it without a valid access token in the handshake, so it
    // only connects once loadGame's request has made sure there is one (after a reload there isn't yet)
    socket.set(io({ auth: handshakeAuth(() => get(accessToken)), autoConnect: false }));
    // every connect joins the Campaign's room; when the access token expires or is refused, it refreshes once and
    // reconnects, or signs out. Refused at join, kicked or the Campaign deleted: the socket ends and the User goes to the dashboard
    const campaignSocket = wireCampaignSocket($socket, {
        roomID: params.id,
        refresh: () => get(refreshAccessToken)(),
        onSignedOut: () => replace('/auth'),
        onPasswordChangeRequired: () => mustChangePassword.set(true),
        onNotInCampaign: () => replace('/'),
    });

    // returns current campaign object or redirects to dashboard
    const loadGame = async () => {
		try {
			const response = await axios.get(`/api/game/${params.id}`);
                        
			user.set(response.data.userInfo);
            campaignSocket.connect();
			return $user.gameData;
		}
		catch (err){
            replace('/');
		}
	}

    // the dialog clears the flag once the Password Change is done and the access token is a clean one
    $: if (!$mustChangePassword) campaignSocket.passwordChanged();

    // leaving the Campaign screen ends its socket, so it doesn't refresh or join the Campaign's room again behind another screen
    onDestroy(() => campaignSocket.close());

    /**
     * Formats modifier to show plus signs if the modifier is positive
     */
    formatModifier.set((modifier: number, signDisplay: ("exceptZero" | "always" | "auto" | "never") = "exceptZero") => {
        return new Intl.NumberFormat("en-US", {
            signDisplay: signDisplay
        }).format(modifier);
    });

    sendSkillCheck.set(async (
        modifier: number, 
        skillName: string, 
        charName: string = '', 
        entityID: string = '', 
        diceType = 'd20', 
        customID = nanoid(16),
        customFormula: string = '',
        flag: string = '',
        diceAccent: 'roll-over' | 'roll-under' = 'roll-over',
        target: number = 0
    ) => {
        const messageText = customFormula === '' ? `/r ${diceType}${modifier !== 0 ? $formatModifier(modifier, "always"): ''}` : `/r ${customFormula}`;

        $socket.emit('chat-message', {
            senderInfo: {
                _id: $user._id, 
                username: $user.username,
                settings: $user.settings,
            }, 
            messageText,
            messageID: customID, 
            skillCheckInfo: {
                characterName: charName,
                skillName,
                entityID,
                flag,
                diceAccent,
                target
            },
            gameID: params.id,
            messageMode: $messageMode
        });
    });

</script>

{#await loadGame()}
    <div id="progress-circle">
        <LoadingCircle/>
    </div>
{:then gameData}
    <game-content>
        <!-- <GameGuide></GameGuide> -->
        <div class="character-sheet">
            {#if $user && $user._id === gameData.owner}
                <GameRouterOwner gameData={gameData}></GameRouterOwner>
            {:else}
                <GameRouterPlayer gameData={gameData}></GameRouterPlayer>
            {/if}
        </div>
        <div class="game-info">
            <GameInfo gameData={gameData}></GameInfo>
        </div>
        <div class="chat">
            <Chat></Chat>
        </div>
    </game-content>
{/await}


<style>
    game-content {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr 1fr;
        grid-template-rows: minmax(0, 1fr) minmax(0, 10fr);
        grid-auto-flow: row;
        grid-template-areas:
            "character-sheet character-sheet character-sheet game-info"
            "character-sheet character-sheet character-sheet chat";
        
        padding-top: 1em;
        height: calc(95vh);
        gap: 1em;
    }

    game-content > div {
        display: flex;
        justify-content: center;
        width: 100%;
        height: 100%;
    }

    .character-sheet { grid-area: character-sheet; }
    .game-info { grid-area: game-info; }
    .chat { grid-area: chat; }

    #progress-circle {
      display: flex; 
      justify-content: center;
      align-items: center;
      height: 95vh;
    }

    :global(::-webkit-scrollbar) {
        width: 8px;
    }
    :global(::-webkit-scrollbar-track) {
        background: #1d1d22;
    }
    :global(::-webkit-scrollbar-thumb) {
        background-color: #757578;
        border: transparent;
    }
    :global(::-webkit-scrollbar-thumb:hover) {
        background-color: #404044;
    }


</style>