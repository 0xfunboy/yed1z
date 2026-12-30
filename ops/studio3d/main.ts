import {runStudio3d} from './index.ts';
import {ensure,Studio3dError} from './types.ts';

async function main(){
    const args=process.argv.slice(2);
    ensure(args.length===4&&args[0]==='--request'&&args[2]==='--output','Use --request <file> --output <new directory>');
    const result=await runStudio3d(args[1],args[3]);
    process.stdout.write(JSON.stringify(result)+'\n');
}
main().catch(error=>{
    process.stderr.write((error instanceof Studio3dError?error.message:'Studio 3D input or output validation failed')+'\n');
    process.exitCode=1;
});
