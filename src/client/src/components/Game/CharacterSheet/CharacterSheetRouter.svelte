<script lang="ts">
    import { modifyCharacter, selectedCharacterTab,socket, user } from "../../../stores";
    import { params } from "svelte-spa-router";
    import axios from "axios";
    import GAME_SYSTEMS from "../../../enum/GameSystems";
    import type CharacterAny from "../../../interfaces/CharacterAny";
    
    export let character: CharacterAny;

    $socket.on('change-character', (modifiedCharacter) => {
        if ($user._id === $user.gameData.owner) {return}
        character = modifiedCharacter;
    });

    $socket.on('delete-character', (_, isNPC: boolean) => {
        if ($user._id === $user.gameData.owner) {return}
        character = undefined;
    });

    // the 'debug' variable can be used to track different character sheet changes
    modifyCharacter.set(async (debug: string = '') => {
        try {
            // don't send socket emit if the character is an npc
            if ($user.gameData.owner !== character.playerID) {
                // if you are the Campaign Owner, send the change only to the Player, and vice versa
                const to = $user._id === $user.gameData.owner ? { playerID: character.playerID } : 'owner';
                $socket.emit('change-character', { roomID: $params.id, to: to, character: character });
            }
            
            // console.log(`modifying character: ${debug} at ${new Date().toISOString()}`);

            await axios.post('/api/modify-character', {
                modifiedCharacter: character,
            });
        }
        catch (err){
            console.log(err);
        }
	})
    
    selectedCharacterTab.set(0);
    const characterSheetTabs = GAME_SYSTEMS[$user?.gameData?.system].characterSheetTabs;

</script>

<svelte:component this={characterSheetTabs[$selectedCharacterTab].component} bind:character={character}></svelte:component>