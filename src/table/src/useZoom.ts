import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { fitView, type Point, type Size } from './grid';

const MAX_ZOOM = 32;
const STEP = 1.5;

// Zooms an image in a box that scrolls: put viewport on the box, and onScroll. Whatever part of the image is in the
// middle stays there when the zoom changes, and when the box itself changes size.
export const useZoom = (image: Size) => {
    // 1 is the whole image
    const [zoom, setZoom] = useState(1);
    const [room, setRoom] = useState<Size | null>(null);
    const viewport = useRef<HTMLDivElement>(null);
    // from 0 to 1 across and down the image
    const middle = useRef<Point>({ x: 0.5, y: 0.5 });

    useLayoutEffect(() => {
        const element = viewport.current!;
        // the border box, which scroll bars don't change
        const measure = () => setRoom({ width: element.offsetWidth, height: element.offsetHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    // screen pixels per image pixel; null until the box is measured
    const scale = room && fitView(image, room).scaleX * zoom;

    useLayoutEffect(() => {
        const element = viewport.current!;
        element.scrollLeft = middle.current.x * element.scrollWidth - element.clientWidth / 2;
        element.scrollTop = middle.current.y * element.scrollHeight - element.clientHeight / 2;
    }, [scale]);

    const onScroll = useCallback(() => {
        const element = viewport.current!;
        middle.current = {
            x: (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth,
            y: (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
        };
    }, []);

    return {
        viewport,
        onScroll,
        scale,
        zoomIn: zoom < MAX_ZOOM ? () => setZoom(Math.min(MAX_ZOOM, zoom * STEP)) : null,
        zoomOut: zoom > 1 ? () => setZoom(Math.max(1, zoom / STEP)) : null,
        zoomToWhole: () => setZoom(1),
    };
};
