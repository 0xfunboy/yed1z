/** Read-only deployment inventory. Does not stop, switch or probe a model by generation. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hostname } from 'node:os';
const run=promisify(execFile);
const args=process.argv.slice(2);
const value=(name:string)=>{const i=args.indexOf(name);return i>=0?args[i+1]:undefined;};
const bridge=value('--bridge'),tokenName=value('--token-env')??'YED1Z_NODE_TOKEN';
if(!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(tokenName))throw new Error('Invalid token environment variable name.');
const commands:[string,string[]][]=[['systemctl',['--user','list-units','--type=service','--state=running','--no-pager','--plain']],['systemctl',['list-units','--type=service','--state=running','--no-pager','--plain']],['ss',['-lntp']],['ps',['-eo','pid,ppid,comm']]];
const inventory=await Promise.all(commands.map(async([command,argv])=>{try{const {stdout}=await run(command,argv,{timeout:5000,maxBuffer:1024*1024});return{command:[command,...argv],ok:true,output:stdout};}catch(error){const e=error as Error & {code?:string|number};return{command:[command,...argv],ok:false,error:e.code??e.name};}}));
let admission:unknown;
if(bridge){
  const url=new URL(bridge);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error('Use an HTTP(S) bridge origin without embedded credentials.');
  const token=process.env[tokenName];if(!token)throw new Error('Configured node token environment variable is missing.');
  const response=await fetch(new URL('/health',url),{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!response.ok)admission={ok:false,httpStatus:response.status};
  else{const raw=await response.json() as Record<string,unknown>;admission={ok:raw.ok===true,protocol:raw.protocol,durable:raw.durable,generation:raw.generation,scope:raw.scope,activeRequests:raw.activeRequests,uncertainRequests:raw.uncertainRequests,capacity:raw.capacity,resources:raw.resources};}
}
process.stdout.write(JSON.stringify({schema:'yed1z-node-inventory/1',collectedAt:new Date().toISOString(),host:hostname(),readOnly:true,inventory,...(admission?{admission}:{}),limits:['Run separately on every host. This is not a firewall audit or proof that unregistered clients cannot reach the raw engines.','No environment contents, OAuth profiles, process arguments, prompt text, generation or model-switch request are collected.']},null,2)+'\n');
