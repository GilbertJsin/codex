import { Canvas } from '@react-three/fiber';

// The Campaign Owner's screen.
const DmScreen = ({ name }: { name: string }) => (
    <>
        <title>{`${name} - Codex`}</title>
        <main className="dm">
            <h1>{name}</h1>
            <div className="scene">
                <Canvas />
            </div>
        </main>
    </>
);

export default DmScreen;
