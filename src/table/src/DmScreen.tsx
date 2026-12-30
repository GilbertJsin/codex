import { Canvas } from '@react-three/fiber';
import type { Api } from './api';
import MapsPanel from './MapsPanel';

interface Props {
    name: string;
    campaignID: string;
    api: Api;
    signIn: () => void;
}

// The Campaign Owner's screen.
const DmScreen = ({ name, campaignID, api, signIn }: Props) => (
    <>
        <title>{`${name} - Codex`}</title>
        <main className="dm">
            <h1>{name}</h1>
            <div className="panes">
                <MapsPanel campaignID={campaignID} api={api} signIn={signIn} />
                <div className="scene">
                    <Canvas />
                </div>
            </div>
        </main>
    </>
);

export default DmScreen;
