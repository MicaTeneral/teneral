import {expect,test} from 'bun:test';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {kimiUsageCheck} from '../../body/kimi-usage';

test('quota checks use only the local usage endpoint, never a worker turn', async()=>{
 const dir=mkdtempSync(join(tmpdir(),'quota-client-'));try {
 const cli=join(dir,'cli.ts'), trace=join(dir,'trace');writeFileSync(cli,`import fs from 'node:fs';
 if(JSON.stringify(process.argv.slice(2))!==JSON.stringify(['web','--host','127.0.0.1','--port','0','--json']))process.exit(2);
 const token='x'.repeat(43),s=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){const route=req.method+' '+new URL(req.url).pathname;fs.appendFileSync('trace',route+'\\n');if(route!=='GET /api/v1/oauth/usage'||req.headers.get('authorization')!=='Bearer '+token)return new Response(null,{status:403});return Response.json(JSON.parse(fs.readFileSync('reply','utf8')));}});console.log(JSON.stringify({origin:s.url.origin,token}));`);
 const check=kimiUsageCheck([process.execPath,cli],dir,{PATH:process.env.PATH,HOME:dir});for(const [ratio,status] of [[0.25,'available'],[1,'exhausted'],[null,'unavailable']] as const){writeFileSync(join(dir,'reply'),JSON.stringify({code:0,data:{kind:'ok',quota:{usages:{monthTotal:{usedRatio:ratio}}}}}));expect(await check(new AbortController().signal)).toBe(status)}expect(readFileSync(trace,'utf8')).toBe('GET /api/v1/oauth/usage\n'.repeat(3));
 }finally{rmSync(dir,{recursive:true,force:true})}
});
