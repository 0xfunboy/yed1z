// Run only against operator-owned directories, offline on Linux.
import {archiveProject,restoreProject} from '../src/studio/archive.ts';
const [op,a,b,c]=process.argv.slice(2);
if(op==='save'&&a&&b&&(c==='studio.json'||c==='receipt.json')) console.log(await archiveProject(a,b,c));
else if(op==='restore'&&a&&b&&c) await restoreProject(a,b,c);
else throw Error('save <project> <store> studio.json|receipt.json, restore <store> <revision> <new directory>');
