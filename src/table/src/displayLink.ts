// What /dm and the Tabletop Display tell each other about the TV's screen, and the pattern to measure on it. They are two
// windows of one browser, so it goes straight from one to the other. That is no exception to ADR 0005, under which every
// table event goes through the server: this is about the screen, and says nothing of the Campaign.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PixelsPerInch, ScreenLook } from './calibration';

export type Pattern =
    // the length in CSS pixels
    | { kind: 'bar', direction: 'across' | 'down', length: number }
    | { kind: 'check', pixelsPerInch: PixelsPerInch };

type ToDisplay = { type: 'ask-look' } | { type: 'pattern', pattern: Pattern | null };
// null when the window closes
type ToDm = { type: 'look', look: ScreenLook | null };

const openChannel = (campaignID: string) => new BroadcastChannel(`codex-tabletop-${campaignID}`);

// For /dm: what the Tabletop Display's screen looks like, or null if none is open in this browser, and a way to put a
// pattern on it. The Tabletop Display forgets the pattern when it reloads, and then sends a new look.
export const useDisplayLink = (campaignID: string) => {
    const [look, setLook] = useState<ScreenLook | null>(null);
    const channel = useRef<BroadcastChannel | null>(null);
    const showing = useRef(false);

    const showPattern = useCallback((pattern: Pattern | null) => {
        showing.current = pattern !== null;
        channel.current?.postMessage({ type: 'pattern', pattern } satisfies ToDisplay);
    }, []);

    useEffect(() => {
        const opened = openChannel(campaignID);
        channel.current = opened;
        opened.onmessage = ({ data }: MessageEvent<ToDisplay | ToDm>) => {
            if (data.type !== 'look') return;
            setLook(data.look);
            // one has closed, but another may still be open
            if (!data.look) opened.postMessage({ type: 'ask-look' } satisfies ToDisplay);
        };
        opened.postMessage({ type: 'ask-look' } satisfies ToDisplay);

        // only its own, as another /dm may be measuring
        const clear = () => { if (showing.current) showPattern(null); };
        window.addEventListener('pagehide', clear);
        return () => {
            clear();
            window.removeEventListener('pagehide', clear);
            channel.current = null;
            opened.close();
        };
    }, [campaignID, showPattern]);

    return { look, showPattern };
};

const FULL_SCREEN = '(display-mode: fullscreen)';

const currentLook = (): ScreenLook => ({
    devicePixelRatio: window.devicePixelRatio,
    screen: { width: window.screen.width, height: window.screen.height },
    // the browser's own full screen, with F11, is only in the media query
    fullScreen: document.fullscreenElement || window.matchMedia(FULL_SCREEN).matches
        ? { width: window.innerWidth, height: window.innerHeight }
        : null,
});

// For the Tabletop Display: tells /dm what its screen looks like whenever that changes, and gives the pattern to show.
export const useLinkToDm = (campaignID: string): Pattern | null => {
    const [pattern, setPattern] = useState<Pattern | null>(null);

    useEffect(() => {
        const channel = openChannel(campaignID);
        const tell = (look: ScreenLook | null) => channel.postMessage({ type: 'look', look } satisfies ToDm);
        const changed = () => tell(currentLook());
        const gone = () => tell(null);
        channel.onmessage = ({ data }: MessageEvent<ToDisplay | ToDm>) => {
            if (data.type === 'ask-look') changed();
            if (data.type === 'pattern') setPattern(data.pattern);
        };

        // a media query can only be asked whether the ratio is still what it was, so there is a new one after each change
        let sameRatio: MediaQueryList | null = null;
        const watchRatio = () => {
            sameRatio?.removeEventListener('change', ratioChanged);
            sameRatio = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
            sameRatio.addEventListener('change', ratioChanged);
        };
        const ratioChanged = () => {
            watchRatio();
            changed();
        };
        watchRatio();

        const fullScreen = window.matchMedia(FULL_SCREEN);
        fullScreen.addEventListener('change', changed);
        document.addEventListener('fullscreenchange', changed);
        window.addEventListener('resize', changed);
        window.addEventListener('pageshow', changed);
        window.addEventListener('pagehide', gone);
        changed();
        return () => {
            gone();
            sameRatio?.removeEventListener('change', ratioChanged);
            fullScreen.removeEventListener('change', changed);
            document.removeEventListener('fullscreenchange', changed);
            window.removeEventListener('resize', changed);
            window.removeEventListener('pageshow', changed);
            window.removeEventListener('pagehide', gone);
            channel.close();
        };
    }, [campaignID]);

    return pattern;
};
