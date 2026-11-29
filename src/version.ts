import manifest from '../package.json' with {type: 'json'};

/** CLI, coordinator and build identity use the same release source. */
export const VERSION: string = manifest.version;
