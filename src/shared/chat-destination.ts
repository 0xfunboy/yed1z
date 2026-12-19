export const binaryFile = /\.(?:exe|msi|dll|so|dylib|bin|pck|zip|7z|gz|bz2|xz|tar|rar|dmg|apk|pkg|vsix|wasm|pdf|docx?|pptx?|xlsx?|glb|fbx|blend|mp[34]|mov|webm|wav|ogg|flac|mkv|avi|ttf|woff2?)$/i;

// Generated outputs can be located by explicit name, never enumerated or executed.
export const buildDirectory = /(?:^|\/)(?:build|dist)(?:\/|$)/i;
