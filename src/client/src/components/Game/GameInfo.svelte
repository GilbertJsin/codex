<script lang="ts">
    import { push, replace } from "svelte-spa-router";
    import type GameData from "../../interfaces/GameData";
    import { selectedCharacter, selectedGameTab, user } from '../../stores';
    import Icon from "@iconify/svelte";
    import SimpleIconButton from '../SimpleIconButton.svelte';
    import { Tooltip } from "@svelte-plugins/tooltips";
    import type GameTab from "../../interfaces/GameTab";
    import GAME_SYSTEMS from "../../enum/GameSystems";

    export let gameData: GameData;

    const leaveGame = () => {
        selectGameTab();
        replace('/');
    }

    const selectGameTab = (tabName: string = 'default') => {
        selectedGameTab.set(tabName);
        selectedCharacter.set(undefined);        
    }


    const filterTabs = (tab: GameTab) => {
        const accessGroup = $user && $user._id === gameData.owner ? 'owner': 'player';
        return tab.access === 'any' || tab.access === accessGroup;
    }

    // the table screens are for D&D 5E only, and only the Campaign Owner may open them (the server checks too)
    $: canOpenTable = gameData.system === 'D&D 5E' && $user?._id === gameData.owner;

    $: gameTabs = GAME_SYSTEMS[gameData.system]?.gameTabs?.filter(tab => filterTabs(tab)) ?? [];

</script>

<div class="game-info">
    <h3>{gameData ? gameData.name : '_'}</h3>
    <div class="icon-bar">
        {#each gameTabs as tab}
            <Tooltip 
                content={tab.tooltip}
                theme="blurred"
                position='bottom'
            >
                <SimpleIconButton icon={tab.icon} color={tab.color} onClickFn={() => selectGameTab(tab.id)}></SimpleIconButton>
            </Tooltip>
        {/each}
        {#if canOpenTable}
            <Tooltip 
                content="Open table"
                theme="blurred"
                position='bottom'
            >
                <a class="table-link icon-ripple" href={`/dm/${gameData.id}`} target="_blank" rel="noreferrer" aria-label="Open table">
                    <Icon icon="mdi:map" width="2em" height="2em" color="#8FB8DE" />
                </a>
            </Tooltip>
        {/if}
        <Tooltip 
            content="Campaigns"
            theme="blurred" 
            position='bottom'
        >
            <SimpleIconButton icon='mdi:logout' color='#EFA48B' onClickFn={() => leaveGame()}></SimpleIconButton>
        </Tooltip>
    </div>
</div>

<style>
    .game-info {
        display: flex;
        flex-direction: row;
        justify-content: space-between;
        align-items: center;
        width: 100%;
        height: 100%;
        background-color: var(--clr-box-bg-dark);
        box-shadow: 0px 3px 1px -2px rgba(0, 0, 0, 0.2), 0px 2px 2px 0px rgba(0, 0, 0, 0.14), 0px 1px 5px 0px rgba(0, 0, 0, 0.12);
        border-radius: 4px;
    }

    .game-info h3 {
        text-transform: uppercase;
        font-size: 1.5em;
        font-weight: 100;
        font-family: Montserrat;
        width: 15rem;
        text-align: left;
        text-overflow: ellipsis;
        overflow: hidden;
        padding-left: 1em;
        margin: 0.5em 0em;
        white-space: nowrap;
    }

    .game-info .icon-bar {
        display: flex;
        gap: 1em;
        padding-right: 1em;
    }

    /* the same shape as SimpleIconButton, but a real link */
    .table-link {
        display: flex;
        justify-content: center;
        align-items: center;
        width: 3em;
        height: 3em;
        border-radius: 50%;
    }

</style>