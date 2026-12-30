import { Canvas } from '@react-three/fiber';

// The Tabletop Display: nothing but the scene, as it lies flat on the table under the Bases.
const TabletopDisplay = () => (
    <main className="tabletop">
        <Canvas />
    </main>
);

export default TabletopDisplay;
