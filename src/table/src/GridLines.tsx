import type { ReactNode } from 'react';
import { gridLines, type GridPlace, type Size } from './grid';

interface Props {
    image: Size;
    grid: GridPlace | null;
    colour: string;
    strength: number;
    // more to draw over the map, in image pixels
    children?: ReactNode;
}

// A map's grid lines, to lay over its image. Fills the same box as the image, which a TV with oblong pixels stretches, and
// draws each line on its own: a repeated pattern could be rounded to whole pixels, and drift across the map.
const GridLines = ({ image, grid, colour, strength, children }: Props) => {
    const lines = grid && gridLines(grid, image);
    return (
        <svg className="grid-lines" viewBox={`0 0 ${image.width} ${image.height}`} preserveAspectRatio="none" aria-hidden="true">
            {lines && (
                <g stroke={colour} opacity={strength}>
                    {lines.down.map(x => <line key={`x${x}`} x1={x} x2={x} y1={0} y2={image.height} />)}
                    {lines.across.map(y => <line key={`y${y}`} x1={0} x2={image.width} y1={y} y2={y} />)}
                </g>
            )}
            {children}
        </svg>
    );
};

export default GridLines;
