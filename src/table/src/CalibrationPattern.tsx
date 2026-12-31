import { inchLines, tenSquares } from './calibration';
import type { Pattern } from './displayLink';

const BAR_THICKNESS = 40;
const LINE = 2;

const Bar = ({ direction, length }: { direction: 'across' | 'down', length: number }) => {
    const { innerWidth, innerHeight, devicePixelRatio } = window;
    // on whole pixels of the screen, so that both ends are sharp
    const centred = (room: number, size: number) => Math.round((room - size) / 2 * devicePixelRatio) / devicePixelRatio;
    const size = direction === 'across' ? { width: length, height: BAR_THICKNESS } : { width: BAR_THICKNESS, height: length };
    return <rect className="bar" x={centred(innerWidth, size.width)} y={centred(innerHeight, size.height)} {...size} />;
};

interface Stretch {
    from: number;
    to: number;
}

// Its lines are where the ten squares start and end: from one line to the same edge of the other is ten inches.
const Outline = ({ x, y }: { x: Stretch, y: Stretch }) => (
    <g className="outline">
        {[x.from, x.to].map((at, i) => <rect key={`x${i}`} x={at} y={y.from} width={LINE} height={y.to - y.from + LINE} />)}
        {[y.from, y.to].map((at, i) => <rect key={`y${i}`} x={x.from} y={at} width={x.to - x.from + LINE} height={LINE} />)}
    </g>
);

const Check = ({ pixelsPerInch }: Extract<Pattern, { kind: 'check' }>) => {
    const { innerWidth, innerHeight, devicePixelRatio } = window;
    const down = inchLines(pixelsPerInch.across, innerWidth, devicePixelRatio);
    const across = inchLines(pixelsPerInch.down, innerHeight, devicePixelRatio);
    const x = tenSquares(down);
    const y = tenSquares(across);
    return (
        <>
            <g className="lines">
                {down.map(at => <rect key={`x${at}`} x={at} y={0} width={LINE} height="100%" />)}
                {across.map(at => <rect key={`y${at}`} x={0} y={at} width="100%" height={LINE} />)}
            </g>
            <Outline x={x.corner} y={y.corner} />
            <Outline x={x.middle} y={y.middle} />
        </>
    );
};

// What the Campaign Owner measures on the TV, over whatever map is on it. In CSS pixels from the window's corner. The
// frame around the edge is only seen whole if the TV cuts nothing off.
const CalibrationPattern = ({ pattern }: { pattern: Pattern }) => (
    <svg className="calibration-pattern" aria-hidden="true">
        {pattern.kind === 'bar' ? <Bar {...pattern} /> : <Check {...pattern} />}
        <rect className="frame" width="100%" height="100%" />
    </svg>
);

export default CalibrationPattern;
