import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
    barLength, inchLines, isFullScreen, looksTheSame, parseInches, roughPixelsPerInch, tapedPixelsPerInch, tenSquares,
    type CalibratedTv, type FullScreenLook, type PixelsPerInch, type ScreenLook,
} from './calibration';
import type { Pattern } from './displayLink';

interface Props {
    // of the Tabletop Display; null if none is open
    look: ScreenLook | null;
    tvs: CalibratedTv[];
    // the TV to start with
    name: string;
    // puts it in use; false if the browser would not store it
    save: (tv: CalibratedTv) => boolean;
    forget: (name: string) => void;
    showPattern: (pattern: Pattern | null) => void;
    onClose: () => void;
}

type Measuring =
    | { step: 'across' }
    | { step: 'down', across: number }
    | { step: 'check', pixelsPerInch: PixelsPerInch };

const NOT_INCHES = 'Type the length in inches, such as 43.125 or 43 1/8.';

const patternOf = (look: FullScreenLook, measuring: Measuring): Pattern => {
    if (measuring.step === 'check') return { kind: 'check', pixelsPerInch: measuring.pixelsPerInch };
    const { width, height } = look.fullScreen;
    return { kind: 'bar', direction: measuring.step, length: barLength(measuring.step === 'across' ? width : height, look.devicePixelRatio) };
};

interface InchesFormProps {
    label: string;
    submit: string;
    disabled?: boolean;
    onInches: (inches: number) => void;
    onProblem: (problem: string) => void;
    children?: ReactNode;
}

const InchesForm = ({ label, submit, disabled, onInches, onProblem, children }: InchesFormProps) => {
    const [typed, setTyped] = useState('');
    const submitted = (event: FormEvent) => {
        event.preventDefault();
        const inches = parseInches(typed);
        if (inches === null) onProblem(NOT_INCHES);
        else onInches(inches);
    };
    return (
        <form className="tools" onSubmit={submitted}>
            <label>
                {label}
                <input type="text" size={8} autoComplete="off" value={typed} onChange={event => setTyped(event.target.value)} />
                inches
            </label>
            <button type="submit" disabled={disabled}>{submit}</button>
            {children}
        </form>
    );
};

// Measures the TV's glass, so that an inch on it is an inch. Everything is typed here and shown on the Tabletop Display.
const CalibrationSetup = ({ look, tvs, name: startName, save, forget, showPattern, onClose }: Props) => {
    const [name, setName] = useState(startName);
    // what the screen looked like when the tape came out
    const [started, setStarted] = useState<FullScreenLook | null>(null);
    const [measuring, setMeasuring] = useState<Measuring | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    // the name of the TV to forget, once asked; window.confirm can end the Tabletop Display's full screen
    const [forgetting, setForgetting] = useState<string | null>(null);

    const ready = look && isFullScreen(look) ? look : null;
    const changed = started !== null && ready !== null && !looksTheSame(started, ready);
    const tvName = name.trim();

    const shown = ready && !changed ? measuring : null;
    // also shown again after the Tabletop Display is reloaded, as that gives a new look
    const pattern = useMemo(() => shown && ready && patternOf(ready, shown), [shown, ready]);
    useEffect(() => showPattern(pattern), [pattern, showPattern]);
    useEffect(() => () => showPattern(null), [showPattern]);

    const go = (next: Measuring | null) => {
        setProblem(null);
        setMeasuring(next);
    };

    const measure = () => {
        setStarted(ready);
        go({ step: 'across' });
    };

    const store = (pixelsPerInch: PixelsPerInch, approximate: boolean, storedLook: FullScreenLook) => {
        const stored = save({ name: tvName, pixelsPerInch, approximate, look: storedLook });
        if (stored) onClose();
        else setProblem('The browser would not remember the calibration. Allow Codex to store data in it, and don’t use a private window.');
    };

    const downTaped = (across: number, down: number) => {
        if (!started) return;
        const { fullScreen, devicePixelRatio } = started;
        const bars = { across: barLength(fullScreen.width, devicePixelRatio), down: barLength(fullScreen.height, devicePixelRatio) };
        const pixelsPerInch = tapedPixelsPerInch(bars, { across, down });
        if (pixelsPerInch) go({ step: 'check', pixelsPerInch });
        else setProblem(`${across} inches across and ${down} down can’t both be right. Measure again, and check that the TV’s picture isn’t stretched.`);
    };

    const waiting = () => {
        if (!look) return 'Open the Tabletop Display first, from this browser.';
        if (!ready) return 'Drag the Tabletop Display to the TV and press Full screen in its corner.';
        return null;
    };

    const start = () => (
        <>
            <ul>
                <li>Turn off the TV’s overscan, so it shows the whole picture. It is with the picture size settings, called Screen Fit, Just Scan or 1:1 on many TVs.</li>
                <li>Set the computer to extend the desktop to the TV, not mirror it.</li>
                <li>Don’t use a private window, as it forgets the calibration when it closes.</li>
                <li>Set the browser zoom you want first. It is shared by this window and the TV’s.</li>
            </ul>
            <div className="tools">
                <label>
                    Name of this TV
                    <input type="text" maxLength={40} value={name} onChange={event => setName(event.target.value)} />
                </label>
                {tvs.some(tv => tv.name === tvName) && (
                    <>
                        <span>This replaces the calibration of {tvName}. Type another name for another TV.</span>
                        {forgetting === tvName ? (
                            <>
                                <button type="button" onClick={() => { setForgetting(null); forget(tvName); }}>Forget it for good</button>
                                <button type="button" onClick={() => setForgetting(null)}>Keep it</button>
                            </>
                        ) : <button type="button" onClick={() => setForgetting(tvName)}>Forget</button>}
                    </>
                )}
            </div>
            <InchesForm
                label="Rough: the TV’s diagonal is"
                submit="Use for now"
                disabled={!ready || !tvName}
                onInches={diagonal => ready && store(roughPixelsPerInch(ready.fullScreen, diagonal), true, ready)}
                onProblem={setProblem}
            />
            <div className="tools">
                <span>Exact: measure it with a tape.</span>
                <button type="button" disabled={!ready || !tvName} onClick={measure}>Start measuring</button>
            </div>
        </>
    );

    const step = (current: Measuring) => {
        if (current.step === 'across') {
            return (
                <>
                    <p>Measure the bar across the TV from end to end, to 1/16 inch. If the thin frame around the edge of the screen isn’t whole, turn off the TV’s overscan first.</p>
                    <InchesForm key="across" label="Across, the bar is" submit="Next" onInches={across => go({ step: 'down', across })} onProblem={setProblem} />
                </>
            );
        }
        if (current.step === 'down') {
            return (
                <>
                    <p>Now measure the bar down the TV the same way.</p>
                    <InchesForm key="down" label="Down, the bar is" submit="Next" onInches={down => downTaped(current.across, down)} onProblem={setProblem}>
                        <button type="button" onClick={measure}>Back</button>
                    </InchesForm>
                </>
            );
        }
        if (!started) return null;
        const { pixelsPerInch } = current;
        const { fullScreen, devicePixelRatio } = started;
        const { count: across } = tenSquares(inchLines(pixelsPerInch.across, fullScreen.width, devicePixelRatio));
        const { count: down } = tenSquares(inchLines(pixelsPerInch.down, fullScreen.height, devicePixelRatio));
        return (
            <>
                <p>
                    Measure the two outlined blocks, in the middle and in the corner. Each should be {across} inches across and {down} inches
                    down, within 1/16 inch, from the left or top edge of one line to the same edge of the other.
                </p>
                <div className="tools">
                    <button type="button" onClick={() => store(pixelsPerInch, false, started)}>They are right</button>
                    <button type="button" onClick={measure}>Measure again</button>
                </div>
            </>
        );
    };

    const body = () => {
        if (!measuring) return start();
        if (changed) {
            return (
                <div className="tools">
                    <span>The zoom or resolution changed while you were measuring. Change it back, or start again.</span>
                    <button type="button" onClick={measure}>Start again</button>
                </div>
            );
        }
        return ready && step(measuring);
    };

    return (
        <section className="calibration" aria-label="Calibrate the TV">
            <div className="tools">
                <h2>{measuring ? `Calibrate ${tvName}` : 'Calibrate the TV'}</h2>
                <button type="button" onClick={onClose}>{measuring ? 'Cancel' : 'Close'}</button>
            </div>
            <p role="status">{waiting()}</p>
            {body()}
            <div role="alert">
                {problem && <p className="problem">{problem}</p>}
            </div>
        </section>
    );
};

export default CalibrationSetup;
