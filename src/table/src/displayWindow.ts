import { useEffect } from 'react';

// Opens the Tabletop Display in a window of its own, to drag to the TV. The name makes a second click reuse that window.
export const openTabletopDisplay = (campaignID: string): boolean => {
    const opened = window.open(`/tabletop/${campaignID}`, `tabletop-${campaignID}`, 'popup,width=960,height=540');
    opened?.focus();
    return opened !== null;
};

// People lean on the table and brush the TV: nothing they do to the window scrolls, zooms or selects anything.
// A click makes it full screen, and once it is, does nothing.
export const useOnlyFullScreenClick = () => {
    useEffect(() => {
        const ignore = (event: Event) => event.preventDefault();
        const goFullScreen = () => {
            if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
        };
        const ignored = ['wheel', 'touchmove', 'mousedown', 'contextmenu', 'dragstart', 'gesturestart'];
        // wheel and touch listeners on window can only prevent anything if they are not passive
        ignored.forEach(type => window.addEventListener(type, ignore, { passive: false }));
        window.addEventListener('click', goFullScreen);
        return () => {
            ignored.forEach(type => window.removeEventListener(type, ignore));
            window.removeEventListener('click', goFullScreen);
        };
    }, []);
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
