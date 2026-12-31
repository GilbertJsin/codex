import { useEffect, useState } from 'react';
import type { Size } from './grid';

// Opens the Tabletop Display in a window of its own, to drag to the TV. The name makes a second click reuse that window.
export const openTabletopDisplay = (campaignID: string): boolean => {
    const opened = window.open(`/tabletop/${campaignID}`, `tabletop-${campaignID}`, 'popup,width=960,height=540');
    opened?.focus();
    return opened !== null;
};

// People lean on the table and brush the TV: nothing they do to the window scrolls, zooms or selects anything.
export const useIgnoredInput = () => {
    useEffect(() => {
        const ignore = (event: Event) => event.preventDefault();
        const ignored = ['wheel', 'touchmove', 'mousedown', 'contextmenu', 'dragstart', 'gesturestart'];
        // wheel and touch listeners on window can only prevent anything if they are not passive
        ignored.forEach(type => window.addEventListener(type, ignore, { passive: false }));
        return () => ignored.forEach(type => window.removeEventListener(type, ignore));
    }, []);
};

export const useFullScreen = () => {
    const [isFullScreen, setIsFullScreen] = useState(document.fullscreenElement !== null);

    useEffect(() => {
        // also left with Esc
        const changed = () => setIsFullScreen(document.fullscreenElement !== null);
        document.addEventListener('fullscreenchange', changed);
        return () => document.removeEventListener('fullscreenchange', changed);
    }, []);

    const toggle = () => {
        const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
        done?.catch(() => {});
    };
    return { isFullScreen, toggle };
};

const windowSize = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

export const useWindowSize = (): Size => {
    const [size, setSize] = useState(windowSize);

    useEffect(() => {
        const changed = () => setSize(windowSize());
        // it may have changed before this listened
        changed();
        window.addEventListener('resize', changed);
        return () => window.removeEventListener('resize', changed);
    }, []);

    return size;
};

const CONTROLS_SHOWN_FOR = 3000;

// Whether to show the window's controls: when it opens, and for a moment each time the mouse moves over it. In full
// screen a touch doesn't count, as that is someone at the table.
export const useControlsShown = () => {
    const [shown, setShown] = useState(true);

    useEffect(() => {
        let hide: ReturnType<typeof setTimeout> | undefined;
        const show = () => {
            setShown(true);
            clearTimeout(hide);
            hide = setTimeout(() => setShown(false), CONTROLS_SHOWN_FOR);
        };
        const used = (event: PointerEvent) => {
            if (event.pointerType === 'touch' && document.fullscreenElement) return;
            // sent when something changes under a mouse that lies still, such as the map
            if (event.type === 'pointermove' && !event.movementX && !event.movementY) return;
            show();
        };
        show();
        window.addEventListener('pointermove', used);
        window.addEventListener('pointerdown', used);
        return () => {
            clearTimeout(hide);
            window.removeEventListener('pointermove', used);
            window.removeEventListener('pointerdown', used);
        };
    }, []);

    return shown;
};

// Where the browser allows it, which takes HTTPS or localhost. The browser lets go of it whenever the window is hidden.
export const useScreenAwake = () => {
    useEffect(() => {
        let lock: WakeLockSentinel | null = null;
        let done = false;
        const keepAwake = async () => {
            if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
            try {
                const newLock = await navigator.wakeLock.request('screen');
                if (done) newLock.release();
                else lock = newLock;
            } catch {
                // refused, for example on a low battery
            }
        };
        keepAwake();
        document.addEventListener('visibilitychange', keepAwake);
        return () => {
            done = true;
            document.removeEventListener('visibilitychange', keepAwake);
            lock?.release();
        };
    }, []);
};
