import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ShownMap } from '../../interfaces/TableEvents';

interface Props {
    map: ShownMap;
    // what lies over the image, once there is one
    children?: ReactNode;
}

const RETRY_AFTER = 2000;

// The shown map's image, stretched over its box. Every snapshot has a new link to the same file, and following each
// would load the image again and again. So this keeps the link it has until that fails, then tries again with the
// latest one. Give it the map's revision as its key.
const MapImage = ({ map, children }: Props) => {
    const [url, setUrl] = useState(map.imageUrl);
    const [failures, setFailures] = useState(0);
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const latestUrl = useRef(map.imageUrl);

    useEffect(() => { latestUrl.current = map.imageUrl; }, [map.imageUrl]);

    useEffect(() => {
        if (!failed) return;
        const retry = setTimeout(() => {
            setUrl(latestUrl.current);
            setFailures(count => count + 1);
            setFailed(false);
        }, RETRY_AFTER);
        return () => clearTimeout(retry);
    }, [failed]);

    // the key makes it a new element, as the same one with the same link wouldn't load again
    return (
        <>
            <img
                key={failures}
                className="map-image"
                src={url}
                alt=""
                draggable={false}
                hidden={failed}
                onLoad={() => setLoaded(true)}
                onError={() => setFailed(true)}
            />
            {loaded && children}
        </>
    );
};

export default MapImage;
